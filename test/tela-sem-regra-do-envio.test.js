'use strict';

/**
 * Um envio só (Story 9.4a, AC 1, 20/10/2026). Até a 9.4a havia três cópias da regra do envio: o canal
 * `enviar` (main.js), o `enviarPeca` da CLI e o que o lote ia precisar — e a da CLI já tinha ficado para
 * trás (engolia o erro do nome da tarefa e subia um duplicado). Agora a regra mora em
 * src/core/enviar-peca.js. Este teste lê as fontes e reprova se ela voltar a ser escrita fora dali.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const semComentario = (fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1');

// os ingredientes da regra: subir, achar a pasta, nomear, marcar, fechar o ciclo, conferir as sobras
const INGREDIENTES = [
  /\benviarArquivo\s*\(/,
  /\bresolverDestino\s*\(/,
  /\bnomeNoDrive\s*\(/,
  /\bmarcarEnviada\s*\(/,
  /\bparaEnviar\s*\(/,
  /\bfecharCiclo\s*\(/,
  /\blistarPasta\s*\(/,
  /Card \(\\d\+\)/,
];

test('main.js, a CLI e o envio do lote não têm cópia da regra do envio', () => {
  for (const rel of ['src/ui/main.js', 'src/cli/index.js', 'src/core/lote-envio.js']) {
    const codigo = semComentario(ler(rel));
    for (const re of INGREDIENTES) {
      // o lote embrulha o `resolverDestino` numa cache por cliente + dia — é o único que pode citá-lo
      if (rel === 'src/core/lote-envio.js' && re.source.includes('resolverDestino')) continue;
      const achado = re.exec(codigo);
      assert.ok(!achado, `${rel}: "${achado?.[0]}" — a regra do envio mora em src/core/enviar-peca.js`);
    }
  }
});

test('os três chamam o núcleo', () => {
  const canal = /canal\('enviar',[^\n]*\n?/.exec(ler('src/ui/main.js'))?.[0] || '';
  assert.match(canal, /enviar-peca\.js'\)\.enviarPeca\(pedido\)/, 'o canal só repassa o pedido');
  const cli = /async function enviarPeca\([\s\S]*?\n\}\n/.exec(ler('src/cli/index.js'))?.[0] || '';
  assert.match(cli, /require\('\.\.\/core\/enviar-peca\.js'\)\.enviarPeca\(/);
  assert.match(semComentario(ler('src/core/lote-envio.js')), /await enviarPeca\(/);
});
