'use strict';

/**
 * De tokens + template + conteúdo para um PNG.
 *
 * O render acontece num navegador de verdade (Playwright/Chromium) por um motivo só:
 * é a única forma de a tipografia sair EXATA. Qualquer caminho sem navegador (canvas,
 * SVG montado à mão) reimplementa quebra de linha, kerning e fallback de fonte — e é
 * justamente aí que "replicável" vira "parecido".
 *
 * O navegador, porém, tem um defeito perigoso para este projeto: quando a fonte falta,
 * ele troca por outra EM SILÊNCIO. A arte sai com a tipografia errada e ninguém é
 * avisado. Por isso a fonte vai embutida em base64 (não por nome, não por caminho) e o
 * `medir()` confere depois, na página viva, se a família pedida foi mesmo aplicada.
 */

const fs = require('node:fs');
const path = require('node:path');
const base = require('./store/base.js');

/** Tokens do cliente como { grupo: { chave: valor } }. */
function tokensDoCliente(clienteId) {
  const linhas = base.consultar(
    'SELECT grupo, chave, valor FROM marca_token WHERE cliente_id = ?',
    clienteId,
  );
  const fora = {};
  for (const l of linhas) {
    (fora[l.grupo] ||= {})[l.chave] = l.valor;
  }
  return fora;
}

/**
 * Todo token vira uma variável CSS de mesmo nome. Sem tradução, sem mapa de nomes:
 * o que está na base é o que o template enxerga, e quando algo sai errado a busca é
 * uma só — `--accent` no template, `accent` na base.
 */
// estilos de texto e receitas da marca (Story 8.15) são do estúdio, JSON: nunca viram variável da arte;
// nem os itens da biblioteca da marca (Story 8.32, 20/10/2026) — só saem na arte quando inseridos num card
const GRUPOS_FORA_DA_ARTE = new Set(['drive', 'perfil', 'funcionario', 'estilos', 'receitas', 'biblioteca', 'modelosDeCard']);
function variaveisCss(tokens) {
  const linhas = [];
  for (const [grupo, pares] of Object.entries(tokens)) {
    // o que é do cadastro e não da arte nunca vira CSS: os links das fotos no Drive (30/09/2026), o
    // dados de versões anteriores que não são da arte (01/10/2026)
    if (GRUPOS_FORA_DA_ARTE.has(grupo)) continue;
    for (const [chave, valor] of Object.entries(pares)) {
      const numero = /^\d+$/.test(valor);
      linhas.push(`  --${chave}: ${numero ? `${valor}px` : valor};`);
    }
  }
  return linhas.join('\n');
}

/**
 * Fontes embutidas em base64.
 *
 * Não é frescura: caminho `file://` depende de permissão e de onde o processo roda, e
 * nome de família depende da fonte estar instalada na máquina que renderiza. Base64
 * viaja com o HTML e falha alto (fonte ausente = erro aqui) em vez de falhar silencioso
 * (fonte trocada na imagem).
 */
function fontesEmbutidas(clienteId, { pesos, fixas = [] } = {}) {
  const papeis = base.consultar(
    `SELECT cf.papel, f.familia
       FROM cliente_fonte cf JOIN fonte f ON f.id = cf.fonte_id
      WHERE cf.cliente_id = ?`,
    clienteId,
  );

  const familias = {};
  for (const p of papeis) familias[p.papel] = p.familia;

  // Embutir TODOS os pesos das famílias da marca, não só o peso amarrado ao
  // papel. O modelo do Dr. Exemplo usa Aeonik Regular na linha comum e Bold em
  // outras peças: com só um peso embutido, o navegador engrossa a romana por
  // conta própria e a linha sai bold onde devia ser regular.
  // As famílias FIXAS dos textos do modelo (do Figma, 29/09/2026) entram também: todos os pesos
  // que a máquina tem delas, que é o que o texto pode pedir.
  const nomes = [...new Set([...Object.values(familias), ...fixas])];
  const fixasSet = new Set(fixas);
  const fontes = nomes.length
    ? base.consultar(
        `SELECT familia, peso, estilo, arquivo_path, entrega, licenca, licenca_nota FROM fonte
          WHERE familia IN (${nomes.map(() => '?').join(',')})
          ORDER BY familia, peso, estilo`,
        ...nomes,
      )
    : [];

  const faces = [];
  const avisos = [];

  // Peso EXTRA (baixado do Google para a escolha de peso, 25/09/2026) só entra na peça que o
  // pediu. Embutido sempre, cada prévia e cada card do carrossel levariam ~3 MB a mais de fonte
  // — e o nome do autor, que pede 600 e caía no 700, mudaria de peso sem ninguém pedir.
  const pedidos = new Set(Object.values(pesos || {}).map(Number));
  for (const f of fontes) {
    if (f.licenca_nota === 'extra' && !pedidos.has(Number(f.peso)) && !fixasSet.has(f.familia)) continue;

    if (f.entrega === 'ausente') {
      avisos.push(`fonte ${f.familia} ${f.peso} não está na máquina`);
      continue;
    }
    if (f.entrega === 'google') {
      // Google Fonts não precisa de arquivo local, mas precisa de rede no render.
      faces.push(
        `@import url('https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.familia)}:ital,wght@0,${f.peso};1,${f.peso}&display=block');`,
      );
      continue;
    }

    if (!f.arquivo_path) {
      avisos.push(`fonte ${f.familia} ${f.peso} está marcada como local mas sem arquivo`);
      continue;
    }
    const arquivo = f.arquivo_path.replace(/^~/, require('node:os').homedir());
    if (!fs.existsSync(arquivo)) {
      avisos.push(`arquivo da fonte ${f.familia} sumiu: ${arquivo}`);
      continue;
    }

    const ext = path.extname(arquivo).toLowerCase();
    // woff/woff2 também (29/09/2026: fonte adicionada pelo arquivo em Ajustes)
    const tipo = { '.otf': 'opentype', '.woff': 'woff', '.woff2': 'woff2' }[ext] || 'truetype';
    const b64 = fs.readFileSync(arquivo).toString('base64');
    faces.push(
      // font-style no @font-face é obrigatório: sem ele o navegador acha que só
      // existe a romana e INCLINA a romana para fazer itálico, produzindo letras
      // que a fonte não tem. Com a face declarada, ele usa o arquivo certo.
      `@font-face { font-family: '${f.familia}'; font-weight: ${f.peso}; ` +
        `font-style: ${f.estilo || 'normal'}; ` +
        `src: url(data:font/${{ opentype: 'otf', woff: 'woff', woff2: 'woff2' }[tipo] || 'ttf'};base64,${b64}) format('${tipo}'); ` +
        `font-display: block; }`,
    );
  }

  return { css: faces.join('\n'), familias, avisos };
}

/**
 * Escolhe o corpo da headline dentro do intervalo que o cliente usa.
 *
 * Texto curto merece o tamanho máximo; texto longo desce até o mínimo. Abaixo do mínimo
 * não desce: encolher a fonte até caber descaracteriza a marca, e nessa hora o certo é
 * reprovar a peça e pedir uma copy mais curta — que é o que o QA faz.
 */
function corpoHeadline(texto, tokens) {
  const tipo = tokens.tipografia || {};
  const max = parseInt(tipo.headline_size_max || tipo.headline_size_range?.match(/(\d+)px\s*$/)?.[1] || '74', 10);
  const min = parseInt(tipo.headline_size_min || tipo.headline_size_range?.match(/^(\d+)/)?.[1] || '62', 10);
  const n = (texto || '').length;
  if (n <= 28) return max;
  if (n >= 64) return min;
  const fracao = (n - 28) / (64 - 28);
  return Math.round(max - fracao * (max - min));
}

/**
 * O acabamento, uma vez só, para todos os modelos.
 *
 * Estava escrito dentro do modelo do Dr. Exemplo, então a chave não fazia nada
 * nos outros clientes — o botão existia e o efeito não. Aqui ele vale para
 * qualquer template que use as classes padrão (`.autor`, `.logo`), e modelo novo
 * já nasce com acabamento sem ninguém copiar CSS.
 *
 * Os valores vêm do frame do Dr. Exemplo (background blur 50.2 no card, layer
 * blur 138.9 na elipse atrás do logo) e podem ser sobrepostos por token do
 * cliente — a marca de um pode pedir vidro mais forte que a de outro.
 */
const ACABAMENTO = `
/* 🔴 Logo no lugar da foto do card.
   O card é desenhado para retrato (círculo de 72px, com cover). Logo horizontal
   dentro disso mostra só a tira do meio — foi o defeito relatado em 15/09/2026.
   Com a proporção do arquivo na variável --logo-card-proporcao, a caixa acompanha a
   logo, sem recorte e sem máscara: contain garante que nada seja cortado. */
body.card-logo .autor .pfp {
  border-radius: 0;
  background-size: contain;
  background-repeat: no-repeat;
  background-color: transparent;
  height: 72px;
  width: calc(72px * var(--logo-card-proporcao, 3));
}
/* 🔴 Com a logo, o card é SÓ a logo.
   Relatado pelo autor em 15/09/2026: escolhendo a logo, o card mostrava a logo
   "PADARIA AURORA" e, ao lado, "padaria.exemplo @padaria_exemplo" — a mesma
   informação duas vezes, uma em tipografia de marca e outra em texto. A regra que
   ele pediu é literal: "se a pessoa escolher logo, só deixe a logo". */
body.card-logo .autor .quem { display: none; }
body.card-logo .autor { gap: 0; }

/* Vidro fosco no card do autor. Só aparece com a chave ligada. */
body.com-efeitos .autor {
  padding: 14px 30px 14px 16px;
  border-radius: 999px;
  background: color-mix(in srgb, #000 var(--vidro_fundo, 18%), transparent);
  backdrop-filter: blur(var(--vidro_desfoque, 50px));
  -webkit-backdrop-filter: blur(var(--vidro_desfoque, 50px));
}
/* Brilho atrás da assinatura, como pseudo-elemento: assim não depende de o
   template ter uma div extra para isso. */
body.com-efeitos .logo { position: relative; }
body.com-efeitos .logo::before {
  content: '';
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: 592px; height: 167px; border-radius: 50%;
  background: color-mix(in srgb, #000 55%, transparent);
  filter: blur(var(--brilho_logo, 138.9px));
  z-index: -1;
}
`;

/**
 * Ajuste sem edição ao vivo — para a prévia pequena da folha de modelo.
 *
 * Sem isto aquela prévia mostrava o texto estourando a faixa e o bloco na posição
 * provisória do CSS: quem escolhia "em cima" via o texto no meio. São as MESMAS
 * funções do PNG, e é isso que faz a prévia pequena valer como prévia.
 */
const ajusteSozinho = () => `<script>
  (async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    (${AJUSTAR})();
    (${ANCORAR})();
  })();
<\/script>`;

/**
 * As variáveis do enquadramento da foto, só as que foram pedidas.
 *
 * Zoom abaixo de 1 deixaria borda vazia (o `cover` já é o mínimo que preenche),
 * então o piso é 1. O teto de 3 é o ponto em que uma foto de 1080px de largura
 * começa a mostrar pixel na capa de 1080 — acima disso o ganho é ilusório.
 */
/** As fotos com zoom abaixo de 1 e fundo desfocado (1 = a de fundo/1º recorte; 2… = as extras). */
function fotosAfastadas(enquadramento, fotosExtras) {
  const s = new Set();
  const conta = (e) => e && Number(e.zoom) < 0.999 && e.fundo !== 'cor';
  if (conta(enquadramento)) s.add(1);
  for (const [k, f] of Object.entries(fotosExtras || {})) if (conta(f?.enquadramento || f)) s.add(Number(k));
  return s;
}
const FUNDO_DESFOCADO = (url, classe) => `<div${classe ? ` class="${classe}"` : ''} data-fundo-da-foto style="position:absolute;inset:-60px;background-image:${url};background-size:cover;background-position:center;filter:blur(36px) saturate(1.05) brightness(.9);pointer-events:none"></div>`;

/**
 * Girar a foto (16/10/2026, pedido dele: "precisamos ter a opção de girar a foto em todos os editores"). O
 * giro vai em `rotate` (soma com o `transform: scale(zoom)` dos modelos, sem mexer em nenhum) e um `scale`
 * a mais que faz a foto girada continuar COBRINDO o recorte (sem os cantos vazios): para um recorte L×A
 * girado θ, max(|cos|+(A/L)|sin|, (L/A)|sin|+|cos|). Seno e cosseno no próprio CSS: igual na prévia e no PNG.
 */
function cssDoGiro(variavel, largura, altura) {
  const g = variavel;
  const c = `max(cos(${g}), calc(-1 * cos(${g})))`;
  const s = `max(sin(${g}), calc(-1 * sin(${g})))`;
  const ra = (Number(altura) || 1) / (Number(largura) || 1);
  return `rotate:${g};scale:max(calc(${c} + ${ra.toFixed(4)} * ${s}), calc(${(1 / ra).toFixed(4)} * ${s} + ${c}))`;
}

function enquadra(e) {
  if (!e) return [];
  const fora = [];
  const limitar = (v, min, max) => Math.min(max, Math.max(min, Number(v)));
  // 🔴 15/10/2026: o piso era 1 (o `cover`), e a foto deitada num card em pé ficava "colada na tela",
  // sem como afastar. Agora vai a 0,3: abaixo de 1 a foto inteira aparece, com o fundo desfocado dela
  // (ou a cor da marca) em volta — ver fundoDaFotoAfastada.
  if (Number.isFinite(Number(e.zoom))) fora.push(`  --foto-zoom: ${limitar(e.zoom, 0.3, 3).toFixed(3)};`);
  if (Number.isFinite(Number(e.x))) fora.push(`  --foto-x: ${limitar(e.x, 0, 100).toFixed(1)}%;`);
  if (Number.isFinite(Number(e.y))) fora.push(`  --foto-y: ${limitar(e.y, 0, 100).toFixed(1)}%;`);
  // o DESLOCAMENTO livre (30/09/2026, ver DESLIZAR): % do próprio recorte, com ou sem sobra
  if (Number.isFinite(Number(e.dx))) fora.push(`  --foto-dx: ${limitar(e.dx, -100, 100).toFixed(1)}%;`);
  if (Number.isFinite(Number(e.dy))) fora.push(`  --foto-dy: ${limitar(e.dy, -100, 100).toFixed(1)}%;`);
  if (Number.isFinite(Number(e.giro)) && Number(e.giro)) fora.push(`  --foto-giro: ${limitar(e.giro, -180, 180).toFixed(1)}deg;`);
  return fora;
}

/**
 * DESLIZAR a foto (30/09/2026, relato dele, duas vezes no mesmo dia: "não consigo mover as fotos
 * pros lados sem dar zoom … está me prejudicando muito"). A mira (x, y) é a posição do fundo e só
 * anda onde a foto SOBRA: uma foto em pé num card 4:5 preenche a largura, e para o lado não havia
 * para onde ir. O deslocamento (dx, dy) move a foto de verdade — `translate`, que soma com o zoom
 * do `transform` sem mexer nele. Vale para a foto de fundo, para os recortes e para as metades.
 */
const CSS_DESLIZAR = '<style>.foto { translate: var(--foto-dx, 0%) var(--foto-dy, 0%); }</style>';

/** Escapa o que vai para dentro do HTML — copy vem do ClickUp e traz de tudo. */
/**
 * O texto como vai para a arte: *palavra* em itálico, [700]trecho[/] com o peso só naquele trecho
 * (30/09/2026, pedido dele: "selecionar o texto e apertar o peso e só mudar aquela frase
 * selecionada"), quebra de linha em <br>. A marca de peso é o que a tela escreve ao aplicar o peso
 * com um trecho selecionado; ela aparece no campo, e apagar a marca volta ao peso da linha.
 */
const RE_PESO_DO_TRECHO = /\[([1-9]00)\]([\s\S]*?)\[\/\]/g;
// O trecho com COR e/ou SUBLINHADO (15/10/2026, carrossel "Vitrine": "depois de uma noite" em
// amarelo, "a parte mais demorada" sublinhado): [700 #ffd400 _]trecho[/] — peso, cor e "_", cada um opcional.
// a cor pode ser um token da marca com reserva: [700 accent|#edc31e]
// e o TAMANHO só do trecho (23/10/2026, "selecionar o texto na caixa de texto e diminuir só aquele tamanho"):
// %80 = 80% do tamanho da linha. Relativo (em), então o "caber" que reduz a linha reduz o trecho junto.
const RE_TRECHO_RICO = /\[((?:[1-9]00)?(?: ?(?:[a-z][a-z0-9_]*\|)?#[0-9a-fA-F]{6})?(?: ?_)?(?: ?%\d{2,3})?)\]([\s\S]*?)\[\/\]/g;
// o peso é a palavra inteira "700" — não o "100" de dentro de "%100"
const pesoDaMarca = (marca) => /(?:^| )([1-9]00)(?= |$)/.exec(marca)?.[1];
/**
 * UMA função só, sem nada de fora (23/10/2026): o motor a usa e a prévia recebe o TEXTO dela
 * (`marcarTexto.toString()`, no VIVO). Antes a prévia tinha uma cópia que só sabia o peso — a cor e o
 * tamanho do trecho só apareciam no PNG.
 */
function marcarTexto(valor) {
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cor = (c) => {
    const [tok, reserva] = c.split('|');
    if (c.startsWith('#')) return c;
    return tok === 'text_secondary' ? `var(--text_secondary, var(--accent, ${reserva}))` : `var(--${tok}, ${reserva})`;
  };
  const estilo = (marca) => {
    const peso = /(?:^| )([1-9]00)(?= |$)/.exec(marca)?.[1];
    const c = /(?:[a-z][a-z0-9_]*\|)?#[0-9a-fA-F]{6}/.exec(marca)?.[0];
    const tamanho = Number(/%(\d{2,3})/.exec(marca)?.[1]);
    return [
      peso ? `font-weight:${peso}` : '',
      c ? `color:${cor(c)}` : '',
      /(?:^| )_(?= |$)/.test(marca) ? 'text-decoration:underline;text-underline-offset:0.12em;text-decoration-thickness:0.06em' : '',
      tamanho >= 20 && tamanho <= 400 && tamanho !== 100 ? `font-size:${tamanho / 100}em` : '',
    ].filter(Boolean).join(';');
  };
  return esc(valor)
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[((?:[1-9]00)?(?: ?(?:[a-z][a-z0-9_]*\|)?#[0-9a-fA-F]{6})?(?: ?_)?(?: ?%\d{2,3})?)\]([\s\S]*?)\[\/\]/g, (todo, marca, trecho) => (marca.trim() ? `<span style="${estilo(marca)}">${trecho}</span>` : todo))
    // a quebra do Figma (U+2028) chega colada na copy: quebra igual ao Enter
    .replace(/\r?\n|[\u2028\u2029]/g, '<br>');
}
/** Os pesos pedidos DENTRO dos textos — entram na lista das fontes a embutir. */
function pesosDosTrechos(valores) {
  const saida = {};
  let n = 0;
  for (const v of Object.values(valores || {})) for (const m of String(v || '').matchAll(RE_TRECHO_RICO)) { const p = pesoDaMarca(m[1]); if (p) saida[`_trecho_${n++}`] = Number(p); }
  return saida;
}

function escapar(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Monta o HTML final: tokens + fontes + conteúdo dentro do template. */
/**
 * As cores escolhidas para ESTA peça.
 *
 * Pedido dele em 17/09/2026, no carrossel: "a pessoa consegue escolher as cores dos blocos
 * atrás do texto baseada na id. visual do cliente". Cada escolha é ou o NOME de um token de
 * cor do cliente (`accent`, `background_primary`) ou um hexadecimal escrito na mão. Nome de
 * token que o cliente não tem é ignorado — a cadeia do modelo assume, em vez de a peça sair
 * com uma cor inventada.
 */
function varsDeCor(cores, tokens) {
  const deToken = (v) => {
    const texto = String(v || '').trim();
    if (!texto) return null;
    if (/^#[0-9a-f]{3,8}$/i.test(texto)) return texto;
    return (tokens.cores && tokens.cores[texto]) || null;
  };
  return Object.entries(cores || {})
    .map(([nome, valor]) => {
      const cor = deToken(valor);
      return cor ? `  --${nome}: ${cor};` : '';
    })
    .filter(Boolean);
}

/**
 * O tamanho da caixa de texto DESTA peça (29/09/2026, "seria legal poder ajustar isso quando
 * estamos montando o conteúdo"): { titulo_2: { largura, altura } } passa por cima do modelo, em
 * todas as posições do carrossel. Vazio/0 = o do modelo.
 */
function aplicarCaixas(lista, caixas) {
  if (!caixas || !Array.isArray(lista)) return lista;
  return lista.map((e) => {
    const c = e?.tipo === 'texto' && caixas[e.slot];
    if (!c) return e;
    const l = Number(c.largura);
    const a = Number(c.altura);
    return { ...e, ...(l > 0 ? { largura: Math.min(4000, Math.round(l)) } : {}), ...(a > 0 ? { altura: Math.min(4000, Math.round(a)) } : {}) };
  });
}

/**
 * O modelo do Figma feito PARA um cliente (15/10/2026, pedido dele: "precisa ser 100% ao Figma" e "o ideal é
 * que se adapte à id. visual do cliente"): para o dono, as cores e as fontes do Figma, exatas; para os
 * outros clientes, a marca de cada um ("token|#hex" e o papel da fonte, como sempre).
 */
function fielAoFigma(valor) {
  if (typeof valor === 'string') return valor.replace(/^[a-z][a-z0-9_-]*\|(#[0-9a-f]{3,8})$/i, '$1').replace(/(\[[^\]]*?)\b[a-z][a-z0-9_-]*\|(#[0-9a-f]{6})/gi, '$1$2');
  if (Array.isArray(valor)) return valor.map(fielAoFigma);
  if (valor && typeof valor === 'object') {
    const o = Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, fielAoFigma(v)]));
    if (o.familiaFigma && !o.familia) o.familia = o.familiaFigma;
    return o;
  }
  return valor;
}

/**
 * Cada texto da pilha do carrossel HTML se move sozinho (22/10/2026, pedido dele: "não consigo mover apenas
 * um texto no editor, só movo os dois! a ideia é poder mover 1 a 1 tranquilamente e, quando precisar,
 * selecionar os dois e mover os dois juntos"). No carrossel 01 o texto e o apoio ficam na mesma camada
 * ("Texto"): o item da pilha ganha `data-movel` (o arraste de texto do estúdio, o mesmo dos modelos do
 * Figma) e o `translate` pelo `--dx/--dy` do slot, na prévia e no PNG. A camada inteira continua movendo
 * os dois juntos. A capa fica como era: lá, arrastar na pilha troca a ordem dos textos.
 */
function textosSoltosNaPilha(html, { quadro } = {}) {
  if (!quadro || !/class="pilha"/.test(html)) return html;
  const slots = [];
  const saida = html.replace(/<div class="tex" data-item="([a-z0-9_]+)"([^>]*)>(\s*<div[^>]*>\s*<div[^>]*data-slot="([a-z0-9_]+)")/g, (tudo, item, resto, miolo, slot) => {
    if (/data-movel/.test(resto)) return tudo;
    slots.push(slot);
    return `<div class="tex" data-item="${item}" data-movel="${slot}"${resto}>${miolo}`;
  });
  if (!slots.length) return html;
  return saida + `<style>${slots.map((sl) => `[data-movel="${sl}"] { translate: var(--dx-${sl}, 0px) var(--dy-${sl}, 0px); }`).join(' ')}</style>`;
}

function montarHtml({ clienteId, criadoPara, templateHtml, valores, largura, altura, fotoPath, pfpPath, classes, interativo, autoAjuste, offset, ordem, ancoraY, escolhas, enquadramento, corpos, cores, quadro, layout, pesos, elementos: elementos0, estilos, posicoes: posicoes0, fotosExtras, caixas, fontes, divisao, coresElementos, semFoto, camadas, elementosDoCard, tipografia }) {
  if (criadoPara && Number(criadoPara) === Number(clienteId)) {
    elementos0 = fielAoFigma(elementos0);
    posicoes0 = fielAoFigma(posicoes0);
    estilos = fielAoFigma(estilos);
    elementosDoCard = fielAoFigma(elementosDoCard);
  }
  // Card SÓ TEXTO (01/10/2026): sem foto nenhuma — o fundo, o véu e os recortes de foto saem; fica
  // a cor da marca (body.sem-foto, que os modelos já previam e ninguém ligava).
  if (semFoto) {
    fotoPath = null;
    fotosExtras = null;
    divisao = null;
    classes = [classes, 'sem-foto'].filter(Boolean).join(' ');
  }
  let elementos = aplicarCaixas(elementos0, caixas);
  let posicoes = posicoes0 && caixas ? Object.fromEntries(Object.entries(posicoes0).map(([k, p]) => [k, { ...p, elementos: aplicarCaixas(p?.elementos, caixas) }])) : posicoes0;
  // Carrossel com layout por posição (28/09/2026): o 1º quadro usa a capa, o último usa o final.
  if ((posicoes || quadro?.layout) && quadro) ({ elementos, estilos } = require('./modelos.js').layoutDoQuadro({ elementos, estilos, posicoes }, quadro));
  elementos = comElementosDoCard(elementos, elementosDoCard, { largura, altura });
  elementos = aplicarCoresDasFormas(elementos, coresElementos);
  const tokens = tokensDoCliente(clienteId);
  // o texto que fica ilegível na marca de OUTRO cliente troca de cor (16/10/2026) — nunca no dono do modelo
  const doDono = criadoPara && Number(criadoPara) === Number(clienteId);
  // a cor que ELE escolheu para o texto na peça vence a troca automática
  if (!doDono) elementos = textoLegivelSobreForma(elementos, tokens.cores || {}, new Set(Object.keys(coresElementos || {})));
  // O peso de um texto adicionado (4.2) conta como pedido: se for peso "extra", tem que vir embutido.
  const pesosDosTextos = {
    ...Object.fromEntries((elementos || []).filter((x) => x?.tipo === 'texto').map((x) => [x.slot, x.peso])),
    ...Object.fromEntries(Object.entries(estilos || {}).filter(([, e]) => e?.peso).map(([slot, e]) => [`_estilo_${slot}`, e.peso])),
    // o peso de um trecho (30/09/2026) também precisa do arquivo daquele peso
    ...pesosDosTrechos({ ...valores, ...Object.fromEntries((elementos || []).filter((x) => x?.tipo === 'texto' && x.slot).map((x) => [x.slot, x.exemplo])) }),
  };
  const fixas = [...(elementos || []), ...Object.values(posicoes || {}).flatMap((p) => p?.elementos || [])].map((e) => e?.tipo === 'texto' && e.familia).filter(Boolean).concat(familiasDasFontes(fontes));
  const { css: cssFontes, familias, avisos } = fontesEmbutidas(clienteId, { pesos: { ...pesosDosTextos, ...(pesos || {}) }, fixas });

  const url = (p) => {
    if (!p) return 'none';
    const arquivo = p.replace(/^~/, require('node:os').homedir());
    if (!fs.existsSync(arquivo)) return 'none';
    const ext = path.extname(arquivo).slice(1).toLowerCase();
    const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
    return `url(data:${mime};base64,${fs.readFileSync(arquivo).toString('base64')})`;
  };

  const asset = (chave) =>
    base.consultarUm(
      "SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = 'assets' AND chave = ?",
      clienteId,
      chave,
    )?.valor || '';

  const logo = asset('logo_topo');

  /**
   * O ícone do card é uma ESCOLHA, não uma cópia de caminho.
   *
   * Antes, "usar a logo" copiava o caminho da logo para dentro do token da foto.
   * Trocar a logo depois não trocava o ícone — ficava a logo antiga no card, sem
   * ninguém entender por quê. Agora `icone_card` guarda qual dos dois vale, e o
   * arquivo é lido na hora. Relatado pelo autor em 15/09/2026.
   *
   * Logo quadrada é um arquivo à parte do logotipo horizontal (no Drive do Dr.
   * Exemplo: "Logo Exemplo.png" 447x103 e "Icon Twitter - Dr Exemplo.png"). Se
   * não houver a quadrada, a do topo serve.
   */
  const cardUsaLogo = asset('icone_card') === 'logo';
  const icone = cardUsaLogo ? asset('logo_icone') || logo : asset('pfp');

  /**
   * 🔴 Logo no card NÃO é foto de perfil.
   *
   * O card foi desenhado para retrato: círculo de 72px com `cover`. A logo do Dr.
   * Exemplo tem 447x103 — dentro do círculo aparecia só a tira do meio dela,
   * ilegível. Relatado pelo autor em 15/09/2026: "a parte do ícone de card está
   * totalmente bugada".
   *
   * Então a logo entra com a PROPORÇÃO dela, sem recorte e sem máscara redonda.
   * A proporção é medida no arquivo e vira variável de CSS.
   */
  const proporcaoLogo = (() => {
    if (!cardUsaLogo || !icone) return null;
    try {
      const m = require('./fotos.js').medidas(icone);
      return m?.largura && m?.altura ? +(m.largura / m.altura).toFixed(3) : null;
    } catch {
      return null;
    }
  })();

  /**
   * A logo do topo é OPCIONAL e não aparece duas vezes.
   *
   * Regra que o autor pediu: ou o card mostra o ícone, ou mostra a logo. E se a
   * logo está no card, ela sai do topo — uma logo por capa.
   */
  const logoTopoLigada = asset('logo_topo_ligada') !== 'nao' && !cardUsaLogo;
  const logoDoTopo = logoTopoLigada ? logo : '';

  // As escolhas do modelo viram classe no body e variável de CSS. O HTML é um só
  // (tpl-capa-base) e cada modelo criado na tela é um conjunto destas escolhas —
  // ver o comentário no topo de tpl-capa-base.html.
  const e = escolhas || {};
  const ANCORAS = { cima: 620, meio: 1080, baixo: 1155 };
  const classesEscolhas = [
    e.faixa === 'larga' ? 'faixa-larga' : '',
    e.faixa === 'nenhuma' ? 'faixa-nenhuma' : '',
    e.alinhamento === 'esquerda' ? 'alinha-esquerda' : '',
    e.caixaAlta ? 'caixa-alta' : '',
    e.logo === false ? 'sem-logo' : '',
    e.autor === false ? 'sem-autor' : '',
    e.posicao === 'cima' ? 'texto-cima' : '',
    // A logo no card muda a forma do card: sem máscara redonda e sem recorte.
    cardUsaLogo ? 'card-logo' : '',
    // Barra de progresso do carrossel (Story 1.8): escolha, desligada por padrão.
    e.progresso === 'barra' ? 'com-progresso' : '',
      // Posição do texto gravada pelo editor: ancora por ela até no modelo sem faixa (Story 3.1).
    Number.isFinite(Number(layout?.texto?.y)) ? 'layout-ancora' : '',
    // Seta desligada é a mesma coisa que o último quadro: a assinatura ganha o lugar dela.
    layout?.seta?.visivel === false ? 'sem-seta' : '',
  ].filter(Boolean);

  /**
   * Corpo de texto definido à mão, NESTA capa.
   *
   * 🔴 Pedido do autor em 15/09/2026: "quero poder definir o tamanho das fontes
   * manualmente". A medida do Figma continua sendo o padrão de cada modelo — o
   * que entra aqui é o ajuste desta peça, e vence o do modelo. Vazio volta para o
   * padrão, então não existe estado "tamanho misterioso".
   *
   * O auto-ajuste continua depois disso: pedir 260px numa faixa de 961px ainda
   * encolhe até caber, e a barra da prévia diz que encolheu. Tamanho à mão é
   * ponto de partida, não licença para o texto sair do quadro.
   */
  const c = corpos || {};
  const corpoDaPeca = (chave, valor) =>
    Number.isFinite(Number(valor)) && Number(valor) > 0
      ? `  --corpo-${chave}: ${Math.round(Number(valor))}px;`
      : '';

  const varsEscolhas = [
    e.corpoHeadline ? `  --corpo-headline: ${Number(e.corpoHeadline)}px;` : '',
    e.corpoDestaque ? `  --corpo-destaque: ${Number(e.corpoDestaque)}px;` : '',
    // A âncora do MODELO: onde o bloco de texto se apoia por padrão. O controle
    // de posição da tela (--ancora-y) continua mandando mais que ela.
    e.posicao && ANCORAS[e.posicao] ? `  --ancora-modelo: ${ANCORAS[e.posicao]}px;` : '',
    // O texto no lugar que o editor gravou (Story 3.1): a linha do destaque vira a âncora do
    // MODELO — abaixo só do --ancora-y da peça, então o "topo/meio/base" do estúdio ainda manda.
    Number.isFinite(Number(layout?.texto?.y)) ? `  --ancora-modelo: ${Math.round(Number(layout.texto.y))}px;` : '',
    // A posição do quadro na sequência — é daqui que a barra de progresso tira "i/N".
    quadro?.total ? `  --quadro-atual: ${Number(quadro.atual) || 1}; --quadro-total: ${Number(quadro.total)};` : '',
    // O tamanho padrão que o editor deu a um texto do modelo (pacote "texto completo"): antes do
    // tamanho da peça, para o "tamanho" do estúdio continuar mandando.
    ...Object.entries(estilos || {}).filter(([slot, e]) => /^[a-z0-9_]+$/.test(slot) && Number(e?.corpo) > 0).map(([slot, e]) => `  --corpo-${slot}: ${Math.round(Number(e.corpo))}px;`),
    // Depois das escolhas do modelo, para sobrescrevê-las.
    // TODO texto com tamanho pedido, não só headline/destaque/apoio: o do carrossel, a assinatura,
    // o selo e o texto adicionado no editor voltavam ao tamanho do modelo no PNG, enquanto a
    // prévia mostrava o pedido (achado em 26/09/2026, ao fazer a Story 4.2).
    ...Object.entries(c).filter(([chave]) => /^[a-z0-9_]+$/.test(chave)).map(([chave, valor]) => corpoDaPeca(chave, valor)),
  ].filter(Boolean);

  const raiz = [
    // Depois de tudo, para vencer: a cor escolhida nesta peça manda mais que a do modelo.
    ...varsDeCor(cores, tokens),
    `  --largura: ${largura}px;`,
    `  --altura: ${altura}px;`,
    `  --destaque-offset: ${Math.round(offset || 0)}px;`,
    ...(ancoraY ? [`  --ancora-y: ${Math.round(ancoraY)}px;`] : []),
    // O texto que esta peça (ou este card) tirou do lugar: { titulo_1: { dx, dy } } junto da caixa.
    ...Object.entries(caixas || {})
      .filter(([slot, c]) => /^[a-z0-9_]+$/.test(slot) && c && (Number(c.dx) || Number(c.dy)))
      .map(([slot, c]) => `  --dx-${slot}: ${Math.round(Number(c.dx) || 0)}px; --dy-${slot}: ${Math.round(Number(c.dy) || 0)}px;`),
    // A ordem dos textos na pilha vira CSS: reordenar não mexe na marcação, e o
    // PNG sai na mesma ordem que se viu na prévia.
    ...(ordem || ['headline', 'destaque', 'apoio']).map(
      (item, i) => `  --ordem-${item}: ${i + 1};`,
    ),
    `  --headline-font: '${familias.headline || 'sans-serif'}';`,
    `  --body-font: '${familias.body || 'sans-serif'}';`,
    `  --headline-size: ${corpoHeadline(valores.headline, tokens)}px;`,
    `  --foto-url: ${url(fotoPath)};`,
    // A 2ª, 3ª… foto do layout, cada uma com a sua imagem e o seu enquadramento (29/09/2026, relato
    // dele no antes e depois: "quando coloco uma foto ele espelha a de cima com a de baixo").
    ...cssDasFotosExtras(fotosExtras, url),
    // Enquadramento da foto. Só sai quando pedido: sem isto, o valor padrão do
    // modelo continua valendo, e cada modelo tem o seu (o Modelo 01 mira 20% da
    // altura, o 02 mira 18% — vêm do Figma de cada um).
    ...enquadra(enquadramento),
    // a proporção de cada foto (22/10/2026): é o que deixa a foto afastada INTEIRA — ver FOTO_SEM_CORTE
    ...proporcoesDasFotos(fotoPath, fotosExtras),
    `  --pfp-url: ${url(pfpPath || icone)};`,
    `  --logo-url: ${url(logoDoTopo)};`,
    ...(proporcaoLogo ? [`  --logo-card-proporcao: ${proporcaoLogo};`] : []),
    `  --destaque-font: '${familias.destaque || familias.headline || 'serif'}';`,
    ...varsEscolhas,
    variaveisCss(tokens),
  ].join('\n');

  // o giro da foto de fundo do modelo (16/10/2026): a compensação pela proporção da arte
  let corpo = textosSoltosNaPilha(templateHtml, { quadro }) + CSS_DESLIZAR + `<style>body > .foto { ${cssDoGiro('var(--foto-giro, 0deg)', largura, altura)} }</style>`;

  // Elementos adicionados pelo editor (Epic 004): entram ANTES de preencher os campos, porque o
  // texto adicionado (4.2) é um campo da copy. Os de trás, antes do primeiro bloco do modelo
  // (sobre a foto, sob o texto); os da frente, no fim, por cima de tudo.
  const lado = divisao === 'rosto' || divisao === 'lado' ? divisao : null;
  const afastadas = fotosAfastadas(enquadramento, fotosExtras);
  // a logo que o CARD escolheu (22/10/2026, pedido dele: "não consigo escolher entre as duas opções da logo
  // que cadastrei na id do cliente"): camadas.logo = { id: 'icone' | 'topo' }
  const qualLogo = camadas && typeof camadas.logo === 'object' ? camadas.logo : null;
  if (qualLogo && Array.isArray(elementos)) elementos = elementos.map((x) => (x?.tipo === 'logo' && ['icone', 'topo'].includes(qualLogo[x.id]) ? { ...x, variante: qualLogo[x.id] } : x));
  const extras = htmlDosElementos(elementos, { afastadas, ...((elementos || []).some((x) => ['logo', 'card', 'arroba'].includes(x?.tipo)) ? contextoDosElementos(clienteId) : {}), divisao: lado });
  // Lado a lado (30/09/2026): a foto de fundo inteiro vira as duas metades, cada uma com a SUA foto
  // e o seu corte — ver metadesDaFoto.
  if (lado) corpo = corpo.replace(/<div class="foto"><\/div>/, `<div class="foto" style="background-image:none;transform:none">${metadesDaFoto(lado)}</div>`);
  // A foto AFASTADA (zoom < 1): a foto inteira, e em volta a própria foto desfocada (o padrão) ou a cor
  // da marca (`enquadramento.fundo = 'cor'`). Antes da foto, então por baixo dela.
  if (!lado && fotoPath && afastadas.has(1)) corpo = corpo.replace(/<div class="foto"/, `${FUNDO_DESFOCADO('var(--foto-url)', 'foto-fundo')}<div class="foto"`);
  if (extras.atras || extras.frente) {
    const i = corpo.search(/<[a-z]+[^>]*\sdata-elemento="/);
    // Sem bloco do modelo (a tela em branco do "do zero" e do Figma), os elementos vão DEPOIS da foto
    // de fundo: antes, entravam antes dela no HTML e a foto os cobria quando havia foto (28/09/2026).
    corpo = (i >= 0 ? corpo.slice(0, i) + extras.atras + corpo.slice(i) : corpo + extras.atras) + extras.frente;
  }
  // Com a foto num recorte (elemento "foto"), a de fundo inteiro sai; sem foto na peça, o recorte também.
  if ((elementos || []).some((x) => x?.tipo === 'foto' && x.visivel !== false)) {
    corpo += '<style>body > .foto { display: none !important; } body.sem-foto .el-foto { display: none; }</style>';
  }
  // o destaque sobre a FAIXA dos modelos HTML (o Modelo 01): mesma regra do texto preso à forma — só com as
  // cores do cadastro (com cores escolhidas na peça, vale o que ele escolheu)
  if (!doDono && !(cores && Object.keys(cores).length) && /class="faixa"/.test(corpo) && /class="destaque"/.test(corpo)) {
    const cc = tokens.cores || {};
    const faixa = hexDaCor(cc.destaque_caixa || cc.faixa_cheia || cc.accent, cc);
    const texto = hexDaCor(cc.text_primary || '#ffffff', cc);
    // a letra passa da faixa de propósito no desenho (a faixa é 72% da altura): com a cor trocada, a parte de
    // fora sumiria no fundo — então a faixa cresce e cobre a letra inteira
    if (faixa && texto && contrasteHex(texto, faixa) < 3) corpo += `<style>.destaque { color: ${melhorCorSobre(faixa, cc)} !important; } .faixa { top: -6% !important; height: 112% !important; }</style>`;
  }
  // Texto FIXO (29/09/2026): o texto dele é o do modelo, sempre — na prévia e no PNG; a copy não
  // entra nele nem por engano.
  for (const t of (elementos || []).filter((x) => x?.tipo === 'texto' && x.slot && x.fixo)) {
    valores = { ...valores, [t.slot]: t.exemplo || '' };
  }
  // Texto adicionado sem valor: na prévia fica o exemplo (mostra onde ele cai); no PNG sai vazio —
  // o exemplo nunca pode ir para a arte entregue.
  if (!interativo) {
    for (const t of (elementos || []).filter((x) => x?.tipo === 'texto' && x.slot && !(x.slot in valores))) {
      valores = { ...valores, [t.slot]: '' };
    }
  }

  for (const [slot, valor] of Object.entries(valores)) {
    // o conteúdo que sai pode já ter marcação de linha (itálico, peso do trecho, quebra)
    const re = new RegExp(`(data-slot="${slot}"[^>]*>)((?:[^<]|<(?:em|/em|br|/span|span style="[^"<>]*")>)*)(<)`, 'g');
    // *palavra* vira itálico: é como o original marca a palavra que destaca
    // dentro da faixa, e escrever HTML na copy não é razoável.
    // Quebra de linha do que foi digitado vira <br>: a copy nem sempre cabe em
    // uma linha, e decidir ONDE quebrar é do designer, não do navegador.
    const texto = marcarTexto(valor);
    // 🔴 Função, nunca string de troca (08/10/2026): com a string, "R$1.990" virava o grupo $1 da
    // regex e o PNG saía com 'Rdata-slot="headline">.990' — a prévia, que troca o texto por outro
    // caminho, mostrava certo. Preço é o texto mais comum com "$" colado em número.
    corpo = corpo.replace(re, (_tudo, abre, _antigo, fecha) => abre + texto + fecha);
  }

  // <img src="var(--logo-url)"> não funciona: var() não vale em atributo. Troca
  // pelo data URI de verdade, ou tira a imagem quando o cliente não tem logo.
  // `logo` é o CAMINHO (string), não a linha do banco: quando isto era
  // `logo?.valor` a expressão dava undefined, a url saía 'none' e o bloco do logo
  // era removido de TODA capa em silêncio. Pego pelo qa-modelo.js.
  const logoUrl = url(logoDoTopo);
  corpo =
    logoUrl === 'none'
      // Com atributos depois da classe (o data-elemento da Story 3.1): o padrão antigo exigia
      // `<div class="logo">` exato e, com o atributo novo, a logo "sem logo" viraria imagem quebrada.
      ? corpo.replace(/<div class="logo"[^>]*>[\s\S]*?<\/div>/, '')
      : corpo.replace('src="var(--logo-url)"', `src="${logoUrl.slice(4, -1)}"`);

  const html = `<!doctype html><html><head><meta charset="utf-8">
<style>
${cssFontes}
:root {
${raiz}
}
${ACABAMENTO}
${cssDoLayout(layout)}
${cssDosEstilos(estilos)}
${cssDosPesos(pesos)}
${cssDasFontes(fontes)}
</style>
</head><body class="${[classes || '', ...classesEscolhas].filter(Boolean).join(' ')}">${corpo}${cssDasCamadas(camadas)}${cssDaTipografia(tipografia)}${
    FOTO_SEM_CORTE}${interativo ? VIVO : autoAjuste ? ajusteSozinho() : ''
  }</body></html>`;

  return { html, avisos, tokens };
}

/**
 * As camadas que o CARD mexeu no estúdio (14/10/2026, Story 8.4 — o painel de camadas do
 * PhotoCraft/DesignCraft): esconder, opacidade e ordem de empilhar.
 *
 * Uma camada é um filho direto do <body> da arte: pelo `data-elemento` (texto, logo, seta, autor,
 * el-N do editor e do Figma) ou pela classe (`.foto`, `.veu`, `.veu-topo` — os modelos antigos não
 * marcam essas). Todas são `position: absolute` no body, então a ordem é só `z-index`, igual na
 * prévia e no PNG. Vem no FIM do body, com !important: vence o style do modelo e o inline.
 *   camadas = { ocultas: [id], opacidade: { id: 0–100 }, ordem: [id de baixo para cima] | null,
 *               modo: { id: mix-blend-mode }, efeitos: { id: { sombra, contorno, brilho } },
 *               posicao: { id: { dx, dy } } }
 * Esconder é `visibility`, não `display`: o texto continua medindo o espaço dele (ANCORAR).
 */
function seletorDaCamada(id) {
  const limpo = String(id || '').replace(/[^A-Za-z0-9_.-]/g, '');
  if (!limpo || limpo === '.') return null;
  return limpo.startsWith('.') ? `body > ${limpo}` : `body > [data-elemento="${limpo}"]`;
}

const MODOS_DE_MESCLAGEM = ['normal', 'darken', 'multiply', 'color-burn', 'lighten', 'screen', 'color-dodge', 'plus-lighter', 'overlay', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

/** Cor dos efeitos: só #rrggbb (o que o seletor de cor devolve), com a opacidade pedida. */
function rgbaDoEfeito(cor, opacidade = 100) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(cor || ''));
  const [r, g, b] = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [0, 0, 0];
  const a = Math.max(0, Math.min(100, Number(opacidade) || 0)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
const numero = (v, min, max, padrao) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao; };

/**
 * O `filter` dos efeitos de uma camada. Ordem: contorno, brilho, sombra (a sombra é da camada já
 * com contorno, como no Photoshop). A sombra vem da LUZ: ângulo de onde a luz vem (120° = de cima à
 * esquerda, o padrão do Photoshop), e ela cai do lado oposto.
 */
function filtroDosEfeitos(ef) {
  if (!ef || typeof ef !== 'object') return '';
  const partes = [];
  if (ef.contorno) {
    const t = numero(ef.contorno.espessura, 0, 40, 2);
    const c = rgbaDoEfeito(ef.contorno.cor || '#ffffff', 100);
    // As 4 sombras se somam (cada uma vale sobre o resultado da anterior): o traço é um QUADRADO em volta da
    // forma — 10 px na reta, ~14 px na diagonal (medido em 16/10/2026). Pôr as diagonais o levaria a ~24 px.
    if (t > 0) partes.push(`drop-shadow(${t}px 0 0 ${c})`, `drop-shadow(-${t}px 0 0 ${c})`, `drop-shadow(0 ${t}px 0 ${c})`, `drop-shadow(0 -${t}px 0 ${c})`);
  }
  if (ef.brilho) {
    const t = numero(ef.brilho.tamanho, 0, 200, 24);
    partes.push(`drop-shadow(0 0 ${t}px ${rgbaDoEfeito(ef.brilho.cor || '#ffffff', numero(ef.brilho.opacidade, 0, 100, 60))})`);
  }
  if (ef.sombra) {
    const ang = (numero(ef.sombra.angulo, -360, 360, 120) * Math.PI) / 180;
    const d = numero(ef.sombra.distancia, 0, 300, 8);
    const dx = Math.round(-Math.cos(ang) * d * 10) / 10;
    const dy = Math.round(Math.sin(ang) * d * 10) / 10;
    const b = numero(ef.sombra.desfoque, 0, 200, 16);
    partes.push(`drop-shadow(${dx}px ${dy}px ${b}px ${rgbaDoEfeito(ef.sombra.cor || '#000000', numero(ef.sombra.opacidade, 0, 100, 45))})`);
  }
  return partes.join(' ');
}

function cssDasCamadas(camadas) {
  if (!camadas || typeof camadas !== 'object') return '';
  const regras = [];
  for (const id of camadas.ocultas || []) {
    const sel = seletorDaCamada(id);
    if (sel) regras.push(`${sel} { visibility: hidden !important; }`);
  }
  for (const [id, v] of Object.entries(camadas.opacidade || {})) {
    const sel = seletorDaCamada(id);
    const n = Number(v);
    if (sel && Number.isFinite(n)) regras.push(`${sel} { opacity: ${Math.max(0, Math.min(100, Math.round(n))) / 100} !important; }`);
  }
  (Array.isArray(camadas.ordem) ? camadas.ordem : []).forEach((id, i) => {
    const sel = seletorDaCamada(id);
    if (sel) regras.push(`${sel} { z-index: ${i + 1} !important; }`);
  });
  // Posição (15/10/2026, pedido dele: "conseguir mover quando eu quiser os elementos que vieram do modelo! e
  // não alterar no modelo, só naquele momento"): o card desloca a camada; `translate` soma com o
  // `transform` do modelo (giro, centralização), sem apagar nenhum dos dois.
  for (const [id, d] of Object.entries(camadas.posicao || {})) {
    const sel = seletorDaCamada(id);
    const dx = Math.round(Number(d?.dx) || 0), dy = Math.round(Number(d?.dy) || 0);
    if (sel && (dx || dy) && Math.abs(dx) < 4000 && Math.abs(dy) < 4000) regras.push(`${sel} { translate: ${dx}px ${dy}px !important; }`);
  }
  // Tamanho (22/10/2026, pedido dele: "os elementos que ficam nas camadas, temos que conseguir diminuir o
  // tamanho deles! não consigo diminuir ou aumentar o tamanho da logo"): `scale` em % — soma com o
  // `transform` do modelo e com o `translate` acima, sem apagar nenhum; cresce a partir do centro.
  for (const [id, v] of Object.entries(camadas.escala || {})) {
    const sel = seletorDaCamada(id);
    const n = Number(v);
    if (sel && Number.isFinite(n) && Math.round(n) !== 100) regras.push(`${sel} { scale: ${Math.max(5, Math.min(800, Math.round(n))) / 100} !important; }`);
  }
  // Modo de mesclagem (Story 8.5): só os que o CSS faz — prévia e PNG são o mesmo Chromium.
  for (const [id, modo] of Object.entries(camadas.modo || {})) {
    const sel = seletorDaCamada(id);
    if (sel && MODOS_DE_MESCLAGEM.includes(modo) && modo !== 'normal') regras.push(`${sel} { mix-blend-mode: ${modo} !important; }`);
  }
  // Efeitos (Story 8.5): contorno, brilho externo e sombra, como `filter: drop-shadow` — vale para
  // texto, logo em PNG e forma, porque segue o recorte (alfa) da camada, não a caixa dela.
  for (const [id, ef] of Object.entries(camadas.efeitos || {})) {
    const sel = seletorDaCamada(id);
    const f = filtroDosEfeitos(ef);
    if (sel && f) regras.push(`${sel} { filter: ${f} !important; }`);
  }
  return regras.length ? `<style data-camadas>${regras.join('\n')}</style>` : '';
}

/**
 * A tipografia que o CARD mudou em cada texto (15/10/2026, Story 8.7 — os controles de caractere e
 * parágrafo do PhotoCraft/DesignCraft): alinhamento, entrelinha, espaçamento entre letras, caixa
 * alta e linhas equilibradas. CSS no fim do body com !important, no mesmo HTML do PNG; o AJUSTAR e
 * o CABER medem depois disso, então o texto que encolhe para caber já mede com a entrelinha nova.
 *   tipografia = { slot: { alinhar: esquerda|centro|direita, entrelinha: 0.7–2.5 (× o corpo),
 *                          espaco: −100–300 (milésimos de em, como o tracking do Photoshop),
 *                          caixaAlta: bool, equilibrar: bool,
 *                          fundo: { cor, alfa: 0–100, margem: 0–200 px, raio: 0–200 px } } }
 * O `fundo` (21/10/2026, pedido dele: "colocar os retângulos a qualquer momento de uma caixa no fundo de
 * texto, e eles serem editáveis com cor e tamanho") é o retângulo atrás do texto: a cor no fundo da
 * caixa e a margem como `box-shadow` sem desfoque, da mesma cor — não muda a medida do texto (o CABER
 * e o AJUSTAR medem igual) e acompanha a caixa onde ela estiver. A cor é token do cliente ou código.
 */
function cssDaTipografia(tipografia) {
  if (!tipografia || typeof tipografia !== 'object') return '';
  const regras = [];
  for (const [slot0, t] of Object.entries(tipografia)) {
    const slot = String(slot0).replace(/[^A-Za-z0-9_-]/g, '');
    if (!slot || !t || typeof t !== 'object') continue;
    const d = [];
    if (ALINHA[t.alinhar]) d.push(`text-align: ${ALINHA[t.alinhar]} !important`);
    const e = Number(t.entrelinha);
    if (t.entrelinha != null && Number.isFinite(e)) d.push(`line-height: ${Math.max(0.7, Math.min(2.5, e))} !important`);
    const k = Number(t.espaco);
    if (t.espaco != null && Number.isFinite(k)) d.push(`letter-spacing: ${Math.max(-100, Math.min(300, Math.round(k))) / 1000}em !important`);
    if (t.caixaAlta === true) d.push('text-transform: uppercase !important');
    if (t.caixaAlta === false) d.push('text-transform: none !important');
    if (t.equilibrar === true) d.push('text-wrap: balance !important');
    const fu = t.fundo;
    if (fu && typeof fu === 'object' && COR_OK.test(String(fu.cor || ''))) {
      const lim = (v, padrao, max) => Math.max(0, Math.min(max, Math.round(Number.isFinite(Number(v)) ? Number(v) : padrao)));
      const cor = corCss(fu.cor, lim(fu.alfa, 100, 100));
      const margem = lim(fu.margem, 16, 200);
      d.push(`background-color: ${cor} !important`, `box-shadow: 0 0 0 ${margem}px ${cor} !important`, `border-radius: ${lim(fu.raio, 0, 200)}px !important`);
    }
    if (d.length) regras.push(`[data-slot="${slot}"] { ${d.join('; ')}; }`);
    // sem o fundo DO MODELO (22/10/2026, pedido dele: "escolher só o texto onde tem 4 sinais e remover o
    // retângulo dele"): o bloco de cor do modelo HTML pode estar no próprio texto (nível 0) ou num bloco em
    // volta (1 = o pai, 2 = o avô…) — a tela diz qual; some só neste card
    const nivel = Number(t.semFundo);
    if (t.semFundo != null && Number.isInteger(nivel) && nivel >= 0 && nivel <= 4) {
      const sel = nivel === 0 ? `[data-slot="${slot}"]` : `:has(> ${'* > '.repeat(nivel - 1)}[data-slot="${slot}"])`;
      regras.push(`${sel} { background: none !important; box-shadow: none !important; }`);
    }
  }
  return regras.length ? `<style data-tipografia>${regras.join('\n')}</style>` : '';
}

/**
 * Elementos que o CARD acrescenta no estúdio (14/10/2026, Story 8.6): hoje, o degradê sobre a
 * foto — um retângulo com degradê do mesmo desenho do editor (Story 4.1), só daquele card. Entra
 * logo acima da foto (do último elemento "foto" do modelo, ou no começo dos de trás), então fica
 * sob o texto; o painel de camadas muda a ordem se ele quiser.
 * Só passa retângulo com id "el-card…" (o desenho só aceita "el-…"): o pedido da tela não injeta outro tipo.
 */
/**
 * Texto legível na marca do cliente (16/10/2026, revisão dos estáticos com o `previa`): o modelo do Figma
 * fixa o título branco dentro da faixa da cor de destaque; no Dr. Rô o destaque é amarelo
 * (#EDC31E) e o branco sobre ele dava 1,7:1 — ilegível. Texto preso a uma forma de cor sólida (`sobre`)
 * com contraste abaixo de 3:1 troca para a cor da marca (ou branco/preto) que mais contrasta com a forma.
 */
const hexDaCor = (cor, cores) => {
  const c = String(cor || '');
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  const [tok, reserva] = c.split('|');
  const v = cores[tok] || (tok === 'text_secondary' ? cores.accent : null) || reserva;
  return /^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : null;
};
function contrasteHex(a, b) {
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function melhorCorSobre(fundoHex, cores) {
  const ok = (h) => /^#[0-9a-f]{6}$/i.test(String(h || ''));
  // a cor da MARCA que já lê (4,5:1) vence; branco ou preto só quando nenhuma da marca serve
  const daMarca = [cores.text_primary, cores.background_primary, cores.text_secondary].filter(ok);
  const boa = daMarca.find((h) => contrasteHex(h, fundoHex) >= 4.5);
  if (boa) return boa;
  return [...daMarca, '#ffffff', '#111111'].reduce((a, z) => (contrasteHex(z, fundoHex) > contrasteHex(a, fundoHex) + 0.01 ? z : a));
}
function textoLegivelSobreForma(elementos, cores, escolhidos = new Set()) {
  if (!Array.isArray(elementos)) return elementos;
  return elementos.map((el) => {
    if (el?.tipo !== 'texto' || !el.sobre || escolhidos.has(el.id)) return el;
    const forma = elementos.find((f) => f?.id === el.sobre);
    if (!forma || forma.fundo?.tipo !== 'cor' || (forma.fundo.alfa ?? 100) < 60) return el;
    const fundo = hexDaCor(forma.fundo.cor, cores);
    const texto = hexDaCor(el.cor || 'text_primary', cores);
    if (!fundo || !texto || contrasteHex(texto, fundo) >= 3) return el;
    return { ...el, cor: melhorCorSobre(fundo, cores) };
  });
}

function comElementosDoCard(elementos, doCard, { largura, altura }) {
  const validos = (Array.isArray(doCard) ? doCard : []).filter((e) => e && e.tipo === 'retangulo' && /^el-card[a-z0-9]{1,24}$/.test(String(e.id || '')))
    .map((e) => ({ ...e, x: 0, y: 0, largura: Number(e.largura) || largura, altura: Number(e.altura) || altura, camada: 'atras' }));
  // a camada COLADA de outro card (16/10/2026, pedido dele: "copiar camadas de um card e trazer para
  // outro"): o elemento inteiro, onde estava — por cima das do modelo; texto não (o texto é a copy)…
  // …exceto o texto FIXO que veio da biblioteca da marca (20/10/2026, Story 8.32): o "Agende" do CTA
  // é o mesmo em todo card, e sem ele o botão não serve. Sai sempre com o texto guardado (a copy não
  // entra), e só num campo numerado que o modelo não usa — senão tomaria o lugar de um texto da copy.
  const doModelo = new Set((elementos || []).filter((e) => e?.tipo === 'texto' && e.slot).map((e) => e.slot));
  const textoFixoLivre = (e) => e.fixo === true && /^(titulo|apoio)_[0-9]+$/.test(String(e.slot || '')) && !doModelo.has(e.slot);
  const colados = (Array.isArray(doCard) ? doCard : []).filter((e) => e && (e.tipo !== 'texto' || textoFixoLivre(e)) && /^el-cola[a-z0-9]{1,24}$/.test(String(e.id || '')));
  if (!validos.length && !colados.length) return elementos;
  const lista = [...(elementos || []), ...colados];
  let i = -1;
  lista.forEach((e, k) => { if (e?.tipo === 'foto' && e.camada !== 'frente') i = k; });
  lista.splice(i + 1, 0, ...validos);
  return lista;
}

/**
 * O layout que o editor gravou no modelo, como CSS (Story 3.1, Epic 003, 24/09/2026).
 *
 * Vem por ÚLTIMO no <style> e com !important: o HTML do modelo continua sendo o desenho, e o
 * layout é uma camada por cima — sem layout, nada aqui é escrito e a peça sai idêntica.
 * Vários blocos são centralizados por `translateX(-50%)`; com posição gravada, a centralização
 * sai (x é a borda esquerda, em px da arte). O TEXTO não ganha `top`: a altura dele é a âncora
 * (`--ancora-modelo`), que o ANCORAR já sabe usar — assim o texto continua fugindo do card do
 * autor quando cresce.
 */
/**
 * Elementos que o editor ADICIONA ao modelo (Epic 004, Story 4.1, 25/09/2026). Pedido dele: um
 * editor "tipo Canva" — adicionar retângulo, degradê, textos, logo, card. A pesquisa
 * mostrou que os editores prontos desenham em canvas e
 * quebrariam "prévia = PNG"; então o elemento é um <div> posicionado no mesmo HTML.
 *
 * Cor: token de cor do cliente (vira var(--token), acompanha a marca) ou hexadecimal.
 * `alfa` 0–100 mistura com transparente — é o que faz o degradê "preto → nada" sobre a foto.
 */
// "token|#hex" (28/09/2026, modelo do Figma): a cor da marca, e a do Figma quando o cliente não tem
// aquele token — sem a reserva, o elemento saía transparente num cliente sem "accent".
const COR_OK = /^(#[0-9a-f]{3,8}|[a-z][a-z0-9_-]*(\|#[0-9a-f]{3,8})?)$/i;
/**
 * A cor de cada FORMA, escolhida na peça (30/09/2026). Relato dele num carrossel do Figma: "todos
 * os fundos ficaram pretos e só o último card ficou de outra cor! o certo é todos ficarem
 * editáveis para eu escolher a cor". As cores do estúdio só valiam para os modelos HTML; a forma
 * do Figma seguia a cor do cadastro. `coresElementos`: { idDaForma: cor } — a cor é um token do
 * cliente ("accent") ou um código ("#a70c38"). No degradê, as paradas mudam de cor e mantêm a
 * transparência de cada uma.
 */
function aplicarCoresDasFormas(elementos, coresElementos) {
  if (!coresElementos || !Array.isArray(elementos)) return elementos;
  return elementos.map((el) => {
    const cor = coresElementos[el?.id];
    if (!cor || !COR_OK.test(String(cor))) return el;
    // texto, linha, card do autor e @ (16/10/2026, pedido dele: "poder trocar as cores dos elementos até fora
    // da paleta do cliente") — a cor deles é `cor`; a forma, o preenchimento
    if (['texto', 'linha', 'card', 'arroba'].includes(el.tipo)) return { ...el, cor };
    if (el.tipo !== 'retangulo') return el;
    const f = el.fundo || { tipo: 'cor', alfa: 100 };
    const fundo = f.tipo === 'degrade' ? { ...f, paradas: (f.paradas || []).map((p) => ({ ...p, cor })) } : { ...f, tipo: 'cor', cor };
    return { ...el, fundo };
  });
}

function corCss(cor, alfa = 100) {
  const c = String(cor || '');
  if (c === 'transparente') return 'transparent';
  if (!COR_OK.test(c)) return 'transparent';
  const [tok, reserva] = c.split('|');
  // sem a cor secundária no cadastro, vale o accent do cliente antes da cor do Figma (15/10/2026: na Dra.
  // Tau, o "R$" do Vitrine saía no azul do Dr. Rô)
  const base = c.startsWith('#') ? c : reserva ? (tok === 'text_secondary' ? `var(--text_secondary, var(--accent, ${reserva}))` : `var(--${tok}, ${reserva})`) : `var(--${c})`;
  const a = Math.max(0, Math.min(100, Number.isFinite(Number(alfa)) ? Number(alfa) : 100));
  return a >= 100 ? base : `color-mix(in srgb, ${base} ${a}%, transparent)`;
}

function fundoCss(fundo) {
  if (fundo?.tipo === 'degrade') {
    const paradas = (fundo.paradas || []).map((p) => `${corCss(p.cor, p.alfa)} ${Math.round(Number(p.pos) || 0)}%`);
    return `linear-gradient(${Math.round(Number(fundo.angulo) || 0)}deg, ${paradas.join(', ')})`;
  }
  return corCss(fundo?.cor, fundo?.alfa);
}

const FONTE_DO_PAPEL = { headline: 'var(--headline-font), sans-serif', body: 'var(--body-font), sans-serif', destaque: 'var(--destaque-font), serif' };
const ALINHA = { esquerda: 'left', centro: 'center', direita: 'right' };

/**
 * O que os elementos precisam do cliente: logo, ícone do card, nome e @ (Stories 4.3).
 * Separado do montarHtml para o editor redesenhar ao vivo com a mesma conta.
 */
function contextoDosElementos(clienteId) {
  const asset = (chave) =>
    base.consultarUm("SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = 'assets' AND chave = ?", clienteId, chave)?.valor || '';
  const texto = (chave) =>
    base.consultarUm("SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = 'textos' AND chave = ?", clienteId, chave)?.valor || '';
  const dados = (p) => {
    if (!p) return '';
    const arquivo = p.replace(/^~/, require('node:os').homedir());
    if (!fs.existsSync(arquivo)) return '';
    const ext = path.extname(arquivo).slice(1).toLowerCase();
    return `data:${ext === 'png' ? 'image/png' : 'image/jpeg'};base64,${fs.readFileSync(arquivo).toString('base64')}`;
  };
  const cardUsaLogo = asset('icone_card') === 'logo';
  return {
    // "Sem logo" do cliente vale também para a logo posta pelo editor: a escolha é dele, por
    // cliente ("deixe como escolher a logo ou sem", 24/09/2026).
    logo: asset('logo_topo_ligada') === 'nao' ? '' : dados(asset('logo_topo')),
    // a outra logo do cadastro (a quadrada/ícone): a camada de logo pode usar ela (variante 'icone')
    logoIcone: dados(asset('logo_icone')),
    icone: dados(cardUsaLogo ? asset('logo_icone') || asset('logo_topo') : asset('pfp')),
    cardUsaLogo,
    // Sem "nome exibido" cadastrado, o nome do cliente: card sem nome não é card (Dr. Exemplo Cinco,
    // 26/09/2026, não tinha o token e o card do editor saía vazio).
    nome: texto('autor_nome') || base.consultarUm('SELECT nome FROM cliente WHERE id = ?', clienteId)?.nome || '',
    handle: texto('autor_handle'),
  };
}

/** `--foto-ar` (e `--foto-ar-2`…): largura ÷ altura de cada foto, medida no arquivo. Sem medida, não sai. */
function proporcoesDasFotos(fotoPath, fotosExtras) {
  const ar = (p) => {
    if (!p || typeof p !== 'string' || /^(data:|https?:)/.test(p)) return null;
    try {
      const m = require('./fotos.js').medidas(p.replace(/^~/, require('node:os').homedir()));
      return m?.largura && m?.altura ? m.largura / m.altura : null;
    } catch { return null; }
  };
  const linhas = [];
  const a1 = ar(fotoPath);
  if (a1) linhas.push(`  --foto-ar: ${a1.toFixed(4)};`);
  for (const [k, f] of Object.entries(fotosExtras || {})) {
    const a = /^[2-9]$/.test(k) && ar(f?.caminho);
    if (a) linhas.push(`  --foto-ar-${k}: ${a.toFixed(4)};`);
  }
  return linhas;
}

/**
 * A foto AFASTADA sem corte (22/10/2026, vídeo dele no PC: "no lugar de eu escolher a posição da imagem ela
 * corta a imagem! e não consigo usar"). Antes, abaixo de 100% a foto era o `cover` do recorte ENCOLHIDO por
 * `scale`: ela já vinha cortada na proporção do recorte (o "Inteira" não era inteira), e arrastar mudava a
 * mira — a imagem deslizava dentro da caixa encolhida e a borda sumia.
 * Agora, abaixo de 100%, a caixa fica do tamanho do recorte e a IMAGEM tem o tamanho do `cover` × zoom, sem
 * corte: no zoom do "Inteira" ela cabe toda, a mira (x, y) a coloca no recorte e o deslize (dx, dy) a move
 * inteira. De 100% para cima, nada muda. Roda na prévia e no PNG (é o mesmo HTML); sem `--foto-ar`, nada muda.
 */
const FOTO_SEM_CORTE = `<script>(function(){
  var raiz = document.documentElement;
  function num(nome, padrao){ var v = parseFloat(getComputedStyle(raiz).getPropertyValue(nome)); return isFinite(v) ? v : padrao; }
  function uma(el, k){
    if (!el) return;
    var s = k > 1 ? '-' + k : '';
    var ar = num('--foto-ar' + s, NaN);
    var z = num('--foto-zoom' + s, k > 1 ? num('--foto-zoom', 1) : 1);
    if (!isFinite(ar) || z >= 0.999) {
      if (el.dataset.semCorte) { el.style.removeProperty('background-size'); el.style.removeProperty('transform'); delete el.dataset.semCorte; }
      return;
    }
    var W = el.offsetWidth, H = el.offsetHeight;
    if (!W || !H) return;
    var wc = W / H > ar ? W : H * ar, hc = W / H > ar ? W / ar : H;
    el.style.setProperty('background-size', (wc * z).toFixed(1) + 'px ' + (hc * z).toFixed(1) + 'px', 'important');
    el.style.setProperty('transform', 'none', 'important');
    el.dataset.semCorte = '1';
  }
  function todas(){
    uma(document.querySelector('body > .foto'), 1);
    // (o nome do atributo do fundo desfocado vai partido: o HTML é conferido por ele)
    var FUNDO = 'data-fundo-' + 'da-foto';
    document.querySelectorAll('[data-foto]').forEach(function(c){ var d = [].slice.call(c.children).filter(function(x){ return x.tagName === 'DIV' && !x.hasAttribute(FUNDO); })[0]; uma(d, Number(c.dataset.foto) || 1); });
  }
  window.fotoSemCorte = todas;
  todas();
  addEventListener('load', todas);
  addEventListener('message', function(m){ if (m.data && (m.data.tipo === 'enquadramento' || m.data.tipo === 'fotos-extras')) setTimeout(todas, 0); });
})();</script>`;

/** As variáveis da 2ª foto em diante: { 2: { caminho, zoom, x, y } } → --foto-url-2 … */
function cssDasFotosExtras(fotosExtras, url) {
  const linhas = [];
  const limitar = (v, min, max) => Math.min(max, Math.max(min, Number(v)));
  for (const [k, f] of Object.entries(fotosExtras || {})) {
    if (!/^[2-9]$/.test(k) || !f) continue;
    if (f.caminho) linhas.push(`  --foto-url-${k}: ${url(f.caminho)};`);
    if (Number.isFinite(Number(f.zoom))) linhas.push(`  --foto-zoom-${k}: ${limitar(f.zoom, 0.3, 3).toFixed(3)};`);
    if (Number.isFinite(Number(f.x))) linhas.push(`  --foto-x-${k}: ${limitar(f.x, 0, 100).toFixed(1)}%;`);
    if (Number.isFinite(Number(f.dx))) linhas.push(`  --foto-dx-${k}: ${limitar(f.dx, -100, 100).toFixed(1)}%;`);
    if (Number.isFinite(Number(f.dy))) linhas.push(`  --foto-dy-${k}: ${limitar(f.dy, -100, 100).toFixed(1)}%;`);
    if (Number.isFinite(Number(f.y))) linhas.push(`  --foto-y-${k}: ${limitar(f.y, 0, 100).toFixed(1)}%;`);
    if (Number.isFinite(Number(f.giro)) && Number(f.giro)) linhas.push(`  --foto-giro-${k}: ${limitar(f.giro, -180, 180).toFixed(1)}deg;`);
  }
  return linhas;
}

/**
 * O lado a lado como DUAS fotos editáveis (30/09/2026). Pedido dele: "preciso que seja editável,
 * que eu consiga ajustar as fotos tranquilamente na parte do conteúdo". A primeira versão
 * montava uma imagem só e a peça recebia o resultado pronto — sem como mexer em cada lado.
 * Agora a área da foto se divide em dois recortes: à esquerda a foto 1, à direita a foto 2
 * (--foto-*-2), cada um com zoom e mira próprios; o arrasto e a roda da prévia já escolhem a
 * foto pelo recorte sob o mouse.
 *   - "rosto": cada foto cobre a área INTEIRA e aparece só a sua metade (o rosto dividido);
 *   - "lado": cada foto cobre a SUA metade (as duas inteiras).
 * A mira (x, y) e o deslocamento livre (dx, dy) são os de toda foto — ver DESLIZAR.
 */
function metadesDaFoto(modo) {
  const lado = (k, esquerda) => {
    const v = (nome, padrao) => (k > 1 ? `var(--foto-${nome}-${k}, var(--foto-${nome}${padrao ? `, ${padrao}` : ''}))` : `var(--foto-${nome}${padrao ? `, ${padrao}` : ''})`);
    const faixa = modo === 'rosto' ? `left:${esquerda ? '0' : '-100%'};width:200%` : 'left:0;width:100%';
    return `<div data-foto="${k}" data-metade="${esquerda ? 'esquerda' : 'direita'}" style="position:absolute;top:0;bottom:0;${esquerda ? 'left:0' : 'left:50%'};width:50%;overflow:hidden;pointer-events:none">` +
      `<div style="position:absolute;top:0;height:100%;${faixa};background-image:${v('url')};background-size:cover;` +
      `background-position:${v('x', '50%')} ${v('y', '30%')};transform:scale(${v('zoom', '1')});transform-origin:${v('x', '50%')} ${v('y', '30%')};translate:${v('dx', '0%')} ${v('dy', '0%')}"></div></div>`;
  };
  return lado(1, true) + lado(2, false);
}

function htmlDosElementos(elementos, ctx = {}) {
  const r = { atras: '', frente: '' };
  const n = (v) => Math.round(Number(v) || 0);
  const lista = Array.isArray(elementos) ? elementos : [];
  // A ordem das fotos no layout: a 1ª é a foto de sempre; a 2ª em diante usa --foto-*-N, e cai na
  // 1ª enquanto não tem a sua (o comportamento de antes, sem quebrar modelo nenhum).
  const indiceDaFoto = new Map(lista.filter((x) => x?.tipo === 'foto').map((x, i) => [x.id, i + 1]));
  for (const el0 of lista) {
    // Texto preso a uma forma (29/09/2026): a caixa sai da FORMA, não do que ficou gravado no
    // texto — arrastar a faixa no editor leva o texto junto, e ele segue no meio dela.
    const forma = el0?.tipo === 'texto' && el0.sobre ? lista.find((f) => f?.id === el0.sobre && f.visivel !== false) : null;
    const el = forma ? { ...el0, ...require('./texto-na-forma.js').caixaNaForma(el0, forma) } : el0;
    if (!/^el-[a-z0-9]+$/.test(el?.id || '') || el.visivel === false) continue;
    // Girar (pacote "formas e imagens", 26/09/2026): pelo centro, como no Canva.
    const giro = el.rotacao ? [`transform:rotate(${n(el.rotacao)}deg)`, 'transform-origin:center'] : [];
    const pos = ['position:absolute', `left:${n(el.x)}px`, `top:${n(el.y)}px`, 'pointer-events:none', ...giro];
    const opac = el.opacidade !== undefined && el.opacidade < 100 ? [`opacity:${Math.max(0, n(el.opacidade)) / 100}`] : [];
    // Mesclagem no editor de layout (15/10/2026, Story 8.20): os mesmos modos do estúdio, gravados no modelo.
    if (el.mesclagem && el.mesclagem !== 'normal' && MODOS_DE_MESCLAGEM.includes(el.mesclagem)) opac.push(`mix-blend-mode:${el.mesclagem}`);
    // Sombra: caixa (box-shadow) na forma; contorno do desenho (drop-shadow) em logo, imagem e linha,
    // que têm fundo transparente — box-shadow ali faria um retângulo cinza em volta.
    const s = el.sombra;
    const sombraCaixa = s ? [`box-shadow:${n(s.dist)}px ${n(s.dist)}px ${n(s.desfoque)}px rgba(0,0,0,${n(s.alfa) / 100})`] : [];
    const sombraDesenho = s ? [`filter:drop-shadow(${n(s.dist)}px ${n(s.dist)}px ${n(s.desfoque / 2)}px rgba(0,0,0,${n(s.alfa) / 100}))`] : [];
    // o texto preso a uma forma diz qual (22/10/2026): a tela liga e desliga o retângulo do modelo por ele
    const attrs = `class="el-adicionado el-${el.tipo}" data-elemento="${el.id}" data-adicionado${forma ? ` data-sobre="${forma.id}"` : ''}`;
    let div = '';
    if (el.tipo === 'retangulo') {
      const c = el.contorno;
      const estilo = [...pos, `width:${n(el.largura)}px`, `height:${n(el.altura)}px`, `background:${fundoCss(el.fundo)}`,
        el.forma === 'elipse' ? 'border-radius:50%'
          : Array.isArray(el.raios) && el.raios.length === 4 ? `border-radius:${el.raios.map((v) => `${n(v)}px`).join(' ')}`
          : el.raio ? `border-radius:${n(el.raio)}px` : '',
        c?.espessura ? `border:${n(c.espessura)}px solid ${corCss(c.cor)}` : '', 'box-sizing:border-box',
        // desfoque do Figma (29/09/2026): de fundo = vidro (o que está atrás desfoca); da camada = a forma
        el.desfoque?.tipo === 'fundo' ? `backdrop-filter:blur(${n(el.desfoque.raio)}px);-webkit-backdrop-filter:blur(${n(el.desfoque.raio)}px)` : '',
        el.desfoque?.tipo === 'camada' ? `filter:blur(${n(el.desfoque.raio)}px)` : '',
        ...sombraCaixa, ...opac].filter(Boolean).join(';');
      div = `<div ${attrs} style="${estilo}"></div>`;
    } else if (el.tipo === 'linha') {
      // Linha com seta opcional, em SVG: a caixa tem a altura da ponta para a seta caber.
      const L = Math.max(1, n(el.largura));
      const e2 = Math.max(1, n(el.espessura) || 4);
      const ponta = e2 * 3;
      const h = Math.max(e2, el.seta && el.seta !== 'nenhuma' ? ponta * 2 : e2);
      const meio = h / 2;
      const cor = corCss(el.cor || 'text_primary');
      const x1 = el.seta === 'inicio' || el.seta === 'ambas' ? ponta : 0;
      const x2 = el.seta === 'fim' || el.seta === 'ambas' ? L - ponta : L;
      const setaFim = x2 < L ? `<path d="M${L - ponta} ${meio - ponta} L${L} ${meio} L${L - ponta} ${meio + ponta}Z" fill="${cor}"/>` : '';
      const setaIni = x1 > 0 ? `<path d="M${ponta} ${meio - ponta} L0 ${meio} L${ponta} ${meio + ponta}Z" fill="${cor}"/>` : '';
      const estilo = [...pos, `width:${L}px`, `height:${h}px`, ...sombraDesenho, ...opac].join(';');
      div = `<div ${attrs} style="${estilo}"><svg width="${L}" height="${h}" viewBox="0 0 ${L} ${h}" style="display:block;overflow:visible">` +
        `<line x1="${x1}" y1="${meio}" x2="${x2}" y2="${meio}" stroke="${cor}" stroke-width="${e2}" stroke-linecap="round"/>${setaFim}${setaIni}</svg></div>`;
    } else if (el.tipo === 'imagem') {
      // Imagem livre (selo, ícone, foto recortada): arquivo em dados/elementos; sumiu, não sai.
      const src = require('./imagens-de-elemento.js').dados(el.arquivo);
      if (!src) continue;
      const estilo = [...pos, `width:${n(el.largura)}px`, `height:${n(el.altura)}px`, 'overflow:hidden',
        el.forma === 'circulo' ? 'border-radius:50%' : el.raio ? `border-radius:${n(el.raio)}px` : '',
        ...(el.forma === 'circulo' || el.raio ? sombraCaixa : sombraDesenho), ...opac].filter(Boolean).join(';');
      div = `<div ${attrs} style="${estilo}"><img src="${src}" alt="" style="width:100%;height:100%;display:block;object-fit:${el.ajuste === 'conter' ? 'contain' : 'cover'}"></div>`;
    } else if (el.tipo === 'texto' && /^(titulo|apoio)_[0-9]+$/.test(el.slot || '')) {
      // Story 4.2: um campo NOVO da copy. O tamanho vai por --corpo-<slot> para o "tamanho" do
      // estúdio mandar; o peso é inline, e o do estúdio (com !important) vence.
      // fonte fixa (do Figma) na frente; a do papel do cliente de reserva, se o arquivo faltar
      const papel = FONTE_DO_PAPEL[el.fonte] || FONTE_DO_PAPEL.headline;
      const familia = el.familia && /^[\p{L}\p{N} ._&'-]{1,60}$/u.test(el.familia) ? `'${el.familia}', ${papel}` : papel;
      const estilo = [...pos, `width:${n(el.largura)}px`, `font-family:${familia}`,
        // o texto que ESTE card moveu (07/10/2026): `translate` soma por cima de left/top, da forma
        // em que está preso e do giro — a mesma variável na prévia e no PNG
        `translate:var(--dx-${el.slot}, 0px) var(--dy-${el.slot}, 0px)`,
        `font-weight:${n(el.peso) || 400}`, `font-size:var(--corpo-${el.slot}, ${Math.round((Number(el.corpo) || 48) * 10) / 10}px)`, 'line-height:1.15',
        // texto de largura automática no Figma (15/10/2026): não quebra — só nas quebras que o texto tem
        el.umaLinha ? 'white-space:pre' : '',
        `color:${corCss(el.cor)}`, `text-align:${ALINHA[el.alinhamento] || 'center'}`,
        el.caixaAlta ? 'text-transform:uppercase' : '',
        // no meio da forma, na vertical: a caixa tem a altura dela e o texto centra dentro
        ...(forma ? ['display:flex', 'flex-direction:column', 'justify-content:center', `height:${n(el.altura)}px`, 'box-sizing:border-box'] : []),
        // a caixa tem o tamanho de verdade (29/09/2026): a seleção do editor mostra ela inteira
        ...(!forma && el.altura ? [`height:${n(el.altura)}px`, 'box-sizing:border-box'] : []),
        ...opac].filter(Boolean).join(';');
      // uma linha (largura automática do Figma): a altura é a da linha — não encolhe pela ALTURA. Cabe pela
      // LARGURA (27/10/2026): a quebra é fixa, então a fonte da marca mais larga que a do arquivo só alarga a
      // linha — no Onboarding 01, 848 px de Inter numa caixa de 741, o título saindo da forma.
      const caber = el.umaLinha ? (el.largura ? ` data-caber-largura="${n(el.largura)}"` : '') : el.altura ? ` data-caber-altura="${n(el.altura)}"` : '';
      // texto fixo do modelo ("ARRASTE PARA O LADO") não se move na tela de conteúdo
      const movel = el.fixo ? '' : ` data-movel="${el.slot}"`;
      // Preso: a caixa de fora é a da forma e centra; o texto (com o realce, os <span>) vai num
      // bloco dentro — com flex direto nele, cada <span> viraria uma linha.
      div = forma
        ? `<div ${attrs}${movel} style="${estilo}"><div data-slot="${el.slot}"${caber} style="width:100%">${marcarTexto(el.exemplo || '')}</div></div>`
        : `<div ${attrs}${movel} data-slot="${el.slot}"${caber} style="${estilo}">${marcarTexto(el.exemplo || '')}</div>`;
    } else if (el.tipo === 'arroba') {
      // O @ do cliente (28/09/2026, carrossel do Figma): o do cadastro, com o estilo do Figma — o @ da
      // médica do arquivo nunca vai gravado na arte de outro cliente. Sem @ cadastrado, não sai.
      if (!ctx.handle) continue;
      const estilo = [...pos, `width:${n(el.largura)}px`, `font-family:${FONTE_DO_PAPEL[el.fonte] || FONTE_DO_PAPEL.body}`,
        `font-weight:${n(el.peso) || 400}`, `font-size:${n(el.corpo) || 26}px`, 'line-height:1.2', 'white-space:nowrap',
        `color:${corCss(el.cor || 'text_primary')}`, `text-align:${ALINHA[el.alinhamento] || 'center'}`,
        el.caixaAlta ? 'text-transform:uppercase' : '', el.letra ? `letter-spacing:${n(el.letra) / 100}em` : '', ...opac].filter(Boolean).join(';');
      div = `<div ${attrs} style="${estilo}">${escapar(ctx.handle)}</div>`;
    } else if (el.tipo === 'foto') {
      // A foto do cliente num recorte (28/09/2026, modelo do Figma): a mesma --foto-url e o mesmo
      // enquadramento (zoom e mira) da foto de fundo — o estúdio mexe nela do jeito de sempre.
      const estilo = [...pos, `width:${n(el.largura)}px`, `height:${n(el.altura)}px`, 'overflow:hidden',
        el.forma === 'circulo' ? 'border-radius:50%' : el.raio ? `border-radius:${n(el.raio)}px` : '',
        ...sombraCaixa, ...opac].filter(Boolean).join(';');
      const k = indiceDaFoto.get(el.id) || 1;
      const v = (nome, padrao) => (k > 1 ? `var(--foto-${nome}-${k}, var(--foto-${nome}${padrao ? `, ${padrao}` : ''}))` : `var(--foto-${nome}${padrao ? `, ${padrao}` : ''})`);
      div = ctx.divisao && k === 1
        ? `<div ${attrs} style="${estilo}">${metadesDaFoto(ctx.divisao)}</div>`
        : `<div ${attrs} data-foto="${k}" style="${estilo}">${ctx.afastadas?.has(k) ? FUNDO_DESFOCADO(v('url'), '') : ''}<div style="position:absolute;inset:0;background-image:${v('url')};background-size:cover;` +
          `background-position:${v('x', '50%')} ${v('y', '30%')};transform:scale(${v('zoom', '1')});transform-origin:${v('x', '50%')} ${v('y', '30%')};translate:${v('dx', '0%')} ${v('dy', '0%')};${cssDoGiro(v('giro', '0deg'), el.largura, el.altura)}"></div></div>`;
    } else if (el.tipo === 'logo') {
      // Story 4.3: sem logo (cliente sem arquivo ou "Sem logo"), o elemento não sai.
      // a variante 'icone' (22/10/2026) usa a logo quadrada do cadastro; sem ela, a principal
      const src = el.variante === 'icone' ? ctx.logoIcone || ctx.logo : ctx.logo;
      if (!src) continue;
      const estilo = [...pos, `height:${n(el.altura)}px`, ...sombraDesenho, ...opac].join(';');
      div = `<div ${attrs} style="${estilo}"><img src="${src}" alt="" style="height:100%;width:auto;display:block"></div>`;
    } else if (el.tipo === 'card') {
      // Story 4.3: o card do cliente — retrato redondo (ou a logo, se o cliente escolheu logo no
      // card: aí sem máscara, com a proporção dela), nome e @. data-slot: na capa, o que o estúdio
      // escreve vence; nos outros modelos, vem o do cadastro do cliente.
      const h = n(el.altura) || 72;
      const icone = !ctx.icone ? ''
        : ctx.cardUsaLogo
          ? `<img src="${ctx.icone}" alt="" style="height:${h}px;width:auto;display:block;flex:none">`
          : `<div style="width:${h}px;height:${h}px;border-radius:50%;flex:none;background:url(${ctx.icone}) center/cover no-repeat"></div>`;
      const quem = ctx.cardUsaLogo ? '' : `<div style="line-height:1.2">` +
        `<div data-slot="autor_nome" style="font:600 ${Math.round(h * 0.42)}px var(--body-font), sans-serif">${escapar(ctx.nome || '')}</div>` +
        `<div data-slot="autor_handle" style="font:400 ${Math.round(h * 0.32)}px var(--body-font), sans-serif;opacity:.85">${escapar(ctx.handle || '')}</div></div>`;
      const estilo = [...pos, 'display:flex', 'align-items:center', `gap:${Math.round(h * 0.22)}px`, `color:${corCss(el.cor || 'text_primary')}`, ...sombraDesenho, ...opac].join(';');
      div = `<div ${attrs} style="${estilo}">${icone}${quem}</div>`;
    } else {
      continue;
    }
    if (el.camada === 'frente') r.frente += div;
    else r.atras += div;
  }
  return r;
}

/**
 * Estilo de cada texto do MODELO (pacote "texto completo" do editor, 26/09/2026). Pedido dele: o
 * editor "sair 100%" — e os textos que vêm no modelo só se moviam. Aqui: cor, fonte da marca,
 * peso, alinhamento, caixa alta, espaço entre letras e linhas, sombra, contorno e a cor da
 * palavra destacada (*palavra* vira <em>). Vale também para o texto adicionado no editor.
 *
 * Com !important para vencer o seletor de cada modelo; o peso escolhido no ESTÚDIO vem depois
 * (cssDosPesos) e ganha deste — a peça manda mais que o modelo. O tamanho vai por variável
 * (--corpo-<campo>), também abaixo do da peça.
 */
const FONTE_DO_ESTILO = { headline: 'var(--headline-font), sans-serif', body: 'var(--body-font), sans-serif', destaque: 'var(--destaque-font), serif' };
function cssDosEstilos(estilos) {
  const regras = [];
  const n = (v) => Math.round(Number(v) || 0);
  for (const [slot, e] of Object.entries(estilos || {})) {
    if (!/^[a-z0-9_]+$/.test(slot) || !e || typeof e !== 'object') continue;
    const d = [];
    if (e.cor) d.push(`color: ${corCss(e.cor)}`);
    if (FONTE_DO_ESTILO[e.fonte]) d.push(`font-family: ${FONTE_DO_ESTILO[e.fonte]}`);
    if (e.peso) d.push(`font-weight: ${n(e.peso)}`);
    if (ALINHA[e.alinhamento]) d.push(`text-align: ${ALINHA[e.alinhamento]}`);
    if (e.caixaAlta === true) d.push('text-transform: uppercase');
    if (e.caixaAlta === false) d.push('text-transform: none');
    if (e.letra !== undefined) d.push(`letter-spacing: ${n(e.letra) / 100}em`);
    if (e.linha) d.push(`line-height: ${n(e.linha) / 100}`);
    if (e.sombra) d.push(`text-shadow: ${n(e.sombra.dist)}px ${n(e.sombra.dist)}px ${n(e.sombra.desfoque)}px rgba(0,0,0,${n(e.sombra.alfa) / 100})`);
    if (e.contorno?.espessura) d.push(`-webkit-text-stroke: ${n(e.contorno.espessura)}px ${corCss(e.contorno.cor)}`, 'paint-order: stroke fill');
    if (d.length) regras.push(`[data-slot="${slot}"] { ${d.map((x) => `${x} !important`).join('; ')}; }`);
    if (e.corRealce) regras.push(`[data-slot="${slot}"] em { color: ${corCss(e.corRealce)} !important; }`);
  }
  return regras.join('\n');
}

/**
 * Peso da fonte de cada texto, escolhido na peça (25/09/2026).
 *
 * Ele reclamou, testando o carrossel: "todas as fontes estão vindo em bold" — o texto do
 * tpl-carrossel-01 é 700 fixo. Aqui a peça escolhe o peso por texto (`{ texto: 300 }`), e a
 * regra vai por `data-slot` com !important para vencer o peso que cada modelo escreve no seu
 * seletor. Sem escolha, nenhuma linha é escrita: o PNG sai idêntico ao de antes. O <em> e o
 * <b> de dentro do texto têm regra própria e continuam com o peso do realce.
 *
 * Só aceita os pesos do CSS (100…900): o que a tela oferece são os pesos que a fonte da marca
 * TEM cadastrados — peso sem arquivo o navegador não inventa, e o botão não mudaria nada.
 */
/**
 * A fonte de cada texto escolhida NA PEÇA (29/09/2026, pedido dele: "poder alterar a fonte na hora
 * que estou editando o conteúdo"): { titulo_1: 'destaque' } usa a fonte do papel da marca;
 * { titulo_1: 'familia:Playfair Display' } usa essa família (embutida em fontesEmbutidas). Vence o
 * que o modelo escreve (!important), como o peso.
 */
const FAMILIA_OK = /^[\p{L}\p{N} ._&'-]{1,60}$/u;
function cssDasFontes(fontes) {
  if (!fontes || typeof fontes !== 'object') return '';
  const papel = { headline: 'var(--headline-font), sans-serif', body: 'var(--body-font), sans-serif', destaque: 'var(--destaque-font), serif' };
  const regras = [];
  for (const [slot, f] of Object.entries(fontes)) {
    if (!/^[a-z0-9_]+$/.test(slot) || !f) continue;
    const familia = /^familia:(.+)$/.exec(String(f))?.[1];
    const css = familia ? (FAMILIA_OK.test(familia) ? `'${familia}', ${papel.headline}` : null) : papel[f];
    if (css) regras.push(`[data-slot="${slot}"] { font-family: ${css} !important; }`);
  }
  return regras.join('\n');
}
const familiasDasFontes = (fontes) => Object.values(fontes || {}).map((f) => /^familia:(.+)$/.exec(String(f))?.[1]).filter((f) => f && FAMILIA_OK.test(f));

function cssDosPesos(pesos) {
  if (!pesos || typeof pesos !== 'object') return '';
  const regras = [];
  for (const [slot, peso] of Object.entries(pesos)) {
    const n = Number(peso);
    if (!/^[a-z0-9_]+$/.test(slot) || !Number.isInteger(n) || n < 100 || n > 900 || n % 100) continue;
    regras.push(`[data-slot="${slot}"] { font-weight: ${n} !important; }`);
  }
  return regras.join('\n');
}

/**
 * O que a PEÇA mudou por cima do modelo: logo e seta soltas (25/09/2026).
 *
 * Ele pediu "colocar a logo onde eu quiser" e poder "colocar essa seta ou remover ela" no
 * carrossel — decisão desta peça, não do modelo (o modelo calibrado continua intacto). Só
 * logo e seta entram aqui: o texto já tem a posição e a ordem dele, e bloco desconhecido
 * vindo da tela é descartado em vez de virar CSS. Por bloco, o que a peça diz vence o modelo.
 */
const SOLTOS = ['logo', 'seta'];
function layoutDaPeca(doModelo, soltos) {
  const junto = { ...(doModelo || {}) };
  for (const el of SOLTOS) {
    const p = soltos?.[el];
    if (!p || typeof p !== 'object') continue;
    const limpo = {};
    for (const k of ['x', 'y', 'largura', 'altura']) {
      if (p[k] !== undefined && p[k] !== null && Number.isFinite(Number(p[k]))) limpo[k] = Math.round(Number(p[k]));
    }
    if (typeof p.visivel === 'boolean') limpo.visivel = p.visivel;
    if (Object.keys(limpo).length) junto[el] = { ...(junto[el] || {}), ...limpo };
  }
  return junto;
}

function cssDoLayout(layout) {
  if (!layout || typeof layout !== 'object') return '';
  const px = (v) => (Number.isFinite(Number(v)) ? `${Math.round(Number(v))}px` : null);
  const regras = [];
  for (const [elemento, l] of Object.entries(layout)) {
    if (!l || typeof l !== 'object' || !/^[a-z-]+$/.test(elemento)) continue;
    const seletor = `[data-elemento="${elemento}"]`;
    if (l.visivel === false) {
      regras.push(`${seletor} { display: none !important; }`);
      continue;
    }
    const d = [];
    if (px(l.x) !== null) d.push(`left: ${px(l.x)} !important`, 'right: auto !important', 'transform: none !important');
    if (elemento !== 'texto' && px(l.y) !== null) d.push(`top: ${px(l.y)} !important`, 'bottom: auto !important');
    if (px(l.largura) !== null) d.push(`width: ${px(l.largura)} !important`);
    if (elemento !== 'texto' && px(l.altura) !== null) d.push(`height: ${px(l.altura)} !important`);
    if (d.length) regras.push(`${seletor} { ${d.join('; ')}; }`);
    // A altura do TEXTO é a da caixa atrás dele, não a do bloco: quem aplica é o ESTICAR.
    if (elemento === 'texto' && px(l.altura) !== null) regras.push(`:root { --caixa-altura: ${px(l.altura)}; }`);
  }
  return regras.join('\n');
}

/**
 * Mede a peça na página viva, antes de virar imagem.
 *
 * São as três perguntas que não dá para responder olhando o PNG depois:
 * o texto coube? a fonte pedida foi aplicada? o contraste dá?
 */
const MEDICAO = `() => {
  const medidas = { slots: [], fontes: [] };

  for (const el of document.querySelectorAll('[data-slot]')) {
    const estilo = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    // scrollHeight > clientHeight só é transbordo quando a caixa REALMENTE corta o
    // conteúdo. Com overflow visible não corta — e line-height abaixo de 1, que é a
    // marca do Dr. Exemplo (0.96), faz o glifo vazar a caixa de linha por construção:
    // medido em 13/09/2026, a headline de duas linhas deu 138px de conteúdo em 131px
    // de caixa. Sem esta condição, toda peça desse cliente seria reprovada.
    const cortaMesmo = estilo.overflow !== 'visible' || estilo.overflowY !== 'visible';
    medidas.slots.push({
      slot: el.dataset.slot,
      texto: el.textContent.trim(),
      transbordou: cortaMesmo &&
        (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1),
      // Fora da tela conta como transbordo: o corte pela borda é invisível no DOM.
      forae: r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1,
      familia: estilo.fontFamily,
      tamanho: estilo.fontSize,
      cor: estilo.color,
      // Quanto da arte o bloco ocupa e onde ele começa. É com isto que se escreve
      // regra de composição ("a headline não passa de 30% da capa", "não sobe além
      // da metade, onde está o rosto") — sair da tela é só o caso extremo, e uma
      // copy comprida estraga a peça muito antes disso.
      alturaRelativa: +(r.height / innerHeight).toFixed(3),
      topoRelativo: +(r.top / innerHeight).toFixed(3),
    });
  }

  // document.fonts.check responde se a família REALMENTE está disponível — é o
  // que pega o fallback silencioso do navegador.
  for (const el of document.querySelectorAll('[data-slot]')) {
    const estilo = getComputedStyle(el);
    const familia = estilo.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
    medidas.fontes.push({
      slot: el.dataset.slot,
      pedida: familia,
      disponivel: document.fonts.check(\`\${estilo.fontWeight} 16px "\${familia}"\`),
    });
  }

  return medidas;
}`;

/**
 * Encolher o texto até caber na ALTURA da caixa dele (28/09/2026, modelo do Figma): o texto que
 * veio do Figma guarda a altura da caixa; na fonte da marca (mais larga que a do arquivo) ele
 * quebrava em mais linhas e passava por cima do que vem embaixo — o "consulta." do fechamento da
 * Dra. Exemplo em cima do card. Encolhe até caber, com piso de metade do corpo: menos que isso é
 * frase longa demais, não ajuste.
 *
 * 🔴 UMA função para o PNG e para a prévia (08/10/2026). Ela vivia só dentro do AJUSTAR, que é do
 * PNG: a prévia mostrava o texto no tamanho cheio, passando da caixa, e o arquivo saía com ele
 * menor — "o card que fiz e o que foi exportado, completamente diferente". Medido na demanda da
 * Dra. Quarta: 72 px na tela, 60 px no PNG. O que se vê tem que ser o que sobe.
 *
 * Roda de novo a cada mudança de texto, então parte sempre do tamanho que o modelo deu.
 */
const CABER = `() => {
  const feitos = [];
  // a linha mais longa, não a caixa: com text-align center e white-space pre o texto transborda para os
  // dois lados e o scrollWidth fica preso ao clientWidth (o mesmo achado do AJUSTAR)
  const larguraDaLinha = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; };
  for (const el of document.querySelectorAll('[data-caber-largura]')) {
    if (el.dataset.corpoDoModelo === undefined) el.dataset.corpoDoModelo = el.style.fontSize;
    else el.style.fontSize = el.dataset.corpoDoModelo;
    const alvo = parseFloat(el.dataset.caberLargura);
    const inicial = parseFloat(getComputedStyle(el).fontSize);
    const piso = Math.max(12, Math.floor(inicial * 0.5));
    let tamanho = inicial;
    // largura é quase linear no corpo: corpo × alvo ÷ largura acerta de primeira
    for (let volta = 0; volta < 12 && larguraDaLinha(el) > alvo + 1; volta++) {
      const proposto = Math.max(piso, Math.floor(tamanho * (alvo / larguraDaLinha(el))));
      if (proposto >= tamanho) break;
      tamanho = proposto;
      el.style.fontSize = tamanho + 'px';
    }
    if (tamanho !== inicial) feitos.push({ slot: el.dataset.slot || el.className, de: Math.round(inicial), para: Math.round(tamanho), largura: Math.round(larguraDaLinha(el)), coube: larguraDaLinha(el) <= alvo + 1 });
  }
  for (const el of document.querySelectorAll('[data-caber-altura]')) {
    // O tamanho do modelo mora no próprio style do elemento (font-size: var(--corpo-slot, 72px)):
    // guarda-se na primeira passada e volta-se a ele — limpar o inline apagaria o tamanho.
    if (el.dataset.corpoDoModelo === undefined) el.dataset.corpoDoModelo = el.style.fontSize;
    else el.style.fontSize = el.dataset.corpoDoModelo;
    const alvo = parseFloat(el.dataset.caberAltura);
    const inicial = parseFloat(getComputedStyle(el).fontSize);
    const piso = Math.max(12, Math.floor(inicial * 0.5));
    let tamanho = inicial;
    for (let volta = 0; volta < 12 && el.scrollHeight > alvo + 1; volta++) {
      const proposto = Math.max(piso, Math.floor(tamanho * Math.sqrt(alvo / el.scrollHeight)));
      if (proposto >= tamanho) break;
      tamanho = proposto;
      el.style.fontSize = tamanho + 'px';
    }
    if (tamanho !== inicial) feitos.push({ slot: el.dataset.slot || el.className, de: Math.round(inicial), para: Math.round(tamanho), altura: Math.round(el.scrollHeight), coube: el.scrollHeight <= alvo + 1 });
  }
  return feitos;
}`;

/**
 * A ALTURA da caixa atrás do texto (05/10/2026, pedido dele: "gostaria de poder mudar a altura
 * da caixa que fica atrás do texto! só consigo mudar a largura dela").
 *
 * Vem do editor como `layout.texto.altura` e chega aqui como `--caixa-altura`. Roda no começo do
 * ancorar — na prévia e no PNG, a MESMA função —, porque a altura muda onde o bloco se apoia e
 * se ele invade o card do autor. Os modelos têm dois tipos de caixa:
 *   - `.faixa` atrás do destaque (Modelo 01 e a base): a faixa ganha a altura pedida e continua
 *     centrada no mesmo ponto.
 *   - o próprio FUNDO dos itens da pilha (Modelo 02): o respiro de cima e o de baixo mudam pela
 *     metade cada um — o texto fica no meio da caixa. Encolher para até o respiro zerar; abaixo
 *     disso o texto cortaria, e o texto manda mais que o número.
 * Sem a variável, tudo volta ao CSS do modelo (o estilo inline marcado é limpo antes).
 */
const ESTICAR = `() => {
  const pilha = document.querySelector('.pilha');
  if (!pilha) return;
  for (const el of pilha.querySelectorAll('[data-esticado]')) {
    el.style.paddingTop = ''; el.style.paddingBottom = ''; el.style.height = ''; el.style.top = '';
    delete el.dataset.esticado;
  }
  const alvo = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--caixa-altura'));
  if (!Number.isFinite(alvo) || alvo <= 0) return;
  const faixa = pilha.querySelector('.faixa');
  if (faixa) {
    const e = getComputedStyle(faixa);
    if (e.display === 'none') return;
    const h0 = faixa.getBoundingClientRect().height;
    faixa.style.top = ((parseFloat(e.top) || 0) + (h0 - alvo) / 2) + 'px';
    faixa.style.height = alvo + 'px';
    faixa.dataset.esticado = '1';
    return;
  }
  const comFundo = [...pilha.children]
    .filter((el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  if (!comFundo.length) return;
  const primeiro = comFundo[0];
  const ultimo = comFundo[comFundo.length - 1];
  const extra = alvo - (ultimo.getBoundingClientRect().bottom - primeiro.getBoundingClientRect().top);
  const pt = parseFloat(getComputedStyle(primeiro).paddingTop) || 0;
  const pb = parseFloat(getComputedStyle(ultimo).paddingBottom) || 0;
  primeiro.style.paddingTop = Math.max(0, pt + extra / 2) + 'px';
  ultimo.style.paddingBottom = Math.max(0, pb + extra / 2) + 'px';
  primeiro.dataset.esticado = '1';
  ultimo.dataset.esticado = '1';
}`;

/**
 * O script que só existe na PRÉVIA, nunca no PNG.
 *
 * Ele resolve duas coisas que não dá para fazer com imagem: trocar o texto sem
 * esperar dois segundos por um render novo, e arrastar o bloco do destaque para
 * achar a altura certa vendo o resultado. A posição encontrada volta para a tela e
 * é gravada na peça — o PNG final sai igual ao que se viu aqui.
 */
const VIVO = `<style>
  /* Só na prévia: mostra o que pode ser arrastado. No PNG este bloco não existe,
     então nenhum contorno vaza para a arte entregue. */
  [data-arrastavel] { transition: outline-color .12s; outline: 2px solid transparent; outline-offset: 6px; }
  [data-arrastavel]:hover { outline-color: rgba(255,255,255,.35); border-radius: 4px; }
</style>
<script>
  const escapar = (t) => t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  // a MESMA marcação do motor (peso, cor, sublinhado e tamanho do trecho): o texto da função vem de fora
  const marcar = ${String(marcarTexto)};

  const larguraDoTexto = (el) => {
    const r = document.createRange(); r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  };

  // Mesmo ajuste do render: sem repeti-lo aqui, a prévia mostraria o texto
  // estourando a faixa e o PNG sairia diferente do que se viu.
  // A foto AFASTADA na prévia (15/10/2026): o mesmo fundo desfocado que o motor põe no PNG
  // (FUNDO_DESFOCADO), criado e tirado na hora em que o zoom passa de 1 — sem remontar a prévia.
  window.__fundoDaFoto = window.__fundoDaFoto || {};
  function fundoDaFotoAfastada(k, zoom, fundo) {
    if (fundo !== undefined) window.__fundoDaFoto[k] = fundo;
    const querFundo = zoom < 0.999 && window.__fundoDaFoto[k] !== 'cor';
    const caixa = k > 1 ? document.querySelector('[data-foto="' + k + '"]') : (document.querySelector('[data-foto="1"]') || document.querySelector('body > .foto'));
    if (!caixa) return;
    const recorte = caixa.hasAttribute('data-foto');
    const atual = recorte ? caixa.querySelector(':scope > [data-fundo-da-foto]') : (caixa.previousElementSibling && caixa.previousElementSibling.hasAttribute('data-fundo-da-foto') ? caixa.previousElementSibling : null);
    if (!querFundo) { if (atual) atual.remove(); return; }
    if (atual) return;
    const d = document.createElement('div');
    d.setAttribute('data-fundo-da-foto', '');
    if (!recorte) d.className = 'foto-fundo';
    const url = recorte ? (k > 1 ? 'var(--foto-url-' + k + ', var(--foto-url))' : 'var(--foto-url)') : 'var(--foto-url)';
    d.style.cssText = 'position:absolute;inset:-60px;background-image:' + url + ';background-size:cover;background-position:center;filter:blur(36px) saturate(1.05) brightness(.9);pointer-events:none';
    if (recorte) caixa.prepend(d); else caixa.before(d);
  }
  window.fundoDaFotoAfastada = fundoDaFotoAfastada;

  function ajustar() {
    const naoCoube = [];
    for (const el of document.querySelectorAll('[data-ajustar]')) {
      const alvo = parseFloat(el.dataset.ajustar);
      const inicial = parseFloat(el.dataset.corpoBase || getComputedStyle(el).fontSize);
      el.dataset.corpoBase = inicial;
      let t = inicial;
      el.style.fontSize = t + 'px';
      // Mesma conta do render — piso absoluto e redução proporcional. Se as duas
      // divergirem, a prévia mente sobre o PNG. Ver o comentário em AJUSTAR.
      const piso = 48;
      for (let volta = 0; volta < 12; volta++) {
        const w = larguraDoTexto(el);
        if (w <= alvo) break;
        const proposto = Math.max(piso, Math.floor(t * (alvo / w)));
        if (proposto >= t) break;
        t = proposto; el.style.fontSize = t + 'px';
      }
      // A prévia precisa AVISAR o que não couber. Antes ela só mostrava o texto
      // saindo pela borda, sem uma palavra — e quem olha acha que é o modelo que
      // está quebrado, não a frase que é longa demais.
      naoCoube.push({ slot: el.dataset.slot || '', coube: larguraDoTexto(el) <= alvo, de: inicial, para: t });
    }
    // a altura da caixa: a MESMA função do PNG (ver CABER) — sem ela a prévia mentia o tamanho
    for (const a of (${CABER})()) naoCoube.push({ slot: a.slot, coube: a.coube, de: a.de, para: a.para });
    parent.postMessage({ tipo: 'ajuste', valor: naoCoube }, '*');
    ancorar();
  }

  function ancorar() {
    const pilha = document.querySelector('.pilha');
    if (!pilha) return;
    (${ESTICAR})();
    const destaque =
      pilha.querySelector('[data-item="destaque"]') || pilha.querySelector('[data-item="headline"]');
    if (!destaque) return;
    const off = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--destaque-offset')) || 0;
    const escolhida = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ancora-y'));
    const ancora = Number.isFinite(escolhida) ? escolhida : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ancora-modelo')) || parseFloat(pilha.dataset.ancora) || 1155;
    const autor = document.querySelector('.autor');
    // Sem faixa, a âncora é o RODAPÉ do bloco: ver o comentário em ANCORAR. As
    // duas contas têm que ser a mesma, senão a prévia mente sobre o PNG.
    // Com a posição gravada pelo editor, manda a âncora gravada — mesmo sem faixa (Story 3.1).
  const semFaixa = document.body.classList.contains('faixa-nenhuma') && !document.body.classList.contains('layout-ancora');

    pilha.style.top = '0px';
    let topo;
    if (semFaixa && autor) {
      topo = autor.getBoundingClientRect().top - 36 - pilha.getBoundingClientRect().height + off;
    } else {
      const dentro = destaque.getBoundingClientRect().top - pilha.getBoundingClientRect().top;
      topo = ancora + off - dentro;
    }
    pilha.style.top = topo + 'px';

    // Mesma regra do render: o bloco não cobre o card do autor.
    if (autor) {
      const excesso = pilha.getBoundingClientRect().bottom - (autor.getBoundingClientRect().top - 30);
      if (excesso > 0) pilha.style.top = (topo - excesso) + 'px';
    }
  }

  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.tipo === 'valores') {
      for (const [slot, valor] of Object.entries(m.valores)) {
        const el = document.querySelector('[data-slot="' + slot + '"]');
        if (el) el.innerHTML = marcar(String(valor ?? ''));
      }
      // Mesma razão da primeira medida: sem a fonte pronta, a conta sai errada.
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustar);
      else ajustar();
    }
    if (m.tipo === 'offset') {
      document.documentElement.style.setProperty('--destaque-offset', m.valor + 'px');
      ancorar();
    }
    if (m.tipo === 'ancora') {
      if (m.valor) document.documentElement.style.setProperty('--ancora-y', m.valor + 'px');
      else document.documentElement.style.removeProperty('--ancora-y');
      ancorar();
    }
    // A posição de um texto volta ao lugar (o "padrão" da tela) ou vem de um desfazer.
    if (m.tipo === 'desloc') {
      const r = document.documentElement.style;
      if (m.dx || m.dy) { r.setProperty('--dx-' + m.slot, (m.dx || 0) + 'px'); r.setProperty('--dy-' + m.slot, (m.dy || 0) + 'px'); }
      else { r.removeProperty('--dx-' + m.slot); r.removeProperty('--dy-' + m.slot); }
    }
    if (m.tipo === 'ordem') {
      m.valor.forEach((item, i) =>
        document.documentElement.style.setProperty('--ordem-' + item, i + 1),
      );
      ancorar();
    }
    // Liga ou desliga UMA classe (o acabamento). Antes a mensagem trocava o className inteiro, e
    // ligar o acabamento apagava as outras — faixa, logo no card, barra, a seta que sai no último
    // quadro: a prévia mudava de desenho e deixava de ser o PNG (achado em 25/09/2026, quando ele
    // disse que "a parte do acabamento está um pouco bugada").
    if (m.tipo === 'classe') {
      document.body.classList.toggle(m.nome, !!m.ligada);
    }
    // Corpo de texto ao vivo.
    //
    // 🔴 Tem que LIMPAR o corpoBase e o font-size inline antes de reajustar: o
    // ajuste guarda o corpo de partida na primeira medida e escreve o resultado
    // no style do elemento. Sem limpar, mudar a variável não muda nada — o
    // inline continua mandando — e o laço partiria do valor velho.
    if (m.tipo === 'corpos') {
      const raiz = document.documentElement;
      for (const [slot, valor] of Object.entries(m.valor || {})) {
        if (valor) raiz.style.setProperty('--corpo-' + slot, Math.round(valor) + 'px');
        else raiz.style.removeProperty('--corpo-' + slot);
      }
      for (const el of document.querySelectorAll('[data-ajustar], .headline, .apoio, .destaque')) {
        delete el.dataset.corpoBase;
        el.style.fontSize = '';
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustar);
      else ajustar();
    }

    // Tamanho da logo pelo controle da tela, ao vivo (25/09/2026).
    if (m.tipo === 'solto') {
      const el = document.querySelector('[data-elemento="' + m.elemento + '"]');
      if (el && m.valor && m.valor.altura) el.style.setProperty('height', m.valor.altura + 'px', 'important');
    }

    // Enquadramento ao vivo: mexer no zoom remontando o HTML reembutiria a foto
    // em base64 a cada passo do controle, e a prévia piscaria em cada arrasto.
    if (m.tipo === 'enquadramento') {
      const r = document.documentElement.style;
      const v = m.valor || {};
      // a 2ª foto em diante (m.foto = 2, 3…) tem as variáveis dela
      const s = m.foto > 1 ? '-' + m.foto : '';
      if (v.zoom != null) r.setProperty('--foto-zoom' + s, String(v.zoom));
      if (v.zoom != null && window.fundoDaFotoAfastada) window.fundoDaFotoAfastada(m.foto > 1 ? m.foto : 1, Number(v.zoom), v.fundo);
      if (v.x != null) r.setProperty('--foto-x' + s, v.x + '%');
      if (v.y != null) r.setProperty('--foto-y' + s, v.y + '%');
      if (v.dx != null) r.setProperty('--foto-dx' + s, v.dx + '%');
      if (v.dy != null) r.setProperty('--foto-dy' + s, v.dy + '%');
      if (v.giro != null) r.setProperty('--foto-giro' + s, v.giro + 'deg');
    }
  });

  /**
   * Mover um texto do card NA PRÉVIA (07/10/2026, pedido dele: "gostaria de conseguir mudar o
   * texto para cima/baixo/lados tanto pelas setas como mouse"). Vale para o texto adicionado do
   * modelo (titulo_N, apoio_N) que não é fixo. Arrastar move; um clique seleciona e as setas
   * andam 1 px (Shift: 10). Esc ou clicar fora solta a seleção.
   *
   * Os elementos têm pointer-events: none (não roubam o arrasto da foto), então a busca é por
   * posição — e o ouvinte entra na CAPTURA, antes do da foto: em cima de um texto, o gesto é dele.
   */
  (function moverTextos() {
    const raiz = document.documentElement;
    const ler = (slot, eixo) => parseFloat(raiz.style.getPropertyValue('--' + eixo + '-' + slot) || getComputedStyle(raiz).getPropertyValue('--' + eixo + '-' + slot)) || 0;
    const por = (slot, dx, dy) => { raiz.style.setProperty('--dx-' + slot, Math.round(dx) + 'px'); raiz.style.setProperty('--dy-' + slot, Math.round(dy) + 'px'); };
    const avisar = (slot) => parent.postMessage({ tipo: 'desloc-final', slot, dx: Math.round(ler(slot, 'dx')), dy: Math.round(ler(slot, 'dy')) }, '*');
    let escolhido = null;
    const marcar = (el) => {
      if (escolhido) { escolhido.style.outline = ''; escolhido.style.outlineOffset = ''; }
      escolhido = el;
      if (el) { el.style.outline = '2px dashed rgba(255,255,255,.85)'; el.style.outlineOffset = '6px'; }
      parent.postMessage({ tipo: 'texto-escolhido', slot: el ? el.dataset.movel : null }, '*');
    };
    // Encaixe: a 4 px da TELA, convertidos para px da arte pelo zoom com que a prévia é mostrada.
    const limiar = () => { try { const f = window.frameElement; const k = f ? f.getBoundingClientRect().width / f.offsetWidth : 1; return 4 / (k || 1); } catch (e) { return 4; } };
    const alvosDeEncaixe = (el) => {
      const L = innerWidth, A = innerHeight, q = Math.min(L, A);
      const x = [0, L / 2, L], y = [0, A / 2, A];
      if (A > L) y.push((A - q) / 2, (A + q) / 2); // a área segura da grade do perfil
      for (const o of document.querySelectorAll('[data-movel]')) {
        if (o === el) continue;
        const r = o.getBoundingClientRect();
        if (!r.width) continue;
        x.push(r.left, (r.left + r.right) / 2, r.right);
        y.push(r.top, (r.top + r.bottom) / 2, r.bottom);
      }
      return { x, y };
    };
    const encaixar = (r0, mx, my, alvos) => {
      const lim = limiar();
      const melhor = (lados, lista) => {
        let m = null;
        for (const v of lados) for (const a of lista) { const d = a - v; if (Math.abs(d) <= lim && (!m || Math.abs(d) < Math.abs(m.d))) m = { d, em: a }; }
        return m;
      };
      const ex = melhor([r0.left + mx, (r0.left + r0.right) / 2 + mx, r0.right + mx], alvos.x);
      const ey = melhor([r0.top + my, (r0.top + r0.bottom) / 2 + my, r0.bottom + my], alvos.y);
      if (!ex && !ey) return null;
      return { x: ex ? ex.d : 0, y: ey ? ey.d : 0, linhaX: ex ? ex.em : null, linhaY: ey ? ey.em : null };
    };
    const desenharGuias = (enc, r0, mx, my) => {
      let g = document.querySelector('[data-biel-guia]');
      if (!enc) { if (g) g.remove(); return; }
      if (!g) { g = document.createElement('div'); g.setAttribute('data-biel-guia', ''); g.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646'; document.body.append(g); }
      const L = innerWidth, A = innerHeight;
      const k = Math.max(1, limiar() / 4); // linhas e rótulos com o mesmo tamanho na tela, em qualquer zoom
      const esq = Math.round(r0.left + mx), dir = Math.round(L - (r0.right + mx));
      const topo = Math.round(r0.top + my);
      const rot = (txt, x, y) => '<span style="position:absolute;left:' + x + 'px;top:' + y + 'px;transform:translate(-50%,-50%);background:#ff3b8a;color:#fff;font:700 ' + 11 * k + 'px/1.3 -apple-system,sans-serif;padding:' + k + 'px ' + 4 * k + 'px;border-radius:' + 3 * k + 'px">' + txt + '</span>';
      let h = '';
      if (enc.linhaX !== null) h += '<i style="position:absolute;top:0;bottom:0;left:' + enc.linhaX + 'px;border-left:' + k + 'px solid #ff3b8a"></i>' + rot(esq, esq / 2, (r0.top + r0.bottom) / 2 + my) + rot(dir, L - dir / 2, (r0.top + r0.bottom) / 2 + my);
      if (enc.linhaY !== null) h += '<i style="position:absolute;left:0;right:0;top:' + enc.linhaY + 'px;border-top:' + k + 'px solid #ff3b8a"></i>' + rot(topo, (r0.left + r0.right) / 2 + mx, topo / 2);
      g.innerHTML = h;
    };
    const sob = (ev) => {
      const todos = [...document.querySelectorAll('[data-movel]')].reverse(); // o de cima primeiro
      return todos.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      }) || null;
    };
    addEventListener('pointerdown', (ev) => {
      const el = sob(ev);
      // camada travada no estúdio (Story 8.4): o texto dela não se move
      if (el && el.closest('[data-travada]')) return;
      if (!el) { if (escolhido) marcar(null); return; }
      ev.stopImmediatePropagation();
      ev.preventDefault();
      marcar(el);
      focus();
      const slot = el.dataset.movel;
      const inicio = { x: ev.clientX, y: ev.clientY, dx: ler(slot, 'dx'), dy: ler(slot, 'dy') };
      const r0 = el.getBoundingClientRect();
      const alvos = alvosDeEncaixe(el);
      let mexeu = false;
      const mover = (e2) => {
        const ax = e2.clientX - inicio.x;
        const ay = e2.clientY - inicio.y;
        if (!mexeu && Math.abs(ax) + Math.abs(ay) < 3) return;
        mexeu = true;
        // Shift prende num eixo só, como no Figma
        let mx = e2.shiftKey && Math.abs(ay) > Math.abs(ax) ? 0 : ax;
        let my = e2.shiftKey && Math.abs(ax) >= Math.abs(ay) ? 0 : ay;
        // Guias que grudam (Story 8.7/8.8, ideia do snap.rs do DesignCraft): bordas e centro do texto
        // encaixam no centro e nas bordas da arte, na área segura e nos outros textos, a 4 px DE TELA.
        // ⌘ (ou Ctrl) segurado desliga, como no Figma.
        const enc = e2.metaKey || e2.ctrlKey ? null : encaixar(r0, mx, my, alvos);
        if (enc) { mx += enc.x; my += enc.y; }
        desenharGuias(enc, r0, mx, my);
        por(slot, inicio.dx + mx, inicio.dy + my);
      };
      const soltar = () => {
        desenharGuias(null);
        removeEventListener('pointermove', mover, true);
        removeEventListener('pointerup', soltar, true);
        removeEventListener('pointercancel', soltar, true);
        if (mexeu) avisar(slot);
      };
      addEventListener('pointermove', mover, true);
      addEventListener('pointerup', soltar, true);
      addEventListener('pointercancel', soltar, true);
    }, true);
    addEventListener('keydown', (ev) => {
      if (!escolhido) return;
      if (ev.key === 'Escape') return marcar(null);
      const passo = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!passo) return;
      ev.preventDefault();
      const slot = escolhido.dataset.movel;
      const k = ev.shiftKey ? 10 : 1;
      por(slot, ler(slot, 'dx') + passo[0] * k, ler(slot, 'dy') + passo[1] * k);
      avisar(slot);
    });
  })();

  // Arrastar para TROCAR DE LUGAR, como numa pilha de camadas: o item segue o
  // mouse e, ao passar do meio do vizinho, os dois trocam de posição na hora —
  // assim a decisão é tomada vendo o resultado, não imaginando.
  (function arrastarPilha() {
    const pilha = document.querySelector('.pilha');
    if (!pilha) return;

    const visiveis = () =>
      [...pilha.querySelectorAll('[data-arrastavel]')]
        .filter((el) => el.offsetParent !== null)
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    const ordemAtual = () =>
      [...pilha.querySelectorAll('[data-item]')]
        .map((el) => ({ item: el.dataset.item, ordem: parseInt(getComputedStyle(el).order, 10) || 0 }))
        .sort((a, b) => a.ordem - b.ordem)
        .map((x) => x.item);

    const aplicar = (lista) =>
      lista.forEach((item, i) =>
        document.documentElement.style.setProperty('--ordem-' + item, i + 1),
      );

    for (const el of pilha.querySelectorAll('[data-arrastavel]')) {
      el.style.cursor = 'grab';

      el.addEventListener('pointerdown', (ev) => {
        if (el.closest('[data-travada]')) return; // camada travada (Story 8.4)
        el.setPointerCapture(ev.pointerId);
        el.style.cursor = 'grabbing';
        // Só a marca de "estou movendo este": o texto NÃO sai do lugar. Ele pula
        // de posição quando a troca acontece, como uma camada encaixando no auto
        // layout — texto flutuando atrás do cursor tira a referência de como a
        // capa vai ficar, que é justamente o que se quer ver.
        el.style.outline = '2px solid rgba(255,255,255,.65)';
        el.style.outlineOffset = '6px';
        ev.preventDefault();

        // 🔴 Geometria CONGELADA no início do arrasto.
        //
        // A versão anterior perguntava "qual item está sob o cursor?" a cada
        // movimento. Depois da primeira troca o item arrastado passa a ocupar a
        // posição do vizinho — ou seja, fica sob o cursor — e a partir daí
        // nenhuma outra troca dispara: o arrasto trava depois de UM vizinho.
        // Reproduzido em test/manual/qa-arrasto.js: arrastar o apoio do fim até
        // o topo parava no meio, e o mesmo com a headline no sentido contrário.
        //
        // Com os limites tirados uma vez, o alvo passa a ser função só da posição
        // do cursor, e o arrasto atravessa quantos itens existirem. Conferido por
        // mutação: repor a versão anterior reprova os dois casos.
        //
        // A ancoragem fica para o fim do arrasto. Ela não era a causa — a versão
        // corrigida passa com ela ligada no meio —, mas mover a pilha enquanto se
        // arrasta não tem ganho nenhum e só dá o que pensar.
        const visual = visiveis();
        const meios = visual.map((o) => {
          const r = o.getBoundingClientRect();
          return r.top + r.height / 2;
        });
        let indice = visual.indexOf(el);

        const mover = (e2) => {
          let alvo = meios.findIndex((m) => e2.clientY < m);
          if (alvo === -1) alvo = meios.length - 1;
          if (alvo === indice) return;

          const nova = ordemAtual();
          const de = nova.indexOf(el.dataset.item);
          // O índice é visual (só itens visíveis); a ordem inclui os ocultos.
          const destino = nova.indexOf(visual[alvo].dataset.item);
          nova.splice(destino, 0, nova.splice(de, 1)[0]);
          aplicar(nova);
          indice = alvo;
        };

        const soltar = () => {
          el.removeEventListener('pointermove', mover);
          el.style.cursor = 'grab';
          el.style.outline = '';
          el.style.outlineOffset = '';
          ancorar();
          parent.postMessage({ tipo: 'ordem-final', valor: ordemAtual() }, '*');
        };

        el.addEventListener('pointermove', mover);
        el.addEventListener('pointerup', soltar, { once: true });
        el.addEventListener('pointercancel', soltar, { once: true });
      });
    }
  })();

  /**
   * Enquadrar a foto NA PRÓPRIA PRÉVIA: arrastar move, roda do mouse dá zoom.
   *
   * Pedido do autor em 15/09/2026: "poderia ser no preview? como se fosse algo
   * feito manual" — três controles deslizantes obrigam a olhar para o controle e
   * não para a arte, e enquadrar é decisão de olho.
   *
   * Arrastar em CIMA de um texto continua reordenando o texto (é o gesto que já
   * existia ali); arrastar em qualquer outro lugar move a foto.
   */
  (function enquadrarNaPrevia() {
    const foto = document.querySelector('.foto');
    if (!foto) return;

    const raiz = document.documentElement;
    const ler = (nome, padrao) => {
      const v = parseFloat(getComputedStyle(raiz).getPropertyValue(nome));
      return Number.isFinite(v) ? v : padrao;
    };
    // O valor de partida sai do próprio CSS: cada modelo tem a mira dele (20% no
    // Modelo 01, 18% no 02), e começar do 50% moveria a foto sem ninguém pedir.
    // QUAL foto o gesto mexe (29/09/2026, antes e depois: "não consigo editar a foto de baixo"): a
    // do recorte sob o mouse. Os recortes têm pointer-events: none (não roubam o arrasto do texto),
    // então a busca é por posição. Fora de recorte, a 1ª — a foto de fundo de sempre.
    let k = 1;
    const fotoSob = (ev) => {
      for (const el of document.querySelectorAll('[data-foto]')) {
        const r = el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return Number(el.dataset.foto) || 1;
      }
      return 1;
    };
    const sufixo = () => (k > 1 ? '-' + k : '');
    const atual = () => ({
      zoom: ler('--foto-zoom' + sufixo(), ler('--foto-zoom', parseFloat(getComputedStyle(foto).transform.slice(7)) || 1)),
      x: ler('--foto-x' + sufixo(), ler('--foto-x', parseFloat(getComputedStyle(foto).backgroundPositionX) || 50)),
      y: ler('--foto-y' + sufixo(), ler('--foto-y', parseFloat(getComputedStyle(foto).backgroundPositionY) || 20)),
      dx: ler('--foto-dx' + sufixo(), ler('--foto-dx', 0)),
      dy: ler('--foto-dy' + sufixo(), ler('--foto-dy', 0)),
    });

    // DESLIZAR (30/09/2026, "não consigo mover as fotos pros lados sem dar zoom"): em cada eixo, se
    // a foto SOBRA (ou tem zoom), o arrasto anda pela mira, como sempre; se não sobra, a foto
    // desliza de verdade (dx/dy), 1 para 1 com o mouse. O tamanho de cada foto é lido uma vez.
    const tamanhos = {};
    const urlDe = (el) => (/url\\(["']?([^"')]+)["']?\\)/.exec(getComputedStyle(el).backgroundImage) || [])[1];
    const camadaDaFoto = (n) => {
      for (const el of document.querySelectorAll('[data-foto="' + n + '"] > div')) if (el.offsetWidth > 0) return el;
      return n === 1 ? foto : null;
    };
    const conhecer = (el) => {
      const u = el && urlDe(el);
      if (!u || tamanhos[u]) return;
      const img = new Image();
      img.onload = () => { tamanhos[u] = { w: img.naturalWidth, h: img.naturalHeight }; };
      img.src = u;
    };
    for (const el of [foto, ...document.querySelectorAll('[data-foto] > div')]) conhecer(el);

    // COBERTURA (30/09/2026, "um aviso quando a foto não está preenchendo o fundo inteiro — é só
    // um aviso"): cada foto visível contra o recorte dela; a janela mostra de que lado vaza.
    let coberturaDita = '';
    const conferirCobertura = () => {
      const vazadas = [];
      const camadas = [[foto, 1, null], ...[...document.querySelectorAll('[data-foto] > div')].map((el) => [el, Number(el.parentElement.dataset.foto) || 1, el.parentElement])];
      for (const [el, n, caixa] of camadas) {
        if (!el || !el.offsetWidth || !urlDe(el)) continue;
        // foto afastada de propósito (zoom < 1): não sobrar é o que se quis
        if ((parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n > 1 ? '--foto-zoom-' + n : '--foto-zoom')) || 1) < 0.999) continue;
        const r = el.getBoundingClientRect();
        const b = caixa ? caixa.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        const lados = [];
        if (r.left > b.left + 1.5) lados.push('à esquerda');
        if (r.right < b.right - 1.5) lados.push('à direita');
        if (r.top > b.top + 1.5) lados.push('em cima');
        if (r.bottom < b.bottom - 1.5) lados.push('embaixo');
        if (lados.length && !vazadas.some((v) => v.foto === n)) vazadas.push({ foto: n, lados });
      }
      const dito = JSON.stringify(vazadas);
      if (dito !== coberturaDita) { coberturaDita = dito; parent.postMessage({ tipo: 'cobertura', vazadas }, '*'); }
    };
    setTimeout(conferirCobertura, 300);
    addEventListener('message', (m) => { if (m.data && m.data.tipo === 'enquadramento') setTimeout(conferirCobertura, 30); });
    const sobra = (el, zoom) => {
      // afastada (abaixo de 100%): a foto inteira anda — é o deslize, nunca a mira (FOTO_SEM_CORTE)
      if (zoom < 0.999) return { x: false, y: false };
      const t = el && tamanhos[urlDe(el)];
      if (!t || zoom > 1.01) return { x: true, y: true };
      const W = el.offsetWidth, H = el.offsetHeight;
      const c = Math.max(W / t.w, H / t.h);
      return { x: t.w * c - W > 2, y: t.h * c - H > 2 };
    };

    const limitar = (v, min, max) => Math.min(max, Math.max(min, v));
    const aplicar = (e) => {
      raiz.style.setProperty('--foto-zoom' + sufixo(), String(e.zoom));
      if (window.fundoDaFotoAfastada) window.fundoDaFotoAfastada(k || 1, Number(e.zoom));
      raiz.style.setProperty('--foto-x' + sufixo(), e.x + '%');
      raiz.style.setProperty('--foto-y' + sufixo(), e.y + '%');
      raiz.style.setProperty('--foto-dx' + sufixo(), (e.dx || 0) + '%');
      raiz.style.setProperty('--foto-dy' + sufixo(), (e.dy || 0) + '%');
      if (window.fotoSemCorte) window.fotoSemCorte();
    };
    // Avisa a janela para ela guardar e mandar o mesmo para o PNG — dizendo de qual foto.
    const contar = (e) =>
      parent.postMessage({ tipo: 'enquadramento-final', foto: k, valor: { zoom: e.zoom, x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0 } }, '*');

    document.body.style.cursor = 'grab';

    document.body.addEventListener('pointerdown', (ev) => {
      // Texto tem dono: lá o arrasto é de reordenar. Logo e seta também: lá o arrasto move a peça.
      if (ev.target.closest('[data-arrastavel], [data-solto]')) return;
      // camada travada (Story 8.4): a foto de fundo travada, ou o recorte de foto clicado travado
      if (ev.target.closest('[data-travada]') || document.querySelector('body > .foto[data-travada]')) return;
      ev.preventDefault();
      document.body.setPointerCapture(ev.pointerId);
      document.body.style.cursor = 'grabbing';
      k = fotoSob(ev);

      const inicio = atual();
      const x0 = ev.clientX;
      const y0 = ev.clientY;
      let ultimo = inicio;
      const camada = camadaDaFoto(k);
      const tem = sobra(camada, inicio.zoom);
      const caixa = camada ? { w: camada.offsetWidth || innerWidth, h: camada.offsetHeight || innerHeight } : { w: innerWidth, h: innerHeight };

      const mover = (e2) => {
        // Proporcional, não 1:1: arrastar a altura inteira atravessa toda a faixa
        // de corte com zoom 1, e no zoom alto o mesmo pixel anda menos, porque a
        // mesma porcentagem já representa um salto maior na imagem.
        const dx = ((e2.clientX - x0) / innerWidth) * 100 / inicio.zoom;
        const dy = ((e2.clientY - y0) / innerHeight) * 100 / inicio.zoom;
        // Arrastar para baixo mostra o que está ACIMA: a mira sobe.
        const redondo = (v) => Math.round(v * 10) / 10;
        ultimo = {
          zoom: inicio.zoom,
          x: tem.x ? redondo(limitar(inicio.x - dx, 0, 100)) : inicio.x,
          y: tem.y ? redondo(limitar(inicio.y - dy, 0, 100)) : inicio.y,
          // sem sobra no eixo: a foto acompanha o mouse (% do recorte)
          dx: tem.x ? inicio.dx : redondo(limitar(inicio.dx + ((e2.clientX - x0) / caixa.w) * 100, -100, 100)),
          dy: tem.y ? inicio.dy : redondo(limitar(inicio.dy + ((e2.clientY - y0) / caixa.h) * 100, -100, 100)),
        };
        aplicar(ultimo);
        conferirCobertura();
      };

      const soltar = () => {
        document.body.removeEventListener('pointermove', mover);
        document.body.style.cursor = 'grab';
        contar(ultimo);
      };

      document.body.addEventListener('pointermove', mover);
      document.body.addEventListener('pointerup', soltar, { once: true });
      document.body.addEventListener('pointercancel', soltar, { once: true });
    });

    let esperando = null;
    document.body.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        k = fotoSob(ev);
        const e = atual();
        // 0,0015 por unidade de roda: um giro confortável do trackpad anda ~20%,
        // que é o passo em que se consegue parar no ponto certo.
        // 15/10/2026: desce até 0,3 — abaixo de 1 a foto fica inteira, com o fundo desfocado em volta
        const novo = { ...e, zoom: Math.round(limitar(e.zoom - ev.deltaY * 0.0015, 0.3, 3) * 1000) / 1000 };
        aplicar(novo);
        conferirCobertura();
        clearTimeout(esperando);
        esperando = setTimeout(() => contar(novo), 180);
      },
      { passive: false },
    );
  })();

  /**
   * Logo e seta SOLTAS: arrastar move, a roda do mouse sobre a logo muda o tamanho.
   *
   * Pedido dele em 25/09/2026, olhando o carrossel do Dr. Exemplo Cinco: a logo e a seta presas
   * no rodapé estavam "ridículas" — "para conseguirmos colocar a logo onde eu quiser". O gesto
   * é o mesmo da foto (arrastar na própria prévia); o número final volta para a tela, que o
   * guarda e manda para o PNG. Estilo inline com !important porque o layout do modelo também
   * usa !important — e o que se arrasta agora tem que vencer o que estava gravado.
   */
  (function moverSoltos() {
    for (const el of document.querySelectorAll('[data-elemento="logo"], [data-elemento="seta"]')) {
      const nome = el.dataset.elemento;
      el.dataset.solto = '';
      el.style.cursor = 'move';
      const por = (x, y) => {
        el.style.setProperty('left', x + 'px', 'important');
        el.style.setProperty('top', y + 'px', 'important');
        el.style.setProperty('right', 'auto', 'important');
        el.style.setProperty('bottom', 'auto', 'important');
        el.style.setProperty('transform', 'none', 'important');
      };

      el.addEventListener('pointerdown', (ev) => {
        if (el.closest('[data-travada]')) return; // camada travada (Story 8.4)
        ev.preventDefault();
        ev.stopPropagation();
        el.setPointerCapture(ev.pointerId);
        const r = el.getBoundingClientRect();
        const x0 = ev.clientX;
        const y0 = ev.clientY;
        let fim = null;
        el.style.outline = '2px dashed rgba(255,255,255,.8)';
        el.style.outlineOffset = '4px';
        const mover = (e2) => {
          fim = { x: Math.round(r.left + e2.clientX - x0), y: Math.round(r.top + e2.clientY - y0) };
          por(fim.x, fim.y);
        };
        const soltar = () => {
          el.removeEventListener('pointermove', mover);
          el.style.outline = '';
          el.style.outlineOffset = '';
          // Clique sem arrasto não grava posição: senão só clicar já "fixaria" a logo.
          if (fim) parent.postMessage({ tipo: 'solto-final', elemento: nome, valor: fim }, '*');
        };
        el.addEventListener('pointermove', mover);
        el.addEventListener('pointerup', soltar, { once: true });
        el.addEventListener('pointercancel', soltar, { once: true });
      });

      if (nome !== 'logo') continue;
      let esperando = null;
      el.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const altura = Math.round(Math.min(400, Math.max(24, el.getBoundingClientRect().height - ev.deltaY * 0.3)));
        el.style.setProperty('height', altura + 'px', 'important');
        clearTimeout(esperando);
        esperando = setTimeout(() => parent.postMessage({ tipo: 'solto-final', elemento: 'logo', valor: { altura } }, '*'), 180);
      }, { passive: false });
    }
  })();

  // 🔴 A PRIMEIRA medida tem que esperar a fonte.
  //
  // Este script roda enquanto a página é analisada, antes de as @font-face
  // embutidas ficarem prontas. Medindo com a fonte substituta, o texto "cabe" e
  // não encolhe — aí a fonte real chega, mais larga, e a frase transborda a
  // faixa. Era por isso que a PRÉVIA saía diferente do PNG: o render do PNG
  // espera document.fonts.ready antes de ajustar, e este não esperava.
  //
  // A primeira passada continua acontecendo para a tela não ficar em branco; a
  // segunda, com as fontes prontas, é a que vale.
  ajustar();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      ajustar();
      parent.postMessage({ tipo: 'pronto' }, '*');
    });
  } else {
    parent.postMessage({ tipo: 'pronto' }, '*');
  }
<\/script>`;

/**
 * Reduz o corpo do texto até caber na largura pedida, em passos de 2px.
 * Piso em 70% do tamanho original: abaixo disso a peça perde a cara da marca, e
 * o certo é reprovar e pedir uma copy mais curta.
 */
/**
 * Põe a pilha de textos no lugar: o DESTAQUE tem que cair na altura do Figma
 * (1155px) não importa quantas linhas existam acima dele nem em que ordem.
 *
 * Roda nos dois caminhos — prévia e PNG — porque os dois são navegador. Sem isso,
 * acrescentar uma linha acima empurraria a faixa para baixo e a capa deixaria de
 * bater com o modelo.
 */
const ANCORAR = `() => {
  const pilha = document.querySelector('.pilha');
  if (!pilha) return;
  (${ESTICAR})();
  // O item que fica na altura da âncora. O Modelo 02 não tem destaque: ali quem
  // manda é a headline, e sem esse plano B a ancoragem não rodava e o bloco
  // ficava onde o CSS o deixou.
  const destaque =
    pilha.querySelector('[data-item="destaque"]') || pilha.querySelector('[data-item="headline"]');
  if (!destaque) return;

  const offset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--destaque-offset')) || 0;
  // Onde o bloco de texto se apoia. O padrão é do template (data-ancora, a
  // altura que o Figma deu); --ancora-y sobrepõe quando se pede o bloco no topo
  // ou no meio da capa.
  const escolhida = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ancora-y'));
  const ALTURA_DESTAQUE_NO_FIGMA = Number.isFinite(escolhida)
    ? escolhida
    : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ancora-modelo')) || parseFloat(pilha.dataset.ancora) || 1155;
  const FOLGA_ATE_O_AUTOR = 30;
  /* O vão de desenho entre o fim do texto e o card, no Figma do Modelo 01: a
     pilha com as três linhas termina em 1394 e o card começa em 1430. */
  const VAO_DE_DESENHO = 36;

  const autor = document.querySelector('.autor');
  /**
   * 🔴 Modelo SEM FAIXA se ancora pelo RODAPÉ, não pelo destaque.
   *
   * Ancorar pelo destaque existe para a faixa não sair do lugar do Figma quando
   * se reordena ou se acrescenta linha. Sem faixa, não há o que segurar ali — e o
   * efeito colateral aparece: sem a linha de apoio, o bloco fica mais curto, o
   * destaque continua na mesma altura e o vão até o card CRESCE.
   *
   * Medido no Modelo 03 do Dr. Exemplo Cinco em 15/09/2026, que foi onde o autor
   * viu: 168px de vão com a linha de apoio, 228px sem ela. O card dele é a logo,
   * então o que se vê é a logo se afastando do texto sem motivo.
   *
   * Com faixa, nada muda: a faixa continua mandando.
   */
  // Com a posição gravada pelo editor, manda a âncora gravada — mesmo sem faixa (Story 3.1).
  const semFaixa = document.body.classList.contains('faixa-nenhuma') && !document.body.classList.contains('layout-ancora');

  pilha.style.top = '0px';
  let topo;
  if (semFaixa && autor) {
    const alturaDaPilha = pilha.getBoundingClientRect().height;
    topo = autor.getBoundingClientRect().top - VAO_DE_DESENHO - alturaDaPilha + offset;
  } else {
    const dentro = destaque.getBoundingClientRect().top - pilha.getBoundingClientRect().top;
    topo = ALTURA_DESTAQUE_NO_FIGMA + offset - dentro;
  }
  pilha.style.top = topo + 'px';

  // A faixa em 1155 é a preferência, não uma lei: com o destaque no TOPO sobram
  // duas linhas abaixo dele, a pilha termina em 1490 e cobre o card do autor,
  // que começa em 1430 — medido em 14/09/2026, 60px de invasão. Quando isso
  // acontece, o bloco inteiro sobe o necessário. A alternativa seria deixar o
  // texto por cima do nome do cliente, que não é alternativa.
  if (autor) {
    const excesso = pilha.getBoundingClientRect().bottom - (autor.getBoundingClientRect().top - FOLGA_ATE_O_AUTOR);
    if (excesso > 0) pilha.style.top = (topo - excesso) + 'px';
  }
}`;

/**
 * O menor corpo que ainda se lê numa capa de 1080x1920.
 *
 * Existe como número absoluto porque o piso relativo (0,45 do corpo de partida)
 * deixou de funcionar quando o tamanho passou a ser escolhido à mão: o pedido
 * movia o próprio piso.
 */
const PISO_CORPO = 48;

const AJUSTAR = `() => {
  // A largura do TEXTO, não da caixa. scrollWidth não serve aqui: com
  // text-align center e nowrap o conteúdo transborda para os dois lados e o
  // scrollWidth fica preso ao clientWidth — a medição dizia "não coube" para
  // qualquer tamanho, e o laço encolhia até o piso às cegas.
  const larguraDoTexto = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  };

  const feitos = [];
  for (const el of document.querySelectorAll('[data-ajustar]')) {
    const alvo = parseFloat(el.dataset.ajustar);
    const inicial = parseFloat(getComputedStyle(el).fontSize);
    // 🔴 O piso é ABSOLUTO (48px), e a redução é PROPORCIONAL.
    //
    // O corpo vem do Figma de UM cliente — 164px na Instrument Serif do Dr.
    // Exemplo, que é estreita. A mesma frase na Figtree da Dra. Exemplo mede
    // 1860px: para caber nos 961px da faixa ela precisa de 48% do corpo. Com um
    // piso de 0,6 o laço parava em 98px, ainda com 1112px de largura, e o texto
    // saía pela borda do quadro — na prévia e no PNG, sem aviso.
    //
    // O piso já foi RELATIVO (0,45 do corpo de partida), e isso quebrou quando o
    // tamanho passou a ser escolhido à mão: pedir 400px fazia o piso virar 180px,
    // o laço parava lá e o texto media 999px numa faixa de 961px. Pego pelo
    // qa-foto em 15/09/2026. Piso relativo ao pedido é piso que o pedido move.
    //
    // 48px é o limite de legibilidade num quadro de 1080x1920. Chegar perto dele
    // não é sucesso: a barra da prévia mostra de quanto para quanto encolheu, e
    // "reduzido de 400 para 52" é informação de que a frase é longa demais.
    //
    // Proporcional e não de 2 em 2 px: largura é quase linear no corpo, então
    // corpo × alvo ÷ largura acerta de primeira. Descer de 2 em 2 de 164 até 80
    // eram 42 medições, e ainda passava do ponto.
    const piso = ${PISO_CORPO};
    let tamanho = inicial;

    for (let volta = 0; volta < 12; volta++) {
      const largura = larguraDoTexto(el);
      if (largura <= alvo) break;
      const proposto = Math.max(piso, Math.floor(tamanho * (alvo / largura)));
      if (proposto >= tamanho) break; // no piso, ou já não encolhe mais
      tamanho = proposto;
      el.style.fontSize = tamanho + 'px';
    }
    feitos.push({
      slot: el.dataset.slot || el.className,
      de: Math.round(inicial),
      para: Math.round(tamanho),
      largura: Math.round(larguraDoTexto(el)),
      coube: larguraDoTexto(el) <= alvo,
    });
  }
  feitos.push(...(${CABER})());
  return feitos;
}`;

/**
 * Renderiza o HTML e devolve { arquivo, medidas }.
 *
 * `navegador` opcional (23/09/2026, Story 1.2): as opções geram a mesma demanda em todos os
 * modelos, e abrir um Chromium por modelo é o que mais custa. Com ele, só a PÁGINA abre e
 * fecha; sem ele, o comportamento de sempre — abre e fecha o seu.
 */
/**
 * Quem tira a foto da página (Epic 005, fase 1, 26/09/2026).
 *
 * No app, o motor é a janela do próprio Electron (src/ui/motor-electron.js): no PC com Windows
 * não há Playwright nem o Chromium dele, e o Electron já é um Chromium dentro do app. Na linha de
 * comando (Node puro, sem Electron) continua o Playwright. O contrato é o mesmo nos dois:
 * { png, ajustes, medidas }.
 */
let motorDoApp = null;
function usarMotor(motor) {
  motorDoApp = motor;
}
const temMotor = () => !!motorDoApp;

async function fotografar({ html, largura, altura, escala = 1, medir = false, navegador: emprestado }) {
  if (motorDoApp) return motorDoApp({ html, largura, altura, escala, medir, scripts: { AJUSTAR, ANCORAR, MEDICAO } });
  const { chromium } = require('playwright');
  const navegador = emprestado || (await chromium.launch());
  let pagina = null;
  try {
    pagina = await navegador.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: escala });
    await pagina.setContent(html, { waitUntil: 'networkidle' });
    // Sem esperar as fontes, o screenshot pode sair com o texto ainda no fallback.
    await pagina.evaluate('document.fonts.ready');
    // A string é a FUNÇÃO; sem os parênteses de chamada o Playwright avalia a
    // expressão, devolve a função (não serializável) e a medição volta vazia —
    // com o PNG salvo do mesmo jeito. Falha silenciosa do pior tipo.
    const ajustes = await pagina.evaluate(`(${AJUSTAR})()`);
    await pagina.evaluate(`(${ANCORAR})()`);
    const medidas = medir ? await pagina.evaluate(`(${MEDICAO})()`) : null;
    const png = await pagina.screenshot({ type: 'png' });
    return { png, ajustes, medidas };
  } finally {
    if (emprestado) await pagina?.close();
    else await navegador.close();
  }
}

async function renderizar({ html, largura, altura, saida, navegador }) {
  // Encolhe o que estiver marcado com data-ajustar até caber na largura dada.
  // No modelo do Dr. Exemplo a frase de destaque é uma linha só, de 164px: a
  // copy original foi escrita sob medida, e uma frase um pouco maior sai pela
  // borda. Reduzir o corpo é o que o designer faria — até um piso, abaixo do
  // qual a peça é reprovada em vez de virar letra miúda.
  const { png, ajustes, medidas } = await fotografar({ html, largura, altura, medir: true, navegador });
  for (const a of ajustes) {
    if (a.coube) continue;
    // Não coube nem no piso: quem chama precisa saber para pedir copy menor.
    a.problema = `"${a.slot}" não cabe nem no menor corpo (${a.de}px → ${a.para}px)`;
  }
  medidas.ajustes = ajustes;
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(saida, png);
  return { arquivo: saida, medidas };
}

module.exports = {
  fielAoFigma,
  textoLegivelSobreForma,
  contrasteHex,
  marcarTexto,
  aplicarCoresDasFormas,
  VIVO,
  cssDoLayout,
  layoutDaPeca,
  cssDosPesos,
  cssDosEstilos,
  htmlDosElementos,
  contextoDosElementos,
  fundoCss,
  AJUSTAR,
  ACABAMENTO,
  ANCORAR,
  tokensDoCliente,
  variaveisCss,
  fontesEmbutidas,
  corpoHeadline,
  montarHtml,
  cssDasCamadas,
  cssDaTipografia,
  comElementosDoCard,
  MODOS_DE_MESCLAGEM,
  renderizar,
  fotografar,
  usarMotor,
  temMotor,
};
