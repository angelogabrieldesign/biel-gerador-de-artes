'use strict';

/**
 * Duas fotos no mesmo quadro, cada uma com a sua (29/09/2026). Relato dele no antes e depois do
 * Figma: "existe uma foto em cima e embaixo; quando eu coloco uma foto ele espelha a de cima com a
 * de baixo — é para eu poder ajustar cada foto diferente".
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-quadro-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
const render = require('../src/core/render.js');

const FOTOS = [
  { id: 'el-2', tipo: 'foto', x: 0, y: 0, largura: 1080, altura: 640 },
  { id: 'el-4', tipo: 'foto', x: 0, y: 640, largura: 1080, altura: 710 },
];
const JPG = path.join(TMP, 'depois.jpg');
fs.writeFileSync(JPG, Buffer.from('jpeg de teste'));

test('a 2ª foto do layout tem a sua imagem e o seu enquadramento; sem a sua, cai na 1ª (como antes)', () => {
  const { atras, frente } = render.htmlDosElementos(FOTOS, {});
  const html = atras + frente;
  assert.match(html, /data-elemento="el-2" data-adicionado data-foto="1"[^>]*>.*background-image:var\(--foto-url\);/s);
  assert.match(html, /data-elemento="el-4" data-adicionado data-foto="2"[^>]*>.*background-image:var\(--foto-url-2, var\(--foto-url\)\)/s);
  assert.match(html, /scale\(var\(--foto-zoom-2, var\(--foto-zoom, 1\)\)\)/);
});

test('no HTML da peça: a 2ª foto sai com a imagem e o zoom dela', () => {
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: '<html><head></head><body><div class="foto"></div></body></html>', largura: 1080, altura: 1350, valores: {}, elementos: FOTOS,
    fotosExtras: { 2: { caminho: JPG, zoom: 1.4, x: 30, y: 60 }, 7: { caminho: '/não/existe.jpg' }, x: { zoom: 2 } } });
  assert.match(html, /--foto-url-2: url\(data:image\/jpeg;base64,/);
  assert.match(html, /--foto-zoom-2: 1\.400;/);
  assert.match(html, /--foto-x-2: 30\.0%;/);
  assert.doesNotMatch(html, /--foto-zoom-x/, 'chave que não é número de foto é ignorada');
  assert.match(html, /--foto-url-7: none;/, 'arquivo que sumiu vira "none", não quebra');
});
