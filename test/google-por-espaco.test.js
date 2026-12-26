'use strict';

/**
 * O Google POR ESPAÇO: o espaço principal usa um cliente OAuth e uma conta; os outros usam o cliente pessoal,
 * com um token por espaço, e um nunca usa o login do outro. Google de mentira em processo à parte (o
 * drive.js espera o drive-api de forma síncrona).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'google-espaco-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
fs.writeFileSync(path.join(TMP, 'cliente.json'), JSON.stringify({ installed: { client_id: 'id-principal.apps.googleusercontent.com', client_secret: 'segredo-principal' } }));
process.env.GERADOR_GOOGLE_CLIENTE = path.join(TMP, 'cliente.json');
delete process.env.GERADOR_GOOGLE_CLIENTE_PESSOAL_JSON;

const ESTADO = path.join(TMP, 'google-falso.json');
const lerFalso = () => JSON.parse(fs.readFileSync(ESTADO, 'utf8'));
let processo;
before(async () => {
  processo = require('node:child_process').spawn(process.execPath, [path.join(__dirname, '..', 'testes-navegador', '_google-falso.js'), ESTADO], { stdio: ['ignore', 'pipe', 'inherit'] });
  const porta = await new Promise((r) => processo.stdout.once('data', (d) => r(String(d).trim())));
  process.env.GERADOR_GOOGLE_API = `http://127.0.0.1:${porta}`;
  process.env.GERADOR_GOOGLE_TOKEN_URL = `http://127.0.0.1:${porta}/token`;
});
after(() => { processo.kill(); fs.rmSync(TMP, { recursive: true, force: true }); });

const google = require('../src/core/google.js');
const drive = require('../src/core/drive.js');
const PESSOAL = 'pessoal';
const token = (nome, t) => fs.writeFileSync(path.join(TMP, nome), JSON.stringify(t));

test('cada espaço tem o seu token: o espaço principal no google.json de sempre; o pessoal, no dele', () => {
  assert.equal(google.contaDoEspaco(null), 'principal');
  assert.equal(google.contaDoEspaco('principal'), 'principal');
  assert.equal(google.contaDoEspaco(PESSOAL), PESSOAL);
  assert.equal(path.basename(google.caminhoToken()), 'google.json', 'o espaço principal não muda de arquivo: o login de hoje continua valendo');
  assert.equal(path.basename(google.caminhoToken(PESSOAL)), `google-${PESSOAL}.json`);
  assert.throws(() => google.caminhoToken('../x'), /espaço inválido/);
  token('google.json', { renovacao: 'r', acesso: 'acesso-valido', expira: Date.now() + 3600_000, conta: 'trabalho@exemplo.com' });
  assert.equal(google.estado('principal').conectado, true);
  assert.equal(google.estado(PESSOAL).conectado, false, 'o login do espaço principal não vale no espaço pessoal');
});

test('o cliente OAuth pessoal: colado (o JSON baixado do Google Cloud) ou importado de arquivo; o do espaço principal é recusado', () => {
  assert.equal(google.cliente(PESSOAL), null, 'sem o pessoal, o espaço pessoal NÃO usa o do espaço principal');
  assert.equal(google.estado(PESSOAL).temCliente, false);
  assert.throws(() => google.definirClientePessoal(fs.readFileSync(path.join(TMP, 'cliente.json'), 'utf8')), /cliente do espaço principal/);
  assert.throws(() => google.definirClientePessoal('{"nada": 1}'), /client_id/);
  const arq = path.join(TMP, 'client_secret_pessoal.json');
  fs.writeFileSync(arq, JSON.stringify({ installed: { client_id: 'id-pessoal', client_secret: 'segredo-pessoal' } }));
  google.definirClientePessoal(arq);
  assert.deepEqual(google.cliente(PESSOAL), { id: 'id-pessoal', segredo: 'segredo-pessoal' });
  assert.equal(google.cliente('principal').id, 'id-principal.apps.googleusercontent.com', 'o espaço principal continua com o dela');
  assert.equal(google.estado(PESSOAL).cliente, 'pessoal');
  // o segredo não aparece no estado (a tela recebe o estado)
  assert.ok(!JSON.stringify(google.estado(PESSOAL)).includes('segredo-pessoal'));
});

test('o Drive vai pela conta do espaço: daConta e a conta padrão (o espaço aberto)', () => {
  token(`google-${PESSOAL}.json`, { renovacao: 'rp', acesso: 'acesso-pessoal', expira: Date.now() + 3600_000, conta: 'pessoal@exemplo.com' });
  const auth = () => lerFalso().vistos.at(-1).auth;
  drive.listarPasta('pasta1');
  assert.equal(auth(), 'Bearer acesso-valido', 'sem espaço: o espaço principal');
  drive.daConta(PESSOAL).listarPasta('pasta1');
  assert.equal(auth(), 'Bearer acesso-pessoal', 'daConta: a conta pessoal');
  drive.listarPasta('pasta1');
  assert.equal(auth(), 'Bearer acesso-valido', 'daConta não vaza para a chamada seguinte');
  drive.usarContaPadrao(PESSOAL);
  try {
    drive.listarPasta('pasta1');
    assert.equal(auth(), 'Bearer acesso-pessoal', 'o espaço aberto é pessoal: a conta pessoal');
    drive.daConta('principal').listarPasta('pasta1');
    assert.equal(auth(), 'Bearer acesso-valido', 'o explícito vence o padrão');
  } finally {
    drive.usarContaPadrao('principal');
  }
});

test('a renovação do token pessoal usa o cliente PESSOAL (o interno do espaço principal bloqueia a conta pessoal)', () => {
  token(`google-${PESSOAL}.json`, { renovacao: 'rp', acesso: 'velho', expira: Date.now() - 1000, conta: 'pessoal@exemplo.com' });
  drive.daConta(PESSOAL).listarPasta('pasta1');
  assert.equal(lerFalso().clientes.at(-1), 'id-pessoal');
  assert.equal(lerFalso().vistos.at(-1).auth, 'Bearer acesso-pessoal-novo');
});

test('espaço pessoal sem login: diz onde conectar, e NUNCA cai no gws (que é a conta do espaço principal)', () => {
  fs.rmSync(path.join(TMP, `google-${PESSOAL}.json`));
  const antes = lerFalso().vistos.length;
  assert.throws(() => drive.daConta(PESSOAL).listarPasta('pasta1'), /não está conectado ao Google.*Editar espaços/);
  assert.equal(lerFalso().vistos.length, antes, 'nada foi ao Google');
});

test('o login do espaço pessoal pede o cliente pessoal e deixa escolher a conta', async () => {
  let url = null;
  await assert.rejects(google.entrar({ conta: PESSOAL, tempo: 50, abrirNavegador: (u) => { url = new URL(u); } }), /5 minutos|não foi concluído/);
  assert.equal(url.searchParams.get('client_id'), 'id-pessoal');
  assert.match(url.searchParams.get('prompt'), /select_account/);
});

test('daConta respeita o Drive de mentira dos testes (a função trocada em module.exports)', () => {
  const antes = drive.listarPasta;
  drive.listarPasta = () => [{ id: 'falso', name: 'do teste' }];
  try {
    assert.deepEqual(drive.daConta(PESSOAL).listarPasta('x'), [{ id: 'falso', name: 'do teste' }]);
  } finally {
    drive.listarPasta = antes;
  }
});
