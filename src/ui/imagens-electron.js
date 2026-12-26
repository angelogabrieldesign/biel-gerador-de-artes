'use strict';

/**
 * Medir e reduzir imagem pelo `nativeImage` do Electron (Epic 005): o `sips` do macOS não existe
 * no Windows. PNG e JPEG nos dois sistemas; HEIC (foto de iPhone) só no Mac — no Windows ela é
 * recusada com aviso, e a saída é convertê-la no Mac, onde ela entra pelo acervo e sincroniza.
 */

const fs = require('node:fs');
const { nativeImage } = require('electron');

function abrir(arquivo) {
  const img = nativeImage.createFromPath(arquivo);
  return img.isEmpty() ? null : img;
}

function medir(arquivo) {
  const img = abrir(arquivo);
  if (!img) return null;
  const { width, height } = img.getSize();
  return width && height ? { largura: width, altura: height } : null;
}

function reduzirParaJpeg(de, para, { maior, qualidade }) {
  const img = abrir(de);
  if (!img) throw new Error(`não consegui abrir ${de}`);
  const { width, height } = img.getSize();
  const k = Math.min(1, maior / Math.max(width, height));
  const menor = k < 1 ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }) : img;
  fs.writeFileSync(para, menor.toJPEG(qualidade));
}

module.exports = { medir, reduzirParaJpeg };
