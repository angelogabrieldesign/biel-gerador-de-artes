'use strict';

/**
 * "R$" colado em número no texto da arte (08/10/2026, revisão de QA). A troca do texto no HTML
 * usava uma STRING de substituição, e "$1" dentro do texto virava o grupo da regex: "Pão a partir
 * de R$1.990" saía no PNG como 'Pão a partir de Rdata-slot="headline">.990' — e a prévia, que
 * troca o texto por outro caminho, mostrava certo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GERADOR_BASE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cifrao-')), 'base.db');
const render = require('../src/core/render.js');

const TEMPLATE = '<style>body{background:#000}</style><div class="headline" data-slot="headline">Primeira linha</div><div data-slot="apoio">apoio</div>';
const textoDe = (html, slot) => new RegExp(`data-slot="${slot}"[^>]*>([^<]*)<`).exec(html)?.[1];

for (const frase of ['Pão a partir de R$1.990', 'Só R$2 mil hoje', 'Parcelas de R$3 a R$9', 'Tudo por $& ou $$ ou $`', "Antes $' depois"]) {
  test(`o texto sai como foi escrito: ${frase}`, () => {
    const { html } = render.montarHtml({ clienteId: 0, templateHtml: TEMPLATE, largura: 1080, altura: 1350, valores: { headline: frase, apoio: 'linha de apoio' } });
    assert.equal(textoDe(html, 'headline'), frase.replace(/&/g, '&amp;').replace(/'/g, textoDe(html, 'headline').includes('&#39;') ? '&#39;' : "'"));
    assert.equal(textoDe(html, 'apoio'), 'linha de apoio');
  });
}
