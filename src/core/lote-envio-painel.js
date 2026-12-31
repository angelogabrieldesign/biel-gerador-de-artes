'use strict';

/**
 * O envio do lote como a tela o mostra (Story 9.4b, Epic 009, 20/10/2026): o botão "Enviar N
 * aprovadas", a conferência final, a barra e o chip, o relatório com o botão de cada problema, a
 * pergunta do envio que parou no meio e a frase do fim (a do aviso do sistema).
 *
 * Função pura, no molde de `lote-painel.js`: a tela carrega este arquivo por <script> (vira
 * `window.loteEnvioPainel`); o principal (o aviso do sistema, `src/ui/lote-no-app.js`), o núcleo e o
 * teste, por require. Nada aqui envia nem decide: quem sobe ao Drive e avisa a copy é o núcleo
 * (`src/core/lote-envio.js`, o mesmo da CLI), no filho. Aqui só se arruma o que o lote gravado diz.
 *
 * O RELATÓRIO mora aqui (e não em lote-envio.js, que usa `fs`): é o mesmo no fim do `lote enviar`, no
 * `lote estado` e na tela — o núcleo o importa daqui. `FALTAM_ENVIO` repete o de `lotes.js` (que a tela
 * não carrega); o teste de unidade confere que os dois andam juntos.
 */
(function (raiz) {
  const PASSOS = ['copia', 'comentario', 'status', 'responsavel'];
  const NAO_PREPARADAS = new Set(['na fila', 'preparando', 'não preparada']);
  const FALTAM_ENVIO = new Set(['na fila', 'enviando', 'nao-enviada']);
  const EM_CURSO = new Set(['na fila', 'enviando']);

  const aprovada = (dem) => dem?.revisao?.decisao === 'aprovada';
  // a demanda do Cadu (`semClickUp`) não tem ninguém a avisar: subiu, acabou
  const cicloCompleto = (env) => !!env?.semClickUp || PASSOS.every((p) => env?.ciclo?.[p] === 'feito');
  /** "Enviada, sem aviso à copy": subiu ao Drive e o ClickUp ficou incompleto (resposta 2 — conta como enviada). */
  const semAviso = (env) => env?.situacao === 'enviada' && !cicloCompleto(env);
  /** A demanda do Cadu (`ad:<espaço>:<id>`): não é tarefa do ClickUp e não tem página. */
  const doCadu = (d) => /^ad:/.test(String(d?.tarefa || ''));
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const doisDigitos = (n) => String(n).padStart(2, '0');

  /** Por que esta demanda não vai: a frase do relatório. */
  function porQueNaoVai(dem) {
    if (dem.revisao?.decisao === 'pulada') return 'você pulou';
    if (dem.situacao === 'precisa') return `precisa de você: ${dem.motivo || 'sem peça'}`;
    if (NAO_PREPARADAS.has(dem.situacao)) return `não foi preparada (${dem.situacao})`;
    return 'não foi aprovada (a rever)';
  }

  /**
   * O relatório, por demanda (AC 8 da 9.4a) — o mesmo no fim do `lote enviar`, no `lote estado` e na tela:
   *   enviada (nova ou substituída, com o link) e a copy avisada · enviada, sem aviso à copy · falhou
   *   (etapa + motivo) · não enviada (por quê). Totais e o tempo.
   */
  function relatorio(lote) {
    const linhas = (lote?.demandas || []).map((dem) => {
      const env = dem.envio;
      const base = { tarefa: dem.tarefa, nome: dem.nome || null, link: env?.link || null, sobrando: env?.sobrando || [] };
      if (!env) return { ...base, tipo: 'nao-enviada', texto: `não enviada: ${aprovada(dem) ? 'ainda não foi enviada' : porQueNaoVai(dem)}` };
      if (env.situacao === 'enviada' && env.semClickUp) return { ...base, tipo: 'enviada', semClickUp: true, texto: `enviada (${env.substituiu ? 'substituída' : 'nova'})` };
      if (env.situacao === 'enviada' && cicloCompleto(env)) return { ...base, tipo: 'enviada', texto: `enviada (${env.substituiu ? 'substituída' : 'nova'}) · copy avisada: ${env.avisada || env.copy?.nome || 'ninguém para avisar'}` };
      if (env.situacao === 'enviada') return { ...base, tipo: 'sem-aviso', texto: `enviada, sem aviso à copy — ${env.etapa ? `${env.etapa}: ` : ''}${env.motivo || 'o ClickUp ficou incompleto'}` };
      if (env.situacao === 'falhou') return { ...base, tipo: 'falhou', texto: `falhou na etapa "${env.etapa}": ${env.motivo}${env.retomavel ? '' : ' (não dá para tentar de novo: reveja)'}` };
      if (env.situacao === 'nao-enviada') return { ...base, tipo: 'nao-enviada', texto: `não enviada: ${env.motivo}` };
      return { ...base, tipo: 'nao-enviada', texto: `não enviada: ${env.situacao === 'enviando' ? 'parou no meio' : 'ainda na fila'}` };
    });
    const conta = (t) => linhas.filter((l) => l.tipo === t).length;
    const de = Date.parse(lote?.envio?.iniciadoEm || '');
    const ate = Date.parse(lote?.envio?.terminadoEm || '');
    return {
      linhas,
      totais: { enviadas: conta('enviada') + conta('sem-aviso'), avisadas: linhas.filter((l) => l.tipo === 'enviada' && !l.semClickUp).length, semAviso: conta('sem-aviso'), falharam: conta('falhou'), naoEnviadas: conta('nao-enviada') },
      tempoMs: Number.isFinite(de) && Number.isFinite(ate) ? ate - de : null,
    };
  }

  // ── o botão (AC 2)

  /** As aprovadas que um "Enviar" mandaria: a mesma regra do `enviarLote` sem `falhas`. */
  const aEnviar = (lote) => (lote?.demandas || []).filter((d) => aprovada(d) && (!d.envio || FALTAM_ENVIO.has(d.envio.situacao) || (d.envio.situacao === 'falhou' && d.envio.etapa === 'conferir')));

  /**
   * "Enviar N aprovadas", ligado ou desligado com o porquê. `rodando`/`modo` vêm do estado do lote no app
   * (um filho por vez): preparando ou refazendo, desligado; enviando, desligado com a frase da trava.
   */
  function botao(lote, { rodando = false, modo = null } = {}) {
    const n = aEnviar(lote).length;
    const rotulo = `Enviar ${n} ${n === 1 ? 'aprovada' : 'aprovadas'}`;
    const desligado = (porque) => ({ n, rotulo, desligado: true, porque });
    if (!lote) return desligado('nenhum lote');
    if ((rodando && modo === 'enviar') || lote.envio?.estado === 'enviando') return desligado('o lote está sendo enviado agora');
    if ((rodando && modo !== 'enviar') || lote.estado === 'preparando') return desligado('espere a fila terminar');
    if (!(lote.demandas || []).some(aprovada)) return desligado('nenhuma demanda aprovada — revise primeiro');
    if (!n) return desligado('as aprovadas já foram enviadas');
    return { n, rotulo, desligado: false, porque: null };
  }

  // ── a conferência final (AC 2)

  /** DD/MM de um dia ISO (2026-10-24), sem passar pelo relógio da tela. */
  function diaCurto(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}` : '';
  }

  const TIPO = { capa: 'capa', carrossel: 'carrossel', estatico: 'estático', card: 'card' };

  /**
   * A conferência final: as N que vão, com cliente, tipo e a pasta do dia; em DESTAQUE (no topo) as
   * "aprovadas assim mesmo" (com erro) e as que a copy mudou. `itens` são as demandas do canal
   * `lote-revisao` (com `cliente`, `dia`, `medidas`); `copyMudou` é o `{ tarefa: quando }` da conferência
   * da copy. A pergunta é uma só, com as contas: "Enviar N peças e avisar M copies?".
   */
  function conferenciaFinal(lote, itens, { copyMudou = {} } = {}) {
    const porTarefa = new Map((itens || []).map((d) => [String(d.tarefa), d]));
    const linhas = aEnviar(lote).map((dem) => {
      const d = { ...dem, ...(porTarefa.get(String(dem.tarefa)) || {}) };
      const destaques = [];
      if (d.revisao?.assimMesmoComErro) {
        const erro = (d.revisao.erros || [])[0]?.texto;
        destaques.push(`aprovada assim mesmo, com erro${erro ? `: ${erro}` : ''}`);
      }
      if (copyMudou[d.tarefa]) destaques.push(doCadu(d) ? 'a demanda mudou no Cadu depois da preparação' : 'a copy mudou no ClickUp depois da preparação');
      const cliente = d.cliente || null;
      const dia = diaCurto(d.dia);
      return {
        tarefa: d.tarefa,
        nome: d.nome || d.tarefa,
        cliente,
        tipo: TIPO[d.medidas?.tipo] || d.medidas?.tipo || 'peça',
        pasta: `Drive: ${cliente || 'cliente?'}${dia ? ` · pasta do dia ${dia}` : ''}`,
        destaques,
        avisaCopy: !doCadu(d) && d.envio?.ciclo?.comentario !== 'feito',
      };
    });
    const ordenadas = [...linhas.filter((l) => l.destaques.length), ...linhas.filter((l) => !l.destaques.length)];
    const n = linhas.length;
    const m = linhas.filter((l) => l.avisaCopy).length;
    const semClickUp = n > 0 && linhas.every((l) => doCadu(l));
    return {
      linhas: ordenadas,
      n,
      m,
      // só demanda do Cadu: ninguém é avisado, e a tela não fala do ClickUp
      semClickUp,
      emDestaque: linhas.filter((l) => l.destaques.length).length,
      pergunta: `Enviar ${plural(n, 'peça', 'peças')}${semClickUp ? '' : ` e avisar ${plural(m, 'copy', 'copies')}`}?`,
    };
  }

  // ── a barra e o chip (AC 3)

  /**
   * A rodada de agora: `envio.fila` (as tarefas que este envio mandou, gravadas pelo núcleo). Feita = saiu
   * de "na fila"/"enviando" DEPOIS do começo desta rodada (o "tentar de novo" reusa demandas já enviadas).
   */
  function contagem(lote) {
    const env = lote?.envio;
    const fila = new Set((env?.fila || []).map(String));
    const da = (lote?.demandas || []).filter((d) => fila.has(String(d.tarefa)));
    const desta = (d) => !!d.envio && !EM_CURSO.has(d.envio.situacao) && String(d.envio.em || '') >= String(env?.iniciadoEm || '');
    return { total: da.length, feitas: da.filter(desta).length, agora: da.find((d) => d.envio?.situacao === 'enviando') || null };
  }

  /** "Envio concluído: 9 enviadas, 1 falhou" — a frase do aviso do sistema e a da barra no fim (AC 4). */
  function fraseDoFim(lote) {
    const t = relatorio(lote).totais;
    const partes = [plural(t.enviadas, 'enviada', 'enviadas')];
    if (t.semAviso) partes.push(`${t.semAviso} sem aviso à copy`);
    if (t.falharam) partes.push(`${t.falharam} ${t.falharam === 1 ? 'falhou' : 'falharam'}`);
    return `${lote?.envio?.estado === 'cancelado' ? 'Envio cancelado' : 'Envio concluído'}: ${partes.join(', ')}`;
  }

  /** A barra: "3 de 12 · enviando <demanda>", a espera do 429 ou a do estúdio, ou a frase do fim. */
  function barra(lote, nomeDe = (t) => t) {
    const env = lote?.envio;
    if (!env) return '';
    const c = contagem(lote);
    const conta = `${c.feitas} de ${c.total}`;
    if (env.estado === 'interrompido') return `${conta} · o envio parou no meio${env.parouPor ? `: ${env.parouPor}` : ''}`;
    if (env.estado === 'concluido' || env.estado === 'cancelado') return fraseDoFim(lote);
    if (env.aguardando) return `${conta} · ${env.aguardando}`;
    return c.agora ? `${conta} · enviando ${nomeDe(c.agora.tarefa) || c.agora.nome || c.agora.tarefa}` : `${conta} · enviando`;
  }

  /** O chip no topo durante o envio: "envio 3/12" (o "lote 3/12" da 9.2b, trocado). */
  function chip(lote) {
    const c = contagem(lote);
    return `envio ${c.feitas}/${c.total}${lote?.envio?.aguardando ? ' · esperando' : ''}`;
  }

  // ── o relatório na tela (AC 4)

  /**
   * As linhas do relatório com o botão que leva ao problema: avisar a copy (enviada sem aviso — só o
   * ClickUp, resposta 2), abrir a pasta do Drive, abrir a tarefa no ClickUp, voltar à revisão da peça que
   * mudou. E quantas o "Tentar de novo as que falharam" pegaria (falharam retomáveis + sem aviso).
   */
  function relatorioNaTela(lote) {
    const r = relatorio(lote);
    const porTarefa = new Map((lote?.demandas || []).map((d) => [String(d.tarefa), d]));
    const linhas = r.linhas.map((l) => {
      const env = porTarefa.get(String(l.tarefa))?.envio || {};
      const botoes = [];
      if (l.tipo === 'sem-aviso') botoes.push({ acao: 'avisar', rotulo: 'avisar a copy' });
      if (l.tipo === 'falhou' && env.etapa === 'conferir') botoes.push({ acao: 'revisao', rotulo: 'voltar à revisão da peça' });
      else if (l.tipo === 'falhou' && !doCadu(l)) botoes.push({ acao: 'clickup', rotulo: 'abrir a tarefa no ClickUp' });
      if ((l.tipo === 'enviada' || l.tipo === 'sem-aviso') && l.link) botoes.push({ acao: 'pasta', rotulo: 'abrir a pasta do Drive' });
      const sobras = l.sobrando?.length ? ` · ficaram na pasta de versão anterior: ${l.sobrando.join(', ')}` : '';
      return { ...l, texto: `${l.texto}${sobras}`, botoes };
    });
    const tentar = (lote?.demandas || []).filter((d) => (d.envio?.situacao === 'falhou' && d.envio.retomavel && aprovada(d)) || semAviso(d.envio)).length;
    return { linhas, totais: r.totais, tempoMs: r.tempoMs, tentarDeNovo: tentar };
  }

  // ── o envio que parou no meio (AC 5)

  /** Quantas um "Continuar" mandaria (as mesmas de `lotes.retomarEnvio`). */
  const faltam = (lote) => (lote?.demandas || []).filter((d) => aprovada(d) && (!d.envio || FALTAM_ENVIO.has(d.envio.situacao))).length;

  /** DD/MM e HH:MM de um instante gravado, na hora local do computador. */
  function quando(iso) {
    const t = new Date(iso);
    if (!iso || Number.isNaN(t.getTime())) return null;
    return { dia: `${doisDigitos(t.getDate())}/${doisDigitos(t.getMonth() + 1)}`, hora: `${doisDigitos(t.getHours())}:${doisDigitos(t.getMinutes())}` };
  }

  /** Mostrar a pergunta? Envio `interrompido`, parado, com alguma que falta — nada retoma sozinho. */
  const perguntar = (lote, { rodando = false } = {}) => !rodando && lote?.envio?.estado === 'interrompido' && faltam(lote) > 0;

  function perguntaDoInterrompido(lote) {
    const n = faltam(lote);
    const q = quando(lote?.envio?.iniciadoEm);
    return `o envio${q ? ` de ${q.dia}` : ''} parou no meio — retomar ${n === 1 ? 'a 1 que falta' : `as ${n} que faltam`}?`;
  }

  // ── a revisão trancada (AC 6)

  /** "enviada em DD/MM às HH:MM" — a hora em que a arte ficou no Drive. */
  function enviadaEm(dem) {
    const env = dem?.envio;
    if (env?.situacao !== 'enviada') return null;
    const q = quando(env.enviadaEm || env.em);
    return q ? `enviada em ${q.dia} às ${q.hora}` : 'enviada';
  }

  /** Por que as decisões desta demanda estão desligadas na revisão (null = ligadas). */
  function trancada(dem, { enviando = false } = {}) {
    if (enviando) return 'o lote está sendo enviado agora';
    const e = enviadaEm(dem);
    return e ? `${e} — não dá mais para desaprovar nem refazer` : null;
  }

  const api = {
    PASSOS, FALTAM_ENVIO, aprovada, cicloCompleto, semAviso, porQueNaoVai, relatorio,
    aEnviar, botao, conferenciaFinal, contagem, fraseDoFim, barra, chip, relatorioNaTela,
    faltam, perguntar, perguntaDoInterrompido, enviadaEm, trancada, diaCurto,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.loteEnvioPainel = api;
})(typeof window !== 'undefined' ? window : globalThis);
