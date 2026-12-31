'use strict';
// O ClickUp de mentira dos testes de tela (Story 9.1b, 20/10/2026). Entra por
//   NODE_OPTIONS="--require /caminho/testes-navegador/_clickup-falso.js"
// no processo principal do app (Electron) — e também em Node puro, sem `require('electron')`: na
// 9.2a o processo filho da CLI herda o mesmo NODE_OPTIONS e tem de cair aqui também.
//
// O que faz, no processo onde entra:
//   - troca `lerDemanda` e `minhasDemandas` (src/core/clickup.js) por respostas de mentira, lidas do
//     JSON em CLICKUP_FALSO ({ demandas: { <id>: demanda }, lista: [demanda, ...] }) A CADA chamada —
//     o teste muda o arquivo no meio sem reabrir o app;
//   - RECUSA qualquer escrita (comentar, mudar status, trocar responsável, fechar ciclo) e qualquer
//     pedido de rede para fora desta máquina (fetch, http/https), anotando a tentativa em
//     CLICKUP_FALSO_REGISTRO (uma linha JSON por tentativa). O teste reprova se houver alguma.
// Sem CLICKUP_FALSO, não faz nada: carregar por engano não muda o app.

const fs = require('node:fs');
const path = require('node:path');

const DADOS = process.env.CLICKUP_FALSO;
const REGISTRO = process.env.CLICKUP_FALSO_REGISTRO || null;

function anotar(tipo, detalhe) {
  if (!REGISTRO) return;
  try { fs.appendFileSync(REGISTRO, `${JSON.stringify({ tipo, detalhe, pid: process.pid, quando: new Date().toISOString() })}\n`); } catch { /* o teste ainda vê o erro */ }
}

function ler() {
  try { return JSON.parse(fs.readFileSync(DADOS, 'utf8')); } catch { return { demandas: {}, lista: [] }; }
}

// loopback é a própria máquina (os servidores falsos dos testes, o motor de render)
const local = (host) => /^(127\.\d+\.\d+\.\d+|localhost|\[?::1\]?)$/i.test(String(host || '').replace(/:\d+$/, ''));

if (DADOS) {
  const clickup = require(path.join(__dirname, '..', 'src', 'core', 'clickup.js'));

  clickup.ligado = () => true; // com o falso, o ClickUp conta como ligado
  clickup.lerDemanda = async (entrada) => {
    const id = clickup.idDaTarefa(entrada);
    const d = ler().demandas?.[id];
    if (!d) throw new Error(`ClickUp respondeu 404: tarefa ${id} (ClickUp falso)`);
    return structuredClone(d);
  };
  clickup.minhasDemandas = async () => {
    const { lista = [], demandas = {} } = ler();
    const itens = lista.length ? lista : Object.values(demandas);
    return { demandas: structuredClone(itens), eu: { id: 1, nome: 'teste' } };
  };
  // Com o _envio-falso.js junto (ENVIO_FALSO; Story 9.4b), as escritas são DELE: ele as responde no `fetch`,
  // em memória, e anota cada uma. Carregue este ANTES dele em NODE_OPTIONS (o `fetch` dele fica por fora).
  // Se o envio falso faltar, a escrita ainda morre no `fetch` daqui abaixo (api.clickup.com é recusado).
  for (const nome of process.env.ENVIO_FALSO ? [] : ['comentar', 'mudarStatus', 'trocarResponsavel', 'fecharCiclo']) {
    clickup[nome] = async (...args) => {
      anotar('escrita', { funcao: nome, tarefa: typeof args[0] === 'string' ? args[0] : null });
      throw new Error(`ClickUp falso: escrita recusada (${nome})`);
    };
  }

  // a rede: só a própria máquina
  const fetchDeVerdade = globalThis.fetch;
  if (fetchDeVerdade) {
    globalThis.fetch = async (alvo, ...resto) => {
      const url = new URL(typeof alvo === 'string' ? alvo : alvo?.url || String(alvo));
      if (url.protocol === 'file:' || local(url.hostname)) return fetchDeVerdade(alvo, ...resto);
      anotar('rede', { host: url.hostname, caminho: url.pathname, metodo: resto[0]?.method || 'GET' });
      throw new Error(`ClickUp falso: rede recusada (${url.hostname})`);
    };
  }
  for (const mod of ['http', 'https']) {
    const m = require(`node:${mod}`);
    for (const fn of ['request', 'get']) {
      const original = m[fn];
      m[fn] = function (alvo, ...resto) {
        const host = typeof alvo === 'string' ? new URL(alvo).hostname : alvo instanceof URL ? alvo.hostname : alvo?.hostname || alvo?.host;
        if (local(host)) return original.call(this, alvo, ...resto);
        anotar('rede', { host, modulo: mod });
        throw new Error(`ClickUp falso: rede recusada (${host})`);
      };
    }
  }
}

module.exports = { anotar };
