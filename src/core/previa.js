'use strict';

/**
 * A PRÉVIA (16/10/2026, "olhe o resultado"): o jeito mais preciso de conferir um modelo antes de registrar.
 *
 * Desenha a peça exatamente como o Gerar (o mesmo montarHtml e o mesmo motor), numa pasta à parte: NÃO
 * registra peça, NÃO envia nada. Para cada card devolve os NÚMEROS da revisão (o tamanho da letra depois do
 * ajuste, o contraste do texto com o que está atrás, se passou da arte) e, com o link do Figma, a sobreposição
 * Figma × app e quanto difere — foi assim que o "nada parecido" do carrossel Vitrine apareceu.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const base = require('./store/base.js');
const modelos = require('./modelos.js');
const render = require('./render.js');
const fotos = require('./fotos.js');

/** Contraste WCAG entre duas cores [r, g, b] (0–255). */
function contraste(a, b) {
  const lum = ([r, g, bl]) => {
    const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl);
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10;
}

/** Os cards a desenhar: os do carrossel card a card, capa/miolo/final, ou a peça única. */
function quadrosDoModelo(m, card) {
  if (m.tipo !== 'carrossel') return [null];
  const total = modelos.cardsEmSequencia(m) || 3;
  const todos = Array.from({ length: total }, (_, i) => ({ atual: i + 1, total, soTexto: false }));
  if (!card) return todos;
  const n = Number(card);
  if (!Number.isInteger(n) || n < 1 || n > total) throw new Error(`o modelo tem ${total} card(s) — peça de 1 a ${total}`);
  return [todos[n - 1]];
}

/** Lê os textos do card na página já desenhada: caixa, tamanho, cor e se passou da arte. */
const LER_TEXTOS = `(() => [...document.querySelectorAll('[data-slot]')].filter((el) => el.textContent.trim() && el.getBoundingClientRect().width > 0).map((el) => {
  const r = el.getBoundingClientRect();
  const c = getComputedStyle(el);
  return { slot: el.dataset.slot, texto: el.textContent.trim().slice(0, 40), tamanho: Math.round(parseFloat(c.fontSize) * 10) / 10, cor: c.color,
    caixa: [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)].map(Math.round),
    fora: r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1 };
}))()`;

/** No PNG: a cor de trás de cada texto (a mediana dos pixels da caixa que não são da cor do texto). */
async function coresDeTras(pagina, png, textos) {
  return pagina.evaluate(async ({ url, textos: lista }) => {
    const img = new Image();
    await new Promise((ok) => { img.onload = ok; img.src = url; });
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return lista.map((t) => {
      const [x0, y0, x1, y1] = t.caixa;
      const w = x1 - x0, h = y1 - y0;
      if (w < 2 || h < 2) return null;
      const d = g.getImageData(x0, y0, w, h).data;
      const cor = (t.cor.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
      const fundo = [[], [], []];
      for (let i = 0; i < d.length; i += 16) {
        const dist = Math.abs(d[i] - cor[0]) + Math.abs(d[i + 1] - cor[1]) + Math.abs(d[i + 2] - cor[2]);
        if (dist > 90) { fundo[0].push(d[i]); fundo[1].push(d[i + 1]); fundo[2].push(d[i + 2]); }
      }
      if (fundo[0].length < 20) return null;
      return fundo.map((l) => l.sort((a, z) => a - z)[Math.floor(l.length / 2)]);
    });
  }, { url: `data:image/png;base64,${png.toString('base64')}`, textos });
}

/** Figma × app: a sobreposição (Figma em vermelho, app em azul) e o % de pixels diferentes. */
async function compararComFigma(pagina, pngApp, pngFigma, saida, fotosNoCard = [], caixasDeTexto = []) {
  const r = await pagina.evaluate(async ({ a, f, fotos: caixasDeFoto, textos: caixasDeTexto, lado }) => {
    const ld = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; });
    const [A, F] = await Promise.all([ld(a), ld(f)]);
    const W = A.width, H = A.height;
    const px = (i) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(i, 0, 0, W, H); return g.getImageData(0, 0, W, H); };
    const da = px(A), df = px(F);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const sobre = g.createImageData(W, H);
    let n = 0, nFora = 0, totalFora = 0, nTexto = 0, totalTexto = 0;
    const colunas = Math.ceil(W / lado), linhas = Math.ceil(H / lado);
    const grade = new Array(colunas * linhas).fill(0);
    const naCaixa = (k, lista) => { const i = k / 4, x = i % W, y = (i - x) / W; return lista.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1); };
    const naFoto = (k) => { const i = k / 4, x = i % W, y = (i - x) / W; return caixasDeFoto.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1); };
    for (let k = 0; k < da.data.length; k += 4) {
      const ya = (da.data[k] + da.data[k + 1] + da.data[k + 2]) / 3;
      const yf = (df.data[k] + df.data[k + 1] + df.data[k + 2]) / 3;
      const difere = Math.max(Math.abs(da.data[k] - df.data[k]), Math.abs(da.data[k + 1] - df.data[k + 1]), Math.abs(da.data[k + 2] - df.data[k + 2])) > 40;
      if (difere) { n++; const i = k / 4, x = i % W, y = (i - x) / W; grade[Math.floor(y / lado) * colunas + Math.floor(x / lado)]++; }
      if (!caixasDeFoto.length || !naFoto(k)) { totalFora++; if (difere) nFora++; }
      if (caixasDeTexto.length && naCaixa(k, caixasDeTexto)) { totalTexto++; if (difere) nTexto++; }
      sobre.data[k] = yf; sobre.data[k + 1] = ya; sobre.data[k + 2] = ya; sobre.data[k + 3] = 255;
    }
    g.putImageData(sobre, 0, 0);
    // fora da foto: a foto do card é a do cliente (nunca igual à do Figma) — o que importa é o resto
    const pct = (a, b) => (b > 500 ? Math.round((1000 * a) / b) / 10 : null);
    return { diferenca: pct(n, W * H), foraDaFoto: pct(nFora, totalFora), nosTextos: pct(nTexto, totalTexto), sobreposicao: c.toDataURL('image/png'), grade, colunas, linhas, W, H };
  }, { a: `data:image/png;base64,${pngApp.toString('base64')}`, f: `data:image/png;base64,${pngFigma.toString('base64')}`, fotos: fotosNoCard, textos: caixasDeTexto, lado: LADO });
  fs.writeFileSync(saida, Buffer.from(r.sobreposicao.split(',')[1], 'base64'));
  const regioes = regioesQueDiferem(r.grade, r.colunas, r.linhas, { lado: LADO, largura: r.W, altura: r.H });
  const destaque = saida.replace(/-figma\.png$/, '-destaque.png');
  fs.writeFileSync(destaque, await desenharDestaque(pagina, pngApp, pngFigma, regioes));
  return { diferenca: r.diferenca, foraDaFoto: caixasOuNulo(fotosNoCard, r.foraDaFoto), nosTextos: r.nosTextos, temFoto: fotosNoCard.length > 0, regioes, destaque };
}

/**
 * O limite da trava: % de pixels diferentes fora da foto, no pior card (decisão do autor, 24/10/2026).
 * Medido em modelos reais: os fiéis ficaram de 1,0 a 5,3% (texto deslocado 1–2 px); os com diferença
 * de verdade, 7,1% (número cortado), 11,7% (foto e texto deslocados) e 33,8% (foto 20% maior).
 */
const LIMITE = 6;

/** O lado (px) da célula da grade de diferença: 40 px ≈ uma linha de texto de corpo. */
const LADO = 40;
/** Célula com mais que isto de pixels diferentes conta como "difere" (ruído de serrilhado fica de fora). */
const CELULA_DIFERE = 0.08;

/**
 * As ÁREAS onde o app difere do Figma: as células da grade que diferem, juntadas com as vizinhas (8
 * direções) em caixas. Devolve as maiores primeiro, em px da arte, com o % de pixels diferentes dentro.
 */
function regioesQueDiferem(grade, colunas, linhas, { lado = LADO, largura = colunas * lado, altura = linhas * lado, limiar = CELULA_DIFERE, maximo = 8 } = {}) {
  const area = (i) => { const x = i % colunas, y = (i - x) / colunas; return (Math.min(largura, (x + 1) * lado) - x * lado) * (Math.min(altura, (y + 1) * lado) - y * lado); };
  const difere = grade.map((v, i) => v / area(i) > limiar);
  const visto = new Uint8Array(grade.length);
  const regioes = [];
  for (let i = 0; i < grade.length; i++) {
    if (!difere[i] || visto[i]) continue;
    const pilha = [i];
    visto[i] = 1;
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, px = 0;
    while (pilha.length) {
      const j = pilha.pop();
      const x = j % colunas, y = (j - x) / colunas;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      px += grade[j];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, v = ny * colunas + nx;
        if (nx >= 0 && ny >= 0 && nx < colunas && ny < linhas && difere[v] && !visto[v]) { visto[v] = 1; pilha.push(v); }
      }
    }
    const caixa = [x0 * lado, y0 * lado, Math.min(largura, (x1 + 1) * lado), Math.min(altura, (y1 + 1) * lado)];
    const total = (caixa[2] - caixa[0]) * (caixa[3] - caixa[1]);
    regioes.push({ caixa, pixels: px, diferenca: Math.round((1000 * px) / total) / 10 });
  }
  return regioes.sort((a, b) => b.pixels - a.pixels).slice(0, maximo);
}

/** O destaque: a arte do app apagada, os pixels que diferem do Figma em magenta e as áreas numeradas. */
async function desenharDestaque(pagina, pngApp, pngFigma, regioes) {
  const url = await pagina.evaluate(async ({ a, f, regioes: lista }) => {
    const ld = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; });
    const [A, F] = await Promise.all([ld(a), ld(f)]);
    const W = A.width, H = A.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.drawImage(F, 0, 0, W, H);
    const df = g.getImageData(0, 0, W, H).data;
    g.drawImage(A, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H);
    for (let k = 0; k < d.data.length; k += 4) {
      const difere = Math.max(Math.abs(d.data[k] - df[k]), Math.abs(d.data[k + 1] - df[k + 1]), Math.abs(d.data[k + 2] - df[k + 2])) > 40;
      if (difere) { d.data[k] = 255; d.data[k + 1] = 0; d.data[k + 2] = 200; } else { for (let j = 0; j < 3; j++) d.data[k + j] = 200 + d.data[k + j] * 0.2; }
    }
    g.putImageData(d, 0, 0);
    g.lineWidth = Math.max(3, W / 360);
    g.font = `bold ${Math.round(W / 30)}px sans-serif`;
    lista.forEach(({ caixa: [x0, y0, x1, y1] }, i) => {
      g.strokeStyle = '#e00'; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      g.fillStyle = '#e00'; g.fillRect(x0, y0, W / 22, W / 22);
      g.fillStyle = '#fff'; g.fillText(String(i + 1), x0 + W / 140, y0 + W / 28);
    });
    return c.toDataURL('image/png');
  }, { a: `data:image/png;base64,${pngApp.toString('base64')}`, f: `data:image/png;base64,${pngFigma.toString('base64')}`, regioes });
  return Buffer.from(url.split(',')[1], 'base64');
}

const caixasOuNulo = (caixas, v) => (caixas.length ? v : null);
/** As caixas das fotos do card (o recorte da foto do layout e a foto de fundo do modelo). */
const LER_FOTOS = `(() => [...document.querySelectorAll('.el-foto[data-elemento], body > .foto')].filter((el) => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden').map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }).filter(([a, b, c, d]) => c - a > 4 && d - b > 4))()`;

/**
 * Os links de PNG do Figma para `nos`, cada um na escala que o leva à `largura` — um pedido por escala (a
 * seção mistura frames de larguras diferentes; o Figma exporta uma escala por pedido).
 */
async function linksDoFigma(fileKey, nos, largura) {
  const figmaModelo = require('./figma-modelo.js');
  const porEscala = new Map();
  for (const { id, caixa } of nos) {
    const escala = Math.max(0.1, Math.min(4, Math.round((largura / caixa.width) * 1000) / 1000));
    porEscala.set(escala, [...(porEscala.get(escala) || []), id]);
  }
  const links = {};
  for (const [escala, ids] of porEscala) {
    Object.assign(links, (await figmaModelo.pedir(`/images/${fileKey}?ids=${encodeURIComponent([...new Set(ids)].join(','))}&format=png&scale=${escala}`)).images || {});
  }
  return links;
}

/** O PNG de cada card do link do Figma (carrossel ou seção: um por frame, na ordem), na largura do modelo. */
async function pngsDoFigma(url, largura) {
  const figmaModelo = require('./figma-modelo.js');
  const { fileKey, frame } = await figmaModelo.lerNo(url);
  const cards = figmaModelo.framesDoLink(frame);
  const links = await linksDoFigma(fileKey, cards.map((c) => ({ id: c.id, caixa: c.absoluteBoundingBox })), largura);
  return Promise.all(cards.map(async ({ id }) => {
    const link = links[id];
    if (!link) return null;
    const img = await fetch(link);
    return img.ok ? Buffer.from(await img.arrayBuffer()) : null;
  }));
}

/**
 * A FOTO de cada card no Figma (a camada que o importador marca como "foto"), exportada no tamanho em
 * que aparece. A conferência desenha o app com ela: com a foto da cliente, a foto sempre "difere" e
 * esconde o que importa — num card de foto inteira, a medida virava o card todo (24/10/2026).
 */
async function fotosDoFigma(url, largura, pasta) {
  const figmaModelo = require('./figma-modelo.js');
  const { fileKey, frame } = await figmaModelo.lerNo(url);
  const cards = figmaModelo.framesDoLink(frame);
  const fotos = cards.map((c) => figmaModelo.sugerirPapeis(figmaModelo.camadasDe(c), c).find((x) => x.papel === 'foto' && x.no.id !== c.id)?.no.id || null);
  // sem camada de foto, a foto pode ser o PREENCHIMENTO do próprio card (os cards 5 e 7 do Vitrine):
  // vem a imagem original do fill, que o app cobre no card como o Figma (scaleMode FILL)
  const preenchimentos = cards.map((c, i) => (fotos[i] ? null : [...(c.fills || [])].reverse().find((f) => f.type === 'IMAGE' && f.visible !== false && f.imageRef)?.imageRef || null));
  // a foto na escala do CARD dela (a do card leva o card à largura do app)
  const links = {};
  const comFoto = cards.map((c, i) => (fotos[i] ? { id: fotos[i], caixa: { width: c.absoluteBoundingBox.width } } : null)).filter(Boolean);
  if (comFoto.length) Object.assign(links, await linksDoFigma(fileKey, comFoto, largura));
  if (preenchimentos.some(Boolean)) Object.assign(links, (await figmaModelo.pedir(`/files/${fileKey}/images`)).meta?.images || {});
  const baixadas = {};
  for (const id of [...new Set([...fotos.filter(Boolean), ...preenchimentos.filter(Boolean)])]) {
    const img = links[id] ? await fetch(links[id]) : null;
    if (!img?.ok) continue;
    const buf = Buffer.from(await img.arrayBuffer());
    baixadas[id] = path.join(pasta, `foto-do-figma-${id.replace(/[^\w]/g, '_')}.${buf[0] === 0xff ? 'jpg' : 'png'}`);
    fs.writeFileSync(baixadas[id], buf);
  }
  return cards.map((_, i) => baixadas[fotos[i] || preenchimentos[i]] || null);
}

/**
 * `previa({ slug, codigo, card?, figma?, saida?, valores? })` → { pasta, cards: [{ card, arquivo, textos, figma }] }.
 * Os textos são os de EXEMPLO do modelo (o que o Figma tinha), ou `valores` por slot.
 */
async function previa({ slug, codigo, modelo = null, card = null, figma = null, pngsDoFigma: doFigma0 = null, saida = null, valores = null, fotosPorCard = null, fiel = false, navegador: emprestado = null }) {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!cli) throw new Error(`não achei o cliente "${slug}" — veja: clientes`);
  // `modelo`: um modelo que não está na pasta (o card da fila de cadastro, conferirLayouts)
  if (!modelo) modelos.sincronizar();
  const m = modelo || modelos.porCodigo(codigo);
  if (!m) throw new Error(`não achei o modelo "${codigo}" — veja: modelos`);
  codigo = m.codigo;
  const pasta = saida || fs.mkdtempSync(path.join(os.tmpdir(), `previa-${codigo}-`));
  fs.mkdirSync(pasta, { recursive: true });
  const origem = fotos.resolverOrigem(cli.id, 'auto');
  const fotoPath = origem?.caminho ? fotos.versaoParaRender(origem.caminho).caminho : null;
  const quadros = quadrosDoModelo(m, card);
  const doFigma = doFigma0 || (figma ? await pngsDoFigma(figma, m.largura) : null);
  const { chromium } = require('playwright');
  const nav = emprestado || (await chromium.launch());
  const saidaCards = [];
  try {
    const pagina = await nav.newPage({ viewport: { width: m.largura, height: m.altura } });
    const ajudante = await nav.newPage();
    for (const quadro of quadros) {
      // pela versão de render, como a foto do cliente: o PNG do Figma passa do limite do CSS e sumia
      const fotoDoCard = fotosPorCard?.[(quadro ? quadro.atual : 1) - 1] ? fotos.versaoParaRender(fotosPorCard[(quadro ? quadro.atual : 1) - 1]).caminho : null;
      const els = (quadro ? modelos.layoutDoQuadro(m, quadro).elementos : m.elementos) || [];
      const exemplos = Object.fromEntries(els.filter((e) => e.tipo === 'texto' && e.slot && e.exemplo).map((e) => [e.slot, e.exemplo]));
      const { html } = render.montarHtml({
        clienteId: cli.id, criadoPara: fiel ? cli.id : m.criado_para, templateHtml: fs.readFileSync(m.html_path, 'utf8'), largura: m.largura, altura: m.altura, fotoPath: fotoDoCard || fotoPath,
        valores: { ...exemplos, ...(valores || {}) }, escolhas: m.escolhas, layout: m.layout, elementos: m.elementos, posicoes: m.posicoes, estilos: m.estilos, quadro,
      });
      await pagina.setContent(html, { waitUntil: 'networkidle' });
      await pagina.evaluate('document.fonts.ready.then(() => true)');
      const ajustes = await pagina.evaluate(`(${render.AJUSTAR})()`);
      await pagina.evaluate(`(${render.ANCORAR})()`);
      const textos = await pagina.evaluate(LER_TEXTOS);
      // as caixas da foto pelo LAYOUT (cliente sem foto: o recorte nem aparece na página) e pela página
      const fotosNoCard = [...els.filter((e) => e.tipo === 'foto' && e.visivel !== false).map((e) => [e.x, e.y, e.x + e.largura, e.y + e.altura].map(Math.round)), ...(await pagina.evaluate(LER_FOTOS))];
      const png = await pagina.screenshot({ type: 'png' });
      const n = quadro ? quadro.atual : 1;
      const arquivo = path.join(pasta, `${codigo}-card-${String(n).padStart(2, '0')}.png`);
      fs.writeFileSync(arquivo, png);
      const atras = await coresDeTras(ajudante, png, textos);
      const daCor = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
      const medidos = textos.map((t, i) => {
        const aj = ajustes.find((a) => a.slot === t.slot && a.de !== a.para);
        return {
          slot: t.slot, texto: t.texto, tamanho: t.tamanho,
          ...(aj ? { encolheu: `${aj.de} → ${aj.para} px${aj.coube === false ? ' (e não coube)' : ''}` } : {}),
          contraste: atras[i] ? contraste(daCor(t.cor), atras[i]) : null,
          ...(t.fora ? { fora: true } : {}),
        };
      });
      let comparacao = null;
      const pf = doFigma?.[n - 1];
      if (pf) {
        const sobre = path.join(pasta, `${codigo}-card-${String(n).padStart(2, '0')}-figma.png`);
        fs.writeFileSync(sobre.replace(/-figma\.png$/, '-so-figma.png'), pf);
        comparacao = { sobreposicao: sobre, ...(await compararComFigma(ajudante, png, pf, sobre, fotosNoCard, textos.map((t) => t.caixa))) };
      }
      saidaCards.push({ card: n, arquivo, textos: medidos, figma: comparacao });
    }
    await pagina.close();
    await ajudante.close();
  } finally {
    if (!emprestado) await nav.close();
  }
  return { pasta, modelo: { codigo: m.codigo, nome: m.nome, dono: m.criado_para ? base.consultarUm('SELECT slug FROM cliente WHERE id = ?', m.criado_para)?.slug || null : null }, cards: saidaCards };
}

/**
 * A MEDIDA do card: fora da foto quando o card tem foto (a foto da prévia é a do cliente, nunca a do
 * Figma), senão o card inteiro.
 */
const medidaDoCard = (f) => (f.foraDaFoto ?? f.diferenca);

/** O veredito da conferência: o pior card decide. Sem limite, só a medida. */
function veredito(cards, limite = null) {
  const medidos = cards.filter((c) => c.figma).map((c) => ({ card: c.card, medida: medidaDoCard(c.figma) }));
  if (!medidos.length) throw new Error('o Figma não devolveu nenhum card para comparar');
  const pior = medidos.reduce((a, b) => (b.medida > a.medida ? b : a));
  return { pior: pior.medida, card: pior.card, limite, passou: limite === null ? null : pior.medida <= limite };
}

/**
 * A trava de fidelidade (24/10/2026, relatório de higienização — "igual ao Figma, 100%" cobrado 24 vezes):
 * desenha o modelo como o Gerar e compara com o PNG que o Figma exporta do mesmo frame.
 * `figma` é o link; sem ele, o que o modelo guardou ao vir do Figma (`json.figma.url`). `slug` é o cliente;
 * sem ele, o dono do modelo (que vê igual ao Figma).
 */
async function conferir({ codigo, figma = null, slug = null, card = null, saida = null, limite = LIMITE, navegador = null }) {
  modelos.sincronizar();
  const m = modelos.porCodigo(codigo);
  if (!m) throw new Error(`não achei o modelo "${codigo}" — veja: modelos`);
  const link = figma || modelos.origemFigma(codigo)?.url || null;
  if (!link) throw new Error(`o modelo "${codigo}" não guardou o link do Figma — passe o link do frame`);
  // a conferência desenha COMO NO FIGMA (as cores e fontes fixas do modelo, `fiel`), então o cliente só
  // empresta o que é dele (logo, card de perfil): o pedido, o dono, ou o primeiro cliente ativo
  const dono = m.criado_para ? base.consultarUm('SELECT slug FROM cliente WHERE id = ?', m.criado_para)?.slug || null : null;
  const cliente = slug || dono || base.consultarUm('SELECT slug FROM cliente WHERE ativo = 1 ORDER BY id')?.slug || null;
  if (!cliente) throw new Error('não há cliente cadastrado para desenhar a conferência — veja: clientes');
  const pasta = saida || fs.mkdtempSync(path.join(os.tmpdir(), `conferir-${codigo}-`));
  fs.mkdirSync(pasta, { recursive: true });
  const fotosPorCard = await fotosDoFigma(link, m.largura, pasta);
  const r = await previa({ slug: cliente, codigo, card, figma: link, saida: pasta, fotosPorCard, fiel: true, navegador });
  return { ...r, cliente, figma: link, ...veredito(r.cards, limite) };
}

/**
 * A trava na FILA de cadastro de cards (09/11/2026, pedido dele: "pode fazer o item 1" — conferir a fidelidade
 * do que vem do Figma). A fila (Story 11.3) traz os layouts sem criar modelo, e passava sem conferência
 * nenhuma. Cada layout é desenhado como um modelo de um card só, com a mesma foto do Figma e como o dono vê
 * (`fiel`), e comparado com o PNG do card no Figma — os PNGs e as fotos vêm num pedido só para a fila toda.
 * `layouts` na ordem do Figma (a de `figma-modelo.layoutsDosCards`). Devolve um veredito por card.
 */
async function conferirLayouts({ figma, layouts, slug = null, limite = LIMITE, navegador = null }, deps = {}) {
  const d = { previa, pngsDoFigma, fotosDoFigma, ...deps };
  if (!layouts?.length) return [];
  const cliente = slug || base.consultarUm('SELECT slug FROM cliente WHERE ativo = 1 ORDER BY id')?.slug || null;
  if (!cliente) throw new Error('não há cliente cadastrado para desenhar a conferência — veja: clientes');
  const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', cliente);
  const { largura, altura } = layouts[0];
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-fila-'));
  const pngs = await d.pngsDoFigma(figma, largura);
  const fotosDosCards = await d.fotosDoFigma(figma, largura, pasta);
  // a tela em branco do formato do card (a seção mistura capa 9:16 e card 4:5 — 10/11/2026)
  const branco = (l) => ((l.altura || altura) / (l.largura || largura) > 1.6
    ? path.join(modelos.PASTA, 'capa', 'tpl-capa-branco.html')
    : path.join(modelos.PASTA, 'carrossel', 'tpl-carrossel-branco.html'));
  const saida = [];
  for (const [i, l] of layouts.entries()) {
    if (!pngs[i]) { saida.push({ posicao: l.posicao, erro: 'o Figma não devolveu o PNG deste card' }); continue; }
    const modelo = { codigo: `fila-${String(i + 1).padStart(2, '0')}`, nome: l.nome, tipo: 'estatico', largura: l.largura || largura, altura: l.altura || altura, html_path: branco(l), elementos: l.elementos, estilos: l.estilos || null, escolhas: {}, layout: null, posicoes: null, criado_para: cli?.id ?? null };
    const r = await d.previa({ slug: cliente, modelo, pngsDoFigma: [pngs[i]], fotosPorCard: [fotosDosCards[i] || null], saida: pasta, fiel: true, navegador });
    const f = r.cards[0]?.figma;
    if (!f) { saida.push({ posicao: l.posicao, erro: 'não consegui comparar com o Figma' }); continue; }
    const medida = medidaDoCard(f);
    saida.push({ posicao: l.posicao, medida, limite, passou: medida <= limite, destaque: f.destaque || null, regioes: f.regioes || [] });
  }
  return saida;
}

module.exports = { previa, conferir, conferirLayouts, veredito, medidaDoCard, regioesQueDiferem, contraste, quadrosDoModelo, LADO, LIMITE };
