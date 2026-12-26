'use strict';

/**
 * O padrão universal de briefing (docs/PADRAO-BRIEFING-BIEL.md, 06/12/2026). Pedido dele: "definir o
 * melhor briefing para o Biel ler … um padrão universal que é o melhor caminho para não falhar na
 * leitura". Com a 1ª linha "BRIEFING BIEL v1", nada é adivinhado: cada rótulo diz o que a linha é.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../src/core/briefing-padrao.js');
const frase = require('../src/core/frase.js');
const { ESTATICO, CAPA, CARROSSEL, FOTO_ID } = require('./fixtures/briefings-padrao.js');

test('só é o padrão com "BRIEFING BIEL v1" na 1ª linha (a copy antiga segue nas heurísticas)', () => {
  assert.equal(b.ehPadrao(CARROSSEL), true);
  assert.equal(b.ehPadrao(`\n  briefing biel v1\nTIPO: capa`), true);
  assert.equal(b.ehPadrao('Card 1: TÍTULO: algo\nBRIEFING BIEL v1'), false);
  assert.equal(b.ehPadrao('TÍTULO: sem cabeçalho'), false);
  assert.equal(b.ehPadrao(null), false);
});

test('carrossel: cabeçalho, 4 cards com cada rótulo no lugar, e a legenda fora da arte', () => {
  const r = b.ler(CARROSSEL);
  assert.deepEqual(r.cabecalho, { cliente: 'loja', tipo: 'carrossel', data: '2026-12-10', peca: '3 erros de modelagem' });
  assert.equal(r.cards.length, 4);
  assert.deepEqual(r.cards[0], { numero: 1, titulo: '3 erros de modelagem', destaque: 'que estragam a sua impressão', textos: [], cta: null, foto: { tipo: 'drive', id: FOTO_ID }, soTexto: false, nota: null });
  assert.deepEqual({ t: r.cards[1].textos, so: r.cards[1].soTexto, f: r.cards[1].foto }, { t: ['Abaixo de 0,8 mm a peça quebra na mão.'], so: true, f: null });
  assert.deepEqual(r.cards[2].foto, { tipo: 'ia', texto: 'duas peças impressas encaixadas, fundo preto, luz azul' });
  assert.deepEqual({ cta: r.cards[3].cta, f: r.cards[3].foto }, { cta: 'Peça seu orçamento — link na bio', f: { tipo: 'acervo' } });
  assert.equal(r.legenda, 'Salva para não errar na próxima. #impressao3d #loja');
  assert.equal(r.referencia, 'https://www.figma.com/design/abc/ref');
  assert.deepEqual(r.avisos, []);
  assert.ok(!JSON.stringify(r.cards).includes('#impressao3d'), 'a legenda não entra em card nenhum');
});

test('estático e capa dispensam a linha CARD 1; a NOTA fica fora da arte', () => {
  const e = b.ler(ESTATICO);
  assert.equal(e.cards.length, 1);
  assert.deepEqual({ t: e.cards[0].titulo, d: e.cards[0].destaque, x: e.cards[0].textos, c: e.cards[0].cta, n: e.cards[0].nota }, { t: 'Sua landing page', d: 'precisa vender sozinha', x: ['Design, texto e velocidade trabalhando juntos.'], c: 'Fale comigo — link na bio', n: 'usar a foto de perfil verde' });
  const c = b.ler(CAPA);
  assert.deepEqual({ tipo: c.cabecalho.tipo, n: c.cards.length, f: c.cards[0].foto }, { tipo: 'capa', n: 1, f: { tipo: 'drive', id: FOTO_ID } });
  assert.deepEqual(c.avisos, []);
});

test('rótulo sem acento e em minúscula vale igual; linha sem rótulo continua o rótulo de cima', () => {
  const r = b.ler('briefing biel v1\ncliente: estudioexemplo\ntipo: Capa\n\ntitulo: Primeira linha\nsegunda linha do título\nso texto');
  assert.equal(r.cabecalho.tipo, 'capa');
  assert.equal(r.cards[0].titulo, 'Primeira linha\nsegunda linha do título');
  assert.equal(r.cards[0].soTexto, true);
});

test('o que falta vira aviso, nunca chute: tipo inválido, card sem título, link fora do lugar, vídeo em FOTO', () => {
  const r = b.ler(`BRIEFING BIEL v1
CLIENTE: loja
TIPO: story

CARD 1
TEXTO: sem título aqui https://exemplo.com/link
FOTO: https://drive.google.com/file/d/${FOTO_ID}/view?video.mp4

CARD 2
TÍTULO: ok
FOTO: qualquer coisa`);
  const ondes = r.avisos.map((a) => `${a.card ?? '-'}·${a.rotulo}`);
  assert.ok(ondes.includes('-·TIPO'), ondes.join(' '));
  assert.ok(ondes.includes('1·TÍTULO'), ondes.join(' '));
  assert.ok(ondes.includes('1·TEXTO'), ondes.join(' '));
  assert.ok(ondes.includes('1·FOTO'), ondes.join(' '));
  assert.ok(ondes.includes('2·FOTO'), ondes.join(' '));
  assert.equal(r.cards[0].foto, null, 'vídeo não vira foto');
  assert.ok(!r.cards[0].textos.join(' ').includes('https://'), 'o link sai do texto da arte');
  for (const a of r.avisos) assert.ok(a.problema && a.fazer, `aviso completo: ${JSON.stringify(a)}`);
});

test('FOTO: sem foto e pasta; a pasta vale para a peça inteira', () => {
  const r = b.ler(`BRIEFING BIEL v1\nTIPO: carrossel\nCARD 1\nTÍTULO: a\nFOTO: sem foto\nCARD 2\nTÍTULO: b\nFOTO: pasta: https://drive.google.com/drive/folders/${FOTO_ID}`);
  assert.deepEqual({ so: r.cards[0].soTexto, f: r.cards[0].foto }, { so: true, f: null });
  assert.deepEqual(r.cards[1].foto, { tipo: 'pasta', id: FOTO_ID });
  assert.deepEqual(r.pasta, { id: FOTO_ID, url: `https://drive.google.com/drive/folders/${FOTO_ID}` });
});

test('campos: cada rótulo vai para o campo do modelo, sem cortar a frase por adivinhação', () => {
  const card = { titulo: 'A massa que descansava', destaque: 'virou o pão que faltava', textos: ['primeiro apoio', 'segundo apoio', 'terceiro'], cta: 'Link na bio' };
  // modelo do Figma: títulos e apoios
  const figma = [{ slot: 'titulo_1', tipo: 'texto' }, { slot: 'apoio_1', tipo: 'texto' }, { slot: 'apoio_2', tipo: 'texto' }, { slot: 'autor_handle', tipo: 'texto' }];
  assert.deepEqual(b.paraCampos(card, figma), { titulo_1: 'A massa que descansava\nvirou o pão que faltava', apoio_1: 'primeiro apoio', apoio_2: 'segundo apoio\nterceiro\nLink na bio' });
  // modelo antigo: headline + destaque na faixa
  const antigo = [{ slot: 'headline', tipo: 'texto' }, { slot: 'destaque', tipo: 'texto' }];
  assert.deepEqual(b.paraCampos({ titulo: 'Mais tempo de forno', destaque: 'não significa melhor' }, antigo), { headline: 'Mais tempo de forno', destaque: 'não significa melhor' });
  // com titulo_2, o destaque vai para ele
  const dois = [{ slot: 'titulo_1', tipo: 'texto' }, { slot: 'titulo_2', tipo: 'texto' }];
  assert.deepEqual(b.paraCampos({ titulo: 'Imprimi um totem', destaque: 'de 1,20 m' }, dois), { titulo_1: 'Imprimi um totem', titulo_2: 'de 1,20 m' });
  // sem campo de título, o título vai para o 1º apoio
  assert.deepEqual(b.paraCampos({ titulo: 'T', textos: ['x'] }, [{ slot: 'apoio_1', tipo: 'texto' }, { slot: 'apoio_2', tipo: 'texto' }]), { apoio_1: 'T', apoio_2: 'x' });
});

test('frase.dividir: o texto do card com rótulos vai pelo padrão; sem rótulos, as heurísticas de antes', () => {
  const campos = [{ slot: 'headline', tipo: 'texto', obrigatorio: true, max_caracteres: 40 }, { slot: 'destaque', tipo: 'texto', max_caracteres: 40 }];
  const marcado = b.textoDoCard({ titulo: 'Sem virada nenhuma aqui', destaque: 'tudo no destaque' });
  assert.match(marcado, /^TÍTULO: /);
  assert.deepEqual(frase.dividir(marcado, campos), { headline: 'Sem virada nenhuma aqui', destaque: 'tudo no destaque' });
  // a copy antiga continua cortando pela dobradiça
  assert.deepEqual(Object.keys(frase.dividir('A massa que descansava virou o pão que faltava', campos)).sort(), ['destaque', 'headline']);
});

test('ClickUp: a descrição no padrão vira quadros, fotos, só texto e pedido de foto, sem heurística', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const a = textoDaArte(CARROSSEL, 'carrossel');
  assert.equal(a.quadros.length, 4);
  assert.match(a.quadros[0], /^TÍTULO: 3 erros de modelagem\nDESTAQUE: que estragam/);
  assert.deepEqual(a.fotos, [FOTO_ID, null, null, null]);
  assert.deepEqual(a.soTexto, [false, true, false, false]);
  assert.deepEqual(a.fotoPedida.map((p) => p?.tipo || null), [null, null, 'fora', 'cliente']);
  assert.equal(a.texto, '3 erros de modelagem', 'a lista mostra o título, sem rótulo');
  const e = textoDaArte(ESTATICO, 'estatico');
  assert.equal(e.quadros, null);
  assert.match(e.marcado, /^TÍTULO: Sua landing page\nDESTAQUE: precisa vender sozinha/);
});

test('app de Design: o "texto" da demanda no padrão vira os cards', () => {
  const d = require('../src/core/demandas-do-design.js');
  const v = d.validar({ contrato: 'biel-demanda', versao: 1, id: 'x1', cliente: 'loja', tipo: 'carrossel', texto: CARROSSEL, cards: [{ texto: 'ignorado' }] });
  const dem = d.paraDemanda(v, 'loja');
  assert.equal(dem.quadros.length, 4);
  assert.match(dem.quadros[2], /^TÍTULO: 2\. Sem tolerância/);
  assert.deepEqual(dem.quadrosSoTexto, [false, true, false, false]);
  assert.equal(dem.titulo, '3 erros de modelagem');
});

test('CLI "briefing conferir": pronto sai com 0; com o que acertar, lista e sai com 1', () => {
  const { spawnSync } = require('node:child_process');
  const path = require('node:path');
  const cli = path.join(__dirname, '..', 'src/cli/index.js');
  const ok = spawnSync(process.execPath, [cli, 'briefing', 'conferir', '-'], { input: CARROSSEL, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /pronto para o Biel/);
  const ruim = spawnSync(process.execPath, [cli, 'briefing', 'conferir', '-'], { input: 'BRIEFING BIEL v1\nTIPO: carrossel\nCARD 1\nTEXTO: sem título', encoding: 'utf8' });
  assert.equal(ruim.status, 1);
  assert.match(ruim.stdout, /card 1 · TÍTULO · card sem título/);
});

test('copy antiga que começa por "Texto:" não é tomada pelo padrão (só os rótulos em MAIÚSCULA do card)', () => {
  const campos = [{ slot: 'headline', tipo: 'texto', obrigatorio: true, max_caracteres: 60 }];
  const r = frase.dividir('Texto: a copy antiga do jeito de sempre', campos);
  assert.match(r.headline || '', /a copy antiga/, JSON.stringify(r));
});
