'use strict';

/**
 * A revisão do lote, peça a peça, na tela (Story 9.3b, Epic 009, 20/10/2026).
 *
 * Pedido dele: passar pelas peças que o lote preparou, uma a uma, vendo cada uma grande, e decidir no
 * teclado — sem abrir o estúdio demanda por demanda só para conferir. A tela só desenha e pergunta:
 * aprovar, recusar e gravar é do núcleo (`src/core/revisao.js`, o mesmo da CLI), pelos canais; a fila,
 * o contador e as teclas são de `src/core/lote-revisao-painel.js` (UMD, testado em Node).
 *
 * Decisões que moram aqui:
 *   - o PNG do lote JÁ É a peça como vai sair: "ver limpo" é o próprio PNG, sem moldura; a tela cheia
 *     é o visual do `#revisao` do estúdio (8.10) com <img> no lugar do iframe;
 *   - A aprova e vai para a próxima sozinha (resposta 3 do orquestrador, 20/10/2026);
 *   - toda recusa do núcleo (trava, enviada, sem outro modelo, erro sem "assim mesmo") vira frase —
 *     nada some em silêncio;
 *   - "a copy mudou": UMA conferência por abertura da revisão (1 GET por demanda), nunca em laço;
 *   - Ajustar (E) abre o estúdio com o chip "voltar à revisão"; ao voltar, se ele mexeu, o estúdio GERA
 *     a peça do jeito de hoje e a demanda passa a mostrar essa geração (AC 8);
 *   - a posição (a tarefa) fica na memória da tela; as decisões, no arquivo do lote. Fechar o app no
 *     meio e reabrir volta à revisão onde parou;
 *   - o envio (9.4b): o "Ir ao envio" virou "Enviar N aprovadas" (a conferência final é de
 *     render/envio-lote.js); durante o envio TODAS as decisões ficam desligadas, e a demanda enviada mostra
 *     "enviada em DD/MM às HH:MM" com as decisões trancadas — o núcleo recusaria de qualquer jeito.
 */

const revisaoLote = (() => {
  const rp = window.loteRevisaoPainel;
  const GUARDADA = 'revisaoLote';
  const rl = {
    id: null, dados: null, fila: [], pos: 0, card: 0, aberta: false,
    copy: { de: null, mudou: {}, semRede: false },
    refazendo: null, confirmar: null, recado: null, noEstudio: null, cheia: null,
    // o "por quê?" de cada demanda e o antes × agora ligado — 09/11/2026
    motivos: {}, comparar: false,
  };
  /** O motivo digitado para esta demanda; some depois de a ação usá-lo. */
  const motivoDe = (d) => (rl.motivos[d.tarefa] || '').trim();
  const anotado = (m) => (m ? ' · motivo guardado no histórico do lote' : '');
  const el = (id) => document.getElementById(id);
  const atual = () => rl.fila[rl.pos] || null;
  const revisavel = (d) => !!d && rp.REVISAVEIS.has(d.situacao);
  const ep = window.loteEnvioPainel;
  /** As teclas e botões que DECIDEM (os outros só olham): trancados durante o envio e na enviada (9.4b). */
  const DECIDEM = new Set(['aprovar', 'desaprovar', 'pular', 'ajustar', 'refazer', 'aprovarTodas']);
  const enviandoAgora = () => typeof envioLote !== 'undefined' && envioLote.enviandoAgora(rl.id);
  const trancada = (d) => ep.trancada(d, { enviando: enviandoAgora() });
  /** O lote com as demandas, para as contas do envio (o canal manda o lote sem elas). */
  const loteInteiro = () => (rl.dados ? { ...rl.dados.lote, demandas: rl.dados.demandas } : null);

  function guardar() {
    try { localStorage.setItem(GUARDADA, JSON.stringify({ id: rl.id, tarefa: atual()?.tarefa || null, aberta: rl.aberta })); } catch { /* sem memória */ }
  }
  function guardada() {
    try { return JSON.parse(localStorage.getItem(GUARDADA) || 'null'); } catch { return null; }
  }
  const dizer = (texto, tipo = 'atencao') => { rl.recado = texto ? { texto, tipo } : null; };

  // ── carregar e abrir

  async function carregar(pedida = null) {
    const tarefa = pedida || atual()?.tarefa || guardada()?.tarefa || null;
    rl.dados = await window.gerador.loteRevisao(rl.id);
    rl.fila = rp.fila({ demandas: rl.dados.demandas });
    rl.pos = rp.posicaoDaTarefa(rl.fila, tarefa);
  }

  /**
   * Abre a revisão do lote `id` (o botão "Revisar N" do painel, ou a volta depois de reabrir o app).
   * `tarefa`: abre nela (o "voltar à revisão da peça que mudou" do relatório do envio, 9.4b).
   */
  async function abrir(id, { tarefa = null } = {}) {
    rl.id = id;
    rl.aberta = true;
    rl.confirmar = null;
    rl.card = 0;
    dizer(null);
    el('revisaoLote').classList.remove('escondido');
    try {
      await carregar(tarefa);
    } catch (e) {
      dizer(`Não deu para abrir a revisão: ${e.message}`, 'ruim');
    }
    guardar();
    desenhar();
    if (rl.copy.de !== id) void conferirCopy(id);
  }

  /** "a copy mudou — refazer?": uma vez por lote aberto; sem rede ou com 429, segue sem o selo. */
  async function conferirCopy(id) {
    rl.copy = { de: id, mudou: {}, semRede: false };
    try {
      const r = await window.gerador.loteConferirCopy({ id });
      // `conferida`: a conferência final do envio (9.4b) reaproveita esta em vez de ler o ClickUp de novo
      if (rl.copy.de === id) Object.assign(rl.copy, r, { conferida: true });
    } catch {
      rl.copy.semRede = true;
    }
    if (rl.aberta && rl.id === id) desenhar();
  }

  function fechar() {
    fecharCheia();
    rl.aberta = false;
    rl.confirmar = null;
    guardar();
    el('revisaoLote').classList.add('escondido');
    if (typeof desenharLote === 'function') desenharLote();
  }

  // ── desenhar

  const urlDo = (png) => `${arquivoUrl(png.caminho)}?v=${png.versao || 0}`;
  const proporcao = (d) => (d?.medidas ? `${d.medidas.largura} / ${d.medidas.altura}` : '4 / 5');

  function desenhar() {
    const d = atual();
    const c = rp.contador({ demandas: rl.dados?.demandas || [] });
    el('rlContador').textContent = c.frase;
    el('rlPosicao').textContent = rl.fila.length ? `${rl.pos + 1} de ${rl.fila.length}` : 'nada a revisar';
    el('rlTitulo').textContent = d ? d.nome || d.tarefa : 'Este lote não tem peça para revisar';
    const daLista = d && typeof demandaDaLista === 'function' ? demandaDaLista(d.tarefa) : null;
    el('rlSub').textContent = d ? [daLista?.cliente, d.modelo ? `modelo ${d.modelo.codigo}` : null, rotuloDaDecisao(d)].filter(Boolean).join(' · ') : '';
    // durante o envio a trava vem do estado do app (o lote lido antes de o envio começar não sabia)
    const travado = enviandoAgora() ? 'o lote está sendo enviado agora — espere terminar ou cancele' : rl.dados?.travado;
    el('rlTravado').classList.toggle('escondido', !travado);
    el('rlTravado').textContent = travado || '';
    redesenharEnvio();
    desenharPalco(d);
    desenharLateral(d);
  }

  /** O botão "Enviar N aprovadas" e a linha do envio (9.4b) — sem redesenhar a peça. */
  function redesenharEnvio() {
    if (!rl.aberta || !rl.dados || typeof envioLote === 'undefined') return;
    const lote = loteInteiro();
    envioLote.prepararBotao(el('rlEnvio'), lote);
    // a linha lê o envio mais novo: o do evento (o filho grava a cada passo), senão o do disco
    const doApp = typeof painel !== 'undefined' && painel.lote?.lote?.id === rl.id ? painel.lote.lote : lote;
    envioLote.desenharLinha(el('rlEnvioLinha'), doApp);
  }

  function rotuloDaDecisao(d) {
    if (rl.refazendo === d.tarefa) return 'refazendo…';
    return d.decisao || null;
  }

  function desenharPalco(d) {
    const faixa = el('rlFaixa');
    const precisa = el('rlPrecisa');
    faixa.innerHTML = '';
    precisa.innerHTML = '';
    precisa.classList.toggle('escondido', !d || revisavel(d));
    faixa.classList.toggle('escondido', !d || !revisavel(d));
    if (!d) return;
    if (!revisavel(d)) {
      const a = rp.atalhoDoMotivo(d.motivo);
      precisa.innerHTML = '<b>✗ precisa de você</b><p class="rl-motivo"></p><button class="principal" id="rlAtalho"></button><small>E faz isto · S pula ("não vai neste lote") · → segue</small>';
      precisa.querySelector('.rl-motivo').textContent = d.motivo || 'sem motivo gravado';
      precisa.querySelector('#rlAtalho').textContent = a.rotulo;
      precisa.querySelector('#rlAtalho').onclick = () => void atalho(d);
      return;
    }
    const selos = rp.selos(d);
    const pngs = d.pngs || [];
    rl.card = Math.max(0, Math.min(pngs.length - 1, rl.card));
    pngs.forEach((png, i) => {
      const fig = document.createElement('figure');
      fig.className = `rl-card${i === rl.card ? ' ativo' : ''}`;
      fig.dataset.card = String(i + 1);
      fig.style.aspectRatio = proporcao(d);
      const antes = rl.comparar ? d.anterior?.pngs?.[i] : null;
      if (png.existe) {
        const img = document.createElement('img');
        img.src = urlDo(png);
        img.alt = `card ${i + 1}`;
        fig.append(img);
      }
      if (antes?.existe) {
        // o antes × agora (09/11/2026): a versão de antes do último Refazer ao lado, a mesma escala. Vem
        // DEPOIS no DOM (a de agora segue sendo "a imagem do card") e à esquerda pelo CSS (order: -1)
        fig.classList.add('rl-comparando');
        fig.style.aspectRatio = d?.medidas ? String((2 * d.medidas.largura) / d.medidas.altura) : '1.6';
        const velha = document.createElement('img');
        velha.src = arquivoUrl(antes.caminho);
        velha.alt = `card ${i + 1}, antes`;
        velha.className = 'rl-antes';
        fig.append(velha);
      }
      if (!png.existe) {
        const s = document.createElement('div');
        s.className = 'rl-sumiu';
        s.textContent = 'a prévia sumiu — refaça';
        fig.append(s);
      }
      const selo = selos.find((x) => x.card === i + 1);
      if (selo) {
        const b = document.createElement('span');
        b.className = 'rl-selo';
        b.textContent = selo.texto;
        b.title = `${selo.origem} · ${selo.nome}`;
        fig.append(b);
      }
      if (pngs.length > 1) {
        const n = document.createElement('figcaption');
        n.textContent = `card ${i + 1}`;
        fig.append(n);
      }
      // o card clicado vai para o centro
      fig.onclick = () => { rl.card = i; desenharPalco(atual()); };
      faixa.append(fig);
    });
    const ativo = faixa.querySelector('.rl-card.ativo');
    if (ativo) requestAnimationFrame(() => ativo.scrollIntoView({ inline: 'center', block: 'nearest' }));
  }

  function desenharLateral(d) {
    const lat = el('rlLateral');
    lat.innerHTML = '';
    const bloco = (titulo, id) => {
      const s = document.createElement('section');
      s.className = 'rl-bloco';
      if (id) s.id = id;
      if (titulo) s.innerHTML = `<div class="rotulo-secao">${escaparTexto(titulo)}</div>`;
      lat.append(s);
      return s;
    };
    if (rl.recado) {
      const r = document.createElement('div');
      r.className = `aviso ${rl.recado.tipo}`;
      r.id = 'rlRecado';
      r.textContent = rl.recado.texto;
      lat.append(r);
    }
    if (rl.confirmar) desenharConfirmar(lat);
    if (!d) return;

    if (rl.copy.mudou[d.tarefa] && revisavel(d)) {
      const s = bloco(null, 'rlCopy');
      s.classList.add('aviso', 'atencao');
      s.innerHTML = '<span></span> <button id="rlRefazerCopy">Refazer com o mesmo modelo</button>';
        s.querySelector('span').textContent = /^ad:/.test(d.tarefa) ? 'a demanda mudou no Cadu depois da preparação — refazer?' : 'a copy mudou no ClickUp depois da preparação — refazer?';
      s.querySelector('button').onclick = () => void refazer({ mesmoModelo: true });
    }

    if (d.modelo) {
      const s = bloco('Modelo');
      const p = document.createElement('p');
      p.className = 'rl-porque';
      p.textContent = `${d.modelo.codigo}${d.modelo.porque ? ` — ${d.modelo.porque}` : ''}`;
      s.append(p);
      // ressalva 2 do QA da 9.3a: o modelo que não chegou a renderizar (Ctrl+C no meio) conta como
      // tentado e o próximo Refazer o pula — a lista à vista diz por quê
      const tentados = d.revisao?.modelosTentados || [];
      if (tentados.length > 1) {
        const t = document.createElement('small');
        t.textContent = `já tentados: ${tentados.join(', ')}`;
        s.append(t);
      }
    }

    if (revisavel(d)) {
      const s = bloco('Conferência', 'rlConferencia');
      const conf = d.conferencia || [];
      // gate @qa: "✓ nada errado" ao lado de um ⚠ do lote (foto repetida) se contradizia
      if (!conf.length && !(d.avisos || []).length) s.insertAdjacentHTML('beforeend', '<div class="conf-item conf-ok"><b>✓</b><span>nada errado</span></div>');
      for (const [card, itens] of rp.conferenciaPorCard(conf)) {
        for (const x of itens) {
          const item = document.createElement('div');
          item.className = `conf-item conf-${x.gravidade}`;
          item.dataset.card = card == null ? '' : String(card);
          item.innerHTML = `<b>${x.gravidade === 'erro' ? '✕' : '⚠'}</b><span></span>`;
          item.querySelector('span').textContent = card == null ? `peça inteira: ${x.texto}` : x.texto;
          if (card != null && (d.pngs || []).length > 1) {
            item.style.cursor = 'pointer';
            item.onclick = () => { rl.card = card - 1; desenharPalco(atual()); };
          }
          s.append(item);
        }
      }
      for (const a of d.avisos || []) {
        const item = document.createElement('div');
        item.className = 'conf-item conf-aviso rl-aviso-lote';
        item.innerHTML = '<b>⚠</b><span></span>';
        item.querySelector('span').textContent = a;
        s.append(item);
      }
      const selos = rp.selos(d);
      if (selos.length) {
        const f = bloco('Fotos', 'rlSelos');
        for (const x of selos) {
          const linha = document.createElement('div');
          linha.className = 'rl-selo-linha';
          linha.dataset.card = String(x.card);
          linha.textContent = `${(d.pngs || []).length > 1 ? `card ${x.card}: ` : ''}${x.texto} · ${x.origem} · ${x.nome}`;
          f.append(linha);
        }
      }
    }

    // trancada (9.4b, AC 6): enviando agora, ou esta já foi para o Drive
    const tranca = trancada(d);
    if (tranca) {
      const t = document.createElement('div');
      t.className = 'aviso atencao rl-trancada';
      t.id = 'rlTrancada';
      t.textContent = tranca;
      lat.append(t);
    }
    if (d.anterior?.pngs?.some((p) => p.existe) && revisavel(d)) {
      const s = bloco(null, 'rlAnterior');
      s.classList.add('rl-anterior');
      const b = document.createElement('button');
      b.id = 'rlComparar';
      b.textContent = rl.comparar ? 'Só a de agora' : 'Antes × agora';
      b.onclick = () => { rl.comparar = !rl.comparar; desenhar(); };
      const info = document.createElement('small');
      info.textContent = `antes: ${d.anterior.modelo || 'sem modelo'}${d.anterior.motivo ? ` — "${d.anterior.motivo}"` : ''}`;
      s.append(b, info);
    }
    if (!tranca) {
      const s = bloco(null, 'rlPorque');
      const campo = document.createElement('input');
      campo.type = 'text';
      campo.id = 'rlMotivo';
      campo.maxLength = 300;
      campo.placeholder = 'Por quê? (opcional — fica no histórico do lote)';
      campo.value = rl.motivos[d.tarefa] || '';
      campo.oninput = () => { rl.motivos[d.tarefa] = campo.value; };
      s.append(campo);
    }
    const acoes = bloco(null, 'rlAcoes');
    acoes.classList.add('rl-acoes');
    const ocupada = rl.refazendo === d.tarefa;
    const botoes = revisavel(d)
      ? [['aprovar', 'Aprovar', 'A', 'principal'], ['desaprovar', 'Desaprovar', 'D'], ['pular', 'Pular', 'S'], ['ajustar', 'Ajustar no estúdio', 'E'], ['refazer', ocupada ? 'Refazendo…' : 'Refazer', 'R'], ['telaCheia', 'Tela cheia', 'F'], ['pdf', 'PDF para aprovar', 'P']]
      : [['ajustar', rp.atalhoDoMotivo(d.motivo).rotulo, 'E', 'principal'], ['pular', 'Pular', 'S'], ['refazer', ocupada ? 'Refazendo…' : 'Preparar de novo', 'R']];
    for (const [acao, rotulo, tecla, classe] of botoes) {
      const b = document.createElement('button');
      b.dataset.acao = acao;
      b.className = classe || '';
      b.innerHTML = `<span></span><kbd>${tecla}</kbd>`;
      b.querySelector('span').textContent = rotulo;
      b.disabled = ocupada || ((!!rl.dados?.travado || !!tranca) && !['telaCheia', 'pdf'].includes(acao));
      if (tranca && DECIDEM.has(acao)) b.title = tranca;
      b.onclick = () => void agir(acao);
      acoes.append(b);
    }
    const dica = document.createElement('div');
    dica.className = 'rl-dica';
    dica.textContent = '← → passam sem decidir · Esc volta ao painel · ⌘K comandos · ⌘/ atalhos';
    lat.append(dica);
  }

  function desenharConfirmar(lat) {
    const c = rl.confirmar;
    const caixa = document.createElement('div');
    caixa.className = 'aviso ruim rl-confirmar';
    caixa.id = 'rlConfirmar';
    if (c.tipo === 'assimMesmo') {
      caixa.innerHTML = '<b>Esta peça tem erro na conferência:</b><ul></ul><div class="linha solta"><button class="principal" id="rlAssimMesmo">Aprovar assim mesmo</button><button id="rlNaoAprovar">Não aprovar</button></div>';
      for (const x of c.erros) { const li = document.createElement('li'); li.textContent = `✕ ${x.texto}`; caixa.querySelector('ul').append(li); }
      caixa.querySelector('#rlAssimMesmo').onclick = () => void aprovar({ assimMesmo: true });
    } else {
      caixa.innerHTML = '<b>Isso joga fora os seus ajustes — refazer mesmo?</b><div class="linha solta"><button class="principal" id="rlRefazerSim">Refazer mesmo</button><button id="rlNaoAprovar">Não</button></div>';
      caixa.querySelector('#rlRefazerSim').onclick = () => void refazer({ sim: true, mesmoModelo: c.mesmoModelo });
    }
    caixa.querySelector('#rlNaoAprovar').onclick = () => { rl.confirmar = null; desenhar(); };
    lat.append(caixa);
  }

  // ── as ações

  /** Uma ação do núcleo: recusa vira frase; dá certo, relê o lote do disco (as decisões moram lá). */
  async function noNucleo(fn, frase) {
    let r;
    try {
      r = await fn();
    } catch (e) {
      dizer(e.message, 'ruim');
      desenhar();
      return null;
    }
    if (r?.recusado) {
      dizer(r.motivo, 'ruim');
      desenhar();
      return r;
    }
    dizer(frase ? frase(r) : null, 'bom');
    await carregar().catch((e) => dizer(e.message, 'ruim'));
    return r;
  }

  async function aprovar({ assimMesmo = false } = {}) {
    const d = atual();
    if (!d) return;
    rl.confirmar = null;
    let r;
    try {
      r = await window.gerador.loteAprovar({ id: rl.id, tarefa: d.tarefa, assimMesmo });
    } catch (e) {
      r = { recusado: true, motivo: e.message };
    }
    if (r?.recusado && r.erros?.length) {
      // peça com erro: a lista e o "aprovar assim mesmo" (resposta 2) — nunca aprova sozinho
      rl.confirmar = { tipo: 'assimMesmo', erros: r.erros };
      dizer(null);
      return desenhar();
    }
    if (r?.recusado) {
      dizer(r.motivo, 'ruim');
      return desenhar();
    }
    dizer(`Aprovada${assimMesmo ? ' assim mesmo' : ''}: ${d.nome || d.tarefa}`, 'bom');
    await carregar().catch((e) => dizer(e.message, 'ruim'));
    // A aprova e vai para a próxima sozinha (resposta 3)
    rl.pos = rp.posicaoDepois('aprovar', rp.posicaoDaTarefa(rl.fila, d.tarefa), rl.fila.length, { ok: true });
    rl.card = 0;
    guardar();
    desenhar();
  }

  async function refazer({ sim = false, mesmoModelo = false } = {}) {
    const d = atual();
    if (!d || rl.refazendo) return;
    const motivo = motivoDe(d);
    rl.confirmar = null;
    rl.refazendo = d.tarefa;
    dizer(`refazendo ${d.nome || d.tarefa}${mesmoModelo ? ' com o mesmo modelo' : ' com o próximo modelo'}…`, 'atencao');
    desenhar();
    let r;
    try {
      r = await window.gerador.loteRefazer({ id: rl.id, tarefa: d.tarefa, sim, mesmoModelo, motivo });
    } catch (e) {
      r = { recusado: true, motivo: e.message };
    }
    rl.refazendo = null;
    if (r?.pedeSim) {
      rl.confirmar = { tipo: 'refazerSim', mesmoModelo };
      dizer(null);
    } else if (r?.recusado) {
      dizer(r.motivo, 'ruim');
    } else {
      delete rl.copy.mudou[d.tarefa];
      delete rl.motivos[d.tarefa];
      rl.comparar = true;
      const situacao = r.situacao === 'precisa' ? ` — mas ficou "precisa de você": ${r.motivo}` : '';
      dizer(`Refeita${r.modelo ? ` com ${r.modelo}` : ''}${r.antes && r.modelo !== r.antes ? ` (antes: ${r.antes})` : ''}${situacao}${anotado(motivo)}`, situacao ? 'ruim' : 'bom');
    }
    await carregar().catch((e) => dizer(e.message, 'ruim'));
    rl.pos = rp.posicaoDaTarefa(rl.fila, d.tarefa);
    desenhar();
  }

  async function pdf() {
    const d = atual();
    const arquivos = (d?.pngs || []).filter((p) => p.existe).map((p) => p.caminho);
    if (!revisavel(d) || !arquivos.length) {
      dizer('Não há PNG desta demanda para o PDF — refaça.', 'ruim');
      return desenhar();
    }
    dizer('montando o PDF…', 'atencao');
    desenhar();
    try {
      const r = await window.gerador.pdfAprovacao({ arquivos, largura: d.medidas?.largura, altura: d.medidas?.altura, nome: d.nome || d.tarefa });
      rl.ultimoPdf = r.arquivo;
      dizer(`PDF para aprovar: ${r.paginas} página(s). Está na pasta da peça.`, 'bom');
      void window.gerador.abrirArquivo?.(r.arquivo);
    } catch (e) {
      dizer(`Não montou o PDF: ${e.message}`, 'ruim');
    }
    desenhar();
  }

  /** O atalho do "precisa de você" (AC 7): só abre coisas — nunca escreve no ClickUp. */
  async function atalho(d) {
    const a = rp.atalhoDoMotivo(d.motivo);
    if (a.acao === 'estudio') return ajustarNoEstudio(d);
    if (a.acao === 'cadastrar') {
      await abrirFolhaCliente(null, { aoFechar: async () => { await carregarPainel(); } });
      const nome = rp.clienteDoMotivo(d.motivo);
      const campo = document.querySelector('#folhaCliente #fNome');
      if (campo && nome) { campo.value = nome; campo.dispatchEvent(new Event('input')); }
      return;
    }
    if (/^ad:/.test(d.tarefa)) { dizer('Esta demanda é do Cadu: abra por lá.', 'atencao'); return; }
    const url = (typeof demandaDaLista === 'function' && demandaDaLista(d.tarefa)?.url) || `https://app.clickup.com/t/${d.tarefa}`;
    await window.gerador.abrirLink(url);
    dizer('A tarefa abriu no navegador.', 'bom');
    desenhar();
  }

  // ── Ajustar e voltar (AC 8)

  async function ajustarNoEstudio(d) {
    const slug = d.slug || (typeof demandaDaLista === 'function' ? demandaDaLista(d.tarefa)?.slug : null);
    if (!slug) {
      dizer('Não sei de qual cliente é esta demanda — abra pela lista do painel.', 'ruim');
      return desenhar();
    }
    rl.noEstudio = { tarefa: d.tarefa, revisavel: revisavel(d) };
    mexeuNaPecaDaRevisao = false;
    el('revisaoLote').classList.add('escondido');
    el('chipVoltarRevisao').classList.remove('escondido');
    await abrirEstudio(slug, null, d.tarefa);
  }

  /**
   * Volta do estúdio (o chip, ou o "← Painel"): se ele mexeu, o estúdio GERA a peça do jeito de hoje
   * (peça de verdade, com `registrarUso`) e a demanda passa a mostrar essa geração, com a conferência
   * do estúdio; voltar sem mexer não gera nem desaprova. A geração que falha volta com a frase dela.
   */
  async function voltarDoEstudio() {
    const v = rl.noEstudio;
    if (!v) return false;
    rl.noEstudio = null;
    el('chipVoltarRevisao').classList.add('escondido');
    dizer(null);
    if (v.revisavel && mexeuNaPecaDaRevisao) {
      if (estado.demanda?.id !== v.tarefa) {
        dizer('Você trocou de demanda no estúdio: nada foi gerado para esta.', 'ruim');
      } else {
        atividade('Gerando a peça ajustada…');
        let feito = null;
        try {
          if (typeof salvarRascunhoJa === 'function') await salvarRascunhoJa();
          recado('');
          feito = await gerar({ doEnvio: true });
          if (feito) {
            const conf = await conferirPeca();
            const r = await window.gerador.loteAjustado({
              id: rl.id, tarefa: v.tarefa, pecaId: estado.pecaId, arquivos: estado.arquivosDaPeca || [],
              conferencia: conf.map((x) => ({ gravidade: x.gravidade, card: x.i + 1, texto: x.texto })),
            }).catch((e) => ({ recusado: true, motivo: e.message }));
            if (r?.recusado) dizer(`Gerou, mas a revisão não registrou: ${r.motivo}`, 'ruim');
            else dizer('Ajustada no estúdio: a revisão mostra a peça gerada agora (a aprovação, se havia, foi desfeita).', 'bom');
          } else {
            const frase = el('recado')?.textContent || '';
            dizer(`Não gerou — a demanda ficou como estava.${frase ? ` ${frase}` : ''}`, 'ruim');
          }
        } catch (e) {
          // gate @qa (20/10/2026): uma exceção fora do `tentar` do estúdio (rascunho, quadros, conferência)
          // escapava daqui — o estúdio ficava aberto sem o chip e a revisão não voltava
          dizer(feito ? `Gerou, mas a revisão não registrou: ${e.message}` : `Não gerou — a demanda ficou como estava. ${e.message}`, 'ruim');
        } finally {
          atividade(null);
        }
      }
    }
    mostrarPainel();
    rl.aberta = true;
    el('revisaoLote').classList.remove('escondido');
    await carregar().catch((e) => dizer(e.message, 'ruim'));
    rl.pos = rp.posicaoDaTarefa(rl.fila, v.tarefa);
    guardar();
    desenhar();
    return true;
  }

  // ── tela cheia (F): o visual do #revisao do estúdio, com o PNG

  function abrirCheia(i = rl.card) {
    const d = atual();
    const pngs = (d?.pngs || []);
    if (!revisavel(d) || !pngs.length) return;
    const caixa = el('revisaoLoteCheia');
    rl.cheia = Math.max(0, Math.min(pngs.length - 1, i));
    rl.card = rl.cheia;
    const png = pngs[rl.cheia];
    const L = d.medidas?.largura || 1080;
    const A = d.medidas?.altura || 1350;
    const k = Math.min((innerWidth - 160) / L, (innerHeight - 110) / A);
    const tela = caixa.querySelector('.tela');
    tela.style.cssText = `width:${Math.round(L * k)}px;height:${Math.round(A * k)}px`;
    tela.innerHTML = png.existe ? `<img alt="" src="${urlDo(png)}" style="width:100%;height:100%;display:block">` : '<div class="rl-sumiu">a prévia sumiu — refaça</div>';
    caixa.querySelector('.rot').textContent = `${d.nome || d.tarefa}${pngs.length > 1 ? ` · card ${rl.cheia + 1} de ${pngs.length}` : ''}`;
    caixa.querySelector('[data-r="antes"]').disabled = rl.cheia <= 0;
    caixa.querySelector('[data-r="depois"]').disabled = rl.cheia >= pngs.length - 1;
    caixa.classList.remove('escondido');
  }
  function fecharCheia() {
    if (rl.cheia == null) return;
    rl.cheia = null;
    el('revisaoLoteCheia').classList.add('escondido');
    el('revisaoLoteCheia').querySelector('.tela').innerHTML = '';
    if (rl.aberta) desenharPalco(atual());
  }

  // ── teclas e comandos

  async function agir(acao, extra = {}) {
    const d = atual();
    const ocupada = d && rl.refazendo === d.tarefa;
    if (ocupada && !['proxima', 'anterior', 'sair', 'telaCheia', 'irA'].includes(acao)) {
      dizer('esta demanda está sendo refeita — espere terminar', 'atencao');
      return desenhar();
    }
    // a tecla também respeita a tranca do envio (o botão já está desligado)
    const tranca = DECIDEM.has(acao) ? (acao === 'aprovarTodas' ? (enviandoAgora() ? 'o lote está sendo enviado agora' : null) : trancada(d)) : null;
    if (tranca) {
      dizer(tranca, 'atencao');
      return desenhar();
    }
    switch (acao) {
      case 'aprovar': return aprovar();
      case 'desaprovar': { if (!d) return; const m = motivoDe(d); return noNucleo(() => window.gerador.loteDesaprovar({ id: rl.id, tarefa: d.tarefa, motivo: m }), () => { delete rl.motivos[d.tarefa]; return `Desaprovada: volta a "a rever".${anotado(m)}`; }).then(desenhar); }
      case 'pular': { if (!d) return; const m = motivoDe(d); return noNucleo(() => window.gerador.lotePular({ id: rl.id, tarefa: d.tarefa, motivo: m }), () => { delete rl.motivos[d.tarefa]; return `Pulada: não vai neste lote.${anotado(m)}`; }).then(desenhar); }
      case 'ajustar': return d && (revisavel(d) ? ajustarNoEstudio(d) : atalho(d));
      case 'refazer': return refazer();
      case 'telaCheia': return abrirCheia();
      case 'pdf': return pdf();
      case 'sair': return fechar();
      case 'aprovarTodas': return noNucleo(() => window.gerador.loteAprovar({ id: rl.id, todasSemErro: true }), (r) => `${r.aprovadas.length} aprovada(s).${r.deFora.length ? ` ${r.deFora.length} ficaram de fora: ${r.deFora.map((x) => x.porque).join('; ')}` : ''}`).then(desenhar);
      case 'irA':
      case 'proxima':
      case 'anterior': {
        rl.pos = acao === 'irA' ? Math.max(0, Math.min(rl.fila.length - 1, extra.indice ?? 0)) : rp.posicaoDepois(acao, rl.pos, rl.fila.length);
        rl.card = 0;
        rl.confirmar = null;
        dizer(null);
        guardar();
        return desenhar();
      }
      default: return null;
    }
  }

  addEventListener('keydown', (e) => {
    if (!rl.aberta || el('revisaoLote').classList.contains('escondido')) return;
    if (rl.cheia != null) {
      if (e.key === 'Escape') { e.preventDefault(); fecharCheia(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); abrirCheia(rl.cheia - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); abrirCheia(rl.cheia + 1); }
      return;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable || algoPorCima()) return;
    const acao = rp.acaoDaTecla(e);
    if (!acao) return;
    e.preventDefault();
    void agir(acao);
  });

  /** A paleta (⌘K) na revisão: os comandos dela, ligados às mesmas ações das teclas. */
  function comandos() {
    return rp.comandos(rl.fila).map((x) => ({ grupo: x.grupo, nome: x.nome, atalho: x.atalho, fazer: () => void agir(x.acao, { indice: x.indice }) }));
  }

  // ── a ligação com o painel e o estúdio

  el('rlVoltar').onclick = () => fechar();
  // o "Enviar N aprovadas" (9.4b): o clique é ligado em cada desenho (envioLote.prepararBotao)
  el('chipVoltarRevisao').onclick = () => void voltarDoEstudio();
  const cheia = el('revisaoLoteCheia');
  cheia.querySelector('[data-r="antes"]').onclick = () => abrirCheia(rl.cheia - 1);
  cheia.querySelector('[data-r="depois"]').onclick = () => abrirCheia(rl.cheia + 1);
  cheia.querySelector('[data-r="fechar"]').onclick = () => fecharCheia();

  /**
   * O evento `lote` (painel.js): na primeira vez depois de abrir o app, se a revisão estava aberta
   * quando ele fechou, ela volta onde parou (AC 9). Com o lote preparando, não.
   */
  let jaVoltou = false;
  let assinaturaDoEnvio = null;
  function aoReceberLote(e) {
    if (!e?.lote) return;
    if (!jaVoltou) {
      jaVoltou = true;
      const g = guardada();
      if (g?.aberta && g.id === e.lote.id && !e.rodando && e.lote.estado !== 'preparando') void abrir(g.id);
      return;
    }
    // o envio deste lote andou (9.4b): a linha a cada evento; o lote do disco só quando uma demanda mudou
    // de situação ou o envio começou/acabou — o 429 grava a cada segundo e não pede releitura
    if (!rl.aberta || e.lote.id !== rl.id) return;
    const assinatura = JSON.stringify([e.rodando && e.modo, e.lote.envio?.estado, (e.lote.demandas || []).map((d) => d.envio?.situacao || '')]);
    if (assinatura === assinaturaDoEnvio) return redesenharEnvio();
    assinaturaDoEnvio = assinatura;
    void carregar().then(desenhar, (erro) => { dizer(erro.message, 'ruim'); desenhar(); });
  }

  return {
    abrir,
    fechar,
    comandos,
    aoReceberLote,
    redesenharEnvio,
    voltarDoEstudio,
    naTela: () => rl.aberta && !el('revisaoLote').classList.contains('escondido'),
    noEstudio: () => !!rl.noEstudio,
    estado: () => rl,
  };
})();
