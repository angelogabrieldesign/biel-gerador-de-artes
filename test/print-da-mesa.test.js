'use strict';

/**
 * O botão "Print" (22/10/2026, "não funciona direito… ainda mais no pc"): o print pode cair na Mesa do
 * sistema (no Windows com OneDrive, OneDrive\Desktop), em Imagens\Screenshots ou na pasta escolhida no
 * Mac — e vale o MAIS NOVO de todas, dentro de 24h. Pastas de mentira, numa pasta temporária.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fotos = require('../src/core/fotos.js');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'print-mesa-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const casa = path.join(TMP, 'casa');
const pasta = (...p) => { const d = path.join(casa, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const imagem = (dir, nome, minutosAtras) => {
  const f = path.join(dir, nome);
  fs.writeFileSync(f, 'png');
  const t = new Date(Date.now() - minutosAtras * 60000);
  fs.utimesSync(f, t, t);
  return f;
};

test('Windows: OneDrive\\Desktop e Imagens\\Screenshots entram; o mais novo de todas ganha', () => {
  const mesaOneDrive = pasta('OneDrive', 'Desktop');
  const imagens = pasta('Pictures');
  const prints = pasta('Pictures', 'Screenshots');
  pasta('Desktop');
  const lista = fotos.pastasDePrint({ mesa: mesaOneDrive, imagens, plataforma: 'win32', casa });
  assert.ok(lista.includes(prints) && lista.includes(mesaOneDrive) && lista.includes(path.join(casa, 'Desktop')));
  assert.equal(new Set(lista).size, lista.length, 'sem repetidas');
  imagem(mesaOneDrive, 'antiga.png', 30);
  const novo = imagem(prints, 'Captura de tela 2026-10-22.png', 2);
  assert.equal(fotos.printMaisRecente(lista, { desde: 24 * 3600000 }), novo);
});

test('Mac: a pasta escolhida nas opções da captura entra (com ~)', () => {
  const capturas = pasta('Capturas');
  const lista = fotos.pastasDePrint({ mesa: pasta('Desktop'), plataforma: 'darwin', localDoMac: '~/Capturas', casa });
  assert.ok(lista.includes(capturas));
  const novo = imagem(capturas, 'Captura de Tela.png', 1);
  assert.equal(fotos.printMaisRecente(lista, { desde: 24 * 3600000 }), novo);
});

test('só o que é de hoje: print de 2 dias atrás não volta; pasta que não existe fica de fora', () => {
  const velha = pasta('Velha');
  imagem(velha, 'x.png', 60 * 48);
  assert.equal(fotos.printMaisRecente([velha], { desde: 24 * 3600000 }), null);
  assert.deepEqual(fotos.pastasDePrint({ mesa: path.join(casa, 'nao-existe'), plataforma: 'linux', casa: path.join(TMP, 'vazia') }), []);
});
