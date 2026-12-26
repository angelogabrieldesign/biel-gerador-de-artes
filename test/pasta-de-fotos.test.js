'use strict';

/**
 * "Usar as fotos dessa pasta → link" (30/09/2026, demanda da Dra. Exemplo 86exmp002): a copy manda
 * usar uma pasta do Drive; o link pode vir como "open?id=", que também é de pasta.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `pasta-fotos-${process.pid}.db`);
const { pastaDeFotosDaCopy } = require('../src/core/clickup.js');
const { arquivosDoLink } = require('../src/core/material.js');

const EXEMPLO = [
  '# DIRECIONAMENTO',
  '**REFERÊNCIA:** [https://www.instagram.com/p/Exc7cbf0f70/?img\\_index=1](https://www.instagram.com/p/Exc7cbf0f70/?img_index=1)',
  '',
  '**ORIENTAÇÕES**',
  '- [ ] Usar as fotos dessa pasta → [https://drive.google.com/open?id=1Exemplo61a5dfea00000000000000000&usp=drive\\_copy](https://drive.google.com/open?id=1Exemplo61a5dfea00000000000000000&usp=drive_copy)',
  '# **COPY**',
].join('\n');

test('a demanda da Dra. Exemplo: acha a pasta pelo "open?id=", sem cortar o id no "\\_"', () => {
  const p = pastaDeFotosDaCopy(EXEMPLO);
  assert.equal(p.id, '1Exemplo61a5dfea00000000000000000');
});

test('link de pasta comum, com outras palavras', () => {
  assert.equal(pastaDeFotosDaCopy('Fotos desta pasta: https://drive.google.com/drive/folders/1abcABCdefDEFghiGHIjklJKLmno').id, '1abcABCdefDEFghiGHIjklJKLmno');
  assert.equal(pastaDeFotosDaCopy('Pegar as fotos na pasta https://drive.google.com/drive/u/1/folders/1abcABCdefDEFghiGHIjklJKLmno').id, '1abcABCdefDEFghiGHIjklJKLmno');
});

test('sem a instrução, um link de pasta qualquer não vira fonte de fotos', () => {
  assert.equal(pastaDeFotosDaCopy('MATERIAL: https://drive.google.com/drive/folders/1abcABCdefDEFghiGHIjklJKLmno'), null);
  assert.equal(pastaDeFotosDaCopy('Referência: https://www.instagram.com/p/x'), null);
});

test('"open?id=" de PASTA é listado como pasta', () => {
  const deps = {
    metadados: (id) => ({ id, name: 'Fotos', mimeType: 'application/vnd.google-apps.folder' }),
    listarPasta: (id) => (id === '1Exemplo61a5dfea00000000000000000'
      ? [{ id: 'f1', name: 'IMG_1.jpg', mimeType: 'image/jpeg' }, { id: 'f2', name: 'IMG_2.jpg', mimeType: 'image/jpeg' }]
      : []),
  };
  const l = arquivosDoLink('https://drive.google.com/open?id=1Exemplo61a5dfea00000000000000000&usp=drive_copy', deps);
  assert.deepEqual(l.map((a) => a.id), ['f1', 'f2']);
});

test('"open?id=" de arquivo continua sendo o arquivo', () => {
  const deps = { metadados: (id) => ({ id, name: 'IMG_9.jpg', mimeType: 'image/jpeg' }), listarPasta: () => { throw new Error('não é pasta'); } };
  assert.deepEqual(arquivosDoLink('https://drive.google.com/open?id=1Exemplo61a5dfea00000000000000000', deps).map((a) => a.id), ['1Exemplo61a5dfea00000000000000000']);
});
