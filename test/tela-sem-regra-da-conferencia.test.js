'use strict';

/**
 * A tela não tem cópia da regra da conferência (Story 9.3b, AC 1, 20/10/2026).
 *
 * Até a 9.3b o estúdio (`conferirPeca`, app.js) tinha as regras sem DOM escritas à mão, iguais às do
 * núcleo (`conferirEstado`, src/core/conferencia.js): mexer numa e esquecer a outra fazia o lote e o
 * estúdio conferirem diferente, sem nenhum teste reprovar. Agora `conferirPeca` só mede o DOM (o texto
 * que sobra e a fonte que não carregou) e chama o núcleo. Este teste lê app.js e reprova se a regra
 * voltar a ser escrita nele — no molde de test/tela-sem-regra-do-modelo.test.js.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '../src/ui/render/app.js'), 'utf8');
const semComentario = (fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1');
const CODIGO = semComentario(APP);

// os ingredientes da regra (as frases e os limiares da 8.10) — nenhum pode estar escrito em app.js
const COPIAS = [
  ['o limiar da foto borrada (1,5×)', /escala\s*>=\s*1\.5/],
  ['o limiar da foto ampliada (1,05×)', /escala\s*>\s*1\.05/],
  ['a frase da foto borrada', /vai sair borrada/],
  ['a frase da foto ampliada', /está ampliada/],
  ['a frase do card sem foto', /sem foto escolhida/],
  ['a frase da cor fora da paleta', /não é da paleta da marca/],
  ['a frase do texto que sobra', /passou da caixa ou da arte/],
  ['a frase da fonte que não carregou', /não carregou — sai com outra/],
  ['a paleta com preto e branco escrita à mão', /'#000000',\s*'#ffffff'/],
  ['o "sem texto" do carrossel da conferência', /:\s*sem texto`/],
];

/** O corpo de uma função de app.js (até a primeira chave fechada no começo da linha). */
const corpo = (nome) => semComentario(new RegExp(`(?:async )?function ${nome}\\([\\s\\S]*?\\n\\}\\n`).exec(APP)?.[0] || '');

test('app.js não tem a regra da conferência escrita à mão', () => {
  for (const [nome, re] of COPIAS) {
    const achado = re.exec(CODIGO);
    assert.ok(!achado, `app.js: ${nome} — "${achado?.[0]}". A regra mora em src/core/conferencia.js`);
  }
});

test('conferirPeca chama conferirEstado e só mede o DOM', () => {
  const c = corpo('conferirPeca');
  assert.ok(c, 'achou conferirPeca');
  assert.ok(/conferencia\.conferirEstado\(/.test(c), 'chama conferencia.conferirEstado');
  assert.ok(/doDom/.test(c), 'passa o que o DOM mediu (doDom)');
  assert.ok(/textosQueSobram\(/.test(c) && /fontesQueFaltam\(/.test(c), 'mede o texto que sobra e as fontes');
  for (const re of [/Math\.max\(\s*L\s*\//, /\.zoom\b/, /paradas/, /efeitos/]) assert.ok(!re.test(c), `conferirPeca: "${re.exec(c)?.[0]}" é ingrediente da regra`);
  assert.ok(/conferencia\.hexDaPaleta\(/.test(corpo('hexDaPaleta')), 'hexDaPaleta da tela pede a do núcleo');
});

test('a tela carrega a conferência do núcleo por <script>, antes do app.js', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/ui/render/index.html'), 'utf8');
  const conf = html.indexOf('<script src="../../core/conferencia.js"></script>');
  assert.ok(conf > 0, 'index.html carrega core/conferencia.js');
  assert.ok(conf < html.indexOf('<script src="app.js"></script>'), 'antes do app.js');
});
