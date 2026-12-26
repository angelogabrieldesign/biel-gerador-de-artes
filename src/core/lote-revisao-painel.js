'use strict';

/**
 * A revisão do lote como a tela a mostra (Story 9.3b, Epic 009, 20/10/2026): a fila peça a peça, o
 * contador, a tecla → ação, o atalho de cada "precisa de você" e os comandos da paleta (⌘K).
 *
 * Função pura, no molde de `lote-painel.js`: a tela carrega este arquivo por <script> (vira
 * `window.loteRevisaoPainel`) e o teste de unidade, por require. Nada aqui decide aprovação: quem
 * aprova, recusa e grava é o núcleo (`src/core/revisao.js`), pelos canais. Aqui só se arruma o que o
 * canal `lote-revisao` trouxe.
 */
(function (raiz) {
  const REVISAVEIS = new Set(['pronta', 'aviso']);

  /**
   * A fila: as revisáveis (pronta e com aviso) na ordem do lote, DEPOIS as "precisa de você" (AC 7).
   * Não preparada, na fila e preparando ficam de fora: não há peça nem motivo para ele olhar.
   */
  function fila(lote) {
    const ds = lote?.demandas || [];
    return [...ds.filter((d) => REVISAVEIS.has(d.situacao)), ...ds.filter((d) => d.situacao === 'precisa')];
  }

  /** O N do botão "Revisar N": prontas e com aviso (AC 2). */
  const revisaveis = (lote) => (lote?.demandas || []).filter((d) => REVISAVEIS.has(d.situacao)).length;

  const decisaoDe = (d) => d?.revisao?.decisao ?? null;

  /**
   * "7 de 12 revisadas · 5 aprovadas" (AC 9). Revisada = decisão não nula (aprovada ou pulada). O total
   * é a fila inteira: a "precisa de você" também se decide (pular = "não vai neste lote").
   */
  function contador(lote) {
    const f = fila(lote);
    const revisadas = f.filter((d) => decisaoDe(d) !== null).length;
    const aprovadas = f.filter((d) => decisaoDe(d) === 'aprovada').length;
    return { total: f.length, revisadas, aprovadas, frase: `${revisadas} de ${f.length} revisadas · ${aprovadas} ${aprovadas === 1 ? 'aprovada' : 'aprovadas'}` };
  }

  /**
   * A tecla → a ação (AC 5). Só a tecla: campo de texto e folha por cima quem filtra é a tela
   * (`algoPorCima`). Com ⌘, Ctrl ou ⌥ nada vale aqui (⌘K e ⌘/ são da paleta).
   */
  const TECLAS = {
    a: 'aprovar', d: 'desaprovar', s: 'pular', e: 'ajustar', r: 'refazer', f: 'telaCheia', p: 'pdf',
    ArrowRight: 'proxima', ArrowLeft: 'anterior', Escape: 'sair',
  };
  function acaoDaTecla(e) {
    if (!e || e.metaKey || e.ctrlKey || e.altKey) return null;
    const k = String(e.key || '');
    return TECLAS[k] || TECLAS[k.toLowerCase()] || null;
  }

  /** Para onde a tela vai depois da ação: A aprova e vai para a próxima sozinha (resposta 3). */
  function posicaoDepois(acao, pos, total, { ok = true } = {}) {
    const ultimo = Math.max(0, total - 1);
    const p = Math.max(0, Math.min(ultimo, Number(pos) || 0));
    if (acao === 'proxima' || (acao === 'aprovar' && ok)) return Math.min(ultimo, p + 1);
    if (acao === 'anterior') return Math.max(0, p - 1);
    return p;
  }

  /** A posição guardada (a tarefa) dentro da fila de agora; sumiu, volta ao começo. */
  function posicaoDaTarefa(lista, tarefa) {
    const i = (lista || []).findIndex((d) => String(d.tarefa) === String(tarefa));
    return i < 0 ? 0 : i;
  }

  /**
   * O atalho que resolve cada "precisa de você" (AC 7). Os motivos são as frases do núcleo
   * (`motivoParaNaoMontar` e o ABRIU de `preparar-demanda.js`). O que não casa com nenhum (falha numa
   * etapa, nenhuma foto, nenhum modelo) vai para a tarefa: é lá que ele vê a copy e o material.
   */
  function atalhoDoMotivo(motivo) {
    const m = String(motivo || '');
    if (/não está cadastrado/.test(m)) return { acao: 'cadastrar', rotulo: 'cadastrar cliente' };
    if (/já tem um rascunho seu|você abriu esta demanda/.test(m)) return { acao: 'estudio', rotulo: 'abrir no estúdio' };
    return { acao: 'clickup', rotulo: 'abrir a tarefa no ClickUp' };
  }

  /** O nome que o núcleo pôs no motivo do cliente não cadastrado ("cliente "Dr. X" não está…"). */
  function clienteDoMotivo(motivo) {
    const m = /cliente "([^"]+)" não está cadastrado/.exec(String(motivo || ''));
    return m ? m[1] : null;
  }

  /**
   * O selo de cada card (AC 3): só a foto que o app escolheu (`selo` no registro, 9.1a). Foto da copy
   * não tem selo. `card` é 1-based, como em `lote.fotos[].card`.
   */
  function selos(dem) {
    return (dem?.fotos || [])
      .filter((f) => f && f.selo)
      .map((f) => ({ card: f.card, texto: f.selo, origem: f.de || '', nome: f.nome || '' }));
  }

  /** A conferência por card, na ordem dela; `card: null` é do lote inteiro (a `nota` do render). */
  function conferenciaPorCard(conferencia) {
    const por = new Map();
    for (const item of conferencia || []) {
      const k = item.card ?? null;
      if (!por.has(k)) por.set(k, []);
      por.get(k).push(item);
    }
    return por;
  }

  const temErro = (dem) => (dem?.conferencia || []).some((x) => x.gravidade === 'erro');

  /**
   * Os comandos da revisão na paleta (AC 6): `acao` é a mesma das teclas; "Ir à demanda N" leva o
   * índice da fila. A tela liga cada `acao` à função dela.
   */
  function comandos(lista) {
    const l = [
      { grupo: 'Decidir', nome: 'Aprovar', atalho: 'A', acao: 'aprovar' },
      { grupo: 'Decidir', nome: 'Desaprovar', atalho: 'D', acao: 'desaprovar' },
      { grupo: 'Decidir', nome: 'Pular (não vai neste lote)', atalho: 'S', acao: 'pular' },
      { grupo: 'Decidir', nome: 'Ajustar no estúdio', atalho: 'E', acao: 'ajustar' },
      { grupo: 'Decidir', nome: 'Refazer com o próximo modelo', atalho: 'R', acao: 'refazer' },
      { grupo: 'Decidir', nome: 'Aprovar todas sem erro', atalho: '', acao: 'aprovarTodas' },
      { grupo: 'Ir', nome: 'Próxima', atalho: '→', acao: 'proxima' },
      { grupo: 'Ir', nome: 'Anterior', atalho: '←', acao: 'anterior' },
      { grupo: 'Ir', nome: 'Voltar ao painel', atalho: 'Esc', acao: 'sair' },
      { grupo: 'Ver', nome: 'Tela cheia', atalho: 'F', acao: 'telaCheia' },
      { grupo: 'Ver', nome: 'PDF para aprovar', atalho: 'P', acao: 'pdf' },
    ];
    (lista || []).forEach((d, i) => l.push({ grupo: 'Ir', nome: `Ir à demanda ${i + 1}${d.nome ? `: ${d.nome}` : ''}`, atalho: '', acao: 'irA', indice: i }));
    return l;
  }

  const api = { REVISAVEIS, fila, revisaveis, contador, acaoDaTecla, posicaoDepois, posicaoDaTarefa, atalhoDoMotivo, clienteDoMotivo, selos, conferenciaPorCard, temErro, comandos };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.loteRevisaoPainel = api;
})(typeof window !== 'undefined' ? window : globalThis);
