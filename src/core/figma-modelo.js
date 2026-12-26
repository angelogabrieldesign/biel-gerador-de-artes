'use strict';

/**
 * Modelo a partir de um frame do Figma (28/09/2026). Pedido dele: "enviar o link do figma do
 * modelo, e depois ajustar ele no editor — o sistema já saber onde vai cada foto, retângulo,
 * texto, e até degradê e objetos que tenha no figma".
 *
 * Decisões dele, no mesmo dia:
 *  - vale para TODOS os clientes: cada cor vira a da marca mais próxima em função (escura → fundo,
 *    clara → texto, viva → destaque), com a cor do Figma de reserva (`token|#hex`) para o cliente
 *    que não tem aquele token; os textos usam a fonte de título/texto da marca; o @, a foto de
 *    perfil, o nome e a logo viram os DADOS de cada cliente, nunca os da médica do arquivo;
 *  - o sistema ADIVINHA o que é foto, logo e cada texto da copy, e ele confirma na tela antes de
 *    criar (`ler` sugere, `criar` recebe os papéis confirmados);
 *  - o que não é forma simples (vetor, ilustração, algo girado ou com efeito) vira IMAGEM FIXA,
 *    exportada do próprio Figma em PNG, no lugar certo.
 *
 * Carrossel (o piloto dele, o da Dra. Exemplo): um frame com os cards DENTRO ("Card 1", "Card 2"…,
 * lado a lado) vira um carrossel com layout por posição — o 1º card é a capa, o 2º é o miolo
 * (os do meio), o último é o final.
 *
 * Nada aqui escreve no Figma: só lê o frame e exporta PNG de camadas.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const figma = require('./figma.js');

const API = () => process.env.GERADOR_FIGMA_API || 'https://api.figma.com/v1';

async function pedir(caminho) {
  const r = await fetch(`${API()}${caminho}`, { headers: { 'X-Figma-Token': figma.token() } });
  // 401: a chave pessoal do Figma venceu (elas duram no máximo 90 dias), e o erro saía como um "respondeu 401" que não dizia o que fazer.
  if (r.status === 401) throw new Error('a chave do Figma venceu ou está errada — gere outra no Figma (Settings → Security → Personal access tokens) e cole em ⚙ Ajustes → Chaves');
  if (r.status === 403) throw new Error('o Figma recusou a chave (403) — confira em ⚙ Ajustes → Chaves e o acesso ao arquivo');
  if (r.status === 404) throw new Error('o Figma não achou esse frame (404) — copie o link com o frame selecionado');
  if (r.status === 429) throw new Error('o Figma pediu para esperar (limite de pedidos) — tente de novo em um minuto');
  if (!r.ok) throw new Error(`o Figma respondeu ${r.status}`);
  const j = await r.json();
  if (j.err) throw new Error(`Figma: ${j.err}`);
  return j;
}

/** Os formatos do app (modelos.js): o frame é escalado para a largura deles. */
const FORMATOS = { capa: { largura: 1080, altura: 1920 }, estatico: { largura: 1080, altura: 1350 }, carrossel: { largura: 1080, altura: 1350 } };
// Pelo tamanho; e 4:5 com nome de carrossel ("Carrossel", "Slide 2", "Card 1") já vem como carrossel.
const tipoPeloFormato = (w, h, nome = '') => (h / w > 1.6 ? 'capa' : /carross|slide|\bcard\s*\d/i.test(nome) ? 'carrossel' : 'estatico');

// ── cores → marca ──────────────────────────────────────────────────────────────────────────

const hex = (c) => `#${[c.r, c.g, c.b].map((x) => Math.round((x ?? 0) * 255).toString(16).padStart(2, '0')).join('')}`;

/**
 * A cor do Figma vira o token da marca com a mesma FUNÇÃO — e guarda a original de reserva.
 * Sem saturação: escura é fundo, clara é texto, o meio é texto secundário. Com cor: destaque.
 */
const luminancia = (c) => {
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
};
const saturacao = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
// O papel de cada cor saturada do frame que está sendo importado (15/10/2026) — ver papeisDasCores.
let PAPEL_DA_COR = new Map();
function corDaMarca(c) {
  const lum = luminancia(c);
  const sat = saturacao(c);
  const token = PAPEL_DA_COR.get(hex(c)) || (sat < 0.15 ? (lum < 0.2 ? 'background_primary' : lum > 0.6 ? 'text_primary' : 'text_secondary') : 'accent');
  return `${token}|${hex(c)}`;
}
/**
 * O papel das cores SATURADAS, olhando o frame inteiro (15/10/2026, carrossel "Vitrine": o azul-marinho
 * do fundo, o azul claro do "R$" e o amarelo do destaque viravam TODOS "accent" — num cliente de outra
 * marca, o número saía da mesma cor do fundo). Escura (o fundo de marca) → background_primary; a mais
 * viva das outras → accent; as demais → text_secondary. Uma cor saturada só, como antes: accent.
 */
function papeisDasCores(frame) {
  const vistas = new Map();
  const ver = (c) => { if (c && saturacao(c) >= 0.15) vistas.set(hex(c), c); };
  // só o que aparece: camada escondida, transparente ou fora do frame (o "rascunho ao lado") não conta
  const F = frame.absoluteBoundingBox;
  const fora = (b) => F && b && (b.x >= F.x + F.width || b.x + b.width <= F.x || b.y >= F.y + F.height || b.y + b.height <= F.y);
  (function andar(no) {
    if (no.visible === false || no.opacity === 0 || fora(no.absoluteBoundingBox)) return;
    for (const f of [...(no.fills || []), ...(no.strokes || [])]) {
      if (f.visible === false) continue;
      if (f.type === 'SOLID') ver(f.color);
      for (const p of f.gradientStops || []) ver(p.color);
    }
    for (const st of Object.values(no.styleOverrideTable || {})) for (const f of st.fills || []) if (f.type === 'SOLID') ver(f.color);
    for (const filho of no.children || []) andar(filho);
  })(frame);
  const mapa = new Map();
  const claras = [];
  for (const [h, c] of vistas) {
    if (luminancia(c) < 0.06) mapa.set(h, 'background_primary');
    else claras.push([h, c]);
  }
  if (claras.length > 1) {
    claras.sort((a, z) => saturacao(z[1]) * (0.5 + luminancia(z[1])) - saturacao(a[1]) * (0.5 + luminancia(a[1])));
    claras.forEach(([h], i) => mapa.set(h, i === 0 ? 'accent' : 'text_secondary'));
  }
  return mapa;
}
/**
 * "Cores fixas" (29/09/2026, pedido dele: "permitir deixar cores fixas nos modelos que vêm do
 * Figma, igual na fonte — tem modelos que as cores não podem mudar, independente da identidade
 * visual do cliente"): toda cor "token|#hex" vira só o #hex do Figma — em fundo, degradê, texto,
 * linha, contorno e nos estilos. Sem a opção, fica como sempre: a cor da marca, o Figma de reserva.
 */
function fixarCores(valor) {
  // a cor inteira ("accent|#fff") e a cor DENTRO da marca do trecho ("[700 accent|#edc31e]…")
  if (typeof valor === 'string') return valor.replace(/^[a-z][a-z0-9_-]*\|(#[0-9a-f]{3,8})$/i, '$1').replace(/(\[[^\]]*?)\b[a-z][a-z0-9_-]*\|(#[0-9a-f]{6})/gi, '$1$2');
  if (Array.isArray(valor)) return valor.map(fixarCores);
  if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, fixarCores(v)]));
  return valor;
}
const alfaDe = (p) => Math.round(((p.color?.a ?? 1) * (p.opacity ?? 1)) * 100);

/** O fundo a partir do preenchimento de COR de cima que está visível (imagem não conta). */
function fundoDe(fills) {
  const f = [...(fills || [])].reverse().find((x) => x.visible !== false && (x.type === 'SOLID' || x.type.startsWith('GRADIENT_')));
  if (!f) return null;
  if (f.type === 'SOLID') return { tipo: 'cor', cor: corDaMarca(f.color), alfa: alfaDe(f) };
  const paradas = (f.gradientStops || []).slice(0, 4).map((p) => ({ cor: corDaMarca(p.color), alfa: Math.round((p.color.a ?? 1) * (f.opacity ?? 1) * 100), pos: Math.round(p.position * 100) }));
  if (paradas.length < 2) return paradas.length ? { tipo: 'cor', cor: paradas[0].cor, alfa: paradas[0].alfa } : null;
  // Ângulo do CSS a partir das alças do Figma (normalizadas): 0° é para cima, gira no horário.
  const [a, b] = f.gradientHandlePositions || [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }];
  const angulo = Math.round((((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90) % 360 + 360) % 360);
  return { tipo: 'degrade', angulo, paradas };
}
/** Cor/degradê que está POR CIMA da imagem no mesmo retângulo (o "escurecer a foto" do Figma). */
function veuSobreImagem(fills) {
  const vis = (fills || []).filter((x) => x.visible !== false);
  const iImagem = vis.map((x) => x.type).lastIndexOf('IMAGE');
  if (iImagem < 0) return null;
  return fundoDe(vis.slice(iImagem + 1));
}

// ── as camadas ─────────────────────────────────────────────────────────────────────────────

const girado = (no) => {
  const t = no.relativeTransform;
  return t ? Math.abs(Math.atan2(t[1][0], t[0][0])) > 0.01 : Math.abs(no.rotation || 0) > 0.01;
};
const temImagem = (no) => (no.fills || []).some((f) => f.type === 'IMAGE' && f.visible !== false);
const efeitoForte = (no) => (no.effects || []).some((e) => e.visible !== false && e.type !== 'DROP_SHADOW');
// Desfoque (de fundo ou da camada) o app desenha (29/09/2026): não obriga mais a virar imagem fixa.
const DESFOQUES = ['BACKGROUND_BLUR', 'LAYER_BLUR'];
const soDesfoque = (no) => (no.effects || []).filter((e) => e.visible !== false && e.type !== 'DROP_SHADOW').every((e) => DESFOQUES.includes(e.type));
function desfoqueDe(no, s) {
  const e = (no.effects || []).find((x) => x.visible !== false && DESFOQUES.includes(x.type));
  return e ? { tipo: e.type === 'BACKGROUND_BLUR' ? 'fundo' : 'camada', raio: Math.max(1, Math.min(200, Math.round((e.radius || 4) * s))) } : null;
}
// Vetor que é um retângulo "de verdade" (o degradê do fundo, a faixa), pelo nome: vira forma com o
// degradê em vez de imagem fixa (29/09/2026, "quando eu subo um figma que tem degradê ele transforma
// em imagem"). Vetor de outro nome (onda, ícone) com degradê: a folha oferece "forma" como opção.
const NOME_DE_RETANGULO = /\b(rect|rectangle|ret[aâ]ngulo|fundo|faixa|barra|bg|background|degrad[eê]|gradient|box|caixa|shape|forma|base|overlay|v[eé]u)\b/i;
// Foto em qualquer lugar dentro (28/09/2026): o que tem foto NUNCA vira imagem fixa por padrão:
// a foto girada sairia do Figma e ficaria gravada no modelo, que serve para todos os clientes.
const temImagemDentro = (no) => temImagem(no) || (no.children || []).some(temImagemDentro);
const textos = (no) => (no.type === 'TEXT' ? [no] : (no.children || []).flatMap(textos));
/** Foto de perfil + nome (o "User" do Figma): uma elipse com imagem e texto no mesmo grupo. */
const ePerfil = (no) => ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'].includes(no.type)
  && (no.children || []).some((c) => c.type === 'ELLIPSE' && temImagem(c))
  && textos(no).length > 0;

/**
 * Achata o frame em camadas, de trás para a frente (a ordem do Figma). Grupo, frame e instância se
 * ABREM — texto continua texto e imagem continua imagem —, e só o vetor solto vira imagem fixa. O
 * grupo inteiro vira imagem quando está girado ou tem efeito que não é sombra (sem isso, o CSS
 * não o reproduz), e a instância sem texto (um ícone). Antes, qualquer grupo com um vetor dentro
 * virava imagem inteira, e o rodapé da Dra. Exemplo saía com o @ dela gravado.
 */
function camadasDe(frame) {
  const saida = [];
  const visitar = (no) => {
    if (no.visible === false) return;
    const nome = no.name || no.type;
    if (!no.absoluteBoundingBox) return;
    if (no.type === 'TEXT') {
      saida.push({ no, nome, tipo: girado(no) ? 'objeto' : 'texto' });
      return;
    }
    if (ePerfil(no) && !girado(no)) {
      saida.push({ no, nome, tipo: 'perfil' });
      return;
    }
    if (['GROUP', 'FRAME', 'SECTION', 'INSTANCE', 'COMPONENT'].includes(no.type)) {
      if (girado(no) || efeitoForte(no) || (!textos(no).length && (no.type === 'INSTANCE' || no.type === 'COMPONENT'))) {
        saida.push({ no, nome, tipo: 'objeto', comFoto: temImagemDentro(no) });
        return;
      }
      if (no.type !== 'GROUP' && fundoDe(no.fills)) saida.push({ no, nome: `${nome} (fundo)`, tipo: 'forma', soFundo: true });
      if (no.type !== 'GROUP' && temImagem(no)) saida.push({ no, nome, tipo: 'imagem', soFundo: true });
      for (const f of no.children || []) visitar(f);
      return;
    }
    // Retângulo/elipse com FOTO é sempre imagem (foto do cliente ou fora) — girado ou com efeito
    // também: a foto de paciente girada 90° virava "objeto" e ia ser exportada como imagem fixa.
    if (['RECTANGLE', 'ELLIPSE'].includes(no.type) && temImagem(no)) {
      saida.push({ no, nome, tipo: 'imagem' });
      return;
    }
    if (['RECTANGLE', 'ELLIPSE'].includes(no.type) && !girado(no) && (!efeitoForte(no) || soDesfoque(no))) {
      saida.push({ no, nome, tipo: 'forma' });
      return;
    }
    // Traço reto de vetor (um divisor de 0,5 px, a linha em degradê do rodapé): vira um retângulo
    // fino com a cor/degradê do traço — editável e com a cor da marca, em vez de imagem fixa.
    const b0 = no.absoluteBoundingBox;
    if (no.type === 'VECTOR' && !girado(no) && Math.min(b0.width, b0.height) < 1 && (no.strokes || []).some((t) => t.visible !== false)) {
      saida.push({ no, nome, tipo: 'traco' });
      return;
    }
    if (no.type === 'LINE' && !girado(no) && no.absoluteBoundingBox.width >= no.absoluteBoundingBox.height) {
      saida.push({ no, nome, tipo: 'linha' });
      return;
    }
    // Vetor (ou união/subtração) com cor ou degradê, sem foto: pode ser uma forma do app
    if (['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON'].includes(no.type) && !girado(no) && !temImagemDentro(no) && fundoDe(no.fills) && (!efeitoForte(no) || soDesfoque(no))) {
      saida.push({ no, nome, tipo: 'vetor' });
      return;
    }
    saida.push({ no, nome, tipo: 'objeto', comFoto: temImagemDentro(no) });
  };
  for (const f of frame.children || []) visitar(f);
  return saida;
}

// Nomes comparados SEM ACENTO: o Figma às vezes grava "Á" como "A" + acento combinado (U+0301) —
// o "MARCA DÁGUA" do rodapé da Dra. Exemplo não casava com [aá] e virava imagem fixa (28/09/2026).
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const NOME_FOTO = /\b(foto|photo|imagem do medico|medico|doutor)\b/i;
// "MARCA DÁGUA" (sem apóstrofo, como no rodapé da Dra. Exemplo) também é a logo
const NOME_LOGO = /\b(logo|logotipo)\b|marca\s*d['’]?\s*agua/i;
const NOME_TITULO = /\b(titulo|headline|title|chamada)\b/i;
const eArroba = (c) => c.tipo === 'texto' && /^\s*@/.test(c.no.characters || '');

/**
 * O papel que o sistema ADIVINHA para cada camada — ele confirma na tela. O nome da camada no
 * Figma manda quando diz ("foto", "logo", "titulo"…); sem nome que diga, a maior imagem é a foto
 * do cliente, o maior texto é o título, os outros textos são de apoio, o texto que começa com @
 * é o @ do cliente, e foto de perfil com nome é o card do cliente.
 */
function sugerirPapeis(camadas, quadro) {
  const area = (c) => c.no.absoluteBoundingBox.width * c.no.absoluteBoundingBox.height;
  const Q = quadro?.absoluteBoundingBox;
  const areaDoQuadro = Q ? Q.width * Q.height : Infinity;
  const nomeDe = (c) => semAcento(c.nome);
  const imagens = camadas.filter((c) => c.tipo === 'imagem' && !NOME_LOGO.test(nomeDe(c)));
  const foto = imagens.find((c) => NOME_FOTO.test(nomeDe(c))) || [...imagens].sort((a, b) => area(b) - area(a))[0];
  const daCopy = camadas.filter((c) => c.tipo === 'texto' && !eArroba(c));
  const corpoDe = (c) => c.no.style?.fontSize || 0;
  const maiorTexto = daCopy.find((c) => NOME_TITULO.test(nomeDe(c))) || [...daCopy].sort((a, b) => corpoDe(b) - corpoDe(a))[0];
  return camadas.map((c) => {
    let papel;
    if (c.tipo === 'perfil') papel = 'card';
    else if (eArroba(c)) papel = 'arroba';
    else if (NOME_LOGO.test(nomeDe(c)) && c.tipo !== 'texto') papel = 'logo';
    // imagem grande que não é a foto do cliente é FOTO de conteúdo (uma segunda imagem
    // grande no card): gravada no modelo, ela sairia em todo carrossel de todo cliente — fica de fora
    // por padrão, e ele marca "imagem fixa" se quiser. Pequena (ícone, selo) vira imagem fixa.
    else if (c.tipo === 'imagem') papel = c === foto ? 'foto' : area(c) > areaDoQuadro / 4 ? 'ignorar' : 'arte';
    else if (c.tipo === 'texto') papel = c === maiorTexto || NOME_TITULO.test(nomeDe(c)) ? 'titulo' : 'apoio';
    else if (c.tipo === 'forma' || c.tipo === 'linha' || c.tipo === 'traco') papel = 'forma';
    else if (c.tipo === 'vetor') papel = NOME_DE_RETANGULO.test(c.nome) ? 'forma' : 'arte';
    // objeto com foto dentro: fora por padrão — só vira imagem fixa se ele escolher, de propósito
    else papel = c.comFoto ? 'ignorar' : 'arte';
    return { ...c, papel };
  });
}

/** Os papéis que a tela oferece para cada tipo de camada. */
const PAPEIS = {
  texto: ['titulo', 'apoio', 'arroba', 'arte', 'ignorar'],
  imagem: ['foto', 'ignorar', 'arte', 'logo'],
  forma: ['forma', 'arte', 'ignorar'],
  vetor: ['forma', 'arte', 'ignorar'],
  linha: ['forma', 'arte', 'ignorar'],
  traco: ['forma', 'arte', 'ignorar'],
  perfil: ['card', 'arte', 'ignorar'],
  objeto: ['arte', 'logo', 'ignorar'],
  // objeto que tem foto dentro: "não trazer" primeiro (ver sugerirPapeis)
  objetoComFoto: ['ignorar', 'arte'],
};

/** A chave de cada camada: o id do Figma — e "#fundo" no fundo de um frame que também tem imagem. */
const chaveDe = (c) => (c.soFundo && c.tipo === 'forma' ? `${c.no.id}#fundo` : c.no.id);

/**
 * Os cards de um carrossel: os FRAMES filhos do mesmo tamanho, lado a lado (o jeito do espaço principal
 * montar carrossel no Figma — "Card 1", "Card 2"…). Menos de dois: não é carrossel desse jeito.
 */
function cardsDoCarrossel(frame) {
  const filhos = (frame.children || []).filter((c) => c.visible !== false && c.type === 'FRAME' && c.absoluteBoundingBox);
  if (filhos.length < 2) return null;
  const [a] = filhos;
  const mesmo = (c) => Math.abs(c.absoluteBoundingBox.width - a.absoluteBoundingBox.width) < 2 && Math.abs(c.absoluteBoundingBox.height - a.absoluteBoundingBox.height) < 2;
  if (!filhos.every(mesmo)) return null;
  return [...filhos].sort((x, y) => x.absoluteBoundingBox.x - y.absoluteBoundingBox.x || x.absoluteBoundingBox.y - y.absoluteBoundingBox.y);
}
/**
 * Os frames de um link, na ordem de leitura (10/11/2026, pedido dele: "uma sessão do figma, com os modelos
 * separados que eu quero que entre no gerador"). Um carrossel: os cards. Uma SEÇÃO do Figma: cada frame dela
 * (o escondido fica fora), e o carrossel que estiver dentro, card a card — seção dentro de seção também. Um
 * frame só: ele. Só a SEÇÃO abre assim: um frame de arte com frames dentro (grupos de auto layout) é uma arte.
 * O nome de cada um fica em `nomeDoFrame` (o card de um carrossel leva o nome do carrossel antes).
 */
const nomeDoFrame = new WeakMap();
function framesDoLink(no) {
  const cards = cardsDoCarrossel(no);
  if (cards) return cards;
  if (no.type !== 'SECTION') return [no];
  const visiveis = (no.children || []).filter((c) => c.visible !== false && ['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION'].includes(c.type) && c.absoluteBoundingBox);
  // da esquerda para a direita e de cima para baixo: na mesma "linha" (topos a menos de 200 px), vale o x
  const ordem = [...visiveis].sort((a, b) => {
    const A = a.absoluteBoundingBox;
    const B = b.absoluteBoundingBox;
    return Math.abs(A.y - B.y) < 200 ? A.x - B.x : A.y - B.y;
  });
  const lista = [];
  for (const filho of ordem) {
    if (filho.type === 'SECTION') { lista.push(...framesDoLink(filho)); continue; }
    const dele = cardsDoCarrossel(filho);
    if (!dele) { lista.push(filho); continue; }
    for (const card of dele) nomeDoFrame.set(card, `${filho.name} · ${card.name}`);
    lista.push(...dele);
  }
  return lista;
}

/**
 * Capa (1º), miolo e final (último) — com 2 cards, capa e final. O miolo é o layout que MAIS se
 * repete entre os cards do meio (pela estrutura das camadas): no da Dra. Exemplo o 2º card era uma
 * variação, e os 3º, 4º e 5º são o miolo de verdade. Empate: o primeiro deles.
 */
/**
 * As posições do carrossel a partir dos cards do Figma. O card SÓ TEXTO (01/10/2026, carrossel da Dra.
 * Exemplo Quatro: cinco cards com foto e um "só texto" de fundo cinza com uma lista) vira a posição
 * "so-texto": é o card sem nenhuma imagem num carrossel em que a maioria tem — e sai da conta do
 * miolo, para o miolo continuar sendo o layout com foto.
 */
const cardTemImagem = (card) => camadasDe(card).some((c) => c.tipo === 'imagem' || c.comFoto);
function cardSoTexto(cards) {
  const comFoto = cards.filter(cardTemImagem);
  if (cards.length < 3 || comFoto.length * 2 <= cards.length) return null;
  return cards.find((c) => !cardTemImagem(c)) || null;
}

function posicoesDosCards(todos) {
  const soTexto = cardSoTexto(todos);
  const cards = soTexto ? todos.filter((c) => c !== soTexto) : todos;
  const extra = soTexto ? [['so-texto', soTexto]] : [];
  if (cards.length === 2) return [['capa', cards[0]], ['final', cards[1]], ...extra];
  if (cards.length < 2) return [['miolo', cards[0]], ...extra];
  const meio = cards.slice(1, -1);
  const assinatura = (card) => camadasDe(card).map((c) => c.tipo).join(',');
  const vezes = new Map();
  for (const c of meio) vezes.set(assinatura(c), (vezes.get(assinatura(c)) || 0) + 1);
  const miolo = meio.find((c) => vezes.get(assinatura(c)) === Math.max(...vezes.values()));
  return [['capa', cards[0]], ['miolo', miolo], ['final', cards[cards.length - 1]], ...extra];
}

async function lerNo(url) {
  const { fileKey, nodeId } = figma.lerUrl(url);
  const r = await pedir(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`);
  const frame = r.nodes?.[nodeId]?.document;
  if (!frame) throw new Error('o Figma não devolveu esse frame — o link aponta para um frame?');
  if (!frame.absoluteBoundingBox) throw new Error('isso não é um frame com tamanho (selecione o frame da arte)');
  return { fileKey, nodeId, frame };
}

const paraTela = (camadas) => camadas.map((c) => ({
  id: chaveDe(c),
  nome: c.nome,
  tipo: c.tipo,
  papel: c.papel,
  papeis: c.comFoto ? PAPEIS.objetoComFoto : PAPEIS[c.tipo],
  texto: c.tipo === 'texto' ? String(c.no.characters || '').slice(0, 80) : undefined,
}));

/**
 * Lê o frame e devolve o que a tela mostra para ele confirmar: formato, tamanho e cada camada
 * com o papel sugerido (no carrossel, por posição: capa, miolo e final). Não grava nada.
 */
/** As famílias dos textos do frame (para a folha dizer quais fontes o Figma usa). */
function familiasDe(no, acc = new Set()) {
  if (no.type === 'TEXT' && no.style?.fontFamily && no.visible !== false) acc.add(no.style.fontFamily);
  for (const f of no.children || []) familiasDe(f, acc);
  return acc;
}

/** Card a card (15/10/2026): o layout de cada card, na ordem do Figma; o 2º é o miolo do modelo. */
function posicoesEmSequencia(cards) {
  if (cards.length < 2) return [['miolo', cards[0]]];
  return cards.map((c, i) => [i === 1 ? 'miolo' : `card-${i + 1}`, c]);
}
/** Os cards do meio têm estruturas diferentes entre si? (é quando "capa, corpo e final" perde layout) */
function meioVaria(cards) {
  const assinatura = (card) => camadasDe(card).map((c) => c.tipo).join(',');
  return new Set(cards.slice(1, -1).map(assinatura)).size > 1;
}

async function ler(url) {
  const { frame } = await lerNo(url);
  const familias = [...familiasDe(frame)];
  const cards = cardsDoCarrossel(frame);
  if (cards) {
    const { width, height } = cards[0].absoluteBoundingBox;
    return {
      nome: frame.name,
      largura: Math.round(width),
      altura: Math.round(height),
      tipo: 'carrossel',
      cards: cards.length,
      familias,
      posicoes: posicoesDosCards(cards).map(([posicao, card]) => ({ posicao, card: card.name, camadas: paraTela(sugerirPapeis(camadasDe(card), card)) })),
      // card a card: cada card do Figma vira o layout dele (o padrão: replica o carrossel como está)
      sequencia: posicoesEmSequencia(cards).map(([posicao, card], i) => ({ posicao, numero: i + 1, card: card.name, camadas: paraTela(sugerirPapeis(camadasDe(card), card)) })),
      meioVaria: meioVaria(cards),
    };
  }
  const { width, height } = frame.absoluteBoundingBox;
  return {
    nome: frame.name,
    largura: Math.round(width),
    altura: Math.round(height),
    tipo: tipoPeloFormato(width, height, frame.name),
    familias,
    camadas: paraTela(sugerirPapeis(camadasDe(frame), frame)),
  };
}

// ── o modelo ───────────────────────────────────────────────────────────────────────────────

const ALINHAMENTO = { LEFT: 'esquerda', CENTER: 'centro', RIGHT: 'direita', JUSTIFIED: 'esquerda' };
const cem = (v) => Math.max(100, Math.min(900, Math.round((v || 400) / 100) * 100));

/**
 * O texto de exemplo como o Figma o mostra (01/10/2026, carrossel da Dra. Quarta):
 * - a quebra de linha do Figma (shift+enter) é o U+2028, que a arte não quebra — vira "\n";
 * - o trecho em outro peso ("Os 6 fermentos…" em negrito, o resto regular) vira a marca de peso por
 *   trecho do app, `[400]trecho[/]` — sem ela o título inteiro saía negrito e não cabia.
 */
function exemploDoTexto(no) {
  const chars = [...String(no.characters || '')].slice(0, 400);
  const ov = no.characterStyleOverrides || [];
  // a marca de cada letra: peso, cor (se não for a do texto) e sublinhado — "[700 #ffd400 _]" (15/10/2026)
  const corBase = (() => { const f = (no.fills || []).find((x) => x.type === 'SOLID' && x.visible !== false); return f ? hex(f.color).toLowerCase() : null; })();
  const marcaDe = (st) => {
    const peso = cem(st?.fontWeight ?? no.style?.fontWeight);
    const f = (st?.fills || []).find((x) => x.type === 'SOLID' && x.visible !== false);
    // a cor do trecho vai como "token|#hex": acompanha a marca do cliente (ou fica fixa, com "cores fixas")
    const cor = f && hex(f.color).toLowerCase() !== corBase ? corDaMarca(f.color).toLowerCase() : '';
    return [peso, cor, (st?.textDecoration ?? no.style?.textDecoration) === 'UNDERLINE' ? '_' : ''].filter(Boolean).join(' ');
  };
  const base = marcaDe(null);
  const pesoEm = (i) => (ov[i] && no.styleOverrideTable?.[ov[i]] ? marcaDe(no.styleOverrideTable[ov[i]]) : base);
  let out = '';
  let aberto = null;
  chars.forEach((ch, i) => {
    const p = ch === '\u2028' || ch === '\u2029' || ch === '\n' ? aberto : pesoEm(i);
    if (p !== aberto) {
      if (aberto !== null && aberto !== base) out += '[/]';
      if (p !== null && p !== base) out += `[${p}]`;
      aberto = p;
    }
    out += ch === '\u2028' || ch === '\u2029' ? '\n' : ch;
  });
  if (aberto !== null && aberto !== base) out += '[/]';
  return out;
}

function sombraDe(no, s) {
  const e = (no.effects || []).find((x) => x.type === 'DROP_SHADOW' && x.visible !== false);
  if (!e) return undefined;
  return {
    dist: Math.min(200, Math.round(((Math.abs(e.offset?.x || 0) + Math.abs(e.offset?.y || 0)) / 2) * s)),
    desfoque: Math.min(200, Math.round((e.radius || 0) * s)),
    alfa: Math.round((e.color?.a ?? 0.25) * 100),
  };
}
function contornoDe(no, s) {
  const t = (no.strokes || []).find((x) => x.visible !== false && x.type === 'SOLID');
  if (!t || !no.strokeWeight) return undefined;
  return { cor: corDaMarca(t.color), espessura: Math.max(1, Math.min(100, Math.round(no.strokeWeight * s))) };
}
const corDoTexto = (no) => {
  const fill = (no.fills || []).find((f) => f.visible !== false && f.type === 'SOLID');
  return fill ? corDaMarca(fill.color) : 'text_primary';
};

/**
 * Os elementos de UM frame (o card de um carrossel, ou a arte inteira), na escala do app.
 * `pngs`: o arquivo guardado de cada camada que vira imagem fixa (exportadas antes, num pedido só).
 */
function montarElementos(frame, camadas, opcoes) {
  const r = montarElementosDaMarca(frame, camadas, opcoes);
  return opcoes.cores === 'fixas' ? { ...r, elementos: fixarCores(r.elementos), estilos: fixarCores(r.estilos) } : r;
}

function montarElementosDaMarca(frame, camadas, { alvo, pngs, fontes = 'cliente', trocas = {} }) {
  const F = frame.absoluteBoundingBox;
  const s = alvo.largura / F.width;
  const caixaDe = (no, render = false) => {
    const b = (render && no.absoluteRenderBounds) || no.absoluteBoundingBox;
    return { x: Math.round((b.x - F.x) * s), y: Math.round((b.y - F.y) * s), largura: Math.max(1, Math.round(b.width * s)), altura: Math.max(1, Math.round(b.height * s)) };
  };
  // O que está fora do frame (o Figma recorta) não aparece na arte: não entra. E ninguém passa de
  // meia arte para fora — a validação do modelo recusaria e derrubaria a importação inteira.
  const dentro = (no) => {
    const b = no.absoluteBoundingBox;
    return b.x < F.x + F.width && b.x + b.width > F.x && b.y < F.y + F.height && b.y + b.height > F.y;
  };
  // x até -1,5 card: o texto que atravessa dois cards começa no de antes (o mesmo limite do modelos.js)
  const limitar = (e) => ({ ...e, x: Math.max(-alvo.largura * 1.5 + 1, Math.min(alvo.largura * 2 - 1, e.x)), y: Math.max(-alvo.altura / 2 + 1, Math.min(alvo.altura * 1.5 - 1, e.y)) });
  // A família da maioria dos textos da copy é a "da marca"; texto em outra família (o itálico em
  // Times New Roman do fechamento da Dra. Exemplo) usa a fonte do destaque.
  const familias = camadas.filter((c) => c.papel === 'titulo' || c.papel === 'apoio').map((c) => c.no.style?.fontFamily).filter(Boolean);
  const principal = [...familias].sort((a, b) => familias.filter((x) => x === b).length - familias.filter((x) => x === a).length)[0];

  const elementos = [];
  const estilos = {};
  let n = 0;
  const id = () => `el-${++n}`;
  let titulos = 0;
  let apoios = 0;

  // O fundo do frame: TODOS os preenchimentos, de baixo para cima, cada um do tamanho da arte (15/10/2026,
  // carrossel "Vitrine" do Dr. Rô Sigma: o card é azul #041940 sólido + um véu preto de 20% por
  // cima, e só o véu entrava — o card ficava transparente e a foto do modelo aparecia atrás). Imagem no
  // próprio frame (cards 5 e 7 de lá) vira a FOTO do card, no lugar onde está na pilha.
  const caixaDoFrame = { x: 0, y: 0, largura: alvo.largura, altura: Math.round(F.height * s) };
  // a imagem cobre o frame inteiro: o que está embaixo dela (outra imagem, a cor) não aparece
  let pilha = (frame.fills || []).filter((x) => x.visible !== false && (x.opacity ?? 1) > 0);
  const iImg = pilha.map((x) => x.type).lastIndexOf('IMAGE');
  if (iImg > 0) pilha = pilha.slice(iImg);
  for (const f of pilha) {
    if (f.type === 'IMAGE') {
      const op = Math.round((frame.opacity ?? 1) * (f.opacity ?? 1) * 100);
      elementos.push({ id: id(), tipo: 'foto', ...caixaDoFrame, forma: 'retangulo', raio: 0, ...(op < 100 ? { opacidade: op } : {}) });
      continue;
    }
    const fundo = fundoDe([f]);
    if (fundo) elementos.push({ id: id(), tipo: 'retangulo', ...caixaDoFrame, fundo, raio: 0, forma: 'retangulo' });
  }

  for (const c of camadas) {
    const no = c.no;
    if (c.papel === 'ignorar' || !dentro(no)) continue;
    const opacidade = no.opacity !== undefined && no.opacity < 1 ? { opacidade: Math.round(no.opacity * 100) } : {};
    const sombra = sombraDe(no, s);
    const comum = { ...opacidade, ...(sombra ? { sombra } : {}) };
    if (c.papel === 'foto') {
      const b = caixaDe(no);
      const forma = no.type === 'ELLIPSE' ? 'circulo' : 'retangulo';
      const raio = Math.round((no.cornerRadius || 0) * s);
      // a opacidade pode estar no PREENCHIMENTO de imagem, não na camada: no fechamento da Dra. Exemplo
      // a foto tem 20% ali, atrás do vinho — lida só da camada, ela saía forte (28/09/2026)
      const img = [...(no.fills || [])].reverse().find((f) => f.type === 'IMAGE' && f.visible !== false);
      const op = Math.round((no.opacity ?? 1) * (img?.opacity ?? 1) * 100);
      elementos.push({ id: id(), tipo: 'foto', ...b, forma, raio, ...comum, ...(op < 100 ? { opacidade: op } : {}) });
      // o degradê/cor que o Figma põe por cima da imagem no MESMO retângulo vira um véu logo acima
      const veu = veuSobreImagem(no.fills);
      if (veu) elementos.push({ id: id(), tipo: 'retangulo', ...b, fundo: veu, raio, forma: forma === 'circulo' ? 'elipse' : 'retangulo' });
    } else if (c.papel === 'logo') {
      const b = caixaDe(no);
      elementos.push({ id: id(), tipo: 'logo', x: b.x, y: b.y, altura: Math.max(10, b.altura), ...comum });
    } else if (c.papel === 'card') {
      // o card do cliente: a altura é a da foto de perfil; a cor, a do nome
      const pfp = (no.children || []).find((x) => x.type === 'ELLIPSE' && temImagem(x)) || no;
      const nomeDoCard = textos(no)[0];
      const b = caixaDe(no);
      elementos.push({ id: id(), tipo: 'card', x: b.x, y: b.y, altura: Math.max(20, Math.min(400, Math.round(pfp.absoluteBoundingBox.height * s))), cor: nomeDoCard ? corDoTexto(nomeDoCard) : 'text_primary', ...comum });
    } else if (c.papel === 'arroba') {
      const st = no.style || {};
      const b = caixaDe(no);
      const letra = st.letterSpacing && st.fontSize ? Math.max(-20, Math.min(100, Math.round((st.letterSpacing / st.fontSize) * 100))) : 0;
      elementos.push({ id: id(), tipo: 'arroba', ...b, largura: Math.max(20, b.largura), corpo: Math.max(8, Math.min(200, Math.round((st.fontSize || 26) * s))), peso: cem(st.fontWeight), fonte: 'body', cor: corDoTexto(no), alinhamento: ALINHAMENTO[st.textAlignHorizontal] || 'centro', caixaAlta: st.textCase === 'UPPER', ...(letra ? { letra } : {}), ...opacidade });
    } else if (c.papel === 'titulo' || c.papel === 'apoio') {
      const st = no.style || {};
      const slot = c.papel === 'titulo' ? `titulo_${++titulos}` : `apoio_${++apoios}`;
      const b = caixaDe(no);
      const fonte = st.italic || (principal && st.fontFamily && st.fontFamily !== principal) ? 'destaque' : c.papel === 'titulo' ? 'headline' : 'body';
      elementos.push({
        id: id(), tipo: 'texto', slot, ...b, largura: Math.max(20, b.largura),
        fonte, peso: cem(st.fontWeight), corpo: Math.max(8, Math.min(400, Math.round((st.fontSize || 48) * s * 10) / 10)),
        // largura automática no Figma: uma linha, como lá (15/10/2026)
        ...(st.textAutoResize === 'WIDTH_AND_HEIGHT' ? { umaLinha: true } : {}),
        cor: corDoTexto(no),
        alinhamento: ALINHAMENTO[st.textAlignHorizontal] || 'esquerda',
        caixaAlta: st.textCase === 'UPPER',
        exemplo: exemploDoTexto(no),
        // "Fontes fixas" (29/09/2026, pedido dele: "a opção de colocar uma fonte fixa ou usar as
        // fontes do cliente"): o texto guarda a família do Figma; o papel fica de reserva.
        // e a que ele escolheu no lugar da do Figma, se escolheu ("tem que deixar escolher qual fonte")
        ...(fontes === 'fixas' && st.fontFamily ? { familia: String(trocas[st.fontFamily] || st.fontFamily).trim() } : {}),
        // fontes do cliente: a do Figma fica guardada — o DONO do modelo vê com ela (15/10/2026)
        ...(fontes !== 'fixas' && st.fontFamily ? { familiaFigma: String(trocas[st.fontFamily] || st.fontFamily).trim() } : {}),
        ...opacidade,
      });
      const est = {};
      if (st.letterSpacing && st.fontSize) est.letra = Math.max(-20, Math.min(100, Math.round((st.letterSpacing / st.fontSize) * 100)));
      if (st.lineHeightPx && st.fontSize) est.linha = Math.max(60, Math.min(300, Math.round((st.lineHeightPx / st.fontSize) * 100)));
      if (Object.keys(est).length) estilos[slot] = est;
    } else if (c.papel === 'forma' && c.tipo === 'traco') {
      const b = caixaDe(no);
      const esp = Math.max(1, Math.round((no.strokeWeight || 1) * s));
      const deitado = no.absoluteBoundingBox.width >= no.absoluteBoundingBox.height;
      const fundo = fundoDe(no.strokes);
      if (!fundo) continue;
      elementos.push({ id: id(), tipo: 'retangulo', x: b.x, y: deitado ? b.y - Math.floor(esp / 2) : b.y, largura: deitado ? Math.max(1, b.largura) : esp, altura: deitado ? esp : Math.max(1, b.altura), fundo, raio: 0, forma: 'retangulo', ...comum });
    } else if (c.papel === 'forma' && c.tipo === 'linha') {
      const t = (no.strokes || []).find((x) => x.visible !== false && x.type === 'SOLID');
      const b = caixaDe(no);
      elementos.push({ id: id(), tipo: 'linha', x: b.x, y: b.y, largura: Math.max(4, b.largura), espessura: Math.max(1, Math.min(60, Math.round((no.strokeWeight || 2) * s))), cor: t ? corDaMarca(t.color) : 'text_primary', seta: 'nenhuma', ...comum });
    } else if (c.papel === 'forma') {
      const fundo = fundoDe(no.fills);
      const contorno = c.soFundo ? undefined : contornoDe(no, s);
      if (!fundo && !contorno) continue;
      elementos.push({
        id: id(), tipo: 'retangulo', ...caixaDe(no),
        fundo: fundo || { tipo: 'cor', cor: 'transparente', alfa: 100 },
        forma: no.type === 'ELLIPSE' ? 'elipse' : 'retangulo',
        raio: Math.min(2000, Math.round((no.cornerRadius || 0) * s)),
        // cantos diferentes no Figma (↖ ↗ ↘ ↙): cada um com o seu
        ...(Array.isArray(no.rectangleCornerRadii) && new Set(no.rectangleCornerRadii).size > 1 ? { raios: no.rectangleCornerRadii.map((v) => Math.min(2000, Math.round((v || 0) * s))) } : {}),
        ...(contorno ? { contorno } : {}),
        ...(desfoqueDe(no, s) ? { desfoque: desfoqueDe(no, s) } : {}),
        ...comum,
      });
    } else if (c.papel === 'arte' && pngs[no.id]) {
      // A imagem exportada inclui a sombra e o efeito: a posição é a da caixa DESENHADA.
      const b = caixaDe(no, true);
      elementos.push({ id: id(), tipo: 'imagem', arquivo: pngs[no.id], ...b, largura: Math.max(4, b.largura), altura: Math.max(4, b.altura), forma: 'retangulo', raio: 0, ajuste: 'cobrir', ...opacidade });
    }
  }
  return { elementos: elementos.map(limitar), estilos };
}

/** Exporta do Figma, num pedido só, o PNG de cada camada que vira imagem fixa. */
async function exportarArtes(fileKey, camadas, escala) {
  const artes = camadas.filter((c) => c.papel === 'arte');
  const pngs = {};
  if (!artes.length) return pngs;
  const ids = [...new Set(artes.map((c) => c.no.id))].join(',');
  const r = await pedir(`/images/${fileKey}?ids=${encodeURIComponent(ids)}&format=png&scale=${escala}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-arte-'));
  try {
    for (const c of artes) {
      const link = r.images?.[c.no.id];
      if (!link || pngs[c.no.id]) continue;
      const resp = await fetch(link);
      if (!resp.ok) continue;
      const arq = path.join(tmp, `${c.no.id.replace(/[^\w]/g, '_')}.png`);
      fs.writeFileSync(arq, Buffer.from(await resp.arrayBuffer()));
      pngs[c.no.id] = require('./imagens-de-elemento.js').guardar(arq);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return pngs;
}

/**
 * Cria o modelo com os papéis que ele confirmou (`papeis`: { chaveDaCamada: papel }). No carrossel,
 * um modelo só, com o layout do miolo e os da capa e do final (ver modelos.layoutDoQuadro).
 */
/**
 * As famílias fixas do modelo, baixadas do Google Fonts (licença livre) quando estão lá. A que não
 * está (fonte comprada) não é tocada — vira aviso, e a arte sai na fonte do cliente até o arquivo
 * dela entrar pelos Ajustes.
 */
async function trazerFamilias(familias) {
  const avisos = [];
  for (const familia of [...new Set(familias)]) {
    try {
      await require('./fontes.js').baixarPesos(familia);
    } catch (e) {
      avisos.push(`${familia}: ${e.message} — até lá, sai na fonte do cliente`);
    }
  }
  return avisos;
}

async function criar(url, { tipo, nome, papeis = {}, fontes = 'cliente', trocas = {}, cores = 'cliente', estrutura = 'posicoes', criadoPara = null } = {}) {
  const { fileKey, frame } = await lerNo(url);
  PAPEL_DA_COR = papeisDasCores(frame);
  const modelos = require('./modelos.js');
  const cards = cardsDoCarrossel(frame);
  const comPapeis = (quadro) => sugerirPapeis(camadasDe(quadro), quadro).map((c) => ({ ...c, papel: papeis[chaveDe(c)] || c.papel }));

  if (cards) {
    const alvo = FORMATOS.carrossel;
    const escala = Math.max(1, Math.min(4, Math.round((alvo.largura / cards[0].absoluteBoundingBox.width) * 2 * 100) / 100));
    const partes = (estrutura === 'sequencia' ? posicoesEmSequencia(cards) : posicoesDosCards(cards)).map(([posicao, card]) => ({ posicao, card, camadas: comPapeis(card) }));
    const pngs = await exportarArtes(fileKey, partes.flatMap((p) => p.camadas), escala);
    const m = modelos.criarEmBranco('carrossel', nome || frame.name || 'Carrossel do Figma');
    modelos.marcarOrigemFigma(m.codigo, { url: String(url), frame: frame.name, criadoPara, identidadeFixa: require('./lint-identidade.js').motivoDaImportacao({ cores, fontes }) });
    let elementos = 0;
    const familiasFixas = [];
    // o miolo é o layout do modelo: grava primeiro; capa e final depois, como posições
    for (const p of [...partes].sort((a, b) => (a.posicao === 'miolo' ? -1 : b.posicao === 'miolo' ? 1 : 0))) {
      const r = montarElementos(p.card, p.camadas, { alvo, pngs, fontes, trocas, cores });
      familiasFixas.push(...r.elementos.map((e) => e.familia).filter(Boolean));
      const opc = p.posicao === 'miolo' ? {} : { posicao: p.posicao };
      modelos.salvarElementos(m.codigo, r.elementos, opc);
      if (Object.keys(r.estilos).length) modelos.salvarEstilos(m.codigo, r.estilos, opc);
      elementos += r.elementos.length;
    }
    const avisos = await trazerFamilias(familiasFixas);
    return { codigo: m.codigo, elementos, artes: Object.keys(pngs).length, tipo: 'carrossel', posicoes: partes.map((p) => p.posicao), avisos };
  }

  const F = frame.absoluteBoundingBox;
  const tipoFinal = FORMATOS[tipo] ? tipo : tipoPeloFormato(F.width, F.height, frame.name);
  const alvo = FORMATOS[tipoFinal];
  const camadas = comPapeis(frame);
  const escala = Math.max(1, Math.min(4, Math.round((alvo.largura / F.width) * 2 * 100) / 100));
  const pngs = await exportarArtes(fileKey, camadas, escala);
  const { elementos, estilos } = montarElementos(frame, camadas, { alvo, pngs, fontes, trocas, cores });
  const m = modelos.criarEmBranco(tipoFinal, nome || frame.name || 'Modelo do Figma');
  modelos.marcarOrigemFigma(m.codigo, { url: String(url), frame: frame.name, criadoPara, identidadeFixa: require('./lint-identidade.js').motivoDaImportacao({ cores, fontes }) });
  modelos.salvarElementos(m.codigo, elementos);
  if (Object.keys(estilos).length) modelos.salvarEstilos(m.codigo, estilos);
  const avisos = await trazerFamilias(elementos.map((e) => e.familia).filter(Boolean));
  return { codigo: m.codigo, elementos: elementos.length, artes: Object.keys(pngs).length, tipo: tipoFinal, avisos };
}

/**
 * Os layouts de CADA card de um carrossel do Figma, sem criar modelo (Epic 011, Story 11.3 — o cadastro
 * em fila, pedido dele: "cadastrar mais de um de uma vez e no fim ir ajustando ele no editor, salvando e
 * editando o próximo da fila"). Um por card, na ordem do Figma, com o nome do frame. Um frame só (não
 * carrossel) vira um layout. As imagens vão para dados/elementos e as fontes vêm, como no `criar`.
 */
async function layoutsDosCards(url, { fontes = 'cliente', trocas = {}, cores = 'cliente' } = {}) {
  const { fileKey, frame } = await lerNo(url);
  PAPEL_DA_COR = papeisDasCores(frame);
  const cards = framesDoLink(frame);
  if (!cards.length) throw new Error('a seção não tem nenhum frame visível');
  // cada frame no formato DELE (a seção mistura capa 9:16 e card 4:5): a largura é a do app, a altura segue
  const alvoDe = (card) => {
    const { width, height } = card.absoluteBoundingBox;
    return { largura: FORMATOS.carrossel.largura, altura: Math.round((FORMATOS.carrossel.largura / width) * height) };
  };
  const escala = Math.max(1, Math.min(4, Math.round((FORMATOS.carrossel.largura / cards[0].absoluteBoundingBox.width) * 2 * 100) / 100));
  const partes = cards.map((card, i) => ({ card, i, camadas: sugerirPapeis(camadasDe(card), card) }));
  const pngs = await exportarArtes(fileKey, partes.flatMap((p) => p.camadas), escala);
  const familias = [];
  const layouts = partes.map(({ card, i, camadas }) => {
    const alvo = alvoDe(card);
    const r = montarElementos(card, camadas, { alvo, pngs, fontes, trocas, cores });
    familias.push(...r.elementos.map((e) => e.familia).filter(Boolean));
    return {
      posicao: `card-${i + 1}`,
      nome: String(nomeDoFrame.get(card) || card.name || `Card ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 60) || `Card ${i + 1}`,
      largura: alvo.largura,
      altura: alvo.altura,
      elementos: r.elementos,
      slots: require('./modelos-de-card.js').slotsDoLayout(r.elementos, []),
      estilos: r.estilos && Object.keys(r.estilos).length ? r.estilos : null,
      origem: { figma: String(url), frame: frame.name, card: card.name, posicao: `card-${i + 1}` },
    };
  });
  const avisos = await trazerFamilias(familias);
  return { frame: frame.name, layouts, avisos };
}

module.exports = { layoutsDosCards, framesDoLink, lerNo, pedir, papeisDasCores, posicoesEmSequencia, meioVaria, ler, criar, exemploDoTexto, camadasDe, sugerirPapeis, cardsDoCarrossel, corDaMarca, fundoDe, fixarCores, PAPEIS };
