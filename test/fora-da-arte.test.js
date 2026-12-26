'use strict';

/**
 * Story 1.6 (27/09/2026, pendência do QA): o que a copy escreve para o DESIGNER não entra na arte.
 * Só a LEGENDA tinha teste; aqui, um caso para cada cabeçalho que faltava — BRIEFING VISUAL,
 * TEMPLATE CARROSSEL e Assinatura do médico —, no carrossel e no estático. Um teste por
 * cabeçalho, para que tirar qualquer um deles da regra FORA_DA_ARTE reprove.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { textoDaArte } = require('../src/core/clickup.js');

const carrossel = (cabecalho, instrucao) => [
  '### Card 1',
  'O texto do primeiro card',
  cabecalho,
  instrucao,
  '### Card 2',
  'O texto do segundo card',
  '**LEGENDA:**',
  'A legenda do post, que nunca é arte',
].join('\n');

const estatico = (cabecalho, instrucao) => ['**TEXTO:**', 'A frase da arte', cabecalho, instrucao].join('\n');

const CASOS = [
  ['BRIEFING VISUAL', '**BRIEFING VISUAL:**', 'Fundo azul-marinho com a foto do médico sorrindo'],
  ['TEMPLATE CARROSSEL', '### 🎨 TEMPLATE CARROSSEL', 'Usar o modelo três da identidade, com a seta branca'],
  ['Assinatura do médico', '**Assinatura do médico:**', 'Dr. Fulano de Tal · Cirurgia Plástica · CRM 00000'],
];

for (const [nome, cabecalho, instrucao] of CASOS) {
  test(`carrossel: o que vem em "${nome}" não entra no card`, () => {
    const r = textoDaArte(carrossel(cabecalho, instrucao), 'carrossel');
    assert.deepEqual(r.quadros, ['O texto do primeiro card', 'O texto do segundo card']);
  });
  test(`estático: "${nome}" encerra o TEXTO — a instrução não vai para a arte`, () => {
    assert.equal(textoDaArte(estatico(cabecalho, instrucao), 'estatico').texto, 'A frase da arte');
  });
}
