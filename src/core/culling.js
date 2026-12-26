'use strict';

/**
 * Escolher fotos de uma pasta grande (15/10/2026, Story 8.11 — o culling do LightCraft,
 * `engine/src/cmd/cull.rs`): a pasta do Drive do médico tem dezenas de fotos, muitas da mesma
 * sequência (o fotógrafo dispara 5 iguais). Aqui se mede, na miniatura, a NITIDEZ de cada foto e
 * uma ASSINATURA pequena dela; fotos seguidas parecidas viram um grupo, e a mais nítida do grupo
 * é a "melhor". A tela mostra só a melhor de cada grupo ("+4 parecidas").
 *
 * Só conta com pixels: quem decodifica a imagem é o chamador (nativeImage no app), então isto
 * roda igual no Mac, no PC e no teste.
 */

/** Cinza 0–255 de um bitmap BGRA (o do nativeImage.toBitmap) ou RGBA. */
function cinza(bitmap, largura, altura, { ordem = 'bgra' } = {}) {
  const g = new Float32Array(largura * altura);
  const [r, b] = ordem === 'rgba' ? [0, 2] : [2, 0];
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * bitmap[p + r] + 0.587 * bitmap[p + 1] + 0.114 * bitmap[p + b];
  return g;
}

/**
 * Nitidez = variância do laplaciano (o borrado tem bordas fracas, a variância cai). Dividida pelo
 * contraste geral da foto, para uma foto escura e nítida não perder de uma clara e borrada.
 */
function nitidez(g, largura, altura) {
  let soma = 0, soma2 = 0, n = 0, media = 0, var0 = 0;
  for (let i = 0; i < g.length; i++) media += g[i];
  media /= g.length || 1;
  for (let i = 0; i < g.length; i++) var0 += (g[i] - media) ** 2;
  var0 /= g.length || 1;
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const i = y * largura + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - largura] - g[i + largura];
      soma += l; soma2 += l * l; n++;
    }
  }
  if (!n) return 0;
  const m = soma / n;
  const v = soma2 / n - m * m;
  return Math.round((v / Math.sqrt(var0 + 1)) * 100) / 100;
}

/** Assinatura: a foto em 16×16 tons de cinza, sem a média e com norma 1 (compara forma, não brilho). */
function assinatura(g, largura, altura, lado = 16) {
  const a = new Array(lado * lado).fill(0);
  const c = new Array(lado * lado).fill(0);
  for (let y = 0; y < altura; y++) {
    const ty = Math.min(lado - 1, Math.floor((y / altura) * lado));
    for (let x = 0; x < largura; x++) {
      const k = ty * lado + Math.min(lado - 1, Math.floor((x / largura) * lado));
      a[k] += g[y * largura + x];
      c[k]++;
    }
  }
  for (let k = 0; k < a.length; k++) a[k] /= c[k] || 1;
  const media = a.reduce((s, v) => s + v, 0) / a.length;
  let norma = 0;
  for (let k = 0; k < a.length; k++) { a[k] -= media; norma += a[k] * a[k]; }
  norma = Math.sqrt(norma) || 1;
  return a.map((v) => Math.round((v / norma) * 1e4) / 1e4);
}

function semelhanca(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function analisar(bitmap, largura, altura, opcoes) {
  const g = cinza(bitmap, largura, altura, opcoes);
  return { nitidez: nitidez(g, largura, altura), assinatura: assinatura(g, largura, altura) };
}

/**
 * Agrupa as fotos em sequência. Na ordem da pasta (por horário da foto quando há), uma foto entra
 * no grupo da anterior se for parecida (≥ `limiar`) e, quando as duas têm horário, tirada até
 * `janela` ms depois — como o LightCraft (10 s, 0,93). Devolve, por id: o grupo, quantas fotos
 * ele tem e se esta é a mais nítida dele.
 */
function agrupar(itens, { limiar = 0.93, janela = 10000 } = {}) {
  const tem = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const lista = [...itens].map((x, i) => ({ ...x, i })).sort((a, z) => (tem(a.quando) && tem(z.quando) ? a.quando - z.quando : a.i - z.i));
  const grupos = [];
  for (const x of lista) {
    const g = grupos[grupos.length - 1];
    const ultimo = g?.[g.length - 1];
    const perto = !ultimo || !tem(x.quando) || !tem(ultimo.quando) || Math.abs(x.quando - ultimo.quando) <= janela;
    if (ultimo && x.assinatura && ultimo.assinatura && perto && semelhanca(x.assinatura, ultimo.assinatura) >= limiar) g.push(x);
    else grupos.push([x]);
  }
  const saida = {};
  grupos.forEach((g, n) => {
    const melhor = g.reduce((a, z) => ((z.nitidez || 0) > (a.nitidez || 0) ? z : a));
    for (const x of g) saida[x.id] = { grupo: n, tamanho: g.length, melhor: x === melhor };
  });
  return saida;
}

module.exports = { cinza, nitidez, assinatura, semelhanca, analisar, agrupar };
