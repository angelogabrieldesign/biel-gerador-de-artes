'use strict';

/**
 * A TRAVA de fidelidade ao Figma no cadastro (decisão do autor, 24/10/2026 — "igual ao Figma, 100%"
 * cobrado 24 vezes).
 *
 * Cria o modelo do frame e confere na hora (previa.conferir): acima do limite, o modelo NÃO fica pronto —
 * vai para a lixeira, de onde o "Salvar assim mesmo" o devolve sem ir ao Figma de novo — e a resposta
 * traz as áreas e o PNG de destaque do pior card. Só no cadastro novo: nada roda sobre os modelos antigos
 * ("a ideia é garantir para os próximos"). A conferência que falha (Figma fora do ar, sem navegador) não
 * barra: o cadastro segue e o erro vem junto.
 */

function depsPadrao() {
  const modelos = require('./modelos.js');
  return {
    criar: (...a) => require('./figma-modelo.js').criar(...a),
    conferir: (...a) => require('./previa.js').conferir(...a),
    conferirLayouts: (...a) => require('./previa.js').conferirLayouts(...a),
    apagar: (codigo) => modelos.apagar(codigo),
    restaurar: (codigo) => modelos.restaurar(codigo),
  };
}

/** O que a tela e a CLI mostram: o pior card, o destaque dele e as áreas. */
function resumo(c) {
  const pior = c.cards.find((x) => x.card === c.card)?.figma || {};
  return { pior: c.pior, card: c.card, limite: c.limite, passou: c.passou, destaque: pior.destaque || null, regioes: pior.regioes || [], pasta: c.pasta || null };
}

const pct = (v) => `${String(v).replace('.', ',')}%`;
/** A frase do veredito. */
function frase(c) {
  if (c.erro) return `não consegui conferir com o Figma (${c.erro}) — o modelo foi salvo sem a conferência`;
  return c.passou === false
    ? `difere ${pct(c.pior)} do Figma no card ${c.card} — o limite é ${pct(c.limite)}`
    : `fiel ao Figma: o pior card difere ${pct(c.pior)} (limite ${pct(c.limite)})`;
}

/**
 * `importar(url, opcoes do criar, { assimMesmo, limite, cliente, navegador })` → o resultado do criar com
 * `barrado` e `conferencia`. `cliente` desenha a conferência (logo, card); sem ele, o dono. `navegador`:
 * no app, o do Electron (motor-electron.navegador) — no PC não há o Chromium do Playwright.
 */
async function importar(url, opcoes = {}, { assimMesmo = false, limite = require('./previa.js').LIMITE, cliente = null, navegador = null } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const r = await d.criar(url, opcoes);
  let conferencia;
  try {
    conferencia = resumo(await d.conferir({ codigo: r.codigo, figma: url, slug: cliente || opcoes.criadoPara || null, limite, navegador }));
  } catch (e) {
    return { ...r, barrado: false, conferencia: { erro: e.message } };
  }
  if (conferencia.passou === false && !assimMesmo) {
    d.apagar(r.codigo);
    return { ...r, barrado: true, conferencia };
  }
  return { ...r, barrado: false, conferencia };
}

/** O "Salvar assim mesmo" do barrado: o modelo volta da lixeira, como foi criado. */
function liberar(codigo, deps = {}) {
  return { ...depsPadrao(), ...deps }.restaurar(codigo);
}

/**
 * A trava na FILA de cadastro de cards (09/11/2026): cada layout ganha a `conferencia` dele. Aqui NÃO barra:
 * o card da fila abre no editor para ele ajustar antes de salvar, então o % e as áreas vêm como aviso no
 * próprio item. Conferência que falha (Figma fora do ar) não segura a fila: cada card leva o erro.
 */
async function conferirFila(url, layouts, { cliente = null, limite = require('./previa.js').LIMITE, navegador = null } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  let vereditos;
  try {
    vereditos = await d.conferirLayouts({ figma: url, layouts, slug: cliente, limite, navegador });
  } catch (e) {
    return layouts.map((l) => ({ ...l, conferencia: { erro: e.message } }));
  }
  return layouts.map((l) => {
    const v = vereditos.find((x) => x.posicao === l.posicao) || { erro: 'o Figma não devolveu este card' };
    const conferencia = v.erro ? { erro: v.erro } : { pior: v.medida, card: null, limite: v.limite, passou: v.passou, destaque: v.destaque, regioes: v.regioes };
    return { ...l, conferencia };
  });
}

/** A frase de um card da fila (sem "o modelo foi salvo": na fila nada foi salvo ainda). */
function fraseDoCard(c) {
  if (c.erro) return `não conferi com o Figma (${c.erro})`;
  return c.passou ? `fiel ao Figma: difere ${pct(c.pior)} (limite ${pct(c.limite)})` : `difere ${pct(c.pior)} do Figma — o limite é ${pct(c.limite)}; ajuste antes de salvar`;
}

module.exports = { importar, liberar, frase, resumo, conferirFila, fraseDoCard };
