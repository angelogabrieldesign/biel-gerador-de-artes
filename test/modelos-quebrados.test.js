'use strict';

/**
 * Um modelo com problema não derruba o catálogo (28/09/2026). No PC, um erro na leitura dos modelos
 * matava a abertura antes da janela: o Biel ficava vivo sem janela, e o botão do app de design
 * "só dava a mensagem de abrindo o gerador e nada mais". Agora o quebrado é pulado e anotado.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-quebrados-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
const modelos = require('../src/core/modelos.js');

test('pasta de modelos que ainda não existe: catálogo vazio, sem erro', () => {
  assert.deepEqual(modelos.lerDaPasta(), []);
});

test('HTML-base que não veio e JSON pela metade são pulados; o resto carrega', () => {
  require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
  const bons = modelos.lerDaPasta().length;
  fs.writeFileSync(path.join(process.env.GERADOR_TEMPLATES, 'capa', 'tpl-capa-99.json'), JSON.stringify({ codigo: 'tpl-capa-99', nome: 'Sem desenho', tipo: 'capa', base: 'tpl-capa-que-nao-veio', largura: 1080, altura: 1920, slots: [] }));
  fs.writeFileSync(path.join(process.env.GERADOR_TEMPLATES, 'estatico', 'tpl-card-98.json'), '{"codigo": "tpl-card-98", "nome": "pela met');
  const lidos = modelos.lerDaPasta();
  assert.equal(lidos.length, bons, 'os bons continuam todos');
  assert.deepEqual(modelos.problemas().map((p) => p.arquivo).sort(), ['capa/tpl-capa-99.json', 'estatico/tpl-card-98.json']);
  assert.match(modelos.problemas().find((p) => p.arquivo === 'capa/tpl-capa-99.json').motivo, /tpl-capa-que-nao-veio\.html, que não existe/);
  assert.doesNotThrow(() => modelos.sincronizar(), 'o catálogo sincroniza mesmo com os quebrados');
});
