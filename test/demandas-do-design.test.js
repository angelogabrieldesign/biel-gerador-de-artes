'use strict';

/**
 * As demandas do app-design (Epic 010, Story 10.5, 23/10/2026): o contrato, a lista do espaço e a demanda
 * inteira no formato do `clickup.lerDemanda`. O Drive é falso (arquivos locais); base e dados isolados.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'demandas-design-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');

const base = require('../src/core/store/base.js');
const espacos = require('../src/core/espacos.js');
const dd = require('../src/core/demandas-do-design.js');

base.abrir();
espacos.criar('loja', { cor: '#0066ff' });
base.executar("INSERT INTO cliente (slug, nome, ativo, espaco) VALUES ('tresd', 'loja', 1, 'loja')");
const PASTA = 'PASTAdasDEMANDAS1234567890';
const FOTO = '1Exemplo1b28804500000000000000000';

// o "Drive": uma pasta local com os arquivos, e o modifiedTime que o teste muda
const DRIVE = path.join(TMP, 'drive');
fs.mkdirSync(DRIVE);
const escrever = (nome, obj, quando = '2026-10-23T10:00:00.000Z') => {
  fs.writeFileSync(path.join(DRIVE, nome), typeof obj === 'string' ? obj : JSON.stringify(obj));
  fs.writeFileSync(path.join(DRIVE, `${nome}.quando`), quando);
};
const baixados = [];
const deps = {
  listarPasta: (id) => {
    assert.equal(id, PASTA);
    return fs.readdirSync(DRIVE).filter((n) => !n.endsWith('.quando')).map((n) => ({ id: `id-${n}`, name: n, mimeType: 'application/json', modifiedTime: fs.readFileSync(path.join(DRIVE, `${n}.quando`), 'utf8') }));
  },
  baixarArquivo: (id, destino) => { baixados.push(id); fs.copyFileSync(path.join(DRIVE, id.slice(3)), destino); return destino; },
};
const demanda = (extra) => ({ contrato: 'biel-demanda', versao: 1, cliente: 'tresd', clienteNome: 'loja', status: 'a fazer', ...extra });

test('o contrato: o que é recusado, com a frase do porquê', () => {
  assert.throws(() => dd.validar({ contrato: 'outro', versao: 1 }), /biel-demanda/);
  assert.throws(() => dd.validar(demanda({ versao: 2, id: 'a', tipo: 'capa' })), /versão 2/);
  assert.throws(() => dd.validar(demanda({ id: 'a b', tipo: 'capa' })), /id inválido/);
  assert.throws(() => dd.validar(demanda({ id: 'a', tipo: 'reels' })), /tipo "reels"/);
  assert.throws(() => dd.validar(demanda({ id: 'a', tipo: 'capa', data: '23/10' })), /AAAA-MM-DD/);
  assert.throws(() => dd.validar(demanda({ id: 'a', tipo: 'carrossel' })), /sem "cards"/);
});

test('sem pasta configurada: a frase diz onde configurar', async () => {
  await assert.rejects(dd.listar('loja', deps), /Editar espaços/);
  assert.throws(() => espacos.configurar('principal', { demandas: PASTA }), /ClickUp/);
  espacos.configurar('loja', { demandas: `https://drive.google.com/drive/folders/${PASTA}` });
  assert.equal(espacos.porSlug('loja').demandas.pasta, PASTA);
});

test('a lista: só as abertas, por data, e o arquivo quebrado vira aviso', async () => {
  escrever('car1.json', demanda({ id: 'car1', tipo: 'carrossel', data: '2026-10-28', titulo: '3 erros', cards: [{ texto: 'Três erros de modelagem', foto: `https://drive.google.com/file/d/${FOTO}/view` }, { texto: 'Erro 1', soTexto: true }] }));
  escrever('est1.json', demanda({ id: 'est1', tipo: 'estatico', data: '2026-10-25', texto: 'Impressão em resina' }));
  escrever('feita.json', demanda({ id: 'feita', tipo: 'capa', status: 'feita' }));
  escrever('quebrado.json', '{ não é json');
  escrever('notas.txt', 'fora');
  const r = await dd.listar('loja', deps);
  assert.deepEqual(r.demandas.map((d) => [d.id, d.dataPostagem, d.tipo, d.cliente]), [
    ['ad:loja:est1', '2026-10-25', 'estatico', 'loja'],
    ['ad:loja:car1', '2026-10-28', 'carrossel', 'loja'],
  ]);
  assert.equal(r.demandas[1].titulo, 'Três erros de modelagem', 'o carrossel mostra o 1º card');
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /^quebrado\.json:/);
});

test('o cache: o JSON só desce de novo quando o app-design o reescreve', async () => {
  baixados.length = 0;
  await dd.listar('loja', deps);
  assert.deepEqual(baixados, [], 'nada mudou na pasta: nada desce');
  escrever('est1.json', demanda({ id: 'est1', tipo: 'estatico', data: '2026-10-26', texto: 'Impressão em resina' }), '2026-10-23T11:00:00.000Z');
  baixados.length = 0;
  const r = await dd.listar('loja', deps);
  assert.ok(baixados.includes('id-est1.json'));
  assert.equal(r.demandas.find((d) => d.id === 'ad:loja:est1').dataPostagem, '2026-10-26');
});

test('a demanda inteira no formato do ClickUp, e o clickup.lerDemanda desvia para cá', async () => {
  const d = await dd.lerDemanda('ad:loja:car1', deps);
  assert.equal(d.origem, 'app-design');
  assert.equal(d.url, null);
  assert.deepEqual(d.quadros, ['Três erros de modelagem', 'Erro 1']);
  assert.deepEqual(d.fotosDosQuadros, [FOTO, null]);
  assert.deepEqual(d.quadrosSoTexto, [false, true]);
  assert.equal(d.cliente, 'loja');
  assert.equal(require('../src/core/material.js').clienteDaDemanda(d)?.slug, 'tresd', 'o cliente casa pelo nome do cadastro');
  await assert.rejects(dd.lerDemanda('ad:loja:sumiu', deps), /não está mais na pasta/);
  assert.equal(dd.lerId('12345abc'), null, 'id do ClickUp não é do app-design');
  // o desvio: o Drive "de verdade" trocado pelo falso
  const drive = require('../src/core/drive.js');
  const antes = { l: drive.listarPasta, b: drive.baixarArquivo };
  // Google por espaço (26/10/2026): a pasta das demandas é lida pela conta Google DO ESPAÇO
  const contas = new Set();
  drive.listarPasta = (id) => { contas.add(drive.contaAgora()); return deps.listarPasta(id); };
  drive.baixarArquivo = (...a) => { contas.add(drive.contaAgora()); return deps.baixarArquivo(...a); };
  try {
    const e = await require('../src/core/clickup.js').lerDemanda('ad:loja:est1');
    assert.equal(e.titulo, 'Impressão em resina');
    assert.equal(e.tipo, 'estatico');
    await dd.listar('loja');
    assert.deepEqual([...contas], ['loja'], 'pela conta do espaço, não a do espaço principal');
  } finally {
    drive.listarPasta = antes.l;
    drive.baixarArquivo = antes.b;
  }
});
