'use strict';

/**
 * O ícone do Biel — Gerador de Artes (26/09/2026).
 *
 *   npm run icone [-- <icone do app de design>]   → assets/icone.png (1024) e assets/icone.icns
 *
 * Pedido dele: "deixe o ícone do Biel o mesmo do app de design — só mude as cores! deixe a
 * cor oposta a do ícone do app de design". Então é o MESMO desenho (relevo topográfico, a
 * assinatura, o traço verde), com a claridade invertida: `invert(1)` troca claro por escuro e
 * `hue-rotate(180deg)` devolve cada cor ao seu tom — o grafite vira off-white, a assinatura
 * branca vira escura, e o verde continua verde (é a cor dos apps dele, não se inverte).
 *
 * Parte do PNG do app de design em vez de redesenhar: os apps não se conversam em tempo de uso,
 * e o ícone é gerado uma vez e fica em assets/. Se o do app de design mudar, roda de novo.
 * Roda dentro do Electron: o filtro é o da canvas do Chromium.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { app, BrowserWindow } = require('electron');

const RAIZ = path.join(__dirname, '..');
const ASSETS = path.join(RAIZ, 'assets');
// o PNG de origem vem no comando (node scripts/gerar-icone.js minha-arte.png); sem ele, o ícone que já está em assets/
const ORIGEM = process.argv.find((a) => a.endsWith('.png')) || path.join(ASSETS, 'icone.png');

app.whenReady().then(async () => {
  if (!fs.existsSync(ORIGEM)) {
    console.error(`  não achei o ícone do app de design em ${ORIGEM}`);
    app.exit(1);
    return;
  }
  const w = new BrowserWindow({ width: 1024, height: 1024, show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<body style="margin:0"><canvas width="1024" height="1024"></canvas></body>');
  const dados = `data:image/png;base64,${fs.readFileSync(ORIGEM).toString('base64')}`;
  const png = await w.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = ${JSON.stringify(dados)};
    await img.decode();
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.filter = 'invert(1) hue-rotate(180deg)';
    ctx.drawImage(img, 0, 0, 1024, 1024);
    return document.querySelector('canvas').toDataURL('image/png');
  })()`);
  fs.mkdirSync(ASSETS, { recursive: true });
  const arquivo = path.join(ASSETS, 'icone.png');
  fs.writeFileSync(arquivo, Buffer.from(png.split(',')[1], 'base64'));

  // O .icns com as ferramentas do próprio macOS (como no app de design).
  const iconset = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'icone-')), 'icone.iconset');
  fs.mkdirSync(iconset);
  for (const lado of [16, 32, 128, 256, 512]) {
    execFileSync('sips', ['-z', String(lado), String(lado), arquivo, '--out', path.join(iconset, `icon_${lado}x${lado}.png`)], { stdio: 'ignore' });
    execFileSync('sips', ['-z', String(lado * 2), String(lado * 2), arquivo, '--out', path.join(iconset, `icon_${lado}x${lado}@2x.png`)], { stdio: 'ignore' });
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(ASSETS, 'icone.icns')]);
  fs.rmSync(path.dirname(iconset), { recursive: true, force: true });
  console.log('  ✓ assets/icone.png e assets/icone.icns');
  app.quit();
});
