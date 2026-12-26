'use strict';

/** Texto fixo (29/09/2026, "deixar elementos fixos travados, como textos fixos"): sai sempre igual. */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `fixo-${process.pid}.db`);
const render = require('../src/core/render.js');

test('no PNG, o texto fixo sai com o texto do modelo — a copy não entra nele nem por engano', () => {
  const elementos = [
    { id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, exemplo: 'ANTES', fixo: true },
    { id: 'el-2', tipo: 'texto', slot: 'titulo_2', x: 0, y: 200, largura: 500, exemplo: 'exemplo da prévia' },
  ];
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: '<html><head></head><body></body></html>', largura: 1080, altura: 1350, valores: { titulo_1: 'copy por engano' }, elementos });
  assert.match(html, /data-slot="titulo_1"[^>]*>ANTES</);
  assert.doesNotMatch(html, /copy por engano/);
  assert.doesNotMatch(html, /exemplo da prévia/, 'o texto comum sem copy continua saindo vazio no PNG');
});

// ── a caixa do texto (29/09/2026, "ajustar o tamanho da caixa de texto, predefinido no editor, e
// poder ajustar quando estamos montando o conteúdo") ──
test('a caixa do modelo tem altura de verdade; a da peça passa por cima só naquela peça', () => {
  const elementos = [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, altura: 200, exemplo: 'x' }];
  const base = { clienteId: 0, templateHtml: '<html><head></head><body></body></html>', largura: 1080, altura: 1350, valores: { titulo_1: 'Uma frase' }, elementos };
  const doModelo = render.montarHtml(base).html;
  assert.match(doModelo, /data-elemento="el-1"[^>]*style="[^"]*width:500px[^"]*height:200px/);
  assert.match(doModelo, /data-caber-altura="200"/);
  const daPeca = render.montarHtml({ ...base, caixas: { titulo_1: { largura: 700, altura: 320 } } }).html;
  assert.match(daPeca, /width:700px[^"]*height:320px/);
  assert.match(daPeca, /data-caber-altura="320"/);
  assert.deepEqual(elementos[0].largura, 500, 'o modelo não muda');
});

// ── cada canto com o seu raio (29/09/2026, "separar quando eu mexo nos cantos") ──
test('forma com um raio por canto: ↖ ↗ ↘ ↙ na arte', () => {
  const { atras, frente } = render.htmlDosElementos([{ id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 400, altura: 200, fundo: { tipo: 'cor', cor: '#ff0000', alfa: 100 }, raio: 0, raios: [40, 40, 0, 0] }], {});
  assert.match(atras + frente, /border-radius:40px 40px 0px 0px/);
});
