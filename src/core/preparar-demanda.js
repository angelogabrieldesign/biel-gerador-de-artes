'use strict';

/**
 * Preparar UMA demanda sem a tela (Story 9.1a, Epic 009, 20/10/2026).
 *
 * Pedido dele: "isso vai ajudar muito! se conseguirmos deixar ela redonda vai salvar muito!". O lote
 * faz, fora da frente dele, o que o estúdio faz ao abrir a demanda — puxar, escolher o modelo,
 * dividir o texto, baixar e escolher foto, enquadrar — e grava o RASCUNHO no mesmo formato do
 * `fotografarRascunho` da tela: ao abrir, "Continuar" e a peça aparece montada.
 *
 * O que NÃO acontece aqui, de propósito:
 *   - a prévia não é peça: nada entra em `peca`, nada conta no aprendizado nem no "último modelo",
 *     e `fotos.registrarUso` não é chamado (isso é quando ele gera/envia — "opção não é peça");
 *   - nada vai ao Drive nem ao ClickUp (só leitura da tarefa) — o envio é a 9.4;
 *   - rascunho dele não é tocado (`rascunhos.salvarDoLote` recusa).
 *
 * Toda IO vem por `deps`, para o teste rodar sem ClickUp, sem Drive e sem navegador.
 */

const clickup = require('./clickup.js');
const material = require('./material.js');
const modelos = require('./modelos.js');
const frase = require('./frase.js');
const fotos = require('./fotos.js');
const rascunhos = require('./rascunhos.js');
const { escolherModelo, TIPOS_COM_MODELO } = require('./escolher-modelo.js');
const { escolherFotosDaDemanda } = require('./escolher-fotos-da-demanda.js');
const { conferirEstado } = require('./conferencia.js');

// O mesmo "meio da foto" que a tela usa no lado a lado (app.js, MEIO_DA_FOTO).
const MEIO_DA_FOTO = { zoom: 100, x: 50, y: 30, dx: 0, dy: 0 };

/** Erro com a etapa em que aconteceu — a demanda vira ✗ com ela, e as outras seguem. */
class FalhaNaEtapa extends Error {
  constructor(etapa, causa) {
    super(causa?.message || String(causa));
    this.etapa = etapa;
  }
}

function depsPadrao() {
  const base = require('./store/base.js');
  return {
    lerDemanda: (t) => clickup.lerDemanda(t, { comentarios: false }),
    clienteDaDemanda: material.clienteDaDemanda,
    catalogo: () => {
      modelos.sincronizar();
      return modelos.listar();
    },
    porCodigo: modelos.porCodigo,
    preferencias: (clienteId) => require('./aprendizado.js').preferencias(clienteId),
    alvoDoRosto: (clienteId) => require('./aprendizado.js').alvoDoRosto(clienteId),
    enquadrar: (foto, alvo, medidas) => require('./aprendizado.js').enquadrarPeloRosto(foto, alvo, medidas),
    autor: (clienteId, nome) => {
      const t = (chave) => base.consultarUm("SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = 'textos' AND chave = ?", clienteId, chave)?.valor || '';
      return { nome: t('autor_nome') || nome, handle: t('autor_handle') };
    },
    versaoParaRender: fotos.versaoParaRender,
    renderizarModelo: (...a) => require('./opcoes.js').renderizarModelo(...a),
    // a conferência (9.3a): a foto ORIGINAL medida (no PC, null) e as cores da marca do cliente
    medidas: fotos.medidas,
    paleta: (clienteId) => require('./render.js').tokensDoCliente(clienteId).cores || {},
    caminhoDaFoto: (id) => base.consultarUm('SELECT arquivo_path FROM foto WHERE id = ?', id)?.arquivo_path || null,
    deQuemORascunho: rascunhos.deQuem,
    salvarRascunho: rascunhos.salvarDoLote,
    pastaDaPrevia: (loteId, tarefa) => require('./pastas.js').saida('lote', String(loteId), require('./pastas.js').nomeDaTarefa(tarefa)),
    plataforma: process.platform,
    agora: () => performance.now(),
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

/**
 * Lê a tarefa. 429 (limite de 100 pedidos/min do ClickUp): espera e tenta UMA vez de novo; falhou
 * de novo, a demanda sai ✗ na etapa `puxar`. O backoff completo é da 9.4.
 */
async function puxar(tarefa, d) {
  try {
    return await d.lerDemanda(tarefa);
  } catch (e) {
    if (!/\b429\b/.test(e.message)) throw e;
    await d.esperar(15_000);
    return d.lerDemanda(tarefa);
  }
}

/** Uma frase só para "precisa de você" (AC 10). `null` = pode montar. */
function motivoParaNaoMontar(dem, cliente, d) {
  const status = String(dem.status || '').toLowerCase();
  if (clickup.STATUS_BLOQUEADOS.includes(status)) return `status "${status}" — esperando outra pessoa`;
  if (!cliente) return `cliente "${dem.cliente || '?'}" não está cadastrado aqui (ou o nome casa com mais de um)`;
  if (!TIPOS_COM_MODELO.includes(dem.tipo)) return `tipo "${dem.tipo}" não tem modelo no gerador`;
  if (d.deQuemORascunho({ tarefa: dem.id }) === 'dele') return 'já tem um rascunho seu';
  if (dem.tipo === 'carrossel' ? !(dem.quadros || []).some(Boolean) : !dem.titulo) {
    return dem.tipo === 'carrossel'
      ? 'a copy não tem o texto dos cards (CARD 1, CARD 2…)'
      : 'a copy não marcou o texto da arte (TÍTULO DA CAPA, TEXTO…)';
  }
  return null;
}

/**
 * As fotos que o rascunho já tinha, no formato de `escolherFotosDaDemanda` — o Refazer da 9.3a troca
 * SÓ o modelo (resposta 1 do orquestrador, 20/10/2026): foto errada ele troca em Ajustar, não aqui.
 * Nada é sorteado de novo; o selo e a origem de cada uma vêm do registro da preparação anterior.
 * O corte NÃO vem junto: depende do modelo e é refeito.
 *
 * @param {{ valores: (string|null)[], ladoALado: {modo, direita}|null, mapaDoDrive: object, fotos: object[], avisos?: string[] }} forcadas
 */
function fotosDoRascunho(forcadas, { carrossel, soTexto }, d) {
  const avisos = [];
  const cards = soTexto.map((so, i) => {
    const valor = forcadas.valores?.[i];
    if (so || !valor || valor === 'auto') return null;
    const doAcervo = /^\d+$/.test(String(valor));
    const caminho = doAcervo ? d.caminhoDaFoto(Number(valor)) : String(valor);
    if (!caminho) {
      avisos.push(`card ${i + 1}: a foto da preparação não está mais no acervo`);
      return null;
    }
    const nome = String(caminho).split(/[\\/]/).pop();
    // a origem e o selo só valem para a MESMA foto: se ele trocou no estúdio, a foto é dele, sem selo
    const antes = (forcadas.fotos || []).find((x) => x.card === i + 1 && x.nome === nome) || {};
    return {
      valor: String(valor),
      caminho,
      ...(doAcervo ? { fotoId: Number(valor) } : {}),
      de: antes.de || 'rascunho',
      escolhidaPeloApp: !!antes.escolhidaPeloApp,
      nome,
      porque: antes.porque || 'a foto que o rascunho já tinha',
    };
  });
  // a mesma foto em mais de um card (ressalva 1 do QA da 9.3a, 20/10/2026): o Refazer perdia o aviso
  // da preparação e a demanda saía "pronta" sem a ressalva. A frase de antes volta; se a repetição é
  // nova (ele repetiu no estúdio), uma frase própria
  const usadas = cards.filter(Boolean).map((c) => c.caminho);
  const distintas = new Set(usadas).size;
  if (carrossel && usadas.length > distintas) {
    const deAntes = (forcadas.avisos || []).filter((a) => /: repeti/.test(a));
    avisos.push(...(deAntes.length ? deAntes : [`a mesma foto em mais de um card: ${distintas} foto(s) para ${usadas.length} card(s)`]));
  }
  const ladoALado = !carrossel && forcadas.ladoALado?.direita && cards[0]?.caminho
    ? { modo: forcadas.ladoALado.modo === 'rosto' ? 'rosto' : 'lado', esquerda: cards[0].caminho, direita: forcadas.ladoALado.direita }
    : null;
  return { cards, ladoALado, avisos, mapaDoDrive: { ...(forcadas.mapaDoDrive || {}) } };
}

/**
 * @param {object} e
 * @param {string} e.tarefa  id ou link
 * @param {{ id: string, acervo: Set, drive: Set, navegador?: object }} e.lote
 * @param {{ codigo: string, porque: string }} [e.modeloForcado]  o Refazer (9.3a): pula `escolherModelo`
 * @param {object} [e.fotosForcadas]  o Refazer (9.3a): as fotos do rascunho (`fotosDoRascunho`), sem sortear
 * @returns {Promise<{ tarefa, nome, situacao: 'pronta'|'aviso'|'precisa', motivo, etapa, avisos, escolhas, modelo, fotos, tempos, arquivos, conferencia, estado }>}
 */
async function preparar({ tarefa, lote, modeloForcado = null, fotosForcadas = null }, deps = {}) {
  const d = { ...depsPadrao(), ...deps };
  const t0 = d.agora();
  const tempos = {};
  const medir = async (etapa, fn) => {
    const i = d.agora();
    try {
      return await fn();
    } catch (e) {
      throw e instanceof FalhaNaEtapa ? e : new FalhaNaEtapa(etapa, e);
    } finally {
      tempos[etapa] = Math.round((tempos[etapa] || 0) + d.agora() - i);
    }
  };
  const saida = { tarefa: String(tarefa), nome: null, situacao: null, motivo: null, etapa: null, avisos: [], escolhas: {}, modelo: null, fotos: [], tempos, arquivos: [], conferencia: null, estado: null };
  const fim = (situacao, motivo = null, etapa = null) => {
    tempos.total = Math.round(d.agora() - t0);
    return Object.assign(saida, { situacao, motivo, etapa });
  };

  try {
    const dem = await medir('puxar', () => puxar(tarefa, d));
    saida.tarefa = dem.id || saida.tarefa;
    saida.nome = dem.nome || null;
    // a demanda do Cadu não traz o dia no nome: o envio precisa dele para achar a pasta
    if (/^ad:/.test(saida.tarefa)) saida.dataPostagem = dem.dataPostagem || null;
    const cliente = d.clienteDaDemanda(dem);
    const naoMonta = motivoParaNaoMontar(dem, cliente, d);
    if (naoMonta) return fim('precisa', naoMonta);
    saida.escolhas.cliente = `${cliente.nome} (casado pelo nome da tarefa)`;
    saida.escolhas.tipo = `${dem.tipo} (pelo nome da tarefa)`;

    // o modelo — a regra do estúdio, no núcleo; no Refazer, o que a revisão já escolheu pela mesma regra
    let modelo;
    let porque;
    if (modeloForcado) {
      modelo = d.porCodigo(modeloForcado.codigo);
      // a copy relida pode ter mudado o tipo: o modelo de antes não serve mais e quem decide é ele
      if (!modelo || (modelo.tipo || 'capa') !== dem.tipo || !modelos.servePara(modelo, cliente.slug)) {
        return fim('precisa', `o modelo ${modeloForcado.codigo} não serve mais a este ${dem.tipo} do cliente`);
      }
      porque = modeloForcado.porque;
    } else {
      const escolha = escolherModelo({
        tipo: dem.tipo,
        slug: cliente.slug,
        modelos: d.catalogo(),
        preferencias: d.preferencias(cliente.id),
      });
      porque = escolha.porque;
      modelo = escolha.modelo ? d.porCodigo(escolha.modelo.codigo) : null;
    }
    if (!modelo) return fim('precisa', 'nenhum modelo do tipo serve ao cliente');
    saida.modelo = { codigo: modelo.codigo, nome: modelo.nome, porque };
    saida.escolhas.modelo = `${modelo.codigo}: ${porque}`;

    // o texto pelos campos de cada card — o encadeamento do canal `demanda`
    const carrossel = modelo.tipo === 'carrossel';
    const textos = carrossel ? dem.quadros : [dem.titulo];
    const soTexto = textos.map((_, i) => (carrossel ? !!dem.quadrosSoTexto?.[i] : false));
    const fotoPedida = textos.map((_, i) => (carrossel ? dem.quadrosFotoPedida?.[i] || null : null));
    const valores = textos.map((q, i) =>
      q ? frase.dividir(q, modelos.slotsDoQuadro(modelo, carrossel ? { atual: i + 1, total: textos.length, soTexto: soTexto[i] } : { atual: 1, total: 1 })) : {},
    );
    const vazios = textos.map((q, i) => (q ? null : i + 1)).filter(Boolean);
    if (carrossel && vazios.length) saida.avisos.push(`card(s) ${vazios.join(', ')} sem texto na copy — só instrução para o designer`);

    // as fotos
    const f = await medir('fotos', () => (fotosForcadas
      ? fotosDoRascunho(fotosForcadas, { carrossel, soTexto }, d)
      : escolherFotosDaDemanda({ demanda: dem, cliente, carrossel, soTexto, fotoPedida, lote }, d)));
    saida.avisos.push(...f.avisos);
    const comFoto = soTexto.map((s) => !s);
    if (comFoto.some(Boolean) && !f.cards.some(Boolean)) {
      return fim('precisa', 'nenhuma foto serviu: a copy não apontou foto e o acervo do cliente não tem foto classificada');
    }
    saida.fotos = f.cards.map((c, i) => (c ? { card: i + 1, de: c.de, nome: c.nome, escolhidaPeloApp: c.escolhidaPeloApp, porque: c.porque, ...(c.escolhidaPeloApp ? { selo: 'foto escolhida pelo app' } : {}) } : { card: i + 1, de: soTexto[i] ? 'só texto' : null, nome: null }));

    // o corte: rosto no alvo do cliente (Mac); no PC não há Vision → o corte padrão do modelo
    const cortes = await medir('corte', () => {
      if (f.ladoALado) return f.cards.map(() => ({ ...MEIO_DA_FOTO }));
      if (d.plataforma !== 'darwin') {
        if (f.cards.some(Boolean)) saida.avisos.push('sem rosto no PC: corte padrão');
        return f.cards.map(() => null);
      }
      let alvo = null;
      try { alvo = d.alvoDoRosto(cliente.id); } catch { /* sem alvo: corte padrão */ }
      return f.cards.map((c, i) => {
        if (!c?.caminho || c.vaga) return null; // a imagem-espaço não tem rosto
        try {
          const r = d.enquadrar(c.caminho, alvo, { largura: modelo.largura || 1080, altura: modelo.altura || 1350 });
          if (r?.ok) return { zoom: Math.round(r.zoom * 100), x: Math.round(r.x), y: Math.round(r.y), dx: 0, dy: 0 };
          saida.escolhas[`corte ${i + 1}`] = `corte padrão do modelo (${r?.motivo || 'sem rosto'})`;
        } catch (e) {
          // nunca erro por causa do corte (AC 6)
          saida.escolhas[`corte ${i + 1}`] = `corte padrão do modelo (${e.message})`;
        }
        return null;
      });
    });
    cortes.forEach((c, i) => { if (c && !f.ladoALado) saida.escolhas[`corte ${i + 1}`] = `rosto no alvo do cliente (zoom ${c.zoom}%)`; });

    // a prévia: um PNG por card, no navegador do lote
    const destino = d.pastaDaPrevia(lote.id, saida.tarefa);
    const autor = d.autor(cliente.id, cliente.nome);
    const temSlot = (s) => (modelo.slots || []).some((x) => x.slot === s);
    const comAutor = (v) => ({ ...v, ...(temSlot('autor_nome') && autor.nome ? { autor_nome: autor.nome } : {}), ...(temSlot('autor_handle') && autor.handle ? { autor_handle: autor.handle } : {}) });
    const r = await medir('render', async () => {
      // `await`: no app a redução é pedida ao processo principal (o `nativeImage` mora lá — Story 9.2a);
      // na CLI a função é síncrona e o `await` não muda nada. Uma foto de cada vez, sem repetir.
      const reduzidas = new Map();
      for (const c of [...f.cards.map((x, i) => (soTexto[i] ? null : x?.caminho)), f.ladoALado?.direita]) {
        if (!c || reduzidas.has(c)) continue;
        const v = await d.versaoParaRender(c);
        if (v.aviso) saida.avisos.push(v.aviso);
        reduzidas.set(c, v.caminho);
      }
      const reduzir = (c) => (c ? reduzidas.get(c) : null);
      const fracao = (e) => (e ? { ...e, zoom: e.zoom / 100 } : undefined);
      const telas = valores.map((v, i) => ({
        valores: comAutor(v),
        fotoPath: soTexto[i] ? null : reduzir(f.cards[i]?.caminho),
        extra: {
          criadoPara: modelo.criado_para, // o dono do modelo do Figma vê igual ao Figma (como o estúdio)
          ...(cortes[i] ? { enquadramento: fracao(cortes[i]) } : {}),
          ...(soTexto[i] ? { semFoto: true } : {}),
          ...(carrossel ? { quadro: { atual: i + 1, total: valores.length, soTexto: soTexto[i] } } : {}),
          ...(f.ladoALado ? { divisao: f.ladoALado.modo, fotosExtras: { 2: { caminho: reduzir(f.ladoALado.direita), ...fracao(MEIO_DA_FOTO) } } } : {}),
        },
      }));
      // um navegador para o lote INTEIRO, aberto na primeira prévia (nunca um por demanda)
      const navegador = lote.abrirNavegador ? await lote.abrirNavegador() : lote.navegador;
      return d.renderizarModelo({ modelo, clienteId: cliente.id, telas, carrossel, destino, navegador, nomeArquivo: (i) => (carrossel ? `card-${String(i + 1).padStart(2, '0')}.png` : 'peca.png') });
    });
    saida.arquivos = r.arquivos;
    saida.avisos.push(...(r.avisos || []));
    if (r.nota.fonteTrocada) saida.avisos.push('fonte trocada pelo navegador na prévia');
    if (!r.nota.coube) saida.avisos.push('o texto não coube em algum card — confira na prévia');
    else if (r.nota.ajustado) saida.avisos.push('texto encolhido para caber');

    // o rascunho, no formato do `fotografarRascunho` (src/ui/render/app.js); o que o lote não
    // conhece fica no vazio que `aplicarRascunho` já trata
    const mapaDoDrive = f.mapaDoDrive;
    const emUso = [...f.cards.map((c) => c?.caminho), f.ladoALado?.direita].filter(Boolean);
    const estado = {
      tarefa: saida.tarefa,
      nomeDemanda: dem.nome || null,
      slug: cliente.slug,
      modelo: modelo.codigo,
      quadros: carrossel
        ? valores.map((v, i) => ({ valores: v, foto: soTexto[i] ? null : f.cards[i]?.valor || null, soTexto: soTexto[i], ...(f.cards[i]?.vaga && !soTexto[i] ? { fotoVaga: f.cards[i].vaga } : {}), ...(cortes[i] ? { enquadramento: cortes[i] } : {}) }))
        : [],
      quadroAtivo: 0,
      valores: carrossel ? null : valores[0],
      // a foto geral nunca é a imagem-espaço: o card sem a sua herda dela
      foto: carrossel ? (f.cards.find((c) => c && !c.vaga)?.valor || 'auto') : f.cards[0]?.valor || 'auto',
      enquadramento: carrossel ? null : cortes[0] || null,
      fotosExtras: f.ladoALado ? { 2: { foto: f.ladoALado.direita, rotulo: 'direita (depois)', enquadramento: { ...MEIO_DA_FOTO } } } : {},
      cores: {},
      ordem: [],
      posicaoBloco: null,
      progresso: false,
      caixas: {},
      desloc: {},
      fontes: {},
      ladoALado: f.ladoALado ? { modo: f.ladoALado.modo } : null,
      coresElementos: {},
      camadas: {},
      elementosDoCard: [],
      tipografia: {},
      notas: [],
      variantes: [],
      versoes: [],
      soTexto: false,
      // o layout trocado da peça de um card só (10/11/2026): o lote monta pelo modelo, sem troca
      layoutUnico: null,
      fotosDoDrive: [...new Set(emUso.map((c) => mapaDoDrive[c]).filter(Boolean))],
      mapaDoDrive,
      lote: {
        id: lote.id,
        preparadoEm: new Date().toISOString(),
        computador: lote.computador || `${process.platform}`,
        escolhas: saida.escolhas,
        fotos: saida.fotos,
        avisos: saida.avisos,
        atualizadaEm: dem.atualizadaEm || null,
      },
    };
    const gravado = d.salvarRascunho(estado);
    if (gravado?.recusado) return fim('precisa', gravado.motivo);
    saida.estado = { ...estado, origem: 'lote' };
    const situacao = saida.avisos.length ? 'aviso' : 'pronta';

    // a conferência (Story 9.3a, AC 3): calculada no fim, com as medidas que já há. Ela NUNCA derruba
    // a preparação: se lançar, a demanda fica com a situação que tinha e ganha só o aviso
    try {
      const medidasDasFotos = [];
      for (const [i, c] of f.cards.entries()) medidasDasFotos.push(c?.caminho && !soTexto[i] ? (await d.medidas(c.caminho)) || null : null);
      saida.conferencia = conferirEstado({ estado, modelo, medidasDasFotos, paleta: d.paleta(cliente.id), nota: r.nota });
    } catch (e) {
      saida.avisos.push(`não deu para conferir: ${e.message}`);
    }
    return fim(situacao);
  } catch (e) {
    const etapa = e instanceof FalhaNaEtapa ? e.etapa : 'preparar';
    return fim('precisa', `falhou ao ${{ puxar: 'ler a tarefa no ClickUp', fotos: 'buscar as fotos', corte: 'enquadrar', render: 'renderizar a prévia' }[etapa] || 'preparar'}: ${e.message}`, etapa);
  }
}

/**
 * O lote: várias demandas, UMA POR VEZ (nunca em paralelo — o render é um navegador só e o ClickUp
 * tem limite), com o arquivo do lote regravado a cada mudança (se cair no meio, o que foi feito fica
 * e o que faltava está escrito). Passou de 20, recusa antes de começar, sem criar arquivo. Uma
 * demanda que falha não para as outras. `aoTerminar(demanda)` deixa a CLI imprimir enquanto anda.
 *
 * Os ganchos da fila do app (Story 9.2a, 20/10/2026) — sem eles, a CLI anda como na 9.1a:
 *   - `deveEsperar()`: ele está gerando ou enviando; termina a demanda em curso e não começa a próxima;
 *   - `cancelado()`: para depois da em curso; as que não rodaram ficam `não preparada`;
 *   - `pulada(tarefa)`: ele abriu a demanda no estúdio antes de a fila chegar nela;
 *   - `aoMudar(lote)`: cada mudança de situação (o evento `lote` da tela).
 * `lote` (um lote já gravado) continua um lote interrompido ou cancelado: só as que faltam.
 */
const AGUARDANDO = 'esperando você terminar de gerar';
const ABRIU = 'você abriu esta demanda no estúdio';

async function prepararLote({ tarefas = [], agora = new Date(), lote: existente = null, so = null, forcar = {} }, deps = {}, ganchos = {}) {
  const { aoTerminar, aoMudar, deveEsperar = () => false, cancelado = () => false, pulada = () => false } = ganchos;
  // relógio de verdade SEMPRE (não o `esperar` das deps, que os testes zeram): com espera zerada o laço
  // de "cede a vez" giraria sem soltar o processo, e o aviso que o libera nunca chegaria
  const esperarFila = ganchos.esperar || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const lotes = require('./lotes.js');
  const gravar = deps.gravarLote || lotes.gravar;
  let lote;
  let fila;
  let caminho = null;
  // O Refazer da revisão (Story 9.3a, AC 8): `so: [tarefa]` prepara SÓ aquela, com o lote existente.
  // As outras que faltam não andam, e o `estado` (com o pid) volta ao que era no fim: um lote
  // `cancelado` não vira `concluido` porque uma demanda foi refeita.
  let antes = null;
  if (existente) {
    // @qa 9.4a (21/10/2026): com o ENVIO vivo, o processo que envia é o único escritor do arquivo (AC 7).
    // Continuar o preparo no meio regravava o lote com a foto velha do `envio` — e a demanda já enviada e
    // comentada voltava à fila: subia de novo e a copy recebia o comentário DUAS vezes.
    const env = existente.envio;
    if (env?.estado === 'enviando' && ((env.computador || existente.computador) !== lotes.computador() || lotes.pidVivo(env.pid))) {
      throw new Error(`o lote ${existente.id} está sendo enviado agora (pid ${env.pid}) — espere terminar`);
    }
    lote = existente;
    if (so) antes = { estado: lote.estado, pid: lote.pid, computador: lote.computador };
    fila = so ? so.filter((t) => lote.demandas.some((x) => x.tarefa === t)) : lotes.retomar(lote);
    Object.assign(lote, { estado: 'preparando', pid: process.pid, computador: lotes.computador() });
    for (const x of lote.demandas) if (fila.includes(x.tarefa)) Object.assign(x, { situacao: 'na fila' });
  } else {
    fila = [...new Set(tarefas.map((t) => clickup.idDaTarefa(t)))];
    lote = lotes.novo({ agora, tarefas: fila });
    // o arquivo é DELE desde já (id sem colisão entre a CLI e o app) — ninguém mais grava nesse nome
    if (!deps.gravarLote) caminho = lotes.reservar(lote);
  }
  const mudou = () => {
    caminho = gravar(lote);
    if (aoMudar) aoMudar(lote);
  };
  const abrir = deps.abrirNavegador || (async () => (require('./render.js').temMotor() ? null : require('playwright').chromium.launch({ headless: true })));
  let navegador;
  let aberto = false;
  const contexto = {
    id: lote.id,
    computador: lote.computador,
    acervo: new Set(),
    drive: new Set(),
    abrirNavegador: async () => {
      if (!aberto) { navegador = await abrir(); aberto = true; }
      return navegador;
    },
  };
  const posicao = (tarefa) => lote.demandas.findIndex((x) => x.tarefa === tarefa);
  mudou();
  try {
    for (const tarefa of fila) {
      // Recebe os sinais do processo pai antes de começar a próxima demanda.
      await new Promise((resolve) => setImmediate(resolve));
      // cede a vez: a demanda em curso já terminou; a próxima só começa quando ele parar de gerar
      while (!cancelado() && deveEsperar()) {
        if (lote.aguardando !== AGUARDANDO) { lote.aguardando = AGUARDANDO; mudou(); }
        await esperarFila(250);
      }
      if (lote.aguardando) { delete lote.aguardando; mudou(); }
      if (cancelado()) break;
      const i = posicao(tarefa);
      // a revisão (9.3a) mora no registro da demanda: trocar o registro não pode apagá-la
      const comRevisao = (r) => (lote.demandas[i]?.revisao ? { ...r, revisao: lote.demandas[i].revisao } : r);
      if (pulada(tarefa)) {
        lote.demandas[i] = comRevisao({ tarefa, nome: lote.demandas[i].nome || null, situacao: 'precisa', motivo: ABRIU, etapa: null, avisos: [], tempos: {} });
        mudou();
        if (aoTerminar) aoTerminar(lote.demandas[i]);
        continue;
      }
      lote.demandas[i] = { ...lote.demandas[i], situacao: 'preparando' };
      mudou();
      // a demanda do Cadu usa a conta Google do espaço dela, também nas fotos: este processo não tem o espaço da tela
      const drive = require('./drive.js');
      const doCadu = require('./demandas-do-design.js').lerId(tarefa);
      const contaDeAntes = drive.contaAgora();
      if (doCadu) drive.usarContaPadrao(doCadu.espaco);
      let r;
      try {
        r = await preparar({ tarefa, lote: contexto, ...(forcar[tarefa] || {}) }, deps);
      } finally {
        if (doCadu) drive.usarContaPadrao(contaDeAntes);
      }
      const { estado: _estado, ...registro } = r;
      lote.demandas[i] = comRevisao(registro);
      mudou();
      if (aoTerminar) aoTerminar(registro);
    }
  } finally {
    await navegador?.close();
  }
  if (antes) {
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete lote[k]; else lote[k] = v;
  } else if (cancelado()) lotes.encerrarComoCancelado(lote);
  else lote.estado = 'concluido';
  mudou();
  return { lote, caminho, medias: lotes.mediaDosTempos(lote) };
}

module.exports = { preparar, prepararLote, fotosDoRascunho, MEIO_DA_FOTO, AGUARDANDO, ABRIU };
