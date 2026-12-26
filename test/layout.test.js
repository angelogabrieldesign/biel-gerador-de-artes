'use strict';

/**
 * A camada de layout do editor (Story 3.1, Epic 003, 24/09/2026), com render de VERDADE: o que
 * importa é onde o bloco cai na página, não o texto do CSS.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_TESTE = path.join(os.tmpdir(), `gerador-layout-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
});

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('lay', 'Dr. Layout', 1)");
const cliente = base.consultarUm("SELECT id FROM cliente WHERE slug = 'lay'");

const html = (arq) => fs.readFileSync(path.join(__dirname, '../templates', arq), 'utf8');
const VALORES = { headline: 'Primeira linha', destaque: 'o destaque', apoio: 'apoio', autor_nome: 'Dr. Layout', autor_handle: '@layout' };

let nav;
before(async () => { nav = await require('playwright').chromium.launch(); });
after(async () => { await nav.close(); });

/** Monta, roda o ANCORAR e devolve o retângulo de cada bloco e do item âncora. */
async function medir(arq, { layout, escolhas } = {}) {
  const { html: h } = render.montarHtml({ clienteId: cliente.id, templateHtml: html(arq), largura: 1080, altura: 1920, valores: VALORES, layout, escolhas });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(h);
  await p.evaluate(`(${render.ANCORAR})()`);
  const r = await p.evaluate(`(() => {
    const caixa = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const vis = getComputedStyle(el).display !== 'none'; return vis ? { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) } : 'oculto'; };
    const ancora = document.querySelector('[data-item="destaque"]') || document.querySelector('[data-item="headline"]');
    return {
      autor: caixa(document.querySelector('[data-elemento="autor"]')),
      texto: caixa(document.querySelector('[data-elemento="texto"]')),
      ancoraY: Math.round(ancora.getBoundingClientRect().top),
    };
  })()`);
  await p.close();
  return r;
}

test('sem layout, nenhum CSS de layout é escrito', () => {
  assert.equal(render.cssDoLayout(null), '');
  assert.equal(render.cssDoLayout({}), '');
  const { html: h } = render.montarHtml({ clienteId: cliente.id, templateHtml: html('capa/tpl-capa-02.html'), largura: 1080, altura: 1920, valores: VALORES });
  assert.ok(!/data-elemento="[a-z]+"\] \{/.test(h));
  assert.ok(!/layout-ancora/.test(h));
});

test('bloco fixo vai para x/y/largura gravados, sem a centralização do modelo', async () => {
  const r = await medir('capa/tpl-capa-02.html', { layout: { autor: { x: 100, y: 1500, largura: 600 } } });
  assert.deepEqual([r.autor.x, r.autor.y, r.autor.w], [100, 1500, 600]);
});

test('visivel:false tira o bloco da arte', async () => {
  const r = await medir('capa/tpl-capa-02.html', { layout: { autor: { visivel: false } } });
  assert.equal(r.autor, 'oculto');
});

test('texto: o y gravado é a altura do destaque (a âncora do modelo)', async () => {
  const r = await medir('capa/tpl-capa-02.html', { layout: { texto: { y: 700 } } });
  assert.equal(r.ancoraY, 700);
});

test('texto no modelo SEM faixa também obedece o y gravado', async () => {
  // Sem faixa, o ANCORAR ancora pelo card do autor — com posição gravada, manda a gravada.
  const sem = await medir('capa/tpl-capa-base.html', { escolhas: { faixa: 'nenhuma' } });
  const com = await medir('capa/tpl-capa-base.html', { escolhas: { faixa: 'nenhuma' }, layout: { texto: { y: 600 } } });
  assert.notEqual(sem.ancoraY, 600);
  assert.equal(com.ancoraY, 600);
});

test('o texto gravado baixo demais ainda foge do card do autor', async () => {
  const r = await medir('capa/tpl-capa-02.html', { layout: { texto: { y: 1480 } } });
  assert.ok(r.texto.y + r.texto.h <= r.autor.y, `texto termina em ${r.texto.y + r.texto.h}, card começa em ${r.autor.y}`);
});

test('cliente sem logo: o bloco da logo SAI do HTML, mesmo com o data-elemento', () => {
  // Com o atributo novo, a busca antiga (`<div class="logo">` exato) deixava o bloco com
  // src="var(--logo-url)" no HTML. Não aparece no PNG (alt vazio) — por isso o teste olha o HTML.
  const { html: h } = render.montarHtml({ clienteId: cliente.id, templateHtml: html('capa/tpl-capa-02.html'), largura: 1080, altura: 1920, valores: VALORES });
  assert.ok(!h.includes('var(--logo-url)"'), 'sobrou o src inválido da logo');
  assert.ok(!/data-elemento="logo"/.test(h), 'o bloco da logo ficou no HTML');
});

test('o catálogo devolve o layout gravado, já como objeto', () => {
  const modelos = require('../src/core/modelos.js');
  base.executar(
    `INSERT INTO template (codigo, versao, nome, tipo, largura, altura, html_path, amarracao, layout, ativo)
     VALUES ('tpl-lay-01', 1, 'Layout de teste', 'capa', 1080, 1920, '/x.html', 'universal', ?, 1)`,
    JSON.stringify({ logo: { x: 40, y: 80 } }),
  );
  assert.deepEqual(modelos.porCodigo('tpl-lay-01').layout, { logo: { x: 40, y: 80 } });
  assert.deepEqual(modelos.listar({ tipo: 'capa' }).find((m) => m.codigo === 'tpl-lay-01').layout, { logo: { x: 40, y: 80 } });
});

// ------------------------------------------------ logo e seta soltas (25/09/2026)
// Pedido dele olhando o carrossel do Dr. Exemplo Cinco: logo onde ele quiser, seta que se tira.

test('layoutDaPeca: só logo e seta, números inteiros, e a peça vence o modelo sem alterá-lo', () => {
  const doModelo = { logo: { x: 83, y: 1221 }, texto: { y: 900 } };
  const junto = render.layoutDaPeca(doModelo, {
    logo: { x: 700.4, altura: '60', lixo: 1 },
    seta: { visivel: false },
    texto: { y: 10 },
    autor: { x: 5 },
  });
  assert.deepEqual(junto, { logo: { x: 700, y: 1221, altura: 60 }, seta: { visivel: false }, texto: { y: 900 } });
  assert.deepEqual(doModelo, { logo: { x: 83, y: 1221 }, texto: { y: 900 } });
  assert.deepEqual(render.layoutDaPeca(null, { logo: { x: 'abc' } }), {});
  assert.deepEqual(render.layoutDaPeca({ logo: { x: 1 } }, undefined), { logo: { x: 1 } });
});

/** O carrossel de verdade: onde caem a marca (logo + assinatura) e a seta. */
async function medirCarrossel({ layout, classes = '' } = {}) {
  const { html: h } = render.montarHtml({
    clienteId: cliente.id, templateHtml: html('carrossel/tpl-carrossel-01.html'), largura: 1080, altura: 1350,
    valores: { texto: 'um quadro', assinatura: 'Dr. Layout' }, layout, classes,
  });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.setContent(h);
  const r = await p.evaluate(`(() => {
    const caixa = (el) => { const b = el.getBoundingClientRect(); return getComputedStyle(el).display === 'none' ? 'oculto' : { x: Math.round(b.left), y: Math.round(b.top * 2) / 2, h: Math.round(b.height) }; };
    return { marca: caixa(document.querySelector('[data-elemento="logo"]')), seta: caixa(document.querySelector('[data-elemento="seta"]')), semSeta: document.body.classList.contains('sem-seta') };
  })()`);
  await p.close();
  return r;
}

test('carrossel sem nada mudado: logo e seta onde o rodapé antigo punha', async () => {
  const r = await medirCarrossel();
  assert.deepEqual(r.marca, { x: 83, y: 1221, h: 87 });
  assert.deepEqual(r.seta, { x: 906, y: 1242.5, h: 44 });
  assert.equal(r.semSeta, false);
});

test('carrossel: a logo vai para onde a peça mandou, no tamanho pedido', async () => {
  const r = await medirCarrossel({ layout: render.layoutDaPeca({}, { logo: { x: 700, y: 60, altura: 50 } }) });
  assert.deepEqual(r.marca, { x: 700, y: 60, h: 50 });
});

test('carrossel: seta desligada sai da arte e dá o lugar dela à assinatura', async () => {
  const r = await medirCarrossel({ layout: render.layoutDaPeca({}, { seta: { visivel: false } }) });
  assert.equal(r.seta, 'oculto');
  assert.equal(r.semSeta, true);
});

// Achado em 26/09/2026 (Story 4.2): o "tamanho" do estúdio só chegava ao PNG para headline,
// destaque e apoio — o texto do carrossel, a assinatura e o selo apareciam no tamanho pedido na
// prévia e voltavam ao do modelo no PNG.
test('o tamanho do estúdio vale no PNG para QUALQUER texto (carrossel)', async () => {
  const { html: h } = render.montarHtml({
    clienteId: cliente.id, templateHtml: html('carrossel/tpl-carrossel-01.html'), largura: 1080, altura: 1350,
    valores: { texto: 'um quadro', assinatura: 'Dr. Layout' }, corpos: { texto: 60, assinatura: 22 },
  });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.setContent(h);
  const r = await p.evaluate(`[getComputedStyle(document.querySelector('[data-slot="texto"]')).fontSize, getComputedStyle(document.querySelector('[data-slot="assinatura"]')).fontSize]`);
  await p.close();
  assert.deepEqual(r, ['60px', '22px']);
});
