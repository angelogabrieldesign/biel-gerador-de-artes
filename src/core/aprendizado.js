'use strict';

/**
 * O que o app aprende com as capas que já saíram.
 *
 * 🔴 Pedido do autor em 15/09/2026: "conforme as capas daquele cliente for
 * saindo, a interface aprenda com o que foi feito, aprovada e gerada — assim
 * sempre vamos ter evolução e chegar em um ponto que as capas vão ser geradas
 * sozinhas".
 *
 * Aprender aqui NÃO é treinar modelo: é medir o que ele fez e repetir. Cada capa
 * gerada é uma amostra, e três coisas saem dela sem ninguém preencher formulário:
 *
 *   onde o ROSTO ficou      medido na imagem final, com o Vision
 *   qual MODELO foi usado   está na peça
 *   qual ORDEM dos textos   está na peça
 *
 * A capa APROVADA (enviada ao Drive, ciclo fechado no ClickUp) pesa mais que a
 * apenas gerada: gerar é tentativa, enviar é decisão. Quando não há aprovada
 * ainda, as geradas servem — é melhor partir do que ele fez ontem que do padrão
 * do modelo.
 *
 * A mediana e não a média: uma capa fora do padrão (teste, print errado) desloca
 * a média e não desloca a mediana. Com três amostras isso já importa.
 */

const fs = require('node:fs');
const base = require('./store/base.js');
const rosto = require('./rosto.js');

/** Peso por status: o que foi para o Drive vale mais que o que só foi gerado. */
const PESO = { publicada: 4, aprovada: 4, enviada: 4, em_qa: 2, gerada: 1 };

function mediana(nums) {
  if (!nums.length) return null;
  const o = [...nums].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

function maisComum(valores) {
  const conta = new Map();
  for (const v of valores) if (v != null) conta.set(v, (conta.get(v) || 0) + 1);
  let melhor = null;
  let maior = 0;
  for (const [v, n] of conta) if (n > maior) { melhor = v; maior = n; }
  return melhor;
}

/**
 * O alvo do rosto para um cliente, medido nas capas dele.
 *
 * Devolve onde o rosto costuma ficar (em % da capa), o tamanho que costuma ter, e
 * de quantas capas isso saiu — o número de amostras é o que permite dizer na tela
 * "aprendido de 3 capas" em vez de apresentar um palpite como se fosse regra.
 */
function alvoDoRosto(clienteId, { minimo = 2 } = {}) {
  const pecas = base.consultar(
    `SELECT id, arquivo_path, status FROM peca
      WHERE cliente_id = ? AND arquivo_path IS NOT NULL
      ORDER BY id DESC LIMIT 24`,
    clienteId,
  );

  const amostras = [];
  for (const p of pecas) {
    if (!p.arquivo_path || !fs.existsSync(p.arquivo_path)) continue;
    let achado;
    try {
      achado = rosto.comCache(p.arquivo_path);
    } catch {
      break; // detector indisponível: não insiste peça por peça
    }
    if (!achado) continue; // capa sem foto de gente não ensina nada sobre rosto
    amostras.push({ ...achado, peso: PESO[p.status] || 1, peca: p.id, status: p.status });
  }

  if (amostras.length < minimo) {
    return { temAlvo: false, amostras: amostras.length };
  }

  // O peso entra repetindo a amostra: com mediana, repetir é a forma correta de
  // dar peso (multiplicar valor não faz sentido numa mediana).
  const expandir = (campo) =>
    amostras.flatMap((a) => Array(a.peso).fill(a[campo]));

  return {
    temAlvo: true,
    amostras: amostras.length,
    aprovadas: amostras.filter((a) => a.peso >= 4).length,
    cx: Math.round(mediana(expandir('cx')) * 10) / 10,
    cy: Math.round(mediana(expandir('cy')) * 10) / 10,
    altura: Math.round(mediana(expandir('altura')) * 10) / 10,
    // A dispersão diz se existe régua ou se cada capa foi para um lado. Acima de
    // ~8% não há padrão para repetir, e a tela deve dizer isso em vez de fingir.
    dispersao: Math.round(
      Math.max(
        Math.max(...amostras.map((a) => a.cy)) - Math.min(...amostras.map((a) => a.cy)),
        Math.max(...amostras.map((a) => a.cx)) - Math.min(...amostras.map((a) => a.cx)),
      ) * 10,
    ) / 10,
    de: amostras.map((a) => a.peca),
  };
}

/**
 * O enquadramento que põe o rosto da foto no alvo.
 *
 * A conta, para o modelo de enquadramento do projeto (background cover +
 * background-position + transform scale ancorado na mesma posição):
 *
 *   s0 = max(W/w, H/h)              o que o `cover` faz
 *   Rw, Rh = w*s0, h*s0             tamanho renderizado
 *   fy = z*v*s0 + (Py/100)*(H - z*Rh)
 *
 * Isolando Py, com fy = alvo:
 *
 *   Py = 100 * (Ty - z*v*s0) / (H - z*Rh)
 *
 * O zoom vem do TAMANHO do rosto: para o rosto ocupar `alvo.altura`% da capa,
 *
 *   z = (alvo.altura/100 * H) / (rostoAltura/100 * h * s0)
 *
 * Quando a foto tem exatamente a proporção da capa, H - z*Rh dá zero em z=1: a
 * posição não tem para onde mover e o valor fica no meio, sem fingir precisão.
 */
function enquadrarPeloRosto(fotoPath, alvo, { largura: W = 1080, altura: H = 1920 } = {}) {
  const achado = rosto.comCache(fotoPath);
  if (!achado) return { ok: false, motivo: 'não achei rosto nesta foto' };
  if (!alvo?.temAlvo) return { ok: false, motivo: 'ainda não há capas suficientes para saber o alvo' };

  const w = achado.largura_px;
  const h = achado.altura_px;
  if (!w || !h) return { ok: false, motivo: 'não consegui ler as medidas da foto' };

  const s0 = Math.max(W / w, H / h);
  const Rw = w * s0;
  const Rh = h * s0;

  const rostoAlturaPx = (achado.altura / 100) * h;
  const zBruto = ((alvo.altura / 100) * H) / (rostoAlturaPx * s0);
  // Teto do zoom AUTOMÁTICO (15/10/2026): o rosto no alvo não pode deixar a foto "colada na tela". Fora
  // da capa de Reels (o card do carrossel e o estático), o alvo aprendido nas capas vale até 1,4×; na
  // capa, até 1,8×. Quem quiser mais perto aumenta à mão.
  const teto = H / W >= 1.6 ? 1.8 : 1.4;
  const z = Math.min(teto, Math.max(1, zBruto));

  const u = (achado.cx / 100) * w;
  const v = (achado.cy / 100) * h;
  const Tx = (alvo.cx / 100) * W;
  const Ty = (alvo.cy / 100) * H;

  const resolver = (T, ponto, caixa, renderizado) => {
    const denominador = caixa - z * renderizado;
    if (Math.abs(denominador) < 1) return { valor: 50, encostou: 'sem folga para mover' };
    const p = (100 * (T - z * ponto * s0)) / denominador;
    const dentro = Math.min(100, Math.max(0, Math.round(p * 10) / 10));
    // 🔴 Encostar no limite é o caso comum que o teste pegou em 15/09/2026: num
    // quadro em que a doutora está perto da borda de cima, pôr o rosto a 41,6% da
    // capa exigiria imagem que não existe acima dela. A posição vai até onde dá —
    // e isso tem que ser DITO, senão a tela promete o alvo e entrega 5% abaixo.
    return { valor: dentro, encostou: Math.abs(p - dentro) > 0.5 ? 'a foto acabou' : null };
  };

  const px = resolver(Tx, u, W, Rw);
  const py = resolver(Ty, v, H, Rh);

  return {
    ok: true,
    zoom: Math.round(z * 1000) / 1000,
    x: px.valor,
    y: py.valor,
    // Quando o alvo não é alcançável, quem está olhando precisa saber: ou o rosto
    // é pequeno demais para o zoom chegar, ou a foto não tem imagem sobrando do
    // lado certo. Nos dois casos o enquadramento chega o mais perto que dá.
    limitado:
      zBruto > 3
        ? 'o rosto é pequeno demais na foto'
        : zBruto < 1
          ? 'o rosto já é maior que o alvo'
          : py.encostou || px.encostou
            ? 'a foto não tem imagem sobrando para chegar no alvo'
            : null,
    alvo,
  };
}

/** O modelo e a ordem de texto que o cliente mais usa — o resto do "quase pronto". */
function preferencias(clienteId) {
  const pecas = base.consultar(
    `SELECT p.status, t.codigo FROM peca p JOIN template t ON t.id = p.template_id
      WHERE p.cliente_id = ? ORDER BY p.id DESC LIMIT 24`,
    clienteId,
  );
  if (!pecas.length) return { modelo: null, amostras: 0 };

  // Aprovada manda: se alguma capa foi para o Drive, o modelo dela é o padrão.
  const aprovadas = pecas.filter((p) => (PESO[p.status] || 1) >= 4);
  const universo = aprovadas.length ? aprovadas : pecas;
  const modelo = maisComum(universo.map((p) => p.codigo));
  return {
    modelo,
    amostras: universo.length,
    // quantas dessas peças usaram o modelo (Story 9.1a, 20/10/2026): o lote diz "4 de 6 peças"
    vezes: universo.filter((p) => p.codigo === modelo).length,
    porAprovadas: aprovadas.length > 0,
    // O da peça mais recente: o estúdio não troca sozinho para ele (Story 1.7).
    ultimo: pecas[0].codigo,
  };
}

module.exports = { alvoDoRosto, enquadrarPeloRosto, preferencias, mediana };
