'use strict';

/**
 * Desligar a atualização sozinha do PC (29/10/2026, decisão dele: "eu desligo aqui no pc e testo a troca
 * das pastas" — a versão nova passa a vir pelo GitHub Releases). Desligada por padrão: só consulta a
 * infraestrutura de sincronia depois de consentimento explícito.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'atualiza-sozinho-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
const versoes = require('../src/core/versoes.js');
const ajustes = require('../src/core/ajustes.js');

test('desligada por padrão; ligar fica gravado neste computador e desligar volta', () => {
  assert.equal(versoes.atualizaSozinho(), false);
  versoes.definirAtualizaSozinho(true);
  assert.equal(versoes.atualizaSozinho(), true);
  assert.equal(ajustes.ler('atualizar_sozinho'), true);
  versoes.definirAtualizaSozinho(false);
  assert.equal(versoes.atualizaSozinho(), false);
});

test('desligada, o atualizar não vai à internet (com a sincronia ligada, que é quando iria)', async () => {
  const sincronia = require('../src/core/sincronia.js');
  const [conf, pedir] = [sincronia.configuracao, sincronia.pedirApi];
  const pedidos = [];
  sincronia.configuracao = () => ({ ligada: true });
  sincronia.pedirApi = async (...a) => { pedidos.push(a.slice(0, 3).join(' ')); return null; };
  try {
    versoes.definirAtualizaSozinho(false);
    assert.equal(await versoes.atualizar(TMP), null);
    assert.deepEqual(pedidos, []);
    // e ligada, vai (o teste não passa por acaso)
    versoes.definirAtualizaSozinho(true);
    await versoes.atualizar(TMP);
    assert.deepEqual(pedidos, ['GET versao ']);
  } finally {
    Object.assign(sincronia, { configuracao: conf, pedirApi: pedir });
    versoes.definirAtualizaSozinho(false);
  }
});
