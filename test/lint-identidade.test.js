'use strict';

/**
 * O verificador de identidade (10/11/2026, pedido dele via central: "identidade é dado, não código"). Cor e fonte
 * escritas no modelo, no lugar da identidade do cliente, são recusadas; a exceção vem sempre com o motivo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lint = require('../src/core/lint-identidade.js');

test('HTML: hex fora de var() e fonte escrita são recusados; dentro de var(), em comentário ou com identidade-ok passam', () => {
  const html = [
    '.a { color: #ff0000; }',
    '.b { color: var(--accent, #ff0000); }',
    '.c { font-family: "Montserrat", sans-serif; }',
    '.d { font-family: var(--headline-font), sans-serif; }',
    '/* a caixa do destaque #095C72 */',
    '.e { background: color-mix(in srgb, #000 40%, transparent); } /* identidade-ok: véu neutro */',
    '<path fill="#1D9BF0"/> <!-- identidade-ok: selo -->',
    '/* começa',
    '   #abcdef no meio do comentário',
    '   termina */ .f { color: #123456; }',
  ].join('\n');
  const r = lint.achadosDoHtml(html, 'x.html');
  assert.deepEqual(r.map((a) => `${a.linha}:${a.tipo}:${a.valor}`), ['1:cor:#ff0000', '3:fonte:"Montserrat", sans-serif', '10:cor:#123456']);
});

test('identidade-ok sem motivo não vale', () => {
  assert.equal(lint.achadosDoHtml('.a { color: #fff; } /* identidade-ok: */').length, 1);
});

test('JSON: cor hex pura e família fixa são recusadas; token|#hex (a da marca com reserva) passa', () => {
  const json = { elementos: [{ tipo: 'texto', cor: 'text_primary|#ffffff', familiaFigma: 'Inter' }, { tipo: 'retangulo', fundo: { tipo: 'cor', cor: '#bc1160' } }, { tipo: 'texto', familia: 'Times New Roman' }], figma: { url: 'https://figma/#abc' } };
  const r = lint.achadosDoJson(json, 'm.json');
  assert.deepEqual(r.map((a) => `${a.onde}:${a.valor}`), ['.elementos[1].fundo.cor:#bc1160', '.elementos[2].familia:Times New Roman']);
});

test('JSON: o modelo fixo de propósito (identidadeFixa com motivo) passa inteiro; sem motivo, não', () => {
  const json = { elementos: [{ cor: '#bc1160' }] };
  assert.equal(lint.achadosDoJson({ ...json, identidadeFixa: { motivo: 'cores fixas do Figma' } }).length, 0);
  assert.equal(lint.achadosDoJson({ ...json, identidadeFixa: { motivo: ' ' } }).length, 1);
});

test('o motivo da importação: só quando ele escolheu fixas', () => {
  assert.equal(lint.motivoDaImportacao({ cores: 'cliente', fontes: 'cliente' }), null);
  assert.match(lint.motivoDaImportacao({ cores: 'fixas', fontes: 'cliente' }), /cores fixas/);
  assert.match(lint.motivoDaImportacao({ cores: 'fixas', fontes: 'fixas' }), /cores e fontes fixas/);
});

test('os modelos VERSIONADOS passam no verificador (a versão do git, não o que ele mexe no app)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-identidade-'));
  try {
    require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(tmp);
    // o que está no índice (o próximo commit): o teste também protege o que vai subir
    const raiz = path.join(__dirname, '..');
    for (const rel of execFileSync('git', ['ls-files', 'templates/capa', 'templates/carrossel', 'templates/estatico'], { cwd: raiz, encoding: 'utf8' }).split('\n').filter(Boolean)) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel.replace(/^templates\//, ''))), { recursive: true });
      fs.writeFileSync(path.join(tmp, rel.replace(/^templates\//, '')), execFileSync('git', ['show', `:${rel}`], { cwd: raiz }));
    }
    const r = lint.verificarPasta(tmp);
    assert.deepEqual(r, [], r.map((a) => `${a.arquivo}${a.linha ? `:${a.linha}` : a.onde} ${a.valor}`).join('\n'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
