'use strict';

/**
 * As demandas que vêm do CADU, o app-design (Story 10.5, 23/10/2026). Pedido dele: "as demandas do loja e
 * do autor designer vem do app do design que e onde vai ser cadastrado!".
 *
 * Os apps não leem a base um do outro (a regra de 20/10/2026). A ponte é de um sentido só, por uma pasta
 * do Drive: o app-design publica cada peça do calendário como um arquivo `<id>.json` na "pasta das
 * demandas" do espaço, e o Biel só lê. O formato está em `docs/PASTA-DE-DEMANDAS.md`
 * e é conferido por `validar`, aqui embaixo.
 *
 * A demanda vira o MESMO objeto de `clickup.lerDemanda`. O id é `ad:<espaço>:<id>`, e é por ele que o
 * `clickup.lerDemanda` desvia para cá — o estúdio, as opções, o material e o lote não mudam.
 */

const fs = require('node:fs');
const path = require('node:path');

// o Cadu grava `angeloia-demanda` (o nome antigo do Biel); `biel-demanda` é o de quem grava os próprios arquivos
const CONTRATO = 'biel-demanda';
const CONTRATOS = new Set([CONTRATO, 'angeloia-demanda']);
const VERSAO = 1;
const PREFIXO = 'ad:';
const TIPOS = new Set(['capa', 'estatico', 'carrossel', 'story']);
const ABERTOS = new Set(['a fazer', 'em andamento', 'refazer']);
const ID_OK = /^[A-Za-z0-9_-]{1,80}$/;
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;

/** O id do arquivo do Drive dentro de um link (".../file/d/<id>", "?id=<id>") ou o próprio id. */
function idDoArquivo(link) {
  const t = String(link || '').trim();
  if (!t) return null;
  const m = /\/file\/d\/([-\w]{20,})/.exec(t) || /[?&]id=([-\w]{20,})/.exec(t) || /^([-\w]{20,})$/.exec(t);
  return m ? m[1] : null;
}
function idDaPasta(link) {
  const t = String(link || '').trim();
  const m = /\/folders\/([-\w]{20,})/.exec(t) || /[?&]id=([-\w]{20,})/.exec(t) || /^([-\w]{20,})$/.exec(t);
  return m ? m[1] : null;
}
const texto = (v, max = 4000) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

/**
 * Confere o arquivo do app-design. Devolve a demanda normalizada ou lança com a frase do que está errado
 * (a lista mostra a frase no lugar da demanda: arquivo quebrado não some calado).
 */
function validar(j) {
  if (!j || typeof j !== 'object') throw new Error('não é um JSON de demanda');
  if (!CONTRATOS.has(j.contrato)) throw new Error(`contrato "${j.contrato}" — o Biel lê "${CONTRATO}"`);
  if (Number(j.versao) !== VERSAO) throw new Error(`versão ${j.versao} do contrato — este Biel lê a ${VERSAO} (atualize o app)`);
  if (!ID_OK.test(String(j.id || ''))) throw new Error('id inválido (letras, números, "-" e "_", até 80)');
  const tipo = String(j.tipo || '').toLowerCase();
  if (!TIPOS.has(tipo)) throw new Error(`tipo "${j.tipo}" — use capa, estatico, carrossel ou story`);
  if (j.data && !DATA_OK.test(String(j.data))) throw new Error(`data "${j.data}" — use AAAA-MM-DD`);
  const cards = Array.isArray(j.cards) ? j.cards.slice(0, 20).map((c) => ({
    texto: texto(c?.texto),
    soTexto: !!c?.soTexto,
    foto: idDoArquivo(c?.foto),
  })) : [];
  if (tipo === 'carrossel' && !cards.length) throw new Error('carrossel sem "cards"');
  return {
    id: String(j.id),
    cliente: texto(j.cliente, 60),
    clienteNome: texto(j.clienteNome, 80),
    tipo,
    data: j.data ? String(j.data) : null,
    titulo: texto(j.titulo, 500),
    texto: texto(j.texto),
    cards,
    foto: j.foto ? { fileId: idDoArquivo(j.foto), url: String(j.foto) } : null,
    fotosPasta: idDaPasta(j.fotosPasta) ? { id: idDaPasta(j.fotosPasta), url: String(j.fotosPasta) } : null,
    legenda: texto(j.legenda),
    referencia: texto(j.referencia, 2000),
    links: (Array.isArray(j.links) ? j.links : []).filter((l) => /^https?:\/\//.test(String(l?.url || ''))).slice(0, 30)
      .map((l) => ({ url: String(l.url), papel: ['material', 'referencia'].includes(l.papel) ? l.papel : null })),
    status: texto(j.status, 30).toLowerCase() || 'a fazer',
    atualizadoEm: j.atualizadoEm ? String(j.atualizadoEm) : null,
  };
}

const idNoBiel = (espaco, id) => `${PREFIXO}${espaco}:${id}`;
/** `ad:<espaço>:<id>` → { espaco, id }, ou null quando não é do app-design. */
function lerId(entrada) {
  const m = /^ad:([a-z0-9]+):([A-Za-z0-9_-]{1,80})$/.exec(String(entrada || '').trim());
  return m ? { espaco: m[1], id: m[2] } : null;
}
const ehDoDesign = (entrada) => !!lerId(entrada);

/** O nome do cliente no Biel: pelo slug, se existir; senão o nome que veio. */
function nomeDoCliente(v) {
  const base = require('./store/base.js');
  const c = v.cliente ? base.consultarUm('SELECT nome FROM cliente WHERE slug = ?', v.cliente) : null;
  return c?.nome || v.clienteNome || v.cliente || '';
}

/** A demanda no formato de `clickup.lerDemanda` (o que o estúdio, o material e o lote leem). */
function paraDemanda(v, espaco) {
  const { tipoDoLink } = require('./clickup.js');
  // o "texto" no padrão universal de briefing (06/12/2026) manda nos cards: lido pelos rótulos
  const padrao = require('./briefing-padrao.js');
  const arte = padrao.ehPadrao(v.texto) ? padrao.paraArte(v.texto, v.tipo) : null;
  const carrossel = v.tipo === 'carrossel';
  const quadros = arte ? arte.quadros : carrossel ? v.cards.map((c) => c.texto || null) : null;
  const titulo = arte ? (carrossel ? arte.texto : arte.marcado || arte.texto) || v.titulo || null
    : carrossel ? quadros.find(Boolean) || v.titulo || null : v.texto || v.titulo || null;
  const links = [
    ...(v.foto?.url ? [{ url: v.foto.url, papel: 'material' }] : []),
    ...(v.fotosPasta ? [{ url: v.fotosPasta.url, papel: 'material' }] : []),
    ...v.links,
  ].filter((l, i, a) => a.findIndex((x) => x.url === l.url) === i).map((l) => ({ ...l, ...tipoDoLink(l.url) }));
  const cliente = nomeDoCliente(v);
  return {
    id: idNoBiel(espaco, v.id),
    origem: 'app-design',
    nome: `${cliente}${v.titulo ? ` — ${v.titulo}` : ''}`,
    url: null,
    status: v.status,
    cliente,
    slugDoDesign: v.cliente || null,
    dataPostagem: v.data,
    tipo: v.tipo,
    titulo,
    quadros,
    fotosDosQuadros: arte ? (arte.fotos?.some(Boolean) ? arte.fotos : null) : carrossel && v.cards.some((c) => c.foto) ? v.cards.map((c) => c.foto) : null,
    quadrosSoTexto: arte ? (arte.soTexto?.some(Boolean) ? arte.soTexto : null) : carrossel && v.cards.some((c) => c.soTexto) ? v.cards.map((c) => c.soTexto) : null,
    quadrosFotoPedida: arte?.fotoPedida?.some(Boolean) ? arte.fotoPedida : null,
    copy: null,
    links: [],
    todosOsLinks: links,
    comentarios: null,
    atualizadaEm: v.atualizadoEm,
    referencia: v.referencia || null,
    legenda: v.legenda || null,
    ladoALado: null,
    fotosDaPasta: arte?.pasta ? { ...arte.pasta, linha: 'FOTO: pasta (briefing)' } : v.fotosPasta ? { ...v.fotosPasta, linha: 'fotos da pasta (Cadu)' } : null,
    foto: arte?.fotoDaCapa ? { fileId: arte.fotoDaCapa, url: `https://drive.google.com/file/d/${arte.fotoDaCapa}/view`, de: 'FOTO: do briefing' }
      : v.foto?.fileId ? { fileId: v.foto.fileId, url: v.foto.url, de: 'Cadu' } : null,
    responsaveis: [],
  };
}

/** O item da lista do painel (o formato de `clickup.demandaDaTarefa`). */
function paraItem(v, espaco) {
  const d = paraDemanda(v, espaco);
  return { id: d.id, origem: 'app-design', nome: d.nome, status: d.status, bloqueada: false, lista: 'app-design', tipo: d.tipo, cliente: d.cliente, dataPostagem: d.dataPostagem, titulo: d.titulo, url: null };
}

function depsPadrao(espaco) {
  // a pasta das demandas é do Drive pessoal: lida pela conta Google DO ESPAÇO (26/10/2026)
  const drive = require('./drive.js').daConta(espaco);
  return {
    espaco: (slug) => require('./espacos.js').porSlug(slug),
    listarPasta: (id) => drive.listarPasta(id, { campos: 'files(id,name,mimeType,modifiedTime)' }),
    baixarArquivo: (...a) => drive.baixarArquivo(...a),
    pastaDoCache: () => require('./pastas.js').dados('cache'),
  };
}

function pastaDasDemandas(d, espaco) {
  const e = d.espaco(espaco);
  if (!e) throw new Error(`o espaço "${espaco}" não existe`);
  if (!e.demandas?.pasta) throw new Error(`o espaço "${e.nome}" ainda não tem a pasta de demandas do Cadu — no alto do painel, clique no espaço → "Editar espaços"`);
  return e.demandas.pasta;
}

/**
 * Lê um arquivo da pasta, com cache por `modifiedTime`: o JSON só desce de novo quando o app-design o
 * reescreveu. Devolve o conteúdo validado.
 */
function lerArquivo(d, espaco, f) {
  const dir = path.join(d.pastaDoCache(), 'demandas-do-design', espaco);
  const marca = String(f.modifiedTime || '').replace(/[^0-9]/g, '') || 'sem-data';
  const local = path.join(dir, `${f.id}-${marca}.json`);
  if (!fs.existsSync(local)) {
    fs.mkdirSync(dir, { recursive: true });
    for (const velho of fs.readdirSync(dir).filter((n) => n.startsWith(`${f.id}-`))) fs.rmSync(path.join(dir, velho), { force: true });
    d.baixarArquivo(f.id, local);
  }
  let j;
  try { j = JSON.parse(fs.readFileSync(local, 'utf8')); } catch { throw new Error('não é um JSON válido (arquivo cortado ou escrito à mão?)'); }
  return validar(j);
}

const ehJson = (f) => /\.json$/i.test(f.name || '') && f.mimeType !== 'application/vnd.google-apps.folder';

/**
 * As demandas abertas do espaço, por data de postagem (sem data, no fim). O arquivo quebrado entra em
 * `avisos`, com o nome e o porquê.
 */
async function listar(espaco, deps = {}) {
  const d = { ...depsPadrao(espaco), ...deps };
  const pasta = pastaDasDemandas(d, espaco);
  const demandas = [];
  const avisos = [];
  for (const f of d.listarPasta(pasta).filter(ehJson)) {
    try {
      const v = lerArquivo(d, espaco, f);
      if (ABERTOS.has(v.status)) demandas.push(paraItem(v, espaco));
    } catch (e) {
      avisos.push(`${f.name}: ${e.message}`);
    }
  }
  demandas.sort((a, b) => String(a.dataPostagem || '9').localeCompare(String(b.dataPostagem || '9')));
  return { demandas, avisos, eu: null };
}

/** Uma demanda inteira, pelo id `ad:<espaço>:<id>` — o desvio do `clickup.lerDemanda`. */
async function lerDemanda(entrada, deps = {}) {
  const alvo = lerId(entrada);
  if (!alvo) throw new Error(`"${entrada}" não é uma demanda do Cadu`);
  const d = { ...depsPadrao(alvo.espaco), ...deps };
  const pasta = pastaDasDemandas(d, alvo.espaco);
  const f = d.listarPasta(pasta).filter(ehJson).find((x) => x.name === `${alvo.id}.json`);
  if (!f) throw new Error(`a demanda "${alvo.id}" não está mais na pasta de demandas (foi apagada ou renomeada)`);
  return paraDemanda(lerArquivo(d, alvo.espaco, f), alvo.espaco);
}

module.exports = { CONTRATO, VERSAO, validar, paraDemanda, paraItem, listar, lerDemanda, lerId, ehDoDesign, idNoBiel };
