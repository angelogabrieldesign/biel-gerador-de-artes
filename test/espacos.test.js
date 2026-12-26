'use strict';

/**
 * Os espaços (Epic 010, Story 10.1, 22/10/2026): o espaço principal sempre existe e tem tudo o que já existia; o
 * cliente é de um espaço; o que é cadastrado tem alcance — todos, um espaço, ou (vazio) o espaço principal. Base,
 * modelos e dados isolados.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'espacos-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
process.env.GERADOR_ELEMENTOS = path.join(TMP, 'raiz', 'dados', 'elementos');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);

const base = require('../src/core/store/base.js');
const espacos = require('../src/core/espacos.js');
const modelos = require('../src/core/modelos.js');
const bib = require('../src/core/biblioteca-da-marca.js');
const mc = require('../src/core/modelos-de-card.js');
const escolher = require('../src/core/escolher-modelo.js');

base.abrir();
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('dra', 'Dra. A', 1), ('tresd', 'loja', 1)");
modelos.sincronizar();

const LAYOUT = { elementos: [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 900, corpo: 60 }] };
const RET = [{ id: 'r', tipo: 'retangulo', x: 0, y: 0, largura: 100, altura: 50, fundo: { tipo: 'cor', cor: '#ff0000', alfa: 100 } }];

test('a migração: todo cliente nasce no espaço principal, e o espaço principal existe mesmo sem arquivo', () => {
  assert.deepEqual(base.consultar('SELECT DISTINCT espaco FROM cliente').map((l) => l.espaco), ['principal']);
  const l = espacos.listar();
  assert.deepEqual(l.map((e) => [e.slug, e.clientes]), [['principal', 2]]);
  assert.equal(espacos.doCliente('dra'), 'principal');
  assert.equal(espacos.doCliente('ninguem'), 'principal');
});

test('criar, renomear, mover cliente e apagar (só vazio; o espaço principal não sai)', () => {
  const e = espacos.criar('loja', { cor: '#0066ff' });
  assert.equal(e.slug, 'loja');
  assert.ok(fs.existsSync(path.join(process.env.GERADOR_RAIZ_DADOS, 'dados', 'espacos', 'loja.json')), 'viaja como arquivo, pela sincronia');
  assert.throws(() => espacos.criar('loja'), /já existe/);
  assert.throws(() => espacos.criar('Todos'), /alcance geral/);
  assert.throws(() => espacos.criar('  '), /dê um nome/);
  espacos.moverCliente('tresd', 'loja');
  assert.equal(espacos.doCliente('tresd'), 'loja');
  assert.deepEqual(espacos.clientesDo('loja'), ['tresd']);
  assert.throws(() => espacos.remover('loja'), /tem 1 cliente/);
  assert.throws(() => espacos.remover('principal'), /não sai/);
  assert.throws(() => espacos.moverCliente('tresd', 'nao-existe'), /não existe/);
  espacos.renomear('loja', '3D com autor');
  assert.equal(espacos.porSlug('loja').nome, '3D com autor');
  espacos.criar('Vazio');
  espacos.remover('vazio');
  assert.equal(espacos.porSlug('vazio'), null);
});

test('alcance: vazio = Principal; todos = qualquer espaço; um espaço = só ele', () => {
  assert.equal(espacos.serve({}, 'principal'), true);
  assert.equal(espacos.serve({}, 'loja'), false);
  assert.equal(espacos.serve({ espaco: 'todos' }, 'loja'), true);
  assert.equal(espacos.serve({ espaco: 'loja' }, 'principal'), false);
  assert.equal(espacos.exigirAlcance('geral'), 'todos');
  assert.throws(() => espacos.exigirAlcance('xyz'), /não existe/);
});

test('modelos: o geral antigo é do espaço principal; "todos" e o do espaço servem a quem devem', () => {
  const [a, b] = modelos.listar().filter((m) => !m.dono).map((m) => m.codigo);
  // antes de mexer: o cliente do 3D não vê os modelos antigos (eram do espaço principal)
  assert.equal(modelos.servePara(modelos.porCodigo(a), 'tresd'), false);
  assert.equal(modelos.servePara(modelos.porCodigo(a), 'dra'), true);
  modelos.definirEspaco(a, 'todos');
  modelos.definirEspaco(b, 'loja');
  const ma = modelos.porCodigo(a);
  const mb = modelos.porCodigo(b);
  assert.equal(ma.espaco, 'todos');
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.GERADOR_TEMPLATES, ma.tipo, `${a}.json`), 'utf8')).espaco, 'todos', 'o alcance vai no JSON (sincroniza)');
  assert.deepEqual([modelos.servePara(ma, 'tresd'), modelos.servePara(ma, 'dra')], [true, true]);
  assert.deepEqual([modelos.servePara(mb, 'tresd'), modelos.servePara(mb, 'dra')], [true, false]);
  // o escolhedor do lote segue a mesma regra
  assert.equal(escolher.escolherModelo({ tipo: mb.tipo, slug: 'dra', modelos: [mb] }).modelo, null, 'o modelo só do 3D não abre para o espaço principal');
  assert.equal(escolher.escolherModelo({ tipo: mb.tipo, slug: 'tresd', modelos: [mb] }).modelo?.codigo, b);
  assert.throws(() => modelos.definirEspaco(a, 'nada'), /não existe/);
});

test('biblioteca e modelos de card: o geral aparece no espaço dele; renomear não muda o alcance', () => {
  bib.guardar({ geral: true }, 'Selo antigo', RET); // sem espaço: Principal
  bib.guardar({ geral: true, espaco: 'loja' }, 'Selo 3D', RET);
  bib.guardar({ geral: true, espaco: 'todos' }, 'Selo de todos', RET);
  const nomes = (slug) => bib.listarTudo(slug).geral.map((i) => i.nome).sort();
  assert.deepEqual(nomes('dra'), ['Selo antigo', 'Selo de todos']);
  assert.deepEqual(nomes('tresd'), ['Selo 3D', 'Selo de todos']);
  bib.renomear({ geral: true }, 'Selo 3D', 'Selo do 3D');
  assert.deepEqual(nomes('tresd'), ['Selo de todos', 'Selo do 3D']);
  bib.definirAlcance('Selo antigo', 'todos');
  assert.ok(nomes('tresd').includes('Selo antigo'));
  // nome repetido continua recusado entre espaços (um arquivo por nome)
  assert.throws(() => bib.guardar({ geral: true, espaco: 'loja' }, 'Selo de todos', RET), /já existe/);

  mc.guardar({ geral: true, espaco: 'loja' }, 'Corpo 3D', { layout: LAYOUT });
  mc.guardar({ geral: true }, 'Corpo Principal', { layout: LAYOUT });
  assert.deepEqual(mc.listarTudo('tresd').geral.map((i) => i.nome), ['Corpo 3D']);
  assert.deepEqual(mc.listarTudo('dra').geral.map((i) => i.nome), ['Corpo Principal']);
  mc.definirAlcance('Corpo Principal', 'todos');
  assert.deepEqual(mc.listarTudo('tresd').geral.map((i) => i.nome).sort(), ['Corpo 3D', 'Corpo Principal']);
});

test('sincronia: o cliente leva o espaço, e o registro antigo (sem o campo) não devolve ao espaço principal', () => {
  const sinc = require('../src/core/sincronia.js');
  assert.equal(sinc.decompor()['cliente/tresd'].espaco, 'loja');
  {
    sinc.aplicarRegistros([{ chave: 'cliente/tresd', dados: { nome: 'loja', ativo: 1, maturidade: 0 } }]);
    assert.equal(espacos.doCliente('tresd'), 'loja');
    sinc.aplicarRegistros([{ chave: 'cliente/tresd', dados: { nome: 'loja', ativo: 1, maturidade: 0, espaco: 'principal' } }]);
    assert.equal(espacos.doCliente('tresd'), 'principal');
  }
});

test('o painel do espaço (10.2): o modelo de um cliente vai com o cliente; as peças, pelo cliente', () => {
  espacos.moverCliente('tresd', 'loja'); // o teste da sincronia o devolveu ao espaço principal
  const [geral] = modelos.listar().filter((m) => !m.dono && !m.espaco);
  assert.equal(modelos.noEspaco(geral, 'principal'), true);
  assert.equal(modelos.noEspaco(geral, 'loja'), false);
  assert.equal(modelos.noEspaco({ dono: 'tresd' }, 'loja'), true, 'o modelo só do cliente aparece no espaço dele');
  assert.equal(modelos.noEspaco({ dono: 'tresd' }, 'principal'), false);
  assert.equal(modelos.noEspaco({ espaco: 'todos' }, 'loja'), true);
  const pecas = require('../src/core/pecas.js');
  const t = base.consultarUm('SELECT id FROM template LIMIT 1').id;
  for (const slug of ['dra', 'tresd']) {
    base.executar("INSERT INTO peca (cliente_id, template_id, tipo, status) VALUES ((SELECT id FROM cliente WHERE slug = ?), ?, 'capa', 'gerada')", slug, t);
  }
  assert.deepEqual(pecas.ultimas(8, { espaco: 'loja' }).map((p) => p.slug), ['tresd']);
  assert.deepEqual(pecas.ultimas(8, { espaco: 'principal' }).map((p) => p.slug), ['dra']);
  assert.equal(pecas.ultimas(8).length, 2, 'sem espaço, todas');
});

test('o que é do espaço (10.4): ClickUp só no espaço principal e a pasta do Drive', () => {
  const principal = espacos.porSlug('principal');
  assert.deepEqual([principal.clickup, principal.drive], [true, null], 'o espaço principal sem arquivo: ClickUp e a pasta de cada cliente');
  const tres = espacos.porSlug('loja');
  assert.deepEqual([tres.clickup, tres.drive], [false, null]);
  assert.equal(espacos.usaClickup('principal'), true);
  assert.equal(espacos.usaClickup('loja'), false);
  const e = espacos.configurar('loja', { drive: 'https://drive.google.com/drive/folders/1Exemplo9460f66500000000000000000?usp=sharing' });
  assert.equal(e.drive.pasta, '1Exemplo9460f66500000000000000000');
  assert.equal(espacos.pastaDoLink('https://drive.google.com/open?id=abcdefghijKLMNOP'), 'abcdefghijKLMNOP');
  assert.throws(() => espacos.pastaDoLink('https://exemplo.com/x'), /não reconheci/);
  // a raiz dos clientes é de cada pessoa: sem ela o envio para e diz onde configurar; nenhum id vem no código
  const { raizDosClientes } = require('../src/core/drive.js');
  assert.throws(() => raizDosClientes(), /Editar espaços/);
  espacos.configurar('principal', { drive: 'abcdefghijKLMNOP' });
  assert.equal(raizDosClientes(), 'abcdefghijKLMNOP');
  assert.equal(espacos.porSlug('principal').clickup, true, 'continua entregando na estrutura de cada cliente');
  espacos.configurar('principal', { drive: '' });
  // renomear não perde a pasta
  espacos.renomear('loja', 'loja');
  assert.equal(espacos.porSlug('loja').drive.pasta, '1Exemplo9460f66500000000000000000');
});


test('o envio fora do espaço principal: pasta do espaço, "<data> <título>", sem ClickUp', async () => {
  const { enviarPeca } = require('../src/core/enviar-peca.js');
  const drive = require('../src/core/drive.js');
  assert.equal(drive.nomeDaPastaDoPost('2026-10-23', '🔥 3 erros: no "modelo" 3D'), '2026-10-23 3 erros  no  modelo  3D'.replace(/\s+/g, ' '));
  const chamadas = [];
  const peca = { id: 7, slug: 'tresd', tipo: 'estatico', cliente_nome: 'loja', valores: [{ slot: 'autor_nome', valor: 'Autor' }, { slot: 'titulo_1', valor: '3 erros de modelagem' }] };
  const deps = {
    porId: () => peca,
    paraEnviar: () => [{ id: 7, tipo: 'estatico', quadro: 1, arquivo_path: '/tmp/x.png' }],
    espacoDoCliente: () => ({ slug: 'loja', nome: 'loja', clickup: false, drive: { pasta: 'PASTA3D' } }),
    resolverDestinoDoEspaco: (...a) => { chamadas.push(['destino', ...a]); return { pasta: { id: 'DIA' }, caminho: '1. Posts / 2026-10-23 3 erros de modelagem' }; },
    resolverDestino: () => { throw new Error('não devia usar a estrutura do espaço principal'); },
    nomeDaTarefa: () => { throw new Error('não devia ler o ClickUp'); },
    fecharCiclo: () => { throw new Error('não devia avisar o ClickUp'); },
    enviarArquivo: (arq, pasta, { nome }) => { chamadas.push(['enviar', pasta, nome]); return { substituiu: false }; },
    linkDaPasta: (id) => `link:${id}`,
    marcarEnviada: (id, link) => chamadas.push(['marcar', id, link]),
  };
  const r = await enviarPeca({ pecaId: 7, data: '2026-10-23', tarefa: 'abc' }, deps);
  assert.deepEqual(chamadas, [['destino', 'PASTA3D', '2026-10-23', '3 erros de modelagem', 'loja'], ['enviar', 'DIA', '3 erros de modelagem.png'], ['enviar', 'DIA', 'origem.json'], ['marcar', 7, 'link:DIA']]);
  assert.deepEqual([r.tarefa, r.ciclo, r.espaco], [null, null, 'loja']);
  // sem pasta no espaço: nada sobe, e a mensagem diz onde configurar
  await assert.rejects(enviarPeca({ pecaId: 7 }, { ...deps, espacoDoCliente: () => ({ slug: 'x', nome: 'X', clickup: false, drive: null }) }), /Editar espaços/);
});

test('a capa do espaço: copiada para a pasta dos espaços, trocada sem sobrar a antiga, e tirada', () => {
  const img = path.join(TMP, 'capa.png');
  fs.writeFileSync(img, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64'));
  const a = espacos.definirCapa('loja', img);
  assert.match(a.capa, /^loja\.capa-[a-z0-9]+\.png$/);
  assert.ok(fs.existsSync(a.capaCaminho));
  espacos.renomear('loja', 'loja');
  assert.equal(espacos.porSlug('loja').capa, a.capa, 'renomear não perde a capa');
  const b = espacos.definirCapa('loja', img);
  assert.ok(!fs.existsSync(a.capaCaminho) || a.capa === b.capa, 'a antiga sai');
  assert.throws(() => espacos.definirCapa('loja', path.join(TMP, 'x.gif')), /PNG, JPG ou WEBP/);
  const c = espacos.definirCapa('loja', null);
  assert.equal(c.capa, null);
  assert.ok(!fs.existsSync(b.capaCaminho));
});

// O origem.json (24/10/2026, plano consolidado dos apps, pedido da story 14.3 do Design): junto da arte
// enviada na "Posts" do espaço, para o calendário do Design e o do 3D casarem a arte com o post certo.
// Um sentido só: o Biel escreve e nunca lê de volta.
test('o origem.json: sobe DEPOIS das artes, com a demanda do Design, o espaço, o cliente, o formato, os cards e a data', async () => {
  const { enviarPeca } = require('../src/core/enviar-peca.js');
  const fs = require('node:fs');
  const chamadas = [];
  let origem = null;
  const peca = { id: 9, slug: 'estudioexemplo', tipo: 'carrossel', cliente_nome: 'Estúdio Exemplo', clickup_task_id: 'ad:pessoal:design-pj6-d3', valores: [{ slot: 'titulo_1', valor: 'Três erros de marca' }] };
  const quadros = [1, 2, 3].map((n) => ({ id: 20 + n, tipo: 'carrossel', quadro: n, arquivo_path: `/tmp/c${n}.png` }));
  const deps = {
    porId: () => peca,
    paraEnviar: (id, cards) => (cards ? quadros.filter((q) => cards.includes(q.quadro)) : quadros),
    espacoDoCliente: () => ({ slug: 'pessoal', nome: 'Estúdio Exemplo', clickup: false, drive: { pasta: 'RAIZ' } }),
    resolverDestinoDoEspaco: () => ({ pasta: { id: 'DIA' }, caminho: 'Posts / 2026-10-28 Três erros de marca' }),
    enviarArquivo: (arq, pasta, { nome }) => {
      chamadas.push(nome);
      if (nome === 'origem.json') origem = JSON.parse(fs.readFileSync(arq, 'utf8'));
      return { substituiu: false };
    },
    linkDaPasta: (id) => `link:${id}`,
    marcarEnviada: () => {},
    agora: () => new Date('2026-10-24T18:00:00.000Z'),
  };
  // só os cards 3 e 1 mudaram: sobem só eles, e o origem.json continua listando o carrossel inteiro
  const r = await enviarPeca({ pecaId: 9, data: '2026-10-28', cards: [3, 1] }, deps);
  assert.deepEqual(chamadas, ['01 - Card 1.png', '03 - Card 3.png', 'origem.json'], 'o origem.json vem por último');
  assert.deepEqual(origem, {
    contrato: 'biel-origem',
    versao: 1,
    demanda: { de: 'app-design', id: 'design-pj6-d3', noBiel: 'ad:pessoal:design-pj6-d3' },
    espaco: 'pessoal',
    cliente: { slug: 'estudioexemplo', nome: 'Estúdio Exemplo' },
    formato: 'carrossel',
    data: '2026-10-28',
    titulo: 'Três erros de marca',
    cards: [{ n: 1, arquivo: '01 - Card 1.png' }, { n: 2, arquivo: '02 - Card 2.png' }, { n: 3, arquivo: '03 - Card 3.png' }],
    enviadoEm: '2026-10-24T18:00:00.000Z',
  });
  assert.equal(r.origem, true);
});

test('o origem.json da peça única e da demanda sem o Design (feita à mão): demanda nula', async () => {
  const { origemDoPost } = require('../src/core/enviar-peca.js');
  const o = origemDoPost({ peca: { slug: 'tresd', tipo: 'estatico', cliente_nome: 'loja', clickup_task_id: null }, espaco: 'loja', data: '2026-10-25', titulo: 'Impressão em resina', arquivos: ['Impressão em resina.png'], agora: new Date('2026-10-24T10:00:00Z') });
  assert.equal(o.demanda, null);
  assert.deepEqual(o.cards, [{ n: 1, arquivo: 'Impressão em resina.png' }]);
  assert.equal(o.formato, 'estatico');
  // id do ClickUp numa peça de espaço (não devia acontecer, mas não vira "do Design")
  assert.equal(origemDoPost({ peca: { slug: 'x', tipo: 'capa', cliente_nome: 'X', clickup_task_id: '86abc' }, espaco: 'x', data: '2026-10-25', titulo: 't', arquivos: ['t.png'] }).demanda, null);
});

test('sem a pasta "Posts" no espaço: não cria nem joga na raiz — avisa e nada sobe (quem cria é o Design)', () => {
  const { pastaDosPosts } = require('../src/core/drive.js');
  const pasta = (name) => ({ id: name, name, mimeType: 'application/vnd.google-apps.folder' });
  assert.equal(pastaDosPosts([pasta('2. Shorts'), pasta('1. Posts'), pasta('Posts antigos')]).name, '1. Posts', 'a de nome mais curto');
  assert.throws(() => pastaDosPosts([pasta('2. Shorts'), { id: 'a', name: 'posts.txt', mimeType: 'text/plain' }], 'Estúdio Exemplo'), /não tem a pasta "Posts".*Estúdio Exemplo.*Design.*Nada foi enviado/s);
});

// Google por espaço (26/10/2026): o envio do espaço pessoal vai pela conta Google DELE, nunca a do espaço principal.
test('o envio do espaço pessoal fala com o Drive pela conta do espaço', async () => {
  const { enviarPeca } = require('../src/core/enviar-peca.js');
  const drive = require('../src/core/drive.js');
  const vistas = [];
  const trocadas = {
    resolverDestinoDoEspaco: () => { vistas.push(['destino', drive.contaAgora()]); return { pasta: { id: 'DIA' }, caminho: 'Posts / x' }; },
    enviarArquivo: (a, p, { nome }) => { vistas.push([nome, drive.contaAgora()]); return { substituiu: false }; },
    linkDaPasta: (id) => { vistas.push(['link', drive.contaAgora()]); return `link:${id}`; },
  };
  const antes = Object.fromEntries(Object.keys(trocadas).map((k) => [k, drive[k]]));
  Object.assign(drive, trocadas);
  try {
    await enviarPeca({ pecaId: 1, data: '2026-10-28' }, {
      porId: () => ({ id: 1, slug: 'tresd', tipo: 'estatico', cliente_nome: 'loja', valores: [{ slot: 'titulo_1', valor: 'Resina' }] }),
      paraEnviar: () => [{ id: 1, tipo: 'estatico', quadro: 1, arquivo_path: '/tmp/x.png' }],
      espacoDoCliente: () => ({ slug: 'loja', nome: 'loja', clickup: false, drive: { pasta: 'P' } }),
      marcarEnviada: () => {},
    });
  } finally {
    Object.assign(drive, antes);
  }
  assert.deepEqual(vistas, [['destino', 'loja'], ['Resina.png', 'loja'], ['origem.json', 'loja'], ['link', 'loja']]);
  assert.equal(drive.contaAgora(), 'principal', 'depois do envio, a conta volta');
});

test('espaço gravado por versão anterior, com "nicho", abre igual e o campo some ao regravar', () => {
  const pasta = path.join(process.env.GERADOR_RAIZ_DADOS, 'dados', 'espacos');
  fs.writeFileSync(path.join(pasta, 'antigo.json'), JSON.stringify({ slug: 'antigo', nome: 'Antigo', cor: '#123456', ordem: 5, nicho: 'saude-estetica' }));
  const e = espacos.porSlug('antigo');
  assert.equal(e.nome, 'Antigo');
  assert.equal('nicho' in e, false);
  espacos.renomear('antigo', 'Antigo 2');
  assert.equal('nicho' in JSON.parse(fs.readFileSync(path.join(pasta, 'antigo.json'), 'utf8')), false);
  espacos.remover('antigo');
});
