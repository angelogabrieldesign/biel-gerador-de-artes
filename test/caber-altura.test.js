'use strict';

/**
 * O texto que veio do Figma encolhe até caber na altura da caixa dele (28/09/2026). No fechamento
 * do carrossel da Dra. Exemplo, a fonte da marca (mais larga que a do arquivo) quebrou a frase em
 * uma linha a mais e o "consulta." passou por cima do card. Render de verdade (Chromium).
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GERADOR_BASE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caber-')), 'base.db');
const render = require('../src/core/render.js');

let nav;
before(async () => { nav = await require('playwright').chromium.launch(); });
after(async () => { await nav.close(); });

async function medir(texto, altura) {
  const elementos = [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 100, y: 100, largura: 600, altura, corpo: 60, peso: 400, cor: '#ffffff', alinhamento: 'centro', exemplo: '' }];
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: '<style>body{background:#000}</style>', largura: 1080, altura: 1350, valores: { titulo_1: texto }, elementos });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.setContent(html);
  const feitos = await p.evaluate(`(${render.AJUSTAR})()`);
  const r = await p.evaluate(`(() => { const el = document.querySelector('[data-slot="titulo_1"]'); return { h: el.scrollHeight, corpo: parseFloat(getComputedStyle(el).fontSize) }; })()`);
  await p.close();
  return { ...r, feitos };
}

test('frase longa numa caixa baixa: o corpo desce até caber', async () => {
  const r = await medir('Mande uma mensagem para a padaria e reserve o seu pão de domingo com calma e tempo', 140);
  assert.ok(r.h <= 141, `altura ${r.h} numa caixa de 140`);
  assert.ok(r.corpo < 60 && r.corpo >= 30, `corpo ${r.corpo}`);
});

test('frase que já cabe: o corpo não muda', async () => {
  const r = await medir('Fale comigo', 140);
  assert.equal(r.corpo, 60);
});

/**
 * O texto de LARGURA AUTOMÁTICA no Figma (umaLinha, quebra fixa) também cabe — pela LARGURA (27/10/2026).
 * No Onboarding 01, um título de duas linhas na Inter mediu 848 px numa caixa de 741 (e
 * 776 px na outra fonte): com a quebra fixa o texto nunca fica mais alto, só mais largo, e
 * nada encolhia — o título saía pela caixa da forma.
 */
async function medirLinha(texto, { largura = 600, corpo = 80 } = {}) {
  const elementos = [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 100, y: 100, largura, altura: 200, corpo, peso: 500, cor: '#ffffff', alinhamento: 'centro', umaLinha: true, exemplo: '' }];
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: '<style>body{background:#000}</style>', largura: 1080, altura: 1350, valores: { titulo_1: texto }, elementos });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.setContent(html);
  const feitos = await p.evaluate(`(${render.AJUSTAR})()`);
  const r = await p.evaluate(`(() => { const el = document.querySelector('[data-slot="titulo_1"]'); const g = document.createRange(); g.selectNodeContents(el); return { linha: g.getBoundingClientRect().width, caixa: el.clientWidth, corpo: parseFloat(getComputedStyle(el).fontSize), ws: getComputedStyle(el).whiteSpace }; })()`);
  await p.close();
  return { ...r, feitos };
}

test('uma linha (quebra fixa do Figma) mais larga que a caixa: o corpo desce até a linha mais longa caber', async () => {
  const r = await medirLinha('Vizinho, você já provou\no pão de domingo?', { largura: 560 });
  assert.equal(r.ws, 'pre', 'a quebra do Figma continua fixa');
  assert.ok(r.linha <= r.caixa + 1, `linha de ${Math.round(r.linha)} px numa caixa de ${r.caixa}`);
  assert.ok(r.corpo < 80 && r.corpo >= 40, `corpo ${r.corpo}`);
  const feito = r.feitos.find((f) => f.slot === 'titulo_1');
  assert.ok(feito && feito.coube && feito.para < feito.de, 'a barra da prévia mostra que encolheu');
});

test('uma linha que já cabe: o corpo não muda', async () => {
  const r = await medirLinha('Oi');
  assert.equal(r.corpo, 80);
});
