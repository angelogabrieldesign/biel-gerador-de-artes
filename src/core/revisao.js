'use strict';

/**
 * A revisão do lote, peça a peça (Story 9.3a, Epic 009, 20/10/2026): aprovar, desaprovar, pular e
 * refazer o que o lote preparou. A CLI chama daqui; a tela da 9.3b também.
 *
 * Decisões que moram aqui:
 *   - a aprovação fica no ARQUIVO DO LOTE (`demanda.revisao`), nunca em `peca.status`. Diverge do
 *     épico de propósito (@sm/@po, 20/10/2026): `aprendizado.preferencias` pesa `aprovada` com 4, e
 *     uma aprovação ainda reversível mexeria no "mais aprovado" do cliente e no modelo da próxima
 *     demanda. A peça nasce no envio (9.4a);
 *   - aprovar NÃO envia e volta atrás até o envio (pedido dele, 20/10/2026);
 *   - cada ação RELÊ o arquivo do disco, muda só a `revisao` daquela demanda e grava. `lotes.gravar`
 *     regrava o lote inteiro: um lote guardado na memória apagaria o que outra ação gravou;
 *   - um escritor por vez: enquanto o lote prepara (pid vivo) ou envia, tudo aqui recusa. O processo
 *     que prepara regrava o arquivo a cada passo, e a aprovação gravada nessa hora sumiria em silêncio;
 *   - Refazer troca SÓ o modelo (resposta 1 do orquestrador, 20/10/2026), pela regra do estúdio com
 *     os já tentados fora, e prepara só aquela demanda.
 *
 * Toda recusa volta como `{ recusado: true, motivo }` (o molde de `rascunhos.salvarDoLote`): a CLI e a
 * tela dizem a frase; nada some em silêncio.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const lotes = require('./lotes.js');
const rascunhos = require('./rascunhos.js');
const { conferirEstado } = require('./conferencia.js');
const { escolherModelo } = require('./escolher-modelo.js');

/** Só estas aprovam: a peça existe e está na pasta do lote. */
const REVISAVEIS = new Set(['pronta', 'aviso']);
const NAO_PREPARADAS = new Set(['na fila', 'preparando', 'não preparada']);

function depsPadrao() {
  const base = require('./store/base.js');
  const modelos = require('./modelos.js');
  return {
    agora: () => new Date(),
    ler: lotes.ler,
    gravar: lotes.gravar,
    pidVivo: lotes.pidVivo,
    deQuem: rascunhos.deQuem,
    lerRascunho: rascunhos.ler,
    apagarRascunho: rascunhos.apagar,
    porCodigo: modelos.porCodigo,
    catalogo: () => {
      modelos.sincronizar();
      return modelos.listar();
    },
    clientePorSlug: (slug) => base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug) || null,
    preferencias: (clienteId) => require('./aprendizado.js').preferencias(clienteId),
    lerDemanda: (t) => require('./clickup.js').lerDemanda(t, { comentarios: false }),
    clienteDaDemanda: (dem) => require('./material.js').clienteDaDemanda(dem),
    medidas: (c) => require('./fotos.js').medidas(c),
    paleta: (clienteId) => require('./render.js').tokensDoCliente(clienteId).cores || {},
    caminhoDaFoto: (id) => base.consultarUm('SELECT arquivo_path FROM foto WHERE id = ?', id)?.arquivo_path || null,
    prepararLote: (...a) => require('./preparar-demanda.js').prepararLote(...a),
    // as deps do `preparar` no Refazer (a CLI e o teste trocam render, ClickUp e Drive por falsos)
    preparar: {},
  };
}

const recusa = (motivo, extra = {}) => ({ recusado: true, motivo, ...extra });
const idDe = (t) => require('./clickup.js').idDaTarefa(t);

/**
 * O MOTIVO (09/11/2026). O motivo
 * de refazer, desaprovar ou pular é opcional; dito, entra no histórico do lote. Até 300 caracteres.
 */
const MOTIVO_ATE = 300;
const limparMotivo = (m) => String(m ?? '').replace(/\s+/g, ' ').trim().slice(0, MOTIVO_ATE);

/**
 * O ANTES × AGORA (09/11/2026, "comparar versões" do carrossel-skill): o Refazer regrava o MESMO nome, então
 * os PNGs de antes são copiados para `versoes/` ao lado — fora de `dem.arquivos`, o envio não os vê. As 5
 * últimas ficam; a mais velha sai com os arquivos dela.
 */
const VERSOES_ATE = 5;
function guardarVersao(dem, rev, { em, modelo, motivo }) {
  const atuais = (dem.arquivos || []).filter((c) => fs.existsSync(c));
  if (!atuais.length) return;
  const pasta = require('node:path').join(require('node:path').dirname(atuais[0]), 'versoes');
  fs.mkdirSync(pasta, { recursive: true });
  const marca = em.replace(/[^\d]/g, '').slice(0, 17);
  const arquivos = atuais.map((c) => {
    const destino = require('node:path').join(pasta, `${marca}-${require('node:path').basename(c)}`);
    fs.copyFileSync(c, destino);
    return destino;
  });
  rev.versoes ||= [];
  rev.versoes.push({ em, modelo: modelo || null, motivo: motivo || null, arquivos });
  while (rev.versoes.length > VERSOES_ATE) for (const c of rev.versoes.shift().arquivos) fs.rmSync(c, { force: true });
}

/** Quem é o dono do arquivo agora? `null` = ninguém, pode escrever. */
function trava(lote, d) {
  if (lote.estado === 'preparando' && d.pidVivo(lote.pid)) return 'o lote está sendo preparado agora — espere terminar ou cancele';
  // o envio é da 9.4a: sem pid gravado, `enviando` basta; com pid morto, o envio caiu e não segura nada
  if (lote.envio?.estado === 'enviando' && (!lote.envio.pid || d.pidVivo(lote.envio.pid))) return 'o lote está sendo enviado agora — espere terminar ou cancele';
  return null;
}

/** A `revisao` da demanda, criada na primeira ação. `modelosTentados` já nasce com o da preparação. */
function revisaoDe(dem) {
  if (!dem.revisao) {
    dem.revisao = { decisao: null, em: null, assimMesmoComErro: false, erros: [], arquivos: [], modelosTentados: dem.modelo?.codigo ? [dem.modelo.codigo] : [], historico: [] };
  }
  dem.revisao.historico ||= [];
  dem.revisao.modelosTentados ||= [];
  return dem.revisao;
}

function mudarDecisao(rev, acao, para, em, motivo = '') {
  const de = rev.decisao ?? null;
  rev.decisao = para;
  rev.em = para ? em : null;
  if (de !== para || motivo) rev.historico.push({ acao, em, de, para, ...(motivo ? { motivo } : {}) });
}

/**
 * Lê o lote do disco, confere a trava, acha a demanda e roda `fn` nela. `fn` muda `dem.revisao` e
 * pode recusar; só grava se ela não recusou.
 */
function comALote(loteId, tarefa, d, fn) {
  const lote = d.ler(loteId);
  if (!lote) return recusa(`não achei o lote ${loteId}`);
  const travado = trava(lote, d);
  if (travado) return recusa(travado);
  const id = idDe(tarefa);
  const dem = (lote.demandas || []).find((x) => x.tarefa === id);
  if (!dem) return recusa(`a demanda ${id} não está no lote ${lote.id}`);
  if (dem.envio?.situacao === 'enviada') return recusa('já foi para o Drive');
  const r = fn(dem, lote);
  if (r?.recusado) return r;
  d.gravar(lote);
  return { ok: true, tarefa: id, revisao: dem.revisao };
}

function porQueNaoRevisa(dem, lote) {
  if (dem.situacao === 'precisa') return `precisa de você: ${dem.motivo || 'sem peça'}`;
  if (NAO_PREPARADAS.has(dem.situacao)) return `ainda não foi preparada (${dem.situacao}) — lote continuar ${lote.id}`;
  return `não há peça para revisar (${dem.situacao || 'sem situação'})`;
}

// ── a conferência que a revisão mostra

/**
 * A conferência gravada pela preparação; lote da 9.1a/9.2 (sem `conferencia`) calcula na hora, do
 * rascunho, com a MESMA função (AC 3). A `nota` desses lotes só sobrou nos avisos que a 9.1a escreveu
 * com estas frases (`preparar-demanda.js`) — sem elas, um "não coube" antigo passaria como aprovável.
 * Nunca lança: o que der errado vira um aviso.
 */
function conferenciaDe(dem, d) {
  if (Array.isArray(dem.conferencia)) return dem.conferencia;
  try {
    const estado = d.lerRascunho({ tarefa: dem.tarefa });
    if (!estado) return [{ gravidade: 'aviso', card: null, texto: 'não deu para conferir: o rascunho da demanda sumiu' }];
    const modelo = d.porCodigo(estado.modelo || dem.modelo?.codigo);
    if (!modelo) return [{ gravidade: 'aviso', card: null, texto: `não deu para conferir: o modelo ${estado.modelo} não existe mais` }];
    const carrossel = (modelo.tipo || 'capa') === 'carrossel';
    const valores = carrossel ? (estado.quadros || []).map((q) => (q?.soTexto ? null : q?.foto)) : [estado.foto];
    const medidasDasFotos = valores.map((v) => {
      if (!v || v === 'auto') return null;
      const caminho = /^\d+$/.test(String(v)) ? d.caminhoDaFoto(Number(v)) : String(v);
      return caminho ? d.medidas(caminho) || null : null;
    });
    const cliente = estado.slug ? d.clientePorSlug(estado.slug) : null;
    const avisos = dem.avisos || [];
    const nota = {
      coube: !avisos.includes('o texto não coube em algum card — confira na prévia'),
      fonteTrocada: avisos.includes('fonte trocada pelo navegador na prévia'),
    };
    return conferirEstado({ estado, modelo, medidasDasFotos, paleta: cliente ? d.paleta(cliente.id) : [], nota });
  } catch (e) {
    return [{ gravidade: 'aviso', card: null, texto: `não deu para conferir: ${e.message}` }];
  }
}

/** "aprovada", "aprovada assim mesmo", "pulada", "a rever" — a decisão como a CLI e a tela dizem. */
function rotuloDaDecisao(dem) {
  const r = dem.revisao;
  if (r?.decisao === 'aprovada') return r.assimMesmoComErro ? 'aprovada assim mesmo' : 'aprovada';
  if (r?.decisao === 'pulada') return 'pulada';
  if (REVISAVEIS.has(dem.situacao) || dem.situacao === 'precisa') return 'a rever';
  return null;
}

/** O lote com, por demanda, a conferência (gravada ou calculada) e a decisão. Só lê. */
function lista(loteId, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const lote = d.ler(loteId);
  if (!lote) return recusa(`não achei o lote ${loteId}`);
  return {
    lote,
    travado: trava(lote, d),
    demandas: (lote.demandas || []).map((dem) => ({
      ...dem,
      conferencia: REVISAVEIS.has(dem.situacao) ? conferenciaDe(dem, d) : dem.conferencia || [],
      decisao: rotuloDaDecisao(dem),
    })),
  };
}

// ── as ações

const sha1 = (caminho) => crypto.createHash('sha1').update(fs.readFileSync(caminho)).digest('hex');

/**
 * Aprovar: só `pronta` e `aviso`. Grava quando, e o caminho e o sha1 de cada PNG que ele viu — é o que
 * a 9.4a confere para "o que se vê é o que sobe" (QA de 08/10/2026). PNG ausente recusa. Erro na
 * conferência pede `assimMesmo` e fica gravado; aviso não impede nada. Aprovar de novo recalcula.
 */
function aprovar(loteId, tarefa, { assimMesmo = false } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  return comALote(loteId, tarefa, d, (dem, lote) => {
    if (!REVISAVEIS.has(dem.situacao)) return recusa(porQueNaoRevisa(dem, lote));
    const erros = conferenciaDe(dem, d).filter((x) => x.gravidade === 'erro');
    if (erros.length && !assimMesmo) {
      return recusa(`tem ${erros.length} erro(s) na conferência — aprove "assim mesmo" se for isso:\n${erros.map((x) => `  ✕ ${x.texto}`).join('\n')}`, { erros });
    }
    const caminhos = dem.arquivos || [];
    if (!caminhos.length || caminhos.some((c) => !fs.existsSync(c))) return recusa('a prévia sumiu — refaça a demanda');
    const rev = revisaoDe(dem);
    const em = d.agora().toISOString();
    mudarDecisao(rev, 'aprovar', 'aprovada', em);
    rev.em = em;
    rev.assimMesmoComErro = erros.length > 0;
    rev.erros = erros;
    rev.arquivos = caminhos.map((caminho) => ({ caminho, sha1: sha1(caminho) }));
    return null;
  });
}

/** Desaprovar: volta a "a rever" (`null`). Já a rever, não muda nada. */
function desaprovar(loteId, tarefa, { motivo = '' } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const m = limparMotivo(motivo);
  const r = comALote(loteId, tarefa, d, (dem) => {
    const rev = revisaoDe(dem);
    mudarDecisao(rev, 'desaprovar', null, d.agora().toISOString(), m);
    Object.assign(rev, { assimMesmoComErro: false, erros: [], arquivos: [] });
    return null;
  });
  return r;
}

/** Pular: "não vai neste lote" — decisão explícita. Passar para a próxima sem decidir não chama isto. */
function pular(loteId, tarefa, { motivo = '' } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const m = limparMotivo(motivo);
  const r = comALote(loteId, tarefa, d, (dem, lote) => {
    if (NAO_PREPARADAS.has(dem.situacao)) return recusa(porQueNaoRevisa(dem, lote));
    const rev = revisaoDe(dem);
    mudarDecisao(rev, 'pular', 'pulada', d.agora().toISOString(), m);
    Object.assign(rev, { assimMesmoComErro: false, erros: [], arquivos: [] });
    return null;
  });
  return r;
}

/**
 * `--todas-sem-erro`: as `pronta` e `aviso` sem item de erro. Nunca as com erro (essas pedem o "assim
 * mesmo" uma a uma) nem as que ele pulou. Cada aprovação relê o arquivo, como as de uma por uma.
 */
function aprovarTodasSemErro(loteId, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const lote = d.ler(loteId);
  if (!lote) return recusa(`não achei o lote ${loteId}`);
  const travado = trava(lote, d);
  if (travado) return recusa(travado);
  const aprovadas = [];
  const deFora = [];
  for (const dem of lote.demandas || []) {
    if (!REVISAVEIS.has(dem.situacao)) { deFora.push({ tarefa: dem.tarefa, porque: porQueNaoRevisa(dem, lote) }); continue; }
    if (dem.envio?.situacao === 'enviada') { deFora.push({ tarefa: dem.tarefa, porque: 'já foi para o Drive' }); continue; }
    if (dem.revisao?.decisao === 'pulada') { deFora.push({ tarefa: dem.tarefa, porque: 'você pulou' }); continue; }
    const erros = conferenciaDe(dem, d).filter((x) => x.gravidade === 'erro');
    if (erros.length) { deFora.push({ tarefa: dem.tarefa, porque: `tem erro na conferência (${erros.map((x) => x.texto).join('; ')})` }); continue; }
    const r = aprovar(lote.id, dem.tarefa, {}, d);
    if (r.recusado) deFora.push({ tarefa: dem.tarefa, porque: r.motivo });
    else aprovadas.push(dem.tarefa);
  }
  return { ok: true, aprovadas, deFora };
}

/**
 * Ajustar e voltar (Story 9.3b, AC 8): ele mexeu no estúdio e, ao voltar à revisão, o estúdio GEROU a
 * peça do jeito de hoje (é peça de verdade: entrou em `peca`, com `registrarUso`). A demanda passa a
 * mostrar os PNGs dessa geração, guarda o `pecaId` (o envio da 9.4a sobe essa peça) e troca a
 * conferência pela do estúdio naquela geração — a completa, com o DOM; sem isso o "aprovar assim
 * mesmo" olharia a prévia antiga (correção 5 do @po). A aprovação que houvesse é desfeita: o que ele
 * aprovou não é mais o que está na tela. Nada aqui gera nem cria peça: só registra o que o estúdio fez.
 */
function ajustado(loteId, tarefa, { pecaId = null, arquivos = [], conferencia = [] } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  return comALote(loteId, tarefa, d, (dem, lote) => {
    if (!REVISAVEIS.has(dem.situacao)) return recusa(porQueNaoRevisa(dem, lote));
    const lista = (arquivos || []).filter((c) => typeof c === 'string' && c);
    if (!lista.length || lista.some((c) => !fs.existsSync(c))) return recusa('a geração do estúdio não deixou o PNG — a demanda ficou como estava');
    const rev = revisaoDe(dem);
    const em = d.agora().toISOString();
    const de = rev.decisao ?? null;
    Object.assign(rev, { decisao: null, em: null, assimMesmoComErro: false, erros: [], arquivos: [], pecaId: pecaId ?? null });
    rev.historico.push({ acao: 'ajustar no estúdio', em, de, para: null, pecaId: pecaId ?? null });
    dem.arquivos = lista;
    dem.conferencia = (conferencia || []).map((x) => ({ gravidade: x.gravidade === 'erro' ? 'erro' : 'aviso', card: x.card ?? null, texto: String(x.texto || '') }));
    return null;
  });
}

/**
 * As fotos que o rascunho tem, para o Refazer não sortear de novo (`fotosDoRascunho`, em
 * preparar-demanda.js, monta as cartas). Sem rascunho, `null`: a preparação escolhe como sempre.
 */
function fotosDe(estado, dem) {
  if (!estado) return null;
  const carrossel = Array.isArray(estado.quadros) && estado.quadros.length > 0;
  return {
    valores: carrossel ? estado.quadros.map((q) => q?.foto || null) : [estado.foto || null],
    ladoALado: estado.ladoALado ? { modo: estado.ladoALado.modo, direita: estado.fotosExtras?.[2]?.foto || null } : null,
    mapaDoDrive: estado.mapaDoDrive || {},
    fotos: dem.fotos || [],
    // o aviso de foto repetida da preparação (ressalva 1 do QA da 9.3a): o Refazer reaproveita as fotos e
    // o aviso tem de vir junto, senão a demanda vira "pronta" com a mesma foto em todos os cards
    avisos: dem.avisos || [],
  };
}

/**
 * Refazer: o PRÓXIMO modelo pela regra (próprio → mais aprovado → catálogo), pulando os já tentados;
 * `mesmoModelo` refaz com o atual (o "a copy mudou — refazer?" da 9.3b). Relê a tarefa, reaproveita
 * as fotos, refaz o corte, prepara SÓ esta demanda e desfaz a aprovação. Rascunho DELE (ajustou no
 * estúdio) pede `sim` antes de tocar em qualquer coisa — nunca apagar trabalho dele (Epic 009).
 */
async function refazer(loteId, tarefa, { sim = false, mesmoModelo = false, motivo = '' } = {}, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const lote = d.ler(loteId);
  if (!lote) return recusa(`não achei o lote ${loteId}`);
  const travado = trava(lote, d);
  if (travado) return recusa(travado);
  const id = idDe(tarefa);
  const dem = (lote.demandas || []).find((x) => x.tarefa === id);
  if (!dem) return recusa(`a demanda ${id} não está no lote ${lote.id}`);
  if (dem.envio?.situacao === 'enviada') return recusa('já foi para o Drive');
  if (NAO_PREPARADAS.has(dem.situacao)) return recusa(porQueNaoRevisa(dem, lote));
  const dele = d.deQuem({ tarefa: id }) === 'dele';
  if (dele && !sim) return recusa('isso joga fora os seus ajustes — refazer mesmo?', { pedeSim: true });

  const estado = d.lerRascunho({ tarefa: id });
  const rev = revisaoDe(dem);
  const atual = dem.modelo?.codigo || estado?.modelo || null;
  let modeloForcado = null;
  if (atual && mesmoModelo) {
    modeloForcado = { codigo: atual, porque: `refeito com o mesmo modelo: ${atual}` };
  } else if (mesmoModelo) {
    return recusa('esta demanda ainda não tem modelo — refaça sem "mesmo modelo"');
  } else if (atual) {
    // o tipo e o cliente da demanda: do rascunho e do catálogo; sem eles, da própria tarefa (1 GET)
    let tipo = d.porCodigo(atual)?.tipo || null;
    let slug = estado?.slug || null;
    if (!tipo || !slug) {
      const lida = await d.lerDemanda(id);
      tipo ||= lida.tipo;
      slug ||= d.clienteDaDemanda(lida)?.slug || null;
    }
    const cliente = slug ? d.clientePorSlug(slug) : null;
    if (!rev.modelosTentados.includes(atual)) rev.modelosTentados.push(atual);
    const { modelo: proximo } = escolherModelo({
      tipo,
      slug,
      modelos: d.catalogo(),
      preferencias: cliente ? d.preferencias(cliente.id) : null,
      excluir: rev.modelosTentados,
    });
    if (!proximo) return recusa('não há outro modelo do tipo que sirva a este cliente');
    modeloForcado = { codigo: proximo.codigo, porque: `refeito com o próximo modelo: ${proximo.codigo} (antes: ${atual})` };
  }
  // sem modelo nenhum (a demanda parou antes dele): prepara de novo pela regra de sempre

  // daqui em diante muda coisa — tudo o que podia recusar já recusou
  const fotosForcadas = fotosDe(estado, dem);
  if (dele) d.apagarRascunho({ tarefa: id });
  const em = d.agora().toISOString();
  const de = rev.decisao ?? null;
  const m = limparMotivo(motivo);
  const acao = mesmoModelo ? 'refazer com o mesmo modelo' : 'refazer';
  guardarVersao(dem, rev, { em, modelo: atual, motivo: m });
  Object.assign(rev, { decisao: null, em: null, assimMesmoComErro: false, erros: [], arquivos: [] });
  // a peça do "Ajustar" (9.3b) era a geração do estúdio; refeita, a demanda volta a ser a prévia do lote
  delete rev.pecaId;
  if (modeloForcado && !rev.modelosTentados.includes(modeloForcado.codigo)) rev.modelosTentados.push(modeloForcado.codigo);
  rev.historico.push({ acao, em, de, para: null, ...(modeloForcado ? { modelo: modeloForcado.codigo } : {}), ...(m ? { motivo: m } : {}) });
  d.gravar(lote);

  const forcar = { [id]: { ...(modeloForcado ? { modeloForcado } : {}), ...(fotosForcadas ? { fotosForcadas } : {}) } };
  const r = await d.prepararLote({ lote, so: [id], forcar }, d.preparar, {});
  const nova = r.lote.demandas.find((x) => x.tarefa === id);
  return { ok: true, tarefa: id, demanda: nova, modelo: nova?.modelo?.codigo || null, antes: atual };
}

module.exports = { lista, aprovar, desaprovar, pular, aprovarTodasSemErro, refazer, ajustado, conferenciaDe, rotuloDaDecisao, trava, REVISAVEIS };
