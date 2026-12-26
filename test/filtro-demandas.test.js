'use strict';

/** Pesquisar e filtrar as demandas por status (30/09/2026). */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { filtrar, statusDaLista } = require('../src/core/filtro-demandas.js');

const LISTA = [
  { id: '1', nome: '14/10 (Qua) Estático — Caixinha de Pergunta | Dra. Árvore', cliente: 'Dra. Árvore', tipo: 'estatico', status: 'em andamento', dataPostagem: '2026-10-14', titulo: 'O fermento muda o meu pão?' },
  { id: '2', nome: '07/10 (Qua) Carrossel 4 cards | Dr. Exemplo', cliente: 'Dr. Exemplo', tipo: 'carrossel', status: 'alteração', dataPostagem: '2026-10-07', titulo: 'Fornada' },
  { id: '3', nome: '09/10 (Sex) Capa | Dra. Segunda', cliente: 'Dra. Segunda', tipo: 'capa', status: 'a fazer', dataPostagem: '2026-10-09', titulo: '' },
  { id: '4', nome: '10/10 (Sáb) Estático | Dra. Terceira', cliente: 'Dra. Terceira', tipo: 'estatico', status: 'em andamento', dataPostagem: '2026-10-10', titulo: 'Antes e depois' },
];
const ids = (l) => l.map((c) => c.id);

test('cada palavra tem que aparecer, em qualquer campo e em qualquer ordem', () => {
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'caixinha arvore' })), ['1']);
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'arvore carrossel' })), []);
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'fermento' })), ['1'], 'o texto da arte também');
});

test('sem diferença de acento nem de maiúscula', () => {
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'EXEMPLO' })), ['2']);
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'estatico' })), ['1', '4']);
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'alteracao' })), ['2']);
});

test('a data como ele escreve (DD/MM), mesmo quando ela não está no nome', () => {
  assert.deepEqual(ids(filtrar(LISTA, { busca: '14/10' })), ['1']);
  // Planos de Ação: o nome não traz data, ela vem do prazo
  const plano = { id: '5', nome: 'Trocar o CTA do perfil | Dr. Exemplo', cliente: 'Dr. Exemplo', tipo: 'outro', status: 'a fazer', dataPostagem: '2026-10-21' };
  assert.deepEqual(ids(filtrar([...LISTA, plano], { busca: '21/10' })), ['5']);
});

test('status: vários de uma vez; nenhum marcado = todos', () => {
  assert.deepEqual(ids(filtrar(LISTA, { status: ['em andamento'] })), ['1', '4']);
  assert.deepEqual(ids(filtrar(LISTA, { status: new Set(['alteração', 'a fazer']) })), ['2', '3']);
  assert.deepEqual(ids(filtrar(LISTA, {})), ['1', '2', '3', '4']);
  assert.deepEqual(ids(filtrar(LISTA, { busca: 'lin', status: ['alteração'] })), [], 'busca E status');
});

test('os botões de status: os presentes, com a quantidade, o mais comum primeiro', () => {
  assert.deepEqual(statusDaLista(LISTA), [
    { status: 'em andamento', quantas: 2 },
    { status: 'a fazer', quantas: 1 },
    { status: 'alteração', quantas: 1 },
  ]);
});

// ── o critério do lote, puro (Story 9.2a, 20/10/2026): o mesmo para a CLI e para o painel
const { filtrarPorLista, proximaSexta } = require('../src/core/filtro-demandas.js');
const DO_LOTE = [
  { id: 'd1', slug: 'ana', tipo: 'capa', dataPostagem: '2026-10-21' },
  { id: 'd2', slug: 'ana', tipo: 'carrossel', dataPostagem: '2026-10-25' },
  { id: 'd3', slug: 'beto', tipo: 'capa', dataPostagem: '2026-10-20' },
  { id: 'd4', slug: null, tipo: 'outro', dataPostagem: null },
];

test('filtrarPorLista: até a data (inclusive), cliente e tipo, combinados; sem data fica fora do filtro por data', () => {
  assert.deepEqual(ids(filtrarPorLista(DO_LOTE, { ate: '2026-10-21' })), ['d1', 'd3']);
  assert.deepEqual(ids(filtrarPorLista(DO_LOTE, { slug: 'ana' })), ['d1', 'd2']);
  assert.deepEqual(ids(filtrarPorLista(DO_LOTE, { tipo: 'capa' })), ['d1', 'd3']);
  assert.deepEqual(ids(filtrarPorLista(DO_LOTE, { slug: 'ana', ate: '2026-10-24', tipo: 'capa' })), ['d1']);
  assert.deepEqual(ids(filtrarPorLista(DO_LOTE, {})), ['d1', 'd2', 'd3', 'd4'], 'sem filtro, todas — inclusive a sem data');
  assert.ok(!filtrarPorLista(DO_LOTE, { ate: '2099-12-31' }).some((x) => x.id === 'd4'));
});

test('proximaSexta: hoje se for sexta; do sábado, a da semana seguinte; vira o mês e o ano', () => {
  assert.equal(proximaSexta('2026-10-23'), '2026-10-23', 'sexta conta hoje');
  assert.equal(proximaSexta('2026-10-24'), '2026-10-30', 'sábado');
  assert.equal(proximaSexta('2026-10-20'), '2026-10-23', 'terça');
  assert.equal(proximaSexta('2026-10-31'), '2026-11-06', 'virada do mês');
  assert.equal(proximaSexta('2026-12-28'), '2027-01-01', 'virada do ano');
  assert.throws(() => proximaSexta('23/10/2026'), /data inválida/);
});

test('demandasAbertas e a função pura dão a mesma lista para os mesmos filtros', async () => {
  const { demandasAbertas } = require('../src/core/demandas.js');
  const slugs = { 'Dra. Ana': 'ana', 'Dr. Beto': 'beto' };
  const lista = DO_LOTE.map((x) => ({ ...x, cliente: Object.keys(slugs).find((k) => slugs[k] === x.slug) || 'Dr. Ninguém' }));
  const deps = { minhasDemandas: async () => ({ demandas: lista }), clienteDaDemanda: (x) => (slugs[x.cliente] ? { slug: slugs[x.cliente] } : null), tiposComModelo: () => ['capa', 'carrossel'] };
  for (const f of [{}, { ate: '2026-10-21' }, { cliente: 'ana' }, { tipo: 'capa' }, { cliente: 'ana', ate: '2026-10-24', tipo: 'capa' }]) {
    const r = await demandasAbertas(f, deps);
    assert.deepEqual(ids(r.demandas), ids(filtrarPorLista(DO_LOTE, { slug: f.cliente, ate: f.ate, tipo: f.tipo })), JSON.stringify(f));
  }
});
