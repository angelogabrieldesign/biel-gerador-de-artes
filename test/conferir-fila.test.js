'use strict';

/**
 * A conferência dos cards da FILA de cadastro (09/11/2026, "pode fazer o item 1"): cada layout é desenhado
 * como um modelo de um card só, COMO O DONO VÊ (cores e fontes do Figma) e com a foto e o PNG do MESMO card
 * no Figma. Figma e navegador são falsos aqui; a base é temporária.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-fila-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');

const base = require('../src/core/store/base.js');
const { conferirLayouts, LIMITE } = require('../src/core/previa.js');
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('fila-ana', 'Dra. Ana', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'fila-ana'").id;

const layouts = [
  { posicao: 'card-1', nome: 'Capa', largura: 1080, altura: 1350, elementos: [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1' }], estilos: { titulo_1: { corpo: 80 } } },
  { posicao: 'card-2', nome: 'Miolo', largura: 1080, altura: 1350, elementos: [{ id: 'el-1', tipo: 'foto' }] },
];

function falsos(medidas) {
  const chamadas = [];
  return {
    chamadas,
    deps: {
      pngsDoFigma: async (url, largura) => { chamadas.push(['pngs', url, largura]); return [Buffer.from('png1'), Buffer.from('png2')]; },
      fotosDoFigma: async (url, largura) => { chamadas.push(['fotos', url, largura]); return [null, '/tmp/foto-card-2.png']; },
      previa: async (o) => {
        chamadas.push(['previa', o]);
        const i = Number(o.modelo.codigo.slice(-2)) - 1;
        return { cards: [{ card: 1, figma: { foraDaFoto: medidas[i], diferenca: 99, destaque: `/tmp/d${i + 1}.png`, regioes: [] } }] };
      },
    },
  };
}

test('cada card vira um modelo de um card só, desenhado como o dono vê, com a foto e o PNG do mesmo card', async () => {
  const f = falsos([1.4, 7.1]);
  const r = await conferirLayouts({ figma: 'https://figma/x', layouts, slug: 'fila-ana' }, f.deps);
  assert.deepEqual(f.chamadas.filter((c) => c[0] !== 'previa').map((c) => c[0]), ['pngs', 'fotos'], 'o Figma é chamado uma vez para a fila toda');
  const previas = f.chamadas.filter((c) => c[0] === 'previa').map((c) => c[1]);
  assert.equal(previas.length, 2);
  const [p1, p2] = previas;
  assert.equal(p1.fiel, true, 'como o dono vê: cores e fontes do Figma');
  assert.equal(p1.modelo.criado_para, ana, 'o dono é o cliente da conferência');
  assert.equal(p1.modelo.tipo, 'estatico', 'um card só');
  assert.deepEqual(p1.modelo.elementos, layouts[0].elementos);
  assert.deepEqual(p1.modelo.estilos, layouts[0].estilos);
  assert.equal(p1.pngsDoFigma[0].toString(), 'png1');
  assert.equal(p2.pngsDoFigma[0].toString(), 'png2', 'o card 2 compara com o PNG do card 2');
  assert.deepEqual(p2.fotosPorCard, ['/tmp/foto-card-2.png'], 'com a foto do card 2 no Figma');
  assert.match(p1.modelo.html_path, /tpl-carrossel-branco\.html$/);
  assert.deepEqual(r.map((x) => [x.posicao, x.medida, x.passou]), [['card-1', 1.4, true], ['card-2', 7.1, false]], 'a medida é fora da foto, contra o limite');
  assert.equal(r[1].limite, LIMITE);
  assert.equal(r[1].destaque, '/tmp/d2.png');
});

test('card sem PNG no Figma leva erro e não é desenhado; sem cliente pedido, usa o primeiro ativo', async () => {
  const f = falsos([1, 1]);
  f.deps.pngsDoFigma = async () => [Buffer.from('png1'), null];
  const r = await conferirLayouts({ figma: 'https://figma/x', layouts }, f.deps);
  assert.equal(f.chamadas.filter((c) => c[0] === 'previa').length, 1);
  assert.equal(f.chamadas.find((c) => c[0] === 'previa')[1].slug, 'fila-ana');
  assert.match(r[1].erro, /PNG/);
});

test('a seção mistura formatos: a capa 9:16 é desenhada na tela em branco da capa, no tamanho dela', async () => {
  const f = falsos([1, 1]);
  const capa = { posicao: 'card-2', nome: 'Capa Reels', largura: 1080, altura: 1920, elementos: [{ id: 'el-1', tipo: 'foto' }] };
  await conferirLayouts({ figma: 'https://figma/x', layouts: [layouts[0], capa], slug: 'fila-ana' }, f.deps);
  const [p1, p2] = f.chamadas.filter((c) => c[0] === 'previa').map((c) => c[1]);
  assert.match(p1.modelo.html_path, /carrossel[\\/]tpl-carrossel-branco\.html$/);
  assert.match(p2.modelo.html_path, /capa[\\/]tpl-capa-branco\.html$/);
  assert.deepEqual([p2.modelo.largura, p2.modelo.altura], [1080, 1920]);
});
