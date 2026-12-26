'use strict';

/**
 * Enviar um carrossel manda TODOS os quadros (29/09/2026, relato dele: "enviei para o drive o
 * carrossel, e só foi enviado o último card"). Gerado de novo no mesmo dia: a versão mais nova de
 * cada quadro, sem duplicar.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'enviar-carrossel-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const pecas = require('../src/core/pecas.js');

test('um quadro do carrossel leva o carrossel inteiro, com a versão mais nova de cada quadro', () => {
  modelos.sincronizar();
  base.executar("INSERT INTO cliente (slug, nome) VALUES ('drteste', 'Dr Teste')");
  const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'drteste'").id;
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-carrossel-01'").id;
  const nova = (quadro, arquivo) => pecas.registrar({ clienteId: cli, templateId: tpl, tipo: 'carrossel', arquivo, valores: {}, grupo: 'g-1', quadro });
  nova(1, 'a1.png'); nova(2, 'a2.png'); nova(3, 'a3.png');
  // gerado de novo no mesmo dia (mesmo grupo): os três de novo
  nova(1, 'b1.png'); nova(2, 'b2.png'); const ultimo = nova(3, 'b3.png');
  const lote = pecas.paraEnviar(ultimo);
  assert.deepEqual(lote.map((p) => [p.quadro, p.arquivo_path]), [[1, 'b1.png'], [2, 'b2.png'], [3, 'b3.png']]);
  // peça única: só ela
  const capa = pecas.registrar({ clienteId: cli, templateId: tpl, tipo: 'capa', arquivo: 'c.png', valores: {} });
  assert.deepEqual(pecas.paraEnviar(capa).map((p) => p.arquivo_path), ['c.png']);
});

test('só os cards escolhidos sobem — a alteração do 3 e do 5 não reenvia o resto (08/10/2026)', () => {
  const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'drteste'").id;
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-carrossel-01'").id;
  const nova = (quadro, arquivo) => pecas.registrar({ clienteId: cli, templateId: tpl, tipo: 'carrossel', arquivo, valores: {}, grupo: 'g-2', quadro });
  for (let q = 1; q <= 5; q++) nova(q, `v1-${q}.png`);
  let ultimo;
  for (let q = 1; q <= 5; q++) ultimo = nova(q, `v2-${q}.png`); // gerado de novo depois da alteração
  assert.deepEqual(pecas.paraEnviar(ultimo, [3, 5]).map((p) => [p.quadro, p.arquivo_path]), [[3, 'v2-3.png'], [5, 'v2-5.png']]);
  // a ordem em que ele marcou não importa, e número vindo como texto vale
  assert.deepEqual(pecas.paraEnviar(ultimo, ['5', 3]).map((p) => p.quadro), [3, 5]);
  // nada marcado = todos, o envio de sempre
  assert.equal(pecas.paraEnviar(ultimo, []).length, 5);
  assert.equal(pecas.paraEnviar(ultimo, null).length, 5);
  // card que não existe não inventa arquivo
  assert.deepEqual(pecas.paraEnviar(ultimo, [9]), []);
});

test('o comentário da alteração diz quais cards foram trocados', () => {
  const clickup = require('../src/core/clickup.js');
  const copy = { nome: 'Fulana' };
  assert.match(clickup.textoDoCiclo({ pasta: 'L', cards: [3, 5], copy }), /^🎨 Alteração no Drive — cards 3 e 5 substituídos\n📁 L\nFulana, pode revisar!$/);
  assert.match(clickup.textoDoCiclo({ pasta: 'L', cards: [2, 3, 5], copy }), /cards 2, 3 e 5 substituídos/);
  assert.match(clickup.textoDoCiclo({ pasta: 'L', cards: [4], copy }), /card 4 substituído\n/);
  // envio inteiro: o texto de sempre
  assert.match(clickup.textoDoCiclo({ pasta: 'L', arquivos: 7, copy }), /^🎨 Arte no Drive — 7 arquivo\(s\)/);
});

test('carrossel gerado de novo com MENOS cards: os da geração velha não sobem (08/10/2026, QA)', () => {
  const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'drteste'").id;
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-carrossel-01'").id;
  const nova = (quadro, arquivo) => pecas.registrar({ clienteId: cli, templateId: tpl, tipo: 'carrossel', arquivo, valores: {}, grupo: 'g-3', quadro });
  for (let q = 1; q <= 7; q++) nova(q, `sete-${q}.png`);
  let ultimo;
  for (let q = 1; q <= 5; q++) ultimo = nova(q, `cinco-${q}.png`); // tirou 2 cards e gerou de novo
  assert.deepEqual(pecas.paraEnviar(ultimo).map((p) => p.arquivo_path), ['cinco-1.png', 'cinco-2.png', 'cinco-3.png', 'cinco-4.png', 'cinco-5.png']);
  // e o card escolhido que não existe mais nesta geração não ressuscita o antigo
  assert.deepEqual(pecas.paraEnviar(ultimo, [6, 7]), []);
});
