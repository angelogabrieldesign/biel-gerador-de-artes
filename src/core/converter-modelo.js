'use strict';

/**
 * Duplicar TROCANDO O TIPO do modelo (Story 8.31, 19/10/2026). Pedido dele: "quando a pessoa duplica um
 * modelo já existente, a pessoa consiga escolher qual tipo de demanda vai ser, estatico pode virar capa
 * reels e etc! e preciso que sempre quando isso for feito, aconteça a adaptação".
 *
 * A largura é a mesma (1080); muda a altura — 1350 no feed, 1920 no reels. A arte de 1350 cabe na ÁREA
 * SEGURA da capa, o recorte 3:4 que o perfil mostra (1080×1440, do y 240 ao 1680), e a área segura da
 * capa volta a ser o feed inteiro. Dentro disso:
 *  - fundo e foto que encostam numa borda continuam encostados nela (esticam até a borda nova);
 *  - formas e fotos mudam a altura na proporção da área;
 *  - texto, logo, @, card do autor, linha e imagem mantêm o tamanho e só mudam de lugar;
 *  - texto em cima de uma forma (`sobre`) fica na parte dela que aparece no perfil;
 *  - o que sair da tela volta para dentro e vira aviso.
 *
 * Decisões dele (19/10/2026): estático e capa não viram carrossel; do carrossel, a pessoa escolhe QUAL
 * card vira a peça. Só converte modelo feito de elementos (o do Figma e o feito do zero, sobre a tela em
 * branco) — o modelo antigo desenhado em HTML tem a altura presa no HTML.
 */

const FORMATOS = {
  estatico: { largura: 1080, altura: 1350, base: 'tpl-card-branco', nome: 'Estático' },
  capa: { largura: 1080, altura: 1920, base: 'tpl-capa-branco', nome: 'Capa de reels' },
  carrossel: { largura: 1080, altura: 1350, base: 'tpl-carrossel-branco', nome: 'Carrossel' },
};
/** O recorte que o perfil mostra da capa de reels (3:4). Fora dele, o conteúdo some na grade. */
const AREA_SEGURA = { capa: { y: 240, altura: 1440 } };
/** O que estica junto com a área; o resto mantém o tamanho e só muda de lugar. */
const ESTICA = new Set(['retangulo', 'foto']);
/** Quantos px contam como "encostado na borda" (o Figma arredonda). */
const BORDA = 2;

const areaDe = (tipo, altura) => AREA_SEGURA[tipo] || { y: 0, altura };
const feitoDeElementos = (m) => /^tpl-(card|capa|carrossel)-branco$/.test(String(m?.base || ''));

/** Para onde um modelo pode ir. O mesmo tipo é sempre a 1ª opção (duplicar como sempre foi). */
function tiposPermitidos(m) {
  if (!m) return [];
  const mesmo = [m.tipo];
  if (!feitoDeElementos(m)) return mesmo;
  if (m.tipo === 'estatico') return [...mesmo, 'capa'];
  if (m.tipo === 'capa') return [...mesmo, 'estatico'];
  if (m.tipo === 'carrossel') return [...mesmo, 'estatico', 'capa'];
  return mesmo;
}

/** Os cards de um carrossel que podem virar a peça, na ordem em que aparecem no carrossel. */
function cardsDoCarrossel(m) {
  const p = m?.posicoes || {};
  const ns = Object.keys(p).map((k) => /^card-(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number);
  if (ns.length) {
    // card a card (15/10/2026): o card 2 é o miolo do modelo
    const todos = [...new Set([...ns, 2])].sort((a, b) => a - b);
    return todos.map((n) => ({ posicao: n === 2 && !p['card-2'] ? 'miolo' : `card-${n}`, rotulo: `Card ${n}` }));
  }
  return [
    ...(p.capa ? [{ posicao: 'capa', rotulo: 'Capa (1º card)' }] : []),
    { posicao: 'miolo', rotulo: p.capa || p.final ? 'Miolo (cards do meio)' : 'Card do carrossel' },
    ...(p.final ? [{ posicao: 'final', rotulo: 'Final (último card)' }] : []),
    ...(p['so-texto'] ? [{ posicao: 'so-texto', rotulo: 'Card só texto' }] : []),
  ];
}

/** Por que um modelo só duplica no mesmo tipo (para a tela dizer), ou null. */
function motivoSoMesmoTipo(m) {
  if (!m || feitoDeElementos(m)) return null;
  return 'é um modelo antigo, desenhado em HTML: a altura dele está presa no desenho, então ele só duplica no mesmo tipo';
}

/**
 * Leva os elementos de um formato para o outro (as regras no topo do arquivo). `de` e `para` são
 * `{ tipo, altura }`. Devolve `{ elementos, avisos }` — o original não é tocado.
 */
function adaptarElementos(elementos, de, para) {
  const lista = Array.isArray(elementos) ? elementos : [];
  if (de.altura === para.altura && de.tipo !== 'capa' && para.tipo !== 'capa') return { elementos: lista.map((e) => ({ ...e })), avisos: [] };
  const a = areaDe(de.tipo, de.altura);
  const b = areaDe(para.tipo, para.altura);
  const s = b.altura / a.altura;
  const mapa = (y) => b.y + (y - a.y) * s;
  const delta = para.altura - de.altura;
  const r = (v) => Math.round(v);
  const avisos = [];

  const saida = lista.map((e) => {
    const n = { ...e };
    const y = Number(e.y) || 0;
    const h = Number(e.altura) || 0;
    if (ESTICA.has(e.tipo) && h > 0) {
      const fim = y + h;
      const topo = y <= BORDA ? y : mapa(y);
      const base = fim >= de.altura - BORDA ? fim + delta : mapa(fim);
      n.y = r(topo);
      n.altura = Math.max(1, r(base - topo));
      return n;
    }
    // texto sobre uma forma: a caixa dele vai junto com o MIOLO da forma — a parte esticada até a
    // borda (a faixa do topo na capa) fica fora do recorte do perfil, e o título não pode ir para lá
    if (e.tipo === 'texto' && e.sobre && h > 0) {
      n.y = r(mapa(y));
      n.altura = Math.max(1, r(h * s));
      return n;
    }
    // tamanho fixo: o que encosta numa borda continua nela; o resto leva o MEIO para o lugar novo
    if (h > 0 && y <= BORDA) n.y = y;
    else if (h > 0 && y + h >= de.altura - BORDA) n.y = r(y + delta);
    else if (h > 0) n.y = r(mapa(y + h / 2) - h / 2);
    else n.y = r(mapa(y));
    return n;
  });

  // o que ficou fora da tela volta para dentro
  for (const n of saida) {
    const h = Number(n.altura) || (n.tipo === 'texto' ? Math.round((Number(n.corpo) || 40) * 1.2) : 0);
    if (n.y >= para.altura || n.y + Math.max(h, 1) <= 0) {
      n.y = Math.max(0, Math.min(para.altura - h, n.y < 0 ? 24 : para.altura - h - 24));
      avisos.push(`${rotuloDe(n)} ficou fora da tela e foi trazido para dentro — confira no editor`);
    }
  }
  return { elementos: saida, avisos };
}

function rotuloDe(e) {
  if (e.tipo === 'texto' && e.slot) return e.slot.startsWith('titulo_') ? `Título ${e.slot.split('_')[1]}` : `Apoio ${e.slot.split('_')[1] || ''}`.trim();
  const nomes = { retangulo: 'Forma', logo: 'Logo', card: 'Card do autor', linha: 'Linha', imagem: 'Imagem', foto: 'Foto', arroba: '@ do cliente', texto: 'Texto fixo' };
  return `${nomes[e.tipo] || e.tipo} (${e.id})`;
}

/**
 * O que muda no JSON da cópia para ela virar `tipo`. `origem` é o modelo lido da pasta; `posicao`, o
 * card do carrossel que vira a peça. Devolve `{ campos, avisos }`, ou erra com uma frase que a tela mostra.
 */
function converter(origem, { tipo, posicao } = {}) {
  const alvo = FORMATOS[tipo];
  if (!alvo) throw new Error(`tipo "${tipo}" não existe (estatico, capa, carrossel)`);
  if (tipo === 'carrossel' && origem.tipo !== 'carrossel') throw new Error('estático e capa não viram carrossel — para um carrossel novo, duplique um carrossel');
  const motivo = motivoSoMesmoTipo(origem);
  if (motivo) throw new Error(`o ${origem.nome} ${motivo}`);
  if (!tiposPermitidos(origem).includes(tipo)) throw new Error(`${FORMATOS[origem.tipo]?.nome || origem.tipo} não vira ${alvo.nome}`);

  let elementos = origem.elementos || [];
  let estilos = origem.estilos || null;
  let card = null;
  if (origem.tipo === 'carrossel') {
    const cards = cardsDoCarrossel(origem);
    card = posicao || cards[0].posicao;
    const achado = cards.find((c) => c.posicao === card);
    if (!achado) throw new Error(`o carrossel ${origem.nome} não tem o card "${card}" — tem: ${cards.map((c) => `${c.posicao} (${c.rotulo})`).join(', ')}`);
    if (card !== 'miolo') {
      elementos = origem.posicoes[card].elementos || [];
      estilos = origem.posicoes[card].estilos || null;
    }
  }

  const { elementos: adaptados, avisos } = adaptarElementos(elementos, { tipo: origem.tipo, altura: Number(origem.altura) || 1350 }, { tipo, altura: alvo.altura });
  // os campos da copy saem dos textos do layout escolhido (lerDaPasta) — os de outros cards não vêm
  const textosDaOrigem = new Set([...(origem.elementos || []), ...Object.values(origem.posicoes || {}).flatMap((p) => p?.elementos || [])]
    .filter((e) => e.tipo === 'texto' && e.slot).map((e) => e.slot));
  const campos = {
    tipo,
    largura: alvo.largura,
    altura: alvo.altura,
    base: alvo.base,
    slots: (origem.slots || []).filter((sl) => !textosDaOrigem.has(sl.slot)),
    elementos: adaptados,
    ...(estilos ? { estilos } : {}),
    convertido_de: { codigo: origem.codigo, tipo: origem.tipo, ...(card ? { card } : {}) },
  };
  return { campos, avisos, sem: ['posicoes', 'figma', ...(estilos ? [] : ['estilos'])] };
}

module.exports = { FORMATOS, AREA_SEGURA, tiposPermitidos, cardsDoCarrossel, motivoSoMesmoTipo, adaptarElementos, converter };
