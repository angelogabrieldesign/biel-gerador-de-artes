'use strict';

/**
 * A biblioteca da marca (20/10/2026, Story 8.32 — item G4 do estudo de UX, inspiração DesignCraft;
 * pedido dele: "3. legal, fazer logo!"): o selo, o botão de CTA e a assinatura que se repetem nas
 * peças, guardados uma vez e levados a qualquer card com um clique ou arrastando.
 *
 * Duas partes (decisão dele, 20/10/2026):
 * - **do cliente**: registro de `marca_token`, grupo `biblioteca`, chave = nome, valor = JSON — o
 *   mesmo lugar dos estilos e receitas da 8.15; a sincronia já leva (`token/<slug>/biblioteca/…`).
 * - **geral** (todos os clientes): um arquivo JSON por item em `dados/biblioteca/`. Não há lugar
 *   global na base (`marca_token` exige cliente); as pastas de `dados/` em `PASTAS_DE_DADOS` são o
 *   lugar global que já sincroniza, e apagar lá vira `rm` no outro computador.
 *
 * O item guarda os elementos do jeito que o motor desenha (`htmlDosElementos`), com as coordenadas
 * relativas ao canto do conjunto. Cor e fonte ficam como NOME de token e papel (`accent`, `headline`):
 * é isso que faz o item acompanhar a marca de onde é inserido — nada é convertido para hex aqui.
 * Imagem guarda só o NOME do arquivo em `dados/elementos` (sha1), nunca caminho: a sincronia tenta
 * tornar portável o valor que parece caminho (`eCaminho`), e o nome viaja igual nos dois computadores.
 *
 * Inserir NUNCA mexe no item guardado: `paraInserir` devolve cópias com ids novos (`el-cola…`, o
 * caminho que a 8.25 abriu para a camada colada) — apagar da biblioteca não toca card nenhum.
 */

const fs = require('node:fs');
const path = require('node:path');

const base = require('./store/base.js');
const pastas = require('./pastas.js');
// pedido na hora: o módulo das imagens fixa a pasta ao ser carregado, e quem carrega a biblioteca
// (a sincronia, os testes) pode ainda não ter apontado GERADOR_RAIZ_DADOS para o lugar certo
const imagens = () => require('./imagens-de-elemento.js');

const GRUPO = 'biblioteca';
const MAX_NOME = 60;

// O que entra (AC 1): formas, linhas e setas, imagens (selo, ícone, logo em arquivo) e texto FIXO.
// A logo, o card do autor e o @ do cliente entram também: são desenhados pela marca de onde se
// insere (o "logo + @" da assinatura), igual à camada que a 8.25 já copiava.
const TIPOS_QUE_ENTRAM = new Set(['retangulo', 'linha', 'imagem', 'texto', 'logo', 'card', 'arroba']);

// As frases da recusa: as mesmas na tela e na CLI (AC 10).
const MOTIVOS = {
  foto: 'A foto do card não entra na biblioteca: cada card tem a sua (troque a foto no card).',
  copy: 'Texto que é campo da copy não entra na biblioteca: ele muda a cada card. Só texto fixo (o mesmo em todo card) vai.',
  desenho: 'Esta camada é do desenho do modelo (não um elemento) — não dá para guardar sozinha.',
  tipo: 'Este tipo de camada não vai para a biblioteca.',
  imagem: 'A imagem precisa estar guardada no app (dados/elementos) para ir à biblioteca.',
};

// ── onde ─────────────────────────────────────────────────────────────────────────────────────

/** `{ cliente: slug }` ou `{ geral: true }` — a mesma forma na tela, na CLI e nos testes. */
function lerOnde(onde) {
  if (onde?.geral) return { geral: true, ...(onde.espaco ? { espaco: String(onde.espaco) } : {}) };
  const slug = String(onde?.cliente || '').trim();
  if (!slug) throw new Error('diga onde: o cliente (slug) ou a biblioteca geral');
  const c = base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error(`cliente "${slug}" não está cadastrado`);
  return { cliente: c };
}
const nomeDaParte = (o) => (o.geral ? 'na biblioteca geral' : `na biblioteca de ${o.cliente.nome}`);

/** O nome sem acento, minúsculo e com hífens: é o nome do arquivo da geral e a regra do "repetido". */
function chaveDoNome(nome) {
  const limpo = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const chave = limpo.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_NOME);
  // nome sem letra nem número ("★", "♥"): um resumo do próprio nome, para dois desses não virarem o
  // mesmo "item" (QA 20/10/2026: "♥" era recusado como repetido de "★" e ia para o mesmo arquivo)
  return chave || `item-${require('node:crypto').createHash('sha1').update(limpo.trim()).digest('hex').slice(0, 10)}`;
}

function exigirNome(nome) {
  const n = String(nome ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('dê um nome ao item (ex.: "CTA Agende", "Selo", "Assinatura")');
  if (n.length > MAX_NOME) throw new Error(`nome longo demais (até ${MAX_NOME} letras)`);
  return n;
}


/**
 * O alcance dos itens GERAIS (Epic 010): `todos` ou um espaço (vazio = Principal, o que já existia). O geral
 * que aparece para um cliente é o que serve ao espaço dele.
 */
function espacoAoGravar(o) {
  return o.espaco ? require('./espacos.js').exigirAlcance(o.espaco) : require('./espacos.js').PADRAO;
}

const pastaGeral = () => pastas.dados(GRUPO);
const arquivoGeral = (nome) => path.join(pastaGeral(), `${chaveDoNome(nome)}.json`);

// ── ler ──────────────────────────────────────────────────────────────────────────────────────

/** Item válido ou null: o quebrado fica de fora, como os estilos e as receitas da 8.15. */
function itemValido(nome, dados) {
  if (!dados || !Array.isArray(dados.elementos) || !dados.elementos.length) return null;
  return {
    nome,
    elementos: dados.elementos,
    largura: Number(dados.largura) || 1,
    altura: Number(dados.altura) || 1,
    guardado_em: dados.guardado_em || null,
    espaco: typeof dados.espaco === 'string' ? dados.espaco : null,
    // imagem cujo arquivo ainda não chegou a este computador: o painel avisa, a inserção pula só ela
    faltando: dados.elementos.filter((e) => e?.tipo === 'imagem' && !imagens().existe(e.arquivo)).length,
  };
}

function lerDaParte(o) {
  const itens = [];
  if (o.geral) {
    let nomes = [];
    try { nomes = fs.readdirSync(pastaGeral()).filter((n) => n.endsWith('.json') && !n.startsWith('.')); } catch { /* sem pasta: nada guardado */ }
    for (const n of nomes) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(pastaGeral(), n), 'utf8'));
        const item = itemValido(String(d.nome || n.slice(0, -5)), d);
        if (item) itens.push({ ...item, onde: 'geral' });
      } catch { /* arquivo quebrado (meio sincronizado): fora da lista */ }
    }
  } else {
    for (const l of base.consultar('SELECT chave, valor FROM marca_token WHERE cliente_id = ? AND grupo = ?', o.cliente.id, GRUPO)) {
      try {
        const item = itemValido(l.chave, JSON.parse(l.valor));
        if (item) itens.push({ ...item, onde: 'cliente' });
      } catch { /* JSON quebrado: fora */ }
    }
  }
  return itens.sort((a, z) => a.nome.localeCompare(z.nome, 'pt-BR'));
}

/** Os itens de uma parte, em ordem de nome. */
function listar(onde) {
  return lerDaParte(lerOnde(onde));
}

/** As duas partes de uma vez, para o painel: a do cliente (se houver) e a geral. */
function listarTudo(slug) {
  const espacos = require('./espacos.js');
  const doEspaco = espacos.doCliente(slug);
  return { marca: slug ? listar({ cliente: slug }) : [], geral: listar({ geral: true }).filter((i) => espacos.serve(i, doEspaco)) };
}

function acharItem(o, nome) {
  const k = chaveDoNome(nome);
  return lerDaParte(o).find((i) => chaveDoNome(i.nome) === k) || null;
}

// ── gravar ───────────────────────────────────────────────────────────────────────────────────

function gravarItem(o, item) {
  const valor = { nome: item.nome, elementos: item.elementos, largura: item.largura, altura: item.altura, guardado_em: item.guardado_em };
  if (o.geral) {
    valor.espaco = o.espaco ? espacoAoGravar(o) : item.espaco || espacoAoGravar(o);
    // temporário + rename: o arquivo que a sincronia lê está inteiro, nunca pela metade
    fs.mkdirSync(pastaGeral(), { recursive: true });
    const destino = arquivoGeral(item.nome);
    const tmp = `${destino}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(valor, null, 2) + '\n');
    fs.renameSync(tmp, destino);
    return;
  }
  base.executar(
    `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
     VALUES (?, ?, ?, ?, 'manual', 1.0)
     ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET valor = excluded.valor, atualizado_em = datetime('now','localtime')`,
    o.cliente.id, GRUPO, item.nome, JSON.stringify(valor),
  );
}

/**
 * Apagar é DELETE de verdade (correção do @po em 20/10/2026): o `salvar-token` da tela é só UPSERT,
 * e gravar valor vazio deixava a linha na base e na sincronia — o item sumia da tela e voltava a
 * existir no outro computador como lixo.
 */
function apagarItem(o, nome) {
  if (o.geral) {
    fs.rmSync(arquivoGeral(nome), { force: true });
    return;
  }
  base.executar('DELETE FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?', o.cliente.id, GRUPO, nome);
}

// ── o conjunto ───────────────────────────────────────────────────────────────────────────────

const num = (v, padrao = 0) => (Number.isFinite(Number(v)) ? Number(v) : padrao);

/** A caixa de um elemento na arte: a medida da tela quando veio; senão, a do próprio elemento. */
function caixaDe(el, medida) {
  if (medida && num(medida.largura) > 0 && num(medida.altura) > 0) {
    return { x: num(medida.x), y: num(medida.y), largura: num(medida.largura), altura: num(medida.altura) };
  }
  const x = num(el.x), y = num(el.y);
  const corpo = num(el.corpo, 48) || 48;
  switch (el.tipo) {
    case 'linha': {
      const e = Math.max(1, num(el.espessura, 4) || 4);
      return { x, y, largura: Math.max(1, num(el.largura, 1)), altura: el.seta && el.seta !== 'nenhuma' ? e * 6 : e };
    }
    case 'texto': return { x, y, largura: num(el.largura, 400) || 400, altura: num(el.altura) || Math.round(corpo * 1.15) };
    case 'arroba': return { x, y, largura: num(el.largura, 300) || 300, altura: Math.round((num(el.corpo, 26) || 26) * 1.2) };
    // a logo e o card não sabem a própria largura (vem do arquivo da marca): a proporção comum
    case 'logo': { const a = num(el.altura, 60) || 60; return { x, y, largura: num(el.largura) || a * 3, altura: a }; }
    case 'card': { const a = num(el.altura, 72) || 72; return { x, y, largura: num(el.largura) || a * 4, altura: a }; }
    default: return { x, y, largura: Math.max(1, num(el.largura, 1)), altura: Math.max(1, num(el.altura, 1)) };
  }
}

/** Por que este elemento não entra (ou null, se entra). */
function motivoDeFora(el) {
  // a tela manda `{ id, tipo: 'desenho' }` para a camada que é do HTML do modelo (não um elemento)
  if (!el || typeof el !== 'object' || el.tipo === 'desenho') return MOTIVOS.desenho;
  if (el.tipo === 'foto' || el.id === '.foto' || el.id === '.foto-fundo') return MOTIVOS.foto;
  if (!TIPOS_QUE_ENTRAM.has(el.tipo)) return MOTIVOS.tipo;
  if (el.tipo === 'texto' && !el.fixo) return MOTIVOS.copy;
  if (el.tipo === 'imagem' && !imagens().NOME_OK.test(String(el.arquivo || ''))) return MOTIVOS.imagem;
  return null;
}

/**
 * Os elementos escolhidos viram o conjunto guardado: ids próprios (el-1…), o texto preso a uma forma
 * que também foi escolhida continua preso a ela (o CTA = botão + palavra no meio), e as coordenadas
 * passam a contar do canto do conjunto.
 */
function montarConjunto(elementos, medidas = {}) {
  const lista = elementos.map((e) => JSON.parse(JSON.stringify(e)));
  const novoId = new Map(lista.map((e, i) => [e.id, `el-${i + 1}`]));
  // o texto preso a uma forma do conjunto ocupa a caixa DELA (o motor o desenha ali, não no x/y gravado)
  const caixas = lista.map((e) => {
    const forma = e.tipo === 'texto' && e.sobre ? lista.find((f) => f.id === e.sobre) : null;
    return forma ? caixaDe({ ...e, ...require('./texto-na-forma.js').caixaNaForma(e, forma) }, null) : caixaDe(e, medidas[e.id]);
  });
  const esq = Math.min(...caixas.map((c) => c.x));
  const topo = Math.min(...caixas.map((c) => c.y));
  const dir = Math.max(...caixas.map((c) => c.x + c.largura));
  const fundo = Math.max(...caixas.map((c) => c.y + c.altura));
  const saida = lista.map((e, i) => {
    const el = { ...e, id: novoId.get(e.id) };
    // o que é do modelo de onde veio não vale no item: grupo do editor, trava, a camada de lá
    delete el.grupo; delete el.travado; delete el.camada; delete el.bib;
    if (el.sobre) {
      if (novoId.has(el.sobre)) el.sobre = novoId.get(el.sobre);
      else {
        // preso a uma forma que ficou de fora: fica onde a tela mostrou, solto
        delete el.sobre;
        Object.assign(el, { x: caixas[i].x, y: caixas[i].y, largura: caixas[i].largura, altura: caixas[i].altura });
      }
    }
    el.x = Math.round(num(el.x) - esq);
    el.y = Math.round(num(el.y) - topo);
    return el;
  });
  return { elementos: saida, largura: Math.max(1, Math.round(dir - esq)), altura: Math.max(1, Math.round(fundo - topo)) };
}

/**
 * Guarda os elementos com um nome. Os que não podem entrar (a foto do card, o texto da copy) ficam
 * de fora com o motivo em `avisos`; se nenhum entra, é erro com o motivo do primeiro.
 *   elementos: como o motor desenha (com x, y em px da arte); medidas: { idOriginal: {x,y,largura,altura} }
 */
function guardar(onde, nome, elementos, { medidas = {} } = {}) {
  const o = lerOnde(onde);
  nome = exigirNome(nome);
  // a frase cita o item que JÁ existe ("CTA 1" × "CTA-1" são o mesmo nome para a biblioteca)
  const ja = acharItem(o, nome);
  if (ja) throw new Error(`já existe "${ja.nome}" ${nomeDaParte(o)} — escolha outro nome`);
  const entram = [];
  const avisos = [];
  for (const el of Array.isArray(elementos) ? elementos : []) {
    const motivo = motivoDeFora(el);
    if (motivo) avisos.push(motivo);
    else entram.push(el);
  }
  if (!entram.length) throw new Error(avisos[0] || 'escolha uma ou mais camadas para guardar');
  const conjunto = montarConjunto(entram, medidas || {});
  const item = { nome, ...conjunto, guardado_em: require('./tempo.js').agora() };
  gravarItem(o, item);
  return { item: { ...item, onde: o.geral ? 'geral' : 'cliente' }, avisos: [...new Set(avisos)] };
}

/** Troca o nome. Na mesma parte, nome repetido é recusado; trocar só maiúscula/acento pode. */
function renomear(onde, nome, novo) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não há "${nome}" ${nomeDaParte(o)}`);
  novo = exigirNome(novo);
  const outro = acharItem(o, novo);
  if (outro && chaveDoNome(novo) !== chaveDoNome(item.nome)) throw new Error(`já existe "${outro.nome}" ${nomeDaParte(o)} — escolha outro nome`);
  if (o.geral) {
    // gravar o novo e apagar o antigo (o antigo vira `rm` no outro computador)
    gravarItem(o, { ...item, nome: novo });
    if (chaveDoNome(novo) !== chaveDoNome(item.nome)) apagarItem(o, item.nome);
  } else {
    base.emTransacao(() => {
      apagarItem(o, item.nome);
      gravarItem(o, { ...item, nome: novo });
    });
  }
  return { ...item, nome: novo };
}

function remover(onde, nome) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não há "${nome}" ${nomeDaParte(o)}`);
  apagarItem(o, item.nome);
  return item;
}

// ── inserir ──────────────────────────────────────────────────────────────────────────────────

/** A área segura da arte: a mesma conta de `areaSeguraDaArte()` da tela (quadrado da grade, margem de 6%). */
function areaSegura(largura = 1080, altura = 1350) {
  const L = Number(largura) || 1080;
  const A = Number(altura) || 1350;
  const q = Math.min(L, A);
  const m = Math.round(L * 0.06);
  return { esq: m, dir: L - m, topo: (A - q) / 2 + m, base: (A + q) / 2 - m, cx: L / 2, cy: A / 2 };
}

function escalar(el, s) {
  if (s >= 1) return el;
  const r = (v) => Math.round(Number(v) * s * 10) / 10;
  for (const k of ['largura', 'altura', 'corpo', 'espessura', 'raio']) if (Number.isFinite(Number(el[k])) && el[k] !== null && el[k] !== '') el[k] = r(el[k]);
  if (Array.isArray(el.raios)) el.raios = el.raios.map(r);
  if (el.contorno?.espessura) el.contorno = { ...el.contorno, espessura: Math.max(1, r(el.contorno.espessura)) };
  return el;
}

/**
 * O item como camadas deste card. Ids novos a cada vez (`el-cola…`, o que o motor aceita do card),
 * no centro da área segura — ou com o centro em `ponto` (o lugar onde soltou, em px da arte). Maior
 * que a área segura, encolhe por inteiro para caber e avisa. Imagem cujo arquivo não chegou a este
 * computador fica de fora com aviso (o resto entra). Texto fixo ganha um campo livre deste card
 * (`apoio_N` acima do maior em uso): não colide com a copy nem com o que já está nele.
 *   → { elementos, extras: { efeitos: { id: … } }, avisos }
 */
function paraInserir(item, { largura = 1080, altura = 1350, ponto = null, slotsEmUso = [], agora = Date.now(), existe = (nome) => imagens().existe(nome) } = {}) {
  if (!item || !Array.isArray(item.elementos)) throw new Error('item da biblioteca inválido');
  const avisos = [];
  const fica = item.elementos.filter((e) => {
    if (e?.tipo === 'imagem' && !existe(e.arquivo)) {
      avisos.push(`A imagem de "${item.nome}" ainda não chegou a este computador (a sincronia traz) — esse pedaço ficou de fora.`);
      return false;
    }
    return !!e;
  });
  if (!fica.length) throw new Error(avisos[0] || `"${item.nome}" está vazio`);
  const a = areaSegura(largura, altura);
  const w = Math.max(1, Number(item.largura) || 1);
  const h = Math.max(1, Number(item.altura) || 1);
  const s = Math.min(1, (a.dir - a.esq) / w, (a.base - a.topo) / h);
  if (s < 1) avisos.push(`"${item.nome}" é maior que a área segura: entrou com ${Math.round(s * 100)}% do tamanho.`);
  const cx = Number.isFinite(Number(ponto?.x)) ? Number(ponto.x) : a.cx;
  const cy = Number.isFinite(Number(ponto?.y)) ? Number(ponto.y) : a.cy;
  const x0 = cx - (w * s) / 2;
  const y0 = cy - (h * s) / 2;
  let apoio = Math.max(0, ...(slotsEmUso || []).map((x) => (/^apoio_(\d+)$/.exec(String(x)) || [])[1]).filter(Boolean).map(Number));
  const carimbo = Number(agora).toString(36).slice(-8);
  const sorte = Math.random().toString(36).slice(2, 6).replace(/[^a-z0-9]/g, '0');
  const novoId = new Map(fica.map((e, i) => [e.id, `el-cola${carimbo}${sorte}${i.toString(36)}`]));
  const extras = { efeitos: {} };
  const elementos = fica.map((e) => {
    const el = escalar(JSON.parse(JSON.stringify(e)), s);
    el.id = novoId.get(e.id);
    el.x = Math.round(x0 + Number(e.x || 0) * s);
    el.y = Math.round(y0 + Number(e.y || 0) * s);
    // por cima do que veio do modelo; o painel de camadas muda a ordem se ele quiser
    el.camada = 'frente';
    el.bib = item.nome; // o nome legível na lista de camadas
    if (el.sobre) { if (novoId.has(el.sobre)) el.sobre = novoId.get(el.sobre); else delete el.sobre; }
    if (el.tipo === 'texto') { el.fixo = true; el.slot = `apoio_${++apoio}`; }
    if (el.efeitos && typeof el.efeitos === 'object') { extras.efeitos[el.id] = el.efeitos; }
    delete el.efeitos;
    return el;
  });
  if (!Object.keys(extras.efeitos).length) delete extras.efeitos;
  return { elementos, extras, avisos };
}

/** Inserir pelo nome: acha o item na parte e devolve as camadas (o que a tela e a CLI chamam). */
function inserir(onde, nome, opcoes = {}) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não há "${nome}" ${nomeDaParte(o)}`);
  return { nome: item.nome, ...paraInserir(item, opcoes) };
}

// ── miniatura e CLI ──────────────────────────────────────────────────────────────────────────

/**
 * A miniatura do item: o MESMO HTML da arte (`montarHtml`), do tamanho do conjunto, com as cores e
 * as fontes da marca onde está sendo visto — não um ícone genérico, e não diverge do que entra.
 */
function htmlDaMiniatura(item, clienteId = 0) {
  const render = require('./render.js');
  const { html } = render.montarHtml({
    clienteId: Number(clienteId) || 0,
    templateHtml: '',
    valores: {},
    largura: item.largura,
    altura: item.altura,
    elementos: item.elementos,
  });
  // sem fundo: o conjunto aparece sobre o xadrez do painel, como a camada sobre a foto
  return html.replace('<style>', '<style>html, body { background: transparent !important; margin: 0; }\n');
}

/** Os elementos de um modelo pelo id (os do layout comum e os de cada posição do carrossel). */
function elementosDoModelo(codigo, ids) {
  const modelos = require('./modelos.js');
  modelos.sincronizar();
  const m = modelos.porCodigo(String(codigo || ''));
  if (!m) throw new Error(`não achei o modelo "${codigo}"`);
  const todos = [...(m.elementos || []), ...Object.values(m.posicoes || {}).flatMap((p) => p?.elementos || [])];
  const porId = new Map(todos.filter((e) => e?.id).map((e) => [e.id, e]));
  const pedidos = String(ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!pedidos.length) throw new Error('diga quais elementos: --elementos el-1,el-2');
  return pedidos.map((id) => {
    const el = porId.get(id);
    if (!el) throw new Error(`o modelo ${codigo} não tem o elemento "${id}" (os que tem: ${[...porId.keys()].join(', ') || 'nenhum'})`);
    return el;
  });
}

/** Um item feito de um arquivo de imagem (selo, ícone): copiado para dados/elementos, no tamanho dele. */
function elementoDaImagem(caminho) {
  const arquivo = imagens().guardar(caminho);
  let m = {};
  try { m = require('./fotos.js').medidas(caminho) || {}; } catch { /* sem medida: quadrado */ }
  const largura = Number(m.largura) || 300;
  const altura = Number(m.altura) || largura;
  return { id: 'el-1', tipo: 'imagem', arquivo, x: 0, y: 0, largura, altura, ajuste: 'conter' };
}

/** Troca o alcance de um item da biblioteca GERAL (Epic 010): `todos` ou um espaço. */
function definirAlcance(nome, alcance) {
  const o = { geral: true, espaco: alcance };
  const item = acharItem(o, nome);
  if (!item) throw new Error(`"${nome}" não está nos gerais`);
  gravarItem(o, item);
  return { ...item, espaco: espacoAoGravar(o) };
}

module.exports = {
  definirAlcance,
  GRUPO,
  MOTIVOS,
  TIPOS_QUE_ENTRAM,
  chaveDoNome,
  listar,
  listarTudo,
  guardar,
  renomear,
  remover,
  areaSegura,
  paraInserir,
  inserir,
  motivoDeFora,
  htmlDaMiniatura,
  elementosDoModelo,
  elementoDaImagem,
};
