'use strict';

/**
 * Distribuir as fotos de uma pasta pelos cards (30/09/2026). Pedido dele, com a demanda da Dra.
 * Exemplo (86exmp002: "Usar as fotos dessa pasta → link"): "podemos pegar e já distribuir as
 * fotos dessa pasta, tomando cuidado e olhando se não já selecionou na criação anterior, e deixar
 * um aviso caso já. Aí podemos trocar na mesma pasta — a seleção você mesmo faz, sendo aleatória".
 *
 * Função pura (a tela carrega por <script> como `window.sorteioFotos`; o teste, por require). O
 * sorteio recebe o `aleatorio` para o teste ser repetível.
 */
(function (raiz) {
  /** Embaralha uma cópia (Fisher–Yates). */
  function embaralhar(lista, aleatorio = Math.random) {
    const a = [...lista];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(aleatorio() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /**
   * `n` fotos da pasta, uma por card, sem repetir no mesmo carrossel enquanto houver: primeiro as
   * nunca usadas, depois — só se faltarem — as já usadas em outra criação, que voltam marcadas
   * (`jaUsada`) para a tela avisar. Pasta com menos fotos que cards: repete, também marcado.
   */
  function sortear(fotos, n, { usadas = {}, evitar = [], aleatorio = Math.random } = {}) {
    const fora = new Set(evitar);
    const livres = embaralhar(fotos.filter((f) => !usadas[f.id] && !fora.has(f.id)), aleatorio);
    const jaUsadas = embaralhar(fotos.filter((f) => usadas[f.id] && !fora.has(f.id)), aleatorio);
    const ordem = [...livres, ...jaUsadas];
    const saida = [];
    for (let i = 0; i < n && fotos.length; i++) {
      const repetida = i >= ordem.length;
      const f = repetida ? ordem.length ? ordem[i % ordem.length] : fotos[i % fotos.length] : ordem[i];
      saida.push({ ...f, jaUsada: usadas[f.id] || null, repetidaAqui: repetida });
    }
    return saida;
  }

  /** Outra foto para UM card: uma que não está em nenhum card, de preferência nunca usada. */
  function trocarUma(fotos, emUso, { usadas = {}, aleatorio = Math.random } = {}) {
    const [f] = sortear(fotos, 1, { usadas, evitar: emUso, aleatorio });
    return f && !emUso.includes(f.id) ? f : null;
  }

  const api = { sortear, trocarUma, embaralhar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.sorteioFotos = api;
})(typeof window !== 'undefined' ? window : globalThis);
