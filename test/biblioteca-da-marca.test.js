'use strict';

/**
 * A biblioteca da marca (20/10/2026, Story 8.32): selos, CTAs e assinatura guardados na marca do
 * cliente ou na biblioteca geral, e levados a qualquer card. Base, dados e imagens isolados.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioteca-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
process.env.GERADOR_ELEMENTOS = path.join(TMP, 'raiz', 'dados', 'elementos');
delete process.env.GERADOR_HOJE;

const base = require('../src/core/store/base.js');
const render = require('../src/core/render.js');
const bib = require('../src/core/biblioteca-da-marca.js');

base.abrir();
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('dra', 'Dra. A', 1), ('drb', 'Dr. B', 1)");
const ID = Object.fromEntries(base.consultar('SELECT id, slug FROM cliente').map((c) => [c.slug, c.id]));
base.executar("INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, 'cores', 'accent', '#ff0000')", ID.dra);
base.executar("INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, 'cores', 'accent', '#0000ff')", ID.drb);

// o CTA: um botão na cor da marca com a palavra fixa no meio (preso a ele)
const BOTAO = { id: 'el-7', tipo: 'retangulo', x: 300, y: 1000, largura: 400, altura: 100, raio: 50, fundo: { tipo: 'cor', cor: 'accent', alfa: 100 }, grupo: 'g1', travado: true };
const PALAVRA = { id: 'el-8', tipo: 'texto', slot: 'titulo_4', fixo: true, exemplo: 'AGENDE', x: 0, y: 0, largura: 400, corpo: 40, cor: 'text_primary', fonte: 'headline', sobre: 'el-7' };
const linhasDaBiblioteca = (slug) => base.consultarUm("SELECT COUNT(*) n FROM marca_token WHERE cliente_id = ? AND grupo = 'biblioteca'", ID[slug]).n;

test('guardar, listar, renomear e remover na biblioteca do cliente', () => {
  const r = bib.guardar({ cliente: 'dra' }, 'CTA Agende', [BOTAO, PALAVRA]);
  assert.deepEqual(r.avisos, []);
  const [item] = bib.listar({ cliente: 'dra' });
  assert.equal(item.nome, 'CTA Agende');
  assert.equal(item.onde, 'cliente');
  assert.equal(item.elementos.length, 2);
  // coordenadas relativas ao canto do conjunto; o texto continua preso ao botão (id próprio do item)
  assert.deepEqual([item.largura, item.altura], [400, 100]);
  assert.deepEqual([item.elementos[0].x, item.elementos[0].y], [0, 0]);
  assert.equal(item.elementos[1].sobre, item.elementos[0].id);
  assert.equal(item.elementos[0].fundo.cor, 'accent', 'cor guardada como NOME de token, nunca convertida');
  assert.equal(item.elementos[0].grupo, undefined, 'o grupo do editor não vem');
  // é um registro de marca_token, grupo biblioteca, chave = nome
  const linha = base.consultarUm("SELECT chave, valor FROM marca_token WHERE cliente_id = ? AND grupo = 'biblioteca'", ID.dra);
  assert.equal(linha.chave, 'CTA Agende');
  assert.equal(JSON.parse(linha.valor).elementos.length, 2);

  bib.renomear({ cliente: 'dra' }, 'CTA Agende', 'Botão Agende');
  assert.deepEqual(bib.listar({ cliente: 'dra' }).map((i) => i.nome), ['Botão Agende']);
  assert.equal(linhasDaBiblioteca('dra'), 1, 'renomear não deixa a linha antiga');

  bib.remover({ cliente: 'dra' }, 'Botão Agende');
  assert.deepEqual(bib.listar({ cliente: 'dra' }), []);
});

test('apagar do cliente é DELETE: a linha sai da base (não fica valor vazio para a sincronia levar)', () => {
  bib.guardar({ cliente: 'dra' }, 'Selo', [BOTAO]);
  assert.equal(linhasDaBiblioteca('dra'), 1);
  bib.remover({ cliente: 'dra' }, 'Selo');
  assert.equal(linhasDaBiblioteca('dra'), 0);
  assert.throws(() => bib.remover({ cliente: 'dra' }, 'Selo'), /não há "Selo"/);
});

test('nome repetido na mesma parte é recusado; o mesmo nome na geral e no cliente pode', () => {
  bib.guardar({ cliente: 'dra' }, 'Selo', [BOTAO]);
  assert.throws(() => bib.guardar({ cliente: 'dra' }, 'selo', [BOTAO]), /já existe "Selo" na biblioteca de Dra\. A/); // a frase cita o que JÁ existe
  bib.guardar({ geral: true }, 'Selo', [BOTAO]);
  assert.throws(() => bib.guardar({ geral: true }, 'SELO', [BOTAO]), /já existe "Selo" na biblioteca geral/);
  bib.guardar({ cliente: 'dra' }, 'Outro', [BOTAO]);
  assert.throws(() => bib.renomear({ cliente: 'dra' }, 'Outro', 'Selo'), /já existe/);
  bib.renomear({ cliente: 'dra' }, 'Selo', 'SELO'); // só a caixa muda: o mesmo item
  assert.deepEqual(bib.listar({ cliente: 'dra' }).map((i) => i.nome).sort(), ['Outro', 'SELO']);
  for (const n of ['SELO', 'Outro']) bib.remover({ cliente: 'dra' }, n);
  bib.remover({ geral: true }, 'Selo');
});

test('nome sem letra nem número não colide com outro do mesmo jeito (QA 20/10/2026)', () => {
  bib.guardar({ geral: true }, '★', [BOTAO]);
  bib.guardar({ geral: true }, '♥', [BOTAO]); // antes: os dois viravam "item.json" e o segundo era recusado
  assert.deepEqual(bib.listar({ geral: true }).map((i) => i.nome).sort(), ['♥', '★'].sort());
  assert.equal(fs.readdirSync(path.join(TMP, 'raiz', 'dados', 'biblioteca')).filter((n) => n.endsWith('.json')).length, 2);
  assert.throws(() => bib.guardar({ geral: true }, '★', [BOTAO]), /já existe "★"/);
  for (const n of ['★', '♥']) bib.remover({ geral: true }, n);
});

test('a foto do card e o texto da copy não entram, e a frase diz por quê', () => {
  assert.throws(() => bib.guardar({ cliente: 'dra' }, 'X', [{ id: '.foto', tipo: 'foto' }]), (e) => e.message === bib.MOTIVOS.foto);
  const copy = { id: 'el-2', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 300 };
  assert.throws(() => bib.guardar({ cliente: 'dra' }, 'X', [copy]), (e) => e.message === bib.MOTIVOS.copy);
  // com uma forma junto: a forma entra, o texto da copy fica de fora com o motivo
  const r = bib.guardar({ cliente: 'dra' }, 'Só a forma', [BOTAO, copy]);
  assert.deepEqual(r.avisos, [bib.MOTIVOS.copy]);
  assert.deepEqual(r.item.elementos.map((e) => e.tipo), ['retangulo']);
  bib.remover({ cliente: 'dra' }, 'Só a forma');
});

test('cliente A não vê item do cliente B; o geral aparece nos dois', () => {
  bib.guardar({ cliente: 'drb' }, 'Do B', [BOTAO]);
  bib.guardar({ geral: true }, 'De todos', [BOTAO]);
  assert.deepEqual(bib.listarTudo('dra').marca, []);
  assert.deepEqual(bib.listarTudo('drb').marca.map((i) => i.nome), ['Do B']);
  for (const s of ['dra', 'drb']) assert.deepEqual(bib.listarTudo(s).geral.map((i) => i.nome), ['De todos']);
  bib.remover({ cliente: 'drb' }, 'Do B');
  bib.remover({ geral: true }, 'De todos');
});

test('geral: um JSON por item em dados/biblioteca; renomear grava o novo e apaga o antigo', () => {
  const pasta = path.join(process.env.GERADOR_RAIZ_DADOS, 'dados', 'biblioteca');
  bib.guardar({ geral: true }, 'Assinatura Principal', [BOTAO]);
  assert.deepEqual(fs.readdirSync(pasta), ['assinatura-principal.json']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pasta, 'assinatura-principal.json'), 'utf8')).nome, 'Assinatura Principal');
  bib.renomear({ geral: true }, 'Assinatura Principal', 'Assinatura do autor');
  assert.deepEqual(fs.readdirSync(pasta), ['assinatura-do-autor.json']);
  assert.deepEqual(bib.listar({ geral: true }).map((i) => i.nome), ['Assinatura do autor']);
  bib.remover({ geral: true }, 'Assinatura do autor');
  assert.deepEqual(fs.readdirSync(pasta), []);
  // arquivo quebrado (meio sincronizado) não derruba a lista
  fs.writeFileSync(path.join(pasta, 'quebrado.json'), '{ nada');
  assert.deepEqual(bib.listar({ geral: true }), []);
  fs.rmSync(path.join(pasta, 'quebrado.json'));
});

test('paraInserir: ids novos a cada vez, no centro da área segura; o item guardado não muda', () => {
  bib.guardar({ cliente: 'dra' }, 'CTA', [BOTAO, PALAVRA]);
  const [item] = bib.listar({ cliente: 'dra' });
  const antes = JSON.stringify(item);
  const a = bib.paraInserir(item, { largura: 1080, altura: 1350, slotsEmUso: ['titulo_1', 'apoio_2'] });
  const b = bib.paraInserir(item, { largura: 1080, altura: 1350 });
  for (const e of [...a.elementos, ...b.elementos]) assert.match(e.id, /^el-cola[a-z0-9]{1,24}$/);
  assert.equal(new Set([...a.elementos, ...b.elementos].map((e) => e.id)).size, 4, 'ids nunca se repetem');
  const area = bib.areaSegura(1080, 1350);
  const forma = a.elementos.find((e) => e.tipo === 'retangulo');
  assert.equal(forma.x + forma.largura / 2, area.cx);
  assert.equal(forma.y + forma.altura / 2, area.cy);
  // o texto continua preso ao botão novo, fixo, num campo acima do maior apoio_N em uso
  const texto = a.elementos.find((e) => e.tipo === 'texto');
  assert.equal(texto.sobre, forma.id);
  assert.equal(texto.slot, 'apoio_3');
  assert.equal(texto.fixo, true);
  assert.equal(forma.camada, 'frente');
  assert.equal(forma.bib, 'CTA', 'o nome legível vai junto para a lista de camadas');
  // soltar com o mouse: o centro vai para onde soltou
  const c = bib.paraInserir(item, { ponto: { x: 200, y: 300 } });
  const f2 = c.elementos.find((e) => e.tipo === 'retangulo');
  assert.deepEqual([f2.x + f2.largura / 2, f2.y + f2.altura / 2], [200, 300]);
  assert.equal(JSON.stringify(bib.listar({ cliente: 'dra' })[0]), antes);
  bib.remover({ cliente: 'dra' }, 'CTA');
});

test('item maior que a área segura encolhe por inteiro para caber, e avisa', () => {
  const grande = { id: 'el-1', tipo: 'retangulo', x: 0, y: 0, largura: 2000, altura: 500, fundo: { tipo: 'cor', cor: 'accent' } };
  const { item } = bib.guardar({ cliente: 'dra' }, 'Faixa', [grande]);
  const r = bib.paraInserir(item, { largura: 1080, altura: 1350 });
  const a = bib.areaSegura(1080, 1350);
  const el = r.elementos[0];
  assert.ok(el.largura <= a.dir - a.esq + 0.5, `${el.largura}`);
  assert.ok(Math.abs(el.largura / el.altura - 4) < 0.01, 'a proporção fica');
  assert.ok(el.x >= a.esq - 1 && el.x + el.largura <= a.dir + 1);
  assert.match(r.avisos.join(' '), /maior que a área segura: entrou com \d+% do tamanho/);
  bib.remover({ cliente: 'dra' }, 'Faixa');
});

test('imagem cujo arquivo não chegou fica de fora com aviso; o resto entra', () => {
  const selo = { id: 'el-3', tipo: 'imagem', arquivo: 'a'.repeat(20) + '.png', x: 0, y: 0, largura: 100, altura: 100 };
  const { item } = bib.guardar({ cliente: 'dra' }, 'Selo com forma', [selo, BOTAO]);
  assert.equal(bib.listar({ cliente: 'dra' }).find((i) => i.nome === 'Selo com forma').faltando, 1, 'o painel sabe que falta a imagem');
  const r = bib.paraInserir(item, { existe: () => false });
  assert.deepEqual(r.elementos.map((e) => e.tipo), ['retangulo']);
  assert.match(r.avisos[0], /ainda não chegou a este computador/);
  assert.throws(() => bib.paraInserir({ ...item, elementos: [item.elementos[0]] }, { existe: () => false }), /não chegou/);
  bib.remover({ cliente: 'dra' }, 'Selo com forma');
});

const HTML_VAZIO = '<html><head></head><body></body></html>';
const montar = (slug, elementosDoCard, valores = {}) => render.montarHtml({ clienteId: ID[slug], templateHtml: HTML_VAZIO, largura: 1080, altura: 1350, valores, elementos: [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, exemplo: 'x' }], elementosDoCard }).html;

test('item GERAL inserido em duas marcas sai com as cores de cada uma', () => {
  const { item } = bib.guardar({ geral: true }, 'Botão', [BOTAO]);
  const doA = montar('dra', bib.paraInserir(item).elementos);
  const doB = montar('drb', bib.paraInserir(item).elementos);
  for (const h of [doA, doB]) assert.match(h, /data-elemento="el-cola[a-z0-9]+"[^>]*background:var\(--accent\)/);
  assert.match(doA, /--accent: #ff0000;/);
  assert.match(doB, /--accent: #0000ff;/);
  bib.remover({ geral: true }, 'Botão');
});

test('a biblioteca nunca está na arte sozinha: nada vira variável nem aparece no HTML sem inserir', () => {
  bib.guardar({ cliente: 'dra' }, 'CTA Agende', [BOTAO, PALAVRA]);
  const html = montar('dra', []);
  assert.doesNotMatch(html, /CTA Agende|AGENDE|--CTA/);
  assert.equal(render.variaveisCss(render.tokensDoCliente(ID.dra)).includes('CTA'), false);
  bib.remover({ cliente: 'dra' }, 'CTA Agende');
});

test('texto fixo colado sai com o texto guardado; a copy não entra nele', () => {
  const { item } = bib.guardar({ cliente: 'dra' }, 'CTA', [BOTAO, PALAVRA]);
  const { elementos } = bib.paraInserir(item, { slotsEmUso: ['titulo_1'] });
  const slot = elementos.find((e) => e.tipo === 'texto').slot;
  const html = montar('dra', elementos, { titulo_1: 'A copy do card', [slot]: 'copy por engano' });
  assert.match(html, new RegExp(`data-slot="${slot}"[^>]*>AGENDE<`));
  assert.doesNotMatch(html, /copy por engano/);
  assert.match(html, /A copy do card/, 'o texto da copy do modelo continua no lugar dele');
  bib.remover({ cliente: 'dra' }, 'CTA');
});

test('o motor só aceita texto colado se for fixo e num campo que o modelo não usa', () => {
  const base0 = { id: 'el-colaabc1', tipo: 'texto', x: 0, y: 0, largura: 300, exemplo: 'INTRUSO' };
  const lista = [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1' }];
  const aceitos = (doCard) => render.comElementosDoCard(lista, doCard, { largura: 1080, altura: 1350 }).map((e) => e.id);
  assert.deepEqual(aceitos([{ ...base0, slot: 'apoio_9' }]), ['el-1'], 'texto que não é fixo é a copy: fica de fora');
  assert.deepEqual(aceitos([{ ...base0, slot: 'titulo_1', fixo: true }]), ['el-1'], 'no campo do modelo tomaria o lugar da copy');
  assert.deepEqual(aceitos([{ ...base0, slot: 'apoio_9', fixo: true }]), ['el-1', 'el-colaabc1']);
});

test('miniatura: o mesmo HTML da arte, do tamanho do conjunto, com as cores da marca onde é vista', () => {
  const { item } = bib.guardar({ geral: true }, 'Mini', [BOTAO, PALAVRA]);
  const h = bib.htmlDaMiniatura(item, ID.drb);
  assert.match(h, /--largura: 400px;/);
  assert.match(h, /--accent: #0000ff;/);
  assert.match(h, />AGENDE</);
  bib.remover({ geral: true }, 'Mini');
});
