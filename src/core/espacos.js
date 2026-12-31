'use strict';

/**
 * Os ESPAÇOS do Biel (Epic 010, Story 10.1, 22/10/2026). Pedido dele em 20/10 e respostas em 22/10:
 * "Espaço", escolhido ao abrir o app e trocado no topo, "tipo uma divisão de espaço igual e no figma";
 * "tudo que tiver hoje é do espaço principal"; e para o que é cadastrado, "um geral para todos, e um para cada área!
 * vamos poder escolher se coloca geral ou se só vai para x cliente ou x espaço".
 *
 * ## Como fica guardado
 *
 * - **O espaço:** um JSON por espaço em `dados/espacos/<slug>.json`. Viaja para o PC pela sincronia de
 *   arquivos, como a biblioteca geral, sem mudar o protocolo. A **Principal existe sempre**, com ou sem
 *   arquivo: é o espaço de tudo o que já existia.
 * - **O cliente:** coluna `cliente.espaco` (o slug, não o id — o id muda de um computador para o outro),
 *   com padrão `principal`.
 * - **O alcance do que é cadastrado** (modelo, item da biblioteca geral, modelo de card geral): o campo
 *   `espaco`.
 *   - `todos`: geral, serve a todos os espaços.
 *   - `<slug>`: só daquele espaço.
 *   - vazio (o que existia antes do Epic 010): **Principal**.
 *   - O "só deste cliente" continua como era (o `dono` do modelo, o `marca_token` do cliente).
 *
 * ## O que é de cada espaço (Story 10.4)
 *
 * - **ClickUp:** só o espaço principal. Nos outros, as demandas não buscam, o envio não comenta nem muda status.
 * - **Drive:** o espaço principal entrega na estrutura dos clientes (`drive.resolverDestino`). Os outros entregam
 *   na pasta configurada no espaço (`drive.pasta`), em "<data> <título>" — a mesma convenção do app
 *   loja, que já baixa as artes de lá. Sem pasta configurada, o envio para e diz onde configurar.
 * - **Demandas:** todas opcionais (ver `fonteDasDemandas`). Com a pasta que o Cadu publica (`demandas.pasta`), vêm
 *   dela, em qualquer espaço; sem ela, o espaço principal lê o ClickUp, se houver chave.
 */

const fs = require('node:fs');
const path = require('node:path');

const base = require('./store/base.js');
const pastas = require('./pastas.js');

const PASTA = 'espacos';
const PADRAO = 'principal';
const TODOS = 'todos';
const MAX_NOME = 40;
const PRINCIPAL = { slug: PADRAO, nome: 'Principal', cor: '#111111', ordem: 0, drive: null };
const COR_OK = /^#[0-9a-f]{6}$/i;
const CAPA_OK = /^[a-z0-9]+\.capa-[a-z0-9]+\.(png|jpe?g|webp)$/;

const pasta = () => pastas.dados(PASTA);
const arquivo = (slug) => path.join(pasta(), `${slug}.json`);

/** O nome sem acento, minúsculo e sem espaço: o slug do espaço ("loja" → "loja"). */
function slugDoNome(nome) {
  return String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30);
}

function exigirNome(nome) {
  const n = String(nome ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('dê um nome ao espaço (ex.: "loja")');
  if (n.length > MAX_NOME) throw new Error(`nome longo demais (até ${MAX_NOME} letras)`);
  return n;
}

function valido(d, slugDoArquivo) {
  if (!d || typeof d !== 'object') return null;
  const slug = slugDoNome(d.slug || slugDoArquivo);
  if (!slug || slug === TODOS) return null;
  return {
    slug,
    nome: String(d.nome || slug).slice(0, MAX_NOME),
    cor: COR_OK.test(String(d.cor || '')) ? d.cor : '#666666',
    ordem: Number.isFinite(Number(d.ordem)) ? Number(d.ordem) : 99,
    criado_em: d.criado_em || null,
    // um arquivo de versão anterior pode trazer "nicho": é ignorado (o nicho não existe nesta versão)
    drive: d.drive && typeof d.drive.pasta === 'string' && d.drive.pasta ? { pasta: d.drive.pasta } : null,
    // a pasta das demandas que o app-design publica (Story 10.5)
    demandas: d.demandas && typeof d.demandas.pasta === 'string' && d.demandas.pasta ? { pasta: d.demandas.pasta } : null,
    // a capa do cartão (22/10/2026, "como no Figma"): um arquivo ao lado do JSON; o que não chegou ainda
    // a este computador fica sem capa (o cartão mostra a cor)
    capa: CAPA_OK.test(String(d.capa || '')) && fs.existsSync(path.join(pasta(), d.capa)) ? d.capa : null,
  };
}

/** Os espaços, o espaço principal primeiro e os outros na ordem em que foram criados. Cada um com quantos clientes tem. */
function listar() {
  const lidos = new Map();
  let nomes = [];
  try { nomes = fs.readdirSync(pasta()).filter((n) => n.endsWith('.json') && !n.startsWith('.')); } catch { /* sem pasta: só o espaço principal */ }
  for (const n of nomes) {
    try {
      const e = valido(JSON.parse(fs.readFileSync(path.join(pasta(), n), 'utf8')), n.slice(0, -5));
      if (e) lidos.set(e.slug, e);
    } catch { /* meio sincronizado: fora */ }
  }
  if (!lidos.has(PADRAO)) lidos.set(PADRAO, { ...PRINCIPAL, criado_em: null, capa: null });
  for (const e of lidos.values()) {
    e.clickup = e.slug === PADRAO;
    e.capaCaminho = e.capa ? path.join(pasta(), e.capa) : null;
  }
  const contagem = Object.fromEntries(base.consultar('SELECT espaco, COUNT(*) n FROM cliente WHERE ativo = 1 GROUP BY espaco').map((l) => [l.espaco || PADRAO, l.n]));
  return [...lidos.values()]
    .map((e) => ({ ...e, clientes: contagem[e.slug] || 0 }))
    .sort((a, b) => (a.slug === PADRAO ? -1 : b.slug === PADRAO ? 1 : a.ordem - b.ordem || String(a.criado_em).localeCompare(String(b.criado_em))));
}

function porSlug(slug) {
  return listar().find((e) => e.slug === slug) || null;
}

function exigir(slug) {
  const e = porSlug(String(slug || '').trim());
  if (!e) throw new Error(`o espaço "${slug}" não existe (veja: espacos --listar)`);
  return e;
}

function gravar(e) {
  fs.mkdirSync(pasta(), { recursive: true });
  const destino = arquivo(e.slug);
  // temporário + rename: a sincronia nunca lê o arquivo pela metade
  const tmp = `${destino}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ slug: e.slug, nome: e.nome, cor: e.cor, ordem: e.ordem, criado_em: e.criado_em, drive: e.drive || null, demandas: e.demandas || null, capa: e.capa || null }, null, 2) + '\n');
  fs.renameSync(tmp, destino);
}

function criar(nome, { cor = null, slug = null } = {}) {
  nome = exigirNome(nome);
  const s = slugDoNome(slug || nome);
  if (!s) throw new Error('o nome precisa ter letra ou número');
  if (s === TODOS) throw new Error('"todos" é o alcance geral — escolha outro nome');
  const ja = porSlug(s);
  if (ja) throw new Error(`já existe o espaço "${ja.nome}"`);
  if (cor && !COR_OK.test(cor)) throw new Error('a cor é #RRGGBB');
  const e = { slug: s, nome, cor: cor || '#666666', ordem: listar().length, criado_em: require('./tempo.js').agora() };
  gravar(e);
  return porSlug(s);
}

function renomear(slug, novo, { cor = null } = {}) {
  const e = exigir(slug);
  if (cor && !COR_OK.test(cor)) throw new Error('a cor é #RRGGBB');
  gravar({ ...e, nome: novo ? exigirNome(novo) : e.nome, cor: cor || e.cor });
  return porSlug(e.slug);
}

/** O id da pasta a partir do link do Drive (".../folders/<id>", "?id=<id>") ou do próprio id. */
function pastaDoLink(link) {
  const t = String(link || '').trim();
  if (!t) return null;
  const achado = /\/folders\/([\w-]{10,})/.exec(t) || /[?&]id=([\w-]{10,})/.exec(t) || /^([\w-]{10,})$/.exec(t);
  if (!achado) throw new Error('não reconheci o link da pasta do Drive (abra a pasta no Drive e copie o endereço)');
  return achado[1];
}

/**
 * O que é do espaço (Story 10.4): a pasta do Drive onde a arte é entregue. `drive` aceita o
 * link ou o id ('' tira). No espaço principal é a pasta onde ficam as pastas dos clientes: a arte vai
 * para a estrutura de cada um.
 */
function configurar(slug, { drive, demandas } = {}) {
  const e = exigir(slug);
  const novo = { ...e };
  // a pasta de demandas do Cadu (Story 10.5). No espaço principal, com ela as demandas vêm da pasta, não do ClickUp
  if (demandas !== undefined) {
    const pasta = pastaDoLink(demandas);
    novo.demandas = pasta ? { pasta } : null;
  }
  if (drive !== undefined) {
    const pasta = pastaDoLink(drive);
    novo.drive = pasta ? { pasta } : null;
  }
  gravar(novo);
  return porSlug(e.slug);
}

/**
 * A capa do cartão do espaço: COPIA a imagem para `dados/espacos/<slug>.capa-<marca>.<ext>` (viaja pela
 * sincronia, com nome novo a cada troca — o PC não fica com a antiga em cache). `null` tira a capa.
 */
function definirCapa(slug, caminho) {
  const e = exigir(slug);
  let capa = null;
  if (caminho) {
    const ext = path.extname(String(caminho)).toLowerCase().replace('.', '').replace('jpeg', 'jpg');
    if (!['png', 'jpg', 'webp'].includes(ext)) throw new Error('a capa é uma imagem PNG, JPG ou WEBP');
    if (!fs.existsSync(caminho)) throw new Error(`não achei o arquivo: ${caminho}`);
    fs.mkdirSync(pasta(), { recursive: true });
    capa = `${e.slug}.capa-${Date.now().toString(36)}.${ext}`;
    fs.copyFileSync(caminho, path.join(pasta(), capa));
  }
  if (e.capa && e.capa !== capa) fs.rmSync(path.join(pasta(), e.capa), { force: true });
  gravar({ ...e, capa });
  return porSlug(e.slug);
}

/** O espaço usa o ClickUp (demandas, comentário e status no envio)? Só o espaço principal. */
const usaClickup = (slugEspaco) => (slugEspaco || PADRAO) === PADRAO;

/** De onde vêm as demandas do espaço: 'cadu' (a pasta), 'clickup' (só no principal, com a chave) ou null: nenhuma. */
function fonteDasDemandas(slugEspaco) {
  if (porSlug(slugEspaco || PADRAO)?.demandas?.pasta) return 'cadu';
  return usaClickup(slugEspaco) && require('./clickup.js').ligado() ? 'clickup' : null;
}


/** Apaga o espaço vazio. Com cliente dentro, recusa: o cliente não fica sem espaço. O espaço principal não sai. */
function remover(slug) {
  const e = exigir(slug);
  if (e.slug === PADRAO) throw new Error('o espaço principal é o espaço de tudo o que já existia — não sai');
  if (e.clientes) throw new Error(`o espaço "${e.nome}" tem ${e.clientes} cliente(s) — mude-os de espaço antes`);
  fs.rmSync(arquivo(e.slug), { force: true });
  if (e.capa) fs.rmSync(path.join(pasta(), e.capa), { force: true });
}

/** O espaço do cliente (o slug do cliente). Cliente que não existe: o espaço principal. */
function doCliente(slugCliente) {
  if (!slugCliente) return PADRAO;
  return base.consultarUm('SELECT espaco FROM cliente WHERE slug = ?', slugCliente)?.espaco || PADRAO;
}

function moverCliente(slugCliente, slugEspaco) {
  const e = exigir(slugEspaco);
  const c = base.consultarUm('SELECT slug, nome FROM cliente WHERE slug = ?', slugCliente);
  if (!c) throw new Error(`cliente "${slugCliente}" não está cadastrado`);
  base.executar("UPDATE cliente SET espaco = ?, atualizado_em = datetime('now','localtime') WHERE slug = ?", e.slug, c.slug);
  return { cliente: c.nome, espaco: e.nome };
}

/** Os clientes ativos de um espaço (os slugs). */
function clientesDo(slugEspaco) {
  return base.consultar("SELECT slug FROM cliente WHERE ativo = 1 AND COALESCE(espaco, 'principal') = ? ORDER BY nome", slugEspaco || PADRAO).map((l) => l.slug);
}

/** O alcance como está no item: `todos`, o slug de um espaço, ou vazio (= Principal, o que já existia). */
const alcanceDe = (item) => (item?.espaco === TODOS ? TODOS : item?.espaco || PADRAO);

/** O item (com `espaco`) serve a este espaço? Geral serve a todos; o de um espaço, só a ele. */
function serve(item, slugEspaco) {
  const a = alcanceDe(item);
  return a === TODOS || a === (slugEspaco || PADRAO);
}

/** O valor que vai no campo `espaco` ao gravar: `todos` ou um espaço que existe. */
function exigirAlcance(valor) {
  const v = String(valor || '').trim();
  if (!v) throw new Error('diga o alcance: "todos" (geral) ou o slug de um espaço');
  if (v === TODOS || v === 'geral') return TODOS;
  return exigir(v).slug;
}

const rotuloDoAlcance = (a) => (a === TODOS ? 'todos os espaços' : `espaço ${porSlug(a)?.nome || a}`);

module.exports = { definirCapa, configurar, pastaDoLink, usaClickup, fonteDasDemandas, PADRAO, TODOS, PASTA, listar, porSlug, exigir, criar, renomear, remover, doCliente, moverCliente, clientesDo, alcanceDe, serve, exigirAlcance, rotuloDoAlcance, slugDoNome };
