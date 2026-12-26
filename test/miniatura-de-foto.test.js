'use strict';

/**
 * A miniatura da foto para a TELA (29/10/2026, "na cliente Gama está muito lento por conta que adicionei
 * várias fotos dela"). O acervo, o "gerenciar fotos" e as amostras do acabamento mostravam o ORIGINAL: 9
 * fotos de câmera de 25 MP (4128×6192, 4 a 7 MB) eram ~900 MB decodificados para quadrinhos de 90 px.
 * A arte não muda: ela continua na versão de 2160 px (versaoParaRender).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-foto-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
const fotos = require('../src/core/fotos.js');

// Um JPEG grande (acima do teto do CSS) feito na hora, com conteúdo diferente por semente: ruído
// pequeno ampliado — o original passa do teto, e a versão reduzida cabe nele.
function jpegGrande(arquivo, semente) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const { execFileSync } = require('node:child_process');
  const ppm = path.join(TMP, `ruido-${semente}.ppm`);
  const w = 60, h = 60;
  const px = Buffer.alloc(w * h * 3);
  let x = crypto.createHash('sha256').update(String(semente)).digest();
  for (let i = 0; i < px.length; i += 32) { x = crypto.createHash('sha256').update(x).digest(); x.copy(px, i, 0, Math.min(32, px.length - i)); }
  fs.writeFileSync(ppm, Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), px]));
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', '-z', '4000', '4000', ppm, '--out', arquivo], { stdio: 'ignore' });
  return arquivo;
}

const lado = (arquivo) => {
  const s = require('node:child_process').execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', arquivo], { encoding: 'utf8' });
  return Math.max(...[...s.matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1])));
};

test('foto grande vira miniatura de 480 px, guardada (a mesma na segunda vez)', { skip: process.platform !== 'darwin' && 'precisa do sips' }, () => {
  const original = jpegGrande(path.join(TMP, 'gama', 'DSC02009.jpg'), 's');
  const m = fotos.miniaturaDaFoto(original);
  assert.notEqual(m, original, 'a foto grande deveria ter virado miniatura');
  assert.ok(lado(m) <= 480, `miniatura com ${lado(m)} px`);
  assert.ok(fs.statSync(m).size < fs.statSync(original).size / 10, 'a miniatura tem que ser muito menor que o original');
  assert.equal(fotos.miniaturaDaFoto(original), m);
});

test('foto que não muda é a mesma miniatura; trocar o arquivo (mesmo nome) gera outra', { skip: process.platform !== 'darwin' && 'precisa do sips' }, () => {
  const a = jpegGrande(path.join(TMP, 'clienteA', 'IMG_0012.jpg'), 'a');
  const b = jpegGrande(path.join(TMP, 'clienteB', 'IMG_0012.jpg'), 'b');
  assert.notEqual(fotos.miniaturaDaFoto(a), fotos.miniaturaDaFoto(b));
});

test('foto pequena passa como está; caminho que não existe volta como veio', () => {
  const jpeg = path.join(TMP, 'pequena.jpg');
  fs.writeFileSync(jpeg, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]));
  assert.equal(fotos.miniaturaDaFoto(jpeg), jpeg);
  assert.equal(fotos.miniaturaDaFoto(path.join(TMP, 'nao-existe.jpg')), path.join(TMP, 'nao-existe.jpg'));
});
