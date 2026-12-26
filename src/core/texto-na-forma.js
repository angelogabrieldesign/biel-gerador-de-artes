'use strict';

/**
 * Texto em cima de uma forma fica no MEIO dela (29/09/2026). Pedido dele, testando o antes e
 * depois da Dra. Exemplo: "se o texto tiver em cima de um retângulo ou qualquer forma, o ideal é
 * ele estar sempre centralizado". A faixa "10 anos | Fornada | 6 da manhã" veio do Figma como um
 * retângulo e um texto soltos: a copy mudava de tamanho e o texto ficava no topo da faixa, e
 * mexer na faixa deixava o texto para trás.
 *
 * A regra: um texto cujo centro cai numa forma PINTADA ANTES dele (por baixo) fica preso a ela
 * (`sobre: <id da forma>`) — centrado na horizontal e na vertical, com a altura da forma para
 * caber. A forma que ocupa quase a arte inteira é fundo, não faixa: não prende. Arrastar o texto
 * para fora solta; arrastar a forma leva o texto junto (a arte recalcula a partir da forma).
 */

const FORMAS = ['retangulo'];
/** Forma com mais que isto da área da arte é fundo: o título "sobre o fundo" não é faixa. */
const FRACAO_DE_FUNDO = 0.5;

/**
 * Degradê que some no transparente é VÉU (o escurecer de baixo da foto), não faixa (15/10/2026, card 7
 * do carrossel "Vitrine": o "Quer provar também?" ficava preso ao degradê do rodapé, descia
 * para o meio dele e sumia atrás da caixa do contato).
 */
const eVeu = (f) => f.fundo?.tipo === 'degrade' && (f.fundo.paradas || []).some((p) => (p.alfa ?? 100) < 30);

const camadaDe = (e) => (e.camada === 'atras' ? 0 : 1);

/** A forma por baixo de `texto` na lista (a de cima, se houver várias), ou null. */
function formaSob(lista, texto, { largura, altura }) {
  const i = lista.indexOf(texto);
  const cx = Number(texto.x) + Number(texto.largura) / 2;
  const cy = Number(texto.y) + (Number(texto.altura) || Number(texto.corpo) || 48) / 2;
  let achada = null;
  lista.forEach((f, j) => {
    if (!FORMAS.includes(f.tipo) || f.visivel === false || f.rotacao) return;
    // por baixo: camada de trás, ou a mesma camada e antes na lista
    if (camadaDe(f) > camadaDe(texto) || (camadaDe(f) === camadaDe(texto) && j > i)) return;
    if (f.largura * f.altura > largura * altura * FRACAO_DE_FUNDO) return;
    if (eVeu(f)) return;
    if (cx < f.x || cx > f.x + f.largura || cy < f.y || cy > f.y + f.altura) return;
    // a mais de cima vence: camada da frente, e depois a posição na lista
    if (!achada || camadaDe(f) > camadaDe(achada.f) || (camadaDe(f) === camadaDe(achada.f) && j > achada.j)) achada = { f, j };
  });
  return achada ? achada.f : null;
}

/** A caixa do texto preso: centrada na forma, com a altura dela. */
function caixaNaForma(texto, forma) {
  const larg = Math.min(Number(texto.largura), Number(forma.largura));
  return {
    x: Math.round(forma.x + (forma.largura - larg) / 2),
    y: Math.round(forma.y),
    largura: Math.round(larg),
    altura: Math.round(forma.altura),
  };
}

/**
 * Prende (ou solta) cada texto da lista. Devolve uma lista NOVA; a de entrada não muda.
 * `arte` = { largura, altura } do modelo.
 */
function prender(lista, arte) {
  const copia = (Array.isArray(lista) ? lista : []).map((e) => ({ ...e }));
  // Onde o texto ESTÁ agora: o preso que ficou para trás de uma forma arrastada é medido pela
  // caixa que a arte desenha (a da forma), não pela gravada.
  const onde = new Map(copia.filter((t) => t.tipo === 'texto').map((t) => {
    const f = t.sobre && copia.find((x) => x.id === t.sobre);
    return [t, f ? { ...t, ...caixaNaForma(t, f) } : t];
  }));
  const sob = new Map([...onde].map(([t, pos]) => {
    const i = copia.indexOf(t);
    const sonda = copia.slice(); sonda[i] = pos;
    return [t, formaSob(sonda, pos, arte)];
  }));
  // Forma com DOIS textos ou mais em cima é painel (título + apoio), não faixa: prender os dois
  // no meio poria um sobre o outro. Fica como está.
  const quantos = new Map();
  for (const f of sob.values()) if (f) quantos.set(f.id, (quantos.get(f.id) || 0) + 1);
  for (const t of copia) {
    if (t.tipo !== 'texto') continue;
    const forma = sob.get(t);
    if (!forma || quantos.get(forma.id) > 1) { delete t.sobre; continue; }
    Object.assign(t, caixaNaForma(t, forma), { sobre: forma.id });
  }
  return copia;
}

module.exports = { prender, formaSob, caixaNaForma, FRACAO_DE_FUNDO };
