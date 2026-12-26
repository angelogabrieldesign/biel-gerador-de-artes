'use strict';

/**
 * O peso só no trecho (30/09/2026, "selecionar o texto e apertar o peso e só mudar aquela frase
 * selecionada"): [700]trecho[/] no texto vira o trecho com aquele peso na arte.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `peso-trecho-${process.pid}.db`);
const render = require('../src/core/render.js');

const TEMPLATE = '<html><head></head><body><div data-slot="headline">x</div></body></html>';
const montar = (valores, extra = {}) => render.montarHtml({ clienteId: 0, templateHtml: TEMPLATE, largura: 1080, altura: 1350, valores, ...extra }).html;

test('o trecho marcado sai com o peso dele; o resto da linha, com o da linha', () => {
  const h = montar({ headline: 'O [700]lifting[/] muda o meu rosto?' });
  assert.match(h, /data-slot="headline">O <span style="font-weight:700">lifting<\/span> muda o meu rosto\?</);
});

test('convive com o itálico e com a quebra de linha', () => {
  assert.equal(render.marcarTexto('*Antes* e [300]depois[/]\nLeia'), '<em>Antes</em> e <span style="font-weight:300">depois</span><br>Leia');
});

test('só pesos de verdade (100 a 900): o resto fica como texto', () => {
  assert.equal(render.marcarTexto('[750]x[/] [abc]y[/]'), '[750]x[/] [abc]y[/]');
});

test('texto com marca nunca vira HTML solto', () => {
  assert.equal(render.marcarTexto('[700]<b>x</b>[/]'), '<span style="font-weight:700">&lt;b&gt;x&lt;/b&gt;</span>');
});

test('a marca no texto de exemplo do editor também sai na prévia', () => {
  const { atras, frente } = render.htmlDosElementos([{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, exemplo: 'Um [800]forte[/]' }], {});
  assert.match(atras + frente, /Um <span style="font-weight:800">forte<\/span>/);
});

test('o TAMANHO do trecho (23/10/2026): %80 vira font-size relativo, junto do peso e da cor', () => {
  assert.equal(render.marcarTexto('um [%80]menor[/] dois'), 'um <span style="font-size:0.8em">menor</span> dois');
  assert.equal(render.marcarTexto('[700 %130]maior[/]'), '<span style="font-weight:700;font-size:1.3em">maior</span>');
  assert.equal(render.marcarTexto('[700 #ffd400 _ %90]x[/]'), '<span style="font-weight:700;color:#ffd400;text-decoration:underline;text-underline-offset:0.12em;text-decoration-thickness:0.06em;font-size:0.9em">x</span>');
  // "%100" não é peso 100, e fica sem tamanho
  assert.equal(render.marcarTexto('[%100]igual[/]'), '<span style="">igual</span>', '"%100" não vira peso 100');
});

test('a prévia marca IGUAL ao motor: a mesma função vai como texto para o iframe', () => {
  const m = /const marcar = (function marcarTexto[\s\S]*?\n\});/.exec(render.VIVO);
  assert.ok(m, 'o VIVO leva a função do motor');
  const daPrevia = new Function(`return (${m[1].replace(/;$/, '')})`)();
  for (const t of ['*a* [700]b[/] c', 'x [700 #ffd400 _ %90]y[/]\nz', 'cor [600 accent|#edc31e]da marca[/]', '[%80]menor[/] e [%130]maior[/]', '<b>&']) {
    assert.equal(daPrevia(t), render.marcarTexto(t), t);
  }
});
