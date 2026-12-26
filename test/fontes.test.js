'use strict';

/**
 * Peso da fonte por texto (25/09/2026). Ele reclamou que "todas as fontes estão vindo em bold"
 * e pediu "regular, light, bold". Aqui se prova: a regra do peso que a peça escolhe; o peso
 * EXTRA (baixado do Google) que só entra na peça que o pede; e a busca no Google Fonts com um
 * Google falso — família que não está lá (a Aeonik, comprada) não é tocada.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_TESTE = path.join(os.tmpdir(), `gerador-fontes-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;
const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'gerador-fontes-'));

const base = require('../src/core/store/base.js');
const render = require('../src/core/render.js');
const fontes = require('../src/core/fontes.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
  fs.rmSync(PASTA, { recursive: true, force: true });
});

// Cliente com a "Testa" em 400 (cadastrada) e 300 (extra, baixada).
const arq = (nome) => { const p = path.join(PASTA, nome); fs.writeFileSync(p, `fonte ${nome}`); return p; };
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('fon', 'Dr. Fonte', 1)");
const cliente = base.consultarUm("SELECT id FROM cliente WHERE slug = 'fon'");
base.executar("INSERT INTO fonte (familia, peso, arquivo_path, entrega) VALUES ('Testa', 400, ?, 'sistema')", arq('t400.ttf'));
base.executar("INSERT INTO fonte (familia, peso, arquivo_path, entrega, licenca, licenca_nota) VALUES ('Testa', 300, ?, 'sistema', 'google_fonts', 'extra')", arq('t300.ttf'));
const f400 = base.consultarUm("SELECT id FROM fonte WHERE familia = 'Testa' AND peso = 400");
base.executar("INSERT INTO cliente_fonte (cliente_id, papel, fonte_id) VALUES (?, 'headline', ?)", cliente.id, f400.id);

test('cssDosPesos: uma regra por texto, só pesos do CSS, nada quando não há escolha', () => {
  assert.equal(render.cssDosPesos(null), '');
  assert.equal(render.cssDosPesos({}), '');
  assert.equal(
    render.cssDosPesos({ texto: 300, apoio: '700', ruim: 250, alto: 1000, 'a"b': 400 }),
    '[data-slot="texto"] { font-weight: 300 !important; }\n[data-slot="apoio"] { font-weight: 700 !important; }',
  );
});

test('peso extra só é embutido na peça que o pede', () => {
  const b64 = (nome) => Buffer.from(`fonte ${nome}`).toString('base64');
  const sem = render.fontesEmbutidas(cliente.id).css;
  assert.ok(sem.includes(b64('t400.ttf')));
  assert.ok(!sem.includes(b64('t300.ttf')), 'o 300 extra não deveria entrar sem pedido');
  const com = render.fontesEmbutidas(cliente.id, { pesos: { texto: 300 } }).css;
  assert.ok(com.includes(b64('t300.ttf')));
});

/** Google falso: `familias` diz que pesos cada família tem; peso que falta volta 400. */
function googleFalso(familias, pedidos = []) {
  return async (url) => {
    pedidos.push(url);
    const css = /css2\?family=([^:]+):wght@(\d+)/.exec(url);
    if (css) {
      const familia = decodeURIComponent(css[1].replace(/\+/g, ' '));
      const peso = Number(css[2]);
      if (!(familias[familia] || []).includes(peso)) return { ok: false, status: 400, text: async () => '' };
      return { ok: true, status: 200, text: async () => `@font-face { font-family: '${familia}'; src: url(https://g.test/${familia}-${peso}.ttf) format('truetype'); }` };
    }
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(`ttf ${url}`) };
  };
}

test('pesosNoGoogle: só os que existem; família fora do Google devolve nada', async () => {
  const buscar = googleFalso({ Testa: [300, 400, 700] });
  assert.deepEqual((await fontes.pesosNoGoogle('Testa', { buscar })).map((x) => x.peso), [300, 400, 700]);
  assert.deepEqual(await fontes.pesosNoGoogle('Aeonik', { buscar }), []);
});

test('baixarPesos: baixa só o que falta, marca como extra, e recusa fonte que não é do Google', async () => {
  const pasta = path.join(PASTA, 'baixadas');
  const pedidos = [];
  const buscar = googleFalso({ Testa: [300, 400, 700] }, pedidos);
  const novos = await fontes.baixarPesos('Testa', { buscar, pasta });
  // 400 tem arquivo; 300 já tinha arquivo (extra) — só o 700 é novo.
  assert.deepEqual(novos, [700]);
  assert.ok(fs.existsSync(path.join(pasta, 'Testa-700.ttf')));
  assert.ok(!pedidos.some((u) => u.endsWith('Testa-400.ttf')), 'não baixa de novo o que já tem arquivo');
  const f700 = base.consultarUm("SELECT entrega, licenca, licenca_nota FROM fonte WHERE familia = 'Testa' AND peso = 700");
  assert.deepEqual({ ...f700 }, { entrega: 'sistema', licenca: 'google_fonts', licenca_nota: 'extra' });
  await assert.rejects(fontes.baixarPesos('Aeonik', { buscar, pasta }), /não está no Google Fonts/);
});

// Epic 005 (26/09/2026): fonte instalada fora da pasta de dados não viaja para o PC.
test('trazerParaDados: copia a fonte de fora para a pasta de dados e aponta a base para ela', () => {
  const fora = path.join(PASTA, 'fora');
  fs.mkdirSync(fora, { recursive: true });
  const instalada = path.join(fora, 'Testa-Instalada.ttf');
  fs.writeFileSync(instalada, 'bytes da fonte instalada');
  base.executar("INSERT INTO fonte (familia, peso, arquivo_path, entrega) VALUES ('Fora', 500, ?, 'sistema')", instalada);
  const pasta = path.join(PASTA, 'dados-fontes');
  const trazidas = fontes.trazerParaDados({ pasta });
  assert.ok(trazidas.includes('Fora 500'), trazidas.join(', '));
  const agora = base.consultarUm("SELECT arquivo_path FROM fonte WHERE familia = 'Fora'").arquivo_path;
  assert.equal(agora, path.join(pasta, 'Testa-Instalada.ttf'));
  assert.equal(fs.readFileSync(agora, 'utf8'), 'bytes da fonte instalada');
  assert.ok(fs.existsSync(instalada), 'a instalada continua onde está');
  assert.deepEqual(fontes.trazerParaDados({ pasta }), [], 'na segunda vez, nada a trazer');
});
