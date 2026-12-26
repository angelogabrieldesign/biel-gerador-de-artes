'use strict';

/**
 * O pedido de foto por card (21/10/2026), com frases de demandas de exemplo
 * (17twexemp08 e 17twexemp09). O vermelho do ClickUp não chega pela API: vale a frase.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pedidoDeFoto, textoDaArte } = require('../src/core/clickup.js');

test('frases de exemplo: do cliente, de fora, e nada', () => {
  const casos = [
    ['**Foto da Dra. Quarta**', 'cliente'],
    ['Foto do Dr. Hotel', 'cliente'],
    ['**Foto da doutora**', 'cliente'],
    ['**Imagem de IA de pessoa sorrindo**', 'fora'],
    ['**Imagem de IA pessoa sentada na mesa tomando café**', 'fora'],
    ['**Foto da Pessoa Exemplo Sete**', 'fora'],
    ['Imagem do banco de imagens', 'fora'],
    ['**Usar esse vídeo:**', null],
    ['**Só texto**', null],
    ['Café pra acordar.', null],
    ['Foto: link', null],
    ['Foto da Drogaria', 'fora'],
  ];
  for (const [linha, tipo] of casos) assert.equal(pedidoDeFoto(linha)?.tipo ?? null, tipo, linha);
});

test('no carrossel, um pedido por card, sem mudar o texto da arte', () => {
  const copy = [
    '**CARD 1:**', '**Imagem de IA de pão saindo do forno**', '5 formas de guardar o pão', '',
    '**CARD 2:**', '**Só texto**', 'Quando a fila fica longa.', '',
    '**CARD 3:**', '**Foto da Dra. Quarta**', 'Siga o meu perfil.', '',
    '**CARD 4:**', 'Sem instrução de foto.',
  ].join('\n');
  const r = textoDaArte(copy, 'carrossel');
  assert.deepEqual(r.quadros, ['5 formas de guardar o pão', 'Quando a fila fica longa.', 'Siga o meu perfil.', 'Sem instrução de foto.']);
  assert.deepEqual(r.fotoPedida.map((p) => p?.tipo ?? null), ['fora', null, 'cliente', null]);
  assert.equal(r.fotoPedida[0].texto, 'Imagem de IA de pão saindo do forno');
  assert.deepEqual(r.soTexto, [false, true, false, false]);
});

test('o link do Drive SOZINHO na linha abaixo do "Card N:" é a foto daquele card (tarefa 17twexempra, 22/10/2026)', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const d = [
    'COPY',
    'Card 1: 4 sinais de que sua fornada foi bem feita',
    'https://drive.google.com/file/d/1Exemploeabeeab000000000000000000/view?usp=sharing ',
    '',
    'Card 2: O resultado parece natural',
    'https://drive.google.com/file/d/1Exemplo1655cdc900000000000000000/view?usp=drive_link ',
    '',
    'Card 3: Um vídeo do resultado',
    'https://drive.google.com/file/d/1Exemplo492942cb00000000000000000/view',
    '',
    'Card 4: Veja o material https://drive.google.com/file/d/1Exemploa474ce4c00000000000000000/view',
    '',
    'Card 5: Me conta aqui nos comentários',
  ].join('\n');
  const r = textoDaArte(d, 'carrossel');
  assert.deepEqual(r.fotos, ['1Exemploeabeeab000000000000000000', '1Exemplo1655cdc900000000000000000', null, '1Exemploa474ce4c00000000000000000', null]);
  // o link não vai para o texto da arte
  assert.equal(r.quadros[1], 'O resultado parece natural');
});
