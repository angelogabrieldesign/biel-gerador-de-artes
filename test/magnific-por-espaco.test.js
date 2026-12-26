'use strict';

/**
 * Magnific/Freepik POR ESPAÇO + gerar imagem (26/10/2026, aprovado pelo autor). A chave era uma só (a da
 * Principal) e servia só para o Melhorar. Agora o espaço principal usa a do espaço principal e os espaços pessoais, a da conta pessoal
 * NOVA (colada no app, nunca no chat) — sem nunca cair na do espaço principal. E gerar imagem pela API da Freepik com a
 * mesma chave do espaço, com o custo mostrado ANTES. A API é de mentira, local; nada gasta crédito.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'magnific-espaco-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
process.env.MAGNIFIC_API_KEY = 'chave-da-principal';
delete process.env.MAGNIFIC_API_KEY_PESSOAL;

const vistos = [];
let servidor;
before(async () => {
  servidor = http.createServer(async (req, res) => {
    const corpo = await new Promise((r) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => r(Buffer.concat(b).toString())); });
    vistos.push({ metodo: req.method, rota: req.url, chave: req.headers['x-freepik-api-key'], corpo: corpo ? JSON.parse(corpo) : null });
    const json = (d) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const base = `http://127.0.0.1:${servidor.address().port}`;
    if (req.method === 'POST' && req.url === '/v1/ai/mystic') return json({ data: { task_id: 'tarefa-1', status: 'IN_PROGRESS', generated: [] } });
    if (req.method === 'GET' && req.url === '/v1/ai/mystic/tarefa-1') return json({ data: { task_id: 'tarefa-1', status: 'COMPLETED', generated: [`${base}/img/gerada.png`] } });
    if (req.method === 'POST' && req.url === '/v1/ai/image-upscaler') return json({ data: { task_id: 'up-1' } });
    if (req.method === 'GET' && req.url === '/v1/ai/image-upscaler/up-1') return json({ data: { status: 'COMPLETED', generated: [`${base}/img/melhor.jpg`] } });
    if (req.url.startsWith('/img/')) { res.writeHead(200); return res.end(`bytes-${req.url.slice(5)}`); }
    res.writeHead(404); res.end('{}');
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  process.env.GERADOR_FREEPIK_API = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => { servidor.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

const magnific = require('../src/core/magnific.js');
const ajustes = require('../src/core/ajustes.js');
const PESSOAL = 'pessoal';

test('a chave por espaço: o espaço principal com a dela; o pessoal com a pessoal e NUNCA a do espaço principal', () => {
  assert.equal(magnific.chaveDoEspaco('principal'), 'chave-da-principal');
  assert.equal(magnific.chaveDoEspaco(null), 'chave-da-principal');
  assert.throws(() => magnific.chaveDoEspaco(PESSOAL), /conta pessoal.*Ajustes/);
  assert.equal(ajustes.estadoDasChaves().magnificPessoal.tem, false, 'a chave pessoal aparece nos Ajustes para colar');
  ajustes.gravarChave('magnificPessoal', 'chave-pessoal-nova-123');
  assert.equal(magnific.chaveDoEspaco(PESSOAL), 'chave-pessoal-nova-123');
  assert.equal(magnific.chaveDoEspaco('loja'), 'chave-pessoal-nova-123', 'os espaços pessoais dividem a conta pessoal');
  assert.equal(magnific.chaveDoEspaco('principal'), 'chave-da-principal');
});

test('a proporção da imagem sai do formato do modelo', () => {
  assert.equal(magnific.proporcaoDoFormato(1080, 1920), 'social_story_9_16');
  assert.equal(magnific.proporcaoDoFormato(1080, 1350), 'social_post_4_5');
  assert.equal(magnific.proporcaoDoFormato(1080, 1080), 'square_1_1');
  assert.equal(magnific.proporcaoDoFormato(1920, 1080), 'widescreen_16_9');
});

test('o orçamento ANTES de gerar: quantos créditos e de qual conta', () => {
  const o = magnific.orcamentoDeGerar({ espaco: PESSOAL });
  assert.equal(o.conta, 'pessoal');
  assert.ok(o.creditos > 0);
  assert.equal(o.estimativa, true);
  assert.match(magnific.fraseDoOrcamento(o), /~\d+ créditos da conta pessoal/);
  assert.match(magnific.fraseDoOrcamento(magnific.orcamentoDeGerar({ espaco: 'principal' })), /conta do espaço principal/);
});

test('gerar: manda o pedido com a chave do espaço e a proporção, espera e baixa a imagem', async () => {
  vistos.length = 0;
  const r = await magnific.gerar('retrato de uma impressora 3D em estúdio, luz suave', { espaco: PESSOAL, largura: 1080, altura: 1920 });
  const pedido = vistos.find((v) => v.metodo === 'POST');
  assert.equal(pedido.chave, 'chave-pessoal-nova-123');
  assert.equal(pedido.corpo.prompt, 'retrato de uma impressora 3D em estúdio, luz suave');
  assert.equal(pedido.corpo.aspect_ratio, 'social_story_9_16');
  assert.ok(vistos.filter((v) => v.metodo === 'GET' && v.rota.startsWith('/v1/')).every((v) => v.chave === 'chave-pessoal-nova-123'));
  assert.equal(fs.readFileSync(r.arquivo, 'utf8'), 'bytes-gerada.png');
  assert.ok(r.arquivo.startsWith(path.join(TMP, 'raiz')), 'fica na pasta de dados do app');
  assert.equal(r.creditos, magnific.orcamentoDeGerar({ espaco: PESSOAL }).creditos);
  await assert.rejects(magnific.gerar('   ', { espaco: PESSOAL }), /descreva a imagem/);
});

test('o Melhorar também usa a chave do espaço', async () => {
  vistos.length = 0;
  const foto = path.join(TMP, 'foto.jpg');
  fs.writeFileSync(foto, 'foto-pequena');
  await magnific.melhorar(foto, { espaco: PESSOAL });
  assert.equal(vistos.find((v) => v.metodo === 'POST').chave, 'chave-pessoal-nova-123');
});
