'use strict';

/**
 * O lote como o painel o mostra (Story 9.2b, Epic 009, 20/10/2026): a seleção (até 20), os selos de
 * cada demanda, a barra de progresso, a pergunta do lote interrompido e a frase do fim.
 *
 * Função pura, a mesma para a tela e para o processo principal: a tela carrega este arquivo por
 * <script> (vira `window.lotePainel`) e o principal (a notificação, `src/ui/lote-no-app.js`) e o teste,
 * por require. Nada aqui recalcula o lote: tudo sai do estado que o evento `lote` traz (9.2a).
 *
 * O teto e as situações "que faltam" repetem `lotes.LIMITE` e `lotes.FALTAM` (src/core/lotes.js),
 * que a tela não carrega (usa `fs`); o teste de unidade confere que os dois andam juntos.
 */
(function (raiz) {
  /** Até 20 por lote — decisão dele em 20/10/2026 ("até 20 por lote"). */
  const LIMITE = 20;
  const FALTAM = new Set(['na fila', 'preparando', 'não preparada']);
  const FEITAS = new Set(['pronta', 'aviso', 'precisa', 'não preparada']);

  /** O que a linha da demanda mostra, por situação do arquivo do lote. */
  const SELO = {
    'na fila': 'na fila',
    preparando: 'preparando',
    pronta: '✓ pronta',
    aviso: '⚠ pronta com aviso',
    precisa: '✗ precisa de você',
    'não preparada': 'não preparada',
  };

  // ── a seleção

  /**
   * Marca ou desmarca uma demanda. A 21ª é recusada com a frase (a caixa volta a ficar vazia);
   * desmarcar sempre pode. Devolve um Set novo: quem chama troca o que tinha.
   */
  function marcar(selecionadas, id, limite = LIMITE) {
    const s = new Set(selecionadas || []);
    const chave = String(id);
    if (s.has(chave)) {
      s.delete(chave);
      return { selecionadas: s, recusada: false, frase: null };
    }
    if (s.size >= limite) return { selecionadas: s, recusada: true, frase: `o lote aceita até ${limite} demandas` };
    s.add(chave);
    return { selecionadas: s, recusada: false, frase: null };
  }

  /**
   * "Selecionar as filtradas": as primeiras 20 da lista JÁ FILTRADA, na ordem em que aparecem.
   * Troca a seleção (não soma): o que ele vê é o que vai. `deFora` diz quantas sobraram.
   */
  function selecionarFiltradas(vistas, limite = LIMITE) {
    const ids = (vistas || []).map((c) => String(c.id));
    return { selecionadas: new Set(ids.slice(0, limite)), deFora: Math.max(0, ids.length - limite) };
  }

  /** A lista recarregou: o que sumiu dela (fechada, passada a outra pessoa) sai da seleção. */
  function manterPresentes(selecionadas, lista) {
    const presentes = new Set((lista || []).map((c) => String(c.id)));
    return new Set([...(selecionadas || [])].filter((id) => presentes.has(id)));
  }

  /** As marcadas na ordem da lista inteira (não na ordem dos cliques): é a ordem da fila. */
  function naOrdemDaLista(selecionadas, lista) {
    const s = new Set(selecionadas || []);
    return (lista || []).map((c) => String(c.id)).filter((id) => s.has(id));
  }

  // ── o lote na tela

  function contagem(lote) {
    const n = { total: 0, feitas: 0, pronta: 0, aviso: 0, precisa: 0, 'não preparada': 0, 'na fila': 0, preparando: 0 };
    for (const d of lote?.demandas || []) {
      n.total++;
      if (d.situacao in n) n[d.situacao]++;
      if (FEITAS.has(d.situacao)) n.feitas++;
    }
    return n;
  }

  /** Quantas um "continuar" prepararia (as mesmas de `lotes.retomar`). */
  const faltam = (lote) => (lote?.demandas || []).filter((d) => FALTAM.has(d.situacao)).length;

  /** DD/MM do lote pelo id (a hora LOCAL de quando nasceu, 20261020-143005) — não pelo relógio da tela. */
  function diaDoLote(lote) {
    const m = /^(\d{4})(\d{2})(\d{2})-/.exec(String(lote?.id || ''));
    return m ? `${m[3]}/${m[2]}` : '';
  }

  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /** "9 prontas, 2 com aviso, 1 precisa de você" — só o que aconteceu (zero não aparece). */
  function resumo(lote) {
    const n = contagem(lote);
    const partes = [];
    if (n.pronta) partes.push(plural(n.pronta, 'pronta', 'prontas'));
    if (n.aviso) partes.push(`${n.aviso} com aviso`);
    if (n.precisa) partes.push(plural(n.precisa, 'precisa de você', 'precisam de você'));
    if (n['não preparada']) partes.push(plural(n['não preparada'], 'não preparada', 'não preparadas'));
    return partes.join(', ') || 'nenhuma demanda';
  }

  /** A frase do fim — a da notificação do sistema e a da barra (AC 10). */
  function fraseDoFim(lote) {
    return `${lote?.estado === 'cancelado' ? 'Lote cancelado' : 'Lote pronto'}: ${resumo(lote)}`;
  }

  /**
   * A barra: "3 de 12 · preparando <demanda>", ou a situação de quando a fila cedeu a vez.
   * `nomeDe(tarefa)` dá o nome que a lista do painel conhece (o lote só sabe o nome depois de puxar).
   */
  function progresso(lote, nomeDe = (t) => t) {
    const n = contagem(lote);
    const conta = `${n.feitas} de ${n.total}`;
    if (lote?.estado === 'interrompido') return `${conta} · parou no meio`;
    if (lote?.estado === 'cancelado' || lote?.estado === 'concluido') return fraseDoFim(lote);
    if (lote?.aguardando) return `${conta} · ${lote.aguardando}`;
    const agora = (lote?.demandas || []).find((d) => d.situacao === 'preparando');
    return agora ? `${conta} · preparando ${nomeDe(agora.tarefa) || agora.tarefa}` : conta;
  }

  /** A pergunta do lote que ficou pela metade (AC 9; resposta provisória 1: perguntar, nunca retomar sozinho). */
  function perguntaDeRetomar(lote) {
    const n = faltam(lote);
    return `o lote de ${diaDoLote(lote)} ficou pela metade — retomar ${n === 1 ? 'a 1 demanda que falta' : `as ${n} demandas que faltam`}?`;
  }

  /** "12 s", "1 min 05 s" — o tempo que a demanda levou, como veio do lote. */
  function tempoLegivel(ms) {
    if (!Number.isFinite(ms)) return '';
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  }

  const api = { LIMITE, FALTAM, SELO, marcar, selecionarFiltradas, manterPresentes, naOrdemDaLista, contagem, faltam, diaDoLote, resumo, fraseDoFim, progresso, perguntaDeRetomar, tempoLegivel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.lotePainel = api;
})(typeof window !== 'undefined' ? window : globalThis);
