'use strict';

/**
 * Dividir a foto do antes e depois em duas (29/09/2026). Relato dele no layout do Figma com foto
 * em cima e embaixo: "na imagem do material do drive, já tem a foto em cima e embaixo" — cada
 * arquivo do material é o comparativo pronto (antes em cima, depois embaixo, com um filete entre
 * eles). O layout tem dois recortes; aqui a imagem vira as duas metades, cortadas NA divisória.
 *
 * Função pura sobre os pixels (BGRA ou RGBA, 4 bytes por pixel): quem lê e grava a imagem é a
 * tela (Electron, nativeImage). Assim o corte se testa sem imagem de cliente nenhuma.
 */

/** Luminância média e dispersão de uma linha — o filete é uma linha quase lisa. */
function linha(pixels, largura, y) {
  let soma = 0;
  let soma2 = 0;
  const passo = Math.max(1, Math.floor(largura / 400)); // amostra: 400 pontos bastam
  let n = 0;
  for (let x = 0; x < largura; x += passo) {
    const i = (y * largura + x) * 4;
    const l = 0.299 * pixels[i + 2] + 0.587 * pixels[i + 1] + 0.114 * pixels[i]; // BGRA; em RGBA dá quase o mesmo
    soma += l;
    soma2 += l * l;
    n++;
  }
  const media = soma / n;
  return { media, desvio: Math.sqrt(Math.max(0, soma2 / n - media * media)) };
}

/**
 * Onde cortar: `{ corteCima, corteBaixo, achouDivisoria }`. A metade de cima vai de 0 a
 * `corteCima`; a de baixo, de `corteBaixo` ao fim (o filete fica de fora das duas).
 *
 * Procura na faixa de 35% a 65% da altura a linha mais lisa; é divisória se for BEM mais lisa que a
 * foto em volta (desvio < 6, numa escala de 0 a 255). Sem divisória clara, o meio exato — o
 * comparativo sem filete (duas fotos coladas) corta certo assim também.
 */
function acharCorte(pixels, largura, altura) {
  const de = Math.floor(altura * 0.35);
  const ate = Math.ceil(altura * 0.65);
  let melhor = null;
  for (let y = de; y < ate; y++) {
    const l = linha(pixels, largura, y);
    if (!melhor || l.desvio < melhor.desvio) melhor = { y, ...l };
  }
  const LISA = 6;
  if (!melhor || melhor.desvio >= LISA) {
    const meio = Math.round(altura / 2);
    return { corteCima: meio, corteBaixo: meio, achouDivisoria: false };
  }
  // o filete tem espessura: estende enquanto a linha continua lisa e da mesma cor
  const parecida = (y) => {
    const l = linha(pixels, largura, y);
    return l.desvio < LISA && Math.abs(l.media - melhor.media) < 12;
  };
  let cima = melhor.y;
  let baixo = melhor.y;
  while (cima - 1 >= de - 40 && cima - 1 > 0 && parecida(cima - 1)) cima--;
  while (baixo + 1 <= ate + 40 && baixo + 1 < altura - 1 && parecida(baixo + 1)) baixo++;
  return { corteCima: cima, corteBaixo: baixo + 1, achouDivisoria: true };
}

module.exports = { acharCorte };
