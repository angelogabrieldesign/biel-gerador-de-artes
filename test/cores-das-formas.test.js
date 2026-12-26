'use strict';

/**
 * A cor de cada forma, escolhida na peça (30/09/2026, carrossel do Figma: "todos os fundos
 * ficaram pretos … o certo é todos ficarem editáveis para eu escolher a cor").
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `cores-formas-${process.pid}.db`);
const render = require('../src/core/render.js');

const FUNDO = { id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 1080, altura: 1350, fundo: { tipo: 'cor', cor: 'background_primary|#4e4a3e', alfa: 100 } };
const FAIXA = { id: 'el-6', tipo: 'retangulo', x: 73, y: 637, largura: 935, altura: 76, fundo: { tipo: 'cor', cor: 'accent|#a70c38', alfa: 100 } };
const VEU = { id: 'el-7', tipo: 'retangulo', x: 0, y: 0, largura: 1080, altura: 600, fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: '#000000', alfa: 0, pos: 0 }, { cor: '#000000', alfa: 80, pos: 100 }] } };
const html = (extra) => render.montarHtml({ clienteId: 0, templateHtml: '<html><head></head><body></body></html>', largura: 1080, altura: 1350, valores: {}, elementos: [FUNDO, FAIXA, VEU], ...extra }).html;
const estiloDe = (h, id) => (new RegExp(`data-elemento="${id}"[^>]*style="([^"]*)"`).exec(h) || [])[1] || '';

test('a forma escolhida na peça muda de cor; as outras seguem o modelo', () => {
  const h = html({ coresElementos: { 'el-1': '#1d3a5f' } });
  assert.match(estiloDe(h, 'el-1'), /background:#1d3a5f/);
  assert.match(estiloDe(h, 'el-6'), /var\(--accent, #a70c38\)/);
});

test('a cor pode ser um token do cliente', () => {
  assert.match(estiloDe(html({ coresElementos: { 'el-6': 'text_primary' } }), 'el-6'), /var\(--text_primary\)/);
});

test('no degradê as paradas mudam de cor e mantêm a transparência', () => {
  const [veu] = render.aplicarCoresDasFormas([VEU], { 'el-7': '#a70c38' });
  assert.deepEqual(veu.fundo.paradas.map((p) => [p.cor, p.alfa]), [['#a70c38', 0], ['#a70c38', 80]]);
  assert.equal(VEU.fundo.paradas[0].cor, '#000000', 'o modelo não muda');
});

test('cor que não é cor não entra (não vira CSS solto na arte)', () => {
  const h = html({ coresElementos: { 'el-1': 'red;background:url(x)' } });
  assert.match(estiloDe(h, 'el-1'), /var\(--background_primary, #4e4a3e\)/);
});
