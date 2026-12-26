'use strict';

/**
 * Anima o relevo topográfico em toda `canvas.topografia` da tela: a faixa do painel e o
 * fundo grafite atrás da arte (23/09/2026, o visual do app de design).
 *
 * Mesma conta do `animarRelevo` do app de design, com uma diferença: lá cada canvas morre
 * com a tela; aqui as duas vivem a sessão inteira e só se escondem. Canvas escondida mede
 * 0×0 e o quadro é pulado — sem isso o relevo desenharia numa área que ninguém vê.
 *
 * Sem `TOPO` (arquivo faltando) ou com movimento reduzido no sistema, o grafite liso
 * continua: o relevo é enfeite, nunca pode travar o gerador.
 */
(function () {
  if (!window.TOPO || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  function animar(canvas) {
    const ctx = canvas.getContext('2d');
    let inicio = null;
    let ultimo = 0;
    const quadro = (agora) => {
      requestAnimationFrame(quadro);
      // 25 quadros por segundo bastam para um relevo que anda devagar, e poupam a CPU que
      // o render da arte (Playwright) disputa.
      if (document.hidden || agora - ultimo < 40) return;
      ultimo = agora;
      if (inicio === null) inicio = agora;
      const r = canvas.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      try {
        // Escala da janela inteira, não da canvas: as "ilhas" ficam do tamanho das do app de design.
        window.TOPO.desenhar(ctx, w, h, (agora - inicio) / 1000 + 40, Math.max(window.innerWidth / 1920, window.innerHeight / 1088));
        canvas.classList.add('pronta');
      } catch {
        canvas.remove();
      }
    };
    requestAnimationFrame(quadro);
  }

  document.querySelectorAll('canvas.topografia').forEach(animar);
})();
