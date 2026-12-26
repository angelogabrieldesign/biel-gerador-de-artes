'use strict';

/**
 * Story 8.4 (14/10/2026): as camadas do card — esconder, opacidade e ordem — viram CSS no fim do
 * body, no MESMO HTML que vai para o PNG. Medido no Chromium de verdade, no Modelo 01.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_TESTE = path.join(os.tmpdir(), `gerador-camadas-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;
const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');
process.on('exit', () => { for (const s of ['', '-wal', '-shm']) { try { fs.unlinkSync(BASE_TESTE + s); } catch { /* já não existe */ } } });

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('cam', 'Dra. Camada', 1)");
const cliente = base.consultarUm("SELECT id FROM cliente WHERE slug = 'cam'");
const MODELO = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.json'), 'utf8'));
const HTML = fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.html'), 'utf8');

let nav;
before(async () => { nav = await require('playwright').chromium.launch(); });
after(async () => { await nav.close(); });

async function estilos(camadas) {
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: { texto: 'Um texto' }, camadas });
  const p = await nav.newPage({ viewport: { width: MODELO.largura, height: MODELO.altura } });
  await p.setContent(html);
  const r = await p.evaluate(`(() => {
    const st = (s) => getComputedStyle(document.querySelector(s));
    return { texto: [st('body > [data-elemento="texto"]').visibility, st('body > [data-elemento="texto"]').opacity, st('body > [data-elemento="texto"]').zIndex], foto: st('body > .foto').zIndex, veu: st('body > .veu').visibility };
  })()`);
  await p.close();
  return { html, r };
}

test('sem camadas mexidas, o HTML sai igual ao de antes (nenhum style novo)', async () => {
  const { html } = await estilos(undefined);
  assert.ok(!/data-camadas/.test(html));
  assert.equal(render.cssDasCamadas({}), '');
});

test('esconder, opacidade e ordem chegam ao HTML da arte, no fim do body', async () => {
  const { html, r } = await estilos({ ocultas: ['.veu'], opacidade: { texto: 35 }, ordem: ['texto', '.foto'] });
  assert.equal(r.veu, 'hidden');
  assert.equal(r.texto[0], 'visible');
  assert.equal(r.texto[1], '0.35');
  assert.ok(Number(r.texto[2]) < Number(r.foto), 'o texto foi para trás da foto');
  // depois do conteúdo do modelo: vence o style dele e o inline
  assert.ok(html.indexOf('<style data-camadas>') > html.indexOf('data-elemento="texto"'));
});

test('id estranho não injeta CSS', () => {
  const css = render.cssDasCamadas({ ocultas: ['texto"] { } body { display:none } ['], opacidade: { '': 10, x: 'abc' } });
  assert.ok(!/display:none|display: none/.test(css));
  assert.ok(!/\{ \}/.test(css));
});

test('opacidade fora de 0–100 é contida', () => {
  assert.match(render.cssDasCamadas({ opacidade: { texto: 180 } }), /opacity: 1 !important/);
  assert.match(render.cssDasCamadas({ opacidade: { texto: -5 } }), /opacity: 0 !important/);
});

test('Story 8.5: modo de mesclagem e efeitos chegam ao estilo da camada no Chromium', async () => {
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: { texto: 'Um texto' }, camadas: { modo: { texto: 'multiply', '.veu': 'nada-disso' }, efeitos: { texto: { sombra: { angulo: 90, distancia: 10, desfoque: 4, opacidade: 50, cor: '#112233' }, contorno: { espessura: 3, cor: '#ffffff' } } } } });
  const p = await nav.newPage({ viewport: { width: MODELO.largura, height: MODELO.altura } });
  await p.setContent(html);
  const r = await p.evaluate(`(() => { const st = (s) => getComputedStyle(document.querySelector(s)); return { modo: st('body > [data-elemento="texto"]').mixBlendMode, veu: st('body > .veu').mixBlendMode, filtro: st('body > [data-elemento="texto"]').filter }; })()`);
  await p.close();
  assert.equal(r.modo, 'multiply');
  assert.equal(r.veu, 'normal', 'modo que o CSS não tem não entra');
  // luz a 90° = de cima: a sombra cai reta para baixo; o contorno vem antes (4 direções)
  assert.match(r.filtro, /drop-shadow\(rgb\(255, 255, 255\) 3px 0px 0px\)/);
  assert.match(r.filtro, /drop-shadow\(rgba\(17, 34, 51, 0\.5\) 0px 10px 4px\)$/);
});

test('os 17 modos (normal + 16) são os do CSS', () => {
  assert.equal(render.MODOS_DE_MESCLAGEM.length, 17);
  for (const m of render.MODOS_DE_MESCLAGEM) assert.match(m, /^[a-z-]+$/);
});

test('Story 8.6: o degradê do card entra acima da foto, abaixo do texto, e só retângulo "el-card…"', async () => {
  const deg = { id: 'el-carddegrade', tipo: 'retangulo', fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: '#000000', alfa: 0, pos: 40 }, { cor: '#000000', alfa: 85, pos: 100 }] } };
  const lista = render.comElementosDoCard([{ id: 'el-1', tipo: 'retangulo' }, { id: 'el-2', tipo: 'foto' }, { id: 'el-3', tipo: 'texto' }], [deg, { id: 'el-cardx', tipo: 'texto' }, { id: 'el-9', tipo: 'retangulo' }], { largura: 1080, altura: 1350 });
  assert.deepEqual(lista.map((e) => e.id), ['el-1', 'el-2', 'el-carddegrade', 'el-3'], 'logo depois da foto; texto e id fora do padrão não entram');
  assert.equal(lista[2].largura, 1080);
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: { texto: 'Um texto' }, elementosDoCard: [deg] });
  const p = await nav.newPage({ viewport: { width: MODELO.largura, height: MODELO.altura } });
  await p.setContent(html);
  const r = await p.evaluate(`(() => { const f = [...document.body.children]; const pos = (s) => f.indexOf(document.querySelector(s)); return { foto: pos('body > .foto'), deg: pos('[data-elemento="el-carddegrade"]'), texto: pos('body > [data-elemento="texto"]'), fundo: getComputedStyle(document.querySelector('[data-elemento="el-carddegrade"]')).backgroundImage }; })()`);
  await p.close();
  assert.ok(r.deg > r.foto && r.deg < r.texto, JSON.stringify(r));
  assert.match(r.fundo, /^linear-gradient\(.*0\.85\) 100%\)$/); // 180° é o padrão: o Chromium nem escreve
});

test('Story 8.7: a tipografia do card chega ao texto no Chromium e vem limpa', async () => {
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: { texto: 'Um texto de teste' }, tipografia: { texto: { alinhar: 'direita', entrelinha: 1.5, espaco: 40, caixaAlta: true, equilibrar: true } } });
  const p = await nav.newPage({ viewport: { width: MODELO.largura, height: MODELO.altura } });
  await p.setContent(html);
  const r = await p.evaluate(`(() => { const c = getComputedStyle(document.querySelector('[data-slot="texto"]')); return [c.textAlign, (parseFloat(c.lineHeight) / parseFloat(c.fontSize)).toFixed(2), (parseFloat(c.letterSpacing) / parseFloat(c.fontSize)).toFixed(3), c.textTransform, c.textWrap || c.textWrapStyle]; })()`);
  await p.close();
  assert.deepEqual(r.slice(0, 4), ['right', '1.50', '0.040', 'uppercase']);
  assert.match(r[4], /balance/);
  const css = render.cssDaTipografia({ 'x"] {} body {': { alinhar: 'meio', entrelinha: 9, espaco: 999 } });
  assert.match(css, /line-height: 2\.5 !important/);
  assert.match(css, /letter-spacing: 0\.3em !important/);
  assert.ok(!/text-align/.test(css) && !/body \{/.test(css));
});

test('21/10/2026: o retângulo atrás do texto — cor da marca ou código, margem e cantos limitados, nada sem cor', () => {
  const css = render.cssDaTipografia({ texto: { fundo: { cor: 'accent', alfa: 60, margem: 999, raio: -5 } } });
  assert.match(css, /background-color: color-mix\(in srgb, var\(--accent\) 60%, transparent\) !important/);
  assert.match(css, /box-shadow: 0 0 0 200px /);
  assert.match(css, /border-radius: 0px !important/);
  assert.match(render.cssDaTipografia({ texto: { fundo: { cor: '#112233' } } }), /background-color: #112233 !important; box-shadow: 0 0 0 16px #112233/);
  assert.equal(render.cssDaTipografia({ texto: { fundo: { cor: 'red; } body {' } } }), '');
  assert.equal(render.cssDaTipografia({ texto: { fundo: {} } }), '');
});

test('foto afastada (zoom < 1): a foto inteira e o fundo desfocado por baixo; com "cor", sem fundo', async () => {
  const foto = path.join(__dirname, '../assets/icone.png');
  const html = (enquadramento) => render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: { texto: 'Um texto' }, fotoPath: foto, enquadramento }).html;
  const perto = html({ zoom: 1.2, x: 50, y: 50 });
  const longe = html({ zoom: 0.8, x: 50, y: 50 });
  const cor = html({ zoom: 0.8, x: 50, y: 50, fundo: 'cor' });
  assert.ok(!/data-fundo-da-foto/.test(perto), 'zoom ≥ 1: nada muda');
  assert.ok(/--foto-zoom: 0\.800;/.test(longe), 'o zoom abaixo de 1 passa (antes o piso era 1)');
  assert.ok(longe.indexOf('data-fundo-da-foto') < longe.indexOf('<div class="foto"'), 'o fundo vem antes (por baixo) da foto');
  assert.ok(!/data-fundo-da-foto/.test(cor), 'com "cor da marca", sem fundo desfocado');
  assert.ok(/--foto-zoom: 0\.300;/.test(html({ zoom: 0.1 })), 'o piso é 0,3');
});

test('o tamanho da camada no card (22/10/2026): scale em %, limitado, 100 não escreve nada', () => {
  const { cssDasCamadas } = require('../src/core/render.js');
  assert.match(cssDasCamadas({ escala: { 'el-1': 50 } }), /\[data-elemento="el-1"\] \{ scale: 0\.5 !important; \}/);
  assert.match(cssDasCamadas({ escala: { 'el-1': 5000 } }), /scale: 8 !important/);
  assert.match(cssDasCamadas({ escala: { 'el-1': 1 } }), /scale: 0\.05 !important/);
  assert.equal(cssDasCamadas({ escala: { 'el-1': 100 } }), '');
  assert.equal(cssDasCamadas({ escala: { 'el-1': 'x' } }), '');
  // junto com a posição: translate e scale convivem
  const css = cssDasCamadas({ escala: { 'el-1': 150 }, posicao: { 'el-1': { dx: 10, dy: 0 } } });
  assert.match(css, /translate: 10px 0px/);
  assert.match(css, /scale: 1\.5/);
});

test('sem o fundo do modelo (22/10/2026): no texto ou no bloco em volta, só com nível válido', () => {
  const { cssDaTipografia } = require('../src/core/render.js');
  assert.match(cssDaTipografia({ texto: { semFundo: 0 } }), /\[data-slot="texto"\] \{ background: none !important; box-shadow: none !important; \}/);
  assert.match(cssDaTipografia({ texto: { semFundo: 1 } }), /:has\(> \[data-slot="texto"\]\) \{ background: none/);
  assert.match(cssDaTipografia({ texto: { semFundo: 2 } }), /:has\(> \* > \[data-slot="texto"\]\)/);
  assert.equal(cssDaTipografia({ texto: { semFundo: 9 } }), '');
  assert.equal(cssDaTipografia({ texto: { semFundo: 'x' } }), '');
});
