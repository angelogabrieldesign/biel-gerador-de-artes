'use strict';

// Story 8.11 (15/10/2026): nitidez, assinatura e grupos de fotos parecidas, em imagens sintéticas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/core/culling.js');

const W = 96, H = 96;
/** Uma cena: um círculo claro num fundo com degradê; `borrar` desfoca; `brilho` soma; `dx` desloca. */
function cena({ borrar = 0, brilho = 0, dx = 0, outra = false } = {}) {
  const g = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fundo = outra ? (x * 2.5) % 255 : y * 1.5;
    const dentro = outra ? (x % 24 < 12) !== (y % 24 < 12) : (x - 48 - dx) ** 2 + (y - 40) ** 2 < 22 ** 2;
    g[y * W + x] = Math.min(255, (dentro ? 230 : fundo) + brilho);
  }
  let atual = g;
  for (let p = 0; p < borrar; p++) {
    const novo = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { s += atual[yy * W + xx]; n++; } }
      novo[y * W + x] = s / n;
    }
    atual = novo;
  }
  const bgra = new Uint8Array(W * H * 4);
  for (let i = 0; i < atual.length; i++) { bgra[i * 4] = bgra[i * 4 + 1] = bgra[i * 4 + 2] = atual[i]; bgra[i * 4 + 3] = 255; }
  return bgra;
}

test('a foto nítida mede mais que a mesma foto borrada', () => {
  const nitida = c.analisar(cena(), W, H).nitidez;
  const borrada = c.analisar(cena({ borrar: 3 }), W, H).nitidez;
  assert.ok(nitida > borrada * 2, `${nitida} × ${borrada}`);
});

test('a mesma cena com outro brilho ou um passo de lado é parecida; outra cena não', () => {
  const a = c.analisar(cena(), W, H).assinatura;
  assert.ok(c.semelhanca(a, c.analisar(cena({ brilho: 20 }), W, H).assinatura) > 0.97);
  assert.ok(c.semelhanca(a, c.analisar(cena({ dx: 2 }), W, H).assinatura) > 0.93);
  assert.ok(c.semelhanca(a, c.analisar(cena({ outra: true }), W, H).assinatura) < 0.5);
});

test('fotos seguidas parecidas viram um grupo, e a mais nítida é a melhor', () => {
  const f = (id, o, quando) => ({ id, quando, ...c.analisar(cena(o), W, H) });
  const r = c.agrupar([f('a', { borrar: 2 }, 1000), f('b', {}, 2000), f('c', { borrar: 1, dx: 1 }, 3000), f('d', { outra: true }, 4000)]);
  assert.equal(r.a.grupo, r.b.grupo);
  assert.equal(r.b.grupo, r.c.grupo);
  assert.notEqual(r.d.grupo, r.a.grupo);
  assert.equal(r.a.tamanho, 3);
  assert.equal(r.b.melhor, true);
  assert.equal(r.a.melhor || r.c.melhor, false);
  assert.equal(r.d.melhor, true);
});

test('com horário, parecidas tiradas longe uma da outra não se juntam', () => {
  const f = (id, quando) => ({ id, quando, ...c.analisar(cena(), W, H) });
  const r = c.agrupar([f('a', 0), f('b', 60000)]);
  assert.notEqual(r.a.grupo, r.b.grupo);
});
