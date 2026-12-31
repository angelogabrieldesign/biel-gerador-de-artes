'use strict';

/**
 * A fila do lote no app — o lado do processo principal (Story 9.2a, Epic 009, 20/10/2026).
 *
 * O trabalho pesado roda num processo filho (`src/core/lote-trabalhador.js`); aqui só se sobe e se
 * encerra o filho, se guarda o estado para a tela e se atende aos dois pedidos dele que precisam do
 * Electron: desenhar o PNG (o motor do estúdio) e reduzir a foto (`nativeImage`).
 *
 * Também mora aqui o "cede a vez" (decisão dele em 20/10/2026: ele segue trabalhando no estúdio): enquanto
 * ele gera ou envia, a fila não começa a próxima; retoma sozinha 2 s depois que ele terminou. E o "ele
 * abriu": demanda que ele abre no estúdio antes de a fila chegar nela é pulada.
 *
 * O envio das aprovadas (Story 9.4b) roda no MESMO filho, um por vez: enviar com um lote preparando, ou
 * preparar com um envio em curso, recusa com a frase da trava. O cede a vez vale também para ele.
 *
 * Sem `require('electron')`: quem chama (main.js) passa como desenhar, reduzir e avisar as janelas — é o
 * que deixa o teste de unidade rodar este arquivo em Node puro, com o filho de verdade.
 */

const path = require('node:path');
const { fork } = require('node:child_process');

function criar({
  avisar = () => {},
  fotografar,
  reduzir,
  conferirClickUp,
  notificar = null,
  script = path.join(__dirname, '..', 'core', 'lote-trabalhador.js'),
  execPath = process.execPath,
  retomarEm = 2000,
} = {}) {
  const lotes = require('../core/lotes.js');
  const clickup = require('../core/clickup.js');
  let filho = null;
  // o que o filho de agora faz: 'preparar', 'refazer' ou 'enviar' — a tela troca a barra e o chip por isso
  let modo = null;
  let atual = null;
  let ocupados = 0;
  let esperando = false;
  let relogio = null;
  // os lotes que já avisaram o fim: um aviso por lote, nunca dois (Story 9.2b)
  const avisados = new Set();

  // parado, o que vale é o DISCO (9.3b): a revisão grava no arquivo, e a CLI pode estar preparando o
  // mesmo lote — o lote guardado na memória mostraria "concluido" e o "Revisar" ficaria ligado
  const estado = () => ({ rodando: !!filho, modo: filho ? modo : null, lote: (filho ? atual : (atual && lotes.ler(atual.id)) || atual) || lotes.listar()[0] || null });
  /** A frase da trava de um filho por vez (AC 1 da 9.4b): a do envio é a mesma da revisão (revisao.trava). */
  const ocupado = () => (modo === 'enviar' ? 'o lote está sendo enviado agora — espere terminar ou cancele' : 'já tem um lote preparando — espere ou cancele');
  const publicar = (lote) => {
    atual = lote;
    avisar(estado());
  };
  const mandar = (m) => {
    if (filho?.connected) filho.send(m);
  };

  /** O filho caiu ou foi encerrado com o lote no meio: `interrompido`, nada retoma sozinho. */
  function fecharInterrompido(doFilho = modo) {
    if (atual?.estado === 'preparando') lotes.gravar(lotes.interromper(atual));
    if (doFilho !== 'enviar' || !atual?.id) return;
    // o envio (9.4b): o filho grava o arquivo a cada passo e é o único escritor — o que vale é o DISCO, não
    // o último evento (a demanda que subiu ao Drive no último instante tem de ficar `drive: true`)
    const doDisco = lotes.ler(atual.id);
    if (doDisco?.envio?.estado !== 'enviando') return;
    lotes.gravar(lotes.interromperEnvio(doDisco));
    atual = doDisco;
  }

  /**
   * `esperarFim`: o Refazer da revisão (9.3b) não responde no primeiro passo, e sim com o RESULTADO do
   * `revisao.refazer` (a recusa "refazer mesmo?", "não há outro modelo", a demanda nova). E não dispara o
   * aviso do sistema do fim do lote: refazer uma demanda não é "Lote pronto" (o filho do Refazer manda
   * `resultado`, nunca `fim` — test/lote-trabalhador.test.js confere).
   */
  function lancar(pedido, { esperarFim = false, tipo = 'iniciar' } = {}) {
    // ELECTRON_RUN_AS_NODE: o executável do app (no PC, o Biel.exe) roda o script como
    // Node, sem abrir janela nem passar pela porta de entrada do app de design
    const f = fork(script, [], {
      execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    filho = f;
    const deste = tipo === 'enviar' ? 'enviar' : pedido.refazer ? 'refazer' : 'preparar';
    modo = deste;
    let terminou = null;
    let resultado = null;
    let recusado = null;
    let primeiro = null;
    const chegou = new Promise((ok, falha) => { primeiro = { ok, falha }; });
    const resolver = (erro) => {
      if (!primeiro) return;
      if (erro) primeiro.falha(erro);
      else primeiro.ok(estado());
      primeiro = null;
    };
    f.on('message', (m) => {
      if (m?.tipo === 'lote') {
        publicar(m.lote);
        if (!esperarFim) resolver();
      } else if (m?.tipo === 'fim') {
        terminou = m.lote;
        publicar(m.lote);
      } else if (m?.tipo === 'resultado') {
        resultado = m.resultado;
      } else if (m?.tipo === 'recusa') {
        // o núcleo recusou antes de começar ("nenhuma demanda aprovada…", "nada a enviar…"): nada gravado.
        // A frase vai a quem pediu só quando o filho saiu — aí o estado já diz "parado"
        recusado = m.motivo;
      } else if (m?.tipo === 'erro') {
        fecharInterrompido(deste);
        resolver(new Error(m.mensagem));
        console.error('[lote]', m.mensagem);
      } else if (m?.tipo === 'pedido') {
        void atender(f, m);
      }
    });
    f.on('error', (e) => resolver(e));
    f.on('exit', () => {
      if (filho !== f) return;
      filho = null;
      modo = null;
      clearTimeout(relogio);
      fecharInterrompido(deste);
      if (esperarFim && primeiro && resultado) {
        primeiro.ok(resultado);
        primeiro = null;
      }
      if (recusado) resolver(new Error(recusado));
      resolver(new Error(esperarFim ? 'o refazer parou no meio — a demanda ficou como o lote mostra' : 'o processo do lote fechou antes de começar'));
      // o envio: o que a tela mostra é o disco (o fecharInterrompido pode ter acabado de gravar)
      if (deste === 'enviar' && atual?.id) atual = lotes.ler(atual.id) || atual;
      if (atual) publicar(atual);
      // só depois do evento com `rodando: false`: quem clica no aviso já acha o painel parado
      if (terminou) {
        if (deste === 'enviar') avisarFimDoEnvio(terminou);
        else avisarFim(terminou);
      }
    });
    // `esperar` vai JUNTO do pedido: mandado depois, chegava quando a 1ª demanda já tinha começado
    f.send({ tipo, ...pedido, esperar: esperando });
    return chegou;
  }

  /**
   * O aviso do sistema quando o lote acaba, concluído ou cancelado (AC 10 da 9.2b; resposta provisória 3
   * do orquestrador, 20/10/2026: "sim, simples, também no PC"). Interrompido não avisa: ele fechou o app.
   * Se o sistema não deixar notificar, quem chama engole: o chip e a barra bastam.
   */
  function avisarFim(lote) {
    if (!notificar || !lote?.id || avisados.has(lote.id)) return;
    if (lote.estado !== 'concluido' && lote.estado !== 'cancelado') return;
    avisados.add(lote.id);
    try {
      notificar({ titulo: 'Biel', corpo: require('../core/lote-painel.js').fraseDoFim(lote), lote: lote.id });
    } catch (e) {
      console.error('[lote] aviso do sistema:', e.message);
    }
  }

  /**
   * O aviso do sistema quando o ENVIO acaba (AC 4 da 9.4b): "Envio concluído: 9 enviadas, 1 falhou" — a
   * mesma notificação da 9.2b, um por envio (o `iniciadoEm` distingue o "tentar de novo" do envio
   * anterior). Interrompido não avisa (app fechado; credencial: a pergunta do painel diz por quê).
   */
  function avisarFimDoEnvio(lote) {
    const env = lote?.envio;
    if (!notificar || !lote?.id || !env) return;
    if (env.estado !== 'concluido' && env.estado !== 'cancelado') return;
    const chave = `${lote.id}:envio:${env.iniciadoEm}`;
    if (avisados.has(chave)) return;
    avisados.add(chave);
    try {
      notificar({ titulo: 'Biel', corpo: require('../core/lote-envio-painel.js').fraseDoFim(lote), lote: lote.id });
    } catch (e) {
      console.error('[lote] aviso do sistema do envio:', e.message);
    }
  }

  async function atender(f, { id, qual, args }) {
    try {
      const dados = qual === 'motor' ? await fotografar(args) : qual === 'reduzir' ? await reduzir(args) : null;
      if (f.connected) f.send({ tipo: 'resposta', id, ok: true, dados });
    } catch (e) {
      if (f.connected) f.send({ tipo: 'resposta', id, ok: false, erro: e.message });
    }
  }

  /** Só pergunta ao ClickUp se há demanda dele no lote: a do Cadu (`ad:…`) vem da pasta do Drive. */
  async function conferirRede(tarefas) {
    if (tarefas.length && tarefas.every((t) => /^ad:/.test(String(t)))) return;
    try {
      await conferirClickUp();
    } catch (e) {
      throw new Error(clickup.fraseDaFalhaDoClickUp(e));
    }
  }

  /**
   * Um lote por vez (AC 4). As recusas vêm ANTES de qualquer arquivo: já tem um rodando, acima de 20,
   * sem rede ou com o token recusado.
   */
  async function iniciar({ tarefas = [] } = {}) {
    if (filho) throw new Error(ocupado());
    const unicas = [...new Set((tarefas || []).map((t) => clickup.idDaTarefa(t)).filter(Boolean))];
    if (!unicas.length) throw new Error('escolha ao menos uma demanda');
    lotes.conferirLimite(unicas.length);
    await conferirRede(unicas);
    if (filho) throw new Error(ocupado()); // dois cliques no meio da conferência
    return lancar({ tarefas: unicas });
  }

  /**
   * Preparando: para depois da demanda em curso; as que não rodaram ficam `não preparada` (AC 9 da 9.2b).
   * Enviando (9.4b): para depois da demanda em curso, ou na hora durante a espera do 429; as que não
   * rodaram ficam "não enviada: você cancelou".
   */
  function cancelar() {
    if (!filho) throw new Error('nenhum lote preparando agora');
    mandar({ tipo: 'cancelar' });
    return estado();
  }

  function conferirParado(lote, id) {
    if (!lote) throw new Error(`não achei o lote ${id}`);
    if (filho && atual?.id === lote.id) throw new Error('este lote está preparando agora — cancele antes');
    if (lote.estado === 'preparando' && (lote.computador !== lotes.computador() || lotes.pidVivo(lote.pid))) {
      throw new Error(`o lote ${lote.id} está preparando em outro processo (pid ${lote.pid}) — espere ou cancele por lá`);
    }
    // @qa 9.4a: com o envio vivo (a CLI `lote enviar`), quem envia é o único escritor do arquivo do lote
    const env = lote.envio;
    if (env?.estado === 'enviando' && ((env.computador || lote.computador) !== lotes.computador() || lotes.pidVivo(env.pid))) {
      throw new Error(`o lote ${lote.id} está sendo enviado agora (pid ${env.pid}) — espere terminar`);
    }
  }

  /** Só as que faltam de um lote interrompido ou cancelado (AC 10; a CLI tem `lote continuar <id>`). */
  async function continuar(id) {
    if (filho) throw new Error(ocupado());
    const lote = lotes.ler(id);
    conferirParado(lote, id);
    if (!lotes.retomar(lote).length) throw new Error(`o lote ${id} não tem nada a preparar`);
    await conferirRede(lote.demandas.map((d) => d.tarefa));
    return lancar({ id: lote.id });
  }

  /**
   * Refazer UMA demanda da revisão (Story 9.3b; o núcleo é o `revisao.refazer` da 9.3a, com `so: [tarefa]`).
   * Roda no filho, com o motor do Electron, como a fila: o PNG sai igual ao do lote. Um processo por vez
   * (refazer com a fila rodando recusa) e a rede conferida antes — sem ela, a demanda viraria "precisa"
   * e a aprovação já teria sido desfeita. Devolve o resultado do núcleo: `{ ok, demanda }` ou a recusa.
   */
  async function refazer({ id, tarefa, sim = false, mesmoModelo = false, motivo = '' } = {}) {
    if (filho) throw new Error(ocupado());
    const lote = lotes.ler(id);
    conferirParado(lote, id);
    await conferirRede([tarefa]);
    if (filho) throw new Error(ocupado());
    return lancar({ refazer: { id: lote.id, tarefa: clickup.idDaTarefa(tarefa), sim: !!sim, mesmoModelo: !!mesmoModelo, motivo: String(motivo || '') } }, { esperarFim: true });
  }

  /** Fecha como `cancelado` sem apagar o que já foi feito (rascunhos e prévias ficam). */
  function descartar(id) {
    const lote = lotes.ler(id);
    conferirParado(lote, id);
    lotes.gravar(lotes.encerrarComoCancelado(lote));
    // com OUTRO lote rodando, a tela segue mostrando o que roda (ressalva do @qa na 9.2a: o descartado
    // tomava o lugar dele até a próxima mensagem do filho)
    if (filho) avisar(estado());
    else publicar(lote);
    return { rodando: !!filho, lote };
  }

  /**
   * O envio das aprovadas (Story 9.4b, AC 1), no filho. `falhas`: só as que falharam e as enviadas sem
   * aviso, da etapa em que pararam ("Tentar de novo"); com `so: [tarefa]`, só ela ("avisar a copy").
   * Recusas antes de qualquer arquivo: um filho por vez, o lote preparando (aqui ou no terminal), envio
   * vivo em outro processo, sem rede. As do núcleo (nenhuma aprovada, nada a enviar) voltam da mensagem
   * `recusa` do filho. Resolve no primeiro estado publicado, como o `iniciar`.
   */
  async function enviar({ id, falhas = false, so = null } = {}) {
    if (filho) throw new Error(ocupado());
    const lote = lotes.ler(id);
    conferirParado(lote, id);
    if (lote.estado === 'preparando') throw new Error(`o lote ${lote.id} ficou pela metade — continue ou descarte o preparo antes de enviar`);
    await conferirRede(lote.demandas.map((d) => d.tarefa));
    if (filho) throw new Error(ocupado());
    atual = lote;
    return lancar({ id: lote.id, falhas: !!falhas, so: so ? [].concat(so).map((t) => clickup.idDaTarefa(t)) : null }, { tipo: 'enviar' });
  }
  const enviarFalhas = ({ id, so = null } = {}) => enviar({ id, falhas: true, so });

  /** Descartar o envio que parou no meio (AC 5): as que faltavam viram "não enviada"; as enviadas ficam. */
  function descartarEnvio(id) {
    const lote = lotes.ler(id);
    conferirParado(lote, id);
    if (lote.envio?.estado !== 'interrompido') throw new Error(`o envio do lote ${id} não parou no meio — nada a descartar`);
    lotes.gravar(lotes.descartarEnvio(lote));
    if (filho) avisar(estado());
    else publicar(lote);
    return { rodando: !!filho, lote };
  }

  /** Ele começou a gerar ou enviar: a fila não começa a próxima (AC 5). */
  function ocupar() {
    ocupados += 1;
    clearTimeout(relogio);
    if (!esperando) {
      esperando = true;
      mandar({ tipo: 'esperar', valor: true });
    }
  }

  /** Terminou: 2 s depois, se ele não começou outra, a fila retoma sozinha. */
  function liberar() {
    ocupados = Math.max(0, ocupados - 1);
    if (ocupados) return;
    clearTimeout(relogio);
    relogio = setTimeout(() => {
      if (ocupados) return;
      esperando = false;
      mandar({ tipo: 'esperar', valor: false });
    }, retomarEm);
  }

  /**
   * Ele abriu a demanda no estúdio (AC 6). Se ela ainda está na fila, o filho a pula com "você abriu
   * esta demanda no estúdio"; se já está preparando, quem protege o trabalho dele é o `salvarDoLote`,
   * que confere o rascunho na hora de gravar.
   */
  function eleAbriu(entrada) {
    if (!filho || !atual) return false;
    const tarefa = clickup.idDaTarefa(entrada);
    const d = (atual.demandas || []).find((x) => x.tarefa === tarefa);
    if (!d || d.situacao !== 'na fila') return false;
    mandar({ tipo: 'abriu', tarefa });
    return true;
  }

  /** Saída do app ou janela fechada: o filho morre junto (sem órfão) e o lote fica `interrompido`. */
  function encerrar() {
    clearTimeout(relogio);
    const f = filho;
    if (!f) return false;
    filho = null;
    try { f.kill(); } catch { /* já tinha saído */ }
    // se o filho ainda regravar no último instante, o `marcarInterrompidos` da próxima abertura conserta
    const doFilho = modo;
    modo = null;
    fecharInterrompido(doFilho);
    return true;
  }

  return { iniciar, estado, cancelar, continuar, refazer, descartar, enviar, enviarFalhas, descartarEnvio, ocupar, liberar, eleAbriu, encerrar, pid: () => filho?.pid || null };
}

module.exports = { criar };
