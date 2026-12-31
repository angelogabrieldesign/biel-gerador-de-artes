'use strict';

/**
 * O envio das aprovadas na tela (Story 9.4b, Epic 009, 20/10/2026): o botão "Enviar N aprovadas", a
 * conferência final, o progresso (barra, chip, Cancelar), o relatório com o botão de cada problema e a
 * pergunta do envio que parou no meio. O mesmo bloco aparece na caixa do lote do painel e, compacto, na
 * revisão.
 *
 * A tela só desenha e pergunta: subir ao Drive e avisar a copy é do núcleo (`src/core/lote-envio.js`, o
 * mesmo da CLI), no processo filho — o app continua respondendo e ele segue no estúdio. As frases e as
 * contas moram em `src/core/lote-envio-painel.js` (UMD, testado em Node).
 *
 * Decisões que moram aqui:
 *   - a conferência final é o "conferir antes" que a CLI não tem: na tela a copy é SEMPRE avisada, depois
 *     dela (AC 1). Uma pergunta só, com as contas; nenhum segundo clique escondido;
 *   - "a copy mudou": a conferência da revisão aberta é reaproveitada; sem ela, UMA leitura por demanda ao
 *     abrir a conferência final. O botão de enviar só liga depois dela — o destaque tem de estar à vista;
 *   - toda recusa vira frase no bloco: nada some em silêncio.
 */

const envioLote = (() => {
  const ep = window.loteEnvioPainel;
  const ev = { conferencia: null, recado: null };
  const el = (id) => document.getElementById(id);

  const doApp = () => (typeof painel !== 'undefined' ? painel.lote : null);
  /** O filho está enviando este lote agora? (sem `id`: qualquer lote) */
  function enviandoAgora(id) {
    const e = doApp();
    return !!(e?.rodando && e.modo === 'enviar' && (!id || e.lote?.id === id));
  }
  /** O estado do botão para um lote (com as demandas). */
  function estadoDoBotao(lote) {
    const e = doApp();
    // um filho por vez: com OUTRO lote rodando, também desliga (a trava do lote-no-app recusaria)
    return ep.botao(lote, { rodando: !!e?.rodando, modo: e?.modo || null });
  }
  /** O texto do botão: o rótulo, e o porquê quando desligado (o que o AC 2 pede à vista). */
  const textoDoBotao = (b) => (b.desligado ? `${b.rotulo} · ${b.porque}` : b.rotulo);

  const dizer = (texto, tipo = 'ruim') => { ev.recado = texto ? { texto, tipo } : null; };
  const redesenhar = () => {
    if (typeof desenharLote === 'function') desenharLote();
    if (typeof revisaoLote !== 'undefined') revisaoLote.redesenharEnvio();
  };

  /** Um pedido ao app: o estado novo vai ao painel; recusa vira frase. */
  async function pedir(fn, frase) {
    try {
      const e = await fn();
      dizer(frase || null, 'bom');
      if (e && typeof receberLote === 'function') receberLote(e);
    } catch (erro) {
      dizer(erro.message);
    }
    redesenhar();
  }

  // ── a conferência final (AC 2)

  async function abrirConferencia(id) {
    fecharConferencia();
    dizer(null);
    const folha = document.createElement('div');
    folha.className = 'folha envio-folha';
    folha.id = 'envioConferencia';
    folha.innerHTML = `<div class="caixa envio-caixa" role="dialog" aria-label="Conferência final do envio">
      <h3>Conferência final</h3>
      <div class="subtitulo" id="envioComo">Sobe cada peça à pasta do dia no Drive e avisa a copy no ClickUp, uma demanda por vez.</div>
      <div class="envio-copy" id="envioCopy">conferindo a copy no ClickUp…</div>
      <div class="envio-lista" id="envioLista"></div>
      <div class="aviso atencao envio-pergunta" id="envioPergunta"></div>
      <div class="rodape"><button id="envioVoltar">Voltar</button><button class="principal" id="envioConfirmar" disabled>Enviar e avisar</button></div>
    </div>`;
    document.body.append(folha);
    ev.conferencia = { id, folha, dados: null, copy: null };
    folha.querySelector('#envioVoltar').onclick = () => fecharConferencia();
    folha.querySelector('#envioConfirmar').onclick = () => void confirmar();
    folha.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharConferencia(); } });

    let dados;
    try {
      dados = await window.gerador.loteRevisao(id);
    } catch (e) {
      folha.querySelector('#envioLista').innerHTML = '';
      folha.querySelector('#envioCopy').textContent = `Não deu para abrir a conferência: ${e.message}`;
      return;
    }
    if (ev.conferencia?.folha !== folha) return;
    ev.conferencia.dados = dados;
    desenharConferencia();
    // a copy: a da revisão aberta deste lote, se já veio; senão, uma leitura por demanda agora
    const daRevisao = typeof revisaoLote !== 'undefined' ? revisaoLote.estado().copy : null;
    let copy;
    if (daRevisao?.de === id && (Object.keys(daRevisao.mudou || {}).length || daRevisao.conferida)) copy = { mudou: daRevisao.mudou, semRede: daRevisao.semRede };
    else copy = await window.gerador.loteConferirCopy({ id }).catch(() => ({ mudou: {}, semRede: true }));
    if (ev.conferencia?.folha !== folha) return;
    ev.conferencia.copy = copy;
    desenharConferencia();
  }

  function desenharConferencia() {
    const c = ev.conferencia;
    if (!c?.dados) return;
    const lote = { ...c.dados.lote, demandas: c.dados.demandas };
    const conf = ep.conferenciaFinal(lote, c.dados.demandas, { copyMudou: c.copy?.mudou || {} });
    const b = estadoDoBotao(lote);
    const lista = c.folha.querySelector('#envioLista');
    lista.innerHTML = '';
    if (conf.emDestaque) {
      const t = document.createElement('div');
      t.className = 'rotulo-secao envio-confira';
      t.textContent = `confira estas ${conf.emDestaque === 1 ? '1' : conf.emDestaque} antes`;
      lista.append(t);
    }
    for (const l of conf.linhas) {
      const linha = document.createElement('div');
      linha.className = `envio-linha${l.destaques.length ? ' destaque' : ''}`;
      linha.dataset.tarefa = l.tarefa;
      linha.innerHTML = '<b></b><small class="envio-quem"></small><small class="envio-pasta"></small>';
      linha.querySelector('b').textContent = l.nome;
      linha.querySelector('.envio-quem').textContent = `${l.cliente || 'cliente?'} · ${l.tipo}`;
      linha.querySelector('.envio-pasta').textContent = l.pasta;
      for (const d of l.destaques) {
        const s = document.createElement('small');
        s.className = 'envio-destaque';
        s.textContent = `⚠ ${d}`;
        linha.append(s);
      }
      lista.append(linha);
    }
    const copy = c.folha.querySelector('#envioCopy');
    if (conf.semClickUp) {
      c.folha.querySelector('#envioComo').textContent = 'Sobe cada peça à pasta do dia no Drive, uma demanda por vez.';
      c.folha.querySelector('#envioConfirmar').textContent = 'Enviar';
    }
    if (conf.semClickUp) copy.textContent = !c.copy ? 'conferindo se a demanda mudou no Cadu…' : c.copy.semRede ? 'não deu para conferir se a demanda mudou (sem rede)' : conf.emDestaque ? 'confira o que está em destaque' : 'nenhuma demanda mudou depois da preparação';
    else if (!c.copy) copy.textContent = 'conferindo a copy no ClickUp…';
    else if (c.copy.semRede) copy.textContent = 'não deu para conferir se a copy mudou (sem rede ou o ClickUp limitou) — confira no ClickUp se precisar';
    else copy.textContent = Object.keys(c.copy.mudou || {}).length ? 'a copy de alguma demanda mudou depois da preparação — está em destaque' : 'a copy de nenhuma delas mudou depois da preparação';
    const pergunta = c.folha.querySelector('#envioPergunta');
    pergunta.textContent = b.desligado ? `Não dá para enviar agora: ${b.porque}.` : conf.pergunta;
    c.folha.querySelector('#envioConfirmar').disabled = b.desligado || !c.copy || !conf.n;
  }

  function fecharConferencia() {
    ev.conferencia?.folha?.remove();
    ev.conferencia = null;
  }

  async function confirmar() {
    const c = ev.conferencia;
    if (!c) return;
    const botao = c.folha.querySelector('#envioConfirmar');
    const rotulo = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'começando…';
    try {
      const e = await window.gerador.loteEnviar({ id: c.id });
      fecharConferencia();
      dizer(null);
      if (e && typeof receberLote === 'function') receberLote(e);
    } catch (erro) {
      // a recusa fica na própria conferência: ele vê por que não começou
      c.folha.querySelector('#envioPergunta').textContent = erro.message;
      botao.textContent = rotulo;
      dizer(erro.message);
    }
    redesenhar();
  }

  // ── o bloco do envio na caixa do lote (ACs 3, 4, 5)

  /** O botão "Enviar N aprovadas" (o do painel e o da revisão). */
  function prepararBotao(b, lote) {
    const s = estadoDoBotao(lote);
    b.textContent = textoDoBotao(s);
    b.title = s.desligado ? s.porque : (lote?.demandas || []).some((d) => !/^ad:/.test(d.tarefa)) ? 'Confere antes; depois sobe ao Drive e avisa a copy, uma demanda por vez' : 'Confere antes; depois sobe ao Drive, uma demanda por vez';
    b.disabled = s.desligado;
    b.onclick = () => void abrirConferencia(lote.id);
    return s;
  }

  const nomeDe = (tarefa) => (typeof nomeNoLote === 'function' ? nomeNoLote(tarefa) : null);
  const urlDaTarefa = (tarefa) => (typeof demandaDaLista === 'function' && demandaDaLista(tarefa)?.url) || `https://app.clickup.com/t/${tarefa}`;

  /**
   * O bloco inteiro (painel): o progresso durante o envio, a pergunta do interrompido, ou o relatório do
   * último envio. Nada quando o lote nunca foi enviado.
   */
  function desenharBloco(alvo, lote) {
    if (!lote?.envio && !ev.recado) return;
    const s = document.createElement('div');
    s.className = 'envio-bloco';
    s.id = 'loteEnvio';
    if (ev.recado) {
      const r = document.createElement('div');
      r.className = `aviso ${ev.recado.tipo === 'bom' ? 'bom' : 'atencao'} envio-recado`;
      r.id = 'loteEnvioRecado';
      r.textContent = ev.recado.texto;
      s.append(r);
    }
    if (!lote?.envio) { alvo.append(s); return; }
    const vivo = enviandoAgora(lote.id);
    const c = ep.contagem(lote);
    const topo = document.createElement('div');
    topo.className = 'lote-topo';
    topo.innerHTML = '<b id="loteEnvioProgresso"></b>';
    topo.querySelector('b').textContent = ep.barra(lote, nomeDe);
    s.append(topo);
    if (vivo) {
      const barra = document.createElement('div');
      barra.className = 'lote-barra envio';
      barra.innerHTML = `<i style="width:${c.total ? Math.round((100 * c.feitas) / c.total) : 0}%"></i>`;
      s.append(barra);
      alvo.append(s);
      return;
    }
    if (ep.perguntar(lote, { rodando: !!doApp()?.rodando && doApp()?.lote?.id === lote.id })) {
      const p = document.createElement('div');
      p.className = 'aviso atencao lote-pergunta';
      p.id = 'envioPerguntaRetomar';
      p.innerHTML = '<span></span><button id="btEnvioContinuar" class="principal">Continuar</button><button id="btEnvioDescartar">Descartar</button>';
      p.querySelector('span').textContent = ep.perguntaDoInterrompido(lote);
      p.querySelector('#btEnvioContinuar').onclick = () => void pedir(() => window.gerador.loteEnviar({ id: lote.id }));
      p.querySelector('#btEnvioDescartar').onclick = () => void pedir(() => window.gerador.loteDescartarEnvio(lote.id), 'Descartado: as que faltavam ficaram "não enviada"; as enviadas não mudaram.');
      s.append(p);
    }
    desenharRelatorio(s, lote);
    alvo.append(s);
  }

  function desenharRelatorio(s, lote) {
    const r = ep.relatorioNaTela(lote);
    const ocupado = !!doApp()?.rodando;
    if (r.tentarDeNovo) {
      const b = document.createElement('button');
      b.id = 'btEnvioTentar';
      b.className = 'principal';
      b.textContent = `Tentar de novo as que falharam (${r.tentarDeNovo})`;
      b.title = ocupado ? 'espere o que está rodando terminar' : 'Da etapa em que parou: o que já subiu não sobe de novo, o comentário feito não se repete';
      b.disabled = ocupado;
      b.onclick = () => void pedir(() => window.gerador.loteEnviarFalhas({ id: lote.id }));
      s.querySelector('.lote-topo').append(b);
    }
    const lista = document.createElement('div');
    lista.className = 'lote-itens envio-itens';
    lista.id = 'envioRelatorio';
    for (const l of r.linhas) {
      const linha = document.createElement('div');
      linha.className = `lote-item sem-link envio-item e-${l.tipo}`;
      linha.dataset.tarefa = l.tarefa;
      const quem = (typeof demandaDaLista === 'function' && demandaDaLista(l.tarefa)?.cliente) || l.nome || l.tarefa;
      linha.innerHTML = '<span class="selo"></span><span class="quem"><span class="envio-nome"></span><small class="motivo"></small></span><span class="envio-botoes"></span>';
      linha.querySelector('.selo').textContent = { enviada: '✓ enviada', 'sem-aviso': '⚠ sem aviso à copy', falhou: '✕ falhou', 'nao-enviada': 'não enviada' }[l.tipo];
      linha.querySelector('.envio-nome').textContent = quem;
      linha.querySelector('.motivo').textContent = l.texto;
      for (const bt of l.botoes) {
        const b = document.createElement('button');
        b.dataset.acao = bt.acao;
        b.textContent = bt.rotulo;
        b.disabled = ocupado && bt.acao === 'avisar';
        b.onclick = () => void acaoDoItem(lote, l, bt.acao);
        linha.querySelector('.envio-botoes').append(b);
      }
      lista.append(linha);
    }
    s.append(lista);
  }

  async function acaoDoItem(lote, l, acao) {
    if (acao === 'avisar') return pedir(() => window.gerador.loteEnviarFalhas({ id: lote.id, so: [l.tarefa] }));
    if (acao === 'pasta' && l.link) { await window.gerador.abrirLink(l.link); return null; }
    if (acao === 'clickup' && /^ad:/.test(l.tarefa)) return null; // a do Cadu não tem página
    if (acao === 'clickup') { await window.gerador.abrirLink(urlDaTarefa(l.tarefa)); return null; }
    if (acao === 'revisao' && typeof revisaoLote !== 'undefined') return revisaoLote.abrir(lote.id, { tarefa: l.tarefa });
    return null;
  }

  /** A linha compacta da revisão: o progresso e o Cancelar durante o envio; a frase do fim depois. */
  function desenharLinha(alvo, lote) {
    alvo.innerHTML = '';
    const vivo = enviandoAgora(lote?.id);
    const mostrar = !!lote?.envio && (vivo || ['concluido', 'cancelado', 'interrompido'].includes(lote.envio.estado));
    alvo.classList.toggle('escondido', !mostrar);
    if (!mostrar) return;
    const t = document.createElement('span');
    t.id = 'rlEnvioProgresso';
    t.textContent = ep.barra(lote, nomeDe);
    alvo.append(t);
    if (vivo) {
      const b = document.createElement('button');
      b.id = 'rlEnvioCancelar';
      b.textContent = 'Cancelar o envio';
      b.disabled = typeof painel !== 'undefined' && painel.cancelando === lote.id;
      b.onclick = () => void cancelar(lote.id);
      alvo.append(b);
    } else {
      const b = document.createElement('button');
      b.id = 'rlEnvioRelatorio';
      b.textContent = 'Ver o relatório';
      b.onclick = () => { revisaoLote.fechar(); if (typeof irAoPainelDoLote === 'function') irAoPainelDoLote(); };
      alvo.append(b);
    }
  }

  async function cancelar(id) {
    if (typeof cancelarLote === 'function') return cancelarLote(id);
    return pedir(() => window.gerador.loteCancelar());
  }

  return { abrirConferencia, fecharConferencia, prepararBotao, desenharBloco, desenharLinha, enviandoAgora, estadoDoBotao, estado: () => ev };
})();
