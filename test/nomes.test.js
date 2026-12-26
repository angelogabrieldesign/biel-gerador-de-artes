'use strict';

/**
 * O nome do PNG no Drive é o do plugin do Figma (29/09/2026, item 5 do plano lado a lado): a
 * refação de um card SUBSTITUI o arquivo em vez de duplicar, venha a arte do Figma ou daqui.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { comAno, nomeDoArquivo, nomeNoDrive } = require('../src/core/nomes.js');
const SET = new Date(2026, 8, 29);

test('o quadro do carrossel é o "Card N" do plugin: sempre o mesmo nome para o mesmo card', () => {
  assert.equal(nomeNoDrive({ tipo: 'carrossel', quadro: 3, arquivo: '/x/a-123.png' }, SET), '03 - Card 3.png');
  assert.equal(nomeNoDrive({ tipo: 'carrossel', quadro: 3, arquivo: '/x/b-999.png' }, SET), '03 - Card 3.png', 'outra geração, mesmo nome');
});

test('a peça única leva o nome da tarefa com o ano; sem tarefa, o arquivo local', () => {
  assert.equal(nomeNoDrive({ tipo: 'capa', nomeDaTarefa: '07/10 (Quarta) Edição de Capa | Dra. Teste', arquivo: '/x/a.png' }, SET),
    '07 - 07-10-2026 (Quarta) Edição de Capa - Dra. Teste.png');
  assert.equal(nomeNoDrive({ tipo: 'capa', nomeDaTarefa: null, arquivo: '/x/capa-local.png' }, SET), 'capa-local.png');
});

test('comAno: na virada, janeiro visto de dezembro é o ano que vem', () => {
  assert.equal(comAno('05/01 (Segunda) Capa | X', new Date(2026, 11, 20)), '05/01/2027 (Segunda) Capa | X');
  assert.equal(comAno('02/09/2026 já tem ano', SET), '02/09/2026 já tem ano');
  assert.equal(nomeDoArquivo('Card 4', 1), '04 - Card 4.png', 'o número do nome, não a posição');
});

