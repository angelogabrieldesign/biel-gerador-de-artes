'use strict';

/**
 * A chave do Figma vem do cofre do sistema: Keychain no Mac, Gerenciador de Credenciais no Windows. A colada
 * em ⚙ Ajustes só vale se o cofre não tiver.
 *
 * O cofre de verdade nunca é lido aqui: GERADOR_COFRE_TESTE aponta um JSON que faz o papel dele.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ajustes-cofre-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_COFRE_TESTE = path.join(TMP, 'cofre.json');
delete process.env.FIGMA_TOKEN;
delete process.env.CLICKUP_API_KEY;
const cofre = (itens) => fs.writeFileSync(process.env.GERADOR_COFRE_TESTE, JSON.stringify(itens));

const ajustes = require('../src/core/ajustes.js');

test('o cofre vence a colada; a tela sabe só que vem do cofre', () => {
  ajustes.gravarChave('figma', 'figd_colada_da_principal_123');
  cofre({ 'figma-token/conta-oficial': 'figd_conta_oficial_456' });
  assert.equal(ajustes.chave('figma'), 'figd_conta_oficial_456');
  assert.equal(require('../src/core/figma.js').token(), 'figd_conta_oficial_456');
  const e = ajustes.estadoDasChaves();
  assert.deepEqual({ tem: e.figma.tem, onde: e.figma.onde }, { tem: true, onde: 'cofre' });
  assert.ok(!JSON.stringify(e).includes('figd_conta'), 'a chave não vai para a tela');
});

test('o ambiente (teste) ainda vence o cofre', () => {
  process.env.FIGMA_TOKEN = 'figd_do_ambiente_789';
  try {
    assert.equal(ajustes.chave('figma'), 'figd_do_ambiente_789');
  } finally {
    delete process.env.FIGMA_TOKEN;
  }
});

test('cofre vazio: volta à colada e depois fica sem chave', () => {
  cofre({});
  assert.equal(ajustes.chave('figma'), 'figd_colada_da_principal_123');
  ajustes.gravarChave('figma', '');
  assert.equal(ajustes.chave('figma'), null);
});

test('só o Figma lê o cofre: o ClickUp não procura lá', () => {
  cofre({ 'figma-token/conta-oficial': 'figd_x_123456', 'clickup/conta-oficial': 'pk_nao_deve_vir' });
  assert.equal(ajustes.chave('clickup'), null);
});

test('o comando do cofre: security no Mac, Gerenciador de Credenciais no Windows, nada no resto', () => {
  const c = ajustes.CHAVES.figma.cofre;
  const mac = ajustes.comandoDoCofre('darwin', c);
  assert.equal(mac[0], 'security');
  assert.deepEqual(mac[1], ['find-generic-password', '-s', 'figma-token', '-a', 'conta-oficial', '-w']);
  const win = ajustes.comandoDoCofre('win32', c);
  assert.equal(win[0], 'powershell.exe');
  assert.ok(win[1].includes('-NonInteractive'));
  const script = win[1][win[1].length - 1];
  assert.match(script, /CredRead/);
  assert.equal(c.alvoWindows, 'figma-token:conta-oficial');
  assert.match(script, new RegExp(`'${c.alvoWindows}'`));
  assert.equal(ajustes.comandoDoCofre('linux', c), null);
});
