'use strict';

/**
 * O PC se atualizando sozinho (Epic 005, 26/09/2026). Servidor falso em
 * memória com as rotas do servidor.
 *
 * O que se protege: só instala o que é mais novo; pacote adulterado ou com caminho que sai da
 * pasta não entra; versão pela metade nunca vira "a atual"; e a porta de entrada só troca de
 * código quando a baixada é mais nova que a do pacote. E, daqui: modelo sem commit (o
 * tpl-card-03 que era teste) e a lixeira nunca vão para o PC como código.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gerador-versoes-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
const { execFileSync } = require('node:child_process');
const sincronia = require('../src/core/sincronia.js');
const versoes = require('../src/core/versoes.js');

const CHAVE = 'v'.repeat(43);
let meta = null;
let pacote = null;
let servidor;

before(async () => {
  servidor = http.createServer((req, res) => {
    const b = [];
    req.on('data', (c) => b.push(c));
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${sincronia.tokenDeAcesso(CHAVE)}`) { res.writeHead(401); return res.end('{}'); }
      if (req.url === '/api/versao/publicar') { meta = JSON.parse(req.headers['x-versao']); pacote = Buffer.concat(b); return res.end('{"ok":true}'); }
      if (req.url === '/api/versao/') { if (!meta) { res.writeHead(404); return res.end('{}'); } return res.end(JSON.stringify(meta)); }
      if (req.url === '/api/versao/pacote') return res.end(pacote);
      res.writeHead(404); res.end('{}');
    });
  });
  await new Promise((ok) => servidor.listen(0, ok));
  sincronia.configurar({ chave: CHAVE, servidor: `http://127.0.0.1:${servidor.address().port}` });
  // nesta versão a atualização sozinha vem desligada; estes testes conferem o mecanismo, com ela ligada
  versoes.definirAtualizaSozinho(true);
});
after(() => { servidor.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

/** Um "app" mínimo numa pasta, com a marca dada. */
function umApp(texto, marca) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'gerador-app-'));
  fs.mkdirSync(path.join(raiz, 'src', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'src', 'ui', 'main.js'), `module.exports = ${JSON.stringify(texto)};`);
  fs.writeFileSync(path.join(raiz, 'package.json'), '{}');
  if (marca) fs.writeFileSync(path.join(raiz, 'versao.json'), JSON.stringify(marca));
  return raiz;
}

const PC = umApp('do zip', { versao: 'v1', em: 1000 });

test('sem versão publicada, nada acontece', async () => {
  assert.strictEqual(await versoes.atualizar(PC), null);
  assert.strictEqual(versoes.pastaParaCarregar(PC), null);
});

test('o Mac publica; o PC baixa, confere e instala — e a porta de entrada passa a abrir a nova', async () => {
  const mac = umApp('versão nova', { versao: 'v2', em: 2000 });
  await versoes.publicar(mac, { versao: 'v2', em: 2000, electron: null });
  const m = await versoes.atualizar(PC);
  assert.strictEqual(m.versao, 'v2');
  const pasta = versoes.pastaParaCarregar(PC);
  assert.ok(pasta.endsWith('v2'));
  assert.strictEqual(require(path.join(pasta, 'src', 'ui', 'main.js')), 'versão nova');
  assert.strictEqual(await versoes.atualizar(PC), null, 'a mesma versão de novo não reinstala');
});

test('zip novo mais recente que a baixada: vale o do zip', () => {
  const zipNovo = umApp('zip mais novo', { versao: 'v3', em: 3000 });
  assert.strictEqual(versoes.pastaParaCarregar(zipNovo), null);
});

test('versão publicada mais velha que a do PC é ignorada', async () => {
  const velho = umApp('velha', { versao: 'v0', em: 500 });
  await versoes.publicar(velho, { versao: 'v0', em: 500, electron: null });
  assert.strictEqual(await versoes.atualizar(PC), null);
  assert.ok(versoes.pastaParaCarregar(PC).endsWith('v2'));
});

test('pacote adulterado no caminho não entra', async () => {
  const mac = umApp('v4', { versao: 'v4', em: 4000 });
  await versoes.publicar(mac, { versao: 'v4', em: 4000, electron: null });
  pacote = zlib.gzipSync(Buffer.from('{"arquivos":{"src/ui/main.js":"eA=="}}'));
  await assert.rejects(versoes.atualizar(PC), /não confere/);
  assert.ok(versoes.pastaParaCarregar(PC).endsWith('v2'), 'segue na versão boa');
});

test('caminho que sai da pasta não entra, e a versão pela metade não vira a atual', async () => {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ arquivos: { 'src/ui/main.js': 'eA==', '../../fora.js': 'eA==' } })));
  pacote = gz;
  meta = { versao: 'v5', em: 5000, sha256: crypto.createHash('sha256').update(gz).digest('hex'), bytes: gz.length };
  await assert.rejects(versoes.atualizar(PC), /caminho estranho/);
  assert.ok(versoes.pastaParaCarregar(PC).endsWith('v2'));
  assert.ok(!fs.existsSync(path.join(versoes.pastaVersoes(), 'v5')));
});

test('versão que pede um Electron mais novo que o do PC: avisa em vez de instalar', async () => {
  const salvo = process.versions.electron;
  Object.defineProperty(process.versions, 'electron', { value: '44.3.0', configurable: true });
  try {
    const mac = umApp('v6', { versao: 'v6', em: 6000 });
    await versoes.publicar(mac, { versao: 'v6', em: 6000, electron: 45 });
    await assert.rejects(versoes.atualizar(PC), /Electron 45/);
  } finally {
    if (salvo === undefined) delete process.versions.electron;
    else Object.defineProperty(process.versions, 'electron', { value: salvo, configurable: true });
  }
});

test('no Mac, só vai o que o git conhece: modelo sem commit e a lixeira ficam de fora', () => {
  const raiz = umApp('com git', null);
  const esc = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true }); fs.writeFileSync(path.join(raiz, rel), txt); };
  esc('templates/estatico/tpl-card-01.json', '{}');
  esc('templates/estatico/tpl-card-01.html', '<b>');
  const git = (...a) => execFileSync('git', a, { cwd: raiz, stdio: 'ignore' });
  git('init', '-q');
  git('add', '.');
  esc('templates/estatico/tpl-card-03.json', '{"teste":1}'); // criado na tela, sem commit
  esc('templates/_lixeira/capa/tpl-capa-09.json', '{}');
  esc('src/core/novo.js', '1'); // código novo ainda sem commit: vai
  const { gz } = versoes.montarPacote(raiz, { versao: 'g', em: 1 });
  const arquivos = Object.keys(JSON.parse(zlib.gunzipSync(gz)).arquivos);
  assert.ok(arquivos.includes('templates/estatico/tpl-card-01.html'));
  assert.ok(arquivos.includes('src/core/novo.js'), 'código novo sem commit entra');
  assert.ok(!arquivos.includes('templates/estatico/tpl-card-03.json'), 'modelo sem commit não entra');
  assert.ok(!arquivos.some((a) => a.includes('_lixeira')), 'a lixeira não entra');
});
