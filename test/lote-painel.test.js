'use strict';

/**
 * O lote como o painel o mostra (Story 9.2b, 20/10/2026): a seleção até 20, "selecionar as
 * filtradas", a limpeza ao recarregar, a barra, a pergunta do interrompido e a frase do fim.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const lp = require('../src/core/lote-painel.js');
const lotes = require('../src/core/lotes.js');

const lista = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}` }));

test('o teto e as que faltam andam juntos com o núcleo (lotes.js)', () => {
  assert.equal(lp.LIMITE, lotes.LIMITE);
  for (const situacao of lotes.SITUACOES) {
    const lote = { demandas: [{ tarefa: 'x', situacao }] };
    assert.equal(lp.faltam(lote), lotes.retomar(lote).length, situacao);
  }
});

test('marcar: uma a uma até 20; a 21ª é recusada com a frase; desmarcar sempre pode', () => {
  let s = new Set();
  for (const { id } of lista(20)) {
    const r = lp.marcar(s, id);
    assert.equal(r.recusada, false);
    s = r.selecionadas;
  }
  assert.equal(s.size, 20);
  const r21 = lp.marcar(s, 't21');
  assert.equal(r21.recusada, true);
  assert.equal(r21.frase, 'o lote aceita até 20 demandas');
  assert.equal(r21.selecionadas.has('t21'), false);
  assert.equal(r21.selecionadas.size, 20);
  const menos = lp.marcar(s, 't3');
  assert.equal(menos.selecionadas.has('t3'), false);
  assert.equal(menos.selecionadas.size, 19);
  assert.equal(s.size, 20, 'não mexe no Set de quem chamou');
});

test('selecionar as filtradas: as primeiras 20 na ordem da lista filtrada e quantas ficaram de fora', () => {
  const r = lp.selecionarFiltradas(lista(23));
  assert.deepEqual([...r.selecionadas], lista(20).map((c) => c.id));
  assert.equal(r.deFora, 3);
  assert.equal(lp.selecionarFiltradas(lista(5)).deFora, 0);
});

test('recarregar tira da seleção o que sumiu; a ordem da fila é a da lista, não a dos cliques', () => {
  const s = new Set(['t5', 't2', 't9']);
  assert.deepEqual([...lp.manterPresentes(s, lista(6))].sort(), ['t2', 't5']);
  assert.deepEqual(lp.naOrdemDaLista(s, lista(10)), ['t2', 't5', 't9']);
});

const lote = (estado, situacoes, extra = {}) => ({
  id: '20261020-143005', estado, ...extra,
  demandas: situacoes.map((situacao, i) => ({ tarefa: `t${i + 1}`, situacao })),
});

test('a barra: "3 de 12 · preparando <demanda>", a vez cedida, o interrompido e o fim', () => {
  const l = lote('preparando', ['pronta', 'aviso', 'precisa', 'preparando', ...Array(8).fill('na fila')]);
  assert.equal(lp.progresso(l, (t) => (t === 't4' ? 'Caixinha da Árvore' : null)), '3 de 12 · preparando Caixinha da Árvore');
  assert.equal(lp.progresso(l), '3 de 12 · preparando t4');
  const cedeu = lote('preparando', ['pronta', 'na fila'], { aguardando: 'esperando você terminar de gerar' });
  assert.equal(lp.progresso(cedeu), '1 de 2 · esperando você terminar de gerar');
  assert.equal(lp.progresso(lote('interrompido', ['pronta', 'na fila'])), '1 de 2 · parou no meio');
});

test('a frase do fim (a da notificação): só o que aconteceu, no plural certo', () => {
  const fim = lote('concluido', [...Array(9).fill('pronta'), 'aviso', 'aviso', 'precisa']);
  assert.equal(lp.fraseDoFim(fim), 'Lote pronto: 9 prontas, 2 com aviso, 1 precisa de você');
  assert.equal(lp.fraseDoFim(lote('concluido', ['pronta', 'precisa', 'precisa'])), 'Lote pronto: 1 pronta, 2 precisam de você');
  assert.equal(lp.fraseDoFim(lote('cancelado', ['pronta', 'não preparada', 'não preparada'])), 'Lote cancelado: 1 pronta, 2 não preparadas');
  assert.equal(lp.progresso(fim), lp.fraseDoFim(fim));
});

test('o interrompido pergunta com o dia do lote (pelo id, hora local) e quantas faltam', () => {
  assert.equal(lp.perguntaDeRetomar(lote('interrompido', ['pronta', 'na fila', 'não preparada'])), 'o lote de 20/10 ficou pela metade — retomar as 2 demandas que faltam?');
  assert.equal(lp.perguntaDeRetomar(lote('interrompido', ['pronta', 'na fila'])), 'o lote de 20/10 ficou pela metade — retomar a 1 demanda que falta?');
});

test('o tempo que levou, legível', () => {
  assert.equal(lp.tempoLegivel(12400), '12 s');
  assert.equal(lp.tempoLegivel(65000), '1 min 05 s');
  assert.equal(lp.tempoLegivel(undefined), '');
});
