'use strict';

/**
 * Lentidão (25/09/2026, "sempre quando eu aperto em alguma coisa, ele demora"). O cronômetro dos
 * canais mostrou `minhas-demandas` em 5,3 s a cada recarga do painel: as 5 listas do ClickUp
 * buscadas uma depois da outra, de novo a cada clique. Aqui se prova, com o ClickUp falso, que
 * as listas vão juntas, que a recarga usa o que já veio, e que "atualizar" e qualquer escrita no
 * ClickUp buscam de novo. E que a foto já medida não chama o `sips` outra vez.
 */

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');

process.env.CLICKUP_API_KEY = 'falso';
process.env.GERADOR_CLICKUP_LISTAS = JSON.stringify({ 'lista-teste-a': 'Lista A', 'lista-teste-b': 'Lista B' });
const clickup = require('../src/core/clickup.js');
const fotos = require('../src/core/fotos.js');

const LISTAS = Object.keys(clickup.LISTAS_DO_DESIGNER);
let pedidos;
let simultaneos;
let maiorSimultaneo;

/** ClickUp falso: cada pedido demora 30 ms e devolve uma tarefa aberta por lista. */
function clickupFalso() {
  global.fetch = async (url, init) => {
    pedidos.push({ url: String(url), metodo: init?.method || 'GET' });
    simultaneos += 1;
    maiorSimultaneo = Math.max(maiorSimultaneo, simultaneos);
    await new Promise((r) => setTimeout(r, 30));
    simultaneos -= 1;
    let corpo = {};
    if (/\/user$/.test(url)) corpo = { user: { id: 1, username: 'eu' } };
    const lista = /\/list\/([^/]+)\/task/.exec(url)?.[1];
    if (lista) {
      corpo = { tasks: [{ id: `t${lista}`, name: `10/10 (Sex) Estático | Dr. Teste`, status: { status: 'a fazer' }, url: 'x', description: '' }] };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(corpo) };
  };
}

beforeEach(() => {
  pedidos = [];
  simultaneos = 0;
  maiorSimultaneo = 0;
  clickupFalso();
  clickup.esquecerDemandas();
});

const pedidosDeLista = () => pedidos.filter((p) => p.url.includes('/list/')).length;

test('as listas configuradas são buscadas juntas, não uma depois da outra', async () => {
  const r = await clickup.minhasDemandas();
  assert.equal(r.demandas.length, LISTAS.length);
  assert.equal(pedidosDeLista(), LISTAS.length);
  assert.equal(maiorSimultaneo, LISTAS.length, 'as listas deveriam estar no ar ao mesmo tempo');
});

test('recarregar o painel usa o que já veio; cliques juntos dividem a mesma busca', async () => {
  await Promise.all([clickup.minhasDemandas(), clickup.minhasDemandas()]);
  await clickup.minhasDemandas();
  assert.equal(pedidosDeLista(), LISTAS.length);
});

test('"atualizar" (forcar) busca de novo', async () => {
  await clickup.minhasDemandas();
  await clickup.minhasDemandas({ forcar: true });
  assert.equal(pedidosDeLista(), 2 * LISTAS.length);
});

test('escrever no ClickUp (status da tarefa enviada) faz a próxima busca ir ao ClickUp', async () => {
  await clickup.minhasDemandas();
  await clickup.mudarStatus('abc', 'em revisão');
  await clickup.minhasDemandas();
  assert.equal(pedidosDeLista(), 2 * LISTAS.length);
});

test('busca que falhou não fica guardada: o próximo clique tenta de novo', async () => {
  global.fetch = async () => { throw new Error('sem rede'); };
  await assert.rejects(clickup.minhasDemandas(), /sem rede/);
  clickupFalso();
  const r = await clickup.minhasDemandas();
  assert.equal(r.demandas.length, LISTAS.length);
});

test('foto já medida não chama o sips de novo; foto trocada no mesmo caminho é medida de novo', () => {
  const original = childProcess.execFileSync;
  let chamadas = 0;
  let largura = 800;
  childProcess.execFileSync = (...args) => {
    if (args[0] !== '/usr/bin/sips') return original(...args);
    chamadas += 1;
    return `pixelWidth: ${largura}\npixelHeight: 600\n`;
  };
  const arq = path.join(os.tmpdir(), `medidas-${process.pid}.jpg`);
  try {
    fs.writeFileSync(arq, 'a');
    assert.deepEqual(fotos.medidas(arq), { largura: 800, altura: 600 });
    assert.deepEqual(fotos.medidas(arq), { largura: 800, altura: 600 });
    assert.equal(chamadas, 1);

    largura = 1080;
    fs.writeFileSync(arq, 'bb');
    assert.deepEqual(fotos.medidas(arq), { largura: 1080, altura: 600 });
    assert.equal(chamadas, 2);
    assert.equal(fotos.medidas(path.join(os.tmpdir(), 'nao-existe.jpg')), null);
  } finally {
    childProcess.execFileSync = original;
    fs.rmSync(arq, { force: true });
  }
});
