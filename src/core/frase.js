'use strict';

/**
 * Divide a frase da demanda entre os campos do modelo.
 *
 * A copy escreve uma frase só — "MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR
 * PÃO" — e o Modelo 01 tem dois campos: a linha comum e o destaque na faixa.
 * Sem dividir, alguém tem que cortar à mão em toda demanda.
 *
 * A regra sai das capas de exemplo do Dr. Exemplo: a frase é uma VIRADA, e o destaque
 * carrega o fim dela.
 *
 *     A massa que descansava virou  |  o pão que faltava
 *     ↑ o que era                     ↑ o que ficou
 *
 * Então o corte procura a dobradiça da frase — a conjunção ou a pontuação que
 * separa as duas metades —, e o que vem DEPOIS vai para o destaque.
 *
 * 🔴 É sugestão. A frase da copy nem sempre tem virada, e nesse caso o corte
 * cai no lugar geometricamente razoável e não no semanticamente certo. Quem
 * ajusta é o designer, com o texto na frente — que é mais rápido que acertar a
 * heurística para todo caso.
 */

/**
 * Palavras onde a frase costuma dobrar, das mais fortes para as mais fracas.
 * "virou" e "vira" estão aqui porque são a virada literal nas capas de resultado.
 */
const DOBRADICAS = [
  ['virou', 'vira', 'virando'],
  ['não significa', 'não é', 'nunca foi', 'não quer dizer'],
  ['mas', 'porém', 'e sim', 'ou'],
  ['que', 'para', 'quando', 'porque', 'se'],
];

/**
 * A partir de quantos caracteres o campo é um BLOCO de texto corrido, e não uma linha de título.
 * Os campos de linha dos modelos vão até 60 (headline do card); o bloco do carrossel tem 180.
 */
const LIMITE_DE_BLOCO = 100;

function normalizar(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

/** Onde a frase dobra: devolve o índice da palavra que começa a segunda metade. */
function acharDobradica(palavras) {
  const minusculas = palavras.map((p) => p.toLowerCase().replace(/[.,;:!?]/g, ''));

  for (const grupo of DOBRADICAS) {
    for (const marca of grupo) {
      const partes = marca.split(' ');
      for (let i = 1; i < palavras.length - 1; i++) {
        const casou = partes.every((p, j) => minusculas[i + j] === p);
        if (!casou) continue;
        // A dobradiça fica NA segunda metade quando é conjunção ("mas", "que"),
        // e na primeira quando é verbo ("virou") — "virou" fecha o que era.
        const verbo = /^vir/.test(partes[0]);
        const corte = verbo ? i + partes.length : i;
        // Corte que deixa um lado quase vazio não é dobradiça, é acidente.
        if (corte >= 2 && corte <= palavras.length - 2) return corte;
      }
    }
  }
  return -1;
}

/** Pontuação forte também divide, e manda mais que conjunção. */
function acharPontuacao(texto) {
  const m = /[,;:]|\s[—–-]\s/.exec(texto);
  if (!m) return -1;
  const antes = texto.slice(0, m.index).trim();
  const depois = texto.slice(m.index + m[0].length).trim();
  if (antes.split(' ').length < 2 || depois.split(' ').length < 2) return -1;
  return m.index + m[0].length;
}

/**
 * Sugere o conteúdo de cada campo de texto do modelo.
 *
 * `campos` são os slots do modelo, na ordem em que aparecem na arte, cada um com
 * `slot` e `max_caracteres`. Devolve um objeto slot → texto.
 *
 * Com um campo só, a frase inteira vai nele (quebrada em linhas se preciso).
 * Com dois, procura a dobradiça. O destaque recebe o FIM.
 */
/**
 * Os BLOCOS da copy de um card (15/10/2026, pedido dele: "a distribuição de texto seja mais inteligente!
 * ver que tem dois textos, e já distribui para o próximo bloco de texto"). Na ordem: separados por linha
 * em branco; senão, por quebra de linha; senão, numa linha só, pelo fim da PRIMEIRA frase quando ela tem
 * cara de título (até 90 letras, o resto com pelo menos 20) — "Pão de fermentação tem hora certa? Depende…".
 */
/** Começa um texto novo: maiúscula, número, aspas ou emoji — não a continuação da frase. */
function comecaNovoTexto(t) {
  return /^[\s"“'(]*[A-ZÀ-Ú0-9\p{Extended_Pictographic}]/u.test(String(t || ''));
}
/** Dois blocos que são de fato dois textos: o 1º termina em pontuação, o 2º começa um texto novo, e não é
 * um título em caixa alta quebrado em duas linhas ("PÃO DE" / "FERMENTO NATURAL"). */
function saoDoisTextos(a, b) {
  const caixaAlta = (t) => /[A-ZÀ-Ú]/.test(t) && t === t.toUpperCase();
  if (caixaAlta(a) && caixaAlta(b)) return false;
  return /[.!?:…)"”]$/.test(String(a || '').trim()) && comecaNovoTexto(b);
}

function blocosDaCopy(texto, { juntarContinuacao = false } = {}) {
  const bruto = String(texto || '').replace(/\r/g, '').trim();
  if (!bruto) return [];
  const limpa = (t) => t.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
  const porVazio = bruto.split(/\n\s*\n/).map(limpa).filter(Boolean);
  if (porVazio.length > 1) return porVazio;
  let porLinha = bruto.split('\n').map(limpa).filter(Boolean);
  // linha que começa com minúscula é a MESMA frase quebrada ("Antes de abrir a / fornada,"), não outro texto
  if (juntarContinuacao) porLinha = porLinha.reduce((acc, l) => { if (acc.length && /^[a-zà-ú(,]/.test(l)) acc[acc.length - 1] += ` ${l}`; else acc.push(l); return acc; }, []);
  if (porLinha.length > 1) return porLinha;
  const uma = porLinha[0] || '';
  const m = /^(.{8,90}?[.!?:…])\s+(\S.{19,})$/s.exec(uma);
  // "Dr.", "Dra.", "vs." não são fim de frase; e o 2º bloco começa com maiúscula (minúscula é a mesma frase)
  if (m && !/\b(Dr|Dra|Sr|Sra|etc|vs)\.$/i.test(m[1]) && comecaNovoTexto(m[2])) return [m[1].trim(), m[2].trim()];
  return [uma];
}

function dividir(texto, campos) {
  // O briefing no padrão (06/12/2026): o card chega com os rótulos (TÍTULO:, DESTAQUE:, TEXTO:, CTA:) e
  // cada um vai para o seu campo — nada de procurar a dobradiça da frase.
  const padrao = require('./briefing-padrao.js');
  if (padrao.ehTextoDeCard(texto)) return padrao.paraCampos(padrao.lerCard(texto), campos);
  const frase = normalizar(texto);
  const uteis = (campos || []).filter((c) => c.tipo === 'texto' && !c.slot.startsWith('autor_'));
  if (!frase || !uteis.length) return {};

  // Modelo com títulos e textos de apoio adicionados (o do Figma, 28/09/2026): o card da copy vem
  // em linhas, e cada linha vai para um campo na ordem de LEITURA da arte (de cima para baixo) —
  // na capa da Dra. Exemplo, "Antes de abrir a" / "fornada," / "eu escolho…". O que sobrar vai
  // para o último; uma linha só vai para o título. Só nesses modelos: os de antes não mudam.
  const adicionados = uteis.filter((c) => /^(titulo|apoio)_\d+$/.test(c.slot));
  if (adicionados.length > 1 && adicionados.length === uteis.length) {
    // uma linha por campo, como sempre; numa linha só, a 1ª frase com cara de título vai para o título
    const linhas = blocosDaCopy(texto);
    const titulo = adicionados.find((c) => c.slot.startsWith('titulo_')) || adicionados[0];
    if (linhas.length <= 1) return { [titulo.slot]: linhas[0] || frase };
    const emOrdem = [...adicionados].sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
    const r = {};
    emOrdem.forEach((c, i) => {
      const parte = i === emOrdem.length - 1 ? linhas.slice(i) : linhas.slice(i, i + 1);
      if (parte.length) r[c.slot] = parte.join('\n');
    });
    return r;
  }

  const principal = uteis.find((c) => c.obrigatorio) || uteis[0];
  const destaque = uteis.find((c) => c.slot === 'destaque' && c !== principal);

  // Campo de BLOCO — texto corrido que o CSS quebra, como o do carrossel (180 caracteres).
  // Achado em 24/09/2026 no carrossel do Dr. Exemplo Cinco: a quebra por caractere, feita para
  // LINHA de título, cortava o parágrafo no meio ("mais lenta, / mais chance"), e o normalizar
  // apagava os parágrafos que a copy escreveu. Aqui os parágrafos ficam e nada se acrescenta.
  if (!destaque && (principal.max_caracteres || 0) >= LIMITE_DE_BLOCO) {
    const paragrafos = String(texto || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    // 15/10/2026: com dois textos na copy e outro campo de texto no layout (o "apoio" — nunca a
    // assinatura do rodapé), o segundo vai para ele, se couber; senão, tudo fica no bloco, como antes.
    const proximo = uteis.find((c) => c !== principal && !/assinatura|rodape|autor/i.test(c.slot));
    const blocos = blocosDaCopy(texto, { juntarContinuacao: true });
    if (proximo && blocos.length > 1 && saoDoisTextos(blocos[0], blocos[1])) {
      const resto = blocos.slice(1).join(' ');
      // cabe = o total até o limite do campo (o `cabe` mede linha a linha e deixaria um parágrafo inteiro)
      if (resto.length <= (proximo.max_caracteres || Infinity)) return { [principal.slot]: blocos[0], [proximo.slot]: resto };
    }
    return { [principal.slot]: paragrafos.join('\n') };
  }

  // Um campo só: a frase inteira, quebrada em linhas que caibam.
  if (!destaque) {
    return { [principal.slot]: quebrarEmLinhas(frase, principal.max_caracteres) };
  }

  // O destaque é curto e é o fim da frase; a headline recebe o começo.
  const palavras = frase.split(' ');
  let corte = acharPontuacao(frase);
  if (corte > 0) {
    const antes = frase.slice(0, corte).replace(/[,;:\s—–-]+$/, '').trim();
    const depois = frase.slice(corte).trim();
    if (cabe(antes, principal) && cabe(depois, destaque)) {
      return {
        [principal.slot]: quebrarEmLinhas(antes, principal.max_caracteres),
        [destaque.slot]: depois,
      };
    }
  }

  const iDobra = acharDobradica(palavras);
  if (iDobra > 0) {
    const antes = palavras.slice(0, iDobra).join(' ');
    const depois = palavras.slice(iDobra).join(' ');
    if (cabe(antes, principal) && cabe(depois, destaque)) {
      return {
        [principal.slot]: quebrarEmLinhas(antes, principal.max_caracteres),
        [destaque.slot]: depois,
      };
    }
  }

  // Sem dobradiça que caiba: corta pelo tamanho, de trás para frente, enchendo o
  // destaque até o limite dele. O fim da frase é o que deve aparecer na faixa.
  const limite = destaque.max_caracteres || 24;
  let fim = [];
  for (let i = palavras.length - 1; i >= 1; i--) {
    const tentativa = [palavras[i], ...fim];
    if (tentativa.join(' ').length > limite) break;
    fim = tentativa;
  }
  const comeco = palavras.slice(0, palavras.length - fim.length).join(' ');

  return {
    [principal.slot]: quebrarEmLinhas(comeco, principal.max_caracteres),
    [destaque.slot]: fim.join(' '),
  };
}

function cabe(texto, campo) {
  const limite = campo.max_caracteres;
  if (!limite) return true;
  // Slot de uma linha (o destaque é `nowrap` no CSS) tem que caber INTEIRO.
  // Testar com quebra dizia que "NÃO SIGNIFICA MELHOR PÃO" cabia em 24 —
  // porque partido em duas linhas cabe —, e a faixa estourava.
  if (campo.uma_linha) return texto.length <= limite;
  return maiorLinha(quebrarEmLinhas(texto, limite)) <= limite;
}

function maiorLinha(texto) {
  return String(texto)
    .split('\n')
    .reduce((a, l) => Math.max(a, l.length), 0);
}

/**
 * Quebra em linhas que caibam no limite, sem cortar palavra — e EQUILIBRADAS.
 *
 * Decisão dele em 24/09/2026 ("Equilibrar as linhas"). A quebra gulosa enchia a primeira linha
 * até o limite: no Modelo 02 (40 caracteres) "A massa que descansava virou o pão que faltava"
 * virava "…virou o pão que" + "faltava", a faixa não comportava 40 no corpo do modelo, quebrava
 * de novo e "faltava" ficava sozinha embaixo. Agora usa o MESMO número de linhas da gulosa e
 * escolhe os cortes que deixam a linha mais longa o mais curta possível.
 *
 * Mas equilíbrio não manda sozinho: entre divisões QUASE tão equilibradas quanto a melhor (folga
 * de 20% do limite), vence a que corta na virada da frase — a dobradiça ou a pontuação. Pela conta
 * pura, "A massa que descansava / virou o pão que faltava" (21/25) ganharia de "A massa que
 * sobrava virou / o pão que faltava" (27/19); ele aprovou a segunda, que é como as capas de exemplo do
 * Dr. Exemplo leem ("virou" fecha o que era — ver DOBRADICAS).
 *
 * Duas linhas curtas leem melhor que uma longa encolhida pelo auto-ajuste.
 */
function quebrarEmLinhas(texto, limite) {
  const frase = normalizar(texto);
  if (!limite || frase.length <= limite) return frase;

  const palavras = frase.split(' ');
  const gulosa = quebraGulosa(palavras, limite);
  if (gulosa.length < 2) return gulosa.join('\n');

  // Onde cortar faz sentido: o começo da segunda metade (dobradiça) e depois de pontuação forte.
  const cortesBons = new Set();
  const dobra = acharDobradica(palavras);
  if (dobra > 0) cortesBons.add(dobra);
  palavras.forEach((p, i) => {
    if (i < palavras.length - 1 && /[,;:.!?]$/.test(p)) cortesBons.add(i + 1);
    if (/^[—–-]$/.test(p) && i > 0) cortesBons.add(i);
  });

  // Frase de capa tem ~5 a 20 palavras: testar todos os cortes é instantâneo e não erra.
  const n = gulosa.length;
  // 🔴 Texto longo NÃO passa pela busca de todos os cortes (08/10/2026, revisão de QA): ela cresce
  // exponencialmente — 36 palavras levavam 3,6 s, 72 levavam 5 s e subindo — e roda no processo
  // principal: abrir uma demanda de estático com texto comprido congelava o app. Acima de 18
  // palavras, a mesma ideia (a linha mais longa o mais curta possível, cortando na virada quando
  // dá) sai por programação dinâmica, em tempo que nem se mede.
  if (palavras.length > 18) return quebraLonga(palavras, limite, n, cortesBons);
  const candidatas = [];
  const cabeNaLinha = (l) => l.length <= limite || !l.includes(' '); // palavra maior que o limite vai sozinha, como antes
  const buscar = (inicio, resto, linhas, cortes) => {
    if (resto === 1) {
      const ultima = palavras.slice(inicio).join(' ');
      if (!ultima || !cabeNaLinha(ultima)) return;
      const todas = [...linhas, ultima];
      const tam = todas.map((l) => l.length);
      candidatas.push({
        todas,
        maior: Math.max(...tam),
        menor: Math.min(...tam),
        viradas: cortes.filter((c) => cortesBons.has(c)).length,
      });
      return;
    }
    for (let fim = inicio + 1; fim <= palavras.length - (resto - 1); fim++) {
      const linha = palavras.slice(inicio, fim).join(' ');
      if (!cabeNaLinha(linha)) break;
      buscar(fim, resto - 1, [...linhas, linha], [...cortes, fim]);
    }
  };
  buscar(0, n, [], []);
  if (!candidatas.length) return gulosa.join('\n');

  const maisEquilibrada = Math.min(...candidatas.map((c) => c.maior));
  const folga = Math.max(4, Math.round(limite * 0.2));
  const melhor = candidatas
    .filter((c) => c.maior <= maisEquilibrada + folga)
    // mais cortes na virada; depois a linha longa mais curta; depois a curta menos curta
    .sort((a, b) => b.viradas - a.viradas || a.maior - b.maior || b.menor - a.menor)[0];
  return melhor.todas.join('\n');
}

/**
 * A quebra equilibrada para texto longo: `n` linhas, a mais longa o mais curta possível; entre os
 * cortes que ficam dentro da folga (a mesma da busca completa), prefere o que cai na virada.
 */
function quebraLonga(palavras, limite, n, cortesBons) {
  const N = palavras.length;
  // tamanho da linha palavras[i..f): soma + espaços
  const acum = [0];
  for (const p of palavras) acum.push(acum[acum.length - 1] + p.length);
  const tam = (i, f) => acum[f] - acum[i] + (f - i - 1);
  const cabe = (i, f) => tam(i, f) <= limite || f - i === 1; // palavra maior que o limite vai sozinha
  // melhor[k][i]: a menor "linha mais longa" possível dividindo palavras[i..N) em k linhas
  const INF = Infinity;
  const melhor = Array.from({ length: n + 1 }, () => new Array(N + 1).fill(INF));
  melhor[0][N] = 0;
  for (let k = 1; k <= n; k++) {
    for (let i = N - k; i >= 0; i--) {
      for (let f = i + 1; f <= N - (k - 1); f++) {
        if (!cabe(i, f)) break;
        const resto = melhor[k - 1][f];
        if (resto === INF) continue;
        const v = Math.max(tam(i, f), resto);
        if (v < melhor[k][i]) melhor[k][i] = v;
      }
    }
  }
  if (melhor[n][0] === INF) return quebraGulosa(palavras, limite).join('\n');
  const teto = melhor[n][0] + Math.max(4, Math.round(limite * 0.2));
  const linhas = [];
  let i = 0;
  for (let k = n; k >= 1; k--) {
    let escolhido = null;
    let valor = INF;
    for (let f = i + 1; f <= N - (k - 1); f++) {
      if (!cabe(i, f)) break;
      const v = Math.max(tam(i, f), melhor[k - 1][f]);
      if (v > teto) continue;
      // dentro da folga: o corte na virada ganha; sem virada, o mais equilibrado
      const naVirada = cortesBons.has(f) && k > 1;
      if (escolhido === null || (naVirada && !escolhido.naVirada) || (naVirada === escolhido.naVirada && v < valor)) {
        escolhido = { f, naVirada };
        valor = v;
      }
    }
    if (!escolhido) return quebraGulosa(palavras, limite).join('\n');
    linhas.push(palavras.slice(i, escolhido.f).join(' '));
    i = escolhido.f;
  }
  return linhas.join('\n');
}

/** A quebra de antes (enche cada linha até o limite): só dá o NÚMERO de linhas necessário. */
function quebraGulosa(palavras, limite) {
  const linhas = [];
  let atual = '';
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (tentativa.length > limite && atual) {
      linhas.push(atual);
      atual = palavra;
    } else {
      atual = tentativa;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

module.exports = { blocosDaCopy, saoDoisTextos, dividir, quebrarEmLinhas, acharDobradica, maiorLinha };
