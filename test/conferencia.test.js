'use strict';

/**
 * A conferência sem DOM (Story 9.3a, Epic 009, 20/10/2026): as regras da 8.10 que não medem o
 * documento, numa função pura do núcleo, para o lote gravar e a revisão mostrar sem abrir o estúdio.
 *
 * Teste de CARACTERIZAÇÃO, como o do modelo na 9.1a: `regraDoEstudio` é a transcrição LITERAL das
 * linhas sem DOM de `conferirPeca` (src/ui/render/app.js, 8.10) — texto, gravidade e ordem.
 *
 * Desde a 9.3b o estúdio chama `conferirEstado` com `doDom` (o texto que sobra e as fontes, que só ele
 * mede). As transcrições FICAM: `conferirPecaDeAntes` é a função inteira do estúdio até a 9.3b (app.js
 * 3277–3321 do HEAD e1ecc64), com o que o DOM media passado como entrada — é a prova do AC 1 da 9.3b
 * ("idêntico ao de antes: textos, gravidade, ordem por card"). A regra não volta para app.js:
 * test/tela-sem-regra-da-conferencia.test.js.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conferirEstado, hexDaPaleta } = require('../src/core/conferencia.js');

const ENQUADRAMENTO_PADRAO = { zoom: 100, x: 50, y: 20, dx: 0, dy: 0, giro: 0 };

/** app.js 3290–3317, sem as linhas que leem o DOM (texto que sobra, fontes que faltam). */
function regraDoEstudio({ estado, modelo, medidas, paleta }) {
  const lista = [];
  const L = modelo?.largura || 1080;
  const A = modelo?.altura || 1350;
  const temSlotDeFoto = (modelo?.slots || []).some((s) => s.tipo === 'imagem');
  const carrossel = (modelo?.tipo || 'capa') === 'carrossel';
  const nome = (i) => (carrossel ? `Card ${i + 1}` : 'A peça');
  const cards = carrossel ? estado.quadros.map((q, i) => ({ i, q, foto: medidas[i] })) : [{ i: 0, q: estado, foto: medidas[0] }];
  for (const c of cards) {
    const q = c.q || {};
    const valores = q.valores || {};
    if (carrossel && !Object.values(valores).some((v) => String(v || '').trim())) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: sem texto` });
    if (temSlotDeFoto && !q.soTexto && !q.foto) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: sem foto escolhida (sai com a foto da tela)` });
    if (!q.soTexto && c.foto?.largura && c.foto?.altura) {
      const zoom = ((q.enquadramento || ENQUADRAMENTO_PADRAO).zoom || 100) / 100;
      const escala = Math.max(L / c.foto.largura, A / c.foto.altura) * zoom;
      if (escala >= 1.5) lista.push({ gravidade: 'erro', i: c.i, texto: `${nome(c.i)}: a foto tem ${c.foto.largura}×${c.foto.altura} e está ampliada ${escala.toFixed(1)}× — vai sair borrada` });
      else if (escala > 1.05) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: a foto está ampliada ${escala.toFixed(2)}× (${c.foto.largura}×${c.foto.altura})` });
    }
    const cores = new Set();
    for (const ef of Object.values(q.camadas?.efeitos || {})) for (const e of Object.values(ef || {})) if (e?.cor) cores.add(String(e.cor).toLowerCase());
    for (const e of q.elementosDoCard || []) for (const p of e.fundo?.paradas || []) if (/^#/.test(p.cor || '')) cores.add(String(p.cor).toLowerCase());
    for (const cor of cores) if (/^#[0-9a-f]{6}$/.test(cor) && !paleta.has(cor)) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: a cor ${cor} não é da paleta da marca` });
  }
  return lista;
}

const CAPA = { tipo: 'capa', largura: 1080, altura: 1350, slots: [{ slot: 'headline', tipo: 'texto' }, { slot: 'foto', tipo: 'imagem' }] };
const CARROSSEL = { ...CAPA, tipo: 'carrossel' };
const PALETA = ['#1a2b3c', '#C0FFEE'];
const so = (lista, g) => lista.filter((x) => x.gravidade === g).map((x) => x.texto);

test('foto ampliada 1,5× ou mais é ERRO, com as medidas e a escala no texto', () => {
  const r = conferirEstado({ estado: { foto: '7', valores: { headline: 'Oi' } }, modelo: CAPA, medidasDasFotos: [{ largura: 720, altura: 900 }], paleta: PALETA });
  assert.deepEqual(r, [{ gravidade: 'erro', card: 1, texto: 'A peça: a foto tem 720×900 e está ampliada 1.5× — vai sair borrada' }]);
});

test('ampliada acima de 1,05× e abaixo de 1,5× é AVISO; 1,05× exato não diz nada', () => {
  const r = conferirEstado({ estado: { foto: '7', valores: { headline: 'Oi' } }, modelo: CAPA, medidasDasFotos: [{ largura: 900, altura: 1125 }], paleta: PALETA });
  assert.deepEqual(r, [{ gravidade: 'aviso', card: 1, texto: 'A peça: a foto está ampliada 1.20× (900×1125)' }]);
  // o zoom do corte conta: 1080 de largura com zoom 105% = 1,05 — não passa
  const limite = conferirEstado({ estado: { foto: '7', enquadramento: { zoom: 105 } }, modelo: CAPA, medidasDasFotos: [{ largura: 1080, altura: 1350 }], paleta: PALETA });
  assert.deepEqual(limite, []);
  const comZoom = conferirEstado({ estado: { foto: '7', enquadramento: { zoom: 150 } }, modelo: CAPA, medidasDasFotos: [{ largura: 1080, altura: 1350 }], paleta: PALETA });
  assert.equal(comZoom[0].gravidade, 'erro');
});

test('card sem texto só existe no carrossel; card sem foto é aviso; card só texto não pede foto', () => {
  const estado = { quadros: [{ valores: { headline: '  ' }, foto: '1' }, { valores: { headline: 'B' }, foto: null }, { valores: { headline: 'C' }, soTexto: true }] };
  const r = conferirEstado({ estado, modelo: CARROSSEL, medidasDasFotos: [{ largura: 2000, altura: 2500 }, null, null], paleta: PALETA });
  assert.deepEqual(r, [
    { gravidade: 'aviso', card: 1, texto: 'Card 1: sem texto' },
    { gravidade: 'aviso', card: 2, texto: 'Card 2: sem foto escolhida (sai com a foto da tela)' },
  ]);
  const capaSemTexto = conferirEstado({ estado: { foto: '1', valores: {} }, modelo: CAPA, medidasDasFotos: [{ largura: 2000, altura: 2500 }], paleta: PALETA });
  assert.deepEqual(capaSemTexto, [], 'capa sem texto não é "sem texto" (a regra é do carrossel)');
});

test('cor fora da paleta é aviso; preto e branco sempre valem; a caixa da cor não importa', () => {
  const estado = {
    foto: '1',
    camadas: { efeitos: { headline: { sombra: { cor: '#FF0000' }, contorno: { cor: '#000000' } } } },
    elementosDoCard: [{ fundo: { paradas: [{ cor: '#c0ffee' }, { cor: '#FFFFFF' }, { cor: 'transparent' }] } }],
  };
  const r = conferirEstado({ estado, modelo: CAPA, medidasDasFotos: [{ largura: 2000, altura: 2500 }], paleta: PALETA });
  assert.deepEqual(r, [{ gravidade: 'aviso', card: 1, texto: 'A peça: a cor #ff0000 não é da paleta da marca' }]);
});

test('a nota do render (o lote inteiro, card nulo): não coube e fonte trocada são ERRO', () => {
  const r = conferirEstado({ estado: { foto: '1' }, modelo: CAPA, medidasDasFotos: [{ largura: 2000, altura: 2500 }], paleta: PALETA, nota: { coube: false, fonteTrocada: true } });
  assert.deepEqual(r, [
    { gravidade: 'erro', card: null, texto: 'o texto passou da caixa ou da arte' },
    { gravidade: 'erro', card: null, texto: 'a fonte não carregou — sai com outra' },
  ]);
  // `coube` ausente (lote antigo, sem nota) não é erro: só `false` é
  assert.deepEqual(conferirEstado({ estado: { foto: '1' }, modelo: CAPA, medidasDasFotos: [{ largura: 2000, altura: 2500 }], paleta: PALETA, nota: {} }), []);
});

test('foto sem medida (o PC, onde `fotos.medidas` é null): aviso de nitidez, nunca "tudo certo"', () => {
  const r = conferirEstado({ estado: { foto: '1' }, modelo: CAPA, medidasDasFotos: [null], paleta: PALETA });
  assert.deepEqual(r, [{ gravidade: 'aviso', card: 1, texto: 'A peça: não deu para medir a foto — confira a nitidez' }]);
  const sem = conferirEstado({ estado: { quadros: [{ valores: { headline: 'A' }, foto: '1' }] }, modelo: CARROSSEL, paleta: PALETA });
  assert.deepEqual(so(sem, 'aviso'), ['Card 1: não deu para medir a foto — confira a nitidez'], 'sem a lista de medidas também avisa');
});

test('hexDaPaleta: os tokens de cor do cliente (valor solto ou {valor}) + preto e branco', () => {
  assert.deepEqual([...hexDaPaleta({ a: '#AABBCC', b: { valor: '#112233' }, c: 'rgba(0,0,0,.5)' })].sort(), ['#000000', '#112233', '#aabbcc', '#ffffff']);
});

test('caracterização: 3 mil estados sorteados — a função nova diz o mesmo que a regra do estúdio', () => {
  let semente = 42;
  const acaso = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  const um = (xs) => xs[Math.floor(acaso() * xs.length)];
  const cores = ['#000000', '#ffffff', '#1a2b3c', '#c0ffee', '#ff0000', '#ABCDEF', 'transparent', null];
  const card = () => ({
    valores: um([{}, { headline: '' }, { headline: 'Oi' }, { apoio: ' x ' }]),
    foto: um([null, '', '12', '/fotos/a.jpg', 'auto']),
    soTexto: acaso() < 0.2,
    enquadramento: um([undefined, null, { zoom: 100 }, { zoom: 130 }, { zoom: 0 }]),
    camadas: um([undefined, {}, { efeitos: { headline: { sombra: { cor: um(cores) } } } }]),
    elementosDoCard: um([undefined, [], [{ fundo: { paradas: [{ cor: um(cores) }, { cor: um(cores) }] } }]]),
  });
  const medida = () => um([{ largura: 600, altura: 800 }, { largura: 1000, altura: 1300 }, { largura: 3000, altura: 4000 }, { largura: 1080, altura: 1350 }, { largura: 0, altura: 10 }]);
  for (let n = 0; n < 3000; n++) {
    const modelo = { ...(acaso() < 0.5 ? CARROSSEL : CAPA), largura: um([1080, undefined]), altura: um([1350, 1920, undefined]), slots: um([CAPA.slots, [{ slot: 'headline', tipo: 'texto' }]]) };
    const k = modelo.tipo === 'carrossel' ? 1 + Math.floor(acaso() * 5) : 1;
    const estado = modelo.tipo === 'carrossel' ? { quadros: Array.from({ length: k }, card) } : card();
    const medidas = Array.from({ length: k }, medida);
    const velho = regraDoEstudio({ estado, modelo, medidas, paleta: hexDaPaleta(PALETA) }).map((x) => ({ gravidade: x.gravidade, card: x.i + 1, texto: x.texto }));
    const novo = conferirEstado({ estado, modelo, medidasDasFotos: medidas, paleta: PALETA });
    assert.deepEqual(novo, velho, JSON.stringify({ estado, modelo, medidas }));
  }
});

/**
 * `conferirPeca` INTEIRA como era até a 9.3b (app.js 3277–3321 do HEAD e1ecc64), com o que vinha do DOM
 * (o texto que sobra e as fontes que faltam) como entrada de cada card. Não mexer: é o "antes".
 */
function conferirPecaDeAntes({ carrossel, modelo, cards, paleta }) {
  const lista = [];
  const L = modelo?.largura || 1080;
  const A = modelo?.altura || 1350;
  const temSlotDeFoto = (modelo?.slots || []).some((s) => s.tipo === 'imagem');
  const nome = (i) => (carrossel ? `Card ${i + 1}` : 'A peça');
  for (const c of cards) {
    const q = c.q || {};
    const sobra = c.sobra;
    if (sobra) lista.push({ gravidade: 'erro', i: c.i, texto: `${nome(c.i)}: o texto passou da caixa ou da arte` });
    const valores = q.valores || {};
    if (carrossel && !Object.values(valores).some((v) => String(v || '').trim())) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: sem texto` });
    if (temSlotDeFoto && !q.soTexto && !q.foto) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: sem foto escolhida (sai com a foto da tela)` });
    if (!q.soTexto && c.foto?.largura && c.foto?.altura) {
      const zoom = ((q.enquadramento || ENQUADRAMENTO_PADRAO).zoom || 100) / 100;
      const escala = Math.max(L / c.foto.largura, A / c.foto.altura) * zoom;
      if (escala >= 1.5) lista.push({ gravidade: 'erro', i: c.i, texto: `${nome(c.i)}: a foto tem ${c.foto.largura}×${c.foto.altura} e está ampliada ${escala.toFixed(1)}× — vai sair borrada` });
      else if (escala > 1.05) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: a foto está ampliada ${escala.toFixed(2)}× (${c.foto.largura}×${c.foto.altura})` });
    }
    for (const f of c.fontes) lista.push({ gravidade: 'erro', i: c.i, texto: `${nome(c.i)}: a fonte "${f}" não carregou — sai com outra` });
    const cores = new Set();
    for (const ef of Object.values(q.camadas?.efeitos || {})) for (const e of Object.values(ef || {})) if (e?.cor) cores.add(String(e.cor).toLowerCase());
    for (const e of q.elementosDoCard || []) for (const p of e.fundo?.paradas || []) if (/^#/.test(p.cor || '')) cores.add(String(p.cor).toLowerCase());
    for (const cor of cores) if (/^#[0-9a-f]{6}$/.test(cor) && !paleta.has(cor)) lista.push({ gravidade: 'aviso', i: c.i, texto: `${nome(c.i)}: a cor ${cor} não é da paleta da marca` });
  }
  return lista;
}

/** O `conferirPeca` de agora (app.js, 9.3b), sem o DOM: o que ele passa para `conferirEstado`. */
function conferirPecaDeAgora({ carrossel, modelo, cards, paleta }) {
  return conferirEstado({
    estado: carrossel ? { quadros: cards.map((c) => c.q || {}) } : cards[0]?.q || {},
    modelo: { ...(modelo || {}), tipo: carrossel ? 'carrossel' : 'capa' },
    medidasDasFotos: cards.map((c) => c.foto || null),
    paleta,
    doDom: cards.map((c) => ({ sobra: c.sobra, fontes: c.fontes })),
  }).map(({ gravidade, card, texto }) => ({ gravidade, i: (card || 1) - 1, texto }));
}

test('9.3b, AC 1: o estúdio pelo núcleo diz EXATAMENTE o que dizia — 5 mil peças sorteadas, com sobra e fontes', () => {
  let semente = 7;
  const acaso = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  const um = (xs) => xs[Math.floor(acaso() * xs.length)];
  const cores = ['#000000', '#ffffff', '#1a2b3c', '#c0ffee', '#ff0000', '#ABCDEF', 'transparent', null];
  const q = () => ({
    valores: um([{}, { headline: '' }, { headline: 'Oi' }, { apoio: ' x ' }]),
    foto: um([null, '', '12', '/fotos/a.jpg', 'auto']),
    soTexto: acaso() < 0.2,
    enquadramento: um([undefined, null, { zoom: 100 }, { zoom: 130 }, { zoom: 0 }]),
    camadas: um([undefined, {}, { efeitos: { headline: { sombra: { cor: um(cores) } } } }]),
    elementosDoCard: um([undefined, [], [{ fundo: { paradas: [{ cor: um(cores) }, { cor: um(cores) }] } }]]),
  });
  // no estúdio a medida pode faltar (a foto ainda não carregou na miniatura): a 8.10 não dizia nada
  const medida = () => um([null, undefined, { largura: 600, altura: 800 }, { largura: 1000, altura: 1300 }, { largura: 3000, altura: 4000 }, { largura: 0, altura: 10 }]);
  for (let n = 0; n < 5000; n++) {
    const carrossel = acaso() < 0.5;
    const modelo = { ...(carrossel ? CARROSSEL : CAPA), largura: um([1080, undefined]), altura: um([1350, 1920, undefined]), slots: um([CAPA.slots, [{ slot: 'headline', tipo: 'texto' }]]) };
    // o carrossel da 8.10 é o ABERTO: modelo de carrossel sem cards cai no caminho da capa
    if (!carrossel && acaso() < 0.3) modelo.tipo = 'carrossel';
    const k = carrossel ? 1 + Math.floor(acaso() * 5) : 1;
    const cards = Array.from({ length: k }, (_, i) => ({ i, q: q(), foto: medida(), sobra: acaso() < 0.25, fontes: um([[], [], ['Kanit'], ['Figtree', 'Kanit']]) }));
    const antes = conferirPecaDeAntes({ carrossel, modelo, cards, paleta: hexDaPaleta(PALETA) });
    const agora = conferirPecaDeAgora({ carrossel, modelo, cards, paleta: PALETA });
    assert.deepEqual(agora, antes, JSON.stringify({ carrossel, modelo, cards }));
  }
});

// 21/10/2026: a imagem-espaço "FOTO A DEFINIR" no card é ERRO — nunca sai a peça com o espaço cinza
test('card com a imagem-espaço: ERRO com o que a copy pede, e sem medir a foto', () => {
  const { conferirEstado: conferir } = require('../src/core/conferencia.js');
  const modelo = { tipo: 'carrossel', largura: 1080, altura: 1350, slots: [{ slot: 'titulo', tipo: 'texto' }, { slot: 'foto', tipo: 'imagem' }] };
  const r = conferir({
    estado: { quadros: [
      { valores: { titulo: 'a' }, foto: '/app/assets/foto-vaga.png', fotoVaga: 'Imagem de IA de pessoa sorrindo' },
      { valores: { titulo: 'b' }, foto: '/x/foto.jpg' },
    ] },
    modelo,
    medidasDasFotos: [null, { largura: 1080, altura: 1350 }],
  });
  assert.deepEqual(r, [{ gravidade: 'erro', card: 1, texto: 'Card 1: falta a foto que a copy pede: "Imagem de IA de pessoa sorrindo" — o card está com o espaço "FOTO A DEFINIR"' }]);
  // ele pôs a foto: o erro some
  const ok = conferir({ estado: { quadros: [{ valores: { titulo: 'a' }, foto: '/x/outra.jpg', fotoVaga: 'Imagem de IA' }] }, modelo, medidasDasFotos: [{ largura: 1080, altura: 1350 }] });
  assert.deepEqual(ok, []);
});
