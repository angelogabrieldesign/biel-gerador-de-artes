'use strict';

/**
 * Texto em cima de forma fica no meio dela (29/09/2026). As medidas são as de uma
 * faixa de exemplo: retângulo 73,637 935×76 e o texto
 * 140,653 800×44 por cima.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prender } = require('../src/core/texto-na-forma.js');
const ARTE = { largura: 1080, altura: 1350 };

const fundo = { id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 1080, altura: 1350, camada: 'atras' };
const faixa = { id: 'el-6', tipo: 'retangulo', x: 73, y: 637, largura: 935, altura: 76, camada: 'atras' };
const texto = { id: 'el-7', tipo: 'texto', slot: 'titulo_1', x: 150, y: 640, largura: 800, altura: 44, corpo: 30, camada: 'atras' };

test('o texto sobre a faixa fica preso a ela: no meio na horizontal e com a altura dela', () => {
  const [, , t] = prender([fundo, faixa, texto], ARTE);
  assert.equal(t.sobre, 'el-6');
  assert.deepEqual([t.x, t.y, t.largura, t.altura], [141, 637, 800, 76]);
});

test('o fundo da arte não prende (título sobre o fundo é texto livre)', () => {
  const [, t] = prender([fundo, { ...texto, y: 200 }], ARTE);
  assert.equal(t.sobre, undefined);
  assert.equal(t.y, 200);
});

test('a forma pintada POR CIMA do texto não prende — só a de baixo', () => {
  const [t] = prender([texto, faixa], ARTE);
  assert.equal(t.sobre, undefined);
});

// Arrastar o PRÓPRIO texto tira o `sobre` (o editor faz isso ao mover um texto): sem isso, a
// caixa voltaria para a forma e o texto ficaria grudado nela para sempre.
test('arrastar o texto para fora da faixa solta; soltar em cima dela prende de novo, no meio', () => {
  const lista = prender([fundo, faixa, texto], ARTE);
  const { sobre, ...solto } = lista[2];
  assert.equal(sobre, 'el-6');
  const fora = prender([lista[0], lista[1], { ...solto, y: 1000 }], ARTE)[2];
  assert.deepEqual([fora.sobre, fora.y], [undefined, 1000]);
  const deVolta = prender([lista[0], lista[1], { ...solto, x: 90, y: 650 }], ARTE)[2];
  assert.deepEqual([deVolta.sobre, deVolta.x, deVolta.y], ['el-6', 141, 637]);
});

test('arrastar a faixa leva o texto junto, e ele segue no meio', () => {
  const lista = prender([fundo, faixa, texto], ARTE);
  lista[1] = { ...lista[1], x: 100, y: 900 };
  const t = prender(lista, ARTE)[2];
  assert.deepEqual([t.sobre, t.x, t.y], ['el-6', 168, 900]);
});

test('painel com título e apoio em cima não prende nenhum (os dois iriam para o mesmo meio)', () => {
  const painel = { id: 'el-2', tipo: 'retangulo', x: 100, y: 800, largura: 880, altura: 400, camada: 'atras' };
  const titulo = { ...texto, id: 'el-3', slot: 'titulo_1', y: 820 };
  const apoio = { ...texto, id: 'el-4', slot: 'apoio_1', y: 1100 };
  const [, a, b] = prender([painel, titulo, apoio], ARTE);
  assert.equal(a.sobre, undefined);
  assert.equal(b.sobre, undefined);
});

test('no PNG: a caixa sai da forma e o texto centra dentro dela na vertical', () => {
  process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `tnf-${process.pid}.db`);
  const render = require('../src/core/render.js');
  const lista = prender([fundo, faixa, texto], ARTE);
  lista[1] = { ...lista[1], y: 900 }; // a faixa mudou e o texto gravado ficou para trás
  const { frente, atras } = render.htmlDosElementos(lista, {});
  const html = atras + frente;
  assert.match(html, /data-elemento="el-7"[^>]*style="[^"]*top:900px[^"]*justify-content:center[^"]*height:76px/);
  assert.match(html, /<div data-slot="titulo_1" data-caber-altura="76"/);
});
