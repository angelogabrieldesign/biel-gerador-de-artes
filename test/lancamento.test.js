'use strict';

/**
 * A versão do PC no GitHub Releases (29/10/2026, pedido dele: "começar a ter a versão nova no github usando
 * o releases — com a versão para atualizar no pc, só atualizar a pasta do app"). Aqui só as contas puras: a
 * tag e as notas da versão, a partir dos commits desde a release anterior. Nada de gh nem rede.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const lancamento = require('../src/core/lancamento.js');

test('as notas agrupam as novidades, as correções e o desempenho; o resto não entra', () => {
  const notas = lancamento.notas([
    { hash: '6c88ad6', assunto: 'perf(fotos): acervo e amostras mostram miniatura de 480 px, não o original' },
    { hash: 'e81ea0e', assunto: 'fix(estudio): A−/A+ da barra do texto muda só o trecho selecionado' },
    { hash: 'f676cd5', assunto: 'feat(ia): Magnific por espaço e gerar imagem pela Freepik' },
    { hash: 'aaaaaaa', assunto: 'test: bateria de telas' },
    { hash: 'bbbbbbb', assunto: 'docs: decisão' },
  ]);
  const novidades = notas.indexOf('## Novidades');
  const correcoes = notas.indexOf('## Correções');
  const rapidez = notas.indexOf('## Mais rápido');
  assert.ok(novidades >= 0 && correcoes > novidades && rapidez > correcoes, notas);
  assert.match(notas, /- Magnific por espaço e gerar imagem pela Freepik \(f676cd5\)/);
  assert.match(notas, /- A−\/A\+ da barra do texto muda só o trecho selecionado \(e81ea0e\)/);
  assert.doesNotMatch(notas, /bateria de telas|decisão/);
});

test('sem nada que o usuário veja: diz isso, não sai vazia', () => {
  assert.match(lancamento.notas([{ hash: 'aaaaaaa', assunto: 'test: x' }]), /Ajustes internos/);
  assert.match(lancamento.notas([]), /Ajustes internos/);
});

test('as notas trazem como atualizar o PC', () => {
  assert.match(lancamento.notas([]), /substitua a pasta/i);
});

/**
 * O nome da release (29/10/2026, pedido dele: "preciso que venha um nome melhor no release: Exemplo:
 * Biel versão 1.1"). O número sobe de 0.1 a partir da última release; a primeira com nome é a 1.0, e
 * um salto (2.0) vem pedido à mão.
 */
test('o número sobe 0.1 a partir da última release', () => {
  assert.equal(lancamento.proximoNumero(['Biel versão 1.0']), '1.1');
  assert.equal(lancamento.proximoNumero(['Biel versão 1.9']), '1.10');
  assert.equal(lancamento.proximoNumero(['Biel versão 1.10', 'Biel versão 1.9']), '1.11');
});

test('sem release com número (a 20261029-… de antes, ou nenhuma): 1.0', () => {
  assert.equal(lancamento.proximoNumero([]), '1.0');
  assert.equal(lancamento.proximoNumero(['Biel 20261029-0942-3cd7246']), '1.0');
});

test('o número pedido à mão vale, e tem que ser maior que o último', () => {
  assert.equal(lancamento.proximoNumero(['Biel versão 1.4'], '2.0'), '2.0');
  assert.throws(() => lancamento.proximoNumero(['Biel versão 1.4'], '1.2'), /maior/);
  assert.throws(() => lancamento.proximoNumero([], 'dois'), /número/);
});

test('o título e a tag da release', () => {
  assert.equal(lancamento.titulo('1.1'), 'Biel versão 1.1');
  assert.equal(lancamento.tagDoNumero('1.1'), 'v1.1');
});

/**
 * O número do app alinhado com a release (29/10/2026, "pode alinhar com a 1.0"): o package.json dizia 0.1.0
 * desde o primeiro dia. "versão 1.1" é o 1.1.0 do package.json, e a tela lê o número de volta como 1.1.
 */
test('o número da release vira a versão do package.json, e volta', () => {
  assert.equal(lancamento.versaoDoPacote('1.1'), '1.1.0');
  assert.equal(lancamento.versaoDoPacote('2.0'), '2.0.0');
  assert.equal(lancamento.numeroDoPacote('1.10.0'), '1.10');
  assert.equal(lancamento.numeroDoPacote('0.1.0'), '0.1');
});

test('o package.json do repositório já está na 1.0', () => {
  assert.equal(require('../package.json').version, '1.0.0');
});
