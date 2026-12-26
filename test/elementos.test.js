'use strict';

/**
 * Elementos adicionados pelo editor (Epic 004, Story 4.1, 25/09/2026): o retângulo, com cor ou
 * degradê. Pedido dele: um editor "tipo Canva". Pasta de modelos e base isoladas; o render é o
 * de verdade (Chromium), porque o que importa é onde o retângulo cai e de que cor sai.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-elementos-'));
// Só os modelos versionados: o que ele cria e apaga no app não muda o catálogo do teste.
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(PASTA);
process.env.GERADOR_TEMPLATES = PASTA;
const BASE_TESTE = path.join(os.tmpdir(), `gerador-elementos-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;
process.env.GERADOR_ELEMENTOS = path.join(PASTA, '_imagens');

const modelos = require('../src/core/modelos.js');
const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
  fs.rmSync(PASTA, { recursive: true, force: true });
});

modelos.sincronizar();
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('el', 'Dr. Elemento', 1)");
const cliente = base.consultarUm("SELECT id FROM cliente WHERE slug = 'el'");
base.executar("INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, 'cores', 'accent', '#ff0000')", cliente.id);
const copia = modelos.duplicar('tpl-capa-02', { nome: 'Com retângulo' });

const RET = { id: 'el-1', tipo: 'retangulo', x: 100, y: 200, largura: 300, altura: 150, fundo: { tipo: 'cor', cor: 'accent' } };

// Desde 29/09/2026 o calibrado se edita direto ("editar os modelos já prontos sem duplicar"):
// ganha o elemento, e o original volta com voltarAoOriginal (test/duplicar.test.js).
test('calibrado no Figma ganha elemento direto, e volta ao original', () => {
  assert.equal(modelos.salvarElementos('tpl-capa-02', [RET]).elementos.length, 1);
  assert.equal((modelos.voltarAoOriginal('tpl-capa-02').elementos || []).length, 0);
});

test('o núcleo confere tudo o que vem da tela', () => {
  const tenta = (e) => () => modelos.salvarElementos(copia.codigo, [{ ...RET, ...e }]);
  assert.throws(tenta({ tipo: 'circulo' }), /não existe/);
  assert.throws(tenta({ id: 'x1' }), /id/);
  assert.throws(tenta({ fundo: { tipo: 'cor', cor: 'red; background:url(x)' } }), /não é um token/);
  assert.throws(tenta({ x: 99999 }), /x/);
  assert.throws(tenta({ largura: 0 }), /largura/);
  assert.throws(tenta({ fundo: { tipo: 'degrade', paradas: [{ cor: 'accent' }] } }), /de 2 a 4/);
  assert.throws(() => modelos.salvarElementos(copia.codigo, [RET, RET]), /repetido/);
});

test('grava normalizado, o catálogo devolve, e a cópia do modelo leva junto', () => {
  const m = modelos.salvarElementos(copia.codigo, [{ ...RET, x: 100.4 }]);
  assert.deepEqual(m.elementos, [{ ...RET, fundo: { tipo: 'cor', cor: 'accent', alfa: 100 }, raio: 0, forma: 'retangulo', opacidade: 100, camada: 'atras' }]);
  assert.equal(modelos.porCodigo(copia.codigo).elementos.length, 1);
  assert.equal(modelos.duplicar(copia.codigo, { nome: 'Cópia da cópia' }).elementos.length, 1);
  assert.deepEqual(modelos.salvarElementos(copia.codigo, []).elementos, []);
});

test('sem elemento, o HTML não ganha nada', () => {
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: fs.readFileSync(copia.html_path, 'utf8'), largura: 1080, altura: 1920, valores: {} });
  assert.ok(!html.includes('el-adicionado'));
  assert.equal(render.htmlDosElementos(null).atras, '');
});

let nav;
before(async () => { nav = await require('playwright').chromium.launch(); });
after(async () => { await nav.close(); });

async function medir(elementos) {
  const { html } = render.montarHtml({
    clienteId: cliente.id, templateHtml: fs.readFileSync(copia.html_path, 'utf8'), largura: 1080, altura: 1920,
    valores: { headline: 'linha', destaque: 'destaque' }, elementos,
  });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(html);
  const r = await p.evaluate(`(() => [...document.querySelectorAll('[data-adicionado]')].map((el) => {
    const b = el.getBoundingClientRect(); const e = getComputedStyle(el);
    const todos = [...document.body.querySelectorAll('*')];
    return { id: el.dataset.elemento, x: b.left, y: b.top, w: b.width, h: b.height, cor: e.backgroundColor, img: e.backgroundImage,
      raio: e.borderRadius, antesDoTexto: todos.indexOf(el) < todos.indexOf(document.querySelector('[data-elemento="texto"]')),
      // Depois da foto: antes dela, a foto (pintada depois) cobriria o retângulo.
      depoisDaFoto: todos.indexOf(el) > todos.indexOf(document.querySelector('.foto')) };
  }))()`);
  await p.close();
  return r;
}

test('o retângulo cai onde foi posto, na cor da MARCA, atrás do texto', async () => {
  const [r] = await medir([{ ...RET, raio: 24 }]);
  assert.deepEqual({ x: r.x, y: r.y, w: r.w, h: r.h }, { x: 100, y: 200, w: 300, h: 150 });
  assert.equal(r.cor, 'rgb(255, 0, 0)', 'o token accent do cliente');
  assert.equal(r.raio, '24px');
  assert.equal(r.antesDoTexto, true);
  assert.equal(r.depoisDaFoto, true, 'por cima da foto');
});

test('camada "frente" vai por cima do texto', async () => {
  const [r] = await medir([{ ...RET, camada: 'frente' }]);
  assert.equal(r.antesDoTexto, false);
});

test('degradê: ângulo, cores da marca e transparência', async () => {
  const [r] = await medir([{ ...RET, fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: 'accent', alfa: 100, pos: 0 }, { cor: '#000000', alfa: 0, pos: 100 }] } }]);
  assert.match(r.img, /^linear-gradient\(/);
  assert.match(r.img, /rgb\(255, 0, 0\)/);
  assert.match(r.img, /rgba\(0, 0, 0, 0\)|color\(srgb 0 0 0 \/ 0\)|transparent/);
});

// ------------------------------------------ 4.2 texto · 4.3 logo e card · 4.4 camadas

/** PNG liso: logo e foto de teste que não dependem de arquivo de cliente. */
function pngLiso(arquivo, w, h) {
  const zlib = require('node:zlib');
  const linha = Buffer.alloc(1 + w * 3, 90);
  linha[0] = 0;
  const tabela = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = tabela[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const bloco = (tipo, dados) => { const t = Buffer.from(tipo); const tam = Buffer.alloc(4); tam.writeUInt32BE(dados.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, dados]))); return Buffer.concat([tam, t, dados, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(arquivo, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => linha)))), bloco('IEND', Buffer.alloc(0))]));
}
const LOGO = path.join(PASTA, 'logo.png');
const PFP = path.join(PASTA, 'pfp.png');
pngLiso(LOGO, 40, 10);
pngLiso(PFP, 20, 20);
const token = (grupo, chave, valor) => {
  base.executar('DELETE FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?', cliente.id, grupo, chave);
  if (valor !== null) base.executar('INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, ?, ?, ?)', cliente.id, grupo, chave, valor);
};
token('assets', 'logo_topo', LOGO);
token('assets', 'pfp', PFP);
token('textos', 'autor_nome', 'Dr. Elemento');
token('textos', 'autor_handle', '@dr.elemento');

const TXT = { id: 'el-2', tipo: 'texto', slot: 'titulo_2', x: 50, y: 60, largura: 500, fonte: 'body', peso: 700, corpo: 50, cor: 'accent', alinhamento: 'esquerda', exemplo: 'Exemplo do título' };

test('4.2 texto: campo novo da copy — entra na lista de campos e sai quando é apagado', () => {
  const tenta = (e) => () => modelos.salvarElementos(copia.codigo, [{ ...TXT, ...e }]);
  assert.throws(tenta({ slot: 'headline' }), /titulo_N ou apoio_N/);
  assert.throws(tenta({ slot: 'texto_2' }), /titulo_N ou apoio_N/);
  assert.throws(tenta({ peso: 450 }), /100 em 100/);
  assert.throws(() => modelos.salvarElementos(copia.codigo, [TXT, { ...TXT, id: 'el-3' }]), /sem repetir/);
  // Um modelo com campo titulo_9 próprio: o texto adicionado não pode roubar o nome.
  const arq = path.join(PASTA, `capa/${copia.codigo}.json`);
  const json = JSON.parse(fs.readFileSync(arq, 'utf8'));
  fs.writeFileSync(arq, JSON.stringify({ ...json, slots: [...json.slots, { slot: 'titulo_9', tipo: 'texto' }] }));
  assert.throws(tenta({ slot: 'titulo_9' }), /sem repetir/);
  fs.writeFileSync(arq, JSON.stringify(json));

  modelos.salvarElementos(copia.codigo, [TXT]);
  const slot = modelos.porCodigo(copia.codigo).slots.find((sl) => sl.slot === 'titulo_2');
  assert.ok(slot, 'o estúdio vai mostrar o campo');
  assert.equal(slot.obrigatorio, 0);
  modelos.salvarElementos(copia.codigo, []);
  assert.ok(!modelos.porCodigo(copia.codigo).slots.some((sl) => sl.slot === 'titulo_2'), 'apagado, o campo sai da base');
});

async function abrir(elementos, { valores = { headline: 'linha', destaque: 'destaque' }, interativo = false } = {}) {
  const { html } = render.montarHtml({
    clienteId: cliente.id, templateHtml: fs.readFileSync(copia.html_path, 'utf8'), largura: 1080, altura: 1920, valores, elementos, interativo,
  });
  const p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(html);
  return p;
}
const ler = (p, expr) => p.evaluate(expr);

test('4.2 texto: a copy preenche; sem copy, o PNG sai vazio e a prévia mostra o exemplo', async () => {
  let p = await abrir([TXT], { valores: { headline: 'x', titulo_2: 'Texto da copy' } });
  const r = await ler(p, `(() => { const el = document.querySelector('[data-slot="titulo_2"]'); const e = getComputedStyle(el); const b = el.getBoundingClientRect();
    return { texto: el.textContent, x: b.left, y: b.top, w: b.width, peso: e.fontWeight, corpo: e.fontSize, cor: e.color, alinha: e.textAlign }; })()`);
  await p.close();
  assert.deepEqual(r, { texto: 'Texto da copy', x: 50, y: 60, w: 500, peso: '700', corpo: '50px', cor: 'rgb(255, 0, 0)', alinha: 'left' });

  p = await abrir([TXT], { valores: { headline: 'x' } });
  assert.equal(await ler(p, `document.querySelector('[data-slot="titulo_2"]').textContent`), '', 'o exemplo nunca vai para o PNG');
  await p.close();
  p = await abrir([TXT], { valores: { headline: 'x' }, interativo: true });
  assert.equal(await ler(p, `document.querySelector('[data-slot="titulo_2"]').textContent`), 'Exemplo do título');
  await p.close();

  // O "tamanho" e o peso do estúdio mandam no texto adicionado.
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: fs.readFileSync(copia.html_path, 'utf8'), largura: 1080, altura: 1920,
    valores: { titulo_2: 'x' }, elementos: [TXT], corpos: { titulo_2: 90 }, pesos: { titulo_2: 300 } });
  p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(html);
  const est = await ler(p, `(() => { const e = getComputedStyle(document.querySelector('[data-slot="titulo_2"]')); return e.fontSize + ' ' + e.fontWeight; })()`);
  await p.close();
  assert.equal(est, '90px 300');
});

test('4.3 logo: a do cliente, na altura pedida; some com "Sem logo" e sem arquivo', async () => {
  const LG = { id: 'el-4', tipo: 'logo', x: 700, y: 40, altura: 60 };
  let p = await abrir([LG]);
  const r = await ler(p, `(() => { const el = document.querySelector('[data-elemento="el-4"]'); const img = el.querySelector('img'); const b = img.getBoundingClientRect(); return { x: b.left, y: b.top, h: b.height, w: b.width, dados: img.src.startsWith('data:image/png') }; })()`);
  await p.close();
  assert.deepEqual(r, { x: 700, y: 40, h: 60, w: 240, dados: true }, 'a logo 40×10 sai 240×60: proporção dela');

  token('assets', 'logo_topo_ligada', 'nao');
  p = await abrir([LG]);
  assert.equal(await ler(p, `!!document.querySelector('[data-elemento="el-4"]')`), false);
  await p.close();
  token('assets', 'logo_topo_ligada', null);
});

test('4.3 card: foto redonda, nome e @ do cadastro; com "logo no card", só a logo', async () => {
  const CD = { id: 'el-5', tipo: 'card', x: 300, y: 1500, altura: 80, cor: 'accent' };
  let p = await abrir([CD]);
  const r = await ler(p, `(() => { const el = document.querySelector('[data-elemento="el-5"]'); const foto = el.firstElementChild; const b = foto.getBoundingClientRect();
    return { x: b.left, y: b.top, h: b.height, redondo: getComputedStyle(foto).borderRadius, nome: el.querySelector('[data-slot="autor_nome"]').textContent,
      handle: el.querySelector('[data-slot="autor_handle"]').textContent, cor: getComputedStyle(el).color }; })()`);
  await p.close();
  assert.deepEqual(r, { x: 300, y: 1500, h: 80, redondo: '50%', nome: 'Dr. Elemento', handle: '@dr.elemento', cor: 'rgb(255, 0, 0)' });

  token('assets', 'icone_card', 'logo');
  p = await abrir([CD]);
  const logo = await ler(p, `(() => { const el = document.querySelector('[data-elemento="el-5"]'); return { img: !!el.querySelector('img'), nome: !!el.querySelector('[data-slot="autor_nome"]') }; })()`);
  await p.close();
  assert.deepEqual(logo, { img: true, nome: false }, 'escolheu logo no card: só a logo, sem repetir o nome');
  token('assets', 'icone_card', null);
});

test('4.4 camadas: a ordem da lista é a ordem de pintura; escondido não sai', async () => {
  const a = { ...RET, id: 'el-6' };
  const b = { ...RET, id: 'el-7' };
  let p = await abrir([a, b]);
  assert.deepEqual(await ler(p, `[...document.querySelectorAll('[data-adicionado]')].map((e) => e.dataset.elemento)`), ['el-6', 'el-7']);
  await p.close();
  p = await abrir([b, { ...a, visivel: false }]);
  assert.deepEqual(await ler(p, `[...document.querySelectorAll('[data-adicionado]')].map((e) => e.dataset.elemento)`), ['el-7']);
  await p.close();
  assert.equal(modelos.salvarElementos(copia.codigo, [{ ...a, visivel: false }]).elementos[0].visivel, false);
  modelos.salvarElementos(copia.codigo, []);
});

test('organizar: grupo e trava ficam gravados; grupo inválido é descartado', () => {
  const m = modelos.salvarElementos(copia.codigo, [
    { ...RET, grupo: 'g-abc', travado: true },
    { ...RET, id: 'el-9', grupo: 'g-abc' },
    { ...RET, id: 'el-10', grupo: 'ruim; x', travado: 'sim' },
  ]);
  assert.deepEqual(m.elementos.map((e) => [e.grupo, e.travado]), [['g-abc', true], ['g-abc', undefined], [undefined, undefined]]);
  modelos.salvarElementos(copia.codigo, []);
});

// ------------------------------------------------------------ pacote "formas e imagens"

test('formas: círculo, contorno, sombra e giro na arte', async () => {
  const p = await abrir([{ ...RET, forma: 'elipse', contorno: { cor: '#00ff00', espessura: 6 }, sombra: { desfoque: 20, alfa: 50, dist: 8 }, rotacao: 45 }]);
  const r = await ler(p, `(() => { const e = getComputedStyle(document.querySelector('[data-elemento="el-1"]')); return { raio: e.borderRadius, borda: e.borderTopWidth + ' ' + e.borderTopColor, sombra: e.boxShadow, giro: e.transform }; })()`);
  await p.close();
  assert.equal(r.raio, '50%');
  assert.equal(r.borda, '6px rgb(0, 255, 0)');
  assert.match(r.sombra, /rgba\(0, 0, 0, 0\.5\) 8px 8px 20px/);
  assert.match(r.giro, /^matrix\(0\.707/);
});

test('linha com seta: comprimento, espessura e ponta', async () => {
  const LI = { id: 'el-11', tipo: 'linha', x: 100, y: 300, largura: 400, espessura: 6, cor: 'accent', seta: 'fim' };
  const m = modelos.salvarElementos(copia.codigo, [LI]);
  assert.equal(m.elementos[0].seta, 'fim');
  const p = await abrir(m.elementos);
  const r = await ler(p, `(() => { const el = document.querySelector('[data-elemento="el-11"]'); const b = el.getBoundingClientRect(); return { w: b.width, h: b.height, pontas: el.querySelectorAll('path').length, cor: el.querySelector('line').getAttribute('stroke') }; })()`);
  await p.close();
  assert.deepEqual(r, { w: 400, h: 36, pontas: 1, cor: 'var(--accent)' });
  modelos.salvarElementos(copia.codigo, []);
});

test('imagem: guardada por conteúdo, recortada em círculo; nome estranho é recusado', async () => {
  const imagens = require('../src/core/imagens-de-elemento.js');
  const nome = imagens.guardar(LOGO);
  assert.match(nome, /^[a-f0-9]{20}\.png$/);
  assert.equal(imagens.guardar(LOGO), nome, 'a mesma imagem não duplica');
  assert.throws(() => modelos.salvarElementos(copia.codigo, [{ id: 'el-12', tipo: 'imagem', arquivo: '../../etc/passwd', x: 0, y: 0, largura: 10, altura: 10 }]), /não está guardada/);
  const m = modelos.salvarElementos(copia.codigo, [{ id: 'el-12', tipo: 'imagem', arquivo: nome, x: 200, y: 400, largura: 300, altura: 300, forma: 'circulo' }]);
  const p = await abrir(m.elementos);
  const r = await ler(p, `(() => { const el = document.querySelector('[data-elemento="el-12"]'); const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, raio: getComputedStyle(el).borderRadius, img: el.querySelector('img').src.startsWith('data:image/png') }; })()`);
  await p.close();
  assert.deepEqual(r, { x: 200, y: 400, w: 300, raio: '50%', img: true });
  modelos.salvarElementos(copia.codigo, []);
});

// ------------------------------------------------------------ pacote "texto completo"

test('estilos dos textos: o núcleo confere e grava; campo que o modelo não tem é recusado', () => {
  // o calibrado também recebe estilo direto (29/09/2026), e volta ao original
  assert.equal(modelos.salvarEstilos('tpl-capa-02', { headline: { cor: 'accent' } }).estilos.headline.cor, 'accent');
  modelos.voltarAoOriginal('tpl-capa-02');
  assert.throws(() => modelos.salvarEstilos(copia.codigo, { naoexiste: { cor: 'accent' } }), /não tem o campo/);
  assert.throws(() => modelos.salvarEstilos(copia.codigo, { headline: { cor: 'red;x' } }), /não é um token/);
  assert.throws(() => modelos.salvarEstilos(copia.codigo, { headline: { peso: 350 } }), /100 em 100/);
  const m = modelos.salvarEstilos(copia.codigo, { headline: { cor: 'accent', letra: 10, linha: 130, peso: 300, corRealce: '#00ff00', sombra: {}, contorno: { espessura: 2 }, lixo: 1 } });
  assert.deepEqual(m.estilos.headline, { cor: 'accent', peso: 300, letra: 10, linha: 130, sombra: { desfoque: 12, alfa: 40, dist: 3 }, contorno: { cor: '#000000', espessura: 2 }, corRealce: '#00ff00' });
  assert.equal(modelos.salvarEstilos(copia.codigo, {}).estilos, null);
});

test('estilos na arte: cor da marca, letras, linhas, realce, sombra e contorno; o estúdio vence', async () => {
  const estilos = { headline: { cor: 'accent', letra: 10, linha: 150, corRealce: '#00ff00', sombra: { desfoque: 6, alfa: 50, dist: 2 }, contorno: { cor: '#0000ff', espessura: 2 }, peso: 300, corpo: 80 } };
  const monta = (extra = {}) => render.montarHtml({ clienteId: cliente.id, templateHtml: fs.readFileSync(copia.html_path, 'utf8'), largura: 1080, altura: 1920,
    valores: { headline: 'uma *palavra* aqui', destaque: 'x' }, estilos, ...extra }).html;
  let p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(monta());
  const r = await p.evaluate(`(() => { const h = document.querySelector('[data-slot="headline"]'); const e = getComputedStyle(h);
    return { cor: e.color, letra: e.letterSpacing, linha: e.lineHeight, realce: getComputedStyle(h.querySelector('em')).color, sombra: e.textShadow, contorno: e.webkitTextStrokeWidth, peso: e.fontWeight, corpo: e.getPropertyValue('font-size') }; })()`);
  await p.close();
  assert.equal(r.cor, 'rgb(255, 0, 0)');
  assert.equal(r.realce, 'rgb(0, 255, 0)');
  assert.match(r.sombra, /rgba\(0, 0, 0, 0\.5\) 2px 2px 6px/);
  assert.equal(r.contorno, '2px');
  assert.equal(r.peso, '300');
  assert.ok(parseFloat(r.letra) > 0, `letras: ${r.letra}`);

  // O peso e o tamanho escolhidos no estúdio mandam mais que o estilo do modelo.
  p = await nav.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.setContent(monta({ pesos: { headline: 700 }, corpos: { headline: 50 } }));
  const est = await p.evaluate(`(() => { const e = getComputedStyle(document.querySelector('[data-slot="headline"]')); return e.fontWeight + ' ' + e.getPropertyValue('--corpo-headline').trim(); })()`);
  await p.close();
  assert.equal(est, '700 50px');
});
