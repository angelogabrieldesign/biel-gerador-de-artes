'use strict';

/**
 * O arquivo do lote (Story 9.1a, Epic 009, 20/10/2026): `dados/lotes/<id>.json`.
 *
 * Guarda, por demanda, a situação, o motivo, os avisos, o modelo com o porquê, as fotos escolhidas
 * e o TEMPO de cada etapa (puxar, fotos, corte, render, total). O `cronometro` do app só vive na
 * memória; sem o tempo gravado não há como dizer quanto o lote economiza, que é a pergunta do épico.
 *
 * Não sincroniza (fica fora de `PASTAS_DE_DADOS`) — decisão do @sm confirmada pelo @po em
 * 20/10/2026: o rascunho já viaja com o bloco `lote`; o arquivo só importa à fila da 9.2.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Até 20 demandas por lote — decisão dele em 20/10/2026 ("até 20 por lote"). */
const LIMITE = 20;
const ETAPAS = ['puxar', 'fotos', 'corte', 'render', 'total'];

const pasta = () => require('./pastas.js').dados('lotes');
const arquivo = (id) => path.join(pasta(), `${String(id).replace(/[^A-Za-z0-9-]+/g, '-')}.json`);

/** "win32 · PC-DA-PESSOA": a revisão no outro computador avisa (9.3); aqui só se registra. */
const computador = () => `${process.platform} · ${os.hostname()}`;

/**
 * Recusa ANTES de começar: passou de 20, nada é preparado e nenhum arquivo é criado. A frase diz
 * quantas sobraram, para ele dividir.
 */
function conferirLimite(n) {
  if (n > LIMITE) {
    throw new Error(`o lote aceita até ${LIMITE} demandas e você pediu ${n} — sobraram ${n - LIMITE}; divida em dois lotes`);
  }
}

/**
 * As situações de cada demanda no arquivo (Story 9.2a). As três do meio são as da 9.1a; `na fila` e
 * `preparando` existem porque o lote agora guarda a fila inteira, e `não preparada` é a que o
 * cancelar (ou o descartar) deixou sem rodar.
 */
const SITUACOES = ['na fila', 'preparando', 'pronta', 'aviso', 'precisa', 'não preparada'];
/** As que ainda faltam: continuar um lote prepara só estas. */
const FALTAM = new Set(['na fila', 'preparando', 'não preparada']);

const idDaHora = (agora) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: require('./tempo.js').FUSO,
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).format(agora).replace(/\D/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');

// ids já entregues por ESTE processo e ainda não gravados (dois `novo` no mesmo segundo)
const entregues = new Set();

/**
 * Um lote novo (ainda não gravado). O id é a hora local, legível: 20261020-143005. Já existe um
 * arquivo com esse id (dois lotes no mesmo segundo — ressalva do @qa na 9.1a), ganha `-2`, `-3`…
 * Com `tarefas`, o lote nasce com a fila inteira (`na fila`), o `estado` e o `pid` de quem roda:
 * cair no meio não perde o que faltava (AC 10 da 9.2a).
 */
function novo({ agora = new Date(), total = 0, tarefas = null } = {}) {
  conferirLimite(tarefas ? tarefas.length : total);
  const hora = idDaHora(agora);
  let id = hora;
  for (let n = 2; entregues.has(id) || fs.existsSync(arquivo(id)); n++) id = `${hora}-${n}`;
  entregues.add(id);
  return {
    id,
    criadoEm: agora.toISOString(),
    computador: computador(),
    limite: LIMITE,
    estado: 'preparando',
    pid: process.pid,
    tarefas: tarefas ? [...tarefas] : [],
    demandas: tarefas ? tarefas.map((tarefa) => ({ tarefa, situacao: 'na fila' })) : [],
  };
}

/**
 * Garante o arquivo do lote só para ele: cria com `wx` (falha se já existe) e, se outro processo
 * (a CLI e o app gravam na mesma pasta) pegou o mesmo id no mesmo instante, passa para o próximo
 * sufixo. Depois disso, `gravar` regrava por cima à vontade.
 */
function reservar(lote) {
  fs.mkdirSync(pasta(), { recursive: true });
  const hora = (/^\d{8}-\d{6}/.exec(lote.id) || [lote.id])[0];
  for (let n = 2; n < 1000; n++) {
    try {
      fs.writeFileSync(arquivo(lote.id), JSON.stringify(lote, null, 2), { flag: 'wx' });
      entregues.delete(lote.id);
      return arquivo(lote.id);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      lote.id = `${hora}-${n}`;
    }
  }
  throw new Error('não achei um id livre para o lote');
}

/** Escrita atômica, como `rascunhos.salvar`: o arquivo antigo ou o novo, nunca metade. */
function gravar(lote) {
  fs.mkdirSync(pasta(), { recursive: true });
  const destino = arquivo(lote.id);
  const tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(lote, null, 2));
  fs.renameSync(tmp, destino);
  return destino;
}

function ler(id) {
  try {
    return JSON.parse(fs.readFileSync(arquivo(id), 'utf8'));
  } catch {
    return null;
  }
}

/** Os lotes gravados, do mais recente. */
function listar() {
  if (!fs.existsSync(pasta())) return [];
  return fs.readdirSync(pasta())
    .filter((f) => f.endsWith('.json'))
    .map((f) => ler(f.replace(/\.json$/, '')))
    .filter(Boolean)
    .sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
}

/** Média em ms de cada etapa, entre as demandas que passaram por ela. */
function mediaDosTempos(lote) {
  const saida = {};
  for (const etapa of ETAPAS) {
    const valores = (lote.demandas || []).map((d) => d.tempos?.[etapa]).filter((v) => Number.isFinite(v));
    saida[etapa] = valores.length ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length) : null;
  }
  return saida;
}

/**
 * As tarefas que faltam, na ordem da fila. O lote da 9.1a (sem `tarefas` nem situação de fila) só
 * tem demandas já preparadas: não falta nenhuma.
 */
function retomar(loteOuId) {
  const lote = typeof loteOuId === 'object' ? loteOuId : ler(loteOuId);
  if (!lote) throw new Error(`não achei o lote ${loteOuId}`);
  return (lote.demandas || []).filter((d) => FALTAM.has(d.situacao)).map((d) => d.tarefa);
}

/** O processo ainda existe? `kill(pid, 0)` não mata: só pergunta. EPERM = existe, mas é de outro usuário. */
function pidVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/**
 * Ao abrir o app (AC 10 da 9.2a): lote `preparando` DESTE computador cujo processo morreu vira
 * `interrompido`, e a demanda que estava no meio volta para `na fila`. Lote com o `pid` vivo — um
 * `lote preparar` rodando no terminal, na mesma pasta — não é tocado. Nada retoma sozinho.
 * `dados/lotes` não sincroniza, mas a conferência do computador fica: pid de outra máquina não diz nada.
 */
function marcarInterrompidos({ vivo = pidVivo } = {}) {
  const aqui = computador();
  const marcados = [];
  for (const lote of listar()) {
    let mudou = false;
    if (lote.estado === 'preparando' && lote.computador === aqui && !vivo(lote.pid)) {
      interromper(lote);
      mudou = true;
    }
    // o envio (Story 9.4a) caiu no meio — app fechado, terminal morto: a mesma conferência de pid e
    // computador. Nada retoma sozinho: o que subiu está gravado (`drive: true`, `ciclo`) e não se repete
    const envio = lote.envio;
    if (envio?.estado === 'enviando' && (envio.computador || lote.computador) === aqui && !vivo(envio.pid)) {
      interromperEnvio(lote);
      mudou = true;
    }
    if (!mudou) continue;
    gravar(lote);
    marcados.push(lote.id);
  }
  return marcados;
}

/**
 * As situações do envio de cada demanda (Story 9.4a). As que faltam, num envio `interrompido` ou
 * `cancelado`, são estas: `lote enviar <id>` manda só elas (as que falharam são do `--falhas`).
 */
const SITUACOES_DO_ENVIO = ['na fila', 'enviando', 'enviada', 'falhou', 'nao-enviada'];
const FALTAM_ENVIO = new Set(['na fila', 'enviando', 'nao-enviada']);

/** As aprovadas que ainda faltam enviar, na ordem do lote (sem `envio`, ainda não foram tentadas). */
function retomarEnvio(loteOuId) {
  const lote = typeof loteOuId === 'object' ? loteOuId : ler(loteOuId);
  if (!lote) throw new Error(`não achei o lote ${loteOuId}`);
  return (lote.demandas || [])
    .filter((d) => d.revisao?.decisao === 'aprovada' && (!d.envio || FALTAM_ENVIO.has(d.envio.situacao)))
    .map((d) => d.tarefa);
}

/**
 * O envio parou sem terminar (Ctrl+C, app fechado, processo morto). A demanda que estava no meio:
 * se já subiu ao Drive, é ENVIADA (sem aviso à copy, retomável pelo `--falhas`) — nunca volta à fila,
 * para nunca subir de novo e para a revisão continuar travada nela; se não subiu, volta à fila.
 */
function interromperEnvio(lote) {
  if (!lote.envio) return lote;
  lote.envio.estado = 'interrompido';
  delete lote.envio.aguardando;
  for (const d of lote.demandas || []) {
    if (d.envio?.situacao !== 'enviando') continue;
    if (d.envio.drive) Object.assign(d.envio, { situacao: 'enviada', etapa: d.envio.etapa || 'ClickUp', motivo: 'o envio parou antes de avisar a copy', retomavel: true });
    else d.envio.situacao = 'na fila';
  }
  return lote;
}

/**
 * Descartar o envio que parou no meio (Story 9.4b, AC 5): as que faltavam viram "não enviada" e as que
 * subiram ficam como estão — nada é apagado do Drive, nenhum comentário é desfeito. O envio fica
 * `cancelado`: a pergunta "retomar?" não volta. Elas continuam aprovadas: um "Enviar" depois as manda.
 */
function descartarEnvio(lote) {
  if (!lote.envio) return lote;
  lote.envio.estado = 'cancelado';
  delete lote.envio.aguardando;
  for (const d of lote.demandas || []) {
    if (d.envio?.situacao !== 'na fila' && d.envio?.situacao !== 'enviando') continue;
    // a que estava no meio e já subiu (`drive: true`) é ENVIADA — a mesma regra do interromperEnvio
    if (d.envio.drive) Object.assign(d.envio, { situacao: 'enviada', etapa: d.envio.etapa || 'ClickUp', motivo: 'o envio parou antes de avisar a copy', retomavel: true });
    else Object.assign(d.envio, { situacao: 'nao-enviada', motivo: 'você descartou o resto do envio' });
  }
  return lote;
}

/** O lote parou sem terminar (Ctrl+C, app fechado, processo morto): o que estava no meio volta à fila. */
function interromper(lote) {
  lote.estado = 'interrompido';
  delete lote.aguardando;
  for (const d of lote.demandas || []) if (d.situacao === 'preparando') d.situacao = 'na fila';
  return lote;
}

/**
 * Fecha o lote sem preparar o resto (cancelar, descartar): o que faltava vira `não preparada`; o que
 * já foi feito (rascunhos e prévias) fica onde está.
 */
function encerrarComoCancelado(lote) {
  lote.estado = 'cancelado';
  delete lote.aguardando;
  for (const d of lote.demandas || []) if (FALTAM.has(d.situacao)) d.situacao = 'não preparada';
  return lote;
}

module.exports = { LIMITE, ETAPAS, SITUACOES, SITUACOES_DO_ENVIO, FALTAM_ENVIO, conferirLimite, novo, reservar, gravar, ler, listar, mediaDosTempos, arquivo, computador, retomar, retomarEnvio, pidVivo, marcarInterrompidos, interromper, interromperEnvio, descartarEnvio, encerrarComoCancelado };
