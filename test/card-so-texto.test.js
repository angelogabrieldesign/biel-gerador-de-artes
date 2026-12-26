'use strict';

/**
 * Card "só texto" (01/10/2026, demanda de exemplo 86exmp005): a copy marca os cards sem foto; o
 * card sai só com o texto e a cor da marca.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `so-texto-${process.pid}.db`);
const { textoDaArte } = require('../src/core/clickup.js');
const render = require('../src/core/render.js');

const EXEMPLO_QUATRO = [
  '**CARD 1:**', '**Foto da padeira na bancada**', '“Vai ficar crocante”', '',
  'Por que o pão de fermentação lenta pede paciência de quem está começando?', '',
  '**CARD 2:**', '**Só texto**', 'A massa descansa a noite inteira, cresce devagar e ganha sabor enquanto a padaria dorme…', '',
  '**CARD 3:**', '**Foto da padeira na bancada**', 'O que o cliente pensa quando prova a primeira fatia?', '',
  '**CARD 5:**', '**Só texto**', 'Essa espera deixa a casca fina e o miolo macio.', '',
].join('\n');

test('a copy de exemplo: os cards com "Só texto" vêm marcados, e o texto da arte continua certo', () => {
  const a = textoDaArte(EXEMPLO_QUATRO, 'carrossel');
  assert.deepEqual(a.soTexto, [false, true, false, true]);
  assert.match(a.quadros[1], /^A massa descansa a noite inteira/);
  assert.doesNotMatch(a.quadros[1], /Só texto/, '"Só texto" é instrução, não vai para a arte');
});

test('as outras formas de pedir: na linha do rótulo, "apenas texto", "sem foto"', () => {
  const a = textoDaArte(['**Card 1:** (apenas texto)', 'Frase um', '**Card 2:**', 'Sem foto', 'Frase dois', '**Card 3:**', 'Frase três'].join('\n'), 'carrossel');
  assert.deepEqual(a.soTexto, [true, true, false]);
  assert.deepEqual(a.quadros, ['Frase um', 'Frase dois', 'Frase três']);
});

test('texto que só MENCIONA texto não liga a chave', () => {
  const a = textoDaArte(['**Card 1:**', 'O texto da lei é claro: só texto não basta para convencer'].join('\n'), 'carrossel');
  assert.deepEqual(a.soTexto, [false]);
});

test('na arte, o card só texto sai sem foto nenhuma (body.sem-foto, sem imagem embutida)', () => {
  const tpl = '<html><head></head><body><div class="foto"></div></body></html>';
  const h = render.montarHtml({ clienteId: 0, templateHtml: tpl, largura: 1080, altura: 1350, valores: {}, semFoto: true, fotosExtras: { 2: { caminho: __filename } } }).html;
  assert.match(h, /<body[^>]*class="[^"]*sem-foto/);
  assert.match(h, /--foto-url: none/);
  assert.doesNotMatch(h, /--foto-url-2/);
});
