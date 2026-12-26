'use strict';

/**
 * O antes e depois do material vem numa imagem só (antes em cima, depois embaixo, com um filete).
 * O corte tem que cair NO filete — e, sem filete, no meio. Imagens sintéticas: nada de cliente.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acharCorte } = require('../src/core/dividir-foto.js');

/** Imagem de teste: ruído (a "foto") com um filete de cor lisa entre as linhas [a, b). */
function imagem(largura, altura, { filete = null, cor = 255 } = {}) {
  const px = new Uint8Array(largura * altura * 4);
  let s = 7;
  const aleatorio = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 255;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const i = (y * largura + x) * 4;
      const v = filete && y >= filete[0] && y < filete[1] ? cor : aleatorio();
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  return px;
}

test('corta no filete branco, deixando ele de fora das duas metades', () => {
  const r = acharCorte(imagem(200, 400, { filete: [206, 212] }), 200, 400);
  assert.deepEqual(r, { corteCima: 206, corteBaixo: 212, achouDivisoria: true });
});

test('filete preto, fora do meio exato, também', () => {
  const r = acharCorte(imagem(300, 600, { filete: [250, 254], cor: 0 }), 300, 600);
  assert.deepEqual([r.corteCima, r.corteBaixo, r.achouDivisoria], [250, 254, true]);
});

test('sem filete (duas fotos coladas): o meio exato', () => {
  const r = acharCorte(imagem(200, 401), 200, 401);
  assert.deepEqual(r, { corteCima: 201, corteBaixo: 201, achouDivisoria: false });
});
