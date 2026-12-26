'use strict';

/**
 * As opções (Story 1.2, Epic 001, 23/09/2026). Render falso por `deps`: aqui se prova a
 * regra — quais modelos, quantos navegadores, o que conta como "coube" —, não o Chromium.
 * O render de verdade é conferido rodando `opcoes` com o Dr. Exemplo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_TESTE = path.join(os.tmpdir(), `gerador-opcoes-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const base = require('../src/core/store/base.js');
const opcoes = require('../src/core/opcoes.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
});

const lerModelo = (tipo, codigo) => ({
  ...JSON.parse(fs.readFileSync(path.join(__dirname, `../templates/${tipo}/${codigo}.json`), 'utf8')),
  html_path: '/nao/importa.html',
  escolhas: null,
});
const MODELOS = [lerModelo('capa', 'tpl-capa-02'), lerModelo('capa', 'tpl-capa-03'), lerModelo('capa', 'tpl-capa-05')];

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('op-exemplo', 'Dr. Exemplo', 1)");
const cliente = base.consultarUm("SELECT id, slug, nome FROM cliente WHERE slug = 'op-exemplo'");
base.executar(
  `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, '/tmp/op.jpg', 'retrato', 0, 1)`,
  cliente.id,
);

const MATERIAL = {
  cliente,
  frase: 'A massa que descansava virou o pão que faltava',
  foto: { caminho: '/tmp/op.jpg', fotoId: 1, origem: 'acervo' },
  autor: { nome: 'Dr. Exemplo', handle: '@dr_exemplo' },
  tarefa: null,
  avisos: [],
};

const MEDIDA_BOA = {
  slots: [{ slot: 'headline', transbordou: false, forae: false }],
  fontes: [{ slot: 'headline', disponivel: true }],
  ajustes: [{ slot: 'destaque', de: 164, para: 164, coube: true }],
};

/** Render de mentira que conta tudo o que acontece. */
function falso({ medidas = () => MEDIDA_BOA } = {}) {
  const conta = { navegadores: 0, fechados: 0, renders: 0, reducoes: 0, navegadorUsado: new Set() };
  const deps = {
    compativeis: () => MODELOS,
    abrirNavegador: async () => {
      conta.navegadores++;
      const nav = { id: conta.navegadores, close: async () => { conta.fechados++; } };
      return nav;
    },
    versaoParaRender: (c) => { conta.reducoes++; return { caminho: c }; },
    lerTemplate: () => '<html></html>',
    montarHtml: () => ({ html: '<html></html>', avisos: [] }),
    renderizar: async ({ saida, navegador }) => {
      conta.renders++;
      conta.navegadorUsado.add(navegador);
      return { arquivo: saida, medidas: medidas(saida) };
    },
  };
  return { conta, deps };
}

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'opcoes-'));

test('modelo amarrado a OUTRO cliente nunca entra; o do próprio, sim', () => {
  assert.equal(opcoes.servePara({ amarracao: 'universal', criado_para: null }, 7), true);
  assert.equal(opcoes.servePara({ amarracao: 'brand_bound', criado_para: 7 }, 7), true);
  assert.equal(opcoes.servePara({ amarracao: 'brand_bound', criado_para: 8 }, 7), false);
});

test('um navegador só para todas as opções, e ele fecha no fim', async () => {
  const { conta, deps } = falso();
  const r = await opcoes.gerarOpcoes(MATERIAL, { pasta }, deps);
  assert.equal(r.length, 3);
  assert.equal(conta.navegadores, 1);
  assert.equal(conta.renders, 3);
  assert.equal(conta.navegadorUsado.size, 1);
  assert.equal(conta.fechados, 1);
  assert.ok(r.every((e) => e.arquivo && e.coube && !e.fonteTrocada));
});

test('a foto é reduzida uma vez, não uma por modelo', async () => {
  const { conta, deps } = falso();
  await opcoes.gerarOpcoes(MATERIAL, { pasta }, deps);
  assert.equal(conta.reducoes, 1);
});

test('sem frase: as opções vêm com o problema e sem imagem, e nada renderiza', async () => {
  const { conta, deps } = falso();
  const r = await opcoes.gerarOpcoes({ ...MATERIAL, frase: null }, { pasta }, deps);
  assert.equal(r.length, 3);
  assert.ok(r.every((e) => e.arquivo === null && e.problemas.length > 0));
  assert.equal(conta.navegadores, 0);
  assert.equal(conta.renders, 0);
});

test('não coube e fonte trocada aparecem na opção', async () => {
  const { deps } = falso({
    medidas: (saida) =>
      saida.endsWith('tpl-capa-02.png')
        ? { ...MEDIDA_BOA, ajustes: [{ slot: 'destaque', de: 164, para: 90, coube: false }] }
        : saida.endsWith('tpl-capa-03.png')
          ? { ...MEDIDA_BOA, fontes: [{ slot: 'headline', disponivel: false }] }
          : { ...MEDIDA_BOA, ajustes: [{ slot: 'destaque', de: 164, para: 140, coube: true }] },
  });
  const r = await opcoes.gerarOpcoes(MATERIAL, { pasta }, deps);
  const por = Object.fromEntries(r.map((e) => [e.modelo.codigo, e]));
  assert.equal(por['tpl-capa-02'].coube, false);
  assert.equal(por['tpl-capa-03'].fonteTrocada, true);
  assert.equal(por['tpl-capa-05'].coube, true);
  assert.equal(por['tpl-capa-05'].ajustado, true);
});

test('opção não é peça: base de peças e rodízio de fotos intactos', async () => {
  const antes = {
    pecas: base.consultarUm('SELECT COUNT(*) AS n FROM peca').n,
    foto: base.consultarUm('SELECT vezes_usada, ultimo_uso FROM foto WHERE cliente_id = ?', cliente.id),
  };
  const { deps } = falso();
  await opcoes.gerarOpcoes(MATERIAL, { pasta }, deps);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, antes.pecas);
  assert.deepEqual(
    base.consultarUm('SELECT vezes_usada, ultimo_uso FROM foto WHERE cliente_id = ?', cliente.id),
    antes.foto,
  );
});

test('carrossel: a opção é o carrossel inteiro, um PNG por quadro, seta só até o penúltimo', async () => {
  const carrossel = {
    ...JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.json'), 'utf8')),
    html_path: '/nao/importa.html',
    escolhas: null,
  };
  const { conta, deps } = falso();
  const classes = [];
  deps.compativeis = () => [carrossel];
  deps.montarHtml = (o) => { classes.push(o.classes); return { html: '<html></html>', avisos: [] }; };
  const m = { ...MATERIAL, tipo: 'carrossel', quadros: ['Gancho do teste', '', 'Marque sua consulta'] };
  const r = await opcoes.gerarOpcoes(m, { tipo: 'carrossel', pasta }, deps);
  assert.equal(r.length, 1);
  assert.equal(r[0].arquivos.length, 3);
  assert.equal(r[0].quadros.length, 3);
  assert.deepEqual(r[0].problemas, [], 'um quadro vazio não pode derrubar o carrossel');
  assert.deepEqual(classes, ['', '', 'sem-seta']);
  assert.equal(conta.navegadores, 1);
});

test('carrossel: cada quadro usa a foto do próprio card; sem ela, a foto geral', async () => {
  const carrossel = {
    ...JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.json'), 'utf8')),
    html_path: '/nao/importa.html',
    escolhas: null,
  };
  const { deps } = falso();
  const fotosUsadas = [];
  deps.compativeis = () => [carrossel];
  deps.montarHtml = (o) => { fotosUsadas.push(o.fotoPath); return { html: '<html></html>', avisos: [] }; };
  const m = { ...MATERIAL, tipo: 'carrossel', quadros: ['a', 'b'], fotosQuadros: ['/tmp/card1.jpg', null] };
  await opcoes.gerarOpcoes(m, { tipo: 'carrossel', pasta }, deps);
  assert.deepEqual(fotosUsadas, ['/tmp/card1.jpg', '/tmp/op.jpg']);
});

// ------------------------------------------- não repetir o modelo (Story 1.7)

test('o modelo da última peça vai para o FIM da grade, marcado', async () => {
  const { deps } = falso();
  deps.ultimoModelo = () => 'tpl-capa-02';
  const r = await opcoes.gerarOpcoes(MATERIAL, { pasta }, deps);
  assert.deepEqual(r.map((e) => e.modelo.codigo), ['tpl-capa-03', 'tpl-capa-05', 'tpl-capa-02']);
  assert.deepEqual(r.map((e) => e.repetida), [false, false, true]);
});

test('ultimoModelo: a peça mais recente DAQUELE tipo', () => {
  const modelos = require('../src/core/modelos.js');
  const pecas = require('../src/core/pecas.js');
  modelos.sincronizar();
  const id = (c) => modelos.porCodigo(c).id;
  assert.equal(pecas.ultimoModelo(cliente.id, 'capa'), null);
  pecas.registrar({ clienteId: cliente.id, templateId: id('tpl-capa-02'), tipo: 'capa', arquivo: '/tmp/a.png' });
  pecas.registrar({ clienteId: cliente.id, templateId: id('tpl-capa-03'), tipo: 'capa', arquivo: '/tmp/b.png' });
  pecas.registrar({ clienteId: cliente.id, templateId: id('tpl-carrossel-01'), tipo: 'carrossel', arquivo: '/tmp/c.png' });
  assert.equal(pecas.ultimoModelo(cliente.id, 'capa'), 'tpl-capa-03');
  assert.equal(pecas.ultimoModelo(cliente.id, 'carrossel'), 'tpl-carrossel-01');
});

test('renderizarModelo (Story 9.1a): a extração não muda o que a opção manda ao motor', async () => {
  // o que gerarOpcoes manda ao montarHtml/renderizar para um carrossel de 2 quadros…
  const chamadas = [];
  const { deps } = falso();
  const registrar = { ...deps, montarHtml: (a) => { chamadas.push(['html', a]); return { html: `<p>${a.quadro?.atual}</p>`, avisos: a.quadro?.atual === 1 ? ['aviso do 1º'] : ['aviso do 2º'] }; }, renderizar: async (a) => { chamadas.push(['png', { ...a, navegador: !!a.navegador }]); return { arquivo: a.saida, medidas: MEDIDA_BOA }; } };
  const [op] = await opcoes.gerarOpcoes({ ...MATERIAL, quadros: ['Um', 'Dois'] }, { tipo: 'carrossel', pasta }, { ...registrar, compativeis: () => [MODELOS[0]] });
  assert.deepEqual(op.arquivos.map((a) => path.basename(a)), [`${MODELOS[0].codigo}-01.png`, `${MODELOS[0].codigo}-02.png`]);
  assert.ok(op.avisos.includes('aviso do 1º') && !op.avisos.includes('aviso do 2º'), 'só os avisos do 1º quadro, como antes');
  // …é o mesmo que renderizarModelo manda, chamado direto com as mesmas telas
  const daOpcao = structuredClone(chamadas);
  const diretas = [];
  const r = await opcoes.renderizarModelo(
    { modelo: MODELOS[0], clienteId: cliente.id, telas: [{ valores: daOpcao[0][1].valores, fotoPath: '/tmp/op.jpg' }, { valores: daOpcao[2][1].valores, fotoPath: '/tmp/op.jpg' }], carrossel: true, destino: pasta, navegador: { id: 1 } },
    { ...registrar, montarHtml: (a) => { diretas.push(['html', a]); return registrar.montarHtml(a); }, renderizar: async (a) => { diretas.push(['png', { ...a, navegador: !!a.navegador }]); return { arquivo: a.saida, medidas: MEDIDA_BOA }; } },
  );
  assert.deepEqual(diretas, daOpcao, 'mesmos argumentos, na mesma ordem');
  assert.deepEqual(diretas.map(([k, a]) => [k, k === 'html' ? [a.classes, a.quadro] : path.basename(a.saida)]), [
    ['html', ['', { atual: 1, total: 2 }]], ['png', `${MODELOS[0].codigo}-01.png`],
    ['html', ['sem-seta', { atual: 2, total: 2 }]], ['png', `${MODELOS[0].codigo}-02.png`],
  ]);
  assert.deepEqual(r.nota, { coube: true, fonteTrocada: false, ajustado: false, ajustes: [...MEDIDA_BOA.ajustes, ...MEDIDA_BOA.ajustes] }, "um ajuste por quadro");
});
