'use strict';

/** Um frame do Figma de mentira (28/09/2026) — o formato da API /files/:key/nodes. Usado pelo
 * test/figma-modelo.test.js e pelo testes-navegador/qa-figma.js. */

const cor = (r, g, b, a = 1) => ({ r, g, b, a });
const caixa = (x, y, width, height) => ({ x: 1000 + x, y: 2000 + y, width, height }); // frame fora da origem, de propósito
const FRAME = {
  id: '10:1', name: 'Card Antes e Depois', type: 'FRAME', absoluteBoundingBox: caixa(0, 0, 540, 675),
  fills: [{ type: 'SOLID', color: cor(0.05, 0.07, 0.09) }],
  children: [
    { id: '10:2', name: 'Fundo', type: 'RECTANGLE', absoluteBoundingBox: caixa(0, 400, 540, 275),
      fills: [{ type: 'GRADIENT_LINEAR', gradientHandlePositions: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 0 }],
        gradientStops: [{ position: 0, color: cor(0.05, 0.07, 0.09, 0) }, { position: 1, color: cor(0.05, 0.07, 0.09, 1) }] }] },
    { id: '10:3', name: 'Rectangle 7', type: 'RECTANGLE', cornerRadius: 12, absoluteBoundingBox: caixa(30, 30, 480, 320), fills: [{ type: 'IMAGE', imageRef: 'x' }] },
    { id: '10:4', name: 'Headline', type: 'TEXT', characters: 'RESULTADO REAL', absoluteBoundingBox: caixa(30, 380, 480, 40),
      fills: [{ type: 'SOLID', color: cor(1, 1, 1) }], style: { fontSize: 32, fontWeight: 700, textAlignHorizontal: 'CENTER', textCase: 'UPPER', letterSpacing: 1.6, lineHeightPx: 38.4 } },
    { id: '10:5', name: 'Sub', type: 'TEXT', characters: 'Fornada das 6 da manhã', absoluteBoundingBox: caixa(30, 430, 480, 20),
      fills: [{ type: 'SOLID', color: cor(0.63, 0.68, 0.75) }], style: { fontSize: 14, fontWeight: 400, textAlignHorizontal: 'LEFT' } },
    { id: '10:6', name: 'Bolinha', type: 'ELLIPSE', absoluteBoundingBox: caixa(460, 20, 60, 60), fills: [{ type: 'SOLID', color: cor(0, 0.46, 0.58) }],
      effects: [{ type: 'DROP_SHADOW', offset: { x: 0, y: 4 }, radius: 10, color: cor(0, 0, 0, 0.3) }] },
    { id: '10:7', name: 'Ícone seta', type: 'VECTOR', absoluteBoundingBox: caixa(250, 500, 40, 40), absoluteRenderBounds: caixa(248, 498, 44, 44) },
    { id: '10:8', name: 'Logo Clínica', type: 'INSTANCE', absoluteBoundingBox: caixa(200, 620, 140, 30), children: [{ id: '10:9', type: 'VECTOR', absoluteBoundingBox: caixa(200, 620, 140, 30) }] },
    { id: '10:10', name: 'Divisor', type: 'LINE', absoluteBoundingBox: caixa(30, 470, 480, 0), strokeWeight: 2, strokes: [{ type: 'SOLID', color: cor(1, 1, 1) }] },
    { id: '10:11', name: 'Rascunho fora', type: 'RECTANGLE', absoluteBoundingBox: caixa(900, 900, 50, 50), fills: [{ type: 'SOLID', color: cor(1, 0, 0) }] },
    { id: '10:12', name: 'Escondido', type: 'RECTANGLE', visible: false, absoluteBoundingBox: caixa(0, 0, 10, 10), fills: [{ type: 'SOLID', color: cor(1, 0, 0) }] },
  ],
};


module.exports = { FRAME, CHAVE_DO_ARQUIVO: 'ABCDEFGHIJKLMNOPQRSTUV', LINK: 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/Modelos?node-id=10-1&t=abc' };
