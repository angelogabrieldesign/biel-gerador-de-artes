'use strict';

/**
 * A trava de fidelidade no cadastro do Figma (decisão do autor, 24/10/2026): acima de 6% o modelo NÃO
 * fica pronto (vai para a lixeira) e a resposta traz as áreas e o PNG de destaque; passa só com
 * "assim mesmo". Só no cadastro novo. Criar, conferir, apagar e restaurar são falsos aqui: nada de
 * Figma, navegador nem pasta de modelos.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const trava = require('../src/core/trava-figma.js');
const { LIMITE } = require('../src/core/previa.js');

function falsos(pior, { erro = null } = {}) {
  const feito = [];
  return {
    feito,
    deps: {
      criar: async (url, o) => { feito.push(['criar', url, o.criadoPara || null]); return { codigo: 'tpl-card-99', tipo: 'estatico', elementos: 4 }; },
      conferir: async (o) => {
        feito.push(['conferir', o.codigo, o.figma, o.slug, o.limite]);
        if (erro) throw new Error(erro);
        return { pior, card: 2, limite: o.limite, passou: pior <= o.limite, cards: [{ card: 2, figma: { foraDaFoto: pior, diferenca: pior, destaque: '/tmp/d.png', regioes: [{ caixa: [0, 0, 40, 40], diferenca: 30 }] } }] };
      },
      apagar: (codigo) => feito.push(['apagar', codigo]),
      restaurar: (codigo) => { feito.push(['restaurar', codigo]); return { codigo }; },
    },
  };
}

test('o limite fixado é 6%', () => {
  assert.equal(LIMITE, 6);
});

test('dentro do limite: o modelo fica pronto, com a conferência junto', async () => {
  const f = falsos(5.3);
  const r = await trava.importar('https://figma/x', { criadoPara: 'ana' }, {}, f.deps);
  assert.equal(r.barrado, false);
  assert.equal(r.conferencia.pior, 5.3);
  assert.deepEqual(f.feito.map((x) => x[0]), ['criar', 'conferir']);
  assert.deepEqual(f.feito[1], ['conferir', 'tpl-card-99', 'https://figma/x', 'ana', 6]);
});

test('acima do limite: BARRA — o modelo vai para a lixeira e volta as áreas e o destaque do pior card', async () => {
  const f = falsos(7.1);
  const r = await trava.importar('https://figma/x', {}, {}, f.deps);
  assert.equal(r.barrado, true);
  assert.deepEqual(f.feito.map((x) => x[0]), ['criar', 'conferir', 'apagar']);
  assert.equal(r.conferencia.destaque, '/tmp/d.png');
  assert.deepEqual(r.conferencia.regioes, [{ caixa: [0, 0, 40, 40], diferenca: 30 }]);
  assert.match(trava.frase(r.conferencia), /7,1%.*card 2.*6%/);
});

test('acima do limite com "assim mesmo": fica pronto; e o barrado volta pelo liberar', async () => {
  const f = falsos(7.1);
  const r = await trava.importar('https://figma/x', {}, { assimMesmo: true }, f.deps);
  assert.equal(r.barrado, false);
  assert.ok(!f.feito.some((x) => x[0] === 'apagar'));
  trava.liberar('tpl-card-99', f.deps);
  assert.deepEqual(f.feito.at(-1), ['restaurar', 'tpl-card-99']);
});

test('a conferência que falha (Figma fora do ar) não barra o cadastro: avisa', async () => {
  const f = falsos(0, { erro: 'Figma respondeu 500' });
  const r = await trava.importar('https://figma/x', {}, {}, f.deps);
  assert.equal(r.barrado, false);
  assert.match(r.conferencia.erro, /500/);
});

/**
 * A trava na fila de cadastro de cards (09/11/2026, "pode fazer o item 1"): a fila trazia os cards do Figma
 * sem conferência nenhuma. Cada card ganha o % dele; acima do limite vem como aviso (o card abre no editor
 * para ajuste) — a fila não barra nem apaga nada.
 */
test('fila: cada card leva a sua conferência, casada pela posição; acima do limite avisa sem barrar', async () => {
  const pedidos = [];
  const layouts = [{ posicao: 'card-1', nome: 'Capa' }, { posicao: 'card-2', nome: 'Miolo' }, { posicao: 'card-3', nome: 'Final' }];
  const r = await trava.conferirFila('https://figma/x', layouts, { cliente: 'ana' }, {
    conferirLayouts: async (o) => {
      pedidos.push([o.figma, o.slug, o.limite, o.layouts.length]);
      return [
        { posicao: 'card-2', medida: 7.1, limite: o.limite, passou: false, destaque: '/tmp/d2.png', regioes: [{ caixa: [0, 0, 40, 40], diferenca: 30 }] },
        { posicao: 'card-1', medida: 1.4, limite: o.limite, passou: true, destaque: null, regioes: [] },
        { posicao: 'card-3', erro: 'o Figma não devolveu o PNG deste card' },
      ];
    },
    apagar: () => { throw new Error('a fila não apaga nada'); },
  });
  assert.deepEqual(pedidos, [['https://figma/x', 'ana', LIMITE, 3]], 'um pedido só para a fila toda');
  assert.deepEqual(r.map((l) => l.nome), ['Capa', 'Miolo', 'Final'], 'a ordem e os layouts ficam');
  assert.equal(r[0].conferencia.passou, true);
  assert.equal(r[1].conferencia.passou, false);
  assert.equal(r[1].conferencia.destaque, '/tmp/d2.png');
  assert.match(trava.fraseDoCard(r[1].conferencia), /7,1%.*6%.*ajuste/);
  assert.match(trava.fraseDoCard(r[0].conferencia), /fiel ao Figma: difere 1,4%/);
  assert.match(trava.fraseDoCard(r[2].conferencia), /não conferi.*PNG/);
});

test('fila: a conferência que falha inteira não segura a fila — cada card leva o erro', async () => {
  const layouts = [{ posicao: 'card-1' }, { posicao: 'card-2' }];
  const r = await trava.conferirFila('https://figma/x', layouts, {}, { conferirLayouts: async () => { throw new Error('Figma respondeu 500'); } });
  assert.equal(r.length, 2);
  assert.ok(r.every((l) => /500/.test(l.conferencia.erro)));
});
