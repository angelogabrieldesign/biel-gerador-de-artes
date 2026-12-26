'use strict';

/**
 * Uma regra só para o modelo (Story 9.1a, Epic 009, 20/10/2026). Nasceu como teste de CARACTERIZAÇÃO,
 * contra uma transcrição da regra da tela (`regraDeHoje`). Desde a 9.1b a tela chama o núcleo (o canal
 * `demanda` → `escolherModelo`) e a transcrição não prendia mais nada: saiu, junto com as combinações
 * geradas contra ela. Ficam os casos do AC 13 da 9.1a com o resultado escrito à mão (o de antes da
 * 9.1b, que tinha que continuar igual) e o porquê de cada escolha. O que impede a regra de voltar a
 * ter cópia na tela é test/tela-sem-regra-do-modelo.test.js.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { escolherModelo } = require('../src/core/escolher-modelo.js');

// O catálogo na ordem de `modelos.listar()` (mais usado primeiro). Dono = slug do cliente.
const CATALOGO = [
  { codigo: 'capa-geral-1', tipo: 'capa', dono: null },
  { codigo: 'capa-geral-2', tipo: 'capa', dono: null },
  { codigo: 'capa-da-ana', tipo: 'capa', dono: 'ana' },
  { codigo: 'capa-do-beto', tipo: 'capa', dono: 'beto' },
  { codigo: 'carr-geral-1', tipo: 'carrossel', dono: null },
  { codigo: 'carr-geral-2', tipo: 'carrossel', dono: null },
  { codigo: 'carr-do-beto', tipo: 'carrossel', dono: 'beto' },
  { codigo: 'est-geral-1', tipo: 'estatico', dono: null },
];
const pref = (modelo, ultimo, extra = {}) => ({ modelo, ultimo, amostras: 6, vezes: 4, porAprovadas: true, ...extra });

// Os casos do AC 13, com o resultado de HOJE escrito à mão.
const CASOS = [
  { nome: 'próprio do cliente, sem modelo aberto', e: { tipo: 'capa', slug: 'ana' }, espera: 'capa-da-ana', porque: /próprio do cliente/ },
  { nome: 'só gerais, sem preferência: o primeiro do catálogo', e: { tipo: 'carrossel', slug: 'ana' }, espera: 'carr-geral-1', porque: /primeiro do catálogo/ },
  { nome: 'mais aprovado diferente do último', e: { tipo: 'carrossel', slug: 'ana', preferencias: pref('carr-geral-2', 'capa-geral-1') }, espera: 'carr-geral-2', porque: /^mais aprovado: 4 de 6 peças, não é o último usado$/ },
  { nome: 'mais aprovado igual ao último: fica o primeiro do catálogo', e: { tipo: 'carrossel', slug: 'ana', preferencias: pref('carr-geral-2', 'carr-geral-2') }, espera: 'carr-geral-1', porque: /primeiro do catálogo/ },
  { nome: 'sem peça aprovada o porquê diz "mais usado"', e: { tipo: 'carrossel', slug: 'ana', preferencias: pref('carr-geral-2', 'capa-geral-1', { porAprovadas: false }) }, espera: 'carr-geral-2', porque: /^mais usado: 4 de 6 peças/ },
  { nome: 'o último usado é de QUALQUER tipo (preferencias.ultimo), não o do tipo', e: { tipo: 'carrossel', slug: 'ana', preferencias: pref('carr-geral-2', 'capa-geral-2') }, espera: 'carr-geral-2' },
  { nome: 'modelo aberto por clique, do tipo e geral, com o cliente tendo o próprio: o clique manda', e: { tipo: 'capa', slug: 'ana', atual: 'capa-geral-2', doClique: true, preferencias: pref('capa-geral-1', 'x') }, espera: 'capa-geral-2', porque: /você escolheu/ },
  { nome: 'modelo aberto SEM clique, do tipo e geral, com o cliente tendo o próprio: vai o próprio', e: { tipo: 'capa', slug: 'ana', atual: 'capa-geral-2' }, espera: 'capa-da-ana' },
  { nome: 'modelo aberto de outro tipo, mesmo por clique: o do tipo manda', e: { tipo: 'carrossel', slug: 'ana', atual: 'capa-geral-1', doClique: true }, espera: 'carr-geral-1' },
  { nome: 'modelo aberto de outro cliente, mesmo por clique: o do tipo que serve', e: { tipo: 'capa', slug: 'ana', atual: 'capa-do-beto', doClique: true }, espera: 'capa-da-ana' },
  { nome: 'modelo aberto de outro cliente, cliente sem próprio: o primeiro geral', e: { tipo: 'carrossel', slug: 'ana', atual: 'carr-do-beto' }, espera: 'carr-geral-1' },
  { nome: 'o próprio do cliente não é trocado pelo mais aprovado', e: { tipo: 'capa', slug: 'ana', preferencias: pref('capa-geral-2', 'x') }, espera: 'capa-da-ana' },
  { nome: 'mais aprovado de outro tipo não entra', e: { tipo: 'carrossel', slug: 'ana', preferencias: pref('capa-geral-2', 'x') }, espera: 'carr-geral-1' },
  { nome: 'mais aprovado que é de outro cliente não entra', e: { tipo: 'capa', slug: 'cris', preferencias: pref('capa-do-beto', 'x') }, espera: 'capa-geral-1' },
  { nome: 'mais aprovado fora do catálogo não entra (o tipo cai em "capa")', e: { tipo: 'capa', slug: 'cris', preferencias: pref('apagado', 'x') }, espera: 'capa-geral-1' },
  { nome: 'mais aprovado já aberto (sem clique): fica', e: { tipo: 'capa', slug: 'cris', atual: 'capa-geral-2', preferencias: pref('capa-geral-2', 'x') }, espera: 'capa-geral-2' },
  { nome: 'modelo aberto do tipo, sem clique, mais aprovado diferente: troca pelo mais aprovado', e: { tipo: 'capa', slug: 'cris', atual: 'capa-geral-1', preferencias: pref('capa-geral-2', 'x') }, espera: 'capa-geral-2' },
  { nome: 'modelo aberto do tipo, sem clique, sem preferência: fica o aberto', e: { tipo: 'capa', slug: 'cris', atual: 'capa-geral-2' }, espera: 'capa-geral-2', porque: /aberto/ },
  { nome: 'clique impede o mais aprovado', e: { tipo: 'capa', slug: 'cris', atual: 'capa-geral-1', doClique: true, preferencias: pref('capa-geral-2', 'x') }, espera: 'capa-geral-1' },
  { nome: 'tipo sem modelo (reels): nenhum', e: { tipo: 'reels', slug: 'ana' }, espera: null, porque: /nenhum modelo/ },
  { nome: 'cliente com dois próprios do tipo: o próprio aberto fica', e: { tipo: 'carrossel', slug: 'beto', atual: 'carr-do-beto' }, espera: 'carr-do-beto' },
  { nome: 'estático do cliente sem estático próprio', e: { tipo: 'estatico', slug: 'beto' }, espera: 'est-geral-1' },
  // 23º (Story 9.1b, AC 6) — diferença DE PROPÓSITO: cliente não cadastrado. A tela de antes pedia o
  // aprendizado de `estado.slug`, que ainda era o cliente ANTERIOR, e podia trocar para o preferido
  // dele. Pelo núcleo, sem cliente não há preferência (o canal passa `null`): vai o primeiro geral.
  { nome: 'cliente não cadastrado (slug nulo): primeiro geral do tipo, sem preferência', e: { tipo: 'capa', slug: null, preferencias: null }, espera: 'capa-geral-1', porque: /primeiro do catálogo/ },
];

test('os casos do AC 13 (9.1a) e o 23º: o núcleo devolve o modelo escrito à mão', () => {
  assert.equal(CASOS.length, 23);
  for (const c of CASOS) {
    assert.equal(escolherModelo({ modelos: CATALOGO, ...c.e }).modelo?.codigo || null, c.espera, c.nome);
  }
});

test('o núcleo diz o porquê da escolha em uma frase', () => {
  for (const c of CASOS.filter((x) => x.porque)) {
    const r = escolherModelo({ modelos: CATALOGO, ...c.e });
    assert.match(r.porque, c.porque, c.nome);
    assert.doesNotMatch(r.porque, /\n/, 'uma frase só');
  }
});

// ── `excluir` (Story 9.3a, 20/10/2026): o Refazer pede o próximo modelo pela MESMA regra
test('excluir vazio (ou ausente, ou nulo) devolve exatamente o de antes nos 23 casos, porquê incluído', () => {
  for (const c of CASOS) {
    const antes = escolherModelo({ modelos: CATALOGO, ...c.e });
    for (const excluir of [[], undefined, null]) {
      const r = escolherModelo({ modelos: CATALOGO, ...c.e, excluir });
      assert.equal(r.modelo, antes.modelo, `${c.nome} (excluir ${JSON.stringify(excluir)})`);
      assert.equal(r.porque, antes.porque, c.nome);
    }
  }
});

test('excluir anda na ordem da regra: próprio → mais aprovado → catálogo, e esgota', () => {
  const e = { tipo: 'capa', slug: 'ana', modelos: CATALOGO, preferencias: pref('capa-geral-2', 'x') };
  const ordem = [];
  const tentados = [];
  for (;;) {
    const r = escolherModelo({ ...e, excluir: tentados });
    if (!r.modelo) {
      assert.match(r.porque, /nenhum modelo/);
      break;
    }
    ordem.push([r.modelo.codigo, r.porque]);
    tentados.push(r.modelo.codigo);
  }
  assert.deepEqual(ordem, [
    ['capa-da-ana', 'modelo próprio do cliente'],
    ['capa-geral-2', 'mais aprovado: 4 de 6 peças, não é o último usado'],
    ['capa-geral-1', 'primeiro do catálogo'],
  ]);
});

test('excluir nunca traz modelo de outro cliente nem de outro tipo', () => {
  const r = escolherModelo({ tipo: 'carrossel', slug: 'ana', modelos: CATALOGO, excluir: ['carr-geral-1', 'carr-geral-2'] });
  assert.equal(r.modelo, null, 'o carr-do-beto não serve à Ana');
});
