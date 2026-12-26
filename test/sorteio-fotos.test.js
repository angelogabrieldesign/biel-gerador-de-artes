'use strict';

/** Distribuir as fotos de uma pasta pelos cards, sem repetir as já usadas (30/09/2026). */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sortear, trocarUma } = require('../src/core/sorteio-fotos.js');

// um "aleatório" repetível
const semente = (n) => () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
const PASTA = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, nome: `${id}.jpg` }));

test('uma foto diferente por card, todas da pasta', () => {
  const s = sortear(PASTA, 4, { aleatorio: semente(1) });
  assert.equal(s.length, 4);
  assert.equal(new Set(s.map((f) => f.id)).size, 4);
  assert.ok(s.every((f) => PASTA.some((p) => p.id === f.id) && !f.jaUsada && !f.repetidaAqui));
});

test('é sorteio: sementes diferentes, ordens diferentes', () => {
  const a = sortear(PASTA, 5, { aleatorio: semente(1) }).map((f) => f.id).join();
  const b = sortear(PASTA, 5, { aleatorio: semente(7) }).map((f) => f.id).join();
  assert.notEqual(a, b);
});

test('as já usadas em outra criação só entram se faltar — e voltam marcadas', () => {
  const usadas = { a: { tarefa: 'x', quando: '2026-09-20' }, b: { tarefa: 'y', quando: '2026-09-25' } };
  const tres = sortear(PASTA, 3, { usadas, aleatorio: semente(3) });
  assert.deepEqual(tres.map((f) => f.id).sort(), ['c', 'd', 'e'], 'dá para não repetir: não repete');
  const cinco = sortear(PASTA, 5, { usadas, aleatorio: semente(3) });
  assert.deepEqual(cinco.slice(3).map((f) => f.id).sort(), ['a', 'b']);
  assert.deepEqual(cinco.slice(3).map((f) => f.jaUsada.tarefa).sort(), ['x', 'y']);
});

test('pasta com menos fotos que cards: repete, marcado', () => {
  const s = sortear(PASTA.slice(0, 2), 3, { aleatorio: semente(5) });
  assert.equal(s.length, 3);
  assert.equal(s[2].repetidaAqui, true);
});

test('trocar a foto de um card: outra que não está em nenhum card', () => {
  const emUso = ['a', 'b', 'c'];
  const f = trocarUma(PASTA, emUso, { aleatorio: semente(9) });
  assert.ok(['d', 'e'].includes(f.id));
  assert.equal(trocarUma(PASTA.slice(0, 3), emUso, { aleatorio: semente(9) }), null, 'sem sobra, não inventa');
});
