'use strict';

/**
 * Uma leitura só da copy (29/09/2026, item 3 do plano lado a lado com o plugin do Figma). Textos
 * inventados. Cada caso é um defeito que estava lá.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.GERADOR_BASE = path.join(require('node:os').tmpdir(), `leitura-${process.pid}.db`);
const { textoDaArte } = require('../src/core/clickup.js');


test('carrossel: o texto na linha do rótulo passa pelo filtro — link e "(apenas texto)" não vão para a arte', () => {
  const r = textoDaArte([
    '**Card 1:** [IMG\\_0001.JPG](https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000000/view)',
    'A primeira frase do card.',
    '',
    '**Card 2:** (apenas texto)',
    'A segunda frase.',
    '',
    '**Card 3** — [referência Pinterest](https://pin.it/teste) — _colocar filtro preto_',
    'A terceira frase.',
    '',
    '**Card 4 (capa):** [Foto.jpeg](https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000001/view) — _direção: apagar a tatuagem._',
    '"A quarta frase."',
    '',
    '**Card 5:** ref [pin.it/x](https://pin.it/x)',
    'Colocar uma imagem do ultrassom',
    'A quinta frase.',
  ].join('\n'), 'carrossel');
  assert.deepEqual(r.quadros, ['A primeira frase do card.', 'A segunda frase.', 'A terceira frase.', '"A quarta frase."', 'A quinta frase.']);
  assert.equal(r.fotos[0], 'ARQUIVOdeTESTE000000000000000', 'a foto do card 1 continua sendo lida');
});

test('carrossel: CTA e a assinatura do médico no card final ficam (são arte); o traço separador sai', () => {
  const r = textoDaArte(['**Card 1:**', 'Agende sua consulta.', 'Link na bio.', '____________', 'CRM 00000 • RQE 00000', '___'].join('\n'), 'carrossel');
  assert.deepEqual(r.quadros, ['Agende sua consulta.\nLink na bio.\nCRM 00000 • RQE 00000']);
});

test('carrossel: "Slide N", "Tela N" e "Card Final (CTA)" são cards (o vocabulário do plugin)', () => {
  const r = textoDaArte(['**Slide 1:** Um', '**Tela 2:** Dois', '**Card Final (CTA):** Três'].join('\n'), 'carrossel');
  assert.deepEqual(r.quadros, ['Um', 'Dois', 'Três']);
});

test('capa: "TÍTULO DE CAPA" (e não só "DA"), "Capa" e "Título"; sem ** nem a linha de instrução', () => {
  assert.equal(textoDaArte('# **TÍTULO DE CAPA**\nNOVO CARDÁPIO\nPARA TESTE\n\n**LEGENDA**\nnão entra', 'capa').texto, 'NOVO CARDÁPIO PARA TESTE');
  assert.equal(textoDaArte('**Capa:** Clareou! ✨\n\n**Legenda:** não entra', 'capa').texto, 'Clareou! ✨');
  assert.equal(textoDaArte('**Título:**\n"Frase de teste"\n\nLegenda:\nnão entra', 'capa').texto, 'Frase de teste');
  assert.equal(textoDaArte('**HEADLINE**\n**Chegou assim**\n**Saiu assim**\nUsar frame de AxD', 'capa').texto, 'Chegou assim Saiu assim');
});

test('estático: "COPY", "Headline da arte", "Texto para a arte"; "Texto da legenda" não é "Texto"', () => {
  assert.equal(textoDaArte('**COPY:**\nPOV: frase um.\nFrase dois.\n\n**LEGENDA:** não', 'estatico').texto, 'POV: frase um.\nFrase dois.');
  assert.equal(textoDaArte('**Imagem:** foto da paciente\n**Headline da arte:** A frase da arte.', 'estatico').texto, 'A frase da arte.');
  assert.equal(textoDaArte('**Texto para a arte:**\n"Toda frase tem um propósito."', 'estatico').texto, 'Toda frase tem um propósito.');
  assert.equal(textoDaArte('**Texto da legenda:** isto é legenda', 'estatico').texto, null);
});

// ── 08/10/2026, revisão de QA: card que abria vazio e legenda que entrava na arte ───────────────

test('texto corrido que começa com "Antes"/"Depois" é texto do card, não cabeçalho de seção', () => {
  const d = ['CARD 1:', 'Antes de assar', 'você precisa saber disso.', '', 'CARD 2:', 'Depois da fornada a cozinha descansa', '', 'CARD 3:', 'ANTES DE DECIDIR', 'prove um pedaço.'].join('\n');
  assert.deepEqual(textoDaArte(d, 'carrossel').quadros, ['Antes de assar\nvocê precisa saber disso.', 'Depois da fornada a cozinha descansa', 'ANTES DE DECIDIR\nprove um pedaço.']);
});

test('"ANTES" e "DEPOIS" sozinhos continuam sendo seção (rótulo de foto), não texto', () => {
  const d = ['CARD 1:', 'O resultado fala por si.', 'ANTES', 'https://drive.google.com/file/d/aaaaaaaaaaaaaaaaaaaaaaaa/view', '', 'CARD 2:', 'Segundo card.'].join('\n');
  assert.deepEqual(textoDaArte(d, 'carrossel').quadros, ['O resultado fala por si.', 'Segundo card.']);
});

test('uma linha curta no meio do card não encerra a leitura dos cards seguintes', () => {
  const d = ['CARD 1:', 'Primeiro card.', '', 'CARD 2:', 'O que muda', 'Legenda perfeita', '', 'CARD 3:', 'Terceiro card.', '', 'LEGENDA:', 'a legenda do post'].join('\n');
  assert.deepEqual(textoDaArte(d, 'carrossel').quadros, ['Primeiro card.', 'O que muda\nLegenda perfeita', 'Terceiro card.']);
});

for (const rotulo of ['**Legenda:** Você já pensou nisso?', 'Legenda: Você já pensou nisso?', 'Legenda', '📝 Legenda completa', 'LEGENDA (opcional):', 'Legenda;', '**Texto da legenda:**', '### ✍️ LEGENDA']) {
  test(`a legenda nunca entra na arte: "${rotulo}"`, () => {
    const d = ['CARD 1:', 'Primeiro card.', '', 'CARD 2:', 'Reserve o seu pão.', rotulo, 'Segundo parágrafo da legenda, bem comprido, com tudo o que vai no post.', 'Padaria Aurora', '#pao #padaria'].join('\n');
    assert.deepEqual(textoDaArte(d, 'carrossel').quadros, ['Primeiro card.', 'Reserve o seu pão.']);
  });
}

test('hashtags fecham o card, mas os cards que vêm DEPOIS delas ainda são lidos', () => {
  const d = ['#️⃣ HASHTAGS', '#padaria #paocaseiro', '', 'Slide 1: A fornada é só o começo.', 'Slide 2: O que vem na cesta'].join('\n');
  assert.deepEqual(textoDaArte(d, 'carrossel').quadros, ['A fornada é só o começo.', 'O que vem na cesta']);
});

test('estático: "Imagem: …" é para o designer, e a legenda na mesma linha do rótulo fica de fora', () => {
  const d = ['TEXTO:', '**Qual o melhor pão?**', 'O que sai do forno agora.', 'Imagem: foto da doutora na padaria', '', '**Legenda:** texto do post que não é arte', 'mais legenda'].join('\n');
  assert.equal(textoDaArte(d, 'estatico').texto, 'Qual o melhor pão?\nO que sai do forno agora.');
});
