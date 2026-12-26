'use strict';

/**
 * Adicionar fonte pelo arquivo (29/09/2026, pedido dele: "eu consigo adicionar fonte no Biel?
 * se não, coloque para eu adicionar"). Os dois arquivos de teste são OFL (Google Fonts), que permite
 * redistribuir: a Figtree Bold (nome moderno) e a Kanit Thin (nome antigo, "Kanit Thin" / 250).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fontes-add-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
const fontes = require('../src/core/fontes.js');
const base = require('../src/core/store/base.js');
const FIX = path.join(__dirname, 'fixtures');

test('lê família, peso e estilo de dentro do arquivo — inclusive o nome antigo com o peso grudado', () => {
  assert.deepEqual(fontes.lerFonte(path.join(FIX, 'fonte-figtree-700.ttf')), { familia: 'Figtree', peso: 700, estilo: 'normal', ext: '.ttf' });
  assert.deepEqual(fontes.lerFonte(path.join(FIX, 'fonte-kanit-thin.ttf')), { familia: 'Kanit', peso: 100, estilo: 'normal', ext: '.ttf' });
});

test('woff2 (compactado): pelo nome do arquivo; formato estranho é recusado', () => {
  const w = path.join(TMP, 'MinhaMarca-SemiBoldItalic.woff2');
  fs.writeFileSync(w, Buffer.from('wOF2 falso'));
  assert.deepEqual(fontes.lerFonte(w), { familia: 'Minha Marca', peso: 600, estilo: 'italic', ext: '.woff2' });
  assert.throws(() => fontes.lerFonte(path.join(TMP, 'x.pdf')), /use \.ttf/);
});

test('adicionar copia para dados/fontes e entra na lista; o mesmo peso de novo substitui', () => {
  const r = fontes.adicionarArquivo(path.join(FIX, 'fonte-figtree-700.ttf'), { pasta: path.join(TMP, 'dados', 'fontes') });
  assert.ok(fs.existsSync(r.arquivo) && r.substituiu === false);
  assert.deepEqual(fontes.listar().find((f) => f.familia === 'Figtree').pesos, [700]);
  assert.equal(fontes.adicionarArquivo(path.join(FIX, 'fonte-figtree-700.ttf'), { pasta: path.join(TMP, 'dados', 'fontes') }).substituiu, true);
  assert.equal(base.consultar("SELECT * FROM fonte WHERE familia = 'Figtree'").length, 1);
});
