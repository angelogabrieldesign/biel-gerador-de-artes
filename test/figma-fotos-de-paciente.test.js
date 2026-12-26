'use strict';

/**
 * Foto nunca sai do Figma como imagem fixa por padrão (28/09/2026). A regra "girado vira imagem
 * fixa" exportaria do Figma uma foto girada e a gravaria no modelo, que serve para todos os clientes. Aqui: o
 * retângulo com foto girado e o grupo com efeito que tem foto dentro; nenhum é exportado, e só
 * vira imagem fixa se ele escolher de propósito.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-paciente-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.env.GERADOR_ELEMENTOS = path.join(TMP, 'elementos');
process.env.FIGMA_TOKEN = 'token-de-teste';
process.env.GERADOR_FIGMA_API = 'https://figma.teste/v1';
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);
const figmaModelo = require('../src/core/figma-modelo.js');

const cx = (x, y, w, h) => ({ x, y, width: w, height: h });
const img = [{ type: 'IMAGE', imageRef: 'x' }];
const girado90 = [[0, -1, 0], [1, 0, 0]];
const FRAME = {
  id: '5:1', name: 'Antes e depois', type: 'FRAME', absoluteBoundingBox: cx(0, 0, 1080, 1350), fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 } }],
  children: [
    { id: '5:2', name: 'WhatsApp Image antes', type: 'RECTANGLE', absoluteBoundingBox: cx(0, 0, 1080, 640), relativeTransform: girado90, fills: img },
    { id: '5:3', name: 'WhatsApp Image depois', type: 'RECTANGLE', absoluteBoundingBox: cx(0, 660, 1080, 690), relativeTransform: girado90, fills: img },
    { id: '5:4', name: 'Grupo com desfoque', type: 'GROUP', absoluteBoundingBox: cx(0, 1000, 500, 300), effects: [{ type: 'LAYER_BLUR', radius: 8 }], children: [{ id: '5:5', type: 'RECTANGLE', absoluteBoundingBox: cx(0, 1000, 500, 300), fills: img }] },
    { id: '5:6', name: 'Ícone', type: 'VECTOR', absoluteBoundingBox: cx(900, 40, 60, 60), fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }] },
  ],
};

let exportados = [];
before(() => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/nodes')) return { ok: true, status: 200, json: async () => ({ nodes: { '5:1': { document: FRAME } } }) };
    if (u.includes('/images/')) {
      exportados = decodeURIComponent(/ids=([^&]+)/.exec(u)[1]).split(',');
      return { ok: true, status: 200, json: async () => ({ images: Object.fromEntries(exportados.map((i) => [i, `https://png.teste/${i}.png`])) }) };
    }
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('png') };
  };
});
const LINK = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=5-1';

test('foto girada é foto (a maior) ou fica de fora; grupo com foto dentro fica de fora', async () => {
  const r = await figmaModelo.ler(LINK);
  const papel = Object.fromEntries(r.camadas.map((c) => [c.nome, c.papel]));
  assert.equal(papel['WhatsApp Image depois'], 'foto', 'a maior vira a foto do cliente');
  assert.equal(papel['WhatsApp Image antes'], 'ignorar', 'a outra foto grande fica de fora');
  assert.equal(papel['Grupo com desfoque'], 'ignorar', 'grupo com foto dentro nunca vira imagem fixa sozinho');
  assert.deepEqual(r.camadas.find((c) => c.nome === 'Grupo com desfoque').papeis[0], 'ignorar');
  assert.equal(papel['Ícone'], 'arte');
});

test('ao criar, só o ícone é exportado do Figma — nenhuma foto sai de lá', async () => {
  await figmaModelo.criar(LINK, { nome: 'Antes e depois' });
  assert.deepEqual(exportados, ['5:6']);
});
