'use strict';

/**
 * O envio do lote (Story 9.4a, Epic 009, 20/10/2026): as demandas APROVADAS sobem ao Drive e a copy é
 * avisada no ClickUp, uma demanda por vez, com o estado gravado a cada passo e um relatório no fim.
 *
 * Decisões dele (20/10/2026) que moram aqui:
 *   - o envio é no fim, de uma vez, com o lote inteiro à vista; erro numa peça NÃO trava as outras. Só
 *     param o lote: o ClickUp sem credencial, o Drive sem credencial e o cancelar dele;
 *   - "o que se vê é o que sobe" (régua do QA de 08/10): nenhum PNG é renderizado de novo. A prévia
 *     aprovada é COPIADA byte a byte para a saída e o sha1 é conferido de novo nos arquivos que vão subir,
 *     IMEDIATAMENTE antes do Drive — o estúdio pode ter gerado a mesma tarefa no meio. Mudou: não sobe e a
 *     aprovação é desfeita;
 *   - repetir o comentário é pior que falhar (avisa gente de verdade duas vezes): o ciclo do ClickUp é
 *     feito passo a passo e cada passo é gravado `feito` assim que o ClickUp responde. Um comentário
 *     `feito` nunca se repete, nem no `--falhas`, nem depois de cair no meio;
 *   - 429 (100 pedidos por minuto): espera 15, 30 e 60 s e repete SÓ aquele passo (resposta 3 do
 *     orquestrador); esgotou, a demanda fica retomável e o lote segue;
 *   - a copy só é avisada com `avisar` — a regra do `enviar` da CLI ("comentar numa tarefa avisa gente de
 *     verdade"). Sem ele, sobe ao Drive e fica "enviada, sem aviso à copy".
 *
 * O Drive é o do estúdio (src/core/enviar-peca.js — um envio só para os três chamadores); daqui só saem a
 * pasta resolvida uma vez por cliente + dia e o nome da tarefa lido no único GET da demanda.
 *
 * Toda IO vem por `deps` (o padrão lê o módulo na hora da chamada, como em enviar-peca.js). Recusa volta
 * como `{ recusado: true, motivo }`, o molde da revisão.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const lotes = require('./lotes.js');
const clickup = require('./clickup.js');
const { enviarPeca } = require('./enviar-peca.js');
// o relatório e as regras de "sem aviso" moram no módulo da tela (UMD, sem `fs`): um só para CLI e tela (9.4b)
const { PASSOS, aprovada, cicloCompleto, semAviso, porQueNaoVai, relatorio } = require('./lote-envio-painel.js');

/** As esperas do 429, em segundos (resposta 3 do orquestrador, 20/10/2026): até 3 por passo. */
const ESPERAS = [15, 30, 60];
const ROTULO = { tarefa: 'ler a tarefa', comentario: 'comentário', status: 'status', responsavel: 'responsável' };
const MUDOU = 'a peça mudou depois de aprovada — reveja';
/** A frase da espera enquanto ele gera ou envia no estúdio (a mesma ideia do AGUARDANDO da 9.2a). */
const AGUARDANDO_ELE = 'esperando você terminar de gerar ou enviar';

const CREDENCIAL_CLICKUP = /o token do ClickUp foi recusado|falta a chave do ClickUp/;
const CREDENCIAL_DRIVE = /o Google Drive não está conectado|falta dizer em que pasta do Drive/;

/** Uma demanda que não foi: a etapa e o motivo vão para o relatório, e a fila segue. */
class Falha extends Error {
  constructor(etapa, motivo, { retomavel = true } = {}) {
    super(motivo);
    this.etapa = etapa;
    this.retomavel = retomavel;
  }
}

/** O lote inteiro para: credencial ou ele mandou parar. `como` = o estado em que o envio fica. */
class Parada extends Error {
  constructor(motivo, como, { etapa = null, credencial = false } = {}) {
    super(motivo);
    this.como = como;
    this.etapa = etapa;
    this.credencial = credencial;
  }
}

function depsPadrao() {
  const base = require('./store/base.js');
  const pecas = require('./pecas.js');
  return {
    ler: lotes.ler,
    gravar: (...a) => lotes.gravar(...a),
    pidVivo: lotes.pidVivo,
    computador: lotes.computador,
    lerTarefa: (...a) => clickup.lerTarefa(...a),
    comentar: (...a) => clickup.comentar(...a),
    mudarStatus: (...a) => clickup.mudarStatus(...a),
    trocarResponsavel: (...a) => clickup.trocarResponsavel(...a),
    lerRascunho: (filtro) => require('./rascunhos.js').ler(filtro),
    porCodigo: (codigo) => require('./modelos.js').porCodigo(codigo),
    clientePorSlug: (slug) => base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug) || null,
    // o id da foto pelo valor que o rascunho guardou: só do acervo DESTE cliente. Nunca a escolha
    // automática (`resolverOrigem('auto')` sorteia outra foto — o rodízio andaria para a foto errada)
    fotoDoAcervo: (clienteId, valor) => {
      if (!valor || valor === 'auto') return null;
      const doId = /^\d+$/.test(String(valor));
      return base.consultarUm(`SELECT id FROM foto WHERE ${doId ? 'id' : 'arquivo_path'} = ? AND cliente_id = ?`, doId ? Number(valor) : String(valor), clienteId)?.id || null;
    },
    registrarUso: (...a) => require('./fotos.js').registrarUso(...a),
    registrar: (...a) => pecas.registrar(...a),
    porId: (...a) => pecas.porId(...a),
    pastaSaida: () => require('./pastas.js').saida(),
    hoje: () => require('./tempo.js').hoje(),
    agora: () => new Date(),
    // as deps do envio de uma peça (Drive e peças) — o teste troca por falsos
    enviar: {},
  };
}

const recusa = (motivo, extra = {}) => ({ recusado: true, motivo, ...extra });
const sha1 = (caminho) => crypto.createHash('sha1').update(fs.readFileSync(caminho)).digest('hex');

/** O arquivo gravado bate com o que ele aprovou? Mesma quantidade, mesma ordem, mesmo sha1. */
function igualAoAprovado(caminhos, aprovados) {
  if (!aprovados?.length || caminhos.length !== aprovados.length) return false;
  return caminhos.every((c, i) => fs.existsSync(c) && sha1(c) === aprovados[i].sha1);
}

/**
 * @param {{ loteId: string, avisar?: boolean, falhas?: boolean, so?: string[] }} pedido
 *   `falhas`: tenta de novo SÓ as que falharam e (com `avisar`) as enviadas sem aviso, da etapa em que pararam
 *   `so`: só estas tarefas, dentro do que a rodada já mandaria (o "avisar a copy" de UMA demanda, 9.4b)
 * @param {object} [deps]
 * @param {object} [ganchos]
 * @param {() => null|'cancelado'|'interrompido'} [ganchos.parar]  ele mandou parar (o cancelar da tela; o Ctrl+C da CLI)
 * @param {(ms) => Promise} [ganchos.esperar]  o relógio da espera do 429 (o teste injeta o dele)
 * @param {(lote) => void} [ganchos.aoMudar]  cada gravação do estado
 * @param {(dem) => void} [ganchos.aoTerminar]  cada demanda que terminou (a CLI imprime)
 * @param {() => boolean} [ganchos.deveEsperar]  ele está gerando ou enviando no estúdio (9.4b, o `OCUPAM` da
 *   9.2a): a demanda em curso termina e a próxima só começa quando ele parar
 */
async function enviarLote({ loteId, avisar = false, falhas = false, so = null }, deps = {}, ganchos = {}) {
  const d = { ...depsPadrao(), ...deps };
  const parar = ganchos.parar || (() => null);
  // relógio de verdade SEMPRE por padrão (não um `esperar` das deps, que os testes zeram) — o molde do
  // AGUARDANDO da 9.2a; o teste injeta o relógio dele aqui
  const esperar = ganchos.esperar || ((ms) => new Promise((r) => setTimeout(r, ms)));

  const lote = d.ler(loteId);
  if (!lote) return recusa(`não achei o lote ${loteId}`);
  const aqui = d.computador();
  if (lote.estado === 'preparando' && (lote.computador !== aqui || d.pidVivo(lote.pid))) {
    return recusa(`o lote ${lote.id} está sendo preparado agora (pid ${lote.pid}) — espere terminar ou cancele`);
  }
  if (lote.envio?.estado === 'enviando' && ((lote.envio.computador || aqui) !== aqui || d.pidVivo(lote.envio.pid))) {
    return recusa(`o lote ${lote.id} já está sendo enviado agora (pid ${lote.envio.pid}) — espere terminar`);
  }
  const demandas = lote.demandas || [];
  if (!demandas.some(aprovada)) return recusa('nenhuma demanda aprovada — revise primeiro');

  // o que vai nesta rodada, na ordem do lote
  const vai = falhas
    ? (dem) => (dem.envio?.situacao === 'falhou' && aprovada(dem)) || (avisar && semAviso(dem.envio))
    // a que falhou na conferência e ele aprovou DE NOVO (já revista) volta a faltar
    : (dem) => aprovada(dem) && (!dem.envio || lotes.FALTAM_ENVIO.has(dem.envio.situacao) || (dem.envio.situacao === 'falhou' && dem.envio.etapa === 'conferir'));
  const soEstas = so ? new Set(so.map(String)) : null;
  const fila = demandas.filter((dem) => vai(dem) && (!soEstas || soEstas.has(String(dem.tarefa))));
  if (!fila.length) {
    if (soEstas) return recusa('nada a fazer nesta demanda: ela não está entre as que faltam');
    const sem = demandas.filter((x) => semAviso(x.envio)).length;
    const falharam = demandas.filter((x) => x.envio?.situacao === 'falhou').length;
    if (falhas) return recusa(`nada a tentar de novo${sem && !avisar ? ` — ${sem} enviada(s) sem aviso à copy: rode com --avisar` : ''}`);
    return recusa(`nada a enviar: as aprovadas já foram${falharam || sem ? ` (${falharam} falharam, ${sem} sem aviso — lote enviar ${lote.id} --falhas${sem ? ' --avisar' : ''})` : ''}`);
  }

  const inicio = d.agora();
  const avisos = [];
  // Uma falha ao gravar o estado NUNCA desfaz o que subiu (AC 5): vira aviso, e o envio segue.
  const salvar = () => {
    try { d.gravar(lote); } catch (e) { avisos.push(`não gravei o estado do lote: ${e.message}`); }
    try { if (ganchos.aoMudar) ganchos.aoMudar(lote); } catch { /* quem observa não manda no envio */ }
  };

  lote.envio = { ...(lote.envio || {}), estado: 'enviando', pid: process.pid, computador: aqui, iniciadoEm: inicio.toISOString(), avisar: !!avisar, falhas: !!falhas, fila: fila.map((x) => x.tarefa) };
  delete lote.envio.aguardando;
  delete lote.envio.terminadoEm;
  // as de fora (pulada, sem decisão, precisa, não preparada): "não enviada: por quê" — nada sobe, nada é
  // escrito no ClickUp nem em `peca`. No `--falhas`, as outras ficam como estavam
  if (!falhas) {
    for (const dem of demandas) {
      if (!aprovada(dem) && dem.envio?.situacao !== 'enviada') dem.envio = { situacao: 'nao-enviada', motivo: porQueNaoVai(dem), em: inicio.toISOString() };
    }
  }
  for (const dem of fila) if (dem.envio?.situacao !== 'enviada') dem.envio = { ...(dem.envio || {}), situacao: 'na fila' };
  salvar();

  /** A espera do 429, em segundos, com o "retoma em N s" gravado a cada segundo. Parar corta na hora. */
  async function aguardar(segundos, etapa) {
    const pararSe = () => {
      const p = parar();
      if (!p) return;
      delete lote.envio.aguardando;
      throw new Parada(p === 'cancelado' ? 'você cancelou' : 'você interrompeu', p, { etapa });
    };
    for (let s = segundos; s > 0; s--) {
      lote.envio.aguardando = `esperando o ClickUp liberar (retoma em ${s} s)`;
      salvar();
      pararSe();
      await esperar(1000);
    }
    delete lote.envio.aguardando;
    salvar();
    pararSe();
  }

  /** Um pedido ao ClickUp com as esperas do 429 — repete SÓ ele. */
  async function passo(nome, env, fn) {
    for (let esperas = 0; ; esperas++) {
      try {
        return await fn();
      } catch (e) {
        if (e instanceof Parada) throw e;
        const etapa = `ClickUp: ${ROTULO[nome]}`;
        if (CREDENCIAL_CLICKUP.test(e.message)) throw new Parada('o token do ClickUp foi recusado — confira a chave em ⚙ Ajustes', 'interrompido', { etapa, credencial: true });
        if (/\b429\b/.test(e.message) && esperas < ESPERAS.length) {
          env.esperas = (env.esperas || 0) + 1;
          await aguardar(ESPERAS[esperas], etapa);
          continue;
        }
        throw new Falha(etapa, /\b429\b/.test(e.message) ? `o ClickUp seguiu limitando os pedidos (429) depois de ${ESPERAS.length} esperas — tente de novo daqui a pouco` : e.message);
      }
    }
  }

  /** Desfaz a aprovação: o que ele aprovou não é mais o que subiria (a revisão mostra no histórico). */
  function desaprovar(dem) {
    const rev = dem.revisao;
    if (!rev) return;
    const de = rev.decisao ?? null;
    Object.assign(rev, { decisao: null, em: null, assimMesmoComErro: false, erros: [], arquivos: [] });
    (rev.historico ||= []).push({ acao: 'o envio desfez: a peça mudou depois de aprovada', em: d.agora().toISOString(), de, para: null });
  }

  // a pasta do Drive é resolvida UMA vez por cliente + dia, no lote inteiro
  const pastas = new Map();
  const resolverBase = d.enviar.resolverDestino || ((...a) => require('./drive.js').resolverDestino(...a));
  const resolverDestino = (cliente, quando) => {
    const chave = `${cliente}\u0000${quando}`;
    if (!pastas.has(chave)) pastas.set(chave, resolverBase(cliente, quando));
    return pastas.get(chave);
  };

  /** O rascunho, o modelo e o cliente da demanda — da prévia; pedidos só quando precisa. */
  function daPrevia(dem) {
    const estado = d.lerRascunho({ tarefa: dem.tarefa });
    if (!estado) throw new Falha('registrar', 'o rascunho da demanda sumiu — sem ele não sei o cliente nem o texto; refaça a demanda', { retomavel: false });
    const modelo = d.porCodigo(dem.modelo?.codigo || estado.modelo);
    if (!modelo) throw new Falha('registrar', `o modelo ${dem.modelo?.codigo || estado.modelo} não existe mais`, { retomavel: false });
    const cliente = d.clientePorSlug(estado.slug);
    if (!cliente) throw new Falha('registrar', `o cliente ${estado.slug} não está cadastrado aqui`, { retomavel: false });
    return { estado, modelo, cliente, carrossel: (modelo.tipo || 'capa') === 'carrossel' };
  }

  /**
   * A prévia vira peça: cópia byte a byte para a saída, com o nome de sempre (o do `gerar-carrossel` /
   * `gerar`, com a tarefa), e um `pecas.registrar` por card — a lista "últimas peças", o "Ajustar" e o
   * outro computador (a saída sincroniza; `saida/lote` não).
   */
  function registrarDaPrevia(dem, ctx, data) {
    const { estado, modelo, cliente, carrossel } = ctx;
    const quando = data || d.hoje();
    const daTarefa = `-${require('./pastas.js').nomeDaTarefa(dem.tarefa)}`;
    const grupo = carrossel ? `${cliente.slug}-${modelo.codigo}-${quando}${daTarefa}` : null;
    const origem = dem.revisao.arquivos.map((a) => a.caminho);
    const pasta = d.pastaSaida();
    fs.mkdirSync(pasta, { recursive: true });
    const { origem: _origem, ...estadoDaPeca } = estado; // na peça, o estado é dela — não mais "do lote"
    let primeiro = null;
    origem.forEach((de, i) => {
      const para = path.join(pasta, carrossel ? `${grupo}-${String(i + 1).padStart(2, '0')}.png` : `${cliente.slug}-${modelo.codigo}-${quando}${daTarefa}.png`);
      fs.copyFileSync(de, para);
      const q = carrossel ? estado.quadros?.[i] || {} : estado;
      const id = d.registrar({
        clienteId: cliente.id,
        templateId: modelo.id,
        tipo: modelo.tipo,
        dataPostagem: data || null,
        arquivo: para,
        valores: q.valores || {},
        clickupTaskId: dem.tarefa,
        enquadramento: q.enquadramento || estado.enquadramento || null,
        corpos: q.corpos || estado.corpos || null,
        grupo,
        quadro: carrossel ? i + 1 : undefined,
        estado: i === 0 ? estadoDaPeca : null,
      });
      if (i === 0) primeiro = id;
    });
    return primeiro;
  }

  /** O rodízio do acervo só anda no envio ("opção não é peça"): só as fotos que o APP escolheu. */
  function registrarUsoDasFotos(dem, ctx) {
    const { estado, cliente, carrossel } = ctx;
    for (const f of dem.fotos || []) {
      if (!f?.escolhidaPeloApp) continue;
      const valor = carrossel ? estado.quadros?.[f.card - 1]?.foto : estado.foto;
      const id = d.fotoDoAcervo(cliente.id, valor);
      if (id) d.registrarUso(id, d.hoje());
    }
  }

  async function enviarUma(dem) {
    const antes = dem.envio || {};
    const env = {
      ...antes,
      situacao: 'enviando',
      etapa: null,
      motivo: null,
      drive: !!antes.drive,
      ciclo: { copia: 'pendente', comentario: 'pendente', status: 'pendente', responsavel: 'pendente', ...(antes.ciclo || {}) },
      retomavel: false,
      tentativas: (antes.tentativas || 0) + 1, // as rodadas desta demanda (a 1ª, o --falhas…)
      em: d.agora().toISOString(),
    };
    dem.envio = env;
    salvar();
    const rev = dem.revisao;
    const doEstudio = rev?.pecaId ?? null;
    // a peça registrada numa tentativa anterior é de OUTRA aprovação (ele desaprovou e aprovou de novo):
    // registra de novo, da prévia de agora — senão a conferência compararia com a cópia velha para sempre
    if (env.pecaId && !env.drive && env.aprovacaoDaPeca !== rev?.em) delete env.pecaId;
    let ctx = null;
    const contexto = () => (ctx ||= daPrevia(dem));
    const tipo = doEstudio ? d.porId(doEstudio)?.tipo : env.pecaId ? d.porId(env.pecaId)?.tipo : contexto().modelo.tipo;
    if (doEstudio && !tipo) {
      desaprovar(dem);
      throw new Falha('conferir', 'a peça ajustada no estúdio não existe mais — reveja', { retomavel: false });
    }

    // UM GET da tarefa (AC 4), antes do Drive: o nome (fora do carrossel) e a copy
    // a demanda do Cadu não é tarefa do ClickUp: nada a ler nem a avisar lá, e a data é a da demanda
    const doCadu = require('./demandas-do-design.js').ehDoDesign(dem.tarefa);
    let nomeLido = null;
    const precisaNome = !doCadu && !env.drive && tipo !== 'carrossel';
    const precisaCopy = !doCadu && avisar && env.ciclo.copia !== 'feito';
    if (precisaNome || precisaCopy) {
      const t = await passo('tarefa', env, () => d.lerTarefa(dem.tarefa));
      nomeLido = t.name || null;
      if (avisar) {
        env.copy = clickup.lerCopy(t);
        env.atuais = (t.assignees || []).map((a) => a.id).filter(Boolean);
        env.ciclo.copia = 'feito';
        salvar();
      }
    }

    if (!env.drive) {
      // lote de versão anterior não guardou a data: melhor parar que mandar para a pasta do dia errado
      if (doCadu && dem.dataPostagem === undefined) throw new Falha('conferir', 'este lote é de uma versão anterior e não guardou a data da demanda — refaça a demanda na revisão', { retomavel: false });
      const data = doCadu ? dem.dataPostagem || null : clickup.dataDoNome(nomeLido || dem.nome || '');
      if (!doEstudio && !env.pecaId) {
        // a prévia que ele viu, antes de copiar (o arquivo da pasta do lote)
        if (!igualAoAprovado((rev.arquivos || []).map((a) => a.caminho), rev.arquivos)) {
          desaprovar(dem);
          throw new Falha('conferir', MUDOU, { retomavel: false });
        }
        try {
          env.pecaId = registrarDaPrevia(dem, contexto(), data);
          env.aprovacaoDaPeca = rev.em;
        } catch (e) {
          throw e instanceof Falha ? e : new Falha('registrar', e.message);
        }
        salvar();
      }
      let subiram = 0;
      let total = 0;
      let r;
      try {
        r = await enviarPeca(
          { pecaId: doEstudio || env.pecaId, data, tarefa: dem.tarefa, avisarClickUp: false },
          { ...d.enviar, resolverDestino, nomeDaTarefa: async () => nomeLido },
          {
            // "o que se vê é o que sobe": o sha1 nos arquivos que VÃO subir, imediatamente antes do Drive
            conferir: (lista) => {
              total = lista.length;
              if (!igualAoAprovado(lista.map((q) => q.arquivo_path), rev.arquivos)) {
                desaprovar(dem);
                throw new Falha('conferir', MUDOU, { retomavel: false });
              }
            },
            aoEnviar: () => { subiram++; },
          },
        );
      } catch (e) {
        if (e instanceof Falha) throw e;
        if (CREDENCIAL_DRIVE.test(e.message)) throw new Parada(e.message, 'interrompido', { etapa: 'Drive', credencial: true });
        // tudo subiu e o que quebrou foi depois (marcar a peça): a arte ESTÁ lá — nunca subir de novo
        if (!total || subiram < total) throw new Falha('Drive', e.message);
        avisos.push(`${dem.tarefa}: subiu, mas não marquei a peça (${e.message})`);
        r = { link: null, substituiu: false, sobrando: [], arquivos: total };
      }
      // `enviadaEm`: a hora em que a arte ficou no Drive — a revisão (9.4b) mostra "enviada em DD/MM às HH:MM"
      Object.assign(env, { drive: true, enviadaEm: d.agora().toISOString(), link: r.link, substituiu: r.substituiu, sobrando: r.sobrando, arquivos: r.arquivos });
      salvar();
      if (!doEstudio && !env.usoRegistrado) {
        // nunca desfaz o envio: a foto só deixa de contar no rodízio
        try {
          registrarUsoDasFotos(dem, contexto());
          env.usoRegistrado = true;
        } catch (e) {
          avisos.push(`${dem.tarefa}: não registrei o uso das fotos (${e.message})`);
        }
        salvar();
      }
    }

    if (doCadu) {
      Object.assign(env, { situacao: 'enviada', etapa: null, motivo: null, retomavel: false, semClickUp: true });
      return;
    }
    if (!avisar) {
      Object.assign(env, { situacao: 'enviada', motivo: 'sem aviso à copy (rode com --avisar)', retomavel: true });
      return;
    }
    // o ciclo, passo a passo: cada um gravado `feito` assim que o ClickUp responde
    const texto = clickup.textoDoCiclo({ pasta: env.link, arquivos: env.arquivos || 1, copy: env.copy || null });
    try {
      if (env.ciclo.comentario !== 'feito') {
        await passo('comentario', env, () => d.comentar(dem.tarefa, texto, env.copy?.id));
        env.ciclo.comentario = 'feito';
        salvar();
      }
      if (env.ciclo.status !== 'feito') {
        await passo('status', env, () => d.mudarStatus(dem.tarefa, clickup.STATUS_APOS_ENVIO));
        env.ciclo.status = 'feito';
        salvar();
      }
      if (env.ciclo.responsavel !== 'feito') {
        // sem copy não há para quem passar: nada pendente (o comentário já disse que ninguém foi avisado)
        if (env.copy) await passo('responsavel', env, () => d.trocarResponsavel(dem.tarefa, env.copy.id, env.atuais || []));
        env.ciclo.responsavel = 'feito';
        salvar();
      }
    } catch (e) {
      if (e instanceof Falha) {
        // subiu ao Drive: é ENVIADA, sem aviso à copy — o `--falhas --avisar` faz só o que faltou
        Object.assign(env, { situacao: 'enviada', etapa: e.etapa, motivo: e.message, retomavel: true });
        return;
      }
      throw e;
    }
    Object.assign(env, { situacao: 'enviada', etapa: null, motivo: null, retomavel: false, avisada: env.copy ? env.copy.nome : 'ninguém para avisar' });
  }

  // cede a vez (9.4b): entre demandas, nunca no meio de uma — o Drive e o ClickUp de uma demanda não se
  // partem. Parar durante a espera para na hora
  const deveEsperar = ganchos.deveEsperar || (() => false);
  async function cederAVez() {
    while (!parar() && deveEsperar()) {
      if (lote.envio.aguardando !== AGUARDANDO_ELE) { lote.envio.aguardando = AGUARDANDO_ELE; salvar(); }
      await esperar(250);
    }
    if (lote.envio.aguardando === AGUARDANDO_ELE) { delete lote.envio.aguardando; salvar(); }
  }

  let parada = null;
  for (const dem of fila) {
    await cederAVez();
    const p = parar();
    if (p) { parada = new Parada(p === 'cancelado' ? 'você cancelou' : 'você interrompeu', p); break; }
    try {
      await enviarUma(dem);
    } catch (e) {
      const env = dem.envio;
      if (e instanceof Parada) {
        parada = e;
        if (env.drive) Object.assign(env, { situacao: 'enviada', etapa: e.etapa || env.etapa || 'ClickUp', motivo: `o envio parou antes de avisar a copy: ${e.message}`, retomavel: true });
        else if (e.credencial) Object.assign(env, { situacao: 'falhou', etapa: e.etapa, motivo: e.message, retomavel: true });
        else if (e.como === 'cancelado') Object.assign(env, { situacao: 'nao-enviada', motivo: 'você cancelou' });
        else env.situacao = 'na fila';
      } else if (e instanceof Falha) {
        Object.assign(env, { situacao: env.drive ? 'enviada' : 'falhou', etapa: e.etapa, motivo: e.message, retomavel: e.retomavel });
      } else {
        // o imprevisto também fica NAQUELA demanda
        Object.assign(env, { situacao: env.drive ? 'enviada' : 'falhou', etapa: env.etapa || 'enviar', motivo: e.message, retomavel: true });
      }
    }
    salvar();
    try { if (ganchos.aoTerminar) ganchos.aoTerminar(dem); } catch { /* imprimir não desfaz o envio */ }
    if (parada) break;
  }

  // as que não rodaram: Ctrl+C deixa na fila (o `lote enviar` termina); cancelar e credencial dizem por quê
  if (parada) {
    for (const dem of fila) {
      if (dem.envio?.situacao !== 'na fila') continue;
      if (parada.como === 'cancelado') Object.assign(dem.envio, { situacao: 'nao-enviada', motivo: 'você cancelou' });
      else if (parada.credencial) Object.assign(dem.envio, { situacao: 'nao-enviada', motivo: `o lote parou: ${parada.message}` });
    }
  }
  lote.envio.estado = parada ? (parada.como === 'cancelado' ? 'cancelado' : 'interrompido') : 'concluido';
  if (parada) lote.envio.parouPor = parada.message;
  else delete lote.envio.parouPor;
  delete lote.envio.aguardando;
  lote.envio.terminadoEm = d.agora().toISOString();
  salvar();
  return { ok: true, lote, parada: parada ? { como: parada.como, motivo: parada.message } : null, avisos, relatorio: relatorio(lote) };
}

module.exports = { enviarLote, relatorio, ESPERAS, PASSOS, MUDOU, AGUARDANDO_ELE };
