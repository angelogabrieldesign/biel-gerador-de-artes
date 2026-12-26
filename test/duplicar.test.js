'use strict';

/**
 * Duplicar qualquer modelo (Story 3.2, Epic 003, 24/09/2026) — decisão dele: "Duplicar e editar a
 * cópia" dos calibrados no Figma. Pasta de modelos e base isoladas: o teste nunca toca os reais.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-'));
// Só os modelos versionados: o que ele cria e apaga no app não muda o catálogo do teste.
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(PASTA);
process.env.GERADOR_TEMPLATES = PASTA;
const BASE_TESTE = path.join(os.tmpdir(), `gerador-duplicar-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const modelos = require('../src/core/modelos.js');
const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
  fs.rmSync(PASTA, { recursive: true, force: true });
});

const hash = (arq) => crypto.createHash('sha1').update(fs.readFileSync(arq)).digest('hex');

test('a cópia de um calibrado aponta para o HTML DELE e sai idêntica', () => {
  const antes = { json: hash(path.join(PASTA, 'capa/tpl-capa-02.json')), html: hash(path.join(PASTA, 'capa/tpl-capa-02.html')) };
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Cópia do Modelo 01' });

  assert.equal(copia.codigo, 'tpl-capa-06', 'o próximo livre depois de 02, 03 e 05');
  assert.equal(copia.nome, 'Cópia do Modelo 01');
  const json = JSON.parse(fs.readFileSync(path.join(PASTA, 'capa/tpl-capa-06.json'), 'utf8'));
  assert.equal(json.base, 'tpl-capa-02');
  assert.ok(!fs.existsSync(path.join(PASTA, 'capa/tpl-capa-06.html')), 'o HTML NÃO é copiado');

  const origem = modelos.porCodigo('tpl-capa-02');
  assert.equal(copia.html_path, origem.html_path);
  assert.deepEqual(copia.slots.map((s) => [s.slot, s.max_caracteres]), origem.slots.map((s) => [s.slot, s.max_caracteres]));

  // Mesmo HTML, mesmas escolhas, mesmo layout → a mesma página.
  const pagina = (m) => render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores: { headline: 'x', destaque: 'y' }, escolhas: m.escolhas, layout: m.layout }).html;
  assert.equal(pagina(copia), pagina(origem));

  assert.deepEqual({ json: hash(path.join(PASTA, 'capa/tpl-capa-02.json')), html: hash(path.join(PASTA, 'capa/tpl-capa-02.html')) }, antes, 'a origem mudou');
});

test('a cópia de uma cópia continua apontando para o HTML original', () => {
  const neta = modelos.duplicar('tpl-capa-06', { nome: 'Cópia da cópia' });
  const json = JSON.parse(fs.readFileSync(path.join(PASTA, `capa/${neta.codigo}.json`), 'utf8'));
  assert.equal(json.base, 'tpl-capa-02');
});

test('duplica estático e carrossel, com o prefixo de cada tipo', () => {
  // O número exato depende dos modelos que ele já criou (29/09/2026: os dele foram para o git e o
  // "próximo livre" andou); a regra é o prefixo do tipo e um código que ainda não existia.
  for (const [origem, tipo, pasta] of [['tpl-card-01', 'card', 'estatico'], ['tpl-carrossel-01', 'carrossel', 'carrossel']]) {
    const antes = new Set(fs.readdirSync(path.join(PASTA, pasta)));
    const { codigo } = modelos.duplicar(origem, { nome: `${tipo} cópia` });
    assert.match(codigo, new RegExp(`^tpl-${tipo}-\\d{2}$`));
    assert.ok(!antes.has(`${codigo}.json`), `${codigo} já existia`);
    assert.ok(fs.existsSync(path.join(PASTA, pasta, `${codigo}.json`)));
  }
});

test('código usado, inválido ou origem inexistente: erro claro', () => {
  assert.throws(() => modelos.duplicar('tpl-capa-02', { nome: 'x', codigo: 'tpl-capa-03' }), /já existe/);
  assert.throws(() => modelos.duplicar('tpl-capa-02', { nome: 'x', codigo: 'Tpl Capa' }), /minúsculas/);
  assert.throws(() => modelos.duplicar('tpl-nao-existe', { nome: 'x' }), /não existe/);
  assert.throws(() => modelos.duplicar('tpl-capa-02', { nome: '  ' }), /nome/);
});

// ------------------------------------------- salvar o layout (Story 3.3)

test('salvarLayout grava no JSON da cópia e o catálogo devolve', () => {
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Para editar' });
  const salvo = modelos.salvarLayout(copia.codigo, { autor: { x: 120, y: 1500, largura: 700 }, logo: { visivel: false }, texto: {} });
  assert.deepEqual(salvo.layout, { autor: { x: 120, y: 1500, largura: 700 }, logo: { visivel: false } }, 'entrada vazia sai');
  const json = JSON.parse(fs.readFileSync(path.join(PASTA, `capa/${copia.codigo}.json`), 'utf8'));
  assert.deepEqual(json.layout, salvo.layout);
  assert.equal(json.base, 'tpl-capa-02', 'o resto do JSON não muda');
});

test('layout vazio apaga a chave do JSON (volta ao desenho do modelo)', () => {
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Vai e volta' });
  modelos.salvarLayout(copia.codigo, { autor: { x: 10 } });
  const limpo = modelos.salvarLayout(copia.codigo, {});
  assert.equal(limpo.layout, null);
  assert.ok(!('layout' in JSON.parse(fs.readFileSync(path.join(PASTA, `capa/${copia.codigo}.json`), 'utf8'))));
});

// 29/09/2026, pedido dele: "editar os modelos já prontos sem duplicar". A trava de 24/09 virou
// a guarda do original: edita direto, e "voltar ao original" desfaz tudo.
test('o calibrado no Figma se edita direto; o original fica guardado e volta inteiro', () => {
  const antes = modelos.porCodigo('tpl-capa-02');
  assert.equal(modelos.temOriginal('tpl-capa-02'), false);
  modelos.salvarLayout('tpl-capa-02', { autor: { x: 10 } });
  modelos.salvarLayout('tpl-capa-02', { autor: { x: 20 } });
  assert.equal(modelos.porCodigo('tpl-capa-02').layout.autor.x, 20);
  assert.equal(modelos.temOriginal('tpl-capa-02'), true);
  modelos.renomear('tpl-capa-02', 'Faixa com destaque');
  const volta = modelos.voltarAoOriginal('tpl-capa-02');
  assert.deepEqual(volta.layout || {}, antes.layout || {}, 'o original é o de antes da PRIMEIRA edição');
  assert.equal(volta.nome, 'Faixa com destaque', 'o nome novo fica: não é o desenho');
  assert.equal(modelos.temOriginal('tpl-capa-02'), false);
  assert.throws(() => modelos.voltarAoOriginal('tpl-capa-02'), /não foi editado/);
  // a pasta dos originais não vira modelo no catálogo
  assert.equal(modelos.listar().filter((m) => m.codigo === 'tpl-capa-02').length, 1);
});

test('o carrossel calibrado também recebe elementos e estilos direto', () => {
  modelos.salvarElementos('tpl-carrossel-01', [{ id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 100, altura: 100, fundo: { tipo: 'cor', cor: '#000000', alfa: 100 } }]);
  assert.equal(modelos.porCodigo('tpl-carrossel-01').elementos.length, 1);
  modelos.voltarAoOriginal('tpl-carrossel-01');
  assert.equal((modelos.porCodigo('tpl-carrossel-01').elementos || []).length, 0);
});

test('bloco que o modelo não tem e número inválido são recusados', () => {
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Validação' });
  assert.deepEqual(modelos.elementos(copia.codigo).sort(), ['autor', 'logo', 'texto']);
  assert.throws(() => modelos.salvarLayout(copia.codigo, { rodape: { x: 10 } }), /não tem o bloco "rodape"/);
  assert.throws(() => modelos.salvarLayout(copia.codigo, { autor: { x: 'abc' } }), /número/);
  assert.throws(() => modelos.salvarLayout(copia.codigo, { autor: { x: 99999 } }), /fora da arte/);
});
