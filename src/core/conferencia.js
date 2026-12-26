'use strict';

/**
 * A conferência que não precisa do DOM (Story 9.3a, Epic 009, 20/10/2026).
 *
 * A conferência da 8.10 (`conferirPeca`, src/ui/render/app.js) mede a peça aberta no estúdio: o texto
 * que sobra e a fonte que não carregou só se veem no documento. O resto — foto ampliada, card sem
 * texto, card sem foto, cor fora da paleta — sai do estado da peça, e o lote precisa dele SEM abrir o
 * estúdio: a revisão (9.3) mostra, por demanda, o que vai sair errado. Mesmos textos e mesma gravidade
 * da 8.10; test/conferencia.test.js compara com a transcrição da `conferirPeca` de antes. Desde a 9.3b
 * o estúdio chama esta função (com `doDom`, o que só ele mede) e não tem mais cópia da regra
 * (test/tela-sem-regra-da-conferencia.test.js).
 *
 * O que o lote sabe e o estúdio não: a `nota` do render (`opcoes.avaliar`) — não coube ou fonte
 * trocada no lote inteiro, sem dizer qual card (`card: null`). E a foto que não se mede: no PC
 * `fotos.medidas` devolve `null` (não há `sips`); aí a regra da ampliação não roda e o aviso diz isso,
 * para a revisão nunca mostrar "tudo certo" sem ter olhado.
 *
 * Função pura e UMD, como `lote-painel.js`: o núcleo a pede por require e a tela (9.3b) por <script>.
 */
(function (raiz) {
  // o mesmo padrão do estúdio (app.js, ENQUADRAMENTO_PADRAO): sem corte, zoom 100%
  const ZOOM_PADRAO = 100;

  /** As cores da marca + preto e branco — `hexDaPaleta` do estúdio. Aceita os tokens ou uma lista. */
  function hexDaPaleta(cores) {
    const lista = Array.isArray(cores) || cores instanceof Set ? [...cores] : Object.values(cores || {});
    const hex = lista.map((v) => String(v?.valor ?? v ?? '').toLowerCase()).filter((v) => /^#[0-9a-f]{6}$/.test(v));
    return new Set([...hex, '#000000', '#ffffff']);
  }

  /**
   * @param {object} e
   * @param {object} e.estado  o rascunho (`fotografarRascunho`): `quadros` no carrossel, o próprio estado fora dele
   * @param {object} e.modelo  largura, altura, tipo e slots
   * @param {({largura:number, altura:number}|null)[]} [e.medidasDasFotos]  uma por card, da foto ORIGINAL
   * @param {object|string[]|Set} [e.paleta]  os tokens de cor do cliente (ou a lista de hex)
   * @param {{coube?:boolean, fonteTrocada?:boolean}} [e.nota]  o que o render disse (o lote inteiro)
   * @param {{sobra?:boolean, fontes?:string[]}[]} [e.doDom]  o que SÓ o estúdio mede, um por card (9.3b):
   *   o texto que sobra e as fontes que não carregaram. Com ele, a lista sai na ordem da 8.10 (sobra,
   *   as regras, as fontes, as cores) e a foto sem medida não avisa — no estúdio a medida ausente é a
   *   foto que ainda não carregou, e a 8.10 nunca avisou disso ("idêntico ao de antes", AC 1 da 9.3b).
   * @returns {{ gravidade: 'erro'|'aviso', card: number|null, texto: string }[]}
   */
  function conferirEstado({ estado, modelo, medidasDasFotos = [], paleta = [], nota = null, doDom = null } = {}) {
    const lista = [];
    if (nota?.coube === false) lista.push({ gravidade: 'erro', card: null, texto: 'o texto passou da caixa ou da arte' });
    if (nota?.fonteTrocada) lista.push({ gravidade: 'erro', card: null, texto: 'a fonte não carregou — sai com outra' });

    const L = modelo?.largura || 1080;
    const A = modelo?.altura || 1350;
    const temSlotDeFoto = (modelo?.slots || []).some((s) => s.tipo === 'imagem');
    const carrossel = (modelo?.tipo || 'capa') === 'carrossel';
    const nome = (i) => (carrossel ? `Card ${i + 1}` : 'A peça');
    const daMarca = hexDaPaleta(paleta);
    const cards = carrossel ? (estado?.quadros || []) : [estado || {}];

    cards.forEach((q0, i) => {
      const q = q0 || {};
      const card = i + 1;
      const item = (gravidade, texto) => lista.push({ gravidade, card, texto: `${nome(i)}: ${texto}` });
      const dom = doDom ? doDom[i] || {} : null;
      if (dom?.sobra) item('erro', 'o texto passou da caixa ou da arte');
      const valores = q.valores || {};
      if (carrossel && !Object.values(valores).some((v) => String(v || '').trim())) item('aviso', 'sem texto');
      // a imagem-espaço "FOTO A DEFINIR" (21/10/2026): a copy pediu uma imagem que não é do cliente e ninguém
      // pôs ainda — ERRO, para nunca sair a peça com o espaço cinza (src/core/foto-vaga.js)
      const vaga = !q.soTexto && /(^|[\\/])foto-vaga(\.[\w-]+)?\.png$/i.test(String(q.foto || ''));
      if (vaga) item('erro', `falta a foto que a copy pede${q.fotoVaga ? `: "${q.fotoVaga}"` : ''} — o card está com o espaço "FOTO A DEFINIR"`);
      if (temSlotDeFoto && !q.soTexto && !q.foto) item('aviso', 'sem foto escolhida (sai com a foto da tela)');
      const m = medidasDasFotos[i];
      if (vaga) {
        // a imagem-espaço não se mede: o erro acima já diz o que falta
      } else if (!q.soTexto && m == null && q.foto && !dom) {
        item('aviso', 'não deu para medir a foto — confira a nitidez');
      } else if (!q.soTexto && m?.largura && m?.altura) {
        const zoom = ((q.enquadramento || { zoom: ZOOM_PADRAO }).zoom || ZOOM_PADRAO) / 100;
        const escala = Math.max(L / m.largura, A / m.altura) * zoom;
        if (escala >= 1.5) item('erro', `a foto tem ${m.largura}×${m.altura} e está ampliada ${escala.toFixed(1)}× — vai sair borrada`);
        else if (escala > 1.05) item('aviso', `a foto está ampliada ${escala.toFixed(2)}× (${m.largura}×${m.altura})`);
      }
      for (const f of dom?.fontes || []) item('erro', `a fonte "${f}" não carregou — sai com outra`);
      const cores = new Set();
      for (const ef of Object.values(q.camadas?.efeitos || {})) for (const e of Object.values(ef || {})) if (e?.cor) cores.add(String(e.cor).toLowerCase());
      for (const e of q.elementosDoCard || []) for (const p of e?.fundo?.paradas || []) if (/^#/.test(p?.cor || '')) cores.add(String(p.cor).toLowerCase());
      for (const cor of cores) if (/^#[0-9a-f]{6}$/.test(cor) && !daMarca.has(cor)) item('aviso', `a cor ${cor} não é da paleta da marca`);
    });
    return lista;
  }

  const api = { conferirEstado, hexDaPaleta };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.conferencia = api;
})(typeof window !== 'undefined' ? window : globalThis);
