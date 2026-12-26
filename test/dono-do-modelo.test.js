'use strict';

/**
 * Modelo geral × modelo de um cliente (13/10/2026, pedido dele: "cada cliente tem seus layouts
 * únicos, gostaria de ter como editar e colocar quais são gerais e quais são do cliente específico").
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dono-modelo-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');

test('o modelo nasce GERAL e passa a ser de um cliente só — no JSON (pelo slug) e na base', () => {
  modelos.sincronizar();
  base.executar("INSERT INTO cliente (slug, nome) VALUES ('dra-a', 'Dra. A'), ('dr-b', 'Dr. B')");
  const geral = modelos.listar().find((m) => m.codigo === 'tpl-capa-03');
  assert.equal(geral.dono, null);
  assert.ok(modelos.servePara(geral, 'dra-a') && modelos.servePara(geral, 'dr-b'));

  modelos.definirDono('tpl-capa-03', 'dra-a');
  const dela = modelos.listar().find((m) => m.codigo === 'tpl-capa-03');
  assert.equal(dela.dono, 'dra-a');
  assert.equal(dela.dono_nome, 'Dra. A');
  assert.equal(dela.amarracao, 'brand_bound');
  assert.ok(modelos.servePara(dela, 'dra-a'));
  assert.ok(!modelos.servePara(dela, 'dr-b'), 'o modelo da Dra. A não aparece para o Dr. B');
  // é o SLUG que fica no arquivo: o id do cliente é outro no outro computador
  const json = JSON.parse(fs.readFileSync(path.join(process.env.GERADOR_TEMPLATES, 'capa', 'tpl-capa-03.json'), 'utf8'));
  assert.equal(json.cliente, 'dra-a');

  // e volta a ser geral
  modelos.definirDono('tpl-capa-03', null);
  assert.equal(modelos.listar().find((m) => m.codigo === 'tpl-capa-03').dono, null);
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.GERADOR_TEMPLATES, 'capa', 'tpl-capa-03.json'), 'utf8')).cliente, undefined);
});

test('cliente que não existe é recusado, e a grade de opções respeita o dono', () => {
  assert.throws(() => modelos.definirDono('tpl-capa-03', 'ninguem'), /não está cadastrado/);
  modelos.definirDono('tpl-capa-02', 'dr-b');
  const opcoes = require('../src/core/opcoes.js');
  const idA = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra-a'").id;
  const idB = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dr-b'").id;
  const doB = modelos.listar().find((m) => m.codigo === 'tpl-capa-02');
  assert.ok(opcoes.servePara(doB, idB));
  assert.ok(!opcoes.servePara(doB, idA));
  // a cópia de um modelo do cliente continua dele
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Cópia do Dr. B' });
  assert.equal(modelos.listar().find((m) => m.codigo === copia.codigo).dono, 'dr-b');
});
