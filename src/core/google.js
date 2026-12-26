'use strict';

/**
 * O login no Google Drive, do próprio app, igual no Mac e no Windows. Fala com a API do Drive direto
 * (nativo/drive-api.js). Um login por computador; o token fica AQUI, ao lado da base, e nunca vai para a sincronia.
 *
 * O cliente OAuth é o de quem usa. Vem, nesta ordem: GERADOR_GOOGLE_CLIENTE, o `google-cliente.json` que o
 * empacotador do Windows põe no pacote (fora do git), ou o do programa `gws`.
 *
 * UM GOOGLE POR ESPAÇO: o espaço principal usa o cliente acima e o `google.json`; cada outro espaço usa o
 * cliente colado em Editar espaços (ou importado pela CLI, `definirClientePessoal`) e o seu próprio token,
 * `google-<espaço>.json`. Um cliente "Interno" de organização bloqueia conta de fora: por isso são separados, e
 * um espaço nunca usa o login do outro.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const base = require('./store/base.js');

const ESCOPOS = ['https://www.googleapis.com/auth/drive', 'openid', 'email'];
const URL_TOKEN = () => process.env.GERADOR_GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
/** A conta Google de um espaço: 'principal' (vazio também) ou o slug do espaço pessoal. */
const contaDoEspaco = (espaco) => (!espaco || espaco === 'principal' ? 'principal' : String(espaco));
function validar(espaco) {
  const c = contaDoEspaco(espaco);
  if (!/^[a-z0-9]+$/.test(c)) throw new Error(`espaço inválido para o Google: "${espaco}"`);
  return c;
}
const caminhoToken = (espaco = 'principal') => {
  const c = validar(espaco);
  return path.join(path.dirname(base.caminhoBase()), c === 'principal' ? 'google.json' : `google-${c}.json`);
};

/** { id, segredo } de um client_secret do Google Cloud ({ installed | web: { client_id, client_secret } }). */
function lerCliente(texto) {
  try {
    const j = typeof texto === 'string' ? JSON.parse(texto) : texto;
    const c = j?.installed || j?.web || j;
    const id = c?.client_id || c?.id;
    const segredo = c?.client_secret || c?.segredo;
    return id && segredo ? { id: String(id), segredo: String(segredo) } : null;
  } catch {
    return null;
  }
}

/** O cliente OAuth pessoal (dos espaços pessoais), ou null. */
function clientePessoal() {
  return lerCliente(require('./ajustes.js').chave('googlePessoal'));
}

/**
 * Guarda o cliente OAuth pessoal: o client_secret baixado do Google Cloud (o texto do JSON, o caminho do
 * arquivo ou { id, segredo }). Recusa o do espaço principal — com ele, a conta pessoal leva o "Acesso bloqueado".
 */
function definirClientePessoal(entrada) {
  let texto = entrada;
  if (typeof entrada === 'string' && !entrada.trim().startsWith('{') && fs.existsSync(entrada)) texto = fs.readFileSync(entrada, 'utf8');
  const c = lerCliente(texto);
  if (!c) throw new Error('não achei o client_id e o client_secret — cole o JSON baixado do Google Cloud (o "client_secret_….json") ou importe o arquivo');
  if (clienteDaPrincipal()?.id === c.id) throw new Error('esse é o cliente do espaço principal (interno da organização): a conta pessoal é bloqueada nele — use o cliente OAuth da conta pessoal');
  require('./ajustes.js').gravarChave('googlePessoal', JSON.stringify({ id: c.id, segredo: c.segredo }));
  return { id: c.id };
}

/** O cliente OAuth do espaço: o espaço principal com o dela; o pessoal com o pessoal (nunca o do espaço principal). */
function cliente(espaco = 'principal') {
  return validar(espaco) === 'principal' ? clienteDaPrincipal() : clientePessoal();
}

function clienteDaPrincipal() {
  const lugares = [
    process.env.GERADOR_GOOGLE_CLIENTE,
    path.join(__dirname, '../../google-cliente.json'),
    // a versão baixada sozinha (core/versoes.js) roda de outra pasta: o cliente fica no pacote do PC
    process.resourcesPath && path.join(process.resourcesPath, 'app', 'google-cliente.json'),
    // embutido no pacote do app de design (Epic 006 de lá): resources/app/biel
    process.resourcesPath && path.join(process.resourcesPath, 'app', 'biel', 'google-cliente.json'),
    path.join(os.homedir(), '.config', 'gws', 'client_secret.json'),
  ].filter(Boolean);
  for (const p of lugares) {
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      const c = j.installed || j.web || j;
      if (c.client_id && c.client_secret) return { id: c.client_id, segredo: c.client_secret };
    } catch { /* próximo */ }
  }
  return null;
}

function lerToken(espaco = 'principal') {
  try {
    return JSON.parse(fs.readFileSync(caminhoToken(espaco), 'utf8'));
  } catch {
    return null;
  }
}
function gravarToken(espaco, t) {
  const arq = caminhoToken(espaco);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const tmp = `${arq}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(t, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, arq);
}

/** Conectado = tem o token de renovação deste computador, para esse espaço. */
const conectado = (espaco = 'principal') => !!lerToken(espaco)?.renovacao;
/** Para a tela: `conta` é o e-mail; `cliente`, qual cliente OAuth o espaço usa. Nunca o segredo. */
function estado(espaco = 'principal') {
  const c = validar(espaco);
  const t = lerToken(c);
  return { espaco: c, conectado: !!t?.renovacao, conta: t?.conta || null, temCliente: !!cliente(c), cliente: c === 'principal' ? 'principal' : 'pessoal' };
}
function desconectar(espaco = 'principal') {
  fs.rmSync(caminhoToken(espaco), { force: true });
}

async function trocar(corpo) {
  const r = await fetch(URL_TOKEN(), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(corpo).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`o Google recusou (${r.status}${j.error ? `: ${j.error}` : ''})`);
  return j;
}

/** O token de acesso válido agora — renova quando falta menos de um minuto para vencer. */
async function tokenDeAcesso(espaco = 'principal') {
  const conta = validar(espaco);
  const t = lerToken(conta);
  if (!t?.renovacao) throw new Error(conta === 'principal' ? 'o Google Drive não está conectado neste computador (Ajustes → Google Drive)' : `o espaço "${conta}" não está conectado ao Google neste computador (Editar espaços → o espaço → Conectar o Google)`);
  if (t.acesso && t.expira > Date.now() + 60_000) return t.acesso;
  const c = cliente(conta);
  if (!c) throw new Error(conta === 'principal' ? 'sem o cliente OAuth do Google' : 'sem o cliente OAuth pessoal do Google (Editar espaços → o espaço)');
  const j = await trocar({ client_id: c.id, client_secret: c.segredo, refresh_token: t.renovacao, grant_type: 'refresh_token' });
  gravarToken(conta, { ...t, acesso: j.access_token, expira: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}

/**
 * O login: abre o navegador na tela do Google, recebe a resposta num endereço local deste
 * computador (127.0.0.1, porta livre) e guarda o token. PKCE: o código só vale com o segredo que
 * nunca saiu daqui.
 */
async function entrar({ abrirNavegador, tempo = 5 * 60 * 1000, conta: espaco = 'principal' } = {}) {
  const conta = validar(espaco);
  const c = cliente(conta);
  if (!c) {
    throw new Error(conta === 'principal'
      ? 'sem o cliente OAuth do Google — no Mac ele vem do gws; no PC, do pacote'
      : 'falta o cliente OAuth PESSOAL do Google — Editar espaços → o espaço → "Cliente OAuth pessoal", ou na CLI: google cliente-pessoal <arquivo client_secret.json>');
  }
  const verificador = crypto.randomBytes(32).toString('base64url');
  const desafio = crypto.createHash('sha256').update(verificador).digest('base64url');
  const estadoOauth = crypto.randomBytes(16).toString('hex');

  const { codigo, redirecionar } = await new Promise((resolver, recusar) => {
    const servidor = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/') { res.writeHead(404).end(); return; }
      const ok = u.searchParams.get('state') === estadoOauth && u.searchParams.get('code');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<meta charset="utf-8"><body style="font:16px system-ui;padding:40px">${ok ? '✓ Biel conectado ao Google Drive. Pode fechar esta aba.' : 'Não deu certo — volte ao Biel e tente de novo.'}</body>`);
      clearTimeout(relogio);
      servidor.close();
      if (ok) resolver({ codigo: u.searchParams.get('code'), redirecionar: `http://127.0.0.1:${servidor.address()?.port || porta}` });
      else recusar(new Error(u.searchParams.get('error') || 'o Google não devolveu a autorização'));
    });
    let porta = 0;
    const relogio = setTimeout(() => { servidor.close(); recusar(new Error('o login no Google não foi concluído em 5 minutos')); }, tempo);
    servidor.listen(0, '127.0.0.1', () => {
      porta = servidor.address().port;
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      for (const [k, v] of Object.entries({
        client_id: c.id, redirect_uri: `http://127.0.0.1:${porta}`, response_type: 'code', scope: ESCOPOS.join(' '),
        // no pessoal, a escolha da conta: o navegador costuma estar logado na do espaço principal
        access_type: 'offline', prompt: conta === 'principal' ? 'consent' : 'consent select_account', code_challenge: desafio, code_challenge_method: 'S256', state: estadoOauth,
      })) url.searchParams.set(k, v);
      Promise.resolve(abrirNavegador(url.toString())).catch(recusar);
    });
  });

  const j = await trocar({ client_id: c.id, client_secret: c.segredo, code: codigo, code_verifier: verificador, redirect_uri: redirecionar, grant_type: 'authorization_code' });
  if (!j.refresh_token) throw new Error('o Google não devolveu o token de renovação — tente de novo');
  let email = null;
  try {
    email = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString()).email || null;
  } catch { /* sem o e-mail, conecta assim mesmo */ }
  gravarToken(conta, { renovacao: j.refresh_token, acesso: j.access_token, expira: Date.now() + (j.expires_in || 3600) * 1000, conta: email });
  return estado(conta);
}

module.exports = { ESCOPOS, contaDoEspaco, cliente, definirClientePessoal, conectado, estado, desconectar, tokenDeAcesso, entrar, caminhoToken };
