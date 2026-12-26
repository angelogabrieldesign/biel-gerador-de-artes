'use strict';

/**
 * Os modelos de card (Epic 011, Story 11.1, 22/10/2026): o layout de UM card, geral ou do cliente, e o
 * card que recebe uma cópia dele (`quadro.layout`) — o render, os campos e as formas seguem a cópia.
 * Base e dados isolados.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-de-card-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
process.env.GERADOR_ELEMENTOS = path.join(TMP, 'raiz', 'dados', 'elementos');

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const render = require('../src/core/render.js');
const mc = require('../src/core/modelos-de-card.js');

base.abrir();
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('dra', 'Dra. A', 1)");
const ID = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra'").id;

// um corpo com número grande, título e apoio — o layout de um card do Figma
const LAYOUT = {
  largura: 1080, altura: 1350,
  elementos: [
    { id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 1080, altura: 1350, fundo: { tipo: 'cor', cor: '#f2efe9', alfa: 100 } },
    { id: 'el-2', tipo: 'texto', slot: 'titulo_1', x: 120, y: 400, largura: 840, corpo: 80, cor: '#222222' },
    { id: 'el-3', tipo: 'texto', slot: 'apoio_3', x: 120, y: 700, largura: 840, corpo: 40, cor: '#444444' },
  ],
  estilos: null,
  slots: [{ slot: 'titulo_1', tipo: 'texto', uma_linha: false }],
  origem: { modelo: 'tpl-x', posicao: 'card-3' },
};

test('guardar no cliente e no geral, listar, renomear e apagar com DELETE de verdade', () => {
  const r = mc.guardar({ cliente: 'dra' }, 'Corpo com número', { layout: LAYOUT, papel: 'corpo' });
  assert.equal(r.onde, 'cliente');
  assert.deepEqual(r.slots.map((s) => s.slot), ['titulo_1', 'apoio_3']); // o campo que o layout usa entra, com a definição quando há
  assert.equal(r.temFoto, false);
  assert.throws(() => mc.guardar({ cliente: 'dra' }, 'corpo COM numero', { layout: LAYOUT }), /já existe/);
  mc.guardar({ geral: true }, 'CTA geral', { layout: LAYOUT, papel: 'cta' });
  const tudo = mc.listarTudo('dra');
  assert.deepEqual(tudo.marca.map((i) => [i.nome, i.papel]), [['Corpo com número', 'corpo']]);
  assert.deepEqual(tudo.geral.map((i) => [i.nome, i.papel]), [['CTA geral', 'cta']]);
  assert.ok(fs.existsSync(path.join(process.env.GERADOR_RAIZ_DADOS, 'dados', 'modelos-de-card', 'cta-geral.json')));
  mc.renomear({ cliente: 'dra' }, 'Corpo com número', 'Corpo número grande');
  assert.deepEqual(mc.listar({ cliente: 'dra' }).map((i) => i.nome), ['Corpo número grande']);
  mc.remover({ cliente: 'dra' }, 'Corpo número grande');
  assert.equal(base.consultarUm("SELECT COUNT(*) n FROM marca_token WHERE cliente_id = ? AND grupo = 'modelosDeCard'", ID).n, 0);
  mc.remover({ geral: true }, 'CTA geral');
  assert.equal(mc.listar({ geral: true }).length, 0);
});

test('o card recebe uma CÓPIA: mudar ou apagar o modelo de card não mexe no card', () => {
  mc.guardar({ geral: true }, 'Corpo A', { layout: LAYOUT });
  const copia = mc.paraOCard({ geral: true }, 'Corpo A');
  assert.equal(copia.nome, 'Corpo A');
  mc.remover({ geral: true }, 'Corpo A');
  assert.equal(copia.elementos.length, 3);
  copia.elementos[0].x = 999;
  assert.equal(LAYOUT.elementos[0].x, 0);
});

test('layoutDoQuadro: o layout próprio do card vence a posição do modelo, em qualquer card', () => {
  const m = { elementos: [{ id: 'm-1', tipo: 'texto', slot: 'titulo_1' }], posicoes: { final: { elementos: [{ id: 'f-1', tipo: 'texto', slot: 'titulo_1' }] } }, slots: [{ slot: 'titulo_1', tipo: 'texto' }] };
  assert.equal(modelos.layoutDoQuadro(m, { atual: 3, total: 3 }).posicao, 'final');
  const l = modelos.layoutDoQuadro(m, { atual: 3, total: 3, layout: LAYOUT });
  assert.equal(l.posicao, 'proprio');
  assert.deepEqual(l.elementos.map((e) => e.id), ['el-1', 'el-2', 'el-3']);
  // sem camadas, o próprio não vale (cai na posição)
  assert.equal(modelos.layoutDoQuadro(m, { atual: 3, total: 3, layout: { elementos: [] } }).posicao, 'final');
  // os campos: os do modelo + os que só o layout do card tem
  const campos = modelos.slotsDoQuadro(m, { atual: 2, total: 3, layout: { ...LAYOUT, slots: mc.slotsDoLayout(LAYOUT.elementos, LAYOUT.slots) } });
  assert.deepEqual(campos.map((s) => s.slot), ['titulo_1', 'apoio_3']);
});

test('o render desenha o card com o layout próprio, mesmo num modelo sem posições', () => {
  const html = fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-branco.html'), 'utf8');
  const { html: saida } = render.montarHtml({
    clienteId: ID, templateHtml: html, largura: 1080, altura: 1350,
    valores: { titulo_1: 'Três sinais', apoio_3: 'de que é hora' },
    elementos: [{ id: 'm-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, corpo: 30 }],
    quadro: { atual: 2, total: 3, layout: LAYOUT },
  });
  assert.match(saida, /data-slot="apoio_3"/);
  assert.match(saida, /de que é hora/);
  assert.match(saida, /#f2efe9/i);
});

test('recusa: nome vazio, layout sem camadas, onde inválido', () => {
  assert.throws(() => mc.guardar({ geral: true }, '  ', { layout: LAYOUT }), /dê um nome/);
  assert.throws(() => mc.guardar({ geral: true }, 'Vazio', { layout: { elementos: [] } }), /não tem camadas/);
  assert.throws(() => mc.listar({ cliente: 'ninguem' }), /não está cadastrado/);
  assert.throws(() => mc.listar({}), /diga onde/);
});

test('assar (11.3): o ajuste do card (posição, caixa e cor das formas) vai para o layout guardado', () => {
  const r = mc.guardar({ geral: true }, 'Ajustado', { layout: LAYOUT, ajustes: { caixas: { titulo_1: { dx: 30, dy: -20, largura: 700 } }, coresElementos: { 'el-1': '#112233' } } });
  const t = r.elementos.find((e) => e.slot === 'titulo_1');
  assert.deepEqual([t.x, t.y, t.largura], [150, 380, 700]);
  assert.equal(r.elementos.find((e) => e.slot === 'apoio_3').x, 120, 'o que ele não mexeu fica');
  assert.match(JSON.stringify(r.elementos.find((e) => e.id === 'el-1')), /#112233/i);
  assert.equal(LAYOUT.elementos[1].x, 120, 'o layout de origem não muda');
  mc.remover({ geral: true }, 'Ajustado');
});
