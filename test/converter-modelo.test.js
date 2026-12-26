'use strict';

/**
 * Duplicar trocando o tipo, com adaptação (Story 8.31, 19/10/2026). Pedido dele: "estatico pode virar capa
 * reels e etc! […] quando um carrossel for virar estatico ou capa de reels, a pessoa escolha qual card é
 * para virar e fica adaptado". Pasta de modelos e base isoladas: o teste nunca toca os reais.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-converter-'));
// Só os modelos versionados: o que ele cria e apaga no app não muda o catálogo do teste.
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(PASTA);
fs.cpSync(path.join(__dirname, 'fixtures/modelos'), PASTA, { recursive: true });
process.env.GERADOR_TEMPLATES = PASTA;
const BASE_TESTE = path.join(os.tmpdir(), `gerador-converter-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const modelos = require('../src/core/modelos.js');
const conv = require('../src/core/converter-modelo.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
  fs.rmSync(PASTA, { recursive: true, force: true });
});

modelos.sincronizar();
const hash = (arq) => crypto.createHash('sha1').update(fs.readFileSync(arq)).digest('hex');
const lerJson = (tipo, codigo) => JSON.parse(fs.readFileSync(path.join(PASTA, tipo, `${codigo}.json`), 'utf8'));
const porId = (lista, id) => lista.find((e) => e.id === id);

test('estático vira capa de reels: 1080×1920, tela em branco da capa, e o original intacto', () => {
  const antes = hash(path.join(PASTA, 'estatico/tpl-card-08.json'));
  const copia = modelos.duplicar('tpl-card-08', { nome: 'Card no reels', tipo: 'capa' });

  assert.match(copia.codigo, /^tpl-capa-\d+$/, 'código da capa, não do card');
  assert.equal(copia.tipo, 'capa');
  assert.equal(copia.largura, 1080);
  assert.equal(copia.altura, 1920);
  assert.deepEqual(copia.avisos, []);
  const json = lerJson('capa', copia.codigo);
  assert.equal(json.base, 'tpl-capa-branco');
  assert.equal(json.figma, undefined, 'a comparação com o Figma era do formato antigo');
  assert.deepEqual(json.convertido_de, { codigo: 'tpl-card-08', tipo: 'estatico' });
  assert.equal(hash(path.join(PASTA, 'estatico/tpl-card-08.json')), antes, 'o original não muda');
});

test('a adaptação: o fundo e a faixa do topo encostam na borda; o título fica na área que o perfil mostra', () => {
  const copia = modelos.duplicar('tpl-card-08', { nome: 'Card adaptado', tipo: 'capa' });
  const fundo = porId(copia.elementos, 'el-1');
  assert.deepEqual([fundo.y, fundo.altura], [0, 1920], 'o fundo cobre a capa inteira');
  const faixa = porId(copia.elementos, 'el-2');
  assert.equal(faixa.y, 0, 'a faixa do topo continua no topo');
  const titulo = porId(copia.elementos, 'el-3');
  assert.ok(titulo.y >= conv.AREA_SEGURA.capa.y, `o título (y ${titulo.y}) fica dentro do recorte do perfil`);
  assert.ok(titulo.y + titulo.altura <= faixa.y + faixa.altura, 'e continua sobre a faixa');
  const original = modelos.porCodigo('tpl-card-08');
  for (const e of copia.elementos.filter((x) => x.tipo === 'texto')) {
    assert.equal(e.corpo, porId(original.elementos, e.id).corpo, `o tamanho da letra de ${e.id} não muda`);
  }
});

test('ida e volta: capa → estático devolve as posições do estático (±1 px)', () => {
  const capa = modelos.duplicar('tpl-card-08', { nome: 'ida', tipo: 'capa' });
  const volta = modelos.duplicar(capa.codigo, { nome: 'volta', tipo: 'estatico' });
  assert.equal(volta.altura, 1350);
  assert.match(volta.codigo, /^tpl-card-\d+$/);
  const original = modelos.porCodigo('tpl-card-08');
  for (const e of original.elementos) {
    const v = porId(volta.elementos, e.id);
    assert.ok(Math.abs(v.y - e.y) <= 1, `${e.id}: y ${e.y} → ${v.y}`);
    if (e.altura) assert.ok(Math.abs(v.altura - e.altura) <= 1, `${e.id}: altura ${e.altura} → ${v.altura}`);
  }
});

test('carrossel vira estático a partir do card escolhido, sem as outras posições', () => {
  const origem = modelos.porCodigo('tpl-carrossel-02');
  const copia = modelos.duplicar('tpl-carrossel-02', { nome: 'Final vira post', tipo: 'estatico', posicao: 'final' });
  assert.equal(copia.tipo, 'estatico');
  assert.equal(copia.altura, 1350);
  const json = lerJson('estatico', copia.codigo);
  assert.equal(json.posicoes, undefined);
  assert.equal(json.base, 'tpl-card-branco');
  assert.deepEqual(json.convertido_de, { codigo: 'tpl-carrossel-02', tipo: 'carrossel', card: 'final' });
  assert.deepEqual(json.elementos.map((e) => [e.id, e.y]), origem.posicoes.final.elementos.map((e) => [e.id, e.y]), 'mesmo tamanho: o layout do final vem igual');
});

test('carrossel vira capa a partir da capa dele, adaptada', () => {
  const copia = modelos.duplicar('tpl-carrossel-02', { nome: 'Capa vira reels', tipo: 'capa', posicao: 'capa' });
  assert.equal(copia.altura, 1920);
  assert.equal(porId(copia.elementos, 'el-1').altura, 1920, 'o fundo cobre a capa inteira');
  const fotoDeBaixo = porId(copia.elementos, 'el-4');
  assert.equal(fotoDeBaixo.y + fotoDeBaixo.altura, 1920, 'a foto que encostava embaixo continua embaixo');
});

test('recusas com frase clara: virar carrossel, modelo em HTML, card que não existe, tipo inventado', () => {
  assert.throws(() => modelos.duplicar('tpl-card-08', { nome: 'x', tipo: 'carrossel' }), /não viram carrossel/);
  assert.throws(() => modelos.duplicar('tpl-card-01', { nome: 'x', tipo: 'capa' }), /desenhado em HTML/);
  assert.throws(() => modelos.duplicar('tpl-carrossel-02', { nome: 'x', tipo: 'capa', posicao: 'card-9' }), /não tem o card "card-9".*capa/);
  assert.throws(() => modelos.duplicar('tpl-card-08', { nome: 'x', tipo: 'story-x' }), /não existe/);
});

test('mesmo tipo continua o duplicar de sempre (sem conversão, sem avisos)', () => {
  const copia = modelos.duplicar('tpl-card-08', { nome: 'mesmo', tipo: 'estatico' });
  assert.equal(copia.avisos, undefined);
  assert.equal(lerJson('estatico', copia.codigo).figma?.frame, 'Exemplo');
});

test('tipos e cards que a tela oferece', () => {
  // como o canal da tela: lido da pasta (a base não guarda a `base` do modelo)
  const daPasta = (codigo) => modelos.lerDaPasta().find((m) => m.codigo === codigo);
  assert.deepEqual(conv.tiposPermitidos(daPasta('tpl-card-08')), ['estatico', 'capa']);
  assert.deepEqual(conv.tiposPermitidos(daPasta('tpl-card-01')), ['estatico']);
  assert.deepEqual(conv.tiposPermitidos(daPasta('tpl-carrossel-02')), ['carrossel', 'estatico', 'capa']);
  assert.deepEqual(conv.cardsDoCarrossel(daPasta('tpl-carrossel-02')).map((c) => c.posicao), ['capa', 'miolo', 'final']);
  // card a card: o card 2 é o miolo do modelo
  const cardACard = { posicoes: { 'card-1': {}, 'card-3': {}, 'card-4': {} } };
  assert.deepEqual(conv.cardsDoCarrossel(cardACard).map((c) => [c.posicao, c.rotulo]), [['card-1', 'Card 1'], ['miolo', 'Card 2'], ['card-3', 'Card 3'], ['card-4', 'Card 4']]);
});

test('o que sai da tela volta para dentro e vira aviso', () => {
  // um @ no topo da capa, fora do recorte do perfil: no estático ele cairia acima da tela
  const { elementos, avisos } = conv.adaptarElementos(
    [{ id: 'el-9', tipo: 'arroba', x: 40, y: 60, corpo: 26 }],
    { tipo: 'capa', altura: 1920 },
    { tipo: 'estatico', altura: 1350 },
  );
  assert.ok(elementos[0].y >= 0 && elementos[0].y < 1350, `y ${elementos[0].y} dentro da tela`);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /@ do cliente.*trazido para dentro/);
});
