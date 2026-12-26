'use strict';

/** A prévia (16/10/2026): as contas que viram número na revisão. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { contraste, quadrosDoModelo } = require('../src/core/previa.js');

test('contraste WCAG: branco × preto 21:1; cinza #767676 no branco no limite de 4,5:1', () => {
  assert.equal(contraste([255, 255, 255], [0, 0, 0]), 21);
  assert.equal(contraste([118, 118, 118], [255, 255, 255]), 4.5);
  assert.equal(contraste([0, 0, 0], [255, 255, 255]), 21, 'a ordem não importa');
});

test('cards da prévia: carrossel card a card desenha todos; --card escolhe um; fora da faixa é erro', () => {
  const seq = { tipo: 'carrossel', posicoes: { 'card-1': {}, 'card-3': {}, 'card-4': {} }, elementos: [] };
  const todos = quadrosDoModelo(seq);
  assert.equal(todos.length, 4);
  assert.deepEqual(quadrosDoModelo(seq, 2), [{ atual: 2, total: 4, soTexto: false }]);
  assert.throws(() => quadrosDoModelo(seq, 9), /de 1 a 4/);
  assert.deepEqual(quadrosDoModelo({ tipo: 'estatico' }), [null]);
});

test('texto legível: branco sobre a faixa amarela da marca troca para a cor que lê; o que já lê não muda', () => {
  const { textoLegivelSobreForma, contrasteHex } = require('../src/core/render.js');
  const cores = { accent: '#EDC31E', background_primary: '#041940', text_primary: '#FFFFFF' };
  const els = [
    { id: 'el-1', tipo: 'retangulo', fundo: { tipo: 'cor', cor: 'accent|#bc1160', alfa: 100 } },
    { id: 'el-2', tipo: 'texto', slot: 'titulo_1', cor: 'text_primary|#ffffff', sobre: 'el-1' },
  ];
  const [, titulo] = textoLegivelSobreForma(els, cores);
  assert.equal(titulo.cor, '#041940', 'o fundo da marca (azul) sobre o amarelo');
  assert.ok(contrasteHex(titulo.cor, '#EDC31E') >= 4.5);
  const rosa = textoLegivelSobreForma(els, { ...cores, accent: '#BC1160' });
  assert.equal(rosa[1].cor, 'text_primary|#ffffff', 'branco sobre o rosa já lê: fica');
  const solto = textoLegivelSobreForma([els[0], { ...els[1], sobre: undefined }], cores);
  assert.equal(solto[1].cor, 'text_primary|#ffffff', 'texto que não está preso a forma não muda');
});

test('trava de fidelidade: as áreas que diferem juntam as células vizinhas e vêm em px da arte, a maior primeiro', () => {
  const { regioesQueDiferem } = require('../src/core/previa.js');
  // grade 4×3 de células de 10 px: um bloco 2×2 em cima à esquerda, uma célula solta embaixo à direita
  // e uma célula com pouco ruído (abaixo do limiar de 8%) que não conta
  const g = [
    100, 100, 0, 0,
    100, 100, 0, 5,
    0, 0, 0, 60,
  ];
  const r = regioesQueDiferem(g, 4, 3, { lado: 10 });
  assert.deepEqual(r.map((x) => x.caixa), [[0, 0, 20, 20], [30, 20, 40, 30]]);
  assert.equal(r[0].diferenca, 100);
  assert.equal(r[1].diferenca, 60);
  // na diagonal também é vizinha; a última célula, cortada pela borda da arte, mede pela área que tem
  const d = regioesQueDiferem([50, 0, 0, 5], 2, 2, { lado: 10, largura: 15, altura: 15 });
  assert.deepEqual(d.map((x) => x.caixa), [[0, 0, 15, 15]]);
  assert.equal(regioesQueDiferem([0, 0, 0, 0], 2, 2, { lado: 10 }).length, 0);
});

test('trava de fidelidade: a medida é fora da foto quando há foto; o pior card decide; sem limite não barra', () => {
  const { veredito, medidaDoCard } = require('../src/core/previa.js');
  assert.equal(medidaDoCard({ foraDaFoto: 2.3, diferenca: 52 }), 2.3, 'a foto não conta');
  assert.equal(medidaDoCard({ foraDaFoto: null, diferenca: 4 }), 4, 'sem foto: o card inteiro');
  const cards = [{ card: 1, figma: { foraDaFoto: 1, diferenca: 9 } }, { card: 2, figma: { foraDaFoto: 7.1, diferenca: 9 } }, { card: 3, figma: null }];
  assert.deepEqual(veredito(cards, 6), { pior: 7.1, card: 2, limite: 6, passou: false });
  assert.equal(veredito(cards, 8).passou, true);
  assert.equal(veredito(cards).passou, null, 'sem limite: só a medida');
  assert.throws(() => veredito([{ card: 1, figma: null }], 6), /nenhum card/);
});
