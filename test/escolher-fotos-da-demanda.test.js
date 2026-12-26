'use strict';

/**
 * As fotos da demanda preparada pelo lote (Story 9.1a, 20/10/2026). Base temporária de verdade
 * (o portão do acervo é SQL: paciente = 0 AND classificada = 1); Drive falso por `deps`.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-lote-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

const base = require('../src/core/store/base.js');
const fotos = require('../src/core/fotos.js');
const { escolherFotosDaDemanda } = require('../src/core/escolher-fotos-da-demanda.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('lote-ana', 'Dra. Ana Lote', 1)");
const ana = base.consultarUm("SELECT id, slug, nome FROM cliente WHERE slug = 'lote-ana'");
const foto = (arquivo, { paciente = 0, classificada = 1, uso = null } = {}) =>
  base.executar('INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada, ultimo_uso) VALUES (?, ?, ?, ?, ?, ?)', ana.id, `/acervo/${arquivo}`, 'retrato', paciente, classificada, uso);
foto('paciente.jpg', { paciente: 1 });
foto('nao-olhada.jpg', { classificada: 0 });
foto('a.jpg', { uso: '2026-10-01' });
foto('b.jpg');
foto('c.jpg', { uso: '2026-09-01' });

/** Drive falso: baixar devolve um caminho previsível e conta as chamadas. */
function drive({ pasta = [], usadas = {}, meta = {} } = {}) {
  const conta = { baixadas: [] };
  return {
    conta,
    deps: {
      baixarFoto: (tarefa, id, nome) => { conta.baixadas.push(id); return `/demandas/${tarefa}/${id}-${nome}`; },
      metadados: (id) => meta[id] || { mimeType: 'image/jpeg', size: 1000, name: `${id}.jpg` },
      listarArquivos: () => pasta,
      jaUsadas: () => usadas,
      aleatorio: () => 0.42,
    },
  };
}
const novoLote = () => ({ acervo: new Set(), drive: new Set() });
const ID = (n) => `drive${String(n).padStart(20, '0')}`;

test('acervo: nunca paciente nem não classificada; a sem uso há mais tempo primeiro; uma diferente por card', () => {
  const { deps } = drive();
  const r = escolherFotosDaDemanda({ demanda: { id: 't1' }, cliente: ana, carrossel: true, soTexto: [false, false, false], lote: novoLote() }, deps);
  assert.deepEqual(r.cards.map((c) => c.nome), ['b.jpg', 'c.jpg', 'a.jpg']);
  for (const c of r.cards) {
    assert.equal(c.escolhidaPeloApp, true, 'selo de foto escolhida pelo app');
    assert.equal(c.de, 'acervo do cliente');
    assert.doesNotMatch(c.nome, /paciente|nao-olhada/);
  }
});

test('escolherFotos: o portão vale mesmo pedindo mais do que existe, e respeita o evitar', () => {
  const todas = fotos.escolherFotos(ana.id, 10);
  assert.deepEqual(todas.map((f) => path.basename(f.arquivo_path)), ['b.jpg', 'c.jpg', 'a.jpg']);
  const semB = fotos.escolherFotos(ana.id, 10, { evitar: [todas[0].id] });
  assert.deepEqual(semB.map((f) => path.basename(f.arquivo_path)), ['c.jpg', 'a.jpg']);
  assert.deepEqual(fotos.escolherFotos(ana.id, 0), []);
});

test('card "só texto" não recebe foto', () => {
  const { deps } = drive();
  const r = escolherFotosDaDemanda({ demanda: { id: 't2' }, cliente: ana, carrossel: true, soTexto: [false, true, false], lote: novoLote() }, deps);
  assert.equal(r.cards[1], null);
  assert.ok(r.cards[0] && r.cards[2]);
});

test('a foto da copy vem primeiro e SEM selo; a geral cobre os cards sem a sua', () => {
  const { deps } = drive();
  const demanda = { id: 't3', fotosDosQuadros: [ID(1), null, null], foto: { fileId: ID(2), nome: 'geral.jpg', de: 'foto escolhida' } };
  const r = escolherFotosDaDemanda({ demanda, cliente: ana, carrossel: true, soTexto: [false, false, true], lote: novoLote() }, deps);
  assert.equal(r.cards[0].de, 'copy (foto do card)');
  assert.equal(r.cards[0].escolhidaPeloApp, false);
  assert.equal(r.cards[1].de, 'copy');
  assert.match(r.cards[1].caminho, /geral\.jpg$/);
  assert.equal(r.cards[2], null);
  assert.equal(r.mapaDoDrive[r.cards[0].caminho], ID(1));
});

test('o link do card que é vídeo não entra como foto', () => {
  const { deps } = drive({ meta: { [ID(9)]: { mimeType: 'video/mp4', size: 10 } } });
  const r = escolherFotosDaDemanda({ demanda: { id: 't4', fotosDosQuadros: [ID(9)] }, cliente: ana, carrossel: true, soTexto: [false], lote: novoLote() }, deps);
  assert.equal(r.cards[0].de, 'acervo do cliente');
  assert.ok(r.avisos.some((a) => /video\/mp4/.test(a)));
});

test('lado a lado (peça única) vence a foto geral, como na tela', () => {
  const { deps } = drive();
  const demanda = { id: 't5', foto: { fileId: ID(2), nome: 'geral.jpg', de: 'foto' }, ladoALado: { modo: 'rosto', esquerda: { fileId: ID(3) }, direita: { fileId: ID(4) } } };
  const r = escolherFotosDaDemanda({ demanda, cliente: ana, carrossel: false, soTexto: [false], lote: novoLote() }, deps);
  assert.equal(r.ladoALado.modo, 'rosto');
  assert.equal(r.cards[0].de, 'copy (lado a lado)');
  assert.match(r.ladoALado.direita, new RegExp(ID(4)));
});

test('pasta da copy: só quando a copy pede; sorteada, com selo e origem; evita as já usadas', () => {
  const pasta = [1, 2, 3, 4].map((n) => ({ id: ID(10 + n), nome: `p${n}.jpg`, tipo: 'imagem' }));
  const { deps } = drive({ pasta, usadas: { [ID(11)]: { tarefa: 'velha', quando: '2026-10-01' } } });
  const demanda = { id: 't6', fotosDaPasta: { url: 'https://drive.google.com/drive/folders/x' } };
  const r = escolherFotosDaDemanda({ demanda, cliente: ana, carrossel: true, soTexto: [false, false, false], lote: novoLote() }, deps);
  for (const c of r.cards) {
    assert.equal(c.de, 'pasta da copy');
    assert.equal(c.escolhidaPeloApp, true);
    assert.notEqual(c.driveId, ID(11), 'a já usada só volta se faltar');
  }
  assert.equal(new Set(r.cards.map((c) => c.driveId)).size, 3, 'distintas');
});

test('pasta com menos fotos que cards repete e avisa', () => {
  const pasta = [{ id: ID(21), nome: 'unica.jpg', tipo: 'imagem' }];
  const { deps } = drive({ pasta });
  const r = escolherFotosDaDemanda({ demanda: { id: 't7', fotosDaPasta: { url: 'u' } }, cliente: ana, carrossel: true, soTexto: [false, false], lote: novoLote() }, deps);
  assert.deepEqual(r.cards.map((c) => c.driveId), [ID(21), ID(21)]);
  assert.ok(r.avisos.some((a) => /repeti/.test(a)));
});

test('sem pedido da copy, a pasta de material genérica NÃO é usada (caminho seguro): vai ao acervo', () => {
  let listou = false;
  const { deps } = drive();
  const r = escolherFotosDaDemanda({ demanda: { id: 't8', links: [{ tipo: 'pasta', url: 'https://drive.google.com/drive/folders/generica' }] }, cliente: ana, carrossel: false, soTexto: [false], lote: novoLote() }, { ...deps, listarArquivos: () => { listou = true; return []; } });
  assert.equal(listou, false);
  assert.equal(r.cards[0].de, 'acervo do cliente');
});

test('duas demandas do mesmo cliente no mesmo lote não repetem foto do acervo', () => {
  const { deps } = drive();
  const lote = novoLote();
  const a = escolherFotosDaDemanda({ demanda: { id: 'x1' }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  const b = escolherFotosDaDemanda({ demanda: { id: 'x2' }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  const c = escolherFotosDaDemanda({ demanda: { id: 'x3' }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  assert.deepEqual([a, b, c].map((r) => r.cards[0].nome), ['b.jpg', 'c.jpg', 'a.jpg']);
  // a quarta já não tem foto nova: repete, avisando, em vez de deixar o card vazio
  const d = escolherFotosDaDemanda({ demanda: { id: 'x4' }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  assert.ok(d.cards[0]);
  assert.ok(d.avisos.some((x) => /repeti foto de outra demanda do lote/.test(x)));
});

test('duas demandas do mesmo cliente no mesmo lote não repetem foto da pasta', () => {
  const pasta = [1, 2].map((n) => ({ id: ID(30 + n), nome: `q${n}.jpg`, tipo: 'imagem' }));
  const { deps } = drive({ pasta });
  const lote = novoLote();
  const a = escolherFotosDaDemanda({ demanda: { id: 'y1', fotosDaPasta: { url: 'u' } }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  const b = escolherFotosDaDemanda({ demanda: { id: 'y2', fotosDaPasta: { url: 'u' } }, cliente: ana, carrossel: false, soTexto: [false], lote }, deps);
  assert.notEqual(a.cards[0].driveId, b.cards[0].driveId);
});

test('cliente sem foto classificada: card sem foto e aviso para escolher no Material', () => {
  base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('lote-sem', 'Dr. Sem Foto', 1)");
  const sem = base.consultarUm("SELECT id, slug FROM cliente WHERE slug = 'lote-sem'");
  base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, '/p.jpg', 'paciente', 1, 1)", sem.id);
  const { deps } = drive();
  const r = escolherFotosDaDemanda({ demanda: { id: 'z' }, cliente: sem, carrossel: false, soTexto: [false], lote: novoLote() }, deps);
  assert.equal(r.cards[0], null, 'a foto de paciente não entra nem quando é a única');
  assert.ok(r.avisos.some((a) => /sem foto: escolha no Material da tarefa/.test(a)));
});

test('jaUsadas: o mesmo resultado do canal `fotos-ja-usadas`', () => {
  base.executar("INSERT INTO template (codigo, nome, tipo, largura, altura, html_path) VALUES ('tpl-ju', 'ju', 'capa', 1080, 1920, '/x.html')");
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-ju'");
  const peca = (tarefa, quando, estado) => base.executar("INSERT INTO peca (cliente_id, template_id, tipo, clickup_task_id, gerado_em, estado) VALUES (?, ?, 'capa', ?, ?, ?)", ana.id, tpl.id, tarefa, quando, estado);
  peca('ta', '2026-10-01 10:00', JSON.stringify({ fotosDoDrive: ['d1', 'd2'], nomeDemanda: 'Demanda A' }));
  peca('tb', '2026-10-02 10:00', JSON.stringify({ fotosDoDrive: ['d2'] }));
  peca('tc', '2026-10-03 10:00', '{fotosDoDrive quebrado');
  assert.deepEqual(fotos.jaUsadas('lote-ana', 'tb'), { d1: { tarefa: 'ta', quando: '2026-10-01 10:00', demanda: 'Demanda A' }, d2: { tarefa: 'ta', quando: '2026-10-01 10:00', demanda: 'Demanda A' } });
  assert.equal(fotos.jaUsadas('lote-ana').d2.tarefa, 'tb', 'a mais recente vence');
  assert.deepEqual(fotos.jaUsadas('ninguem'), {});
});

test('a "foto" da copy que é vídeo não é baixada nem vira foto: aviso e segue a ordem (prova real, 20/10)', () => {
  const { deps, conta } = drive({ meta: { [ID(40)]: { mimeType: 'video/mp4', size: 62_000_000 } } });
  const r = escolherFotosDaDemanda({ demanda: { id: 'v1', foto: { fileId: ID(40), nome: 'x.jpg', de: 'foto' } }, cliente: ana, carrossel: false, soTexto: [false], lote: novoLote() }, deps);
  assert.deepEqual(conta.baixadas, []);
  assert.equal(r.cards[0].de, 'acervo do cliente');
  assert.ok(r.avisos.some((a) => /video\/mp4, não foto/.test(a)));
});

// QA (Quinn, 20/10/2026): o caso acima monta a demanda à mão. Este parte da DESCRIÇÃO da copy, lida
// por `clickup.lerDemanda` (fetch falso, sem rede), e prova que "pasta da copy" é só a pasta que a
// copy mandou usar — nunca a pasta de MATERIAL genérica da tarefa (antes e depois, risco de paciente).
test('ponta a ponta: a pasta de MATERIAL genérica nunca é listada; só a que a copy mandou usar', async () => {
  const clickup = require('../src/core/clickup.js');
  const GEN = 'GENERICA0000000000000000000000';
  const COPY = 'DACOPY00000000000000000000000';
  const tarefa = (descricao) => ({ id: 'tqa', name: '21/10 (Terça) Carrossel | Dra. Ana Lote', url: 'u', status: { status: 'a fazer' }, markdown_description: descricao, attachments: [] });
  const fetchOriginal = global.fetch;
  const envOriginal = process.env.CLICKUP_API_KEY;
  process.env.CLICKUP_API_KEY = 'pk_falso_para_teste';
  const ler = async (descricao) => {
    global.fetch = async () => ({ ok: true, text: async () => JSON.stringify(tarefa(descricao)) });
    try { return await clickup.lerDemanda('tqa', { comentarios: false }); } finally { global.fetch = fetchOriginal; }
  };
  try {
    const listadas = [];
    const { deps } = drive();
    const listar = (url) => { listadas.push(url); return [1, 2, 3].map((n) => ({ id: ID(70 + n), nome: `q${n}.jpg`, tipo: 'imagem' })); };

    // 1. só a pasta de material: não é "pasta da copy"; nada listado; acervo, nunca paciente
    const soMaterial = await ler(`### 📁 MATERIAL\nPasta do cliente: https://drive.google.com/drive/folders/${GEN}\n\n**CARD 1:** Título um\n**CARD 2:** Título dois`);
    assert.equal(soMaterial.fotosDaPasta, null);
    assert.ok(soMaterial.todosOsLinks.some((l) => l.url.includes(GEN)), 'a pasta genérica está na tarefa');
    const r1 = escolherFotosDaDemanda({ demanda: soMaterial, cliente: ana, carrossel: true, soTexto: [false, false], lote: novoLote() }, { ...deps, listarArquivos: listar });
    assert.deepEqual(listadas, []);
    for (const c of r1.cards) {
      assert.equal(c.de, 'acervo do cliente');
      assert.doesNotMatch(c.nome, /paciente|nao-olhada/);
    }

    // 2. material genérico + "usar as fotos dessa pasta": a listada é a da copy, nunca a genérica
    const comPedido = await ler(`### 📁 MATERIAL\nPasta do cliente: https://drive.google.com/drive/folders/${GEN}\nUsar as fotos dessa pasta: https://drive.google.com/drive/folders/${COPY}\n\n**CARD 1:** Título um\n**CARD 2:** Título dois`);
    assert.equal(comPedido.fotosDaPasta.id, COPY);
    const r2 = escolherFotosDaDemanda({ demanda: comPedido, cliente: ana, carrossel: true, soTexto: [false, false], lote: novoLote() }, { ...deps, listarArquivos: listar });
    assert.equal(listadas.length, 1);
    assert.match(listadas[0], new RegExp(COPY));
    assert.doesNotMatch(listadas[0], new RegExp(GEN));
    for (const c of r2.cards) assert.equal(c.de, 'pasta da copy');
  } finally {
    global.fetch = fetchOriginal;
    if (envOriginal === undefined) delete process.env.CLICKUP_API_KEY; else process.env.CLICKUP_API_KEY = envOriginal;
  }
});

// 21/10/2026, pedido dele: "Imagem de IA de pessoa X — deixa a foto vaga para eu adicionar; outra pede a
// foto da doutora — puxa da pasta do cliente"
test('card que pede imagem de fora: a imagem-espaço "FOTO A DEFINIR", nunca a foto do cliente', () => {
  const { CAMINHO, eFotoVaga } = require('../src/core/foto-vaga.js');
  const { deps } = drive();
  const r = escolherFotosDaDemanda({
    demanda: { id: 't-fora' }, cliente: ana, carrossel: true, soTexto: [false, false, false],
    fotoPedida: [{ tipo: 'fora', texto: 'Imagem de IA de pessoa sorrindo' }, { tipo: 'cliente', texto: 'Foto da Dra. Ana' }, null],
    lote: novoLote(),
  }, deps);
  assert.equal(r.cards[0].caminho, CAMINHO);
  assert.equal(r.cards[0].vaga, 'Imagem de IA de pessoa sorrindo');
  assert.equal(r.cards[0].escolhidaPeloApp, false);
  assert.ok(eFotoVaga(r.cards[0].caminho));
  // os outros dois recebem do acervo do cliente, e nenhum deles é a imagem-espaço
  for (const c of r.cards.slice(1)) { assert.ok(c && !eFotoVaga(c.caminho)); assert.equal(c.de, 'acervo do cliente'); }
  assert.ok(r.avisos.some((a) => /card 1: a copy pede "Imagem de IA de pessoa sorrindo"/.test(a)));
});

test('a foto geral da copy NÃO vai para o card que pede imagem de fora', () => {
  const { eFotoVaga } = require('../src/core/foto-vaga.js');
  const { deps } = drive();
  const geral = path.join(TMP, 'geral.jpg');
  fs.writeFileSync(geral, 'x');
  const r = escolherFotosDaDemanda({
    demanda: { id: 't-geral', foto: { fileId: 'g1', de: 'link' } }, cliente: ana, carrossel: true, soTexto: [false, false],
    fotoPedida: [null, { tipo: 'fora', texto: 'Foto da Pessoa Exemplo Sete' }],
    lote: novoLote(),
  }, { ...deps, metadados: () => ({ mimeType: 'image/jpeg', size: 10 }), baixarFoto: () => geral });
  assert.ok(eFotoVaga(r.cards[1].caminho));
  assert.ok(!eFotoVaga(r.cards[0].caminho));
});

test('card "só texto" continua sem foto mesmo que a copy peça imagem de fora', () => {
  const { deps } = drive();
  const r = escolherFotosDaDemanda({ demanda: { id: 't-st' }, cliente: ana, carrossel: true, soTexto: [true], fotoPedida: [{ tipo: 'fora', texto: 'Imagem de IA' }], lote: novoLote() }, deps);
  assert.equal(r.cards[0], null);
});
