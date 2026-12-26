'use strict';

/**
 * A revisão do lote como a tela a mostra (Story 9.3b, 20/10/2026): a ordem da fila, o contador, a
 * tecla → ação, "A vai para a próxima", o atalho de cada "precisa de você" e os comandos da paleta.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rp = require('../src/core/lote-revisao-painel.js');
const revisao = require('../src/core/revisao.js');
const { ABRIU } = require('../src/core/preparar-demanda.js');

const dem = (tarefa, situacao, extra = {}) => ({ tarefa, situacao, ...extra });

test('as revisáveis andam junto com o núcleo (revisao.REVISAVEIS)', () => {
  assert.deepEqual([...rp.REVISAVEIS].sort(), [...revisao.REVISAVEIS].sort());
});

test('a fila: revisáveis na ordem do lote, depois as "precisa"; não preparadas ficam de fora', () => {
  const lote = { demandas: [
    dem('p1', 'precisa'), dem('a', 'pronta'), dem('n', 'não preparada'), dem('b', 'aviso'),
    dem('p2', 'precisa'), dem('c', 'pronta'), dem('f', 'na fila'), dem('x', 'preparando'),
  ] };
  assert.deepEqual(rp.fila(lote).map((d) => d.tarefa), ['a', 'b', 'c', 'p1', 'p2']);
  assert.equal(rp.revisaveis(lote), 3);
  assert.deepEqual(rp.fila(null), []);
});

test('o contador: revisada = decisão não nula; aprovadas à parte; o total é a fila', () => {
  const lote = { demandas: [
    dem('a', 'pronta', { revisao: { decisao: 'aprovada' } }),
    dem('b', 'aviso', { revisao: { decisao: 'pulada' } }),
    dem('c', 'pronta', { revisao: { decisao: null } }),
    dem('d', 'pronta'),
    dem('p', 'precisa', { revisao: { decisao: 'pulada' } }),
    dem('n', 'não preparada', { revisao: { decisao: 'aprovada' } }),
  ] };
  const c = rp.contador(lote);
  assert.deepEqual({ total: c.total, revisadas: c.revisadas, aprovadas: c.aprovadas }, { total: 5, revisadas: 3, aprovadas: 1 });
  assert.equal(c.frase, '3 de 5 revisadas · 1 aprovada');
  assert.equal(rp.contador({ demandas: [dem('a', 'pronta', { revisao: { decisao: 'aprovada' } }), dem('b', 'pronta', { revisao: { decisao: 'aprovada' } })] }).frase, '2 de 2 revisadas · 2 aprovadas');
});

test('tecla → ação: A D S E R F P, setas e Esc; maiúscula vale; com ⌘/Ctrl/⌥ nada', () => {
  const esperado = { a: 'aprovar', d: 'desaprovar', s: 'pular', e: 'ajustar', r: 'refazer', f: 'telaCheia', p: 'pdf', ArrowRight: 'proxima', ArrowLeft: 'anterior', Escape: 'sair' };
  for (const [key, acao] of Object.entries(esperado)) {
    assert.equal(rp.acaoDaTecla({ key }), acao, key);
    if (key.length === 1) assert.equal(rp.acaoDaTecla({ key: key.toUpperCase(), shiftKey: true }), acao, key.toUpperCase());
  }
  for (const mod of ['metaKey', 'ctrlKey', 'altKey']) assert.equal(rp.acaoDaTecla({ key: 'a', [mod]: true }), null, mod);
  for (const key of ['w', 'k', 'Enter', ' ', 'ArrowUp', '1']) assert.equal(rp.acaoDaTecla({ key }), null, key);
});

test('A aprova e vai para a próxima sozinha; recusada fica; ← e → andam sem decidir; nunca sai da fila', () => {
  assert.equal(rp.posicaoDepois('aprovar', 0, 3), 1);
  assert.equal(rp.posicaoDepois('aprovar', 0, 3, { ok: false }), 0, 'recusada não anda');
  assert.equal(rp.posicaoDepois('aprovar', 2, 3), 2, 'a última fica');
  assert.equal(rp.posicaoDepois('proxima', 1, 3), 2);
  assert.equal(rp.posicaoDepois('anterior', 1, 3), 0);
  assert.equal(rp.posicaoDepois('anterior', 0, 3), 0);
  for (const acao of ['desaprovar', 'pular', 'refazer', 'ajustar']) assert.equal(rp.posicaoDepois(acao, 1, 3), 1, acao);
  assert.equal(rp.posicaoDepois('proxima', 9, 3), 2, 'posição velha fora da fila');
  assert.equal(rp.posicaoDaTarefa([dem('a'), dem('b')], 'b'), 1);
  assert.equal(rp.posicaoDaTarefa([dem('a'), dem('b')], 'sumiu'), 0);
});

test('"precisa de você": o atalho de cada motivo do núcleo', () => {
  const casos = [
    ['cliente "Dr. Ninguém" não está cadastrado aqui (ou o nome casa com mais de um)', 'cadastrar', 'cadastrar cliente'],
    ['já tem um rascunho seu', 'estudio', 'abrir no estúdio'],
    [ABRIU, 'estudio', 'abrir no estúdio'],
    ['tipo "story" não tem modelo no gerador', 'clickup', 'abrir a tarefa no ClickUp'],
    ['a copy não tem o texto dos cards (CARD 1, CARD 2…)', 'clickup', 'abrir a tarefa no ClickUp'],
    ['a copy não marcou o texto da arte (TÍTULO DA CAPA, TEXTO…)', 'clickup', 'abrir a tarefa no ClickUp'],
    ['status "aguardando material" — esperando outra pessoa', 'clickup', 'abrir a tarefa no ClickUp'],
  ];
  for (const [motivo, acao, rotulo] of casos) assert.deepEqual(rp.atalhoDoMotivo(motivo), { acao, rotulo }, motivo);
  assert.equal(rp.clienteDoMotivo(casos[0][0]), 'Dr. Ninguém');
  assert.equal(rp.clienteDoMotivo('já tem um rascunho seu'), null);
  // as frases são as do núcleo: se lá mudar, o atalho deixa de casar — e isto reprova
  const fonte = fs.readFileSync(path.join(__dirname, '../src/core/preparar-demanda.js'), 'utf8');
  for (const trecho of ['não está cadastrado aqui', "'já tem um rascunho seu'", 'não tem modelo no gerador', 'a copy não tem o texto dos cards', 'a copy não marcou o texto da arte', '— esperando outra pessoa']) {
    assert.ok(fonte.includes(trecho), `preparar-demanda.js ainda diz ${trecho}`);
  }
});

test('o selo só na foto escolhida pelo app, no card certo; a conferência por card', () => {
  const d = { fotos: [
    { card: 1, de: 'copy', nome: 'a.jpg' },
    { card: 2, de: 'acervo do cliente', nome: 'f3.png', escolhidaPeloApp: true, selo: 'foto escolhida pelo app' },
    { card: 3, de: 'só texto', nome: null },
  ] };
  assert.deepEqual(rp.selos(d), [{ card: 2, texto: 'foto escolhida pelo app', origem: 'acervo do cliente', nome: 'f3.png' }]);
  const conf = [{ gravidade: 'erro', card: null, texto: 'x' }, { gravidade: 'aviso', card: 2, texto: 'y' }, { gravidade: 'erro', card: 2, texto: 'z' }];
  const por = rp.conferenciaPorCard(conf);
  assert.deepEqual([...por.keys()], [null, 2]);
  assert.deepEqual(por.get(2).map((x) => x.texto), ['y', 'z']);
  assert.equal(rp.temErro({ conferencia: conf }), true);
  assert.equal(rp.temErro({ conferencia: [conf[1]] }), false);
});

test('a paleta da revisão: as ações das teclas, "aprovar todas sem erro" e "ir à demanda N"', () => {
  const l = rp.comandos([dem('a', 'pronta', { nome: 'Capa do Ivo' }), dem('b', 'aviso')]);
  const acoes = new Set(l.map((x) => x.acao));
  for (const a of ['aprovar', 'desaprovar', 'pular', 'ajustar', 'refazer', 'telaCheia', 'pdf', 'aprovarTodas', 'irA']) assert.ok(acoes.has(a), a);
  const ir = l.filter((x) => x.acao === 'irA');
  assert.deepEqual(ir.map((x) => [x.nome, x.indice]), [['Ir à demanda 1: Capa do Ivo', 0], ['Ir à demanda 2', 1]]);
  // os atalhos mostrados no ⌘/ são as mesmas teclas que a tela obedece
  for (const x of l.filter((c) => /^[A-Z]$/.test(c.atalho))) assert.equal(rp.acaoDaTecla({ key: x.atalho.toLowerCase() }), x.acao, x.nome);
});
