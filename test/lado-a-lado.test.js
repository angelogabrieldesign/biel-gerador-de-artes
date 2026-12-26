'use strict';

/**
 * As duas fotos do lado a lado (29/09/2026), por uma copy de exemplo (86exmp004):
 * metade esquerda (antes) e metade direita (depois), cada uma com o link do arquivo no Drive.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fotosLadoALado } = require('../src/core/clickup.js');

const COPY_LADO = [
  'Referência de estilo para o designer: [https://www.instagram.com/p/Exb0b201e10/](https://www.instagram.com/p/Exb0b201e10/)',
  '',
  'Imagem: tela dividida ao meio, metade do rosto de cada lado — foto de exemplo (banco de fotos de exemplo, id 1Exempload215dad00000000000000000)',
  '*   Metade esquerda (antes): [https://drive.google.com/file/d/1Exemploffa9d72800000000000000000/view](https://drive.google.com/file/d/1Exemploffa9d72800000000000000000/view)',
  '*   Metade direita (depois): [https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view](https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view)',
  '',
  'Texto da imagem: O pão de fermentação lenta é mais leve? Leia a legenda 👇',
].join('\n');

test('a copy de exemplo: esquerda o antes, direita o depois, rosto dividido', () => {
  const l = fotosLadoALado(COPY_LADO);
  assert.equal(l.esquerda.fileId, '1Exemploffa9d72800000000000000000');
  assert.equal(l.direita.fileId, '1Exemploa2c7a19d00000000000000000');
  assert.equal(l.modo, 'rosto');
});

test('sem falar em rosto dividido, são as duas fotos inteiras', () => {
  const l = fotosLadoALado('Foto à esquerda: https://drive.google.com/file/d/1Exemploffa9d72800000000000000000/view\nFoto à direita: https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view');
  assert.equal(l.modo, 'lado');
  assert.equal(l.direita.fileId, '1Exemploa2c7a19d00000000000000000');
});

test('só um lado, ou esquerda sem link: não é lado a lado', () => {
  assert.equal(fotosLadoALado('Metade esquerda (antes): https://drive.google.com/file/d/1Exemploffa9d72800000000000000000/view'), null);
  assert.equal(fotosLadoALado('Metade esquerda: pedir ao cliente\nMetade direita: https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view'), null);
  assert.equal(fotosLadoALado('Foto escolhida: https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view'), null);
});

test('o "\\_" que o ClickUp escapa no id não corta o link', () => {
  const l = fotosLadoALado('Esquerda: https://drive.google.com/file/d/1Exemplo\\_Lado00000000000000000000/view\nDireita: https://drive.google.com/file/d/1Exemploa2c7a19d00000000000000000/view');
  assert.equal(l.esquerda.fileId, '1Exemplo_Lado00000000000000000000');
});
