'use strict';

/**
 * As chaves das APIs (27/09/2026 — "no pc ele pede o Api do clickup … não achei onde posso
 * adicionar via APP"). A colada no app vale em todos os computadores; o ambiente vence tudo
 * (teste); chave pela metade é recusada; a tela nunca recebe a chave.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ajustes-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
delete process.env.CLICKUP_API_KEY;

const ajustes = require('../src/core/ajustes.js');
const clickup = require('../src/core/clickup.js');

test('sem nada colado, não lê arquivo de chave', () => {
  assert.equal(ajustes.chave('clickup'), null);
  assert.equal(ajustes.estadoDasChaves().clickup.onde, null);
});

test('a colada no app vale, e a tela sabe só que existe', () => {
  ajustes.gravarChave('clickup', '  pk_colada_no_pc_456  ');
  assert.equal(clickup.token(), 'pk_colada_no_pc_456');
  const e = ajustes.estadoDasChaves();
  assert.deepEqual({ tem: e.clickup.tem, onde: e.clickup.onde }, { tem: true, onde: 'app' });
  assert.ok(!JSON.stringify(e).includes('pk_colada'), 'a chave não vai para a tela');
});

test('chave pela metade é recusada; vazio apaga', () => {
  assert.throws(() => ajustes.gravarChave('clickup', 'pk_1'), /não parece completa/);
  assert.throws(() => ajustes.gravarChave('clickup', 'pk_com espaco_no_meio'), /não parece completa/);
  ajustes.gravarChave('clickup', '');
  assert.equal(ajustes.chave('clickup'), null);
});

test('sem chave nenhuma, o erro diz onde colar', () => {
  assert.throws(() => clickup.token(), /⚙ Ajustes → Chaves/);
  assert.throws(() => require('../src/core/figma.js').token(), /falta a chave do Figma — cole em ⚙ Ajustes/);
});
