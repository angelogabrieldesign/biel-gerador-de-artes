'use strict';
// Roda DENTRO do Electron (chamado por qa-motor.js): gera a arte pela janela do Electron. O
// Playwright (a referência) roda FORA, no Node — dentro do Electron ele trava ao abrir o Chromium.
const fs = require('node:fs');
const path = require('node:path');
const { app, nativeImage } = require('electron');
const raiz = path.join(__dirname, '..');
const modelos = require(path.join(raiz, 'src/core/modelos.js'));
const render = require(path.join(raiz, 'src/core/render.js'));
const motor = require(path.join(raiz, 'src/ui/motor-electron.js'));

app.whenReady().then(async () => {
  const saida = [];
  try {
    const casos = [
      { cliente: 3, codigo: 'tpl-carrossel-01', valores: { texto: 'A massa descansa 24 horas antes de ir ao forno.', assinatura: 'Dr. Exemplo Cinco' }, quadro: { atual: 1, total: 3 } },
      { cliente: 1, codigo: 'tpl-capa-02', valores: { headline: 'A frase que abre a capa', destaque: 'com o *destaque* aqui', autor_nome: 'Dr. Exemplo', autor_handle: '@drexemplo' } },
    ];
    for (const c of casos) {
      const m = modelos.porCodigo(c.codigo);
      const { html } = render.montarHtml({ clienteId: c.cliente, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores: c.valores, escolhas: m.escolhas, layout: m.layout, quadro: c.quadro });
      render.usarMotor(motor.fotografar);
      const eletron = await render.fotografar({ html, largura: m.largura, altura: m.altura, medir: true });
      const a = nativeImage.createFromBuffer(eletron.png);
      fs.writeFileSync(path.join(process.env.QA_SAIDA, `${c.codigo}-electron.png`), eletron.png);
      fs.writeFileSync(path.join(process.env.QA_SAIDA, `${c.codigo}.html`), html);
      saida.push({ codigo: c.codigo, largura: m.largura, altura: m.altura, tamanho: a.getSize(), ajustes: eletron.ajustes, fontes: eletron.medidas.fontes.map((f) => f.disponivel) });
    }
    // O adaptador de imagem (medir e reduzir sem o sips): numa foto de verdade do acervo.
    const imagens = require(path.join(raiz, 'src/ui/imagens-electron.js'));
    const foto = process.env.QA_FOTO;
    if (foto) {
      const reduzida = path.join(process.env.QA_SAIDA, 'reduzida.jpg');
      imagens.reduzirParaJpeg(foto, reduzida, { maior: 800, qualidade: 70 });
      saida.push({ imagem: true, medida: imagens.medir(foto), reduzida: imagens.medir(reduzida) });
    }
  } catch (e) {
    saida.push({ erro: e.stack });
  }
  // Arquivo, não stdout: no macOS o stdout do processo principal do Electron nem sempre chega.
  fs.writeFileSync(path.join(process.env.QA_SAIDA, 'resultado.json'), JSON.stringify(saida));
  app.exit(0);
});
