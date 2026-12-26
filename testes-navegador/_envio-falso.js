'use strict';
// O Drive e o ClickUp de mentira do ENVIO (Story 9.4a, 20/10/2026). Entra por
//   NODE_OPTIONS="--require /caminho/testes-navegador/_envio-falso.js"
// como o `_clickup-falso.js`: no processo principal do app (Electron), na CLI (`node src/cli/index.js`)
// e em qualquer filho que herde o NODE_OPTIONS.
//
// Por que um falso novo: o `_clickup-falso.js` RECUSA toda escrita, e o envio é feito de escritas —
// comentário, status, responsável. E o `fecharCiclo` chama `comentar`/`mudarStatus` por dentro do
// módulo, não pelas exportadas: trocar a função exportada não pega. Por isso o ClickUp daqui responde
// no `fetch` (o `pedir` do clickup.js é quem chama), em memória.
//
// O que faz, no processo onde entra (só com ENVIO_FALSO apontando para o JSON de configuração):
//   - Drive: troca TODAS as funções de src/core/drive.js que falam com o Drive por versões que gravam o
//     "enviado" no estado (ENVIO_FALSO_ESTADO). Nunca `gws`, nunca `drive-api.js`: o `execFileSync` de
//     um dos dois é recusado antes mesmo de o drive.js carregar;
//   - ClickUp: responde em memória o `fetch` para api.clickup.com — GET da tarefa, comentário, status,
//     responsável —, anotando método, caminho e corpo. 429 e "token recusado" injetáveis;
//   - rede: qualquer outro host fora desta máquina é recusado (fetch, http, https) e anotado;
//   - a chave do ClickUp do processo vira uma de mentira: nenhuma de verdade é lida.
//
// Configuração (relida A CADA chamada — o teste muda no meio sem reabrir o processo):
//   {
//     "tarefas": { "<id>": { "name", "custom_fields", "creator", "assignees" } },   // GET; sem ela, 404
//     "clickup429": { "<id>": { "tarefa"|"comentario"|"status"|"responsavel": <quantas vezes> } },
//     "clickupErro": { "<id>": { "<passo>": <status http> } },                      // sempre
//     "tokenRecusado": false,
//     "drive": {
//       "semCredencial": false,
//       "falharCliente": { "<nome do cliente>": "<mensagem>" },     // no resolverDestino
//       "falharArquivo": { "<pedaço do nome no Drive>": "<mensagem>" },   // no enviarArquivo
//       "existentes": { "<id da pasta>": ["04 - Card 4.png"] }        // já estavam na pasta
//     }
//   }
// Registro (ENVIO_FALSO_REGISTRO, uma linha JSON por evento, NA ORDEM): `{ tipo: 'drive', op, ... }`,
// `{ tipo: 'clickup', metodo, caminho, corpo, passo, resposta }`, `{ tipo: 'rede', host }`.
// Sem ENVIO_FALSO, não faz nada: carregar por engano não muda o app.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CONFIG = process.env.ENVIO_FALSO;
const REGISTRO = process.env.ENVIO_FALSO_REGISTRO || null;
const ESTADO = process.env.ENVIO_FALSO_ESTADO || (CONFIG ? `${CONFIG}.estado.json` : null);

function anotar(evento) {
  if (!REGISTRO) return;
  try { fs.appendFileSync(REGISTRO, `${JSON.stringify(evento)}\n`); } catch { /* o teste ainda vê o efeito */ }
}

const lerJson = (f, vazio) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return vazio; } };
const config = () => lerJson(CONFIG, {});
// o estado vive em arquivo: a CLI do `--falhas` é OUTRO processo e tem de ver o que a primeira subiu
const estado = () => lerJson(ESTADO, { pastas: {}, contados: {} });
const gravarEstado = (e) => fs.writeFileSync(ESTADO, JSON.stringify(e, null, 2));

// loopback é a própria máquina (os servidores falsos dos testes, o motor de render)
const local = (host) => /^(127\.\d+\.\d+\.\d+|localhost|\[?::1\]?)$/i.test(String(host || '').replace(/:\d+$/, ''));

if (CONFIG) {
  // a chave de mentira vem ANTES de tudo: `ajustes.chave('clickup')` lê o ambiente primeiro
  process.env.CLICKUP_API_KEY = 'pk_envio_falso_nunca_vale';

  // o relógio do 429 no processo REAL (a CLI): o envio espera 15/30/60 s com `setTimeout` de 1 s por
  // tique. ENVIO_FALSO_SEGUNDO_MS encurta só os timers de exatamente 1000 ms — o código do envio continua
  // o de verdade, e o teste não espera 105 s por demanda
  const segundo = Number(process.env.ENVIO_FALSO_SEGUNDO_MS);
  if (segundo > 0) {
    const original = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...resto) => original(fn, ms === 1000 ? segundo : ms, ...resto);
  }

  // ── nada de gws nem drive-api.js, nem por um caminho que este falso não previu
  const cp = require('node:child_process');
  for (const fn of ['execFileSync', 'execFile', 'spawn', 'spawnSync']) {
    const original = cp[fn];
    cp[fn] = function (cmd, args, ...resto) {
      const tudo = [cmd, ...(Array.isArray(args) ? args : [])].map(String).join(' ');
      if (/\bgws\b|drive-api\.js/.test(tudo)) {
        anotar({ tipo: 'drive', op: 'RECUSADO', comando: tudo.slice(0, 200) });
        throw new Error('Drive falso: chamada ao Drive de verdade recusada');
      }
      return original.call(this, cmd, args, ...resto);
    };
  }

  const drive = require(path.join(__dirname, '..', 'src', 'core', 'drive.js'));
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const SEM_CREDENCIAL = 'o Google Drive não está conectado neste computador — Ajustes → Google Drive → Conectar';
  const credencial = () => { if (config().drive?.semCredencial) throw new Error(SEM_CREDENCIAL); };

  drive.resolverDestino = (nomeCliente, dataIso) => {
    anotar({ tipo: 'drive', op: 'resolverDestino', cliente: nomeCliente, data: dataIso });
    credencial();
    const falha = config().drive?.falharCliente?.[nomeCliente];
    if (falha) throw new Error(falha);
    const [ano, mes] = String(dataIso).split('-');
    return {
      pasta: { id: `pasta-${norm(nomeCliente)}-${dataIso}`, name: dataIso },
      caminho: `${nomeCliente} / 05 - Criativos — ${nomeCliente} / Conteúdo Feed / ${ano} / ${mes}. Mês / ${dataIso}`,
    };
  };
  drive.listarPasta = (pastaId) => {
    anotar({ tipo: 'drive', op: 'listarPasta', pasta: pastaId });
    credencial();
    const ja = config().drive?.existentes?.[pastaId] || [];
    const subidos = Object.keys(estado().pastas[pastaId] || {});
    return [...new Set([...ja, ...subidos])].map((name, i) => ({ id: `arq-${i}`, name, mimeType: 'image/png' }));
  };
  drive.enviarArquivo = (arquivo, pastaId, { nome = path.basename(arquivo) } = {}) => {
    // como o de verdade: arquivo que não existe nem tenta
    if (!fs.existsSync(arquivo)) throw new Error(`não achei ${arquivo}`);
    const sha1 = crypto.createHash('sha1').update(fs.readFileSync(arquivo)).digest('hex');
    anotar({ tipo: 'drive', op: 'enviarArquivo', pasta: pastaId, nome, sha1 });
    credencial();
    const falha = Object.entries(config().drive?.falharArquivo || {}).find(([pedaco]) => nome.includes(pedaco));
    if (falha) throw new Error(falha[1]);
    const e = estado();
    const pasta = (e.pastas[pastaId] ||= {});
    const substituiu = !!pasta[nome] || (config().drive?.existentes?.[pastaId] || []).includes(nome);
    pasta[nome] = sha1;
    gravarEstado(e);
    return { id: `arq-${norm(nome)}`, name: nome, webViewLink: `https://drive.falso/${norm(nome)}`, substituiu };
  };
  // o resto do drive.js que fala com o Drive: nunca de verdade, mesmo que alguém chame no teste
  for (const nome of ['criarPasta', 'acharPastaCliente', 'pastasDeMaterial', 'baixarArquivo', 'metadados', 'logosDoCliente', 'pastaDeFotosDoCliente']) {
    drive[nome] = () => {
      anotar({ tipo: 'drive', op: nome });
      throw new Error(`Drive falso: ${nome} não existe no envio de mentira`);
    };
  }

  // ── o ClickUp, no fetch
  const passoDe = (metodo, caminho, corpo) => {
    if (metodo === 'GET' && /^\/task\/[^/]+$/.test(caminho)) return 'tarefa';
    if (metodo === 'POST' && /^\/task\/[^/]+\/comment$/.test(caminho)) return 'comentario';
    if (metodo === 'PUT' && /^\/task\/[^/]+$/.test(caminho)) return corpo?.assignees ? 'responsavel' : corpo?.status ? 'status' : 'tarefa-put';
    return 'outro';
  };
  const resposta = (status, corpo) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

  function clickupFalso(url, init = {}) {
    const metodo = String(init.method || 'GET').toUpperCase();
    const caminho = url.pathname.replace(/^\/api\/v2/, '');
    let corpo = null;
    try { corpo = init.body ? JSON.parse(init.body) : null; } catch { corpo = String(init.body); }
    const passo = passoDe(metodo, caminho, corpo);
    const tarefa = /^\/task\/([^/]+)/.exec(caminho)?.[1] || null;
    const c = config();
    const responder = (status, dados) => {
      anotar({ tipo: 'clickup', metodo, caminho, corpo, passo, resposta: status });
      return resposta(status, dados);
    };
    if (c.tokenRecusado) return responder(401, { err: 'Token invalid' });
    // 429 nas N primeiras vezes daquele passo daquela tarefa (contadas no estado: valem entre processos)
    const quantos = tarefa ? c.clickup429?.[tarefa]?.[passo] || 0 : 0;
    if (quantos) {
      const e = estado();
      const chave = `${tarefa}:${passo}`;
      const ja = e.contados[chave] || 0;
      if (ja < quantos) {
        e.contados[chave] = ja + 1;
        gravarEstado(e);
        return responder(429, { err: 'Rate limit reached' });
      }
    }
    const erro = tarefa ? c.clickupErro?.[tarefa]?.[passo] : null;
    if (erro) return responder(erro, { err: `erro ${erro} de mentira` });
    if (passo === 'tarefa') {
      const t = c.tarefas?.[tarefa];
      return t ? responder(200, { id: tarefa, ...t }) : responder(404, { err: 'Task not found' });
    }
    if (passo === 'comentario') return responder(200, { id: `c-${Date.now()}` });
    if (passo === 'status' || passo === 'responsavel') return responder(200, '');
    return responder(404, { err: 'caminho que o envio falso não conhece' });
  }

  const fetchDeVerdade = globalThis.fetch;
  globalThis.fetch = async (alvo, init = {}) => {
    const url = new URL(typeof alvo === 'string' ? alvo : alvo?.url || String(alvo));
    if (url.hostname === 'api.clickup.com') return clickupFalso(url, init);
    if (url.protocol === 'file:' || local(url.hostname)) return fetchDeVerdade(alvo, init);
    anotar({ tipo: 'rede', host: url.hostname, caminho: url.pathname, metodo: init.method || 'GET' });
    throw new Error(`envio falso: rede recusada (${url.hostname})`);
  };
  for (const mod of ['http', 'https']) {
    const m = require(`node:${mod}`);
    for (const fn of ['request', 'get']) {
      const original = m[fn];
      m[fn] = function (alvo, ...resto) {
        const host = typeof alvo === 'string' ? new URL(alvo).hostname : alvo instanceof URL ? alvo.hostname : alvo?.hostname || alvo?.host;
        if (local(host)) return original.call(this, alvo, ...resto);
        anotar({ tipo: 'rede', host, modulo: mod });
        throw new Error(`envio falso: rede recusada (${host})`);
      };
    }
  }
}

module.exports = { anotar };
