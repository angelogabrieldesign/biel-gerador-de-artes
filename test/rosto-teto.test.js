'use strict';

// 15/10/2026 (relato dele: "a foto vem preenchendo a tela e com um zoom travado, muito próxima"): o
// enquadramento pelo rosto calcula na medida da arte aberta e tem teto — 1,4× fora da capa, 1,8× na capa.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
process.env.GERADOR_BASE = path.join(os.tmpdir(), `rosto-teto-${process.pid}.db`);
const rosto = require('../src/core/rosto.js');
const aprendizado = require('../src/core/aprendizado.js');

// rosto pequeno numa foto deitada: pelo alvo, pediria muito zoom
rosto.comCache = () => ({ largura_px: 4000, altura_px: 2250, altura: 8, cx: 50, cy: 35 });
const alvo = { temAlvo: true, altura: 32, cx: 54, cy: 42 };

test('no card do carrossel (1080×1350) o zoom automático para em 1,4×', () => {
  const r = aprendizado.enquadrarPeloRosto('/x.jpg', alvo, { largura: 1080, altura: 1350 });
  assert.equal(r.ok, true);
  assert.equal(r.zoom, 1.4);
});

test('na capa de Reels (1080×1920) o teto é 1,8×', () => {
  const r = aprendizado.enquadrarPeloRosto('/x.jpg', alvo, { largura: 1080, altura: 1920 });
  assert.equal(r.zoom, 1.8);
});
