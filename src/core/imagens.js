'use strict';

/**
 * Medir e reduzir imagem (Epic 005, fase 1, 26/09/2026).
 *
 * O gerador usava o `sips`, que só existe no macOS. No app, quem mede e reduz é o `nativeImage`
 * do Electron (src/ui/imagens-electron.js) — funciona igual no Windows e não abre um processo
 * por foto. Na linha de comando (Node puro) continua o `sips` no Mac; em outro sistema sem o
 * Electron, medir devolve null e reduzir recusa — quem chama já trata os dois.
 */

const { execFileSync } = require('node:child_process');

let doApp = null;
function usar(ferramenta) {
  doApp = ferramenta;
}

function medir(arquivo) {
  if (doApp) return doApp.medir(arquivo);
  if (process.platform !== 'darwin') return null;
  try {
    const saida = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', arquivo], { encoding: 'utf8' });
    const largura = Number(/pixelWidth:\s*(\d+)/.exec(saida)?.[1]);
    const altura = Number(/pixelHeight:\s*(\d+)/.exec(saida)?.[1]);
    return largura && altura ? { largura, altura } : null;
  } catch {
    return null;
  }
}

/** JPEG com o lado maior em até `maior` px. Lança erro quando não consegue (quem chama avisa). */
function reduzirParaJpeg(de, para, { maior, qualidade }) {
  if (doApp) return doApp.reduzirParaJpeg(de, para, { maior, qualidade });
  if (process.platform !== 'darwin') throw new Error('sem ferramenta de imagem fora do app neste sistema');
  execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(qualidade), '-Z', String(maior), de, '--out', para], { stdio: 'pipe' });
}

module.exports = { usar, medir, reduzirParaJpeg };
