'use strict';

/**
 * Várias fotos de uma vez no acervo (30/09/2026, "upar as fotos em lote … hoje faço 1 por 1"): a
 * mesma foto não entra duas vezes, e duas fotos diferentes com o mesmo nome não se sobrescrevem.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'acervo-lote-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
const base = require('../src/core/store/base.js');
const fotos = require('../src/core/fotos.js');

base.executar("INSERT INTO cliente (slug, nome) VALUES ('drlote', 'Dr. Lote')");
const CLI = base.consultarUm("SELECT id FROM cliente WHERE slug = 'drlote'").id;
const arquivo = (pasta, nome, conteudo) => {
  fs.mkdirSync(path.join(TMP, pasta), { recursive: true });
  const p = path.join(TMP, pasta, nome);
  fs.writeFileSync(p, conteudo);
  return p;
};
const doAcervo = () => base.consultar('SELECT arquivo_path, tipo FROM foto WHERE cliente_id = ? ORDER BY id', CLI);

test('guarda todas de uma vez, com o tipo escolhido', () => {
  const r = fotos.adicionarVariasAoAcervo('drlote', CLI, [arquivo('a', 'retrato-1.jpg', 'foto 1'), arquivo('a', 'retrato-2.png', 'foto 2')], { tipo: 'retrato' });
  assert.equal(r.guardadas.length, 2);
  assert.deepEqual(doAcervo().map((f) => [path.basename(f.arquivo_path), f.tipo]), [['retrato-1.jpg', 'retrato'], ['retrato-2.png', 'retrato']]);
});

test('a mesma foto de novo não entra duas vezes', () => {
  const r = fotos.adicionarVariasAoAcervo('drlote', CLI, [path.join(TMP, 'a', 'retrato-1.jpg')]);
  assert.equal(r.guardadas.length, 0);
  assert.equal(r.repetidas.length, 1);
  assert.equal(doAcervo().length, 2);
});

test('outra foto com o mesmo nome ganha "-2" e não apaga a que estava', () => {
  const r = fotos.adicionarVariasAoAcervo('drlote', CLI, [arquivo('b', 'retrato-1.jpg', 'OUTRA foto')]);
  assert.equal(r.guardadas.length, 1);
  assert.equal(path.basename(r.guardadas[0].caminho), 'retrato-1-2.jpg');
  assert.equal(fs.readFileSync(path.join(fotos.pastaDoCliente('drlote'), 'retrato-1.jpg'), 'utf8'), 'foto 1', 'a primeira continua');
});

test('o que não é foto, ou não existe, fica de fora sem parar as outras', () => {
  const r = fotos.adicionarVariasAoAcervo('drlote', CLI, [arquivo('c', 'leia-me.txt', 'x'), path.join(TMP, 'nao-existe.jpg'), arquivo('c', 'boa.webp', 'foto boa')]);
  assert.equal(r.guardadas.length, 1);
  assert.deepEqual(r.puladas.map((p) => path.basename(p.arquivo)), ['leia-me.txt', 'nao-existe.jpg']);
});
