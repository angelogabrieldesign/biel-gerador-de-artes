'use strict';

/**
 * As demandas abertas dele, com o cliente casado e `temModelo` (Story 9.1a, 20/10/2026).
 *
 * É o miolo do canal `minhas-demandas` (src/ui/main.js), trazido para o núcleo para a CLI listar
 * (`demandas`) e o lote escolher por cliente/data/tipo sem abrir a tela. O canal continua como
 * está até a 9.1b passar a chamar esta função. Mesmas 5 listas e mesmos status do painel
 * (`clickup.minhasDemandas`, que inclui as `bloqueada`, marcadas).
 */

const clickup = require('./clickup.js');
const material = require('./material.js');
const modelos = require('./modelos.js');
const { filtrarPorLista } = require('./filtro-demandas.js');

/**
 * `cliente` (slug), `ate` (AAAA-MM-DD, inclusive) e `tipo` filtram. O `ate` usa a `dataPostagem`
 * DA LISTA — que já lê o prazo na lista "data no prazo" (Planos de Ação) —, não a de `lerDemanda`,
 * que só lê o nome (correção do @po, 20/10/2026). Demanda sem data fica fora de um filtro por data.
 */
async function demandasAbertas({ forcar = false, cliente = null, ate = null, tipo = null } = {}, deps = {}) {
  const d = {
    minhasDemandas: clickup.minhasDemandas,
    clienteDaDemanda: material.clienteDaDemanda,
    tiposComModelo: () => {
      modelos.sincronizar();
      return modelos.listar().map((m) => m.tipo || 'capa');
    },
    ...deps,
  };
  const r = await d.minhasDemandas({ forcar });
  const tipos = new Set(d.tiposComModelo());
  // objeto novo: o `r` é o do cache do núcleo e não pode ser alterado aqui (mesma regra do canal)
  // o critério mora em filtro-demandas.js (Story 9.2a): o mesmo do painel, que o carrega por <script>
  const demandas = filtrarPorLista(
    r.demandas.map((x) => ({ ...x, slug: d.clienteDaDemanda(x)?.slug || null, temModelo: tipos.has(x.tipo) })),
    { slug: cliente, ate, tipo },
  );
  return { ...r, demandas };
}

module.exports = { demandasAbertas };
