'use strict';

/**
 * Foto errada pelo cache (08/10/2026, revisão de QA). A versão reduzida da foto grande era guardada
 * só pelo NOME do arquivo: o "IMG_0012.jpg" de um cliente reaproveitava o JPEG de outro
 * "IMG_0012.jpg", e a arte saía com a foto de outra pessoa. A chave agora é caminho + tamanho + data.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-foto-'));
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

test('duas fotos com o MESMO nome, de clientes diferentes, não dividem o cache', { skip: process.platform !== 'darwin' && 'precisa do sips' }, () => {
  const a = jpegGrande(path.join(TMP, 'clienteA', 'IMG_0012.jpg'), 'a');
  const b = jpegGrande(path.join(TMP, 'clienteB', 'IMG_0012.jpg'), 'b');
  const ra = fotos.versaoParaRender(a);
  const rb = fotos.versaoParaRender(b);
  assert.notEqual(ra.caminho, a, 'a foto grande deveria ter sido reduzida (o teste perdeu o sentido)');
  assert.notEqual(ra.caminho, rb.caminho, 'as duas fotos caíram no mesmo arquivo de cache');
  assert.notDeepEqual(fs.readFileSync(ra.caminho), fs.readFileSync(rb.caminho));
  // e a mesma foto de novo reaproveita o seu
  assert.equal(fotos.versaoParaRender(a).caminho, ra.caminho);
});

test('foto pequena que o navegador não desenha (HEIC salvo como .jpg) é convertida; JPEG pequeno passa como está (Story 9.1a)', () => {
  const imagens = require('../src/core/imagens.js');
  const original = imagens.reduzirParaJpeg;
  const convertidas = [];
  imagens.reduzirParaJpeg = (de, para) => { convertidas.push(de); fs.writeFileSync(para, Buffer.from([0xff, 0xd8, 0xff, 0xd9])); };
  try {
    const heic = path.join(TMP, 'pequena-heic.jpg');
    fs.writeFileSync(heic, Buffer.concat([Buffer.from('000000186674797068656963', 'hex'), Buffer.alloc(2000)])); // ....ftypheic
    const r = fotos.versaoParaRender(heic);
    assert.notEqual(r.caminho, heic, 'virou JPEG');
    assert.deepEqual(convertidas, [heic]);
    const jpeg = path.join(TMP, 'pequena.jpg');
    fs.writeFileSync(jpeg, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]));
    assert.equal(fotos.versaoParaRender(jpeg).caminho, jpeg);
    assert.equal(convertidas.length, 1, 'JPEG pequeno não é convertido');
  } finally {
    imagens.reduzirParaJpeg = original;
  }
});

// QA (Quinn, 20/10/2026): AVIF e SVG pequenos o Chromium desenha — e passavam como estão antes da
// regra pelos bytes. Sem isto, viravam JPEG (perdendo a transparência) e o SVG, no app, nem convertia.
test('AVIF e SVG pequenos passam como estão; HEIC continua convertido (QA da 9.1a)', () => {
  const avif = path.join(TMP, 'p.avif');
  fs.writeFileSync(avif, Buffer.concat([Buffer.from('0000001c66747970617669660000', 'hex'), Buffer.alloc(500)])); // ....ftypavif
  const svg = path.join(TMP, 'p.svg');
  fs.writeFileSync(svg, '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  const heic = path.join(TMP, 'p.heic');
  fs.writeFileSync(heic, Buffer.concat([Buffer.from('000000186674797068656963', 'hex'), Buffer.alloc(500)])); // ....ftypheic
  const xml = path.join(TMP, 'p.xml');
  fs.writeFileSync(xml, '<?xml version="1.0"?>\n<plist/>');
  assert.equal(fotos.navegadorDesenha(avif), true);
  assert.equal(fotos.navegadorDesenha(svg), true);
  assert.equal(fotos.navegadorDesenha(heic), false);
  assert.equal(fotos.navegadorDesenha(xml), false, 'XML que não é SVG não passa');
  assert.equal(fotos.versaoParaRender(avif).caminho, avif);
  assert.equal(fotos.versaoParaRender(svg).caminho, svg);
});
