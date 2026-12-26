'use strict';

/**
 * O arquivo do lote (Story 9.1a, 20/10/2026): tempos por etapa, escrita atômica, limite de 20 e o
 * computador em que foi preparado.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lotes-'));
process.env.GERADOR_RAIZ_DADOS = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const lotes = require('../src/core/lotes.js');

test('lote novo: id pela hora local, computador e limite no topo', () => {
  const l = lotes.novo({ agora: new Date('2026-10-20T17:30:05Z'), total: 3 });
  assert.equal(l.id, '20261020-143005', 'hora da Bahia (UTC−3)');
  assert.equal(l.criadoEm, '2026-10-20T17:30:05.000Z');
  assert.equal(l.computador, `${process.platform} · ${os.hostname()}`);
  assert.equal(l.limite, 20);
  assert.deepEqual(l.demandas, []);
});

test('mais de 20 recusa com quantas sobraram; 20 passa', () => {
  assert.throws(() => lotes.novo({ total: 21 }), /até 20 demandas e você pediu 21 — sobraram 1/);
  assert.doesNotThrow(() => lotes.conferirLimite(20));
  assert.equal(fs.existsSync(path.join(TMP, 'dados', 'lotes')), false, 'recusar não cria nada');
});

test('grava (atômico, sem sobrar temporário), lê, lista e tira a média por etapa', () => {
  const l = lotes.novo({ agora: new Date('2026-10-20T12:00:00Z') });
  l.demandas.push({ tarefa: 'a', situacao: 'pronta', tempos: { puxar: 400, fotos: 1000, corte: 200, render: 3000, total: 4600 } });
  l.demandas.push({ tarefa: 'b', situacao: 'precisa', tempos: { puxar: 600, total: 600 } });
  const caminho = lotes.gravar(l);
  assert.equal(caminho, path.join(TMP, 'dados', 'lotes', `${l.id}.json`));
  assert.deepEqual(fs.readdirSync(path.dirname(caminho)).filter((f) => f.endsWith('.tmp')), []);
  assert.deepEqual(lotes.ler(l.id), l);
  assert.deepEqual(lotes.mediaDosTempos(l), { puxar: 500, fotos: 1000, corte: 200, render: 3000, total: 2600 });
  // regravar por cima: o arquivo é o novo inteiro
  l.demandas.push({ tarefa: 'c', situacao: 'aviso', tempos: { total: 1 } });
  lotes.gravar(l);
  assert.equal(lotes.ler(l.id).demandas.length, 3);
  assert.equal(lotes.listar()[0].id, l.id);
});

test('escrita atômica: falha no meio deixa o arquivo antigo inteiro', () => {
  const l = lotes.novo({ agora: new Date('2026-10-20T13:00:00Z') });
  lotes.gravar(l);
  const antes = fs.readFileSync(lotes.arquivo(l.id), 'utf8');
  const renomear = fs.renameSync;
  fs.renameSync = () => { throw new Error('disco cheio'); };
  try {
    l.demandas.push({ tarefa: 'x' });
    assert.throws(() => lotes.gravar(l), /disco cheio/);
  } finally {
    fs.renameSync = renomear;
  }
  assert.equal(fs.readFileSync(lotes.arquivo(l.id), 'utf8'), antes);
});

test('arquivo do lote estragado não trava: é como se não existisse', () => {
  fs.writeFileSync(path.join(TMP, 'dados', 'lotes', 'quebrado.json'), '{ metade');
  assert.equal(lotes.ler('quebrado'), null);
  assert.ok(lotes.listar().every((l) => l.id !== 'quebrado'));
});

// ── a fila no arquivo (Story 9.2a, 20/10/2026)

test('lote com fila: tarefas na ordem, todas "na fila", estado, pid e computador', () => {
  const l = lotes.novo({ agora: new Date('2026-10-21T10:00:00Z'), tarefas: ['t1', 't2', 't3'] });
  assert.deepEqual(l.tarefas, ['t1', 't2', 't3']);
  assert.deepEqual(l.demandas.map((d) => [d.tarefa, d.situacao]), [['t1', 'na fila'], ['t2', 'na fila'], ['t3', 'na fila']]);
  assert.equal(l.estado, 'preparando');
  assert.equal(l.pid, process.pid);
  assert.equal(l.computador, lotes.computador());
  assert.throws(() => lotes.novo({ tarefas: Array.from({ length: 21 }, (_, i) => `x${i}`) }), /você pediu 21/);
});

test('id sem colisão: dois lotes no mesmo segundo ganham -2, -3 (no mesmo processo e com o arquivo já gravado)', () => {
  const agora = new Date('2026-10-21T11:00:00Z');
  const a = lotes.novo({ agora, tarefas: ['t1'] });
  const b = lotes.novo({ agora, tarefas: ['t1'] });
  assert.equal(a.id, '20261021-080000');
  assert.equal(b.id, '20261021-080000-2');
  lotes.reservar(a);
  lotes.reservar(b);
  const c = lotes.novo({ agora, tarefas: ['t1'] });
  assert.equal(c.id, '20261021-080000-3');
  // outro processo pegou o mesmo id entre o `novo` e a reserva: a reserva passa para o próximo
  fs.writeFileSync(lotes.arquivo(c.id), '{}');
  lotes.reservar(c);
  assert.equal(c.id, '20261021-080000-4');
  assert.equal(lotes.ler(c.id).tarefas[0], 't1');
});

test('retomar: só as que faltam (na fila, preparando, não preparada); o lote da 9.1a segue legível e sem nada a fazer', () => {
  const l = lotes.novo({ agora: new Date('2026-10-21T12:00:00Z'), tarefas: ['t1', 't2', 't3', 't4', 't5'] });
  Object.assign(l.demandas[0], { situacao: 'pronta' });
  Object.assign(l.demandas[1], { situacao: 'precisa' });
  Object.assign(l.demandas[2], { situacao: 'preparando' });
  Object.assign(l.demandas[4], { situacao: 'não preparada' });
  assert.deepEqual(lotes.retomar(l), ['t3', 't4', 't5']);
  lotes.gravar(l);
  assert.deepEqual(lotes.retomar(l.id), ['t3', 't4', 't5'], 'pelo id, lido do arquivo');
  const antigo = { id: '20261019-100000', criadoEm: '2026-10-19T13:00:00.000Z', computador: 'darwin · x', limite: 20, demandas: [{ tarefa: 'v1', situacao: 'pronta', tempos: { total: 5 } }] };
  lotes.gravar(antigo);
  assert.deepEqual(lotes.ler(antigo.id), antigo);
  assert.deepEqual(lotes.retomar(antigo.id), []);
  assert.equal(lotes.mediaDosTempos(lotes.ler(antigo.id)).total, 5);
  assert.throws(() => lotes.retomar('nao-existe'), /não achei o lote/);
});

test('marcarInterrompidos: pid morto deste computador vira "interrompido"; pid vivo e outro computador ficam', () => {
  const morto = lotes.novo({ agora: new Date('2026-10-21T13:00:00Z'), tarefas: ['m1', 'm2'] });
  morto.pid = 999999;
  morto.demandas[0].situacao = 'pronta';
  morto.demandas[1].situacao = 'preparando';
  lotes.gravar(morto);
  const vivo = lotes.novo({ agora: new Date('2026-10-21T13:00:01Z'), tarefas: ['v1'] }); // pid deste teste: vivo
  lotes.gravar(vivo);
  const outro = { ...lotes.novo({ agora: new Date('2026-10-21T13:00:02Z'), tarefas: ['o1'] }), pid: 999999, computador: 'win32 · OUTRO-PC' };
  lotes.gravar(outro);
  const marcados = lotes.marcarInterrompidos({ vivo: (pid) => pid === process.pid });
  assert.deepEqual(marcados, [morto.id]);
  const g = lotes.ler(morto.id);
  assert.equal(g.estado, 'interrompido');
  assert.deepEqual(g.demandas.map((d) => d.situacao), ['pronta', 'na fila'], 'a do meio volta à fila');
  assert.equal(lotes.ler(vivo.id).estado, 'preparando', 'um `lote preparar` vivo no terminal não é tocado');
  assert.equal(lotes.ler(outro.id).estado, 'preparando');
  assert.equal(lotes.pidVivo(process.pid), true);
  assert.equal(lotes.pidVivo(999999), false);
});
