'use strict';

/**
 * Modelo a partir do Figma (28/09/2026). Um Figma de mentira (as rotas /files/:key/nodes e
 * /images/:key da API) com um frame de 540×675 — METADE do 1080×1350, para provar a escala — com o
 * que aparece num modelo de verdade: fundo em degradê, foto com cantos, título e apoio, círculo
 * com sombra, ícone vetorial, logo, linha e uma camada fora do frame.
 *
 * Decisões dele que o teste protege: cor vira token da marca COM a do Figma de reserva; o sistema
 * adivinha foto/logo/textos e ele pode trocar; objeto complexo vira imagem fixa exportada.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-modelo-'));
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

const { FRAME } = require('./fixtures/figma-frame.js');

const pedidos = [];
before(() => {
  global.fetch = async (url, init) => {
    pedidos.push({ url: String(url), token: init?.headers?.['X-Figma-Token'] });
    const u = String(url);
    if (u.startsWith('https://figma.teste/v1/files/ABCDEFGHIJKLMNOPQRSTUV/nodes')) return { ok: true, status: 200, json: async () => ({ nodes: { '10:1': { document: FRAME } } }) };
    if (u.startsWith('https://figma.teste/v1/images/ABCDEFGHIJKLMNOPQRSTUV')) {
      const ids = decodeURIComponent(/ids=([^&]+)/.exec(u)[1]).split(',');
      return { ok: true, status: 200, json: async () => ({ images: Object.fromEntries(ids.map((i) => [i, `https://png.teste/${i}.png`])) }) };
    }
    if (u.startsWith('https://png.teste/')) return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(`png de ${u}`) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
});
const LINK = 'https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/Modelos?node-id=10-1&t=abc';

test('ler: formato pelo tamanho e o papel sugerido de cada camada (o que está escondido não aparece)', async () => {
  const r = await figmaModelo.ler(LINK);
  assert.equal(r.tipo, 'estatico');
  assert.deepEqual([r.largura, r.altura], [540, 675]);
  const papel = Object.fromEntries(r.camadas.map((c) => [c.nome, c.papel]));
  assert.deepEqual(papel, {
    Fundo: 'forma', 'Rectangle 7': 'foto', Headline: 'titulo', Sub: 'apoio', Bolinha: 'forma',
    'Ícone seta': 'arte', 'Logo Clínica': 'logo', Divisor: 'forma', 'Rascunho fora': 'forma',
  });
  assert.ok(pedidos.every((p) => p.token === 'token-de-teste'), 'a chave do Figma vai no cabeçalho');
});

let criado;
test('criar: cada camada vira o elemento certo, no lugar certo, na escala do app (540 → 1080)', async () => {
  // ele troca um papel na tela: o subtítulo vira arte fixa
  const r = await figmaModelo.criar(LINK, { nome: 'Antes e depois (Figma)', papeis: { '10:5': 'arte' } });
  criado = modelos.porCodigo(r.codigo);
  const els = JSON.parse(fs.readFileSync(path.join(path.dirname(criado.html_path), `${r.codigo}.json`), 'utf8')).elementos;
  const porTipo = (t) => els.filter((e) => e.tipo === t);
  // fundo do frame primeiro, depois a ordem do Figma (de trás para a frente)
  assert.deepEqual(els.map((e) => e.tipo), ['retangulo', 'retangulo', 'foto', 'texto', 'imagem', 'retangulo', 'imagem', 'logo', 'linha']);
  assert.deepEqual(els[0], { ...els[0], x: 0, y: 0, largura: 1080, altura: 1350 });
  const foto = porTipo('foto')[0];
  assert.deepEqual([foto.x, foto.y, foto.largura, foto.altura, foto.raio], [60, 60, 960, 640, 24]);
  const titulo = porTipo('texto')[0];
  assert.deepEqual({ slot: titulo.slot, corpo: titulo.corpo, peso: titulo.peso, alinhamento: titulo.alinhamento, caixaAlta: titulo.caixaAlta, fonte: titulo.fonte, cor: titulo.cor },
    { slot: 'titulo_1', corpo: 64, peso: 700, alinhamento: 'centro', caixaAlta: true, fonte: 'headline', cor: 'text_primary|#ffffff' });
  const json = JSON.parse(fs.readFileSync(path.join(path.dirname(criado.html_path), `${r.codigo}.json`), 'utf8'));
  assert.deepEqual(json.estilos.titulo_1, { letra: 5, linha: 120 });
  assert.equal(json.subtipo, 'do figma');
  assert.equal(json.figma.frame, 'Card Antes e Depois');
});

test('cores viram a marca com a do Figma de reserva; degradê e sombra passam', () => {
  const els = modelos.porCodigo(criado.codigo).elementos;
  const [fundoFrame, degrade] = els;
  assert.equal(fundoFrame.fundo.cor, 'background_primary|#0d1217');
  assert.equal(degrade.fundo.tipo, 'degrade');
  assert.equal(degrade.fundo.angulo, 180, 'de cima para baixo');
  assert.deepEqual(degrade.fundo.paradas.map((p) => p.alfa), [0, 100]);
  const bolinha = els.find((e) => e.tipo === 'retangulo' && e.forma === 'elipse');
  assert.equal(bolinha.fundo.cor, 'accent|#007594');
  assert.deepEqual(bolinha.sombra, { dist: 4, desfoque: 20, alfa: 30 });
  assert.equal(els.find((e) => e.tipo === 'linha').cor, 'text_primary|#ffffff');
});

test('objeto complexo e o texto que ele marcou como arte viram imagem fixa, num pedido só ao Figma', () => {
  const els = modelos.porCodigo(criado.codigo).elementos;
  const imagens = els.filter((e) => e.tipo === 'imagem');
  assert.equal(imagens.length, 2);
  assert.ok(imagens.every((i) => require('../src/core/imagens-de-elemento.js').existe(i.arquivo)));
  const icone = imagens[1];
  assert.deepEqual([icone.x, icone.y, icone.largura, icone.altura], [496, 996, 88, 88], 'a caixa DESENHADA (com a sombra), não a do vetor');
  assert.equal(pedidos.filter((p) => p.url.includes('/images/')).length, 1);
  assert.ok(!els.some((e) => e.x > 1080 * 1.5), 'o rascunho fora do frame ficou de fora');
});

test('no PNG: a foto vai no recorte, a de fundo sai, e a cor da marca vale com a reserva', () => {
  const m = modelos.porCodigo(criado.codigo);
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores: { titulo_1: 'RESULTADO' }, elementos: m.elementos, estilos: m.estilos });
  assert.match(html, /class="el-adicionado el-foto"/);
  assert.match(html, /body > \.foto \{ display: none !important; \}/);
  assert.match(html, /var\(--background_primary, #0d1217\)/);
  // os elementos vêm DEPOIS da foto de fundo da tela em branco (antes, ela os cobria)
  assert.ok(html.indexOf('class="foto"') < html.indexOf('data-elemento="el-1"'));
});

test('link sem frame, ou frame que não existe: diz o que fazer', async () => {
  await assert.rejects(figmaModelo.ler('https://www.figma.com/design/ABCDEFGHIJKLMNOPQRSTUV/Modelos'), /apontar um frame/);
  await assert.rejects(figmaModelo.ler('https://www.figma.com/design/ZZZZZZZZZZZZZZZZZZZZZZ/X?node-id=1-1'), /não achou esse frame/);
});

// ── carrossel (28/09/2026: "o teste que eu vou mandar para piloto é um carrossel") ──────────────

test('carrossel: frame com nome de carrossel já vem como carrossel', async () => {
  const antes = FRAME.name;
  FRAME.name = 'Carrossel Fornada — slide 1';
  try {
    assert.equal((await figmaModelo.ler(LINK)).tipo, 'carrossel');
  } finally {
    FRAME.name = antes;
  }
});

test('carrossel: cada card da copy — 1ª linha no título, o resto no apoio; card de uma linha só no título', async () => {
  const r = await figmaModelo.criar(LINK, { tipo: 'carrossel', nome: 'Carrossel do Figma' });
  const m = modelos.porCodigo(r.codigo);
  assert.equal(m.tipo, 'carrossel');
  const frase = require('../src/core/frase.js');
  // os cards como a copy manda (o mesmo formato do test/fixtures/copies-24-09.js)
  const cards = ['Método Exemplo\nResultado Fornada de teste', 'Essa massa de teste cresceu demais\ne ficou com bolhas na casca.', 'Fale com a equipe pelo WhatsApp'];
  const quadros = cards.map((c) => frase.dividir(c, m.slots));
  assert.deepEqual(quadros[0], { titulo_1: 'Método Exemplo', apoio_1: 'Resultado Fornada de teste' });
  assert.deepEqual(quadros[1], { titulo_1: 'Essa massa de teste cresceu demais', apoio_1: 'e ficou com bolhas na casca.' });
  assert.deepEqual(quadros[2], { titulo_1: 'Fale com a equipe pelo WhatsApp' });
  // cada quadro no PNG: o texto do card, e o contador do quadro para o CSS
  const { html } = render.montarHtml({ clienteId: 0, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, valores: quadros[1], elementos: m.elementos, estilos: m.estilos, quadro: { atual: 2, total: 3 } });
  assert.match(html, /Essa massa de teste cresceu demais/);
  assert.match(html, /--quadro-atual: 2; --quadro-total: 3;/);
});

test('modelo de antes: dois textos no card — o segundo vai para o apoio (15/10/2026); a frase quebrada fica junta', () => {
  const frase = require('../src/core/frase.js');
  const carrossel01 = modelos.porCodigo('tpl-carrossel-01');
  // pedido dele: "ver que tem dois textos, e já distribui para o próximo bloco de texto"
  const r = frase.dividir('Conheça o Método Exemplo.\nResultado da Fornada de teste', carrossel01.slots);
  assert.deepEqual([r.texto, r.apoio], ['Conheça o Método Exemplo.', 'Resultado da Fornada de teste']);
  // sem pontuação no fim da 1ª linha, é um título em duas linhas: fica junto (como antes)
  assert.equal(frase.dividir('Método Exemplo\nResultado Fornada de teste', carrossel01.slots).apoio, undefined);
  assert.equal(frase.dividir('PÃO DE.\nFERMENTO NATURAL', carrossel01.slots).apoio, undefined, 'título em caixa alta quebrado fica junto');
  assert.equal(r.assinatura, undefined, 'a assinatura do rodapé nunca recebe copy');
  // a segunda linha começando com minúscula é a mesma frase: fica no bloco
  const junta = frase.dividir('Quando o pão passa\na dourar por cima, vale virar a forma', carrossel01.slots);
  assert.equal(junta.texto, 'Quando o pão passa\na dourar por cima, vale virar a forma');
  assert.equal(junta.apoio, undefined);
  // o segundo texto que não cabe no apoio (90) fica todo no bloco, como antes
  const longo = frase.dividir(`Título curto.\n${'Um texto de apoio muito comprido '.repeat(4)}`, carrossel01.slots);
  assert.equal(longo.apoio, undefined);
});

test('blocos da copy: linha em branco, quebra de linha e a 1ª frase com cara de título numa linha só', () => {
  const { blocosDaCopy } = require('../src/core/frase.js');
  assert.deepEqual(blocosDaCopy('Pão de fermentação tem hora certa? Depende da temperatura e da sua massa.'), ['Pão de fermentação tem hora certa?', 'Depende da temperatura e da sua massa.']);
  assert.deepEqual(blocosDaCopy('A Dra. Ana explica o pós-operatório com calma e detalhe'), ['A Dra. Ana explica o pós-operatório com calma e detalhe'], '"Dra." não é fim de frase');
  assert.deepEqual(blocosDaCopy('Um dia com pão amanhecido vs. um dia depois de assar com o protocolo'), ['Um dia com pão amanhecido vs. um dia depois de assar com o protocolo'], '"vs." não é fim de frase');
  assert.deepEqual(blocosDaCopy('Você sova, espera a massa… mas o pão não cresce do jeito que você quer.'), ['Você sova, espera a massa… mas o pão não cresce do jeito que você quer.'], 'minúscula depois é a mesma frase');
  assert.deepEqual(blocosDaCopy('Um\n\nDois'), ['Um', 'Dois']);
  assert.deepEqual(blocosDaCopy('Antes de abrir a\nfornada,', { juntarContinuacao: true }), ['Antes de abrir a fornada,']);
});

/**
 * O verificador de identidade (10/11/2026): o modelo que vem com cores ou fontes "Fixas do Figma" é fixo de
 * PROPÓSITO (decisão dele, "aceite o recomendado") — a importação grava o motivo e o verificador aceita. O que
 * vem com a identidade do cliente (o padrão) não leva marca nenhuma, e também passa.
 */
test('importar com "Fixas do Figma" grava a identidade fixa com o motivo; o padrão não marca, e os dois passam', async () => {
  const lint = require('../src/core/lint-identidade.js');
  const fixo = await figmaModelo.criar(LINK, { nome: 'Fixo do Figma', cores: 'fixas', fontes: 'fixas' });
  const jf = JSON.parse(fs.readFileSync(path.join(process.env.GERADOR_TEMPLATES, fixo.tipo, `${fixo.codigo}.json`), 'utf8'));
  assert.match(jf.identidadeFixa.motivo, /cores e fontes fixas do Figma/);
  assert.equal(lint.achadosDoJson(jf).length, 0);
  // sem a marca, o mesmo modelo seria recusado: é a marca que o deixa passar
  assert.ok(lint.achadosDoJson({ ...jf, identidadeFixa: undefined }).length > 0);
  const padrao = await figmaModelo.criar(LINK, { nome: 'Da marca' });
  const jp = JSON.parse(fs.readFileSync(path.join(process.env.GERADOR_TEMPLATES, padrao.tipo, `${padrao.codigo}.json`), 'utf8'));
  assert.equal(jp.identidadeFixa, undefined);
  assert.deepEqual(lint.achadosDoJson(jp), []);
});
