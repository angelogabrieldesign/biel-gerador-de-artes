'use strict';

/**
 * O motor de PNG do app: a janela do próprio Electron, fora da tela (Epic 005, fase 1, 26/09/2026).
 *
 * No PC com Windows não há Playwright nem o Chromium dele — e o Electron já É um Chromium dentro
 * do app. Mesmo roteiro do Playwright (render.fotografar): carrega a página, espera as fontes,
 * encolhe o que não cabe (AJUSTAR), ancora o texto (ANCORAR), mede (MEDICAO) e fotografa.
 *
 * A página vai por arquivo temporário, não por data: URL — com as fotos e as fontes embutidas em
 * base64 ela passa de 10 MB, e URL desse tamanho é onde navegador começa a recusar calado.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { BrowserWindow } = require('electron');

let seq = 0;
let janela = null;
let fila = Promise.resolve();
// A principal fechou: o que ainda estava na fila não pode recriar a janela escondida (ver fechar).
let encerrado = false;

/**
 * UMA janela, reaproveitada, e uma foto de cada vez (fila). Criar e destruir uma janela por foto
 * falhava na SEGUNDA: "ERR_FAILED (-2) loading file://…" — achado pelo qa-motor em 26/09/2026, e
 * no app isso quebraria o carrossel (um PNG por quadro) e a segunda peça gerada.
 */
function janelaDoMotor() {
  if (encerrado) throw new Error('o Biel está fechando — o desenho foi cancelado');
  if (janela && !janela.isDestroyed()) return janela;
  janela = new BrowserWindow({
    show: false,
    frame: false,
    enableLargerThanScreen: true,
    paintWhenInitiallyHidden: true,
    // offscreen: pinta na memória, no tamanho pedido, sem depender do tamanho nem da escala
    // (Retina) da tela de quem está usando.
    webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, sandbox: true },
  });
  return janela;
}

function fotografar(pedido) {
  const vez = fila.then(() => tirarFoto(pedido));
  fila = vez.catch(() => {});
  return vez;
}

async function tirarFoto({ html, largura, altura, escala = 1, medir = false, scripts }) {
  const arquivo = path.join(os.tmpdir(), `biel-${process.pid}-${Date.now()}-${++seq}.html`);
  fs.writeFileSync(arquivo, html);
  const j = janelaDoMotor();
  try {
    j.setContentSize(largura, altura);
    await j.loadFile(arquivo);
    const rodar = (js) => j.webContents.executeJavaScript(js, true);
    await rodar('document.fonts.ready.then(() => true)');
    const ajustes = await rodar(`(${scripts.AJUSTAR})()`);
    await rodar(`(${scripts.ANCORAR})()`);
    const medidas = medir ? await rodar(`(${scripts.MEDICAO})()`) : null;
    // Dois quadros pintados depois do último ajuste: a foto sai com o texto no lugar final.
    await rodar('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    let imagem = await j.webContents.capturePage();
    const t = imagem.getSize();
    if (t.width !== largura || t.height !== altura) imagem = imagem.resize({ width: largura, height: altura, quality: 'best' });
    if (escala !== 1) imagem = imagem.resize({ width: Math.round(largura * escala), height: Math.round(altura * escala), quality: 'best' });
    return { png: imagem.toPNG(), ajustes, medidas };
  } finally {
    fs.rmSync(arquivo, { force: true });
  }
}

/**
 * Fecha a janela escondida (27/09/2026). Ela contava como janela aberta: fechar a principal não
 * disparava o window-all-closed, e no Windows o app ficava vivo sem janela — o clique seguinte no
 * botão do app de design caía nesse processo e "só dava a mensagem de abrindo o gerador e nada".
 */
function fechar() {
  // Uma miniatura que ainda estava na fila recriava a janela depois disto, e o app voltava a ficar
  // preso — 1 vez em 5 no test:fechar, apontado pelo QA em 27/09/2026. Fechado, fica fechado até
  // uma janela principal nova abrir (no Mac, pelo Dock ou pelo botão do app de design).
  encerrado = true;
  if (janela && !janela.isDestroyed()) janela.destroy();
  janela = null;
}
function reabrir() {
  encerrado = false;
}

/**
 * Um NAVEGADOR no formato do Playwright (newPage → setContent / evaluate / screenshot / close), feito de
 * janelas fora da tela do próprio Electron (24/10/2026, a trava de fidelidade ao Figma). A conferência
 * (core/previa.js) mede a página e compara pixels; no PC não há o Chromium do Playwright, e sem isto a
 * trava falharia lá em silêncio. Janelas à parte da do motor: a fila das fotos não para.
 */
function navegador() {
  const paginas = new Set();
  return {
    async newPage({ viewport } = {}) {
      const largura = viewport?.width || 800;
      const altura = viewport?.height || 600;
      const j = new BrowserWindow({
        show: false, frame: false, enableLargerThanScreen: true, paintWhenInitiallyHidden: true,
        webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, sandbox: true },
      });
      j.setContentSize(largura, altura);
      paginas.add(j);
      const rodar = (js) => j.webContents.executeJavaScript(js, true);
      await j.loadURL('about:blank');
      return {
        async setContent(html) {
          const arquivo = path.join(os.tmpdir(), `biel-conferir-${process.pid}-${Date.now()}-${++seq}.html`);
          fs.writeFileSync(arquivo, html);
          try { await j.loadFile(arquivo); } finally { fs.rmSync(arquivo, { force: true }); }
        },
        evaluate: (fn, arg) => rodar(typeof fn === 'function' ? `(${fn})(${JSON.stringify(arg)})` : String(fn)),
        async screenshot() {
          await rodar('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
          let imagem = await j.webContents.capturePage();
          const t = imagem.getSize();
          if (t.width !== largura || t.height !== altura) imagem = imagem.resize({ width: largura, height: altura, quality: 'best' });
          return imagem.toPNG();
        },
        async close() { paginas.delete(j); if (!j.isDestroyed()) j.destroy(); },
      };
    },
    async close() { for (const j of paginas) if (!j.isDestroyed()) j.destroy(); paginas.clear(); },
  };
}

module.exports = { fotografar, fechar, reabrir, navegador };
