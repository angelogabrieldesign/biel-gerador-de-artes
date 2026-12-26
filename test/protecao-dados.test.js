'use strict';

/**
 * Proteção de dados: o que é de cliente nunca entra no git, e o código não leva dado de ninguém.
 *
 * 1. Arquivos-isca nos lugares onde dado de verdade costuma parar (base, peças geradas, fontes da
 *    marca, chaves). O git tem de ignorar todos.
 * 2. Os arquivos do repositório não podem ter e-mail fora de exemplo.com, caminho de máquina
 *    (/Users/…, C:\Users\…) nem cara de chave de API.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const semGit = fs.existsSync(path.join(RAIZ, '.git')) ? false : 'esta pasta não é um repositório git';
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8' });

const ISCAS = [
  'dados/base.db',
  'base.db',
  'saida/padaria-aurora-tpl-capa-02-2026-12-24.png',
  'brands/cliente-de-verdade/design-analysis.yaml',
  'fontes/FonteDaMarca-Bold.otf',
  'qualquer/FonteDaMarca.ttf',
  'qualquer/FonteDaMarca.woff2',
  '.env',
  'google-cliente.json',
  'sincronia.json',
  'src/ui/render/vendor/remover-fundo.js',
];

// Só pergunta ao git (`check-ignore --no-index`): o teste não grava nem apaga NADA. Estas pastas são as
// do app quando ele roda pelo código; uma versão anterior criava iscas e apagava as pastas no fim, e
// teria levado os logos, as fotos e as artes de quem usa (achado do @qa, 25/12/2026).
test('o git ignora todo arquivo-isca de dado de cliente (sem gravar nem apagar nada)', { skip: semGit }, () => {
  const naoIgnorados = ISCAS.filter((rel) => {
    try { execFileSync('git', ['check-ignore', '-q', '--no-index', rel], { cwd: RAIZ }); return false; } catch { return true; }
  });
  assert.deepEqual(naoIgnorados, [], 'estes caminhos entrariam no git');
});

test('nenhum arquivo do repositório leva e-mail, caminho de máquina ou chave', { skip: semGit }, () => {
  const arquivos = git('ls-files', '-z').split('\0').filter((f) => f && !/\.(png|icns|ico|woff2?|ttf|otf)$/i.test(f));
  const achados = [];
  for (const f of arquivos) {
    const t = fs.readFileSync(path.join(RAIZ, f), 'utf8');
    for (const m of t.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g)) {
      if (!/@(exemplo\.com|teste|users\.noreply\.github\.com)$/i.test(m[0]) && !/^git@github\.com$/.test(m[0])) achados.push(`${f}: e-mail ${m[0]}`);
    }
    if (/\/Users\/[a-z]|C:\\Users\\[A-Za-z]/.test(t)) achados.push(`${f}: caminho de máquina`);
    if (/\bpk_[0-9]{4,}_[A-Z0-9]{20,}|\bAIza[0-9A-Za-z_-]{30,}|\bsk-[A-Za-z0-9]{30,}|\bfigd_[A-Za-z0-9_-]{35,}/.test(t)) achados.push(`${f}: cara de chave`);
    // ids que só existem numa conta de verdade: os do repositório são inventados e se anunciam
    for (const m of t.matchAll(/(?:file\/d\/|folders\/|open\?id=|fileId[^\n]{0,8}['"])(1(?:[A-Za-z0-9-]|\\{0,2}_){30,44})/g)) {
      if (!/^1Exemplo/.test(m[1]) && !/^1abcABC/.test(m[1])) achados.push(`${f}: id de arquivo do Drive ${m[1].slice(0, 6)}…`);
    }
    // Drive compartilhado: começa com 0A e aparece solto, fora de link (um de verdade passou por aqui, 26/12/2026)
    for (const m of t.matchAll(/(?<![\w-])0A[\w-]{15,20}(?![\w-])/g)) achados.push(`${f}: id de Drive compartilhado ${m[0].slice(0, 4)}…`);
    // id de pasta ou arquivo do Drive solto, fora de link
    for (const m of t.matchAll(/['"`](1[\w-]{32,43})['"`]/g)) {
      if (!/^1Exemplo/.test(m[1]) && !/^1abc/.test(m[1])) achados.push(`${f}: id do Drive solto ${m[1].slice(0, 6)}…`);
    }
    for (const m of t.matchAll(/figma\.com\/(?:design|file)\/([A-Za-z0-9]{22})/g)) {
      if (!/^(EXEMPLO|ABCDEFGHIJ|ZZZZZZZZZZ)/.test(m[1])) achados.push(`${f}: chave de arquivo do Figma ${m[1].slice(0, 6)}…`);
    }
    if (/figma\.com\/[^\s"')]*[?&]t=[A-Za-z0-9]{10,}/.test(t)) achados.push(`${f}: link de compartilhamento do Figma (t=)`);
    for (const m of t.matchAll(/(?<![A-Za-z0-9])(86[a-z0-9]{7}|17tw[a-z0-9]{7})(?![A-Za-z0-9])/g)) {
      if (!/exmp|exemp/.test(m[1])) achados.push(`${f}: id de tarefa do ClickUp ${m[1]}`);
    }
    for (const m of t.matchAll(/@(dou?tor[a-z0-9._]*|dra?[._][a-z0-9._]{3,}|dra?[a-z]{4,}[a-z0-9._]*)/gi)) {
      if (!/fulan|teste|exemplo|elemento|exemplo|handle/i.test(m[1])) achados.push(`${f}: @ de pessoa ${m[0].slice(0, 5)}…`);
    }
  }
  assert.deepEqual(achados, []);
});
