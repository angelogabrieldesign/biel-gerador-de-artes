/*
 * O relevo topográfico do app de design, copiado de app-design/src/core/pagina.js (TOPO_NUCLEO)
 * em 23/09/2026 — pedido dele: o gerador com o mesmo visual do app de design. Cópia, não
 * import: os apps não se conversam (regra dos apps do autor), nem por código compartilhado.
 */

var TOPO = (function () {
  // Permutação fixa: o mesmo relevo em toda abertura, e nada de Math.random numa conta
  // que os testes precisam repetir.
  var p = new Uint8Array(512);
  var s = 20260916, i, j, tmp;
  for (i = 0; i < 256; i++) p[i] = i;
  for (i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; j = s % (i + 1); tmp = p[i]; p[i] = p[j]; p[j] = tmp; }
  for (i = 0; i < 256; i++) p[i + 256] = p[i];

  function suave(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  // Gradientes diagonais: o Perlin 2D clássico.
  function grad(h, x, y) {
    switch (h & 3) { case 0: return x + y; case 1: return -x + y; case 2: return x - y; default: return -x - y; }
  }
  function perlin(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), X = xi & 255, Y = yi & 255;
    x -= xi; y -= yi;
    var u = suave(x), v = suave(y), a = p[X] + Y, b = p[X + 1] + Y;
    var l1 = grad(p[a], x, y) + u * (grad(p[b], x - 1, y) - grad(p[a], x, y));
    var l2 = grad(p[a + 1], x, y - 1) + u * (grad(p[b + 1], x - 1, y - 1) - grad(p[a + 1], x, y - 1));
    return l1 + v * (l2 - l1);
  }
  function relevo(x, y, t) {
    return perlin(x + t * 0.035, y - t * 0.02) + 0.18 * perlin(x * 1.9 - t * 0.05 + 31.7, y * 1.9 + t * 0.04 + 12.3);
  }

  // Marching squares. Cantos: sup-esq 8, sup-dir 4, inf-dir 2, inf-esq 1.
  // Arestas: 0 cima, 1 direita, 2 baixo, 3 esquerda. Os casos 5 e 10 são as selas: dois traços.
  var CASOS = [[], [3, 2], [2, 1], [3, 1], [0, 1], [3, 0, 2, 1], [0, 2], [0, 3], [0, 3], [0, 2], [0, 1, 3, 2], [0, 1], [3, 1], [2, 1], [3, 2], []];
  var NIVEIS = 12, MIN = -1, MAX = 1;

  // escala: 1 = quadro de 1920 do Figma. Uma "ilha" a cada ~620 px de Figma.
  function desenhar(ctx, w, h, t, escala) {
    var passo = Math.max(8, Math.round(w / 150));
    var cols = Math.ceil(w / passo) + 1, lins = Math.ceil(h / passo) + 1;
    var freq = 1 / (620 * escala);
    var v = new Float32Array(cols * lins), ci, cj;
    for (cj = 0; cj < lins; cj++) for (ci = 0; ci < cols; ci++) v[cj * cols + ci] = relevo(ci * passo * freq, cj * passo * freq, t);

    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    var segmentos = tracar(ctx, v, cols, lins, passo);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = Math.max(1.1, 3.2 * escala);
    ctx.lineCap = 'round';
    ctx.stroke();
    return segmentos;
  }

  // As curvas de nível de uma grade de valores. Separado de desenhar() para os testes
  // poderem montar à mão as células em sela, que um relevo de verdade quase nunca produz.
  function tracar(ctx, v, cols, lins, passo) {
    var segmentos = 0, d = (MAX - MIN) / NIVEIS, n, nivel, ci, cj;
    for (n = 0; n < NIVEIS; n++) {
      nivel = MIN + d * (n + 0.5);
      for (cj = 0; cj < lins - 1; cj++) {
        for (ci = 0; ci < cols - 1; ci++) {
          var a = v[cj * cols + ci], b = v[cj * cols + ci + 1], c = v[(cj + 1) * cols + ci + 1], e = v[(cj + 1) * cols + ci];
          var caso = (a > nivel ? 8 : 0) | (b > nivel ? 4 : 0) | (c > nivel ? 2 : 0) | (e > nivel ? 1 : 0);
          if (caso === 0 || caso === 15) continue;
          var x0 = ci * passo, y0 = cj * passo, arestas = CASOS[caso], k;
          for (k = 0; k < arestas.length; k += 2) {
            var p1 = ponto(arestas[k]), p2 = ponto(arestas[k + 1]);
            ctx.moveTo(p1[0], p1[1]);
            ctx.lineTo(p2[0], p2[1]);
            segmentos++;
          }
        }
      }
    }
    return segmentos;

    // A aresta só é pedida quando o nível a atravessa, então os dois cantos dela são
    // diferentes e a divisão nunca é por zero. Cada aresta interpola entre OS SEUS dois
    // cantos: em 16/09/2026 a esquerda usou os do topo e o relevo saiu cheio de rebarbas
    // e riscos retos — os testes de fechamento e das selas existem por causa disso.
    function ponto(aresta) {
      if (aresta === 0) return [x0 + passo * (nivel - a) / (b - a), y0];
      if (aresta === 1) return [x0 + passo, y0 + passo * (nivel - b) / (c - b)];
      if (aresta === 2) return [x0 + passo * (nivel - e) / (c - e), y0 + passo];
      return [x0, y0 + passo * (nivel - a) / (e - a)];
    }
  }

  return { perlin: perlin, relevo: relevo, desenhar: desenhar, tracar: tracar, NIVEIS: NIVEIS, MIN: MIN, MAX: MAX };
})();

window.TOPO = TOPO;
