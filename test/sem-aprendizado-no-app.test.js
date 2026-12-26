'use strict';

/**
 * O aprendizado de regras saiu do app (decisão do autor, 24/10/2026, relatório de higienização):
 * as tabelas regra, correcao, checagem e referencia ficaram sem uso.
 * Base nova nasce sem elas; base antiga, que ainda as tem, continua abrindo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-aprendizado-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

const CORTADAS = ['regra', 'correcao', 'checagem', 'referencia', 'v_regras_mais_violadas', 'v_aprendizado_pendente'];

/** Abre a base num processo próprio (o módulo guarda uma conexão só) e devolve o que há nela. */
function abrirEListar(arquivo) {
  const r = spawnSync(process.execPath, ['-e', `
    const base = require(${JSON.stringify(path.join(__dirname, '../src/core/store/base.js'))});
    base.abrir();
    const nomes = base.consultar("SELECT name FROM sqlite_master WHERE type IN ('table','view')").map((x) => x.name);
    const clientes = base.consultar('SELECT * FROM v_prontidao_cliente');
    console.log(JSON.stringify({ nomes, clientes }));
  `], { env: { ...process.env, GERADOR_BASE: arquivo }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('base nova nasce sem as tabelas e as views do aprendizado', () => {
  const { nomes } = abrirEListar(path.join(TMP, 'nova.db'));
  for (const n of CORTADAS) assert.ok(!nomes.includes(n), `"${n}" ainda nasce na base nova`);
  assert.ok(nomes.includes('v_prontidao_cliente'), 'a prontidão do cliente fica');
});

test('nenhum código do app lê ou grava as tabelas cortadas', () => {
  const raiz = path.join(__dirname, '../src');
  const arquivos = [];
  const andar = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) andar(p); else if (/\.(js|sql|html)$/.test(n.name)) arquivos.push(p); } };
  andar(raiz);
  const re = /\b(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+(?:regra|correcao|checagem|referencia)\b/i;
  const achados = arquivos.filter((a) => re.test(fs.readFileSync(a, 'utf8'))).map((a) => path.relative(raiz, a));
  assert.deepEqual(achados, []);
});

test('base antiga, que ainda tem as tabelas, continua abrindo', () => {
  const antiga = path.join(TMP, 'antiga.db');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(antiga);
  // o schema.sql de antes do corte (24/10/2026), com as quatro tabelas e as views
  db.exec(fs.readFileSync(path.join(__dirname, 'fixtures/schema-com-aprendizado-2026-10-24.sql'), 'utf8'));
  db.exec("INSERT INTO cliente (slug, nome) VALUES ('ana', 'Ana')");
  db.close();
  const { nomes, clientes } = abrirEListar(antiga);
  assert.ok(nomes.includes('regra'), 'não apaga tabela de base antiga');
  assert.deepEqual(clientes.map((c) => c.slug), ['ana'], 'a lista de clientes da base antiga continua');
});
