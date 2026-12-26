'use strict';

/**
 * O processo filho do lote (Story 9.2a, Epic 009, 20/10/2026).
 *
 * Por que um processo à parte: no 9.1a uma demanda levou ~20 s, quase tudo ESPERA SÍNCRONA — o Drive
 * por `execFileSync`, o `sips`, o `swift` do rosto. No processo principal do Electron cada uma trava
 * todos os cliques dele (o "esse gerador está bem travado" de 25/09/2026). Medido antes de decidir:
 * 2 s de bloqueio síncrono atrasam o principal em ~2005 ms se rodam nele, e em ~2 ms se rodam aqui.
 *
 * Quem sobe: `src/ui/lote-no-app.js`, com `process.execPath` + `ELECTRON_RUN_AS_NODE=1` (o mesmo jeito
 * do `drive.js` com o `drive-api.js`, igual no Mac e no PC) e `serialization: 'advanced'` — a página do
 * card passa de 10 MB com fotos e fontes embutidas. As GERADOR_* vêm herdadas do principal.
 *
 * O que fica no principal, pedido por mensagem: DESENHAR o PNG (o motor é a janela do Electron, o mesmo
 * do estúdio no Mac e no Windows — aqui não há Electron) e REDUZIR a foto (`nativeImage`, não `sips`).
 *
 * Mensagens que chegam: `iniciar` ({ tarefas }, { id } para continuar, ou { refazer } — o Refazer da
 * revisão, 9.3b), `enviar` ({ id, falhas, so } — o envio das aprovadas, 9.4b), `esperar` ({ valor }),
 * `cancelar`, `abriu` ({ tarefa }) e `resposta` (do pedido de PNG ou de redução).
 * Mensagens que saem: `lote` (o lote inteiro, a cada mudança), `pedido`, `fim`, `resultado` (do
 * Refazer), `recusa` (o envio que o núcleo recusou antes de começar) e `erro`.
 */

const path = require('node:path');

/** Pedidos ao principal, cada um com o seu número: a resposta volta fora de ordem sem confusão. */
function criarPonte(enviar) {
  let seq = 0;
  const pendentes = new Map();
  return {
    pedir(qual, args) {
      const id = ++seq;
      return new Promise((ok, falha) => {
        pendentes.set(id, { ok, falha });
        enviar({ tipo: 'pedido', id, qual, args });
      });
    },
    responder(m) {
      const p = pendentes.get(m.id);
      if (!p) return;
      pendentes.delete(m.id);
      if (m.ok) p.ok(m.dados);
      else p.falha(new Error(m.erro));
    },
  };
}

/**
 * As deps de mentira dos testes (GERADOR_LOTE_FALSO, como o GERADOR_MATERIAL_FALSO): um módulo que
 * exporta as deps ou uma função `({ pedir }) => deps`. Sem a variável, nada muda.
 */
function depsFalsas(pedir) {
  const arquivo = process.env.GERADOR_LOTE_FALSO;
  if (!arquivo) return {};
  const m = require(path.resolve(arquivo));
  return typeof m === 'function' ? m({ pedir }) : m;
}

/** O que a fila e o Refazer montam igual: a trava da base, o motor do principal e as deps. */
function prepararFilho(ponte) {
  // a escrita do app e a do filho na mesma base: espera até 5 s em vez de SQLITE_BUSY na hora (desde o
  // gate da 9.2a é o padrão de toda conexão, store/base.js; fica explícito aqui)
  require('./store/base.js').esperarTrava(5000);
  const render = require('./render.js');
  // com motor, `render.temMotor()` é verdadeiro e o lote não abre Playwright (preparar-demanda.js)
  render.usarMotor(async ({ html, largura, altura, escala, medir }) => {
    const r = await ponte.pedir('motor', { html, largura, altura, escala, medir });
    // pela serialização 'advanced' o Buffer pode chegar como Uint8Array — `fs.writeFileSync` aceita, mas
    // quem lê o PNG depois espera Buffer
    return { ...r, png: Buffer.isBuffer(r.png) ? r.png : Buffer.from(r.png) };
  });
  return { versaoParaRender: (caminho) => ponte.pedir('reduzir', caminho), ...depsFalsas(ponte.pedir) };
}

/**
 * O Refazer da revisão (Story 9.3b): `revisao.refazer` (9.3a) aqui, com o motor do Electron. Cada passo
 * vai à tela como na fila (`aoMudar`); o resultado do núcleo volta inteiro (a recusa "refazer mesmo?"
 * também — quem pergunta é a tela).
 */
async function refazerNoFilho({ id, tarefa, sim, mesmoModelo, motivo }, { enviar, ponte }) {
  const deps = prepararFilho(ponte);
  const { prepararLote } = require('./preparar-demanda.js');
  const r = await require('./revisao.js').refazer(id, tarefa, { sim, mesmoModelo, motivo }, {
    preparar: deps,
    prepararLote: (args, d, ganchos) => prepararLote(args, d, { ...ganchos, aoMudar: (lote) => enviar({ tipo: 'lote', lote }) }),
  });
  // a demanda inteira vai na mensagem: só o que a tela usa (o lote completo já foi pelo `aoMudar`)
  return r.recusado ? r : { ok: true, tarefa: r.tarefa, modelo: r.modelo, antes: r.antes, situacao: r.demanda?.situacao || null, motivo: r.demanda?.motivo || null };
}

/**
 * O envio das aprovadas (Story 9.4b): o `enviarLote` da 9.4a, aqui — o Drive é síncrono (`execFileSync`,
 * até 120 s por arquivo) e trava só este processo. Na tela a copy é SEMPRE avisada (`avisar: true`): a
 * conferência final da tela é o "conferir antes" que a CLI não tem (AC 1). Cancelar para depois da demanda
 * em curso (ou na hora, durante a espera do 429); `esperar` é o cede a vez do estúdio.
 */
async function enviarNoFilho({ id, falhas = false, so = null }, { enviar, sinais }) {
  require('./store/base.js').esperarTrava(5000);
  const { enviarLote } = require('./lote-envio.js');
  return enviarLote({ loteId: id, avisar: true, falhas: !!falhas, so: so || null }, {}, {
    aoMudar: (lote) => enviar({ tipo: 'lote', lote }),
    parar: () => (sinais.cancelado ? 'cancelado' : null),
    deveEsperar: () => sinais.esperar,
  });
}

async function rodar(pedido, { enviar, ponte, sinais }) {
  const deps = prepararFilho(ponte);
  const lotes = require('./lotes.js');
  let existente = null;
  if (pedido.id) {
    existente = lotes.ler(pedido.id);
    if (!existente) throw new Error(`não achei o lote ${pedido.id}`);
  }
  const { prepararLote } = require('./preparar-demanda.js');
  const r = await prepararLote({ tarefas: pedido.tarefas || [], lote: existente }, deps, {
    aoMudar: (lote) => enviar({ tipo: 'lote', lote }),
    deveEsperar: () => sinais.esperar,
    cancelado: () => sinais.cancelado,
    pulada: (tarefa) => sinais.abertas.has(tarefa),
  });
  return r;
}

if (require.main === module) {
  const sinais = { esperar: false, cancelado: false, abertas: new Set() };
  const enviar = (m) => process.send(m);
  const ponte = criarPonte(enviar);
  let rodando = false;
  process.on('message', (m) => {
    // ele já estava gerando quando o filho nasceu: o cede a vez vale desde a 1ª demanda
    if ((m?.tipo === 'iniciar' || m?.tipo === 'enviar') && m.esperar) sinais.esperar = true;
    if (m?.tipo === 'iniciar' && !rodando && m.refazer) {
      rodando = true;
      refazerNoFilho(m.refazer, { enviar, ponte })
        .then((resultado) => process.send({ tipo: 'resultado', resultado }, () => process.exit(0)))
        .catch((e) => process.send({ tipo: 'erro', mensagem: e.message }, () => process.exit(1)));
    } else if (m?.tipo === 'enviar' && !rodando) {
      rodando = true;
      enviarNoFilho(m, { enviar, sinais })
        .then((r) => (r.recusado
          ? process.send({ tipo: 'recusa', motivo: r.motivo }, () => process.exit(0))
          : process.send({ tipo: 'fim', lote: r.lote, envio: true }, () => process.exit(0))))
        .catch((e) => process.send({ tipo: 'erro', mensagem: e.message }, () => process.exit(1)));
    } else if (m?.tipo === 'iniciar' && !rodando) {
      rodando = true;
      rodar(m, { enviar, ponte, sinais })
        .then((r) => process.send({ tipo: 'fim', lote: r.lote, caminho: r.caminho }, () => process.exit(0)))
        .catch((e) => process.send({ tipo: 'erro', mensagem: e.message }, () => process.exit(1)));
    } else if (m?.tipo === 'esperar') sinais.esperar = !!m.valor;
    else if (m?.tipo === 'cancelar') sinais.cancelado = true;
    else if (m?.tipo === 'abriu') sinais.abertas.add(String(m.tarefa));
    else if (m?.tipo === 'resposta') ponte.responder(m);
  });
  // o app fechou ou caiu: o filho não fica órfão (ele morre junto e o lote vira `interrompido`)
  process.on('disconnect', () => process.exit(0));
}

module.exports = { criarPonte, rodar, refazerNoFilho, enviarNoFilho };
