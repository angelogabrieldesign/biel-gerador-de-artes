'use strict';

/**
 * Pesos de fonte que faltam, buscados no Google Fonts (25/09/2026).
 *
 * Ele pediu "as variações da fonte disponíveis: regular, light, bold" — e a Unbounded do
 * Dr. Exemplo Cinco só tinha 400 e 700 cadastrados. Peso sem arquivo o navegador não inventa
 * (pede 300, sai 400), então oferecer "Light" sem o arquivo seria um botão que não faz nada.
 * Aqui se baixa o arquivo de verdade, só de família que está no Google Fonts: é o que garante
 * licença livre. Fonte comprada (a Aeonik do Dr. Exemplo) não está lá e não é tocada — o
 * arquivo dela tem que vir de quem tem a licença.
 *
 * Os arquivos vão para `dados/fontes/` (fora do git) e entram na tabela `fonte` como
 * "sistema": o render já embute todos os pesos da família da marca, sem mudança nenhuma.
 */

const fs = require('node:fs');
const path = require('node:path');
const base = require('./store/base.js');

const PESOS_CSS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const NOMES = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
const PASTA = require('./pastas.js').dados('fontes');

/**
 * Os pesos que o Google Fonts tem da família, com o endereço do TTF de cada um.
 *
 * Um pedido por peso: pedir todos juntos devolve erro inteiro se UM não existir. Peso que a
 * família não tem volta 400 (conferido em 25/09/2026: Unbounded 100, Instrument Serif 700,
 * Figtree 950) — só os 9 pesos padrão são pedidos, porque um peso fora deles (450) cai na
 * faixa da fonte variável e devolve o arquivo do vizinho. Família fora do Google: [].
 */
async function pesosNoGoogle(familia, { buscar = fetch } = {}) {
  const respostas = await Promise.all(PESOS_CSS.map(async (peso) => {
    try {
      const r = await buscar(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(familia).replace(/%20/g, '+')}:wght@${peso}`);
      if (!r.ok) return null;
      const css = await r.text();
      const url = /url\((https:[^)]+\.ttf)\)/.exec(css)?.[1];
      // O Google responde a família que achou; nome diferente é outra fonte, não esta.
      const achada = /font-family:\s*'([^']+)'/.exec(css)?.[1];
      return url && achada && achada.toLowerCase() === familia.toLowerCase() ? { peso, url } : null;
    } catch {
      return null;
    }
  }));
  return respostas.filter(Boolean);
}

/**
 * Baixa do Google os pesos da família que ainda não estão cadastrados e os cadastra.
 * Devolve os pesos novos. Peso que já tem arquivo não é baixado de novo.
 */
async function baixarPesos(familia, { buscar = fetch, pasta = PASTA } = {}) {
  const noGoogle = await pesosNoGoogle(familia, { buscar });
  if (!noGoogle.length) throw new Error(`a ${familia} não está no Google Fonts — o arquivo tem que vir de quem tem a licença`);
  const temos = new Map(
    base.consultar(`SELECT id, peso, entrega, arquivo_path FROM fonte WHERE familia = ? AND COALESCE(estilo, 'normal') = 'normal'`, familia)
      .map((f) => [Number(f.peso), f]),
  );
  fs.mkdirSync(pasta, { recursive: true });
  const novos = [];
  for (const { peso, url } of noGoogle) {
    const ja = temos.get(peso);
    if (ja && ja.entrega === 'sistema' && ja.arquivo_path && fs.existsSync(ja.arquivo_path)) continue;
    const r = await buscar(url);
    if (!r.ok) throw new Error(`o Google Fonts não entregou a ${familia} ${peso} (${r.status})`);
    const arquivo = path.join(pasta, `${familia.replace(/[^A-Za-z0-9]+/g, '')}-${peso}.ttf`);
    fs.writeFileSync(arquivo, Buffer.from(await r.arrayBuffer()));
    if (ja) {
      base.executar("UPDATE fonte SET arquivo_path = ?, entrega = 'sistema', licenca = 'google_fonts' WHERE id = ?", arquivo, ja.id);
    } else {
      base.executar(
        // 'extra': o render só embute este peso na peça que o escolher (ver fontesEmbutidas).
        `INSERT INTO fonte (familia, peso, estilo, arquivo_path, entrega, licenca, licenca_nota) VALUES (?, ?, 'normal', ?, 'sistema', 'google_fonts', 'extra')`,
        familia, peso, arquivo,
      );
    }
    novos.push(peso);
  }
  return novos;
}

/**
 * Traz para `dados/fontes` as fontes cujo arquivo está fora dela (Epic 005, 26/09/2026).
 *
 * A Aeonik do Dr. Exemplo, a Instrument Serif e a Unbounded estavam instaladas em
 * ~/Library/Fonts: dali elas não viajam para o PC, e a arte sairia lá com a fonte trocada. A cópia
 * vai para a pasta de dados (que sincroniza) e a base passa a apontar para ela; o arquivo instalado
 * no Mac continua onde está. Nome repetido com conteúdo diferente ganha a família na frente.
 */
function trazerParaDados({ pasta = PASTA } = {}) {
  const trazidas = [];
  for (const f of base.consultar("SELECT id, familia, peso, estilo, arquivo_path FROM fonte WHERE arquivo_path IS NOT NULL AND entrega = 'sistema'")) {
    const origem = f.arquivo_path;
    if (!origem || origem.startsWith(pasta + path.sep) || !fs.existsSync(origem)) continue;
    fs.mkdirSync(pasta, { recursive: true });
    let destino = path.join(pasta, path.basename(origem));
    const bytes = fs.readFileSync(origem);
    if (fs.existsSync(destino) && !fs.readFileSync(destino).equals(bytes)) {
      destino = path.join(pasta, `${f.familia.replace(/[^A-Za-z0-9]+/g, '')}-${f.peso}-${f.estilo}${path.extname(origem)}`);
    }
    if (!fs.existsSync(destino)) fs.writeFileSync(destino, bytes);
    base.executar('UPDATE fonte SET arquivo_path = ? WHERE id = ?', destino, f.id);
    trazidas.push(`${f.familia} ${f.peso}${f.estilo === 'italic' ? ' itálico' : ''}`);
  }
  return trazidas;
}

/**
 * Adicionar fonte pelo arquivo (29/09/2026, pedido dele: "eu consigo adicionar fonte no Biel?
 * se não, coloque para eu adicionar"). A família, o peso e o itálico saem de DENTRO do arquivo
 * (TTF/OTF: tabelas name e OS/2); WOFF/WOFF2 são compactados, então saem do nome do arquivo
 * ("Aeonik-BoldItalic.woff2"). O arquivo vai para dados/fontes (viaja para o PC pela sincronia) e
 * entra na tabela como fonte da máquina — a mesma família com o mesmo peso é substituída.
 */
const PESO_DO_NOME = [
  [/hairline|thin/i, 100], [/extra.?light|ultra.?light/i, 200], [/light/i, 300], [/medium/i, 500],
  [/semi.?bold|demi.?bold/i, 600], [/extra.?bold|ultra.?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700],
];
function pesoDoNome(t) {
  for (const [re, p] of PESO_DO_NOME) if (re.test(t)) return p;
  return 400;
}

/** name (1/16 família, 2/17 estilo) e OS/2 (usWeightClass, fsSelection) de um TTF/OTF. */
function lerTabelas(buf) {
  const assinatura = buf.readUInt32BE(0);
  if (![0x00010000, 0x4f54544f, 0x74727565].includes(assinatura)) return null; // TTF, 'OTTO', 'true'
  const n = buf.readUInt16BE(4);
  const tabelas = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    tabelas[buf.toString('latin1', o, o + 4)] = { deslocamento: buf.readUInt32BE(o + 8), tamanho: buf.readUInt32BE(o + 12) };
  }
  const nomes = {};
  const t = tabelas.name;
  if (t) {
    const quantos = buf.readUInt16BE(t.deslocamento + 2);
    const textos = t.deslocamento + buf.readUInt16BE(t.deslocamento + 4);
    for (let i = 0; i < quantos; i++) {
      const r = t.deslocamento + 6 + i * 12;
      const plataforma = buf.readUInt16BE(r);
      const id = buf.readUInt16BE(r + 6);
      const tam = buf.readUInt16BE(r + 8);
      const ini = textos + buf.readUInt16BE(r + 10);
      if (![1, 2, 16, 17].includes(id) || nomes[id]) continue;
      if (plataforma === 3 || plataforma === 0) {
        // UTF-16BE
        let s = '';
        for (let k = 0; k < tam; k += 2) s += String.fromCharCode(buf.readUInt16BE(ini + k));
        nomes[id] = s;
      } else if (plataforma === 1) nomes[id] = buf.toString('latin1', ini, ini + tam);
    }
  }
  let peso = null;
  let italico = false;
  if (tabelas['OS/2']) {
    peso = buf.readUInt16BE(tabelas['OS/2'].deslocamento + 4);
    italico = Boolean(buf.readUInt16BE(tabelas['OS/2'].deslocamento + 62) & 1);
  }
  // Sem o nome "tipográfico" (16/17), arquivo antigo traz o peso NO nome da família ("Kanit
  // Thin") e o estilo "Regular": o peso vai para o estilo e sai da família.
  let familia = nomes[16] || nomes[1] || null;
  let estilo = nomes[17] || nomes[2] || '';
  const PALAVRA = /\s+(hairline|thin|extra\s?light|ultra\s?light|light|regular|book|medium|semi\s?bold|demi\s?bold|extra\s?bold|ultra\s?bold|bold|black|heavy)$/i;
  if (!nomes[16] && familia && PALAVRA.test(familia)) {
    estilo = `${familia.match(PALAVRA)[1]} ${estilo}`.trim();
    familia = familia.replace(PALAVRA, '');
  }
  return { familia, estilo, peso, italico };
}

function lerFonte(caminho) {
  const ext = path.extname(caminho).toLowerCase();
  if (!['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) throw new Error(`${path.basename(caminho)}: use .ttf, .otf, .woff ou .woff2`);
  const buf = fs.readFileSync(caminho);
  const t = ['.ttf', '.otf'].includes(ext) ? lerTabelas(buf) : null;
  const nomeArquivo = path.basename(caminho, ext);
  const familia = (t?.familia || nomeArquivo.split(/[-_]/)[0].replace(/([a-z])([A-Z])/g, '$1 $2')).trim();
  // O peso sai do NOME do estilo quando ele diz (Thin, Light, Bold…): o número da tabela OS/2 de
  // arquivo antigo segue a convenção do Windows (250/275 para os finos) e virava 300.
  const temPalavra = (s) => PESO_DO_NOME.some(([re]) => re.test(s || ''));
  const peso = temPalavra(t?.estilo) ? pesoDoNome(t.estilo)
    : t?.peso ? Math.round(t.peso / 100) * 100
    : pesoDoNome(nomeArquivo);
  const italico = t ? t.italico || /italic|oblique/i.test(t.estilo) : /italic|oblique/i.test(nomeArquivo);
  if (!familia || !/^[\p{L}\p{N} ._&'-]{1,60}$/u.test(familia)) throw new Error(`${path.basename(caminho)}: não consegui ler o nome da família`);
  return { familia, peso: Math.min(900, Math.max(100, peso)), estilo: italico ? 'italic' : 'normal', ext };
}

function adicionarArquivo(caminho, { pasta = PASTA } = {}) {
  const f = lerFonte(caminho);
  fs.mkdirSync(pasta, { recursive: true });
  const destino = path.join(pasta, `${f.familia.replace(/[^A-Za-z0-9]+/g, '')}-${f.peso}${f.estilo === 'italic' ? '-italic' : ''}${f.ext}`);
  fs.copyFileSync(caminho, destino);
  const ja = base.consultarUm(`SELECT id FROM fonte WHERE familia = ? AND peso = ? AND COALESCE(estilo, 'normal') = ?`, f.familia, f.peso, f.estilo);
  if (ja) base.executar("UPDATE fonte SET arquivo_path = ?, entrega = 'sistema', licenca = 'desconhecida', licenca_nota = 'adicionada pelo arquivo' WHERE id = ?", destino, ja.id);
  else base.executar("INSERT INTO fonte (familia, peso, estilo, arquivo_path, entrega, licenca, licenca_nota) VALUES (?, ?, ?, ?, 'sistema', 'desconhecida', 'adicionada pelo arquivo')", f.familia, f.peso, f.estilo, destino);
  return { ...f, arquivo: destino, substituiu: Boolean(ja) };
}

/** As famílias que o app tem, com os pesos — para a tela de Ajustes. */
function listar() {
  const linhas = base.consultar("SELECT familia, peso, estilo, entrega FROM fonte WHERE entrega != 'ausente' ORDER BY familia, peso, estilo");
  const por = new Map();
  for (const l of linhas) {
    const f = por.get(l.familia) || { familia: l.familia, pesos: [], italicos: [] };
    (l.estilo === 'italic' ? f.italicos : f.pesos).push(Number(l.peso));
    por.set(l.familia, f);
  }
  return [...por.values()];
}

module.exports = { PESOS_CSS, NOMES, pesosNoGoogle, baixarPesos, trazerParaDados, lerFonte, adicionarArquivo, listar };
