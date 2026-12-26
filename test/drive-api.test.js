'use strict';

/**
 * O Drive sem o `gws` (Epic 005, 26/09/2026): o drive.js, com o login do próprio app, falando com
 * um Google de mentira local. O que o gerador faz no Drive continua igual — listar, criar pasta,
 * subir (novo e substituindo, que mantém o link), ler e baixar — e o token vencido se renova.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-api-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
fs.writeFileSync(path.join(TMP, 'cliente.json'), JSON.stringify({ installed: { client_id: 'id-teste', client_secret: 'segredo-teste' } }));
process.env.GERADOR_GOOGLE_CLIENTE = path.join(TMP, 'cliente.json');

const ESTADO = path.join(TMP, 'google-falso.json');
const lerFalso = () => JSON.parse(fs.readFileSync(ESTADO, 'utf8'));
let processo;

before(async () => {
  processo = require('node:child_process').spawn(process.execPath, [path.join(__dirname, '..', 'testes-navegador', '_google-falso.js'), ESTADO], { stdio: ['ignore', 'pipe', 'inherit'] });
  const porta = await new Promise((r) => processo.stdout.once('data', (d) => r(String(d).trim())));
  process.env.GERADOR_GOOGLE_API = `http://127.0.0.1:${porta}`;
  process.env.GERADOR_GOOGLE_TOKEN_URL = `http://127.0.0.1:${porta}/token`;
  // "logado" neste computador, com o token de acesso ainda válido
  fs.writeFileSync(path.join(TMP, 'google.json'), JSON.stringify({ renovacao: 'renova', acesso: 'acesso-valido', expira: Date.now() + 3600_000, conta: 'autor@teste' }));
});
after(() => { processo.kill(); fs.rmSync(TMP, { recursive: true, force: true }); });

const drive = require('../src/core/drive.js');

test('listar, ler e baixar pelo login do app', () => {
  assert.deepEqual(drive.listarPasta('pasta1').map((f) => f.name), ['logo.png']);
  assert.equal(drive.metadados('f1').size, String('conteudo-da-logo'.length));
  const destino = path.join(TMP, 'baixados', 'logo.png');
  drive.baixarArquivo('f1', destino);
  assert.equal(fs.readFileSync(destino, 'utf8'), 'conteudo-da-logo');
});

test('criar pasta; subir novo; subir de novo SUBSTITUI (o link continua o mesmo)', () => {
  const p = drive.criarPasta('Setembro', 'pasta1');
  assert.ok(p.id);
  const arte = path.join(TMP, 'capa.png');
  fs.writeFileSync(arte, 'primeira');
  const a = drive.enviarArquivo(arte, p.id);
  assert.equal(a.substituiu, false);
  fs.writeFileSync(arte, 'corrigida');
  const b = drive.enviarArquivo(arte, p.id);
  assert.equal(b.substituiu, true);
  assert.equal(b.id, a.id, 'mesmo arquivo no Drive — o link passado para a copy não muda');
  assert.equal(lerFalso().arquivos[a.id].conteudo, 'corrigida');
});

test('token vencido se renova sozinho e o token nunca vai na URL', () => {
  const t = JSON.parse(fs.readFileSync(path.join(TMP, 'google.json'), 'utf8'));
  fs.writeFileSync(path.join(TMP, 'google.json'), JSON.stringify({ ...t, acesso: 'velho', expira: Date.now() - 1000 }));
  const antes = lerFalso().renovou;
  assert.ok(drive.listarPasta('pasta1').some((f) => f.name === 'logo.png'));
  assert.equal(lerFalso().renovou, antes + 1);
  assert.ok(lerFalso().vistos.every((v) => !v.rota.includes('acesso')), 'token só no cabeçalho');
});

test('sem login e sem gws: diz o que fazer', () => {
  const t = fs.readFileSync(path.join(TMP, 'google.json'));
  fs.rmSync(path.join(TMP, 'google.json'));
  const gws = process.platform === 'darwin' && fs.existsSync(path.join(os.homedir(), '.cargo/bin/gws'));
  try {
    if (!gws) assert.throws(() => drive.listarPasta('pasta1'), /Ajustes → Google Drive/);
  } finally {
    fs.writeFileSync(path.join(TMP, 'google.json'), t);
  }
});
