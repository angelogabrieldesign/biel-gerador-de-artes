'use strict';

/**
 * Duas correções (31/12/2026): o texto que vem de fora (demanda, cliente, modelo, erro) entra na tela como
 * texto, nunca como HTML; e a arte de uma demanda do app de Design leva a demanda no nome do arquivo.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('nome, título, situação e erro nunca entram crus logo depois de uma tag', () => {
  const cru = /<(?:h3|b|i|small|option|div)\b[^>`]*>[^<`$]*\$\{(?!escapar)[\w.?]*\.(?:nome|titulo|status|message|erro|conta|texto)\}/g;
  // o nome da cor vem do Figma e do arquivo da marca
  assert.ok(!/data-grupo="cores" data-chave="\$\{chave\}/.test(ler('src/ui/render/painel.js')));
  for (const f of ['app.js', 'editor.js', 'painel.js']) {
    assert.deepEqual(ler(`src/ui/render/${f}`).match(cru) || [], [], f);
    // o título inteiro, o aviso e a mensagem de erro, que o @qa achou crus (31/12/2026)
    assert.deepEqual(ler(`src/ui/render/${f}`).match(/<h3>\$\{titulo\}|px">\$\{a\}<|(?:avisoEmFolha|aviso)\((?:e\.message|`[^`]*\$\{(?:e\.message|familia)\})/g) || [], [], f);
  }
});

test('duas demandas do app de Design, no mesmo modelo e dia, são dois arquivos', () => {
  const { nomeDaTarefa } = require('../src/core/pastas.js');
  assert.notEqual(nomeDaTarefa('ad:loja:post-1'), nomeDaTarefa('ad:loja:post-2'));
  assert.equal(nomeDaTarefa('ad:loja:post-1'), 'ad-loja-post-1', 'o Windows não aceita ":"');
  assert.equal(nomeDaTarefa('86exmp001'), '86exmp001', 'a do ClickUp não muda');
  // o estúdio (peça única e carrossel) e o lote usam o mesmo nome
  assert.equal(ler('src/ui/main.js').split('.nomeDaTarefa(tarefa)').length - 1, 2);
  assert.ok(ler('src/core/lote-envio.js').includes('.nomeDaTarefa(dem.tarefa)'));
});
