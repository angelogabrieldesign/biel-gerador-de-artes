'use strict';

/**
 * Qual modelo a demanda abre — uma regra só, no núcleo (Story 9.1a, Epic 009, 20/10/2026).
 *
 * Até aqui a regra morava metade na tela: o canal `demanda` (src/ui/main.js) escolhia o do tipo
 * que serve ao cliente, com o próprio dele primeiro, e `puxarDemandaDeFato` (app.js) ainda trocava
 * pelo "mais aprovado". O lote (`lote preparar`) não abre a tela, então precisa da mesma regra
 * aqui. Desde a 9.1b (20/10/2026) estúdio e lote chamam esta função: o canal `demanda` passa o modelo
 * aberto e o `doClique` da tela, e `puxarDemandaDeFato` só aplica o que volta. Mexer na regra é mexer
 * SÓ aqui — test/tela-sem-regra-do-modelo.test.js reprova se ela voltar a ser escrita na tela.
 *
 * A ordem (a mesma da tela):
 *   1. o modelo tem que ser do TIPO da peça e SERVIR ao cliente (geral ou dele) — senão troca;
 *   2. o PRÓPRIO do cliente vem primeiro, a menos que ele tenha clicado num modelo (Story 1.6/13/10);
 *   3. o MAIS APROVADO do cliente (`aprendizado.preferencias`), se for do tipo, servir a ele, não
 *      for o próprio aberto e NÃO for o último usado (Story 1.7: repetir layout dá cara de template);
 *   4. senão, o primeiro do catálogo.
 *
 * 🔴 "Último usado" é `preferencias.ultimo` — a peça mais recente do cliente, de QUALQUER tipo —,
 * como a tela faz. Não `pecas.ultimoModelo(cliente, tipo)`, que é a regra das opções e daria outro
 * resultado (correção do @po na validação da 9.1, 20/10/2026).
 *
 * Função pura: recebe o catálogo e as preferências prontos.
 */

const TIPOS_COM_MODELO = ['capa', 'estatico', 'carrossel'];

// o mesmo de modelos.js (Epic 010: o espaço do cliente também conta)
const servePara = (m, slug) => require('./modelos.js').servePara(m, slug);

/** "mais aprovado: 4 de 6 peças, não é o último usado" (sem peça aprovada, "mais usado"). */
function porqueDaPreferencia(p) {
  const qual = p.porAprovadas === false ? 'mais usado' : 'mais aprovado';
  const quanto = Number.isFinite(p.vezes) ? `${p.vezes} de ${p.amostras} peças` : `em ${p.amostras} peças`;
  return `${qual}: ${quanto}, não é o último usado`;
}

/**
 * @param {object} e
 * @param {string} e.tipo        tipo da peça (capa, estatico, carrossel…)
 * @param {string} e.slug        cliente casado
 * @param {object[]} e.modelos   o catálogo (`modelos.listar()`), todos os tipos, na ordem do catálogo
 * @param {string|object} [e.atual]  o modelo aberto no estúdio (o canal `demanda` passa; o lote não)
 * @param {boolean} [e.doClique] o aberto veio de clique dele num modelo — aí o clique manda
 * @param {object} [e.preferencias] `aprendizado.preferencias(clienteId)`
 * @param {string[]} [e.excluir]  códigos que não entram (o Refazer da 9.3a: os modelos já tentados)
 * @returns {{ modelo: object|null, porque: string }}
 */
function escolherModelo({ tipo, slug = null, modelos: catalogo = [], atual = null, doClique = false, preferencias = null, excluir = [] } = {}) {
  // Refazer (Story 9.3a, 20/10/2026): o "próximo modelo" é a MESMA regra com os já tentados fora do
  // catálogo — filtrados antes de tudo, então próprio, mais aprovado e catálogo seguem a ordem de
  // sempre. Vazio, o catálogo é o mesmo array: nada muda para o estúdio nem para o lote.
  const modelos = excluir?.length ? catalogo.filter((m) => !excluir.includes(m.codigo)) : catalogo;
  const porCodigo = (c) => modelos.find((m) => m.codigo === c) || null;
  const codigoAtual = atual && typeof atual === 'object' ? atual.codigo : atual;
  let aberto = codigoAtual ? porCodigo(codigoAtual) : null;
  let porque = aberto ? (doClique ? 'modelo que você escolheu' : 'modelo aberto no estúdio') : null;

  // 1 e 2 — o do tipo, que serve ao cliente, o dele primeiro (o `sort` é estável: o resto fica na
  // ordem do catálogo)
  const doTipo = (TIPOS_COM_MODELO.includes(tipo) ? modelos.filter((m) => m.tipo === tipo) : [])
    .filter((m) => servePara(m, slug))
    .sort((a, b) => (b.dono === slug) - (a.dono === slug));
  const primeiro = doTipo[0] || null;
  const proprio = !!(primeiro && slug && primeiro.dono === slug);
  const deOutroTipoOuCliente = !aberto || (aberto.tipo || 'capa') !== tipo || (slug && !servePara(aberto, slug));
  if (primeiro && deOutroTipoOuCliente) {
    // obrigatório, com clique ou sem: o aberto não serve a esta peça
    aberto = primeiro;
    porque = proprio ? 'modelo próprio do cliente' : 'primeiro do catálogo';
  } else if (proprio && aberto?.dono !== slug && !doClique) {
    aberto = primeiro;
    porque = 'modelo próprio do cliente';
  }
  if (aberto && slug && aberto.dono === slug && !doClique) porque = 'modelo próprio do cliente';

  // 3 — o mais aprovado
  const p = preferencias;
  const preferido = p?.modelo ? porCodigo(p.modelo) : null;
  if (
    preferido &&
    !doClique &&
    // fora do catálogo o tipo cai em "capa" — como a tela (app.js)
    (!tipo || (preferido.tipo || 'capa') === tipo) &&
    p.modelo !== p.ultimo &&
    p.modelo !== aberto?.codigo &&
    aberto?.dono !== slug &&
    servePara(preferido, slug)
  ) {
    aberto = preferido;
    porque = porqueDaPreferencia(p);
  }

  if (!aberto) return { modelo: null, porque: 'nenhum modelo do tipo serve ao cliente' };
  return { modelo: aberto, porque };
}

module.exports = { escolherModelo, TIPOS_COM_MODELO };
