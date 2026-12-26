'use strict';

/**
 * Rascunho da peça em andamento (29/09/2026, "se eu precisar ir pro menu, salva o conteúdo
 * feito? ... se não, é para ficar"). Um por demanda, ou por cliente + modelo sem demanda.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rascunhos-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_RAIZ_DADOS = TMP;
const r = require('../src/core/rascunhos.js');

test('a demanda manda na chave; sem demanda, cliente + modelo', () => {
  assert.equal(r.chave({ tarefa: '86exmp003', slug: 'x', modelo: 'y' }), 'tarefa-86exmp003');
  assert.equal(r.chave({ slug: 'draexemplotres', modelo: 'tpl-carrossel-02' }), 'draexemplotres-tpl-carrossel-02');
  assert.doesNotMatch(r.chave({ tarefa: '../../etc' }), /[./\\]/, 'nada de caminho na chave');
  assert.throws(() => r.chave({ slug: 'x' }), /cliente e modelo/);
});

test('grava, lê de volta com a hora, e "começar do zero" apaga', () => {
  const quadros = [{ valores: { titulo_1: 'Antes' }, foto: '/x/cima.jpg', fotosExtras: { 2: { foto: '/x/baixo.jpg' } } }];
  const s = r.salvar({ tarefa: '86exmp003', slug: 'draexemplotres', modelo: 'tpl-carrossel-02', quadros }, { agora: new Date('2026-09-29T12:00:00Z') });
  assert.equal(s.chave, 'tarefa-86exmp003');
  const lido = r.ler({ tarefa: '86exmp003' });
  assert.deepEqual(lido.quadros, quadros);
  assert.equal(lido.salvoEm, '2026-09-29T12:00:00.000Z');
  assert.equal(r.listar().length, 1);
  r.apagar({ tarefa: '86exmp003' });
  assert.equal(r.ler({ tarefa: '86exmp003' }), null);
});

test('arquivo estragado não trava a tela: é como se não houvesse rascunho', () => {
  fs.mkdirSync(path.join(TMP, 'dados', 'rascunhos'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'dados', 'rascunhos', 'tarefa-quebrado.json'), '{ metade');
  assert.equal(r.ler({ tarefa: 'quebrado' }), null);
});

test('lote (Story 9.1a): `salvarDoLote` recusa sobre rascunho DELE (sem origem) e não toca nele', () => {
  r.salvar({ tarefa: 'lote-1', slug: 'x', modelo: 'y', valores: { headline: 'trabalho dele' } });
  const arquivo = path.join(TMP, 'dados', 'rascunhos', 'tarefa-lote-1.json');
  const antes = fs.readFileSync(arquivo, 'utf8');
  assert.deepEqual(r.salvarDoLote({ tarefa: 'lote-1', slug: 'x', modelo: 'z' }), { recusado: true, motivo: 'já tem um rascunho seu' });
  assert.equal(fs.readFileSync(arquivo, 'utf8'), antes);
  assert.equal(r.deQuem({ tarefa: 'lote-1' }), 'dele');
});

test('lote (Story 9.1a): `salvarDoLote` grava com origem "lote" e refaz o próprio', () => {
  const s = r.salvarDoLote({ tarefa: 'lote-2', slug: 'x', modelo: 'a' });
  assert.equal(s.chave, 'tarefa-lote-2');
  assert.equal(r.ler({ tarefa: 'lote-2' }).origem, 'lote');
  assert.equal(r.deQuem({ tarefa: 'lote-2' }), 'lote');
  r.salvarDoLote({ tarefa: 'lote-2', slug: 'x', modelo: 'b' });
  assert.equal(r.ler({ tarefa: 'lote-2' }).modelo, 'b');
  assert.equal(r.deQuem({ tarefa: 'nenhum' }), null);
});

test('lote (Story 9.1a): rascunho que existe e não se lê conta como dele — o lote não escreve por cima', () => {
  fs.writeFileSync(path.join(TMP, 'dados', 'rascunhos', 'tarefa-lote-3.json'), '{ metade');
  assert.equal(r.salvarDoLote({ tarefa: 'lote-3', slug: 'x', modelo: 'a' }).recusado, true);
  assert.equal(fs.readFileSync(path.join(TMP, 'dados', 'rascunhos', 'tarefa-lote-3.json'), 'utf8'), '{ metade');
});
