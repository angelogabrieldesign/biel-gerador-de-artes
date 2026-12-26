'use strict';

/**
 * Lê um frame do Figma e devolve o DNA visual do cliente.
 *
 * É o que permite cadastrar cliente colando um link, em vez de alguém digitar
 * 30 medidas à mão. Foi assim que o Dr. Exemplo e a Dra. Exemplo entraram — só
 * que na mão, por fora do app. Aqui isso vira função.
 *
 * O que se extrai e o que NÃO se extrai:
 *
 *   extrai   cores de preenchimento, famílias e pesos de fonte, corpos, entrelinha,
 *            espaçamento, efeitos (brilho, vidro)
 *   não      posição de elemento, hierarquia, nome de camada
 *
 * A razão é a mesma que separa token de template: posição é LAYOUT, e layout
 * vira modelo. Misturar os dois faria cada cliente ter o seu próprio modelo, que
 * é exatamente o que este projeto existe para evitar.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const API = 'https://api.figma.com/v1';

/**
 * Token do Figma: o colado em ⚙ Ajustes (ou vindo do outro computador). A ordem mora em ajustes.js.
 */
function token() {
  // ambiente de teste → cofre do sistema → colada em ⚙ Ajustes
  const t = require('./ajustes.js').chave('figma');
  if (!t) throw new Error('falta a chave do Figma — cole em ⚙ Ajustes → Chaves, ou guarde no cofre do sistema como "figma-token"');
  return t;
}

/**
 * Tira fileKey e nodeId de uma URL do Figma.
 * O node vem com hífen na URL ("1073-77") e com dois-pontos na API ("1073:77").
 */
function lerUrl(url) {
  const texto = String(url).trim();
  const arquivo = /figma\.com\/(?:design|file)\/([0-9a-zA-Z]{22,128})/.exec(texto);
  const node = /node-id=(\d+)[-:](\d+)/.exec(texto);
  if (!arquivo) throw new Error('não reconheci o link do Figma (falta a chave do arquivo)');
  if (!node) throw new Error('o link precisa apontar um frame — copie com o frame selecionado');
  return { fileKey: arquivo[1], nodeId: `${node[1]}:${node[2]}` };
}

async function pedir(caminho) {
  const r = await fetch(`${API}${caminho}`, { headers: { 'X-Figma-Token': token() } });
  if (!r.ok) {
    throw new Error(
      r.status === 403
        ? 'o Figma recusou o token (403) — confira o acesso ao arquivo'
        : `Figma respondeu ${r.status}`,
    );
  }
  const j = await r.json();
  if (j.err) throw new Error(`Figma: ${j.err}`);
  return j;
}

function paraHex(c) {
  const v = (x) => Math.round((x ?? 0) * 255);
  return '#' + [v(c.r), v(c.g), v(c.b)].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Primeira cor sólida visível de uma lista de fills. */
function corDe(fills) {
  for (const f of fills || []) {
    if (f.visible === false) continue;
    if (f.type === 'SOLID') return paraHex(f.color);
    if (String(f.type).startsWith('GRADIENT')) {
      const paradas = (f.gradientStops || []).filter((g) => (g.color?.a ?? 1) > 0.05);
      // Para gradiente, a parada mais opaca é a cor que a pessoa reconhece
      // como "a cor daquele elemento".
      const forte = paradas.sort((a, b) => (b.color.a ?? 1) - (a.color.a ?? 1))[0];
      if (forte) return paraHex(forte.color);
    }
  }
  return null;
}

/** Percorre a árvore do frame juntando o que interessa. */
function varrer(no, achados = { textos: [], areas: [], efeitos: [] }, prof = 0) {
  const caixa = no.absoluteBoundingBox;

  if (no.type === 'TEXT') {
    const s = no.style || {};
    achados.textos.push({
      nome: no.name,
      conteudo: no.characters || '',
      familia: s.fontFamily,
      peso: s.fontWeight,
      corpo: s.fontSize,
      entrelinha: s.lineHeightPx,
      espacamento: s.letterSpacing,
      alinhamento: s.textAlignHorizontal,
      cor: corDe(no.fills),
      italico: /italic/i.test(s.fontPostScriptName || ''),
      // Área ocupada decide o que é headline e o que é legenda.
      area: caixa ? Math.round(caixa.width * caixa.height) : 0,
      largura: caixa ? Math.round(caixa.width) : 0,
    });
  }

  if ((no.type === 'RECTANGLE' || no.type === 'FRAME' || no.type === 'ELLIPSE') && caixa) {
    const cor = corDe(no.fills);
    if (cor) achados.areas.push({ nome: no.name, cor, area: Math.round(caixa.width * caixa.height) });
  }

  for (const e of no.effects || []) {
    if (e.visible === false) continue;
    achados.efeitos.push({
      onde: no.name,
      tipo: e.type,
      raio: e.radius,
      cor: e.color ? paraHex(e.color) : null,
      opacidade: e.color?.a,
    });
  }

  if (prof < 8) for (const f of no.children || []) varrer(f, achados, prof + 1);
  return achados;
}

/**
 * O DNA do cliente, a partir de um frame de capa.
 *
 * A headline é o texto de MAIOR corpo — não o primeiro da árvore, que costuma
 * ser o logo ou a assinatura. O corpo de texto é o menor que ainda seja texto
 * de leitura, não um selo.
 */
async function lerFrame(url) {
  const { fileKey, nodeId } = lerUrl(url);
  const r = await pedir(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`);
  const entrada = Object.values(r.nodes)[0];
  if (!entrada?.document) throw new Error('não achei esse frame no arquivo');

  const frame = entrada.document;
  const caixa = frame.absoluteBoundingBox || {};
  const { textos, areas, efeitos } = varrer(frame);

  if (!textos.length) throw new Error('esse frame não tem texto — escolha um frame de capa pronta');

  const porCorpo = [...textos].sort((a, b) => (b.corpo || 0) - (a.corpo || 0));
  const headline = porCorpo[0];
  // O maior é a headline; o próximo de família DIFERENTE é a fonte de apoio —
  // é assim que a Instrument Serif do Dr. Exemplo aparece ao lado da Aeonik.
  const outraFamilia = porCorpo.find((t) => t.familia && t.familia !== headline.familia);
  const menores = porCorpo.filter((t) => (t.corpo || 0) < (headline.corpo || 0));
  const corpoTexto = menores[Math.floor(menores.length / 2)] || headline;

  // A maior área colorida é o fundo; a segunda, quase sempre a faixa ou o realce.
  const porArea = [...areas].sort((a, b) => b.area - a.area);
  const fundo = porArea[0]?.cor || null;
  const realce =
    porArea.find((a) => a.cor && a.cor !== fundo && a.area < (porArea[0]?.area || 0))?.cor || null;

  const tokens = {
    cores: limpar({
      background_primary: fundo,
      accent: realce,
      text_primary: headline.cor,
      text_secondary: corpoTexto.cor !== headline.cor ? corpoTexto.cor : null,
    }),
    tipografia: limpar({
      headline_font: headline.familia,
      headline_peso: headline.peso,
      headline_size_max: headline.corpo ? Math.round(headline.corpo) : null,
      headline_size_min: headline.corpo ? Math.round(headline.corpo * 0.85) : null,
      headline_line_height:
        headline.entrelinha && headline.corpo
          ? +(headline.entrelinha / headline.corpo).toFixed(2)
          : null,
      letter_spacing_labels: headline.espacamento ? +headline.espacamento.toFixed(2) : null,
      body_font: corpoTexto.familia !== headline.familia ? corpoTexto.familia : null,
      destaque_font: outraFamilia?.familia || null,
    }),
    efeitos: limpar({
      // Brilho branco de offset zero é o "glow" que o Dr. Exemplo usa; sombra
      // escura com offset é outra coisa e não entra aqui.
      glow_headline: brilhoDe(efeitos, headline.nome),
    }),
  };

  return {
    fileKey,
    nodeId,
    nome: frame.name,
    formato: caixa.width ? `${Math.round(caixa.width)}x${Math.round(caixa.height)}` : null,
    tokens,
    // O material bruto vai junto: a tela mostra o que foi lido, e quem confere
    // consegue ver de onde cada valor saiu em vez de confiar no palpite.
    bruto: { textos: porCorpo.slice(0, 8), areas: porArea.slice(0, 6), efeitos },
    fontes: [...new Set(textos.map((t) => t.familia).filter(Boolean))],
  };
}

function brilhoDe(efeitos, ondeTexto) {
  const e = efeitos.find(
    (x) => x.tipo === 'DROP_SHADOW' && x.onde === ondeTexto && x.cor === '#FFFFFF',
  );
  if (!e) return null;
  return `0 0 ${e.raio.toFixed(2)}px rgba(255,255,255,${(e.opacidade ?? 1).toFixed(2)})`;
}

function limpar(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
}

/** Exporta o frame como PNG — serve de gabarito para comparar com a arte gerada. */
async function exportarPng(url, destino, escala = 2) {
  const { fileKey, nodeId } = lerUrl(url);
  const r = await pedir(
    `/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=${escala}`,
  );
  const link = Object.values(r.images || {})[0];
  if (!link) throw new Error('o Figma não devolveu imagem para esse frame');

  const img = await fetch(link);
  if (!img.ok) throw new Error('não consegui baixar a imagem exportada');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, Buffer.from(await img.arrayBuffer()));
  return destino;
}

module.exports = { token, lerUrl, lerFrame, exportarPng, corDe, paraHex };
