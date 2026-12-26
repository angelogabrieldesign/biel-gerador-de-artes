'use strict';

/**
 * Os modelos de card (Epic 011, Story 11.1, 22/10/2026 — pedido dele em 21/10: "Eu cadastro um modelo
 * que vai ser usado como corpo/cta do figma, aí quando eu estou criando o carrossel no editor de conteúdo
 * eu consiga trocar aquele modelo daquele card [...] e posso deixar modelos gerais e únicos para aquele
 * cliente"; e "leva o layout e adapta ao texto").
 *
 * Um modelo de card é o layout de UM card de um carrossel do Figma: as camadas e os estilos de uma
 * posição (`posicoes['card-3' | 'capa' | 'final' | 'so-texto']` ou o miolo) e os campos de texto que ela
 * usa. Funciona em qualquer carrossel do Figma porque todos desenham sobre a mesma tela em branco
 * (`tpl-carrossel-branco.html`, 1080×1350) com os mesmos nomes de campo (`titulo_N`, `apoio_N`).
 *
 * Onde mora — o esquema da biblioteca da marca (8.32), cada um no seu lugar:
 * - **do cliente**: `marca_token`, grupo `modelosDeCard` (a sincronia leva `token/<slug>/modelosDeCard/…`);
 * - **geral**: um JSON por modelo em `dados/modelos-de-card/` (em `PASTAS_DE_DADOS`).
 *
 * Usar num card NÃO referencia o modelo de card: o card recebe uma CÓPIA (`quadro.layout`), e
 * `modelos.layoutDoQuadro` desenha com ela. Apagar ou mudar o modelo de card não mexe em peça nenhuma, e
 * o rascunho, o envio, o lote e o PC funcionam sem procurar nada.
 */

const fs = require('node:fs');
const path = require('node:path');

const base = require('./store/base.js');
const pastas = require('./pastas.js');
const modelos = require('./modelos.js');
const { chaveDoNome } = require('./biblioteca-da-marca.js');

const GRUPO = 'modelosDeCard';
const PASTA = 'modelos-de-card';
const MAX_NOME = 60;
const PAPEIS = ['corpo', 'cta', 'capa', 'so-texto'];
const BRANCO = /-branco\.html$/;

function lerOnde(onde) {
  if (onde?.geral) return { geral: true, ...(onde.espaco ? { espaco: String(onde.espaco) } : {}) };
  const slug = String(onde?.cliente || '').trim();
  if (!slug) throw new Error('diga onde: o cliente (slug) ou os modelos de card gerais');
  const c = base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error(`cliente "${slug}" não está cadastrado`);
  return { cliente: c };
}

function exigirNome(nome) {
  const n = String(nome ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('dê um nome ao modelo de card (ex.: "Corpo com número", "CTA com foto")');
  if (n.length > MAX_NOME) throw new Error(`nome longo demais (até ${MAX_NOME} letras)`);
  return n;
}

const pastaGeral = () => pastas.dados(PASTA);
const arquivoGeral = (nome) => path.join(pastaGeral(), `${chaveDoNome(nome)}.json`);

/** O modelo de card válido, ou null (o quebrado fica fora da lista). */
function valido(nome, d) {
  if (!d || !Array.isArray(d.elementos) || !d.elementos.length) return null;
  return {
    nome,
    papel: PAPEIS.includes(d.papel) ? d.papel : 'corpo',
    largura: Number(d.largura) || 1080,
    altura: Number(d.altura) || 1350,
    elementos: d.elementos,
    estilos: d.estilos || null,
    slots: Array.isArray(d.slots) ? d.slots : [],
    temFoto: !!d.temFoto,
    origem: d.origem || null,
    guardado_em: d.guardado_em || null,
    espaco: typeof d.espaco === 'string' ? d.espaco : null,
  };
}


/** O alcance dos modelos de card GERAIS (Epic 010): `todos` ou um espaço (vazio = Principal). */
function espacoAoGravar(o) {
  return o.espaco ? require('./espacos.js').exigirAlcance(o.espaco) : require('./espacos.js').PADRAO;
}

function lerDaParte(o) {
  const itens = [];
  if (o.geral) {
    let nomes = [];
    try { nomes = fs.readdirSync(pastaGeral()).filter((n) => n.endsWith('.json') && !n.startsWith('.')); } catch { /* sem pasta: nada guardado */ }
    for (const n of nomes) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(pastaGeral(), n), 'utf8'));
        const item = valido(String(d.nome || n.slice(0, -5)), d);
        if (item) itens.push({ ...item, onde: 'geral' });
      } catch { /* meio sincronizado: fora */ }
    }
  } else {
    for (const l of base.consultar('SELECT chave, valor FROM marca_token WHERE cliente_id = ? AND grupo = ?', o.cliente.id, GRUPO)) {
      try {
        const item = valido(l.chave, JSON.parse(l.valor));
        if (item) itens.push({ ...item, onde: 'cliente' });
      } catch { /* JSON quebrado: fora */ }
    }
  }
  return itens.sort((a, z) => a.nome.localeCompare(z.nome, 'pt-BR'));
}

const listar = (onde) => lerDaParte(lerOnde(onde));

/** As duas partes, para o painel: as do cliente (se houver) e as gerais. */
function listarTudo(slug) {
  const espacos = require('./espacos.js');
  const doEspaco = espacos.doCliente(slug);
  return { marca: slug ? listar({ cliente: slug }) : [], geral: listar({ geral: true }).filter((i) => espacos.serve(i, doEspaco)) };
}

function acharItem(o, nome) {
  const k = chaveDoNome(nome);
  return lerDaParte(o).find((i) => chaveDoNome(i.nome) === k) || null;
}

function gravarItem(o, item) {
  const valor = {
    nome: item.nome, papel: item.papel, largura: item.largura, altura: item.altura,
    elementos: item.elementos, estilos: item.estilos, slots: item.slots, temFoto: item.temFoto,
    origem: item.origem, guardado_em: item.guardado_em,
  };
  if (o.geral) {
    valor.espaco = o.espaco ? espacoAoGravar(o) : item.espaco || espacoAoGravar(o);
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

function apagarItem(o, nome) {
  if (o.geral) { fs.rmSync(arquivoGeral(nome), { force: true }); return; }
  base.executar('DELETE FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?', o.cliente.id, GRUPO, nome);
}

// ── o layout de um card de um modelo ─────────────────────────────────────────────────────────

/** As posições que um modelo do Figma tem: o miolo e as de `posicoes` (capa, card-3, final, so-texto…). */
function posicoesDoModelo(m) {
  return ['miolo', ...Object.keys(m?.posicoes || {})];
}

/** Os campos de texto que um layout usa, com a definição do modelo quando ele tem (limite, uma linha). */
function slotsDoLayout(elementos, slotsDoModelo = []) {
  const usados = [...new Set((elementos || []).filter((e) => e?.tipo === 'texto' && e.slot).map((e) => e.slot))];
  return usados.map((slot) => slotsDoModelo.find((s) => s.slot === slot && s.tipo === 'texto') || { slot, tipo: 'texto' });
}

/** O layout de UMA posição de um modelo do Figma, no formato do modelo de card (sem nome). */
function layoutDaPosicao(codigo, posicao) {
  const m = modelos.porCodigo(codigo);
  if (!m) throw new Error(`modelo ${codigo} não existe`);
  if (m.tipo !== 'carrossel' || !BRANCO.test(m.html_path || '')) {
    throw new Error(`o modelo ${codigo} não é um carrossel do Figma — só o layout dos carrosséis do Figma vira modelo de card`);
  }
  const pos = String(posicao || 'miolo');
  if (pos !== 'miolo' && !m.posicoes?.[pos]) throw new Error(`o modelo ${codigo} não tem a posição "${pos}" (tem: ${posicoesDoModelo(m).join(', ')})`);
  const fonte = pos === 'miolo' ? { elementos: m.elementos || [], estilos: m.estilos || null } : m.posicoes[pos];
  const elementos = JSON.parse(JSON.stringify(fonte.elementos || []));
  if (!elementos.length) throw new Error(`a posição "${pos}" do modelo ${codigo} não tem camada nenhuma`);
  return {
    largura: m.largura || 1080,
    altura: m.altura || 1350,
    elementos,
    estilos: fonte.estilos ? JSON.parse(JSON.stringify(fonte.estilos)) : null,
    slots: slotsDoLayout(elementos, m.slots || []),
    temFoto: elementos.some((e) => e?.tipo === 'foto'),
    origem: { modelo: codigo, posicao: pos, nomeDoModelo: m.nome },
  };
}

/**
 * Os ajustes que ele fez NO CARD viram parte do layout (Story 11.3): a caixa e o deslocamento dos textos
 * (`caixas` = a do estúdio: { slot: { dx, dy, largura, altura } }, em pixels da arte) e a cor de cada
 * elemento (`coresElementos`). É o que faz o "salvar e próximo" da fila — e o "Guardar como modelo de
 * card" — guardar o card do jeito que ele deixou, não o do Figma cru.
 */
function assar(elementos, { caixas = null, coresElementos = null } = {}) {
  let lista = JSON.parse(JSON.stringify(elementos || []));
  if (caixas && typeof caixas === 'object') {
    lista = lista.map((e) => {
      const c = (e?.slot && caixas[e.slot]) || (e?.id && caixas[e.id]);
      if (!c || typeof c !== 'object') return e;
      const n = { ...e };
      const dx = Number(c.dx) || 0;
      const dy = Number(c.dy) || 0;
      if (dx && Math.abs(dx) < 4000) n.x = Math.round((Number(n.x) || 0) + dx);
      if (dy && Math.abs(dy) < 4000) n.y = Math.round((Number(n.y) || 0) + dy);
      if (Number(c.largura) > 0) n.largura = Math.min(4000, Math.round(Number(c.largura)));
      if (Number(c.altura) > 0) n.altura = Math.min(4000, Math.round(Number(c.altura)));
      return n;
    });
  }
  if (coresElementos && typeof coresElementos === 'object' && Object.keys(coresElementos).length) {
    lista = require('./render.js').aplicarCoresDasFormas(lista, coresElementos);
  }
  return lista;
}

/** O papel que a posição sugere (o painel e a CLI aceitam outro). */
function papelDaPosicao(posicao) {
  if (posicao === 'capa' || posicao === 'card-1') return 'capa';
  if (posicao === 'final') return 'cta';
  if (posicao === 'so-texto') return 'so-texto';
  return 'corpo';
}

/**
 * Guarda o layout de uma posição de um modelo, ou um layout já pronto (`layout`: o do card do estúdio).
 * Recusa nome repetido na mesma parte.
 */
function guardar(onde, nome, { codigo = null, posicao = null, layout = null, papel = null, ajustes = null, agora = new Date() } = {}) {
  const o = lerOnde(onde);
  const n = exigirNome(nome);
  if (acharItem(o, n)) throw new Error(`já existe o modelo de card "${n}" ${o.geral ? 'nos gerais' : `de ${o.cliente.nome}`} — escolha outro nome`);
  const l0 = layout ? normalizarLayout(layout) : layoutDaPosicao(codigo, posicao);
  const l = ajustes ? { ...l0, elementos: assar(l0.elementos, ajustes) } : l0;
  const item = { nome: n, papel: PAPEIS.includes(papel) ? papel : papelDaPosicao(l.origem?.posicao), ...l, guardado_em: agora.toISOString() };
  gravarItem(o, item);
  return { ...valido(n, item), onde: o.geral ? 'geral' : 'cliente' };
}

/** Um layout que veio de fora (do card do estúdio): só o que interessa, com os campos recalculados. */
function normalizarLayout(l) {
  const elementos = JSON.parse(JSON.stringify(l?.elementos || []));
  if (!elementos.length) throw new Error('este card não tem camadas para guardar');
  return {
    largura: Number(l.largura) || 1080,
    altura: Number(l.altura) || 1350,
    elementos,
    estilos: l.estilos ? JSON.parse(JSON.stringify(l.estilos)) : null,
    slots: slotsDoLayout(elementos, l.slots || []),
    temFoto: elementos.some((e) => e?.tipo === 'foto'),
    origem: l.origem || null,
  };
}

function renomear(onde, nome, novo) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não achei o modelo de card "${nome}"`);
  const n = exigirNome(novo);
  const outro = acharItem(o, n);
  if (outro && chaveDoNome(outro.nome) !== chaveDoNome(item.nome)) throw new Error(`já existe o modelo de card "${outro.nome}" — escolha outro nome`);
  apagarItem(o, item.nome);
  gravarItem(o, { ...item, nome: n });
  return { ...item, nome: n };
}

function remover(onde, nome) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não achei o modelo de card "${nome}"`);
  apagarItem(o, item.nome);
  return true;
}

/** A cópia que vai DENTRO do card (`quadro.layout`): independente do modelo de card guardado. */
function paraOCard(onde, nome) {
  const o = lerOnde(onde);
  const item = acharItem(o, nome);
  if (!item) throw new Error(`não achei o modelo de card "${nome}"`);
  return {
    nome: item.nome,
    onde: o.geral ? 'geral' : 'cliente',
    papel: item.papel,
    elementos: JSON.parse(JSON.stringify(item.elementos)),
    estilos: item.estilos ? JSON.parse(JSON.stringify(item.estilos)) : null,
    slots: item.slots,
    temFoto: item.temFoto,
  };
}

/** Troca o alcance de um modelo de card GERAL (Epic 010): `todos` ou um espaço. */
function definirAlcance(nome, alcance) {
  const o = { geral: true, espaco: alcance };
  const item = acharItem(o, nome);
  if (!item) throw new Error(`"${nome}" não está nos gerais`);
  gravarItem(o, item);
  return { ...item, espaco: espacoAoGravar(o) };
}

module.exports = {
  definirAlcance, GRUPO, PASTA, PAPEIS, assar, listar, listarTudo, guardar, renomear, remover, paraOCard, layoutDaPosicao, posicoesDoModelo, slotsDoLayout, papelDaPosicao };
