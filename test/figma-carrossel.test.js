'use strict';

/**
 * O carrossel do Figma de VERDADE (28/09/2026): o piloto dele é o carrossel da Dra. Exemplo — um
 * frame de 7560×1350 com 7 cards dentro, e três layouts (capa, miolo, final). O fixture é esse
 * frame ANONIMIZADO (test/fixtures/figma-carrossel.json): mesma estrutura, posições, tamanhos,
 * fontes e efeitos; textos, @ e cores trocados por valores de teste — dado de cliente não entra
 * no git.
 *
 * O que se protege: vira UM carrossel com layout por posição; o @, a marca d'água e o bloco da
 * médica viram os dados do cliente (nunca gravados na arte); cada card da copy cai nos campos do
 * layout daquela posição, na ordem de leitura.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-carrossel-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.env.GERADOR_ELEMENTOS = path.join(TMP, 'elementos');
process.env.FIGMA_TOKEN = 'token-de-teste';
process.env.GERADOR_FIGMA_API = 'https://figma.teste/v1';
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);

const figmaModelo = require('../src/core/figma-modelo.js');
const modelos = require('../src/core/modelos.js');
const render = require('../src/core/render.js');
const frase = require('../src/core/frase.js');
const FRAME = require('./fixtures/figma-carrossel.json');

const LINK = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=1188-401';
// o mesmo carrossel com o 5º card sem foto nenhuma — o "card só de texto" (Dra. Quarta, 01/10/2026)
const LINK_SO_TEXTO = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=1188-402';
const semImagem = (no) => ({ ...no, children: (no.children || []).filter((c) => !(c.fills || []).some((f) => f.type === 'IMAGE')).map(semImagem) });
const FRAME_SO_TEXTO = { ...FRAME, id: '1188:402', children: FRAME.children.map((c) => (c.name === 'Card 5' ? semImagem(c) : c)) };
// o carrossel "Vitrine" (15/10/2026): o card com DOIS preenchimentos (azul sólido + véu preto de 20%) e o
// card com a foto no PRÓPRIO frame (duas imagens empilhadas + véu)
const LINK_PILHA = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=1188-403';
const AZUL = { r: 4 / 255, g: 25 / 255, b: 64 / 255, a: 1 };
const FRAME_PILHA = { ...FRAME, id: '1188:403', children: FRAME.children.map((c) => (
  c.name === 'Card 2' ? { ...c, fills: [{ type: 'SOLID', color: AZUL }, { type: 'SOLID', opacity: 0.2, color: { r: 0, g: 0, b: 0, a: 1 } }] }
  : c.name === 'Card 5' ? { ...semImagem(c), fills: [{ type: 'IMAGE', imageRef: 'a' }, { type: 'IMAGE', imageRef: 'b' }, { type: 'SOLID', opacity: 0.2, color: AZUL }] }
  : c)) };
// a SEÇÃO do Figma com modelos soltos (10/11/2026, pedido dele: "uma sessão do figma, com os modelos separados
// que eu quero que entre no gerador"): um carrossel de 2 cards, uma capa 9:16, um estático e um frame escondido
const LINK_SECAO = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/X?node-id=1188-500';
const cardDe = (nome) => FRAME.children.find((c) => c.name === nome);
const comCaixa = (no, mudar) => ({ ...no, absoluteBoundingBox: { ...no.absoluteBoundingBox, ...mudar } });
const MINI = { id: '1188:501', type: 'FRAME', name: 'Mini carrossel', visible: true, children: [cardDe('Card 2'), cardDe('Card 3')],
  absoluteBoundingBox: { ...cardDe('Card 2').absoluteBoundingBox, width: 2160 } };
const SECAO = { id: '1188:500', type: 'SECTION', name: 'Modelos para o gerador', absoluteBoundingBox: { ...FRAME.absoluteBoundingBox, height: 1920 },
  children: [
    { ...comCaixa(cardDe('Card 5'), {}), id: '1188:503', name: 'Estático A' },
    { ...comCaixa(cardDe('Card 4'), { height: 1920 }), id: '1188:502', name: 'Capa Reels' },
    MINI,
    { ...cardDe('Card 6'), id: '1188:504', name: 'Rascunho escondido', visible: false },
  ] };
let exportados = [];
before(() => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/files/ABCDEFGHIJKLMNOPQRSTUV/nodes')) {
      const id = decodeURIComponent(/ids=([^&]+)/.exec(u)[1]);
      return { ok: true, status: 200, json: async () => ({ nodes: { [id]: { document: id === '1188:402' ? FRAME_SO_TEXTO : id === '1188:403' ? FRAME_PILHA : id === '1188:500' ? SECAO : FRAME } } }) };
    }
    if (u.includes('/images/ABCDEFGHIJKLMNOPQRSTUV')) {
      const ids = decodeURIComponent(/ids=([^&]+)/.exec(u)[1]).split(',');
      exportados = ids;
      return { ok: true, status: 200, json: async () => ({ images: Object.fromEntries(ids.map((i) => [i, `https://png.teste/${i}.png`])) }) };
    }
    if (u.startsWith('https://png.teste/')) return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(`png ${u}`) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
});

const papeisDe = (camadas) => camadas.map((c) => c.papel);

test('lê como carrossel: 7 cards, capa (1º), miolo (o layout que mais se repete no meio) e final (último)', async () => {
  const r = await figmaModelo.ler(LINK);
  assert.equal(r.tipo, 'carrossel');
  assert.equal(r.cards, 7);
  assert.deepEqual([r.largura, r.altura], [1080, 1350]);
    // o 2º card é uma variação; os 3º, 4º e 5º têm a mesma estrutura — o miolo é o 3º
  assert.deepEqual(r.posicoes.map((p) => [p.posicao, p.card]), [['capa', 'Card 1'], ['miolo', 'Card 3'], ['final', 'Card 7']]);
});

test('o que é da médica vira do cliente: @, marca d\'água (logo) e o bloco foto+nome (card)', async () => {
  const r = await figmaModelo.ler(LINK);
  const [capa, miolo, final] = r.posicoes;
  for (const p of [capa, miolo]) {
    assert.ok(p.camadas.some((c) => c.papel === 'arroba' && c.texto === '@dra.teste'), `${p.posicao}: o @ vira o @ do cliente`);
    assert.ok(p.camadas.some((c) => c.papel === 'logo' && /MARCA D/.test(c.nome)), `${p.posicao}: a marca d'água vira a logo do cliente`);
  }
  assert.ok(final.camadas.some((c) => c.papel === 'card' && c.nome === 'User'), 'final: foto de perfil + nome vira o card do cliente');
  assert.ok(!final.camadas.some((c) => c.texto === 'Dra. Teste'), 'o nome da médica não entra como texto: vem no card');
  // a capa: a foto, a faixa (retângulo) atrás do "fornada," e três textos da copy
  assert.equal(papeisDe(capa.camadas).filter((p) => p === 'foto').length, 1);
  assert.equal(capa.camadas.filter((c) => c.papel === 'titulo' || c.papel === 'apoio').length, 3);
});

let m;
test('cria UM carrossel: miolo no modelo, capa e final como posições; nada da médica gravado', async () => {
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel piloto' });
  assert.deepEqual(r.posicoes, ['capa', 'miolo', 'final']);
  m = modelos.porCodigo(r.codigo);
  assert.equal(m.tipo, 'carrossel');
  assert.ok(m.posicoes.capa.elementos.length && m.posicoes.final.elementos.length && m.elementos.length);
  const todos = [...m.elementos, ...m.posicoes.capa.elementos, ...m.posicoes.final.elementos];
  assert.ok(todos.some((e) => e.tipo === 'arroba') && todos.some((e) => e.tipo === 'logo') && todos.some((e) => e.tipo === 'card'));
  // o @ e a logo da médica nunca viram imagem fixa exportada do Figma
  const idsDoRodape = [];
  const achar = (no) => { if (/^@/.test(no.characters || '') || /MARCA D/.test(no.name || '')) idsDoRodape.push(no.id); (no.children || []).forEach(achar); };
  achar(FRAME);
  assert.ok(!exportados.some((i) => idsDoRodape.includes(i)), 'o @ e a marca d\'água não foram exportados como PNG');
  // a foto do miolo tem o degradê do Figma por cima (mesmo retângulo, IMAGE + GRADIENT)
  const iFoto = m.elementos.findIndex((e) => e.tipo === 'foto');
  assert.equal(m.elementos[iFoto + 1].fundo.tipo, 'degrade', 'o véu em degradê fica logo acima da foto');
});

test('cada quadro usa o layout da sua posição', () => {
  const doQuadro = (atual) => modelos.layoutDoQuadro(m, { atual, total: 7 }).posicao;
  assert.deepEqual([1, 2, 4, 6, 7].map(doQuadro), ['capa', 'miolo', 'miolo', 'miolo', 'final']);
  // num carrossel de um quadro só, é o miolo (o layout do modelo)
  assert.equal(modelos.layoutDoQuadro(m, { atual: 1, total: 1 }).posicao, 'miolo');
});

test('a copy de cada card cai nos campos do layout da posição, na ordem de leitura', () => {
  const card = (i, total, texto) => frase.dividir(texto, modelos.slotsDoQuadro(m, { atual: i, total }));
  // capa: três textos, de cima para baixo — "Antes de abrir a" / "fornada," / "eu escolho…"
  const capa = card(1, 7, 'Antes de abrir a\nfornada,\neu escolho a farinha com muita calma.');
  const slotsCapa = m.posicoes.capa.elementos.filter((e) => e.tipo === 'texto').sort((a, b) => a.y - b.y).map((e) => e.slot);
  assert.deepEqual(slotsCapa.map((s) => capa[s]), ['Antes de abrir a', 'fornada,', 'eu escolho a farinha com muita calma.']);
  // miolo: um texto só — o card inteiro nele
  const miolo = card(3, 7, 'Também confiro o forno, o tempo da massa e a casca do pão.');
  assert.deepEqual(Object.values(miolo), ['Também confiro o forno, o tempo da massa e a casca do pão.']);
  // final: a pergunta em cima e a chamada embaixo
  const final = card(7, 7, 'Quer saber qual pão combina com o seu café?\nMande uma mensagem para a padaria.');
  const slotsFinal = m.posicoes.final.elementos.filter((e) => e.tipo === 'texto').sort((a, b) => a.y - b.y).map((e) => e.slot);
  assert.deepEqual(slotsFinal.map((s) => final[s]), ['Quer saber qual pão combina com o seu café?', 'Mande uma mensagem para a padaria.']);
});

test('no PNG: o 1º quadro sai com a capa e o último com o final', () => {
  const html = (atual, valores) => render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores, elementos: m.elementos, estilos: m.estilos, posicoes: m.posicoes, quadro: { atual, total: 7 } }).html;
  const capaTexto = m.posicoes.capa.elementos.find((e) => e.tipo === 'texto').slot;
  assert.match(html(1, { [capaTexto]: 'ESTA É A CAPA' }), /ESTA É A CAPA/);
  const cardDoFinal = m.posicoes.final.elementos.some((e) => e.tipo === 'card');
  assert.ok(cardDoFinal);
  assert.match(html(7, {}), /class="el-adicionado el-card"/);
  assert.doesNotMatch(html(3, {}), /class="el-adicionado el-card"/, 'o miolo não tem o card do fechamento');
});

test('o fechamento: o texto em outra família (a do Times, no original) usa a fonte do destaque', () => {
  const textosDoFinal = m.posicoes.final.elementos.filter((e) => e.tipo === 'texto');
  assert.equal(textosDoFinal.length, 2);
  assert.equal(textosDoFinal.filter((e) => e.fonte === 'destaque').length, 1, 'só o texto na outra família');
});

test('foto grande de conteúdo que não é a do cliente fica de fora (nunca gravada no modelo)', () => {
  // o card 2 tem duas imagens grandes: a que vira a foto do cliente e a de conteúdo
  const card2 = FRAME.children[1];
  const imagens = figmaModelo.sugerirPapeis(figmaModelo.camadasDe(card2), card2).filter((c) => c.tipo === 'imagem' && !/MARCA/.test(c.nome));
  assert.deepEqual(imagens.map((c) => c.papel).sort(), ['foto', 'ignorar']);
});

test('o @ vem em caixa alta e espaçado como no Figma; o texto tem a altura da caixa para caber', () => {
  const arroba = m.posicoes.capa.elementos.find((e) => e.tipo === 'arroba');
  assert.equal(arroba.caixaAlta, true);
  assert.ok(arroba.letra > 0, 'espaço entre letras');
  const textos = [...m.elementos, ...m.posicoes.capa.elementos, ...m.posicoes.final.elementos].filter((e) => e.tipo === 'texto');
  assert.ok(textos.every((t) => t.altura > 0), 'todo texto guarda a altura da caixa');
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores: {}, elementos: m.elementos, estilos: m.estilos, posicoes: m.posicoes, quadro: { atual: 7, total: 7 } });
  assert.match(html, /data-caber-altura="\d+"/);
});

test('a foto do fechamento herda a opacidade do preenchimento de imagem (20% no Figma)', () => {
  const foto = m.posicoes.final.elementos.find((e) => e.tipo === 'foto');
  assert.equal(foto.opacidade, 20);
});

// ── fontes fixas (29/09/2026, "a opção de colocar uma fonte fixa ou usar as fontes do cliente") ──
test('"as do cliente" (o padrão): nenhum texto guarda família — cada cliente sai com a dele', () => {
  const textos = [...m.elementos, ...m.posicoes.capa.elementos].filter((e) => e.tipo === 'texto');
  assert.ok(textos.length && textos.every((t) => !t.familia));
});

test('"fixas": cada texto guarda a família do Figma, a arte a usa com a do cliente de reserva', async () => {
  const lido = await figmaModelo.ler(LINK);
  assert.ok(lido.familias.length > 0, 'a folha mostra as fontes do arquivo');
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel fontes fixas', fontes: 'fixas' });
  const fixo = modelos.porCodigo(r.codigo);
  const texto = fixo.posicoes.capa.elementos.find((e) => e.tipo === 'texto');
  assert.ok(lido.familias.includes(texto.familia), `${texto.familia} veio do Figma`);
  // o fetch do teste não é o Google: a família não baixa, e isso vira aviso (não erro)
  assert.ok(r.avisos.some((a) => a.includes(texto.familia) && /fonte do cliente/.test(a)), r.avisos.join(' | '));
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(fixo.html_path, 'utf8'), largura: fixo.largura, altura: fixo.altura, valores: {}, elementos: fixo.elementos, estilos: fixo.estilos, posicoes: fixo.posicoes, quadro: { atual: 1, total: 7 } });
  assert.ok(html.includes(`font-family:'${texto.familia}', var(--`), 'a família fixa na frente, a do papel de reserva');
});

test('família com caractere de CSS não entra (nem no modelo, nem na arte)', () => {
  const codigo = modelos.porCodigo(m.codigo).codigo;
  const r = modelos.salvarElementos(codigo, [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500, familia: "X'; } body { display:none" }]);
  assert.equal(r.elementos[0].familia, undefined);
});

// ── cores fixas (29/09/2026, "tem modelos que as cores não podem mudar, independente da id. visual") ──
test('"as do cliente" (o padrão): as cores são da marca, com a do Figma de reserva', () => {
  const cores = JSON.stringify([...m.elementos, ...m.posicoes.capa.elementos]).match(/"cor":"[^"]+"/g) || [];
  assert.ok(cores.length && cores.some((c) => c.includes('|')), cores.slice(0, 3).join(' '));
});

test('"cores fixas": nenhuma cor do modelo depende da marca — fundos, degradês, textos e estilos', async () => {
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel cores fixas', cores: 'fixas' });
  const fixo = modelos.porCodigo(r.codigo);
  const tudo = JSON.stringify([fixo.elementos, fixo.estilos, fixo.posicoes]);
  const cores = tudo.match(/"cor(Realce)?":"[^"]+"/g) || [];
  assert.ok(cores.length > 3, 'tem cor para conferir');
  assert.ok(cores.every((c) => /"(#[0-9a-f]{3,8}|transparente)"$/i.test(c)), cores.filter((c) => !/#/.test(c) || c.includes('|')).join(' '));
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(fixo.html_path, 'utf8'), largura: fixo.largura, altura: fixo.altura, valores: {}, elementos: fixo.elementos, estilos: fixo.estilos, posicoes: fixo.posicoes, quadro: { atual: 3, total: 7 } });
  const doElemento = html.slice(html.indexOf('data-adicionado'));
  assert.doesNotMatch(doElemento, /background:var\(--(accent|background_primary|text_primary)/, 'o fundo dos elementos não usa token da marca');
});

test('fixarCores troca "token|#hex" por "#hex" em qualquer profundidade, e deixa o resto', () => {
  assert.deepEqual(figmaModelo.fixarCores({ a: 'accent|#ff0000', b: [{ cor: 'text_primary|#fff' }], c: 'texto normal', d: 3 }), { a: '#ff0000', b: [{ cor: '#fff' }], c: 'texto normal', d: 3 });
});

test('card só de texto no meio de cards com foto vira a 4ª posição, e o quadro marcado "só texto" usa ela', async () => {
  const r = await figmaModelo.ler(LINK_SO_TEXTO);
  assert.deepEqual(r.posicoes.map((p) => [p.posicao, p.card]), [['capa', 'Card 1'], ['miolo', 'Card 3'], ['final', 'Card 7'], ['so-texto', 'Card 5']]);
  const criado = await figmaModelo.criar(LINK_SO_TEXTO, { nome: 'Carrossel com só texto' });
  const mt = modelos.porCodigo(criado.codigo);
  assert.ok(mt.posicoes['so-texto'].elementos.length);
  assert.ok(!mt.posicoes['so-texto'].elementos.some((e) => e.tipo === 'foto'), 'o layout só texto não tem foto');
  assert.equal(modelos.layoutDoQuadro(mt, { atual: 4, total: 7, soTexto: true }).posicao, 'so-texto');
  // o "só texto" vence até a capa e o final: foi ele que a copy pediu
  assert.equal(modelos.layoutDoQuadro(mt, { atual: 7, total: 7, soTexto: true }).posicao, 'so-texto');
  assert.equal(modelos.layoutDoQuadro(mt, { atual: 4, total: 7 }).posicao, 'miolo');
});

test('modelo sem layout só texto: o quadro "só texto" fica com o layout da posição dele', () => {
  assert.equal(modelos.layoutDoQuadro(m, { atual: 4, total: 7, soTexto: true }).posicao, 'miolo');
  assert.equal(modelos.layoutDoQuadro(m, { atual: 1, total: 7, soTexto: true }).posicao, 'capa');
});

test('carrossel em que todos os cards têm foto não ganha layout só texto', async () => {
  const r = await figmaModelo.ler(LINK);
  assert.ok(!r.posicoes.some((p) => p.posicao === 'so-texto'));
});

test('o exemplo guarda a quebra do Figma (U+2028) e o trecho em outro peso como [peso]trecho[/]', () => {
  const no = { characters: 'Os 6 fermentos têm prova ✔ Pães', style: { fontWeight: 700 }, characterStyleOverrides: [...Array(15).fill(0), ...Array(9).fill(1), 1, 1, 1, 1, 1, 1, 1], styleOverrideTable: { 1: { fontWeight: 400 } } };
  assert.equal(figmaModelo.exemploDoTexto(no), 'Os 6 fermentos [400]têm prova\n✔ Pães[/]');
  assert.equal(figmaModelo.exemploDoTexto({ characters: 'um dois', style: { fontWeight: 400 } }), 'um\ndois');
  // e a arte quebra a linha no U+2028 que chega colado na copy
  assert.match(render.marcarTexto('um dois'), /um<br>dois/);
});

// ── Card a card (15/10/2026, pedido dele: "modelos de carrossel que têm diferentes escopos e estruturas no
// corpo … quando eu enviar o link do Figma eu conseguir replicar o mesmo layout") ──────────────────────
test('ler também traz o carrossel card a card: 7 layouts na ordem, e avisa que o meio varia', async () => {
  const r = await figmaModelo.ler(LINK);
  assert.deepEqual(r.sequencia.map((p) => [p.posicao, p.numero, p.card]), [['card-1', 1, 'Card 1'], ['miolo', 2, 'Card 2'], ['card-3', 3, 'Card 3'], ['card-4', 4, 'Card 4'], ['card-5', 5, 'Card 5'], ['card-6', 6, 'Card 6'], ['card-7', 7, 'Card 7']]);
  assert.equal(r.meioVaria, true, 'o 2º card é diferente dos 3º–5º: com capa/corpo/final ele se perderia');
});

test('criar card a card: cada card do Figma vira o layout dele, e o carrossel usa o de mesmo número', async () => {
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel card a card', estrutura: 'sequencia' });
  const m = modelos.porCodigo(r.codigo);
  assert.equal(modelos.cardsEmSequencia(m), 7);
  assert.deepEqual(Object.keys(m.posicoes).sort(), ['card-1', 'card-3', 'card-4', 'card-5', 'card-6', 'card-7']);
  const pos = (atual, total) => modelos.layoutDoQuadro(m, { atual, total }).posicao;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((i) => pos(i, 7)), ['card-1', 'miolo', 'card-3', 'card-4', 'card-5', 'card-6', 'card-7'], '7 cards = os 7 do Figma');
  // o card 2 do Figma (a variação) é o do card 2 do carrossel — nada se perde
  const doFigma = FRAME.children.find((c) => c.name === 'Card 2');
  assert.ok(doFigma, 'o fixture tem o Card 2');
  assert.notDeepEqual(modelos.layoutDoQuadro(m, { atual: 2, total: 7 }).elementos.map((e) => e.tipo), modelos.layoutDoQuadro(m, { atual: 3, total: 7 }).elementos.map((e) => e.tipo));
});

test('card a card com outro tamanho de carrossel: o último usa o último layout, os do meio se repetem', async () => {
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel card a card 2', estrutura: 'sequencia' });
  const m = modelos.porCodigo(r.codigo);
  const pos = (atual, total) => modelos.layoutDoQuadro(m, { atual, total }).posicao;
  assert.deepEqual([1, 2, 3, 4].map((i) => pos(i, 4)), ['card-1', 'miolo', 'card-3', 'card-7'], '4 cards: os 3 primeiros e o último do Figma');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => pos(i, 10)), ['card-1', 'miolo', 'card-3', 'card-4', 'card-5', 'card-6', 'miolo', 'card-3', 'card-4', 'card-7'], '10 cards: depois do 6º, o meio (2 a 6) se repete');
  assert.equal(pos(1, 1), 'card-1', 'um card só: o primeiro');
});

test('capa, corpo e final continua igual quando escolhido (e é o padrão da linha de comando)', async () => {
  const r = await figmaModelo.criar(LINK, { nome: 'Carrossel 3 layouts', estrutura: 'posicoes' });
  const m = modelos.porCodigo(r.codigo);
  assert.equal(modelos.cardsEmSequencia(m), 0);
  assert.deepEqual([1, 4, 7].map((i) => modelos.layoutDoQuadro(m, { atual: i, total: 7 }).posicao), ['capa', 'miolo', 'final']);
});

test('o fundo do card com vários preenchimentos entra inteiro, e a foto do próprio frame vira a foto do card', async () => {
  const r = await figmaModelo.criar(LINK_PILHA, { nome: 'Carrossel pilha', estrutura: 'sequencia' });
  const m = modelos.porCodigo(r.codigo);
  const card2 = modelos.layoutDoQuadro(m, { atual: 2, total: 7 }).elementos;
  const fundos = card2.filter((e) => e.tipo === 'retangulo' && e.x === 0 && e.y === 0 && e.largura === m.largura);
  assert.ok(fundos.length >= 2, 'o azul e o véu, os dois');
  assert.equal(fundos[0].fundo.alfa, 100, 'o azul de baixo é sólido (antes só o véu de 20% entrava)');
  assert.equal(fundos[1].fundo.alfa, 20);
  const card5 = modelos.layoutDoQuadro(m, { atual: 5, total: 7 }).elementos;
  assert.equal(card5[0].tipo, 'foto', 'a imagem do frame é a foto do card, atrás de tudo');
  assert.equal(card5.filter((e) => e.tipo === 'foto').length, 1, 'duas imagens empilhadas: só a de cima (a outra não aparece)');
  assert.equal(card5[1].tipo, 'retangulo', 'o véu por cima da foto');
});

test('texto que atravessa os cards guarda o x do Figma; texto sobre véu de degradê não é preso a ele', () => {
  const { formaSob } = require('../src/core/texto-na-forma.js');
  const veu = { id: 'el-1', tipo: 'retangulo', x: 0, y: 819, largura: 1080, altura: 531, camada: 'atras', fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: '#000000', alfa: 0, pos: 0 }, { cor: '#000000', alfa: 80, pos: 100 }] } };
  const faixa = { ...veu, id: 'el-3', fundo: { tipo: 'cor', cor: '#ffffff', alfa: 100 } };
  const texto = { id: 'el-2', tipo: 'texto', x: 214, y: 884, largura: 653, altura: 83, camada: 'atras' };
  assert.equal(formaSob([veu, texto], texto, { largura: 1080, altura: 1350 }), null, 'o véu não prende');
  assert.equal(formaSob([faixa, texto], texto, { largura: 1080, altura: 1350 })?.id, 'el-3', 'a faixa de cor continua prendendo');
});

test('trecho com cor e sublinhado: a arte mostra uma vez só, com a cor e o sublinhado', () => {
  const html = render.marcarTexto('dar [700 #edc31e]depois de uma noite[/] e [400 _]isto[/].');
  assert.match(html, /<span style="font-weight:700;color:#edc31e">depois de uma noite<\/span>/);
  assert.match(html, /<span style="font-weight:400;text-decoration:underline[^"]*">isto<\/span>/);
  assert.equal(render.marcarTexto('[700]negrito[/]'), '<span style="font-weight:700">negrito</span>', 'a marca antiga continua igual');
});

test('cores do cliente: o fundo escuro, o destaque mais vivo e a outra cor viram papéis diferentes', () => {
  const c = (h) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 });
  const caixa = { x: 0, y: 0, width: 100, height: 100 };
  const frame = { absoluteBoundingBox: caixa, fills: [{ type: 'SOLID', color: c('#041940') }], children: [
    { absoluteBoundingBox: caixa, fills: [{ type: 'SOLID', color: c('#607aaa') }] },
    { absoluteBoundingBox: caixa, fills: [{ type: 'SOLID', color: c('#ffffff') }], styleOverrideTable: { 1: { fills: [{ type: 'SOLID', color: c('#edc31e') }] } } },
    { absoluteBoundingBox: { x: 500, y: 0, width: 10, height: 10 }, fills: [{ type: 'SOLID', color: c('#ff0000') }] },
  ] };
  const m = figmaModelo.papeisDasCores(frame);
  assert.equal(m.get('#041940'), 'background_primary', 'o azul-marinho do fundo é o fundo da marca');
  assert.equal(m.get('#edc31e'), 'accent', 'o amarelo do destaque é o accent');
  assert.equal(m.get('#607aaa'), 'text_secondary', 'o azul claro do número é a outra cor');
  assert.equal(m.has('#ff0000'), false, 'o que está fora do frame não conta');
});

test('a fila de cadastro (11.3): um layout por card, na ordem, sem criar modelo', async () => {
  const pasta = path.join(process.env.GERADOR_TEMPLATES, 'carrossel');
  const antes = fs.readdirSync(pasta).length;
  const r = await figmaModelo.layoutsDosCards(LINK);
  assert.equal(r.layouts.length, FRAME.children.filter((c) => c.type === 'FRAME' && c.visible !== false).length);
  assert.deepEqual(r.layouts.map((l) => l.posicao).slice(0, 3), ['card-1', 'card-2', 'card-3']);
  assert.ok(r.layouts.every((l) => l.elementos.length && l.largura === 1080 && l.altura === 1350 && l.nome));
  assert.ok(r.layouts.every((l) => l.slots.every((s) => s.tipo === 'texto' && l.elementos.some((e) => e.slot === s.slot))));
  assert.equal(r.layouts[0].origem.posicao, 'card-1');
  assert.equal(fs.readdirSync(pasta).length, antes, 'nenhum modelo novo');
});

test('a SEÇÃO do Figma com modelos soltos: cada frame vira um layout, no formato dele; o carrossel de dentro, card a card', async () => {
  const r = await figmaModelo.layoutsDosCards(LINK_SECAO);
  // a ordem de leitura da seção (da esquerda para a direita), não a ordem das camadas; o escondido fica fora
  assert.deepEqual(r.layouts.map((l) => l.nome), ['Mini carrossel · Card 2', 'Mini carrossel · Card 3', 'Capa Reels', 'Estático A']);
  assert.deepEqual(r.layouts.map((l) => `${l.largura}x${l.altura}`), ['1080x1350', '1080x1350', '1080x1920', '1080x1350'], 'a capa 9:16 fica 9:16');
  assert.deepEqual(r.layouts.map((l) => l.posicao), ['card-1', 'card-2', 'card-3', 'card-4']);
  assert.ok(r.layouts.every((l) => l.elementos.length), 'todos com camadas');
  assert.equal(r.layouts[2].origem.card, 'Capa Reels');
  // a capa usa a altura toda: algum elemento passa da altura do card 4:5
  assert.ok(r.layouts[2].elementos.some((e) => e.y + e.altura > 1350) || r.layouts[2].elementos.some((e) => e.altura > 1350));
  // os frames de dentro: os mesmos que a conferência compara com o Figma
  assert.deepEqual(figmaModelo.framesDoLink(SECAO).map((f) => f.id), [cardDe('Card 2').id, cardDe('Card 3').id, '1188:502', '1188:503']);
  assert.equal(figmaModelo.framesDoLink(FRAME).length, 7, 'o carrossel de sempre continua card a card');
});

test('só a SEÇÃO abre em frames: um frame de arte com frames dentro (auto layout) continua sendo uma arte; seção dentro de seção abre', () => {
  const caixa = (x, y, w, h) => ({ x, y, width: w, height: h });
  const arte = { id: '9:1', type: 'FRAME', name: 'Arte', absoluteBoundingBox: caixa(0, 0, 1080, 1350), children: [
    { id: '9:2', type: 'FRAME', name: 'Grupo do título', absoluteBoundingBox: caixa(80, 100, 900, 300), children: [] },
    { id: '9:3', type: 'FRAME', name: 'Botão', absoluteBoundingBox: caixa(80, 1100, 400, 120), children: [] },
  ] };
  assert.deepEqual(figmaModelo.framesDoLink(arte).map((f) => f.id), ['9:1']);
  const dentro = { id: '9:10', type: 'SECTION', name: 'Por dentro', absoluteBoundingBox: caixa(2000, 0, 1080, 1350), children: [{ ...arte, id: '9:11', absoluteBoundingBox: caixa(2000, 0, 1080, 1350) }] };
  const fora = { id: '9:20', type: 'SECTION', name: 'Por fora', absoluteBoundingBox: caixa(0, 0, 4000, 1350), children: [dentro, { ...arte, id: '9:21' }] };
  assert.deepEqual(figmaModelo.framesDoLink(fora).map((f) => f.id), ['9:21', '9:11'], 'a arte solta (x 0) e a da seção de dentro (x 2000), na ordem de leitura');
});
