'use strict';

/**
 * Onde moram os dados: na pasta do usuário, ao lado da base, nunca dentro da pasta do código (o
 * `npm test` e o git não encostam em logo, foto e peça de cliente). GERADOR_RAIZ_DADOS troca tudo; os
 * redirecionamentos dos testes continuam.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

const pastas = require('../src/core/pastas.js');
const raizDoProjeto = path.join(__dirname, '..');

test('sem nada dito, é a pasta do usuário (a da base), nunca a do código', () => {
  const antes = { ...process.env };
  for (const k of ['GERADOR_RAIZ_DADOS', 'GERADOR_SAIDA', 'GERADOR_TEMPLATES', 'GERADOR_BASE']) delete process.env[k];
  try {
    const usuario = process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Biel')
      : path.join(os.homedir(), 'Library', 'Application Support', 'Biel');
    assert.equal(pastas.dados('fotos'), path.join(usuario, 'dados', 'fotos'));
    assert.equal(pastas.saida(), path.join(usuario, 'saida'));
    assert.equal(pastas.templates('capa'), path.join(usuario, 'templates', 'capa'));
    assert.ok(!pastas.dados().startsWith(raizDoProjeto), 'os dados não podem ficar na pasta do código');
    assert.equal(pastas.modelosDeFabrica(), path.join(raizDoProjeto, 'templates'));
  } finally { Object.assign(process.env, antes); }
});

test('com só a base escolhida (os testes), os dados ficam ao lado dela', () => {
  const antes = { ...process.env };
  for (const k of ['GERADOR_RAIZ_DADOS', 'GERADOR_SAIDA', 'GERADOR_TEMPLATES']) delete process.env[k];
  process.env.GERADOR_BASE = path.join(os.tmpdir(), 'x', 'base.db');
  try {
    assert.equal(pastas.dados(), path.join(os.tmpdir(), 'x', 'dados'));
  } finally { Object.assign(process.env, antes); }
});

test('no PC, tudo vai para a raiz que o app escolher; os redirecionamentos de teste vencem', () => {
  const antes = { ...process.env };
  process.env.GERADOR_RAIZ_DADOS = '/pc/Biel';
  delete process.env.GERADOR_SAIDA; delete process.env.GERADOR_TEMPLATES;
  try {
    assert.equal(pastas.dados('fontes'), path.join('/pc/Biel', 'dados', 'fontes'));
    assert.equal(pastas.saida('a.png'), path.join('/pc/Biel', 'saida', 'a.png'));
    assert.equal(pastas.templates(), path.join('/pc/Biel', 'templates'));
    process.env.GERADOR_SAIDA = '/tmp/teste-saida';
    assert.equal(pastas.saida(), '/tmp/teste-saida');
  } finally {
    for (const k of ['GERADOR_RAIZ_DADOS', 'GERADOR_SAIDA', 'GERADOR_TEMPLATES']) delete process.env[k];
    Object.assign(process.env, antes);
  }
});
