'use strict';

/**
 * Renomear modelo (28/09/2026, pedido dele: "editar o nome dos modelos já prontos"). Qualquer um —
 * inclusive o calibrado no Figma (o nome não é o desenho); vazio e repetido no mesmo formato são
 * recusados; o desenho e o resto do modelo ficam iguais.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'renomear-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
const modelos = require('../src/core/modelos.js');
modelos.sincronizar();

test('renomeia até o calibrado no Figma, e o desenho continua o mesmo', () => {
  const antes = modelos.porCodigo('tpl-capa-02');
  const depois = modelos.renomear('tpl-capa-02', '  Capa   do Exemplo  ');
  assert.equal(depois.nome, 'Capa do Exemplo');
  assert.equal(depois.html_path, antes.html_path);
  assert.deepEqual(depois.slots.map((s) => s.slot), antes.slots.map((s) => s.slot));
  const json = JSON.parse(fs.readFileSync(path.join(path.dirname(antes.html_path), 'tpl-capa-02.json'), 'utf8'));
  assert.equal(json.nome, 'Capa do Exemplo');
});

test('nome vazio e nome repetido no mesmo formato são recusados', () => {
  assert.throws(() => modelos.renomear('tpl-capa-03', '   '), /precisa de um nome/);
  assert.throws(() => modelos.renomear('tpl-capa-03', 'capa do exemplo'), /já existe um modelo/);
  assert.throws(() => modelos.renomear('tpl-nao-existe', 'X'), /não existe|nao existe|não encontr/i);
});
