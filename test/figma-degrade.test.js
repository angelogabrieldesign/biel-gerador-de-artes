'use strict';

/**
 * Degradê do Figma vira FORMA, não imagem fixa (29/09/2026, relato dele: "quando eu subo um figma
 * que tem degradê ele transforma em imagem"). Os dois casos que viravam imagem: o vetor com
 * degradê (retângulo convertido em vetor) e o retângulo com desfoque (a faixa do antes e depois).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `degrade-${process.pid}.db`);
const fm = require('../src/core/figma-modelo.js');
const render = require('../src/core/render.js');

const caixa = (x, y, w, h) => ({ x, y, width: w, height: h });
const degrade = { type: 'GRADIENT_LINEAR', visible: true, gradientHandlePositions: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }], gradientStops: [{ position: 0, color: { r: 0, g: 0, b: 0, a: 0 } }, { position: 1, color: { r: 0.1, g: 0.05, b: 0.05, a: 1 } }] };
const FRAME = {
  id: '1:1', type: 'FRAME', name: 'Card', absoluteBoundingBox: caixa(0, 0, 1080, 1350), fills: [], children: [
    { id: '1:2', type: 'VECTOR', name: 'Rectangle 3163', absoluteBoundingBox: caixa(0, 900, 1080, 450), fills: [degrade], effects: [{ type: 'BACKGROUND_BLUR', radius: 20, visible: true }] },
    { id: '1:3', type: 'VECTOR', name: 'Onda', absoluteBoundingBox: caixa(0, 0, 1080, 200), fills: [degrade] },
    { id: '1:4', type: 'RECTANGLE', name: 'Faixa', absoluteBoundingBox: caixa(73, 637, 935, 76), fills: [{ type: 'SOLID', visible: true, color: { r: 0.6, g: 0.1, b: 0.2, a: 1 } }], effects: [{ type: 'LAYER_BLUR', radius: 4, visible: true }] },
  ],
};

test('vetor com degradê e nome de retângulo vira forma; o de outro nome sugere imagem, mas oferece forma', () => {
  const c = fm.sugerirPapeis(fm.camadasDe(FRAME), FRAME);
  const por = Object.fromEntries(c.map((x) => [x.nome, x]));
  assert.equal(por['Rectangle 3163'].papel, 'forma');
  assert.equal(por.Onda.papel, 'arte');
  assert.ok(require('../src/core/figma-modelo.js').PAPEIS.vetor.includes('forma'), 'a folha deixa trocar a onda para forma');
  assert.equal(por.Faixa.papel, 'forma', 'retângulo com desfoque não é mais imagem fixa');
});

test('a forma sai com o degradê e o desfoque, e a arte os desenha (vidro e desfoque da camada)', async () => {
  const buscas = [];
  global.fetch = async (url) => {
    buscas.push(String(url));
    if (String(url).includes('/nodes')) return { ok: true, status: 200, json: async () => ({ nodes: { '1:1': { document: FRAME } } }) };
    if (String(url).includes('/images/')) return { ok: true, status: 200, json: async () => ({ images: {} }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  process.env.FIGMA_TOKEN = 'teste';
  process.env.GERADOR_FIGMA_API = 'https://figma.teste/v1';
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'degrade-'));
  process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
  require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
  const r = await fm.criar('https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=1-1', { tipo: 'estatico', nome: 'Degradê de teste' });
  const m = require('../src/core/modelos.js').porCodigo(r.codigo);
  const faixaVetor = m.elementos.find((e) => e.tipo === 'retangulo' && e.fundo?.tipo === 'degrade' && e.y === 900);
  assert.ok(faixaVetor, JSON.stringify(m.elementos.map((e) => [e.tipo, e.fundo?.tipo, e.y])));
  assert.deepEqual(faixaVetor.desfoque, { tipo: 'fundo', raio: 20 });
  assert.deepEqual(m.elementos.find((e) => e.y === 637).desfoque, { tipo: 'camada', raio: 4 });
  const { atras, frente } = render.htmlDosElementos(m.elementos, {});
  assert.match(atras + frente, /backdrop-filter:blur\(\d+px\)/);
  assert.match(atras + frente, /filter:blur\(\d+px\)/);
  assert.ok(!buscas.some((u) => u.includes('/images/') && u.includes('1%3A2')), 'o vetor em degradê não foi exportado como imagem');
  fs.rmSync(TMP, { recursive: true, force: true });
});
