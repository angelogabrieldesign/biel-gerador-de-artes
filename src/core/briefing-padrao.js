'use strict';

/**
 * O leitor do padrão universal de briefing (docs/PADRAO-BRIEFING-BIEL.md, v1, 06/12/2026).
 *
 * Pedido dele: "definir o melhor briefing para o Biel ler para as artes … um padrão universal que é
 * o melhor caminho para não falhar na leitura". A leitura antiga (clickup.textoDaArte + frase.dividir)
 * ADIVINHA onde começa cada card, o que é instrução, qual link é foto e onde cortar título e destaque —
 * regras afinadas nas copies do espaço principal. Aqui não se adivinha nada: a 1ª linha "BRIEFING BIEL v1" diz
 * que cada linha traz um rótulo, e o que faltar vira AVISO, nunca chute. Sem o cabeçalho, a leitura
 * antiga continua valendo (as copies velhas e o ClickUp).
 *
 * O formato está descrito em docs/PADRAO-BRIEFING-BIEL.md.
 */

const CABECALHO = /^\s*briefing\s+biel\s+v1\s*$/i;
const TIPOS = new Set(['estatico', 'capa', 'carrossel']);
const URL = /https?:\/\/\S+/g;
const VIDEO = /\.(mp4|mov|m4v|avi|webm|mkv)\b|v[ií]deo/i;
const DRIVE_ARQUIVO = /drive\.google\.com\/(?:file\/d\/|open\?id=)([-\w]{20,})/;
const DRIVE_PASTA = /https?:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|open\?id=)([-\w]{20,})\S*/;

/** O rótulo sem acento e em maiúscula: "título", "Titulo" e "TÍTULO" valem igual. */
const chave = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
const ROTULO = /^\s*([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+)?)\s*:\s?(.*)$/;
const DO_CABECALHO = { CLIENTE: 'cliente', TIPO: 'tipo', DATA: 'data', PECA: 'peca' };
const DO_CARD = new Set(['TITULO', 'DESTAQUE', 'TEXTO', 'CTA', 'FOTO', 'NOTA']);
const NOME = { TITULO: 'TÍTULO', DESTAQUE: 'DESTAQUE', TEXTO: 'TEXTO', CTA: 'CTA', FOTO: 'FOTO', NOTA: 'NOTA', TIPO: 'TIPO' };
const LINHA_CARD = /^\s*card\s+(\d+)\s*:?\s*$/i;
const SO_TEXTO = /^\s*s[oó]\s+texto\s*$/i;

/** É o padrão? Só com o cabeçalho na 1ª linha que não está em branco. */
function ehPadrao(texto) {
  const primeira = String(texto || '').split(/\r?\n/).find((l) => l.trim());
  return !!primeira && CABECALHO.test(primeira);
}

const cardVazio = (numero) => ({ numero, titulo: null, destaque: null, textos: [], cta: null, foto: null, soTexto: false, nota: null });

/** O que vai na arte não leva link: o link sai, e o aviso diz para onde ele vai. */
function semLink(valor, numero, rotulo, avisos) {
  if (!URL.test(valor)) return valor;
  URL.lastIndex = 0;
  avisos.push({ card: numero, rotulo: NOME[rotulo], problema: 'link no texto da arte', fazer: 'mova o link para FOTO: ou REFERÊNCIA:' });
  return valor.replace(URL, '').replace(/[ \t]{2,}/g, ' ').trim();
}

function lerFoto(valor, card, avisos, r) {
  const v = String(valor || '').trim();
  const k = chave(v);
  if (!v) return;
  if (VIDEO.test(v)) {
    avisos.push({ card: card.numero, rotulo: 'FOTO', problema: 'é um vídeo — o Biel não trabalha mais com vídeo (06/12/2026)', fazer: 'troque por um link de foto, "do acervo", "sem foto" ou "IA: <descrição>"' });
    return;
  }
  if (k === 'SEM FOTO') { card.soTexto = true; return; }
  if (k === 'DO ACERVO') { card.foto = { tipo: 'acervo' }; return; }
  const ia = /^ia\s*:\s*(.+)$/i.exec(v);
  if (ia) { card.foto = { tipo: 'ia', texto: ia[1].trim() }; return; }
  const pasta = /^pasta\s*:\s*(.+)$/i.exec(v);
  if (pasta) {
    const m = DRIVE_PASTA.exec(pasta[1]);
    if (!m) { avisos.push({ card: card.numero, rotulo: 'FOTO', problema: 'a pasta não é um link de pasta do Drive', fazer: 'cole o link da pasta (drive.google.com/drive/folders/…)' }); return; }
    card.foto = { tipo: 'pasta', id: m[1] };
    r.pasta = r.pasta || { id: m[1], url: m[0] };
    return;
  }
  const arquivo = DRIVE_ARQUIVO.exec(v);
  if (arquivo) { card.foto = { tipo: 'drive', id: arquivo[1] }; return; }
  avisos.push({ card: card.numero, rotulo: 'FOTO', problema: `não entendi "${v.slice(0, 60)}"`, fazer: 'use um link de arquivo do Drive, "sem foto", "do acervo", "IA: <descrição>" ou "pasta: <link>"' });
}

/**
 * Lê o briefing. Devolve { cabecalho, cards, legenda, referencia, pasta, avisos }; cada aviso é
 * { card (número ou null), rotulo, problema, fazer } — o formato que a conferência devolve.
 */
function ler(texto) {
  const r = { cabecalho: { cliente: null, tipo: null, data: null, peca: null }, cards: [], legenda: null, referencia: null, pasta: null, avisos: [] };
  const avisos = r.avisos;
  let card = null;
  let ultimo = null; // o rótulo que a linha sem rótulo continua: { onde: 'card'|'legenda', campo }
  let naLegenda = false;
  const linhas = String(texto || '').split(/\r?\n/);
  const inicio = linhas.findIndex((l) => l.trim());
  for (const bruta of linhas.slice(inicio + 1)) {
    const l = bruta.trim();
    if (!l) continue;
    const m = ROTULO.exec(l);
    const k = m ? chave(m[1]) : null;
    if (k === 'LEGENDA') { naLegenda = true; r.legenda = m[2].trim() || null; ultimo = { onde: 'legenda' }; continue; }
    if (k === 'REFERENCIA') { r.referencia = m[2].trim() || null; ultimo = null; continue; }
    if (naLegenda) { r.legenda = r.legenda ? `${r.legenda}\n${l}` : l; continue; }
    const novoCard = LINHA_CARD.exec(l);
    if (novoCard) { card = cardVazio(r.cards.length + 1); r.cards.push(card); ultimo = null; continue; }
    if (k && DO_CABECALHO[k] && !card) { r.cabecalho[DO_CABECALHO[k]] = m[2].trim() || null; ultimo = null; continue; }
    // estático e capa dispensam o "CARD 1": o 1º rótulo de card abre o card 1
    const abrir = () => { if (!card) { card = cardVazio(r.cards.length + 1); r.cards.push(card); } };
    if (SO_TEXTO.test(l)) { abrir(); card.soTexto = true; ultimo = null; continue; }
    if (k && DO_CARD.has(k)) {
      abrir();
      const valor = m[2].trim();
      if (k === 'FOTO') { lerFoto(valor, card, avisos, r); ultimo = null; continue; }
      if (k === 'NOTA') { card.nota = valor || null; ultimo = { onde: 'card', campo: 'nota' }; continue; }
      const limpo = semLink(valor, card.numero, k, avisos);
      if (k === 'TEXTO') { card.textos.push(limpo); ultimo = { onde: 'card', campo: 'textos' }; continue; }
      const campo = { TITULO: 'titulo', DESTAQUE: 'destaque', CTA: 'cta' }[k];
      card[campo] = limpo || null;
      ultimo = { onde: 'card', campo, rotulo: k };
      continue;
    }
    // linha sem rótulo: continua o rótulo de cima (o título em duas linhas, por exemplo)
    if (card && ultimo?.onde === 'card') {
      const limpo = semLink(l, card.numero, ultimo.rotulo || 'TEXTO', avisos);
      if (!limpo) continue;
      if (ultimo.campo === 'textos') card.textos[card.textos.length - 1] += `\n${limpo}`;
      else card[ultimo.campo] = card[ultimo.campo] ? `${card[ultimo.campo]}\n${limpo}` : limpo;
    }
  }
  const tipo = r.cabecalho.tipo ? chave(r.cabecalho.tipo).toLowerCase() : null;
  if (tipo && !TIPOS.has(tipo)) avisos.push({ card: null, rotulo: 'TIPO', problema: `"${r.cabecalho.tipo}" não é um tipo do Biel`, fazer: 'use estatico, capa ou carrossel' });
  r.cabecalho.tipo = tipo && TIPOS.has(tipo) ? tipo : r.cabecalho.tipo;
  for (const c of r.cards) {
    if (!c.titulo && !c.soTexto) avisos.push({ card: c.numero, rotulo: 'TÍTULO', problema: 'card sem título', fazer: 'escreva TÍTULO: ou marque SÓ TEXTO' });
  }
  return r;
}

/** O texto de UM card, com os rótulos: é assim que ele viaja até o frase.dividir. */
function textoDoCard(card) {
  const linhas = [];
  if (card.titulo) linhas.push(`TÍTULO: ${card.titulo}`);
  if (card.destaque) linhas.push(`DESTAQUE: ${card.destaque}`);
  for (const t of card.textos || []) if (t) linhas.push(`TEXTO: ${t}`);
  if (card.cta) linhas.push(`CTA: ${card.cta}`);
  return linhas.join('\n');
}

// Só os rótulos em MAIÚSCULA que o textoDoCard escreve: a copy antiga às vezes começa por "Texto:" e
// não pode ser tomada pelo padrão.
const RE_CARD_MARCADO = /^(TÍTULO|DESTAQUE|TEXTO|CTA): /;
const ehTextoDeCard = (texto) => RE_CARD_MARCADO.test(String(texto || '').trimStart());

/** O texto de um card (com rótulos, sem cabeçalho) → o card. */
function lerCard(texto) {
  const r = ler(`BRIEFING BIEL v1\n${texto}`);
  return r.cards[0] || cardVazio(1);
}

const numeroDo = (slot) => Number(/_(\d+)$/.exec(slot)?.[1] || 0);
const porNumero = (a, b) => numeroDo(a.slot) - numeroDo(b.slot);

/**
 * Cada rótulo no campo do modelo, sem cortar frase por adivinhação. Os modelos usam titulo_N /
 * headline, destaque e apoio_N / apoio / texto (medido nos modelos em 07/12/2026).
 *   - TÍTULO → o 1º título (ou o 1º apoio, se o layout não tem título);
 *   - DESTAQUE → o campo destaque, ou o 2º título, ou a linha de baixo do título;
 *   - TEXTO e CTA → os apoios, de cima para baixo; o que sobrar fica no último.
 */
function paraCampos(card, campos) {
  const uteis = (campos || []).filter((c) => c.tipo === 'texto' && !/^(autor_|assinatura|selo)/.test(c.slot));
  const titulos = uteis.filter((c) => /^(titulo|headline)/.test(c.slot)).sort(porNumero);
  const destaque = uteis.find((c) => c.slot === 'destaque');
  const cta = uteis.find((c) => /cta/.test(c.slot));
  const apoios = uteis.filter((c) => /^(apoio|texto)/.test(c.slot)).sort(porNumero).map((c) => c.slot);
  const r = {};
  let ultimoSlot = null;
  const pôr = (slot, valor) => { r[slot] = r[slot] ? `${r[slot]}\n${valor}` : valor; ultimoSlot = slot; };
  if (card.titulo) {
    const slot = titulos[0]?.slot || apoios.shift();
    if (slot) pôr(slot, card.titulo);
  }
  if (card.destaque) {
    const slot = destaque?.slot || titulos[1]?.slot;
    if (slot) pôr(slot, card.destaque);
    else if (ultimoSlot) pôr(ultimoSlot, card.destaque);
    else if (apoios.length) pôr(apoios.shift(), card.destaque);
  }
  const resto = [...(card.textos || []).filter(Boolean)];
  if (card.cta) {
    if (cta) pôr(cta.slot, card.cta);
    else resto.push(card.cta);
  }
  resto.forEach((t, i) => {
    if (apoios.length > 1 || (apoios.length === 1 && i === resto.length - 1)) { pôr(apoios.shift(), t); return; }
    if (apoios.length === 1) { pôr(apoios[0], t); return; } // sobra: tudo no último apoio
    if (ultimoSlot) pôr(ultimoSlot, t);
  });
  return r;
}

/**
 * O briefing no formato que a demanda já usa (clickup.textoDaArte / demandas-do-design): quadros com o
 * texto marcado, a foto de cada card (id do Drive), o só texto e o pedido de foto ('cliente' = do
 * acervo; 'fora' = IA → o card recebe a imagem-espaço "FOTO A DEFINIR").
 */
function paraArte(texto, tipoDaTarefa) {
  const r = ler(texto);
  const tipo = (TIPOS.has(r.cabecalho.tipo) && r.cabecalho.tipo) || tipoDaTarefa || null;
  const pedido = (c) => (c.foto?.tipo === 'acervo' ? { tipo: 'cliente', texto: 'do acervo' } : c.foto?.tipo === 'ia' ? { tipo: 'fora', texto: `IA: ${c.foto.texto}` } : null);
  const primeiro = r.cards[0] || cardVazio(1);
  const base = { briefing: r, tipo, pasta: r.pasta, fotoDaCapa: primeiro.foto?.tipo === 'drive' ? primeiro.foto.id : null };
  if (tipo === 'carrossel') {
    return {
      ...base,
      texto: r.cards.map((c) => c.titulo).find(Boolean) || null,
      quadros: r.cards.map(textoDoCard),
      fotos: r.cards.map((c) => (c.foto?.tipo === 'drive' ? c.foto.id : null)),
      soTexto: r.cards.map((c) => !!c.soTexto),
      fotoPedida: r.cards.map(pedido),
    };
  }
  return { ...base, texto: primeiro.titulo || null, marcado: textoDoCard(primeiro) || null, quadros: null };
}

module.exports = { ehPadrao, ler, lerCard, textoDoCard, ehTextoDeCard, paraCampos, paraArte };
