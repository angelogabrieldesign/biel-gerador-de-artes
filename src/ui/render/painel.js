'use strict';

/**
 * O painel: a primeira tela.
 *
 * Mostra a carteira, os modelos com miniatura, as demandas abertas e as últimas
 * peças — e é daqui que se cadastra cliente, para isso não depender da linha de
 * comando.
 *
 * Nada aqui decide regra: tudo passa pelos mesmos canais que a CLI usa.
 */

const $$ = (id) => document.getElementById(id);

const painel = {
  dados: null,
  // De quem é a identidade aplicada às miniaturas. Modelo é universal, mas a
  // miniatura tem que mostrar a cara de ALGUÉM para significar algo.
  amostra: localStorage.getItem('amostraModelos') || null,
  // A pergunta do dia é "o que é meu" — igual ao plugin do Figma.
  minhas: localStorage.getItem('demandasMinhas') !== 'nao',
  // O lote (Story 9.2b): as marcadas (ids, até 20), o estado que o evento `lote` traz, o "hoje" do
  // processo principal (filtro "até sexta") e a frase da última recusa.
  selecionadas: new Set(),
  lote: null,
  hoje: null,
  loteRecado: '',
  // o espaço aberto (Story 10.2): o painel e o estúdio mostram só o que é dele; o último fica lembrado
  espaco: localStorage.getItem('espaco') || 'principal',
};

// arquivoUrl vem do app.js (carregado antes): o daqui fazia `file://C:%5C…` no Windows (27/09/2026).

// ------------------------------------------------------------------- desenhar

function desenharClientes() {
  const alvo = $$('gradeClientes');
  alvo.innerHTML = '';
  const cs = painel.dados.clientes;

  $$('contaClientes').textContent = cs.length
    ? `${cs.filter((c) => !c.fontesFaltando).length} prontos de ${cs.length}`
    : '';

  if (!cs.length) {
    alvo.innerHTML =
      '<div class="subtitulo">Nenhum cliente ainda. Use <b>+ Cliente</b> e cole o link de uma capa pronta no Figma.</div>';
    return;
  }

  for (const c of cs) {
    const cores = Object.entries(c.cores).filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(v));
    const cartao = document.createElement('div');
    cartao.className = 'cartao';
    cartao.title = 'Abrir no estúdio';

    // A tarja no topo é a paleta do cliente: reconhecer pela cor é mais rápido
    // que ler o nome.
    const tarja = document.createElement('div');
    tarja.className = 'tarja';
    for (const [, cor] of cores.slice(0, 6)) {
      const i = document.createElement('i');
      i.style.background = cor;
      tarja.appendChild(i);
    }
    if (!cores.length) tarja.style.background = 'var(--borda)';

    const corpo = document.createElement('div');
    corpo.className = 'corpo';

    const nome = document.createElement('div');
    nome.className = 'nome';
    nome.textContent = c.nome;

    const miudo = document.createElement('div');
    miudo.className = 'miudo';
    miudo.textContent = `${c.tokens} tokens · ${c.pecas} peça(s) geradas`;

    const paleta = document.createElement('div');
    paleta.className = 'amostras-cor';
    for (const [chave, cor] of cores.slice(0, 8)) {
      const i = document.createElement('i');
      i.style.background = cor;
      i.title = `${chave}: ${cor}`;
      paleta.appendChild(i);
    }

    // A fonte da marca, escrita NA fonte da marca.
    const fonte = document.createElement('div');
    fonte.className = 'amostra-fonte';
    const familia = c.tipografia.headline_font;
    if (familia) {
      const linha = document.createElement('div');
      const daHeadline = c.fontes.find((f) => f.papel === 'headline');
      linha.style.fontFamily = `'${familia}', sans-serif`;
      linha.style.fontWeight = daHeadline?.peso || 400;
      linha.textContent = c.nome;
      const rot = document.createElement('small');
      // Com o PAPEL escrito na frente. A lista sem rótulo saía por ordem de
      // papel (body, destaque, headline) e parecia dizer que a primeira era a
      // principal — o autor leu "Unbounded · Instrument Serif · Unbounded" como
      // fonte errada duas vezes. O papel resolve a dúvida em vez de explicá-la.
      const PAPEL = { headline: 'principal', destaque: 'destaque', body: 'texto' };
      const ordem = ['headline', 'destaque', 'body'];
      rot.textContent =
        [...c.fontes]
          .sort((a, b) => ordem.indexOf(a.papel) - ordem.indexOf(b.papel))
          .map((f) => `${PAPEL[f.papel] || f.papel}: ${f.familia} ${f.peso}`)
          .join(' · ') || familia;
      fonte.append(linha, rot);
    }

    const selos = document.createElement('div');
    selos.className = 'selos';
    const marcas = [];
    if (c.fontesFaltando) marcas.push(['ruim', `${c.fontesFaltando} fonte(s) sem arquivo`]);
    else if (c.tokens) marcas.push(['bom', 'pronto para gerar']);
    marcas.push(['', c.fotosProntas ? `${c.fotosProntas} foto(s)` : 'acervo vazio']);
    if (c.fotos > c.fotosProntas) marcas.push(['', `${c.fotos - c.fotosProntas} sem classificar`]);
    for (const [tipo, texto] of marcas) {
      const s = document.createElement('span');
      s.className = 's ' + tipo;
      s.textContent = texto;
      selos.appendChild(s);
    }

    corpo.append(nome, miudo, paleta);
    if (familia) corpo.appendChild(fonte);
    corpo.appendChild(selos);
    cartao.append(tarja, corpo);

    cartao.onclick = () => abrirEstudio(c.slug);

    // Editar a identidade sem abrir o estúdio: o painel é onde se cadastra.
    const editar = document.createElement('button');
    editar.textContent = 'identidade';
    editar.style.cssText = 'font-size:10px;padding:4px 8px;margin-top:10px';
    editar.onclick = (e) => {
      e.stopPropagation();
      abrirFolhaCliente(c);
    };
    corpo.appendChild(editar);

    // Opções sem demanda (Story 1.3, 23/09/2026): uma frase e ele vê a peça em cada modelo.
    const comFrase = document.createElement('button');
    comFrase.textContent = 'opções com uma frase';
    comFrase.className = 'principal';
    comFrase.style.cssText = 'font-size:10px;padding:4px 8px;margin:10px 0 0 6px';
    comFrase.onclick = (e) => {
      e.stopPropagation();
      abrirFolhaOpcoes({ slug: c.slug, nome: c.nome });
    };
    corpo.appendChild(comFrase);

    alvo.appendChild(cartao);
  }
}

const ordemDoDono = (m) => (m.dono && m.dono === painel.amostra ? 0 : !m.dono ? 1 : 2);
for (const b of document.querySelectorAll('#filtroModelos [data-filtro]')) {
  b.onclick = () => { painel.filtroModelos = b.dataset.filtro; void desenharModelos(); };
}

/**
 * "Para quem é?" (Story 10.3; antes "De quem é", 13/10/2026). Uma folha só para o modelo, o item da
 * biblioteca geral e o modelo de card geral. As opções vêm de quem chama: `{ valor, rotulo, dica }`. A
 * marcada é `atual`. `aoEscolher(valor)` grava; o erro aparece na própria folha.
 */
function abrirFolhaParaQuem({ titulo, subtitulo, opcoes, atual, aoEscolher }) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaParaQuem';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.innerHTML = `
    <h3>Para quem é?</h3>
    <div class="subtitulo"></div>
    <div class="lista" id="donoLista" style="margin-top:12px;display:grid;gap:6px;max-height:50vh;overflow:auto"></div>
    <div id="donoAviso"></div>
    <div class="rodape"><button id="donoFechar">Cancelar</button></div>`;
  caixa.querySelector('.subtitulo').textContent = [titulo, subtitulo].filter(Boolean).join(' · ');
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#donoFechar').onclick = fechar;
  const lista = caixa.querySelector('#donoLista');
  for (const o of opcoes) {
    if (o.secao) {
      const h = document.createElement('div');
      h.className = 'rot-para-quem';
      h.textContent = o.secao;
      lista.append(h);
      continue;
    }
    const b = document.createElement('button');
    b.textContent = o.valor === atual ? `✓ ${o.rotulo}` : o.rotulo;
    b.className = o.valor === atual ? 'principal' : '';
    b.style.textAlign = 'left';
    b.dataset.paraQuem = o.valor;
    if (o.dica) b.title = o.dica;
    b.onclick = async () => {
      try {
        await aoEscolher(o.valor);
        fechar();
      } catch (e) {
        caixa.querySelector('#donoAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
      }
    };
    lista.append(b);
  }
  return folha;
}

/** As opções de alcance de um geral: este espaço, os outros espaços e todos. */
function opcoesDeEspaco(aberto = espacoAberto()) {
  const espacos = painel.dados?.espacos || [];
  const este = espacos.find((e) => e.slug === aberto);
  return [
    { valor: aberto, rotulo: `Este espaço — ${este?.nome || 'Principal'}`, dica: 'Aparece para todos os clientes deste espaço' },
    ...espacos.filter((e) => e.slug !== aberto).map((e) => ({ valor: e.slug, rotulo: `Espaço ${e.nome}`, dica: 'Sai deste espaço e vai para lá' })),
    { valor: 'todos', rotulo: 'Todos os espaços (geral)', dica: 'Aparece em todo espaço, para todo cliente' },
  ];
}

/** O alcance do modelo como valor da folha: `cliente:<slug>`, `todos` ou o slug do espaço. */
const alcanceDoModelo = (m) => (m.dono ? `cliente:${m.dono}` : m.espaco === 'todos' ? 'todos' : m.espaco || 'principal');

/** O rótulo curto no cartão do modelo. Com um espaço só, o geral do espaço continua "Geral". */
function seloDoAlcance(m) {
  if (m.dono) return { texto: `Só: ${m.dono_nome || m.dono}`, dica: 'Só aparece para este cliente — clique no ícone de pessoa para mudar' };
  if ((painel.dados?.espacos || []).length <= 1) return { texto: 'Geral', dica: 'Aparece para todos os clientes' };
  if (m.espaco === 'todos') return { texto: 'Todos os espaços', dica: 'Aparece em todo espaço, para todo cliente' };
  return { texto: 'Este espaço', dica: 'Aparece para todos os clientes deste espaço' };
}

/** Grava um alcance escolhido na folha num modelo: o cliente vira o dono; o resto, o espaço. */
async function gravarAlcanceDoModelo(codigo, valor) {
  if (valor.startsWith('cliente:')) return window.gerador.definirDonoModelo({ codigo, slug: valor.slice(8) });
  return window.gerador.definirEspacoModelo({ codigo, espaco: valor });
}

/** Opções para os modelos: os clientes deste espaço e os espaços. */
function opcoesDoModelo() {
  const clientes = painel.dados.clientes.filter((c) => c.ativo !== 0);
  return [
    { secao: 'Geral' },
    ...opcoesDeEspaco(),
    ...(clientes.length ? [{ secao: 'Só de um cliente' }] : []),
    ...clientes.map((c) => ({ valor: `cliente:${c.slug}`, rotulo: `Só de ${c.nome}`, dica: 'Só aparece para ele — no estúdio, nas opções e quando a demanda dele abre' })),
  ];
}

function abrirFolhaDono(m) {
  abrirFolhaParaQuem({
    titulo: m.nome,
    subtitulo: 'Geral aparece para todos os clientes do espaço (ou de todos os espaços); de um cliente, só para ele',
    opcoes: opcoesDoModelo(),
    atual: alcanceDoModelo(m),
    aoEscolher: async (valor) => {
      await gravarAlcanceDoModelo(m.codigo, valor);
      await carregarPainel();
    },
  });
}

/**
 * Mandar vários de uma vez (Story 10.3): "Marcar vários" troca o clique no cartão por marcar; a barra
 * leva os marcados para o mesmo "Para quem é".
 */
painel.marcados = null; // null = fora do modo; Set = marcando
function desenharBarraDeMarcados() {
  const barra = $$('barraMarcados');
  const marcando = !!painel.marcados;
  $$('btMarcarModelos').classList.toggle('principal', marcando);
  barra.classList.toggle('escondido', !marcando);
  if (!marcando) return;
  const n = painel.marcados.size;
  $$('bmConta').textContent = n ? `${n} modelo${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'}` : 'Clique nos modelos para marcar';
  $$('bmParaQuem').disabled = !n;
}
function sairDaMarcacao() {
  painel.marcados = null;
  for (const c of document.querySelectorAll('#gradeModelos .modelo.marcado')) c.classList.remove('marcado');
  desenharBarraDeMarcados();
}
$$('btMarcarModelos').onclick = () => {
  if (painel.marcados) sairDaMarcacao();
  else { painel.marcados = new Set(); desenharBarraDeMarcados(); }
};
$$('bmCancelar').onclick = () => sairDaMarcacao();
$$('bmParaQuem').onclick = () => {
  const codigos = [...(painel.marcados || [])];
  if (!codigos.length) return;
  abrirFolhaParaQuem({
    titulo: `${codigos.length} modelo${codigos.length === 1 ? '' : 's'}`,
    subtitulo: 'Todos os marcados vão para o mesmo lugar',
    opcoes: opcoesDoModelo(),
    atual: null,
    aoEscolher: async (valor) => {
      for (const codigo of codigos) await gravarAlcanceDoModelo(codigo, valor);
      sairDaMarcacao();
      await carregarPainel();
    },
  });
};

const escaparTexto = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function desenharModelos() {
  void desenharBotaoLixeira();
  const alvo = $$('gradeModelos');
  alvo.innerHTML = '';
  // "Deste cliente" (padrão): os gerais e os do cliente da identidade; "Todos": inclusive os de
  // outros clientes, apagados de leve (13/10/2026)
  const filtro = painel.filtroModelos || 'cliente';
  for (const b of $$('filtroModelos').children) b.classList.toggle('principal', b.dataset.filtro === filtro);
  const ms = painel.dados.modelos
    .filter((m) => filtro === 'todos' || !m.dono || m.dono === painel.amostra)
    // os do cliente primeiro, depois os gerais, depois os de outros clientes
    .sort((a, b) => ordemDoDono(a) - ordemDoDono(b));
  $$('contaModelos').textContent = `${ms.length} modelo(s)`;

  // Sem amostra escolhida, prefere um cliente PRONTO: miniatura desenhada com
  // fonte faltando mostra a fonte de reserva do sistema, e aí a grade mente
  // sobre o que o modelo faz.
  if (!painel.amostra && painel.dados.clientes.length) {
    const pronto = painel.dados.clientes.find((c) => !c.fontesFaltando);
    painel.amostra = (pronto || painel.dados.clientes[0]).slug;
  }
  const dono = painel.dados.clientes.find((c) => c.slug === painel.amostra);
  $$('btVerModelos').textContent = dono ? `identidade: ${dono.nome}` : 'sem cliente';

  const cartoes = {};
  // Separado por tipo (pedido dele em 17/09/2026): capa de Reels, estático e carrossel são
  // trabalhos diferentes — formato, campos e destino diferentes. Numa grade só, escolher o
  // modelo errado era um clique de distância.
  const TIPOS = [['capa', 'Capa de Reels'], ['estatico', 'Estático (feed)'], ['carrossel', 'Carrossel'], ['story', 'Story']];
  const ordenados = TIPOS.flatMap(([tipo, rotulo]) => {
    const dele = ms.filter((m) => (m.tipo || 'capa') === tipo);
    return dele.length ? [{ cabecalho: rotulo, quantos: dele.length }, ...dele] : [];
  });

  for (const m of ordenados) {
    if (m.cabecalho) {
      const titulo = document.createElement('div');
      titulo.className = 'titulo-tipo';
      titulo.textContent = `${m.cabecalho} · ${m.quantos}`;
      alvo.appendChild(titulo);
      continue;
    }
    const div = document.createElement('div');
    div.className = 'modelo';

    const mini = document.createElement('div');
    mini.className = 'mini';
    mini.textContent = 'gerando…';
    // A miniatura tem o formato do modelo: card de feed achatado em 9:16 mentiria sobre a peça.
    mini.style.setProperty('--mini-l', m.largura);
    mini.style.setProperty('--mini-a', m.altura);

    const corpo = document.createElement('div');
    corpo.className = 'corpo';
    const nome = document.createElement('div');
    nome.className = 'nome';
    nome.textContent = m.nome;
    const miudo = document.createElement('div');
    miudo.className = 'miudo';
    const campos = m.slots.filter((s) => s.tipo === 'texto' && !s.slot.startsWith('autor_'));
    miudo.textContent = `${m.largura}×${m.altura} · ${campos.length} campo(s) · ${m.usos} uso(s)`;

    const selo = document.createElement('span');
    selo.className = `dono${m.dono ? ' do-cliente' : ''}`;
    const alcance = seloDoAlcance(m);
    selo.textContent = alcance.texto;
    selo.title = alcance.dica;
    corpo.append(nome, miudo, selo);
    if (m.dono && m.dono !== painel.amostra) div.classList.add('de-outro');

    /**
     * As ações do cartão (29/09/2026, relato dele: "tem 4 botões em linha reta, assim está
     * feio"). "Editar" é o que se faz quase sempre: vai sozinho, na largura toda. Duplicar,
     * renomear e apagar — o que se faz de vez em quando — ficam numa fileira menor, em três
     * colunas iguais, com o apagar em vermelho por último. Os textos continuam os mesmos (os
     * testes de tela acham os botões por eles); a maiúscula vem do CSS.
     */
    // Ícone (no cartão estreito, "Duplicar · Renomear · Apagar" saíam cortados em "Dup…"): o
    // nome fica no title e num texto só para leitor de tela — e é por ele que os testes acham.
    const ICONE = {
      duplicar: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
      renomear: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
      dono: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
      apagar: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    };
    const botao = (texto, classe, titulo, acao) => {
      const b = document.createElement('button');
      if (ICONE[texto]) {
        b.innerHTML = ICONE[texto];
        const nome = document.createElement('span');
        nome.className = 'so-leitor';
        nome.textContent = texto;
        b.append(nome);
        b.setAttribute('aria-label', titulo || texto);
      } else b.textContent = texto;
      if (classe) b.className = classe;
      if (titulo) b.title = titulo;
      b.onclick = (ev) => { ev.stopPropagation(); acao(); };
      return b;
    };
    const acoes = document.createElement('div');
    acoes.className = 'acoes-modelo';
    const principal = document.createElement('div');
    principal.className = 'acoes-principal';
    // Editar o layout (Story 3.3): em todo modelo. Desde 29/09/2026 o calibrado no Figma também
    // edita direto ("sem duplicar"); o original fica guardado e o editor oferece voltar a ele.
    principal.append(botao('editar', 'principal', 'Abrir no editor', () => void abrirEditorModelo(m)));
    // Modelo feito pela tela tem, além do editor, o ajuste das escolhas dele.
    if (m.escolhas) principal.append(botao('ajustar', '', 'Ajustar as escolhas do modelo', () => void abrirFolhaModelo(m.codigo)));
    const secundarias = document.createElement('div');
    secundarias.className = 'acoes-secundarias';
    secundarias.append(
      // Duplicar vale para QUALQUER modelo (Story 3.2): a cópia aponta para o mesmo desenho.
      botao('duplicar', '', 'Duplicar — fazer uma cópia deste modelo', () => abrirFolhaDuplicar(m)),
      // Renomear (28/09/2026, "editar o nome dos modelos já prontos"): qualquer modelo.
      botao('renomear', '', 'Renomear — trocar o nome', () => abrirFolhaRenomear(m)),
      // De quem é (13/10/2026): geral ou de um cliente só.
      botao('dono', '', 'Para quem é — este espaço, todos os espaços ou um cliente só', () => abrirFolhaDono(m)),
      // Apagar (25/09/2026): qualquer modelo, antigo ou novo — vai para a lixeira.
      botao('apagar', 'apagar', 'Apagar — vai para a lixeira (volta de lá)', () => void abrirFolhaApagar(m)),
    );
    acoes.append(principal, secundarias);
    corpo.appendChild(acoes);

    div.append(mini, corpo);
    alvo.appendChild(div);
    cartoes[m.codigo] = mini;
    div.dataset.codigo = m.codigo;
    if (painel.recemCriado === m.codigo) {
      div.classList.add('recem-criado');
      const selo = document.createElement('span');
      selo.className = 'chip bom';
      selo.textContent = `cópia nova · ${m.codigo}`;
      selo.style.marginTop = '8px';
      corpo.prepend(selo);
      setTimeout(() => div.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
    }

    // modelo de OUTRO cliente (no filtro "Todos") abre com o dono dele: é o único que ele serve
    div.onclick = () => {
      // marcando vários (10.3): o clique marca, não abre
      if (painel.marcados) {
        if (painel.marcados.has(m.codigo)) painel.marcados.delete(m.codigo); else painel.marcados.add(m.codigo);
        div.classList.toggle('marcado', painel.marcados.has(m.codigo));
        desenharBarraDeMarcados();
        return;
      }
      abrirEstudio(m.dono && m.dono !== painel.amostra ? m.dono : painel.amostra, m.codigo);
    };
    if (painel.marcados?.has(m.codigo)) div.classList.add('marcado');
    div.style.cursor = 'pointer';
    div.title = dono ? `Usar este modelo com ${dono.nome}` : 'Cadastre um cliente primeiro';
  }

  if (!painel.amostra) {
    for (const mini of Object.values(cartoes)) mini.textContent = 'sem cliente';
    return;
  }

  const r = await window.gerador.miniaturas(painel.amostra).catch(() => null);
  for (const [codigo, arquivo] of Object.entries(r || {})) {
    const mini = cartoes[codigo];
    if (!mini) continue;
    if (arquivo) {
      mini.style.backgroundImage = `url("${arquivoUrl(arquivo)}")`;
      mini.textContent = '';
    } else {
      mini.textContent = 'sem prévia';
    }
  }
}

/**
 * Reabre a peça como estava ao gerar (alteração). Com a demanda, abre por ela — os comentários
 * (onde chega o pedido de alteração) aparecem — e o estado da peça passa por cima do rascunho.
 * Gerar de novo e enviar SUBSTITUI no Drive: o nome do arquivo é o mesmo (nomes.js).
 */
async function ajustarPeca(id) {
  const e = await window.gerador.estadoDaPeca(id);
  if (!e.estado) return avisoEmFolha('Esta peça foi gerada antes do "Ajustar" existir — abra a demanda e refaça.');
  // a peça gerada vence o rascunho: sem a pergunta "continuar ou descartar" no caminho (30/09/2026)
  ajustandoPeca = true;
  try {
    await abrirEstudio(e.slug, e.modelo, e.tarefa || undefined);
  } finally {
    ajustandoPeca = false;
  }
  await aplicarRascunho(e.estado, { silencioso: true });
  comecarHistorico();
  const quando = e.geradoEm ? String(e.geradoEm).slice(0, 16).replace(/(\d{4})-(\d{2})-(\d{2}) /, '$3/$2 ') : '';
  recado(`Ajustando a peça #${id} (gerada em ${quando}) — mexa, gere de novo e envie: no Drive o arquivo é substituído.`);
}

function desenharPecas() {
  const alvo = $$('listaPecas');
  alvo.innerHTML = '';
  const ps = painel.dados.pecas;
  if (!ps.length) {
    alvo.innerHTML = '<div class="subtitulo">Nenhuma peça gerada ainda.</div>';
    return;
  }
  for (const p of ps) {
    const d = document.createElement('div');
    d.className = 'demanda';
    d.innerHTML =
      `<div class="quando">#${p.id}</div>` +
      `<div class="oque">${escaparTexto(p.cliente)}<small>${escaparTexto(p.modelo)} · ${escaparTexto(p.status)}${p.entrega ? ' · ' + escaparTexto(p.entrega) : ''}</small></div>`;

    // 🔴 Clicar tem que levar a algum lugar. Antes não abria nada — a lista era
    // um enfeite. Peça que foi para o Drive tem dois destinos possíveis (a pasta
    // e a tarefa), então quem clica escolhe; peça só gerada abre o arquivo.
    const destinos = [];
    if (p.drive_url) destinos.push(['📁 Abrir no Drive', () => window.gerador.abrirLink(p.drive_url)]);
    if (p.clickup_task_id) {
      destinos.push([
        '↗ Abrir a tarefa no ClickUp',
        () => window.gerador.abrirLink(`https://app.clickup.com/t/${p.clickup_task_id}`),
      ]);
    }
    if (p.arquivo_path) destinos.push(['🖼 Abrir a imagem', () => window.gerador.abrirNoSistema(p.arquivo_path)]);
    // Alteração (29/09/2026, pergunta dele: "quando tem alteração em alguma peça criada, temos
    // alguma ação para fazer esses ajustes?"): reabre a peça como estava, para gerar de novo.
    if (p.tem_estado) destinos.unshift(['✏️ Ajustar (alteração)', () => void ajustarPeca(p.id)]);

    if (!destinos.length) {
      d.title = 'esta peça não tem arquivo nem link';
    } else {
      d.style.cursor = 'pointer';
      d.title = destinos.map(([t]) => t).join(' · ');
      d.onclick = () => {
        // Um destino só: abre direto, sem perguntar o obvio.
        if (destinos.length === 1) return void destinos[0][1]();
        // Os botões aparecem na própria linha, e não numa folha: a decisão é
        // pequena e tirar a tela do lugar para isso custa mais que resolve.
        if (d.querySelector('.destinos')) return;
        const caixa = document.createElement('div');
        caixa.className = 'destinos linha solta';
        caixa.style.cssText = 'margin-top:8px;flex-wrap:wrap';
        for (const [texto, acao] of destinos) {
          const b = document.createElement('button');
          b.textContent = texto;
          b.style.cssText = 'font-size:11px;padding:6px 10px';
          b.onclick = (ev) => { ev.stopPropagation(); acao(); };
          caixa.appendChild(b);
        }
        d.querySelector('.oque').appendChild(caixa);
      };
    }

    alvo.appendChild(d);
  }
}

const ROTULO_TIPO = { capa: 'Capa', estatico: 'Estático', carrossel: 'Carrossel', story: 'Story', reels: 'Reels', outro: 'Outro' };

/**
 * A lista de demandas. "minhas" são TODAS as demandas dele nas 5 listas do /agenda — carrossel,
 * estático, capa (Story 1.5, pedido dele em 24/09/2026); "todas as capas" é a lista de capas de
 * todo o time, como era antes.
 */
async function buscarDemandas() {
  const alvo = $$('listaDemandas');
  // o ClickUp é do espaço principal (Epic 010, regra 4); os outros espaços leem as demandas do app-design (10.5)
  const espaco = espacoAberto();
  const doDesign = espaco !== 'principal';
  $$('btTodasDemandas').classList.toggle('escondido', doDesign);
  if (doDesign) {
    const e = (painel.dados?.espacos || []).find((x) => x.slug === espaco);
    if (!e?.demandas?.pasta) {
      painel.demandas = [];
      painel.vistas = [];
      alvo.innerHTML = '<div class="subtitulo">O ClickUp está ligado só no espaço principal. Aqui as demandas vêm do app-design: cole a pasta das demandas em "Editar espaços" (no alto, no nome do espaço).</div>';
      return;
    }
    painel.minhas = true;
  }
  alvo.innerHTML = `<div class="subtitulo">buscando ${doDesign ? 'as demandas do app-design' : 'no ClickUp'}…</div>`;

  let lista;
  // o "hoje" do "até sexta" vem do núcleo (fuso da Bahia, GERADOR_HOJE), a cada busca: virar o dia não
  // deixa o filtro preso em ontem
  window.gerador.hoje().then((h) => { painel.hoje = h; }).catch(() => {});
  try {
    if (painel.minhas) {
      // "atualizar" busca de novo no ClickUp; as outras recargas usam o que o núcleo guardou.
      const r = await window.gerador.minhasDemandas({ forcar: painel.forcarDemandas, espaco: doDesign ? espaco : null });
      lista = r.demandas;
      painel.avisosDemandas = r.avisos || [];
      painel.forcarDemandas = false;
    } else {
      lista = (await window.gerador.capasAbertas({ minhas: false })).capas
        .map((c) => ({ ...c, tipo: 'capa', temModelo: true }));
    }
  } catch (e) {
    alvo.innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
    return;
  }
  // trocou de espaço enquanto o ClickUp respondia: a lista é do espaço principal, não entra no outro
  if (espacoAberto() !== espaco) return;

  $$('btDemandasPainel').textContent = painel.minhas ? 'minhas ✓' : 'minhas';
  $$('btTodasDemandas').textContent = painel.minhas ? 'todas as capas' : 'todas as capas ✓';

  painel.demandas = lista;
  if (!painel.hoje) painel.hoje = await window.gerador.hoje().catch(() => null);
  // recarregou: o que sumiu da lista (fechada, passada a outra pessoa) sai da seleção
  if (painel.minhas) painel.selecionadas = lotePainel.manterPresentes(painel.selecionadas, lista);
  desenharDemandasDoPainel();
}

let filtroPainel = null;
function desenharDemandasDoPainel() {
  const alvo = $$('listaDemandas');
  const lista = painel.demandas || [];
  filtroPainel ||= filtroDeDemandas($$('filtroDemandasPainel'), 'painel', desenharDemandasDoPainel, { prontos: { hoje: () => painel.hoje } });
  const vistas = filtroPainel.aplicar(lista);
  painel.vistas = vistas;
  desenharLote();
  alvo.innerHTML = '';
  if (!lista.length) {
    alvo.innerHTML = espacoAberto() !== 'principal'
      ? `<div class="subtitulo">Nenhuma demanda aberta na pasta do app-design.</div>${avisosDoDesign()}`
      : painel.minhas
      ? '<div class="subtitulo">Nenhuma demanda aberta no seu nome. Veja <b>todas as capas</b>.</div>'
      : '<div class="subtitulo">Nenhuma capa aberta no ClickUp.</div>';
    return;
  }
  if (!vistas.length) { alvo.innerHTML = filtroPainel.vazio(); return; }

  for (const c of vistas) {
    // O casamento do cliente vem do núcleo (exige o prenome): o `includes` do sobrenome que havia
    // aqui casaria o Dr. Exemplo com a Dra. Segunda (Story 1.3, 23/09/2026).
    const dono = c.slug ? painel.dados.clientes.find((x) => x.slug === c.slug) : null;
    // Por que não dá opção, dito na linha — botão que não faz nada vira "está quebrado".
    const motivo = !dono
      ? 'cliente não cadastrado aqui'
      : !c.temModelo
        ? `sem modelo de ${(ROTULO_TIPO[c.tipo] || c.tipo).toLowerCase()} no gerador`
        : '';
    const d = document.createElement('div');
    d.className = 'demanda' + (c.bloqueada ? ' bloqueada' : '');
    d.innerHTML =
      // DD/MM: "10-05" lia como 10 de maio sendo 5 de outubro (achado em 24/09/2026).
      `<div class="quando">${c.dataPostagem ? `${c.dataPostagem.slice(8, 10)}/${c.dataPostagem.slice(5, 7)}` : '—'}</div>` +
      `<div class="oque"><span class="tipo t-${escaparTexto(c.tipo)}">${escaparTexto(ROTULO_TIPO[c.tipo] || c.tipo)}</span>${escaparTexto(c.cliente || c.nome)}` +
      `<small>${escaparTexto(c.titulo ? `“${c.titulo.slice(0, 66)}”` : c.status)}` +
      `${c.bloqueada ? ` · ${escaparTexto(c.status)}` : ''}${motivo ? ` · ${escaparTexto(motivo)}` : ''}</small></div>`;
    // Com modelo, a linha abre o estúdio como sempre; sem, abre a tarefa no ClickUp.
    d.onclick = () => abrirDemandaDaLista(c);
    // A caixa do lote (9.2b), só nas "minhas": marca sem abrir o estúdio. Demanda que o app não monta
    // também pode ser marcada — a fila a devolve como "precisa de você", com o motivo.
    // o lote é do espaço principal (lê e avisa o ClickUp): fora dela, sem a caixa
    if (painel.minhas && espacoAberto() === 'principal') {
      const caixa = document.createElement('input');
      caixa.type = 'checkbox';
      caixa.className = 'marcar-lote';
      caixa.dataset.tarefa = c.id;
      caixa.title = 'Marcar para preparar no lote';
      caixa.checked = painel.selecionadas.has(String(c.id));
      caixa.onclick = (e) => {
        e.stopPropagation();
        const r = lotePainel.marcar(painel.selecionadas, c.id);
        painel.selecionadas = r.selecionadas;
        caixa.checked = painel.selecionadas.has(String(c.id));
        painel.loteRecado = r.frase || '';
        desenharLote();
      };
      d.prepend(caixa);
    }
    if (dono && c.temModelo) {
      const b = document.createElement('button');
      b.textContent = 'Opções';
      b.className = 'principal';
      b.title = 'A peça pronta em cada modelo, com o texto e a foto desta demanda';
      b.style.cssText = 'flex:none;font-size:11px;padding:6px 12px';
      b.onclick = (e) => {
        e.stopPropagation();
        abrirFolhaOpcoes({ slug: dono.slug, nome: dono.nome, tarefa: c.id, titulo: c.titulo, tipo: c.tipo });
      };
      d.appendChild(b);
    }
    alvo.appendChild(d);
  }
  if (espacoAberto() !== 'principal') alvo.insertAdjacentHTML('beforeend', avisosDoDesign());
}

/** A regra da linha, a mesma para a lista e para o lote: estúdio se há cliente e modelo; senão, o ClickUp. */
/** O arquivo do app-design que não deu para ler aparece na lista, com o porquê (não some calado). */
function avisosDoDesign() {
  const a = painel.avisosDemandas || [];
  return a.length ? `<div class="aviso">${a.length} arquivo(s) da pasta não foram lidos: ${a.map(escaparTexto).join(' · ')}</div>` : '';
}

function abrirDemandaDaLista(c) {
  const dono = c.slug ? painel.dados.clientes.find((x) => x.slug === c.slug) : null;
  if (dono && c.temModelo) return abrirEstudio(dono.slug, null, c.id);
  // a do app-design não tem página para abrir: a linha já diz o motivo (cliente ou modelo faltando)
  return c.url ? window.gerador.abrirLink(c.url) : null;
}

// ── O lote no painel (Story 9.2b, Epic 009, 20/10/2026) ─────────────────────────────────────
// Marcar (até 20), "Preparar N", a barra, o resultado de cada demanda, Cancelar e a pergunta do lote
// que ficou pela metade. A fila é a da 9.2a (processo filho); aqui só se desenha o que o evento `lote`
// traz — nada recalculado na tela (as frases moram em core/lote-painel.js, a mesma do aviso do sistema).

/** O que a lista do painel sabe da demanda do lote (o lote só tem o nome depois de puxar). */
// corta com reticências (QA 9.2b: "…quebra n”" cortava no meio da palavra, sem sinal de corte)
const encurtar = (t, n) => (String(t).length > n ? `${String(t).slice(0, n - 1).trimEnd()}…` : String(t));
const demandaDaLista = (tarefa) => (painel.demandas || []).find((c) => String(c.id) === String(tarefa)) || null;
// "Dr. Ivo Fila · “O que muda…”": só o cliente não diz qual das demandas dele está no meio
const nomeNoLote = (tarefa) => {
  const c = demandaDaLista(tarefa);
  if (!c) return null;
  const titulo = c.titulo || (c.quadros || []).find(Boolean);
  return `${c.cliente || c.nome}${titulo ? ` · “${encurtar(titulo, 40)}”` : ''}`;
};

/** Mostrar a caixa do lote? Rodando, parado no meio, ou terminado e ainda não fechado por ele. */
function loteVisivel() {
  const l = painel.lote?.lote;
  if (!l) return false;
  if (painel.lote.rodando || l.estado === 'preparando' || l.estado === 'interrompido') return true;
  return localStorage.getItem('loteDispensado') !== l.id;
}

function desenharLote() {
  const alvo = $$('lotePainel');
  if (!alvo) return;
  const e = painel.lote;
  const l = e?.lote || null;
  const rodando = !!e?.rodando;
  const n = painel.selecionadas.size;
  alvo.innerHTML = '';
  const marcando = painel.minhas && !!(painel.demandas || []).length;
  alvo.classList.toggle('escondido', !marcando && !painel.loteRecado && !loteVisivel());

  if (marcando) {
    const acoes = document.createElement('div');
    acoes.className = 'lote-acoes';
    acoes.innerHTML =
      `<span class="contador" id="loteContador">${n} de ${lotePainel.LIMITE}</span>` +
      '<button id="btLoteFiltradas" title="Marca as primeiras 20 da lista como está filtrada agora">Selecionar as filtradas</button>' +
      `<button id="btLoteLimpar"${n ? '' : ' disabled'}>Limpar</button>` +
      `<button id="btLotePreparar" class="principal"${n && !rodando ? '' : ' disabled'} title="${rodando ? 'já tem um lote preparando — espere ou cancele' : 'Prepara uma de cada vez, em segundo plano: você segue no estúdio'}">Preparar${n ? ` ${n}` : ''}</button>`;
    alvo.append(acoes);
    acoes.querySelector('#btLoteFiltradas').onclick = () => {
      const r = lotePainel.selecionarFiltradas(painel.vistas || []);
      painel.selecionadas = r.selecionadas;
      painel.loteRecado = r.deFora ? `${r.deFora} ficaram de fora — o lote aceita até ${lotePainel.LIMITE} demandas` : '';
      desenharDemandasDoPainel();
    };
    acoes.querySelector('#btLoteLimpar').onclick = () => {
      painel.selecionadas = new Set();
      painel.loteRecado = '';
      desenharDemandasDoPainel();
    };
    acoes.querySelector('#btLotePreparar').onclick = () => void prepararMarcadas();
  }
  if (painel.loteRecado) {
    const r = document.createElement('div');
    r.className = 'aviso atencao lote-recado';
    r.id = 'loteRecado';
    r.textContent = painel.loteRecado;
    alvo.append(r);
  }
  if (!loteVisivel()) return;

  const caixa = document.createElement('div');
  caixa.className = 'lote-caixa';
  caixa.id = 'loteCaixa';
  const c = lotePainel.contagem(l);
  // o filho pode estar ENVIANDO (9.4b): aí o preparo já terminou — a barra do envio é a do bloco abaixo
  const enviando = rodando && e.modo === 'enviar';
  const parado = !rodando && l.estado !== 'preparando';
  let texto = lotePainel.progresso(l, nomeNoLote);
  if (rodando && painel.cancelando === l.id) texto += ' · cancelando: para depois da demanda em curso';
  caixa.innerHTML =
    `<div class="lote-topo"><b id="loteProgresso">${escaparTexto(texto)}</b></div>` +
    (enviando ? '' : `<div class="lote-barra"><i style="width:${c.total ? Math.round((100 * c.feitas) / c.total) : 0}%"></i></div>`);
  const topo = caixa.querySelector('.lote-topo');
  if (rodando) {
    const b = document.createElement('button');
    b.id = 'btLoteCancelar';
    b.textContent = 'Cancelar';
    b.disabled = painel.cancelando === l.id;
    b.onclick = () => void cancelarLote();
    topo.append(b);
  } else if (parado && l.estado !== 'interrompido' && l.envio?.estado !== 'interrompido') {
    const b = document.createElement('button');
    b.id = 'btLoteFechar';
    b.textContent = 'Fechar';
    b.title = 'Some daqui; as prontas continuam no estúdio';
    b.onclick = () => { localStorage.setItem('loteDispensado', l.id); desenharLote(); };
    topo.append(b);
  }
  // "Revisar N" (Story 9.3b, AC 2): N = prontas e com aviso. Preparando, desligado — a trava do núcleo
  // (9.3a, AC 7) recusaria de qualquer jeito, e o botão diz por quê
  const nRev = loteRevisaoPainel.revisaveis(l);
  if (loteRevisaoPainel.fila(l).length) {
    // enviando, a revisão abre para ver (as decisões ficam trancadas, 9.4b AC 6)
    const preparando = (rodando && !enviando) || l.estado === 'preparando';
    const b = document.createElement('button');
    b.id = 'btLoteRevisar';
    b.className = 'principal';
    b.textContent = preparando ? `Revisar ${nRev} · espere a fila terminar` : `Revisar ${nRev}`;
    b.title = preparando ? 'espere a fila terminar' : 'Uma peça por vez: A aprova, E ajusta no estúdio, R refaz';
    b.disabled = preparando;
    b.onclick = () => void revisaoLote.abrir(l.id);
    topo.insertBefore(b, topo.querySelector('button'));
    // "Enviar N aprovadas" (Story 9.4b, AC 2): abre a conferência final; desligado diz por quê
    const env = document.createElement('button');
    env.id = 'btLoteEnviar';
    envioLote.prepararBotao(env, l);
    topo.insertBefore(env, b.nextSibling);
  }
  // a pergunta do lote que ficou pela metade — nunca retoma sozinho (AC 9; resposta provisória 1)
  if (!rodando && l.estado === 'interrompido') {
    const p = document.createElement('div');
    p.className = 'aviso atencao lote-pergunta';
    p.id = 'lotePergunta';
    p.innerHTML = `<span>${escaparTexto(lotePainel.perguntaDeRetomar(l))}</span>` +
      '<button id="btLoteContinuar" class="principal">Continuar</button><button id="btLoteDescartar">Descartar</button>';
    p.querySelector('#btLoteContinuar').onclick = () => void mexerNoLote(() => window.gerador.loteContinuar(l.id));
    p.querySelector('#btLoteDescartar').onclick = () => void mexerNoLote(() => window.gerador.loteDescartar(l.id));
    caixa.append(p);
  }
  // o envio (9.4b): o progresso, a pergunta do que parou no meio, ou o relatório do último envio
  envioLote.desenharBloco(caixa, l);
  const itens = document.createElement('div');
  itens.className = 'lote-itens';
  for (const d of l.demandas || []) {
    const daLista = demandaDaLista(d.tarefa);
    const linha = document.createElement('div');
    linha.className = `lote-item s-${String(d.situacao).replace(/\s+/g, '-')}`;
    linha.dataset.tarefa = d.tarefa;
    const detalhe = d.situacao === 'precisa' ? d.motivo : d.situacao === 'aviso' ? (d.avisos || []).join(' · ') : '';
    const tempo = lotePainel.tempoLegivel(d.tempos?.total);
    linha.innerHTML =
      `<span class="selo">${lotePainel.SELO[d.situacao] || escaparTexto(d.situacao)}</span>` +
      `<span class="quem">${escaparTexto((daLista ? daLista.cliente || daLista.nome : d.nome) || d.tarefa)}` +
      `${daLista?.titulo ? `<small>“${escaparTexto(encurtar(daLista.titulo, 60))}”</small>` : ''}` +
      `${detalhe ? `<small class="motivo">${escaparTexto(detalhe)}</small>` : ''}</span>` +
      `<span class="tempo">${tempo}</span>`;
    // pronta abre no estúdio (a 9.1b a abre sem perguntar); o resto segue a regra da lista de hoje
    if (daLista) linha.onclick = () => abrirDemandaDaLista(daLista);
    else linha.classList.add('sem-link');
    itens.append(linha);
  }
  caixa.append(itens);
  alvo.append(caixa);
}

/** O chip no topo, no painel e no estúdio, enquanto houver lote preparando ("lote 3/12") ou enviando ("envio 3/12", 9.4b). */
function desenharChipLote() {
  const l = painel.lote?.lote;
  const vivo = !!(painel.lote?.rodando && l);
  const enviando = vivo && painel.lote.modo === 'enviar';
  const c = lotePainel.contagem(l);
  for (const id of ['chipLote', 'chipLoteEstudio']) {
    const chip = $$(id);
    if (!chip) continue;
    chip.classList.toggle('escondido', !vivo);
    if (!vivo) continue;
    chip.textContent = enviando ? loteEnvioPainel.chip(l) : `lote ${c.feitas}/${c.total}${l.aguardando ? ' · esperando' : ''}`;
    chip.title = `${enviando ? loteEnvioPainel.barra(l, nomeNoLote) : lotePainel.progresso(l, nomeNoLote)} — clique para ver no painel`;
  }
}

/** O chip ou o aviso do sistema: de volta ao painel, com a caixa do lote à vista. */
function irAoPainelDoLote() {
  if ($$('painel').classList.contains('escondido')) voltarAoPainel();
  $$('lotePainel')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function receberLote(e) {
  painel.lote = e || null;
  if (!e?.rodando) painel.cancelando = null;
  desenharLote();
  desenharChipLote();
  if (typeof revisaoLote !== 'undefined') revisaoLote.aoReceberLote(e);
}

async function prepararMarcadas() {
  const tarefas = lotePainel.naOrdemDaLista(painel.selecionadas, painel.demandas);
  if (!tarefas.length) return;
  const b = $$('btLotePreparar');
  if (b) { b.disabled = true; b.textContent = 'conferindo o ClickUp…'; }
  try {
    const e = await window.gerador.loteIniciar({ tarefas });
    painel.selecionadas = new Set();
    painel.loteRecado = '';
    localStorage.removeItem('loteDispensado');
    receberLote(e);
  } catch (erro) {
    // as recusas da 9.2a (um lote por vez; sem rede; token recusado) viram frase — nenhum lote criado
    painel.loteRecado = erro.message;
  }
  desenharDemandasDoPainel();
}

async function cancelarLote() {
  painel.cancelando = painel.lote?.lote?.id || null;
  desenharLote();
  if (typeof revisaoLote !== 'undefined') revisaoLote.redesenharEnvio();
  try {
    await window.gerador.loteCancelar();
  } catch (erro) {
    painel.cancelando = null;
    painel.loteRecado = erro.message;
    desenharLote();
  }
}

/** Continuar e Descartar: a resposta já é o estado novo; erro vira frase. */
async function mexerNoLote(fn) {
  try {
    receberLote(await fn());
    painel.loteRecado = '';
  } catch (erro) {
    painel.loteRecado = erro.message;
  }
  desenharLote();
}

window.gerador.aoLote(receberLote);
window.gerador.aoIrAoPainelDoLote?.(irAoPainelDoLote);
for (const id of ['chipLote', 'chipLoteEstudio']) if ($$(id)) $$(id).onclick = irAoPainelDoLote;

// O editor de modelo mora em editor.js (26/09/2026).

/** Uma folha curta de aviso, com um botão de ação opcional. */
function avisoEmFolha(html, rotuloAcao) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.innerHTML = `<div class="caixa"><div class="subtitulo" style="font-size:13px">${html}</div>
    <div class="rodape"><button id="avFechar">Fechar</button>${rotuloAcao ? `<button class="principal" id="avAcao">${rotuloAcao}</button>` : ''}</div></div>`;
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.querySelector('#avFechar').onclick = fechar;
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  return { fechar, acao: folha.querySelector('#avAcao') };
}

// ------------------------------------------------------------- apagar modelo

/**
 * Apagar e lixeira (25/09/2026, pedido dele: "uma aba ou uma opção de apagar modelos, mesmo os
 * antigos e os novos"). Apagar leva à lixeira, não some: modelo calibrado no Figma dá trabalho
 * para refazer, e o clique errado tem que ter volta. As peças já feitas ficam no histórico.
 */
async function abrirFolhaApagar(m) {
  const pecas = await window.gerador.pecasDoModelo(m.codigo).catch(() => null);
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.innerHTML = `
    <h3>Apagar ${escaparTexto(m.nome)}?</h3>
    <div class="subtitulo">Ele sai da grade e vai para a <b>lixeira</b>, de onde volta com um clique.${
      pecas ? ` As ${pecas} peça(s) já feitas com ele continuam no histórico.` : ''
    }</div>
    <div id="apAviso"></div>
    <div class="rodape">
      <button id="apFechar">Cancelar</button>
      <button class="principal perigo" id="apApagar">Apagar</button>
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#apFechar').onclick = fechar;
  caixa.querySelector('#apApagar').onclick = async () => {
    try {
      await window.gerador.apagarModelo(m.codigo);
      fechar();
      await carregarPainel();
    } catch (e) {
      caixa.querySelector('#apAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
    }
  };
}

/** O botão da lixeira mostra quantos há; vazia, ele some. */
async function desenharBotaoLixeira() {
  const lista = await window.gerador.lixeiraModelos().catch(() => []);
  $$('btLixeira').textContent = `lixeira · ${lista.length}`;
  $$('btLixeira').classList.toggle('escondido', !lista.length);
  return lista;
}

async function abrirFolhaLixeira() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  const desenhar = async () => {
    const lista = await window.gerador.lixeiraModelos();
    caixa.innerHTML = `
      <h3>Lixeira de modelos</h3>
      <div class="subtitulo">Apagados pela grade. Restaurar põe o modelo de volta como estava.</div>
      <div id="lxLista"></div>
      <div id="lxAviso"></div>
      <div class="rodape"><button id="lxFechar">Fechar</button></div>`;
    caixa.querySelector('#lxFechar').onclick = fechar;
    const alvo = caixa.querySelector('#lxLista');
    if (!lista.length) alvo.innerHTML = '<div class="subtitulo">A lixeira está vazia.</div>';
    for (const item of lista) {
      const linha = document.createElement('div');
      linha.className = 'linha-lixeira';
      linha.dataset.codigo = item.codigo;
      linha.innerHTML = `<div><b></b><div class="miudo"></div></div>`;
      linha.querySelector('b').textContent = item.nome;
      linha.querySelector('.miudo').textContent = `${item.codigo} · apagado em ${item.apagado_em.slice(8, 10)}/${item.apagado_em.slice(5, 7)}`;
      const volta = document.createElement('button');
      volta.textContent = 'restaurar';
      volta.onclick = async () => {
        try {
          await window.gerador.restaurarModelo(item.codigo);
          await carregarPainel();
          await desenhar();
        } catch (e) {
          caixa.querySelector('#lxAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
        }
      };
      linha.appendChild(volta);
      alvo.appendChild(linha);
    }
  };
  await desenhar();
}

$$('btLixeira').onclick = () => void abrirFolhaLixeira();

/**
 * Modelo do zero (pacote "área de trabalho", 26/09/2026). Pedido dele: "criar um modelo do zero".
 * Escolhe o formato, dá o nome, e o editor abre na tela em branco — títulos, textos, formas,
 * logo e card entram por ele.
 */
function abrirFolhaDoZero() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.innerHTML = `
    <h3>Modelo do zero</h3>
    <div class="subtitulo">Uma tela em branco com o fundo e a foto do cliente. O resto você monta no editor.</div>
    <label>Formato</label>
    <div class="linha solta" id="zeroFormatos">
      <button data-tipo="capa" class="principal">Capa de Reels · 1080×1920</button>
      <button data-tipo="estatico">Estático · 1080×1350</button>
      <button data-tipo="carrossel">Carrossel · 1080×1350</button>
    </div>
    <label for="zeroNome">Nome</label>
    <input type="text" id="zeroNome" value="Meu modelo" />
    <div id="zeroAviso"></div>
    <div class="rodape">
      <button id="zeroFechar">Cancelar</button>
      <button class="principal" id="zeroCriar">Criar e abrir o editor</button>
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  let tipo = 'capa';
  for (const b of caixa.querySelectorAll('[data-tipo]')) {
    b.onclick = () => {
      tipo = b.dataset.tipo;
      for (const o of caixa.querySelectorAll('[data-tipo]')) o.classList.toggle('principal', o === b);
    };
  }
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#zeroFechar').onclick = fechar;
  caixa.querySelector('#zeroCriar').onclick = async () => {
    try {
      const novo = await window.gerador.criarDoZero({ tipo, nome: caixa.querySelector('#zeroNome').value });
      fechar();
      painel.recemCriado = novo.codigo;
      await carregarPainel();
      const m = painel.dados.modelos.find((x) => x.codigo === novo.codigo);
      if (m) await abrirEditorModelo(m);
    } catch (e) {
      caixa.querySelector('#zeroAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
    }
  };
}
/** A folha de renomear um modelo: o nome atual já escrito, Enter salva, Esc fecha. */
function abrirFolhaRenomear(m) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.innerHTML = `
    <h3>Renomear modelo</h3>
    <div class="subtitulo">${m.codigo} · o nome muda na grade, no estúdio e nas opções — o desenho continua o mesmo.</div>
    <label for="renNome">Nome</label>
    <input type="text" id="renNome" maxlength="80" />
    <div id="renAviso"></div>
    <div class="rodape">
      <button id="renFechar">Cancelar</button>
      <button class="principal" id="renSalvar">Salvar nome</button>
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const campo = caixa.querySelector('#renNome');
  campo.value = m.nome;
  campo.select();
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#renFechar').onclick = fechar;
  const salvar = async () => {
    try {
      const r = await window.gerador.renomearModelo({ codigo: m.codigo, nome: campo.value });
      fechar();
      painel.recemCriado = r.codigo;
      await carregarPainel();
    } catch (e) {
      caixa.querySelector('#renAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
    }
  };
  caixa.querySelector('#renSalvar').onclick = salvar;
  campo.onkeydown = (e) => { if (e.key === 'Enter') void salvar(); if (e.key === 'Escape') fechar(); };
  campo.focus();
}

$$('btDoZero').onclick = () => abrirFolhaDoZero();

/**
 * Modelo a partir do Figma (28/09/2026): cola o link do frame, o app lê as camadas e sugere o papel
 * de cada uma (foto do cliente, logo, título, texto de apoio, forma, imagem fixa, ignorar) — ele
 * confirma ou troca, e o modelo nasce já no editor.
 */
const NOME_DO_PAPEL = { foto: 'Foto do cliente', logo: 'Logo do cliente', titulo: 'Título (copy)', apoio: 'Texto de apoio (copy)', arroba: '@ do cliente', card: 'Card do cliente (foto de perfil, nome e @)', forma: 'Forma (cor e degradê editáveis)', arte: 'Imagem fixa (como está no Figma)', ignorar: 'Não trazer' };
const ICONE_DO_TIPO = { texto: 'T', imagem: '▣', forma: '■', linha: '—', traco: '—', perfil: '☺', objeto: '✦' };
function abrirFolhaDoFigma() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa larga';
  caixa.innerHTML = `
    <h3>Modelo do Figma</h3>
    <div class="subtitulo">Cole o link do frame (no Figma: selecione o frame → botão direito → Copiar link). Cada camada vira um elemento que você ajusta no editor; cores e fontes viram as da marca de cada cliente.</div>
    <label for="figLink">Link do frame</label>
    <div class="linha solta"><input type="text" id="figLink" placeholder="https://www.figma.com/design/…?node-id=…" style="flex:1" /><button id="figLer" class="principal">Ler</button></div>
    <div id="figAviso"></div>
    <div id="figResultado"></div>
    <div class="rodape">
      <button id="figFechar">Cancelar</button>
      <button class="principal" id="figCriar" disabled>Criar e abrir o editor</button>
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const $f = (s) => caixa.querySelector(s);
  const aviso = (texto, tipo = 'erro') => { $f('#figAviso').innerHTML = texto ? `<div class="aviso ${tipo}">${texto}</div>` : ''; };
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  $f('#figFechar').onclick = fechar;
  let lido = null;
  $f('#figLer').onclick = async () => {
    const url = $f('#figLink').value.trim();
    if (!url) return aviso('Cole o link do frame primeiro.', 'atencao');
    aviso('Lendo o frame no Figma…', 'atencao');
    $f('#figCriar').disabled = true;
    try {
      lido = await window.gerador.figmaLer(url);
    } catch (e) {
      lido = null;
      $f('#figResultado').innerHTML = '';
      return aviso(escaparTexto(e.message));
    }
    aviso('');
    const tipos = [['capa', 'Capa de Reels · 1080×1920'], ['estatico', 'Estático · 1080×1350'], ['carrossel', 'Carrossel · 1080×1350']];
    $f('#figResultado').innerHTML = `
      <label>Frame</label>
      <div class="subtitulo"><b>${escaparTexto(lido.nome)}</b> · ${lido.largura}×${lido.altura} no Figma</div>
      <label>Formato</label>
      <div class="linha solta" id="figFormatos">${tipos.map(([t, r]) => `<button data-tipo="${t}" class="${t === lido.tipo ? 'principal' : ''}">${r}</button>`).join('')}</div>
      <label>Fontes <span class="subtitulo">— no Figma: ${escaparTexto((lido.familias || []).join(', ') || 'nenhum texto')}</span></label>
      <div class="linha solta" id="figFontes">
        <button data-fontes="cliente" class="principal" title="Cada cliente sai com a fonte da marca dele">As do cliente</button>
        <button data-fontes="fixas" title="Todo cliente sai com a fonte fixa que você escolher">Fixas</button>
      </div>
      <div id="figTrocas" class="escondido"></div>
      <label>Cores</label>
      <div class="linha solta" id="figCores">
        <button data-cores="cliente" class="principal" title="Cada cor vira a da marca do cliente, com a mesma função">As do cliente</button>
        <button data-cores="fixas" title="Todo cliente sai com as cores deste arquivo do Figma">Fixas do Figma</button>
      </div>
      <label for="figNome">Nome do modelo</label>
      <input type="text" id="figNome" value="${escaparTexto(lido.nome)}" />
      <label>Camadas — o que cada uma vira <span class="subtitulo">(o sistema sugeriu; troque o que errou)</span></label>
      ${lido.posicoes ? `<label>Estrutura do carrossel (${lido.cards} cards no Figma)</label>
      <div class="linha solta" id="figEstrutura">
        <button data-estrutura="sequencia" class="principal" title="Cada card do Figma vira o layout dele, na mesma ordem — o carrossel sai igual ao do Figma">Cada card com o layout dele</button>
        <button data-estrutura="posicoes" title="Só três layouts: capa (1º), corpo (o que mais se repete no meio) e final (último)">Capa, corpo e final</button>
      </div>
      <div class="subtitulo" id="figEstruturaDica"></div>` : ''}
      <div class="fig-camadas" id="figCamadas"></div>`;
    // card a card é o padrão (15/10/2026): o modelo replica o carrossel do Figma como está
    lido.estrutura = 'sequencia';
    const ROTULO = (g) => (lido.estrutura === 'sequencia' ? `Card ${g.numero}${g.posicao === 'miolo' ? ' (e os do meio, se o carrossel tiver mais cards)' : g.numero === lido.cards ? ' (o último)' : ''}` : { capa: 'Capa', miolo: 'Corpo (os do meio)', final: 'Final', 'so-texto': 'Só texto (card sem foto)' }[g.posicao]);
    const desenharCamadasDoFigma = () => {
      const grupos = lido.posicoes ? (lido.estrutura === 'sequencia' ? lido.sequencia : lido.posicoes) : [{ camadas: lido.camadas }];
      const dica = $f('#figEstruturaDica');
      if (dica) dica.innerHTML = lido.estrutura === 'sequencia'
        ? `Os ${lido.cards} cards viram ${lido.cards} layouts, na ordem. Com mais cards no carrossel, os do meio se repetem; o último card usa sempre o último layout.`
        : `Só 3 layouts: o 1º é a <b>capa</b>, o que mais se repete no meio vale para <b>os do meio</b>, o último é o <b>final</b>.${lido.meioVaria ? ' <b>Atenção:</b> os cards do meio deste Figma são diferentes entre si — com esta opção, alguns layouts se perdem.' : ''}`;
      $f('#figCamadas').innerHTML = grupos.map((grupo) => `
        ${grupo.posicao ? `<div class="fig-posicao">${ROTULO(grupo)} <span class="subtitulo">· ${grupo.card}</span></div>` : ''}
        ${grupo.camadas.map((c) => `
        <div class="linha solta fig-camada">
          <span class="chip" title="${c.tipo}">${ICONE_DO_TIPO[c.tipo] || '•'}</span>
          <span class="fig-nome" title="${escaparTexto(c.nome)}">${escaparTexto(c.nome)}${c.texto ? ` <span class="subtitulo">— “${escaparTexto(c.texto)}”</span>` : ''}</span>
          <select data-camada="${escaparTexto(c.id)}">${c.papeis.map((p) => `<option value="${p}" ${p === c.papel ? 'selected' : ''}>${NOME_DO_PAPEL[p]}</option>`).join('')}</select>
        </div>`).join('')}`).join('');
    };
    desenharCamadasDoFigma();
    for (const b of caixa.querySelectorAll('#figEstrutura [data-estrutura]')) {
      b.onclick = () => {
        lido.estrutura = b.dataset.estrutura;
        for (const o of caixa.querySelectorAll('#figEstrutura [data-estrutura]')) o.classList.toggle('principal', o === b);
        desenharCamadasDoFigma();
      };
    }
    lido.tipoEscolhido = lido.tipo;
    // Fontes (29/09/2026, pedido dele: "a opção de colocar uma fonte fixa ou usar as fontes do
    // cliente"): "as do cliente" é o de sempre; "fixas" guarda a família do Figma em cada texto.
    lido.fontes = 'cliente';
    for (const b of caixa.querySelectorAll('#figFontes [data-fontes]')) {
      b.onclick = () => {
        lido.fontes = b.dataset.fontes;
        for (const o of caixa.querySelectorAll('#figFontes [data-fontes]')) o.classList.toggle('principal', o === b);
        void desenharTrocas();
      };
    }
    // Cores (29/09/2026): "as do cliente" é o de sempre; "fixas" guarda o #hex do Figma
    lido.cores = 'cliente';
    for (const b of caixa.querySelectorAll('#figCores [data-cores]')) {
      b.onclick = () => {
        lido.cores = b.dataset.cores;
        for (const o of caixa.querySelectorAll('#figCores [data-cores]')) o.classList.toggle('principal', o === b);
      };
    }
    // Com "fixas", qual fonte vai no lugar de cada uma do Figma (29/09/2026, "tem que deixar
    // escolher qual fonte vai ser usada"): a própria do Figma, uma que o app já tem, ou qualquer
    // família do Google Fonts digitada (baixada na criação).
    const desenharTrocas = async () => {
      const alvoT = $f('#figTrocas');
      alvoT.classList.toggle('escondido', lido.fontes !== 'fixas');
      if (lido.fontes !== 'fixas') return;
      const temos = await window.gerador.familiasDeFonte().catch(() => []);
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      alvoT.innerHTML = (lido.familias || []).map((f) => `
        <div class="linha solta fig-troca" data-de="${esc(f)}">
          <span class="subtitulo" style="min-width:120px">${esc(f)} →</span>
          <select data-troca>${[f, ...temos.filter((t) => t !== f)].map((t) => `<option value="${esc(t)}">${esc(t)}${t === f ? ' (a do Figma)' : ''}</option>`).join('')}<option value="__outra">outra do Google Fonts…</option></select>
          <input type="text" data-outra class="escondido" placeholder="nome no Google Fonts (ex.: Playfair Display)">
        </div>`).join('') || '<div class="subtitulo">O frame não tem texto.</div>';
      for (const linha of alvoT.querySelectorAll('.fig-troca')) {
        const sel = linha.querySelector('[data-troca]');
        sel.onchange = () => linha.querySelector('[data-outra]').classList.toggle('escondido', sel.value !== '__outra');
      }
    };
    for (const b of caixa.querySelectorAll('#figFormatos [data-tipo]')) {
      b.onclick = () => {
        lido.tipoEscolhido = b.dataset.tipo;
        for (const o of caixa.querySelectorAll('#figFormatos [data-tipo]')) o.classList.toggle('principal', o === b);
      };
    }
    $f('#figCriar').disabled = false;
  };
  $f('#figLink').onkeydown = (e) => { if (e.key === 'Enter') $f('#figLer').click(); };
  $f('#figCriar').onclick = async () => {
    if (!lido) return;
    const papeis = Object.fromEntries([...caixa.querySelectorAll('[data-camada]')].map((s) => [s.dataset.camada, s.value]));
    aviso('Criando o modelo — as imagens fixas vêm do Figma, pode levar alguns segundos…', 'atencao');
    $f('#figCriar').disabled = true;
    try {
      const trocas = Object.fromEntries([...caixa.querySelectorAll('.fig-troca')].map((l) => {
        const v = l.querySelector('[data-troca]').value;
        return [l.dataset.de, v === '__outra' ? l.querySelector('[data-outra]').value.trim() || l.dataset.de : v];
      }));
      const novo = await window.gerador.figmaCriar({ url: $f('#figLink').value.trim(), tipo: lido.tipoEscolhido, nome: $f('#figNome').value, papeis, fontes: lido.fontes, trocas, cores: lido.cores, estrutura: lido.estrutura });
      fechar();
      const pronto = async () => {
        // fonte fixa que não veio (fora do Google Fonts): diz qual e o que acontece até lá
        if (novo.avisos?.length) avisoEmFolha(`<b>Fontes fixas:</b><br>${novo.avisos.map((a) => a.replace(/</g, '&lt;')).join('<br>')}`);
        if (novo.conferencia?.erro) aviso(novo.conferencia.frase, 'atencao');
        painel.recemCriado = novo.codigo;
        await carregarPainel();
        const m = painel.dados.modelos.find((x) => x.codigo === novo.codigo);
        if (m) await abrirEditorModelo(m);
      };
      if (novo.barrado) return mostrarBarrado(novo, pronto);
      await pronto();
    } catch (e) {
      $f('#figCriar').disabled = false;
      aviso(escaparTexto(e.message));
    }
  };
  $f('#figLink').focus();
}
$$('btDoFigma').onclick = () => abrirFolhaDoFigma();

/**
 * A trava de fidelidade barrou o modelo (24/10/2026): ele difere do Figma acima do limite e NÃO ficou
 * pronto (está na lixeira). A folha mostra quanto, as áreas e o destaque (em magenta o que difere);
 * "Salvar assim mesmo" o devolve e segue como um cadastro normal.
 */
function mostrarBarrado(novo, pronto) {
  const c = novo.conferencia;
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const pct = (v) => `${String(v).replace('.', ',')}%`;
  const areas = c.regioes.map((g, i) => `área ${i + 1}: ${pct(g.diferenca)} dos pixels`).join(' · ');
  const f = avisoEmFolha(`<b>O modelo não ficou pronto:</b> ${esc(c.frase)}.<br>${areas ? `${esc(areas)}<br>` : ''}
    ${c.imagem ? `<img id="barradoDestaque" src="${c.imagem}" alt="Em magenta, o que difere do Figma" style="display:block;max-width:100%;max-height:52vh;margin:10px auto 4px;border-radius:6px">` : ''}
    <span class="sutil">Em magenta, o que difere do Figma; as caixas numeradas são as áreas.</span>`, 'Salvar assim mesmo');
  f.acao.onclick = async () => {
    f.acao.disabled = true;
    try {
      await window.gerador.figmaLiberar(novo.codigo);
      f.fechar();
      await pronto();
    } catch (e) {
      f.acao.disabled = false;
      aviso(escaparTexto(e.message));
    }
  };
}

// ── Ajustes: sincronia Mac ↔ PC e Google Drive (Epic 005, 26/09/2026) ─────────────────

/** O selo ao lado dos Ajustes: sincronizado há pouco, erro, ou desligado (some). */
let versaoNova = null;
function desenharSeloSync(c) {
  const selo = $$('seloSync');
  if (versaoNova) return; // o aviso da versão nova fica até ele reabrir o app
  if (!c?.ligada) { selo.classList.add('escondido'); return; }
  selo.classList.remove('escondido');
  if (c.erro) { selo.className = 'chip ruim'; selo.textContent = '⚠ sincronia'; selo.title = c.erro; return; }
  selo.className = 'chip bom';
  const quando = c.ultima ? new Date(c.ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ainda não';
  selo.textContent = `⇅ ${quando}`;
  selo.title = `Sincronizado com o outro computador às ${quando}`;
}

/**
 * Chegou coisa do outro computador: o painel se redesenha (clientes, modelos, peças). No estúdio
 * ou no editor aberto, não mexe — só o selo; a próxima volta ao painel já mostra.
 */
window.gerador.aoSincronizar((c) => {
  desenharSeloSync(c);
  const noPainel = !document.querySelector('.folha') && !$$('painel')?.classList.contains('escondido');
  if (c?.desceram && noPainel) void carregarPainel();
});
window.gerador.sincroniaEstado().then(desenharSeloSync).catch(() => {});

// No PC: chegou versão nova do app (core/versoes.js). Antes valia só na próxima abertura; agora o selo
// vira botão: "Reiniciar agora" (16/10/2026).
window.gerador.aoAtualizar?.((v) => {
  versaoNova = v?.versao || 'nova';
  const selo = $$('seloSync');
  selo.className = 'chip bom';
  selo.style.cursor = 'pointer';
  selo.textContent = '⬆ versão nova pronta — clique para reiniciar';
  selo.title = `Biel ${v?.versao || ''} baixado — clique para reiniciar já nele`;
  selo.onclick = () => void atualizarOApp();
});

/** "⟳ Atualizar o app": busca, baixa e reinicia já na versão nova (ver main.js, canal atualizar-agora). */
async function atualizarOApp() {
  const b = $$('btAtualizarApp');
  if (b) { b.disabled = true; b.textContent = '⟳ procurando versão nova…'; }
  try {
    const r = await window.gerador.atualizarAgora();
    if (r?.desligada) { if (b) b.textContent = 'atualização sozinha desligada: baixe a versão nova nas Releases do GitHub'; setTimeout(() => { if (b) { b.textContent = '⟳ Atualizar o app'; b.disabled = false; } }, 6000); return; }
    if (r?.emDia) { if (b) b.textContent = '✓ o app está em dia'; setTimeout(() => { if (b) { b.textContent = '⟳ Atualizar o app'; b.disabled = false; } }, 4000); return; }
    if (b) b.textContent = `⟳ reiniciando${r?.versao ? ` na ${r.versao}` : ''}…`;
  } catch (e) {
    if (b) { b.textContent = `⚠ não atualizou: ${e.message}`.slice(0, 120); b.disabled = false; setTimeout(() => { b.textContent = '⟳ Atualizar o app'; }, 8000); }
    console.error('[atualizar]', e.message);
  }
}
window.atualizarOApp = atualizarOApp;
if ($$('btAtualizarApp')) $$('btAtualizarApp').onclick = () => void atualizarOApp();
window.gerador.versaoDoApp?.().then((v) => { const b = $$('btAtualizarApp'); if (b && v?.numero) b.title += ` · Biel versão ${v.numero}`; if (b && v?.versao) b.title += ` · pacote: ${v.versao}`; }).catch(() => {});

async function abrirFolhaAjustes() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  const aviso = (texto, tipo = 'bom') => { caixa.querySelector('#ajAviso').innerHTML = texto ? `<div class="aviso ${tipo}">${texto}</div>` : ''; };

  const desenhar = async () => {
    const [s, g, chaves, fontes, at] = await Promise.all([window.gerador.sincroniaEstado(), window.gerador.googleEstado(), window.gerador.chavesEstado(), window.gerador.fontesLista().catch(() => []), window.gerador.atualizacaoSozinha?.().catch(() => null)]);
    const NOME_PESO = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const ONDE = { app: 'colada aqui ou vinda do outro computador', ambiente: 'do ambiente de teste' };
    desenharSeloSync(s);
    caixa.innerHTML = `
      <h3>Ajustes</h3>
      <label>Sincronia com o outro computador</label>
      <div class="subtitulo">${s.ligada
        ? `Ligada · última: ${s.ultima ? new Date(s.ultima).toLocaleString('pt-BR') : 'ainda não'}${s.erro ? ` · <b>⚠ ${escaparTexto(s.erro)}</b>` : ''}`
        : 'Desligada neste computador. Cole a chave que o outro computador copiou.'}</div>
      <div class="linha solta" style="margin-top:8px">
        ${s.ligada ? '<button id="ajSyncAgora" class="principal">Sincronizar agora</button><button id="ajCopiarChave" title="Para colar no outro computador">Copiar a chave</button>' : ''}
      </div>
      <label for="ajChave" style="margin-top:10px">${s.ligada ? 'Trocar a chave' : 'Chave do outro computador'}</label>
      <div class="linha solta"><input type="text" id="ajChave" placeholder="cole aqui a chave" /><button id="ajLigar">Ligar</button></div>
      <label style="margin-top:16px">Google Drive deste computador</label>
      <div class="subtitulo">${g.conectado ? `Conectado${g.conta ? ` como <b>${escaparTexto(g.conta)}</b>` : ''}.` : 'Não conectado — baixar fotos e enviar artes pelo Drive pede o login uma vez em cada computador.'}</div>
      <div class="linha solta" style="margin-top:8px">
        ${g.conectado ? '<button id="ajGoogleSair">Desconectar</button>' : `<button id="ajGoogleEntrar" class="principal" ${g.temCliente ? '' : 'disabled title="sem o cliente OAuth do Google neste computador"'}>Conectar ao Google Drive</button>`}
      </div>
      ${at?.mostrar ? `<label style="margin-top:16px">Atualização do app</label>
      <label class="linha solta" style="gap:8px;font-weight:normal"><input type="checkbox" id="ajAtualizaSozinho" ${at.ligada ? 'checked' : ''} /> Atualizar sozinho pela internet</label>
      <div class="subtitulo">${at.ligada ? 'Ligada: o app baixa a versão nova ao abrir e a cada 3 horas.' : 'Desligada: a versão nova vem pelo GitHub (Releases) — feche o app, baixe o zip e troque a pasta do app pela de dentro dele. Os dados ficam no AppData.'}</div>` : ''}
      <label style="margin-top:16px">Fontes</label>
      <div class="subtitulo">As que o app tem — valem no editor, na importação do Figma e na escolha de fonte da peça. Viajam para o outro computador pela sincronia.</div>
      <div class="lista-fontes">${fontes.map((f) => `<div class="fonte-linha"><b style="font-family:'${esc(f.familia)}'">${esc(f.familia)}</b> <span class="subtitulo">${f.pesos.map((p) => NOME_PESO[p] || p).join(' · ')}${f.italicos.length ? ` · itálico: ${f.italicos.map((p) => NOME_PESO[p] || p).join(' · ')}` : ''}</span></div>`).join('') || '<div class="subtitulo">Nenhuma ainda.</div>'}</div>
      <div class="linha solta" style="margin-top:8px">
        <button id="ajFonteArquivo" class="principal" title=".ttf, .otf, .woff ou .woff2 — pode escolher vários">+ Adicionar arquivos de fonte…</button>
      </div>
      <div class="linha solta" style="margin-top:6px"><input type="text" id="ajFonteGoogle" placeholder="nome no Google Fonts (ex.: Playfair Display)" /><button id="ajFonteGoogleOk">+ Do Google Fonts</button></div>
      <label style="margin-top:16px">Chaves das APIs</label>
      <div class="subtitulo">Cole uma vez num computador: ela vai cifrada para o outro pela sincronia. A chave nunca aparece de volta na tela.</div>
      ${Object.entries(chaves).map(([id, c]) => `
        <div class="linha solta" style="margin-top:8px">
          <span style="min-width:74px"><b>${c.rotulo}</b></span>
          <span class="chip ${c.tem ? 'bom' : 'ruim'}" title="${c.tem ? ONDE[c.onde] : 'falta'}">${c.tem ? '✓ configurada' : 'falta'}</span>
          <input type="password" id="ajChave-${id}" placeholder="${c.dica}" autocomplete="off" style="flex:1" />
          <button data-chave="${id}">${c.tem ? 'Trocar' : 'Salvar'}</button>
        </div>`).join('')}
      <div id="ajAviso"></div>
      <div class="rodape"><button id="ajFechar">Fechar</button></div>`;
    caixa.querySelector('#ajFechar').onclick = fechar;
    const chaveAt = caixa.querySelector('#ajAtualizaSozinho');
    if (chaveAt) chaveAt.onchange = async () => { await window.gerador.atualizacaoSozinha(chaveAt.checked); await desenhar(); aviso(chaveAt.checked ? 'Atualização sozinha ligada.' : 'Atualização sozinha desligada neste computador.'); };
    for (const bt of caixa.querySelectorAll('button[data-chave]')) {
      bt.onclick = async () => {
        const id = bt.dataset.chave;
        const valor = caixa.querySelector(`#ajChave-${id}`).value.trim();
        if (!valor) return aviso('Cole a chave no campo primeiro.', 'atencao');
        try {
          await window.gerador.chaveGravar(id, valor);
          await desenhar();
          aviso(`Chave do ${chaves[id].rotulo} salva — já vale aqui e vai para o outro computador.`);
        } catch (e) { aviso(escaparTexto(e.message), 'erro'); }
      };
    }
    caixa.querySelector('#ajFonteArquivo').onclick = async () => {
      aviso('Lendo as fontes…', 'atencao');
      try {
        const r = await window.gerador.fontesAdicionar();
        await desenhar();
        if (!r.feitas.length && !r.erros.length) return aviso('');
        aviso([r.feitas.length ? `Adicionada(s): ${r.feitas.map((f) => `${esc(f.familia)} ${NOME_PESO[f.peso] || f.peso}${f.estilo === 'italic' ? ' itálico' : ''}${f.substituiu ? ' (substituída)' : ''}`).join(', ')}.` : '', ...r.erros.map(esc)].filter(Boolean).join('<br>'), r.erros.length ? 'atencao' : 'bom');
      } catch (e) { aviso(esc(e.message), 'erro'); }
    };
    caixa.querySelector('#ajFonteGoogleOk').onclick = async () => {
      const nome = caixa.querySelector('#ajFonteGoogle').value.trim();
      if (!nome) return aviso('Digite o nome da fonte como está no Google Fonts.', 'atencao');
      aviso(`Baixando a ${esc(nome)}…`, 'atencao');
      try {
        const r = await window.gerador.fontesGoogle(nome);
        await desenhar();
        aviso(r.pesos.length ? `${esc(nome)}: ${r.pesos.length} peso(s) novo(s).` : `${esc(nome)} já estava completa.`);
      } catch (e) { aviso(esc(e.message), 'erro'); }
    };
    caixa.querySelector('#ajSyncAgora')?.addEventListener('click', async () => {
      aviso('Sincronizando…', 'atencao');
      try {
        const r = await window.gerador.sincroniaAgora();
        await desenhar();
        aviso(`Pronto: ${r.subiram || 0} enviado(s), ${r.desceram || 0} recebido(s), ${r.baixados || 0} arquivo(s) baixado(s).`);
      } catch (e) { aviso(escaparTexto(e.message), 'erro'); }
    });
    caixa.querySelector('#ajCopiarChave')?.addEventListener('click', async () => {
      const chave = await window.gerador.sincroniaMostrarChave();
      await navigator.clipboard.writeText(chave);
      aviso('Chave copiada. No outro computador: Ajustes → cole a chave → Ligar.');
    });
    caixa.querySelector('#ajLigar').onclick = async () => {
      const chave = caixa.querySelector('#ajChave').value.trim();
      if (!chave) return aviso('Cole a chave primeiro.', 'atencao');
      aviso('Ligando e trazendo os dados — na primeira vez pode levar um minuto…', 'atencao');
      try {
        await window.gerador.sincroniaChave(chave);
        await desenhar();
        aviso('Sincronia ligada. Tudo o que você fizer aqui vai para o outro computador, e o de lá vem para cá.');
        void carregarPainel();
      } catch (e) { aviso(escaparTexto(e.message), 'erro'); }
    };
    caixa.querySelector('#ajGoogleEntrar')?.addEventListener('click', async () => {
      aviso('Abri o navegador — autorize o Google Drive e volte para cá.', 'atencao');
      try {
        await window.gerador.googleEntrar();
        await desenhar();
        aviso('Google Drive conectado neste computador.');
      } catch (e) { aviso(escaparTexto(e.message), 'erro'); }
    });
    caixa.querySelector('#ajGoogleSair')?.addEventListener('click', async () => {
      await window.gerador.googleSair();
      await desenhar();
    });
  };
  await desenhar();
}
$$('btAjustes').onclick = () => void abrirFolhaAjustes();

// ------------------------------------------------------------ duplicar modelo

/**
 * Pede o nome da cópia (o Electron não tem `prompt`) e duplica (Story 3.2, 24/09/2026).
 *
 * E o TIPO da cópia (Story 8.31, 19/10/2026 — "estatico pode virar capa reels e etc"): estático ↔ capa de
 * reels; o carrossel vira estático ou capa a partir do card que ele escolher. A adaptação é do núcleo
 * (`converter-modelo.js`); a cópia convertida abre direto no editor, para o ajuste fino.
 */
function abrirFolhaDuplicar(m) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.innerHTML = `
    <h3>Duplicar ${escaparTexto(m.nome)}</h3>
    <div class="subtitulo">A cópia sai igual e é nela que você mexe — o original fica como está.</div>
    <label for="dupNome">Nome da cópia</label>
    <input type="text" id="dupNome" />
    <label for="dupTipo">Tipo da cópia</label>
    <select id="dupTipo"><option value="">${m.tipo}</option></select>
    <div id="dupCardLinha" hidden>
      <label for="dupCard">Qual card do carrossel vira a peça</label>
      <select id="dupCard"></select>
    </div>
    <div class="subtitulo" id="dupExplica"></div>
    <div id="dupAviso"></div>
    <div class="rodape">
      <button id="dupFechar">Cancelar</button>
      <button class="principal" id="dupCriar">Duplicar</button>
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const campo = caixa.querySelector('#dupNome');
  const tipo = caixa.querySelector('#dupTipo');
  const card = caixa.querySelector('#dupCard');
  const explica = caixa.querySelector('#dupExplica');
  campo.value = `${m.nome} (cópia)`;
  campo.focus();
  campo.select();
  const atualizar = () => {
    const outro = tipo.value && tipo.value !== m.tipo;
    caixa.querySelector('#dupCardLinha').hidden = !(outro && m.tipo === 'carrossel');
    explica.textContent = outro
      ? `A cópia é adaptada ao formato novo (${tipo.value === 'capa' ? '1080×1920, com o conteúdo na área que o perfil mostra' : '1080×1350'}) e abre no editor para você conferir.`
      : explica.dataset.motivo || '';
  };
  void window.gerador.tiposParaDuplicar(m.codigo).then((t) => {
    tipo.innerHTML = t.tipos.map((x) => `<option value="${x.tipo}">${x.tipo === m.tipo ? `${x.nome} (o mesmo)` : x.nome}</option>`).join('');
    card.innerHTML = t.cards.map((c) => `<option value="${c.posicao}">${c.rotulo}</option>`).join('');
    if (t.motivo) explica.dataset.motivo = `Só no mesmo tipo: ${t.motivo}.`;
    atualizar();
  }).catch(() => { /* processo antigo do app: duplica no mesmo tipo, como antes */ });
  tipo.onchange = atualizar;
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#dupFechar').onclick = fechar;
  const criar = async () => {
    try {
      const outro = tipo.value && tipo.value !== m.tipo ? tipo.value : null;
      const copia = await window.gerador.duplicarModelo({ codigo: m.codigo, nome: campo.value, ...(outro ? { tipo: outro, posicao: card.value || null } : {}) });
      fechar();
      // O cartão da cópia ganha destaque na grade: é nela que se mexe. Marcado ANTES de
      // recarregar — o carregamento também busca as demandas no ClickUp (segundos), e a grade
      // já tem que nascer com o destaque. (O subtítulo não serve: o carregamento o reescreve.)
      painel.recemCriado = copia.codigo;
      await carregarPainel();
      if (!outro) return;
      // convertida: direto no editor; o que a adaptação trouxe para dentro da tela é dito antes
      if (copia.avisos?.length) {
        const av = avisoEmFolha(`<b>${escaparTexto(copia.nome)}</b> foi adaptada. Confira no editor:<br>• ${copia.avisos.map(escaparTexto).join('<br>• ')}`, 'Abrir no editor');
        av.acao.onclick = () => { av.fechar(); void abrirEditorModelo(copia); };
        return;
      }
      void abrirEditorModelo(copia);
    } catch (e) {
      caixa.querySelector('#dupAviso').innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
    }
  };
  caixa.querySelector('#dupCriar').onclick = criar;
  campo.onkeydown = (e) => { if (e.key === 'Enter') criar(); if (e.key === 'Escape') fechar(); };
}

// --------------------------------------------------------------------- opções

/**
 * A grade de opções (Story 1.3, Epic 001, 23/09/2026): a peça pronta em cada modelo que
 * serve, com a frase e a foto da demanda — ou com uma frase escrita aqui. Clicar numa abre o
 * estúdio naquele modelo, já preenchido. Pedido dele: "o ideal é tudo ter no painel".
 *
 * Opção não é peça: nada aqui grava na base. Quem vira peça é a que ele gerar no estúdio.
 */
function abrirFolhaOpcoes({ slug, nome, tarefa, titulo, tipo = 'capa' }) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa larga';
  caixa.innerHTML = `
    <h3>Opções · ${escaparTexto(nome)}</h3>
    <div class="subtitulo" id="opSub">${
      tarefa
        ? `Da demanda${titulo ? `: “${escaparTexto(titulo)}”` : ''}`
        : 'Escreva a frase da capa. Ela é dividida entre os campos de cada modelo.'
    }</div>
    ${tarefa ? '' : `
      <label for="opFrase">Frase da capa</label>
      <textarea id="opFrase" placeholder="Ex.: A massa que descansava virou o pão que faltava"></textarea>`}
    <div id="opAvisos"></div>
    <div class="grade-opcoes" id="opGrade"></div>
    <div class="rodape">
      <button id="opFechar">Fechar</button>
      ${tarefa ? '' : '<button class="principal" id="opGerar">Ver opções</button>'}
    </div>`;
  folha.appendChild(caixa);
  document.body.appendChild(folha);

  const fechar = () => {
    folha.remove();
    document.removeEventListener('keydown', aoTeclar);
  };
  const aoTeclar = (e) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#opFechar').onclick = fechar;

  const grade = caixa.querySelector('#opGrade');
  const avisos = caixa.querySelector('#opAvisos');

  async function gerar() {
    const frase = caixa.querySelector('#opFrase')?.value.trim();
    if (!tarefa && !frase) {
      avisos.innerHTML = '<div class="aviso atencao">Escreva a frase primeiro.</div>';
      return;
    }
    const botao = caixa.querySelector('#opGerar');
    if (botao) botao.disabled = true;
    avisos.innerHTML = '';
    grade.innerHTML = '<div class="subtitulo">gerando as opções…</div>';

    let r;
    try {
      r = await window.gerador.opcoes({ slug, tarefa, frase, tipo });
    } catch (e) {
      grade.innerHTML = '';
      avisos.innerHTML = `<div class="aviso erro">${escaparTexto(e.message)}</div>`;
      if (botao) botao.disabled = false;
      return;
    }
    if (botao) botao.disabled = false;

    const m = r.material;
    if (tarefa && m.frase) caixa.querySelector('#opSub').textContent = `Da demanda: “${m.frase}”`;
    const topo = [`foto: ${m.foto ? m.foto.de : 'nenhuma — fundo da marca'}`];
    avisos.innerHTML =
      `<div class="subtitulo" style="margin:10px 0 4px">${escaparTexto(topo.join(' · '))}</div>` +
      m.avisos.map((a) => `<div class="aviso atencao" style="margin-top:6px">${escaparTexto(a)}</div>`).join('');

    grade.innerHTML = '';
    for (const e of r.opcoes) {
      const cartao = document.createElement('div');
      cartao.className = 'opcao' + (e.arquivo ? '' : ' sem-imagem');
      cartao.dataset.codigo = e.modelo.codigo;

      // O selo diz a verdade da medição, não a esperança: fonte trocada e texto que não
      // coube aparecem, não se escondem.
      const [classe, texto] = e.problemas.length
        ? ['ruim', e.problemas[0]]
        : e.fonteTrocada
          ? ['ruim', 'fonte trocada pelo navegador']
          : !e.coube
            ? ['ruim', 'não coube']
            : e.ajustado
              ? ['atencao', 'texto encolhido para caber']
              : ['bom', 'coube'];

      const mini = e.arquivo
        ? `<img src="${escaparTexto(arquivoUrl(e.arquivo))}?v=${escaparTexto(r.versao)}" alt="${escaparTexto(e.modelo.nome)}" style="aspect-ratio:${e.modelo.largura}/${e.modelo.altura}">`
        : `<div class="vazia" style="aspect-ratio:${e.modelo.largura}/${e.modelo.altura}">${escaparTexto(texto)}</div>`;
      cartao.innerHTML =
        mini +
        `<div class="corpo"><div class="nome">${escaparTexto(e.modelo.nome)}${e.quadros ? ` · ${e.quadros.length} quadros` : ''}</div>` +
        `<span class="chip medicao ${classe}">${escaparTexto(texto)}</span>` +
        (e.repetida ? '<span class="chip atencao repetida">usado na última peça</span>' : '') +
        (e.avisos.length ? `<div class="miudo">${escaparTexto(e.avisos.join(' · '))}</div>` : '') +
        '</div>';

      if (e.arquivo) {
        cartao.title = 'Abrir no estúdio neste modelo';
        cartao.onclick = () => {
          fechar();
          // Com demanda, o estúdio relê a demanda como sempre fez; sem, leva o que foi montado aqui.
          abrirEstudio(slug, e.modelo.codigo, tarefa || null, tarefa ? null : {
            valores: e.valores,
            // Do acervo vai pelo id: o estúdio reconhece a foto e não oferece "guardar no acervo".
            foto: m.foto ? (m.foto.fotoId ? String(m.foto.fotoId) : m.foto.caminho) : null,
            rotuloFoto: m.foto?.de || '',
          });
        };
      }
      grade.appendChild(cartao);
    }
  }

  if (tarefa) void gerar();
  else {
    caixa.querySelector('#opGerar').onclick = gerar;
    const campo = caixa.querySelector('#opFrase');
    campo.focus();
    campo.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) gerar(); };
  }
}

// -------------------------------------------------------- cadastro de cliente

/**
 * O cadastro do cliente (30/09/2026). Pedido dele: "estou achando ele pouco funcional! Também
 * nos botões da parte do conteúdo onde fica o Arquivos de identidade tem que ser refeito!
 * Podemos trazer esse cadastro das logos e etcs para parte do cadastro!"
 *
 * Antes: link do Figma, nome, apelido e os tokens em caixa de texto (chaves como
 * "text_primary"); logo, foto, @ e o card ficavam em botões soltos no estúdio. Agora tudo do
 * cliente mora aqui, em seções com o nome das coisas: quem é, arquivos de identidade (com a
 * miniatura de cada um), cores com seletor, fontes da lista instalada, e o técnico fechado em
 * "Avançado". O estúdio só mostra o resumo e abre esta mesma folha.
 *
 * Os arquivos gravam na hora (como no estúdio); o resto grava no "Salvar". Cliente novo: o
 * primeiro arquivo cadastra o cliente antes, com o nome e o apelido digitados.
 */
const CORES_PRINCIPAIS = [
  ['background_primary', 'Fundo'],
  ['text_primary', 'Texto'],
  ['accent', 'Destaque'],
  ['text_secondary', 'Texto de apoio'],
];
const FONTES_PRINCIPAIS = [
  ['headline_font', 'Título'],
  ['body_font', 'Texto'],
  ['destaque_font', 'Destaque'],
];
const ARQUIVOS = [
  ['logo_topo', 'Logo horizontal', 'no topo da capa', true],
  ['logo_icone', 'Logo quadrada', 'no card do autor', true],
  ['pfp', 'Foto de perfil', 'no card do autor', false],
];
const HEX = /^#[0-9a-f]{3,8}$/i;
const apelidoDe = (nome) => String(nome || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^(dra?s?\.?\s+)/, '').replace(/[^a-z0-9]/g, '');

async function abrirFolhaCliente(cliente, { aoFechar = carregarPainel } = {}) {
  let cli = cliente?.slug ? await window.gerador.cliente(cliente.slug).catch(() => null) : null;
  const fontes = await window.gerador.fontesLista().catch(() => []);
  let mexeu = false; // arquivo gravado: o painel/estúdio redesenham ao fechar mesmo sem "Salvar"

  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaCliente';
  const caixa = document.createElement('div');
  caixa.className = 'caixa cadastro';
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = async () => { folha.remove(); if (mexeu) await aoFechar(); };
  folha.onclick = (e) => { if (e.target === folha) void fechar(); };

  const tok = () => cli?.tokens || {};
  caixa.innerHTML = `
    <h3 id="fTitulo">${cli ? `Cadastro · ${escaparTexto(cli.nome)}` : 'Novo cliente'}</h3>
    <div class="subtitulo">Tudo do cliente num lugar só: vale para todas as peças dele.</div>
    <div class="aviso escondido" id="fRecado"></div>

    <section class="secao-cadastro">
      <div class="rotulo-secao">Quem é</div>
      <div class="linha">
        <div style="flex:2"><label for="fNome">Nome (como vem no ClickUp)</label><input type="text" id="fNome" placeholder="Dra. Fulana de Tal" /></div>
        <div style="flex:1"><label for="fSlug">Apelido</label><input type="text" id="fSlug" placeholder="drafulana" /></div>
      </div>
      <div class="linha">
        <div style="flex:2"><label for="fAutorNome">Nome no card</label><input type="text" id="fAutorNome" placeholder="igual ao nome" /></div>
        <div style="flex:1"><label for="fAutorHandle">@ do Instagram</label><input type="text" id="fAutorHandle" placeholder="@drafulana" /></div>
      </div>
      <div class="linha escondido" id="fLinhaEspaco">
        <div style="flex:1"><label for="fEspaco">Espaço</label><select id="fEspaco"></select></div>
      </div>
    </section>

    <section class="secao-cadastro">
      <div class="rotulo-secao">Arquivos de identidade</div>
      <div class="arquivos-cadastro" id="fArquivos"></div>
      <div id="fDrive"></div>
      <label>No card do autor aparece</label>
      <div class="linha" id="fIcone">
        <button data-icone="foto">A foto de perfil</button>
        <button data-icone="logo">A logo</button>
      </div>
      <label>Logo no topo da capa</label>
      <div class="linha" id="fTopo">
        <button data-topo="sim">Com logo</button>
        <button data-topo="nao">Sem logo</button>
      </div>
      <div class="subtitulo" id="fTopoAviso"></div>
      <div class="subtitulo" style="margin-top:6px">Os arquivos são COPIADOS para dentro do app — apagar o original não quebra as peças.</div>
    </section>

    <section class="secao-cadastro">
      <div class="rotulo-secao">Fotos no Drive</div>
      <div class="subtitulo">As pastas onde ficam as fotos do cliente — o "📷 Fotos do cliente" do estúdio abre por aqui. Quantas precisar.</div>
      <div id="fLinksFotos"></div>
      <button id="fMaisLinkFotos" style="margin-top:6px">+ link de pasta</button>
    </section>

    <section class="secao-cadastro">
      <div class="rotulo-secao">Cores</div>
      <div class="cores-cadastro" id="fCores"></div>
    </section>

    <section class="secao-cadastro">
      <div class="rotulo-secao">Fontes</div>
      <div id="fFontes"></div>
      <div class="subtitulo" style="margin-top:6px">A lista é das fontes instaladas no app. Falta alguma? ⚙ Ajustes → Fontes.</div>
    </section>

    <details class="secao-cadastro" id="fAvancado">
      <summary class="rotulo-secao" style="cursor:pointer">Avançado</summary>
      <label for="fUrl">Ler as cores e as fontes de uma capa pronta no Figma</label>
      <div class="linha">
        <input type="text" id="fUrl" placeholder="https://www.figma.com/design/…?node-id=1073-77" />
        <button id="fLer" style="flex:none">Ler</button>
      </div>
      <div id="fTokens" class="tokens"></div>
    </details>

    <div class="rodape">
      <button class="principal" id="fSalvar">${cli ? 'Salvar' : 'Cadastrar'}</button>
      <button id="fCancelar">Fechar</button>
    </div>`;
  const $f = (sel) => caixa.querySelector(sel);
  $f('#fCancelar').onclick = () => void fechar();

  const recado = (texto, tipo = 'atencao') => {
    const el = $f('#fRecado');
    el.textContent = texto;
    el.className = `aviso ${tipo}`;
    el.classList.toggle('escondido', !texto);
  };

  let figmaKey = cli?.figma_file_key || null;

  // ---- quem é
  if (cli) {
    $f('#fNome').value = cli.nome;
    $f('#fSlug').value = cli.slug;
    $f('#fSlug').disabled = true; // o apelido é a chave das pastas e das peças dele
    $f('#fAutorNome').value = tok().textos?.autor_nome || '';
    $f('#fAutorHandle').value = tok().textos?.autor_handle || '';
  }
  // o espaço do cliente (Story 10.2): só aparece quando há mais de um; o cliente novo nasce no aberto
  void window.gerador.espacos().then((lista) => {
    if (!cli || lista.length < 2) return;
    const sel = $f('#fEspaco');
    sel.innerHTML = lista.map((e) => `<option value="${e.slug}">${escaparTexto(e.nome)}</option>`).join('');
    sel.value = cli.espaco || 'principal';
    $f('#fLinhaEspaco').classList.remove('escondido');
    sel.onchange = () => void tentarAqui(async () => {
      const r = await window.gerador.espacoDoCliente({ slug: cli.slug, espaco: sel.value });
      mexeu = true;
      recado(`${r.cliente} agora está no espaço ${r.espaco}.`, 'bom');
    });
  }).catch(() => {});
  $f('#fNome').oninput = () => { if (!cli) $f('#fSlug').value = apelidoDe($f('#fNome').value); };

  // ---- fotos no Drive (30/09/2026, "colocar na configuração do cliente onde tem as fotos dele no
  // drive, e poder colocar mais de um link"): uma linha por link; grava junto no "Salvar"
  const linhaDeLink = (valor = '') => {
    const linha = document.createElement('div');
    linha.className = 'linha link-fotos';
    linha.innerHTML = '<input type="text" placeholder="https://drive.google.com/drive/folders/…" /><button title="tirar este link" style="flex:none">✕</button>';
    linha.querySelector('input').value = valor;
    linha.querySelector('button').onclick = () => linha.remove();
    $f('#fLinksFotos').append(linha);
    return linha;
  };
  for (const l of String(tok().drive?.fotos || '').split('\n').filter(Boolean)) linhaDeLink(l);
  if (!$f('#fLinksFotos').children.length) linhaDeLink();
  $f('#fMaisLinkFotos').onclick = () => linhaDeLink().querySelector('input').focus();

  // ---- cores: seletor + código, lado a lado; código em branco = remove
  const linhaDeCor = (chave, rotulo, valor) => {
    const linha = document.createElement('div');
    linha.className = 'cor-cadastro';
    linha.innerHTML = `<label>${escaparTexto(rotulo)}</label><input type="color" /><input type="text" data-grupo="cores" data-chave="${escaparTexto(chave)}" placeholder="sem cor" />`;
    const [seletor, codigo] = linha.querySelectorAll('input');
    codigo.value = valor || '';
    const sincronizar = () => { const v = codigo.value.trim(); if (HEX.test(v) && v.length === 7) seletor.value = v; seletor.classList.toggle('vazio', !HEX.test(v)); };
    seletor.oninput = () => { codigo.value = seletor.value; sincronizar(); };
    codigo.oninput = sincronizar;
    sincronizar();
    return linha;
  };
  const desenharCores = (cores = {}) => {
    const alvo = $f('#fCores');
    alvo.innerHTML = '';
    for (const [chave, rotulo] of CORES_PRINCIPAIS) alvo.append(linhaDeCor(chave, rotulo, cores[chave]));
    const outras = Object.keys(cores).filter((k) => !CORES_PRINCIPAIS.some(([c]) => c === k));
    for (const k of outras) alvo.append(linhaDeCor(k, k.replace(/_/g, ' '), cores[k]));
  };

  // ---- fontes: da lista instalada; a que está no cadastro e não está instalada aparece marcada
  const desenharFontes = (tipo = {}) => {
    const alvo = $f('#fFontes');
    alvo.innerHTML = '';
    for (const [chave, rotulo] of FONTES_PRINCIPAIS) {
      const linha = document.createElement('div');
      linha.className = 'fonte-cadastro';
      const atual = tipo[chave] || '';
      const familias = fontes.map((f) => f.familia);
      const opcoes = ['', ...familias, ...(atual && !familias.includes(atual) ? [atual] : [])];
      linha.innerHTML = `<label>${rotulo}</label><select data-grupo="tipografia" data-chave="${chave}">${opcoes
        .map((o) => `<option value="${escaparTexto(o)}">${o ? (familias.includes(o) ? escaparTexto(o) : `${escaparTexto(o)} (não instalada)`) : '— nenhuma —'}</option>`)
        .join('')}</select>`;
      const sel = linha.querySelector('select');
      sel.value = atual;
      if (chave === 'headline_font') {
        const peso = document.createElement('select');
        peso.dataset.grupo = 'tipografia';
        peso.dataset.chave = 'headline_peso';
        peso.title = 'peso do título';
        peso.innerHTML = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((n) => `<option value="${n}">${n}</option>`).join('');
        peso.value = String(tipo.headline_peso || 700);
        linha.append(peso);
      }
      const prova = document.createElement('div');
      prova.className = 'prova-fonte';
      prova.textContent = 'O pão sai quente às seis?';
      const pintar = () => { prova.style.fontFamily = sel.value ? `"${sel.value}"` : ''; prova.classList.toggle('escondido', !sel.value); };
      sel.onchange = pintar;
      pintar();
      linha.append(prova);
      alvo.append(linha);
    }
  };

  // ---- avançado: o que não tem campo próprio, em texto, como antes
  const CHAVES_COM_CAMPO = new Set([...CORES_PRINCIPAIS, ...FONTES_PRINCIPAIS].map(([c]) => c).concat(['headline_peso']));
  const desenharAvancado = (tokens = {}, bruto = null) => {
    const alvo = $f('#fTokens');
    alvo.innerHTML = '';
    for (const grupo of ['tipografia', 'espacamento', 'efeitos']) {
      const pares = Object.entries(tokens[grupo] || {}).filter(([k]) => !CHAVES_COM_CAMPO.has(k));
      if (!pares.length) continue;
      const t = document.createElement('div');
      t.className = 'rotulo-secao';
      t.style.marginTop = '12px';
      t.textContent = grupo;
      alvo.append(t);
      for (const [chave, valor] of pares) {
        const linha = document.createElement('div');
        linha.className = 'linha-token';
        linha.innerHTML = `<label>${escaparTexto(chave)}</label><input type="text" data-grupo="${grupo}" data-chave="${escaparTexto(chave)}" /><span></span>`;
        linha.querySelector('input').value = valor;
        alvo.append(linha);
      }
    }
    if (bruto) {
      const det = document.createElement('details');
      det.style.marginTop = '12px';
      det.innerHTML = '<summary style="font-size:11px;color:var(--suave);cursor:pointer">o que foi lido do frame</summary>';
      const pre = document.createElement('div');
      pre.className = 'subtitulo';
      pre.style.whiteSpace = 'pre-wrap';
      pre.textContent =
        bruto.textos.map((t) => `${String(Math.round(t.corpo || 0)).padStart(4)}px  ${t.familia} ${t.peso}  ${t.cor}  «${t.conteudo.slice(0, 26)}»`).join('\n') +
        '\n\náreas coloridas:\n' + bruto.areas.map((a) => `  ${a.cor}  ${a.nome}`).join('\n');
      det.append(pre);
      alvo.append(det);
    }
  };

  // ---- arquivos: cada um com a miniatura e o que dá para fazer com ele
  const desenharArquivos = () => {
    const a = tok().assets || {};
    const alvo = $f('#fArquivos');
    alvo.innerHTML = '';
    for (const [chave, rotulo, onde, temDrive] of ARQUIVOS) {
      const cartao = document.createElement('div');
      cartao.className = 'arquivo-cadastro';
      cartao.dataset.arquivo = chave;
      const tem = !!a[chave];
      cartao.innerHTML = `
        <div class="mini ${chave === 'pfp' ? 'redonda' : ''} ${tem ? '' : 'vazia'}" ${tem ? `style="background-image:url('${arquivoUrl(a[chave])}?v=${Date.now()}')"` : ''}>${tem ? '' : 'sem arquivo'}</div>
        <div class="nome">${rotulo}</div><div class="onde">${onde}</div>
        <div class="acoes">
          <button data-acao="arquivo">Do computador…</button>
          ${temDrive ? '<button data-acao="drive">Do Drive…</button>' : ''}
          ${tem ? '<button data-acao="remover">Remover</button>' : ''}
        </div>`;
      cartao.querySelector('[data-acao="arquivo"]').onclick = () => void comCliente(async () => {
        const p = await window.gerador.escolherArquivo(`${rotulo} de ${cli.nome}`);
        if (p) await gravarArquivo(chave, p, rotulo);
      });
      const drive = cartao.querySelector('[data-acao="drive"]');
      if (drive) drive.onclick = () => void comCliente(() => mostrarDrive(chave, rotulo));
      const remover = cartao.querySelector('[data-acao="remover"]');
      if (remover) remover.onclick = () => void comCliente(() => gravarArquivo(chave, '', rotulo));
      alvo.append(cartao);
    }
    // o que o card mostra e a logo do topo: a regra de 15/09/2026 — uma logo por capa
    const usaLogo = a.icone_card === 'logo';
    for (const b of $f('#fIcone').children) b.classList.toggle('ativo', (b.dataset.icone === 'logo') === usaLogo);
    const topo = a.logo_topo_ligada !== 'nao';
    for (const b of $f('#fTopo').children) {
      b.classList.toggle('ativo', usaLogo ? b.dataset.topo === 'nao' : (b.dataset.topo === 'sim') === topo);
      b.disabled = usaLogo;
    }
    $f('#fTopoAviso').textContent = usaLogo ? 'a logo já está no card — uma logo por capa' : a.logo_topo ? '' : 'sem logo horizontal cadastrada';
  };

  const recarregar = async () => { cli = await window.gerador.cliente(cli.slug); desenharArquivos(); };
  const gravarArquivo = async (chave, caminho, rotulo) => {
    await window.gerador.salvarAsset(cli.slug, chave, caminho);
    mexeu = true;
    await recarregar();
    recado(caminho ? `${rotulo} salva.` : `${rotulo} removida.`, 'bom');
  };
  const gravarEscolha = async (chave, valor) => {
    await window.gerador.salvarToken(cli.slug, 'assets', chave, valor);
    mexeu = true;
    await recarregar();
  };
  const mostrarDrive = async (chave, rotulo) => {
    const alvo = $f('#fDrive');
    alvo.innerHTML = '<div class="subtitulo">Procurando na pasta 1-Logo do Drive…</div>';
    const lista = await window.gerador.logosDrive(cli.slug);
    alvo.innerHTML = '';
    if (!lista.length) { alvo.innerHTML = '<div class="aviso atencao">A pasta 1-Logo do cliente está vazia no Drive.</div>'; return; }
    const titulo = document.createElement('div');
    titulo.className = 'subtitulo';
    titulo.textContent = `Qual arquivo do Drive vira a ${rotulo.toLowerCase()}?`;
    alvo.append(titulo);
    for (const f of lista) {
      const b = document.createElement('button');
      b.className = 'item-drive';
      b.textContent = f.nome;
      b.onclick = () => void tentarAqui(async () => {
        b.disabled = true;
        b.textContent = 'baixando…';
        await window.gerador.baixarLogo(cli.slug, f.id, f.nome, chave);
        mexeu = true;
        alvo.innerHTML = '';
        await recarregar();
        recado(`${rotulo}: ${f.nome} baixada do Drive.`, 'bom');
      });
      alvo.append(b);
    }
  };

  const tentarAqui = async (fn) => { try { await fn(); } catch (e) { recado(e.message, 'erro'); } };
  /** Arquivo de cliente novo: cadastra antes, com o nome e o apelido digitados. */
  const comCliente = (fn) => tentarAqui(async () => { if (!cli) await salvar({ fechando: false }); await fn(); });

  for (const b of $f('#fIcone').children) b.onclick = () => void comCliente(() => gravarEscolha('icone_card', b.dataset.icone));
  for (const b of $f('#fTopo').children) b.onclick = () => void comCliente(() => gravarEscolha('logo_topo_ligada', b.dataset.topo));

  desenharCores(tok().cores);
  desenharFontes(tok().tipografia);
  desenharAvancado(tok());
  desenharArquivos();

  $f('#fLer').onclick = () => void tentarAqui(async () => {
    const url = $f('#fUrl').value.trim();
    if (!url) return recado('cole o link do frame primeiro');
    recado('lendo o Figma…');
    const r = await window.gerador.lerFigma(url);
    figmaKey = r.fileKey;
    desenharCores({ ...(tok().cores || {}), ...(r.tokens.cores || {}) });
    desenharFontes({ ...(tok().tipografia || {}), ...(r.tokens.tipografia || {}) });
    desenharAvancado(r.tokens, r.bruto);
    if (!$f('#fNome').value) {
      // O nome do frame costuma ser "31/08 (Segunda) Capa | Dra. Fulana".
      $f('#fNome').value = r.nome.split('|').pop().trim();
      if (!cli) $f('#fSlug').value = apelidoDe($f('#fNome').value);
    }
    recado(`Li ${r.formato} e ${r.fontes.length} fonte(s). CONFIRA as cores e as fontes: a leitura pode trocar o título pelo destaque, ou pegar o fundo do frame em vez da cor da faixa.`);
  });

  async function salvar({ fechando = true } = {}) {
    const tokens = { textos: { autor_nome: $f('#fAutorNome').value.trim(), autor_handle: $f('#fAutorHandle').value.trim() } };
    for (const campo of caixa.querySelectorAll('[data-grupo][data-chave]')) {
      (tokens[campo.dataset.grupo] ||= {})[campo.dataset.chave] = campo.value.trim();
    }
    const links = [...caixa.querySelectorAll('#fLinksFotos input')].map((i) => i.value.trim()).filter(Boolean);
    const torto = links.find((l) => !/^https:\/\/drive\.google\.com\//.test(l));
    if (torto) throw new Error(`"${torto.slice(0, 50)}" não é um link do Google Drive`);
    tokens.drive = { fotos: links.join('\n') };
    const errada = Object.entries(tokens.cores || {}).find(([, v]) => v && !HEX.test(v));
    if (errada) throw new Error(`a cor "${errada[0]}" não é um código de cor (ex.: #084493)`);
    const r = await window.gerador.salvarCliente({ slug: $f('#fSlug').value.trim(), nome: $f('#fNome').value.trim(), figmaFileKey: figmaKey, tokens, espaco: espacoAberto() });
    mexeu = true;
    cli = await window.gerador.cliente(r.slug);
    $f('#fSlug').disabled = true;
    $f('#fTitulo').textContent = `Cadastro · ${cli.nome}`;
    $f('#fSalvar').textContent = 'Salvar';
    const falta = r.faltando.length ? ` Falta o arquivo destas fontes: ${r.faltando.join(', ')} — sem ele a arte sai com a tipografia trocada.` : '';
    recado(`Cadastro salvo.${falta}`, falta ? 'atencao' : 'bom');
    if (fechando && !falta) await fechar();
  }
  $f('#fSalvar').onclick = () => void tentarAqui(() => salvar());
}

// -------------------------------------------------------------- ir e voltar

async function abrirEstudio(slug, modelo, tarefa, preenchido) {
  document.body.classList.remove('no-painel');
  $$('painel').classList.add('escondido');
  document.querySelector('.controles').classList.remove('escondido');
  document.querySelector('.palco').classList.remove('escondido');
  document.getElementById('lateral')?.classList.remove('escondido');

  await iniciarEstudio({ slug, modelo, tarefa, preenchido });
}

function voltarAoPainel() {
  // aberto pelo "Ajustar" da revisão do lote (9.3b, AC 8): o "← Painel" volta à revisão — e é ela que
  // gera a peça antes de fechar o estúdio, se ele mexeu
  if (typeof revisaoLote !== 'undefined' && revisaoLote.noEstudio()) { void revisaoLote.voltarDoEstudio(); return; }
  // o que estava em andamento fica como rascunho (29/09/2026)
  if (typeof salvarRascunhoJa === 'function') void salvarRascunhoJa();
  mostrarPainel();
}

/** O estúdio some e o painel volta (sem gravar nada: quem chama já gravou). */
function mostrarPainel() {
  document.body.classList.add('no-painel');
  $$('painel').classList.remove('escondido');
  document.querySelector('.controles').classList.add('escondido');
  document.querySelector('.palco').classList.add('escondido');
  document.getElementById('lateral')?.classList.add('escondido');
  void carregarPainel();
}

async function carregarPainel() {
  try {
    painel.dados = await window.gerador.painel({ espaco: espacoAberto() });
  } catch (e) {
    $$('painelSub').textContent = 'erro: ' + e.message;
    return;
  }
  const d = painel.dados;
  // o núcleo devolve o espaço que valeu (o lembrado pode ter sido apagado no outro computador)
  painel.espaco = d.espaco || 'principal';
  desenharSeletorDeEspaco();
  // a identidade das miniaturas é de um cliente DESTE espaço
  if (painel.amostra && !d.clientes.some((c) => c.slug === painel.amostra)) painel.amostra = null;

  // As fontes das marcas entram uma vez, num <style> próprio: recriar a cada
  // atualização do painel faria o navegador rebaixar as mesmas fontes.
  if (d.cssFontes && !document.getElementById('fontesDasMarcas')) {
    const st = document.createElement('style');
    st.id = 'fontesDasMarcas';
    st.textContent = d.cssFontes;
    document.head.appendChild(st);
  }

  $$('painelSub').textContent =
    `${d.clientes.length} cliente(s) · ${d.modelos.length} modelo(s) · ${d.pecas.length} peça(s) recentes`;
  desenharClientes();
  desenharPecas();
  await desenharModelos();

  // o lote: ao abrir o painel lê o estado (o evento só chega na próxima mudança) — é assim que o
  // lote que ficou pela metade aparece com a pergunta
  window.gerador.loteEstado().then(receberLote).catch(() => {});

  // As demandas vêm da rede e chegam depois, mas ninguém deveria ter que pedir:
  // o painel existe para responder "o que tem para fazer hoje" ao abrir.
  void buscarDemandas();
}

/**
 * Modelo de capa: criar ou ajustar, pela tela.
 *
 * 🔴 Antes isso COPIAVA um modelo existente. O autor testou em 15/09/2026 e
 * bateu no limite na hora: "criei o modelo 03 e não consegui personalizar, ficou
 * como uma cópia do modelo 01". Copiar HTML não é criar modelo.
 *
 * Agora o modelo é um NOME + ESCOLHAS sobre um layout compartilhado. Cada escolha
 * aqui muda a arte de verdade, e a prévia ao lado mostra a mudança antes de salvar.
 */
async function abrirFolhaModelo(codigoExistente) {
  const opcoes = await window.gerador.opcoesModelo();
  const atual = codigoExistente ? await window.gerador.modeloEditavel(codigoExistente) : null;
  const escolhas = { ...opcoes.padrao, ...(atual?.escolhas || {}) };
  const campos = new Set(atual?.campos || ['headline', 'destaque']);
  const limites = { ...(atual?.limites || {}) };

  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.style.maxWidth = '860px';

  // Sugere o próximo código livre, para ninguém ter de inventar.
  const usados = painel.dados.modelos.map((m) => m.codigo);
  let n = 4;
  while (usados.includes(`tpl-capa-0${n}`)) n++;

  const grupo = (rotulo, chave, itens) => `
    <div style="margin-top:14px">
      <label>${rotulo}</label>
      <div class="linha solta" data-grupo="${chave}">
        ${itens
          .map(
            ([valor, texto]) =>
              `<button type="button" data-valor="${valor}" class="${String(escolhas[chave]) === String(valor) ? 'ativo' : ''}">${texto}</button>`,
          )
          .join('')}
      </div>
    </div>`;

  caixa.innerHTML = `
    <h3>${atual ? 'Ajustar ' + escaparTexto(atual.nome) : 'Modelo novo de capa'}</h3>
    <div class="subtitulo">Cada escolha muda a arte. A prévia à direita usa a
      identidade do cliente em foco e atualiza a cada clique.</div>

    <div class="linha" style="align-items:flex-start;gap:18px;margin-top:14px">
      <div style="flex:1;min-width:0">
        <div class="linha">
          <div style="flex:1">
            <label for="mNome">Nome do modelo</label>
            <input type="text" id="mNome" placeholder="Modelo ${n - 1} — frase no topo" value="${atual ? atual.nome.replace(/"/g, '&quot;') : ''}" />
          </div>
          ${
            atual
              ? ''
              : `<div style="width:150px">
                   <label for="mCodigo">Código</label>
                   <input type="text" id="mCodigo" placeholder="tpl-capa-0${n}" />
                 </div>`
          }
        </div>

        <div style="margin-top:14px">
          <label>Campos de texto</label>
          <div class="linha solta" id="mCampos">
            ${opcoes.campos
              .map(
                (c) =>
                  `<button type="button" data-campo="${c.slot}" class="${campos.has(c.slot) ? 'ativo' : ''}">${c.slot}</button>`,
              )
              .join('')}
          </div>
        </div>

        ${grupo('Faixa atrás da frase', 'faixa', [['destaque', 'do tamanho da frase'], ['larga', 'largura toda'], ['nenhuma', 'sem faixa']])}
        ${grupo('Alinhamento', 'alinhamento', [['centro', 'centro'], ['esquerda', 'esquerda']])}
        ${grupo('Posição do bloco', 'posicao', [['cima', 'em cima'], ['meio', 'no meio'], ['baixo', 'embaixo']])}
        ${grupo('Caixa alta', 'caixaAlta', [[false, 'como digitado'], [true, 'TUDO MAIÚSCULO']])}
        ${grupo('Logo no topo', 'logo', [[true, 'com logo'], [false, 'sem logo']])}
        ${grupo('Card do autor', 'autor', [[true, 'com card'], [false, 'sem card']])}

        <div class="linha" style="margin-top:14px">
          <div style="flex:1">
            <label for="mCorpoH">Corpo da headline (px)</label>
            <input type="text" id="mCorpoH" value="${escolhas.corpoHeadline}" />
          </div>
          <div style="flex:1">
            <label for="mCorpoD">Corpo do destaque (px)</label>
            <input type="text" id="mCorpoD" value="${escolhas.corpoDestaque}" />
          </div>
        </div>

        <div id="mLimites" class="tokens"></div>
      </div>

      <div style="width:250px;flex:0 0 250px">
        <label>Prévia</label>
        <!-- position:relative e o quadro absoluto: com display:flex no pai, o
             iframe de 1080px era ESMAGADO para 69px pelo flex-shrink, a arte
             saía numa tira preta e a prévia parecia vazia. -->
        <div id="mPrevia" style="position:relative;width:250px;height:444px;border:1px solid var(--borda);border-radius:8px;overflow:hidden;background:var(--painel-2);font-size:11px;color:var(--suave)">montando…</div>
      </div>
    </div>

    <div class="aviso escondido" id="mRecado"></div>
    <div class="rodape">
      <button class="principal" id="mSalvar">${atual ? 'Salvar' : 'Criar'}</button>
      <button id="mCancelar">Cancelar</button>
    </div>`;

  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  caixa.querySelector('#mCancelar').onclick = fechar;

  const q = (sel) => caixa.querySelector(sel);

  // ----------------------------------------------------- prévia da configuração
  //
  // A prévia usa o MESMO caminho da arte (html-preview): é o que garante que o
  // que se escolhe aqui é o que sai depois. Ela roda sem gravar nada — o modelo
  // ainda não existe —, então vai como escolhas soltas.
  let pendente = null;
  const redesenhar = async () => {
    clearTimeout(pendente);
    pendente = setTimeout(async () => {
      const cliente = painel.amostra || painel.dados.clientes[0]?.slug;
      if (!cliente) return;
      try {
        const r = await window.gerador.htmlPreviaModelo({
          slug: cliente,
          escolhas: lerEscolhas(),
          campos: [...campos],
        });
        const alvo = q('#mPrevia');
        alvo.innerHTML = '';
        const quadro = document.createElement('iframe');
        quadro.style.cssText =
          'position:absolute;top:0;left:0;width:1080px;height:1920px;border:0;' +
          'transform:scale(0.2315);transform-origin:top left';
        alvo.appendChild(quadro);
        quadro.srcdoc = r.html;
      } catch (e) {
        q('#mPrevia').textContent = 'prévia indisponível: ' + e.message;
      }
    }, 120);
  };

  const lerEscolhas = () => ({
    ...escolhas,
    corpoHeadline: Number(q('#mCorpoH').value) || opcoes.padrao.corpoHeadline,
    corpoDestaque: Number(q('#mCorpoD').value) || opcoes.padrao.corpoDestaque,
  });

  // Os grupos são botões de escolha única: clicar acende um e apaga os outros.
  for (const bloco of caixa.querySelectorAll('[data-grupo]')) {
    const chave = bloco.dataset.grupo;
    for (const b of bloco.querySelectorAll('button')) {
      b.onclick = () => {
        const v = b.dataset.valor;
        escolhas[chave] = v === 'true' ? true : v === 'false' ? false : v;
        for (const o of bloco.querySelectorAll('button')) o.classList.remove('ativo');
        b.classList.add('ativo');
        void redesenhar();
      };
    }
  }

  const desenharLimites = () => {
    const alvo = q('#mLimites');
    alvo.innerHTML = '<div class="rotulo-secao" style="margin-top:14px">limite de caracteres</div>';
    for (const c of opcoes.campos.filter((x) => campos.has(x.slot))) {
      const linha = document.createElement('div');
      linha.className = 'linha-token';
      const rot = document.createElement('label');
      rot.textContent = c.slot + (c.uma_linha ? ' (uma linha)' : '');
      const campo = document.createElement('input');
      campo.type = 'text';
      campo.value = limites[c.slot] || c.max;
      campo.dataset.slot = c.slot;
      campo.onchange = () => { limites[c.slot] = campo.value; };
      linha.append(rot, campo, document.createElement('span'));
      alvo.appendChild(linha);
    }
  };

  for (const b of caixa.querySelectorAll('#mCampos button')) {
    b.onclick = () => {
      const c = b.dataset.campo;
      if (campos.has(c)) campos.delete(c);
      else campos.add(c);
      b.classList.toggle('ativo', campos.has(c));
      desenharLimites();
      void redesenhar();
    };
  }

  q('#mCorpoH').onchange = redesenhar;
  q('#mCorpoD').onchange = redesenhar;
  desenharLimites();
  void redesenhar();

  q('#mSalvar').onclick = async () => {
    const recado = q('#mRecado');
    const pedido = {
      codigo: atual ? atual.codigo : q('#mCodigo').value.trim() || q('#mCodigo').placeholder,
      nome: q('#mNome').value.trim(),
      escolhas: lerEscolhas(),
      campos: [...campos],
      limites,
    };
    try {
      if (atual) await window.gerador.editarModelo(pedido);
      else await window.gerador.criarModelo(pedido);
      fechar();
      await carregarPainel();
    } catch (e) {
      recado.textContent = e.message;
      recado.className = 'aviso erro';
      recado.classList.remove('escondido');
    }
  };
}

$$('btNovoModelo').onclick = () => void abrirFolhaModelo(null);
$$('btNovoCliente').onclick = () => abrirFolhaCliente(null);
$$('btAtualizarPainel').onclick = () => {
  painel.forcarDemandas = true;
  void carregarPainel();
};
const trocarFiltroDemandas = (minhas) => {
  painel.minhas = minhas;
  localStorage.setItem('demandasMinhas', minhas ? 'sim' : 'nao');
  void buscarDemandas();
};
$$('btDemandasPainel').onclick = () => trocarFiltroDemandas(true);
$$('btTodasDemandas').onclick = () => trocarFiltroDemandas(false);
$$('btVoltarPainel').onclick = voltarAoPainel;

$$('btVerModelos').onclick = () => {
  // Gira entre os clientes: a miniatura mostra o modelo com a identidade de um
  // deles, e ver o mesmo modelo em duas marcas é o que prova que ele é universal.
  const cs = painel.dados.clientes;
  if (!cs.length) return;
  const i = cs.findIndex((c) => c.slug === painel.amostra);
  painel.amostra = cs[(i + 1) % cs.length].slug;
  localStorage.setItem('amostraModelos', painel.amostra);
  void desenharModelos();
};

// ------------------------------------------------------------------ espaços (Story 10.2)

/** O espaço aberto. O estúdio (app.js) também pergunta, para listar só os clientes dele. */
function espacoAberto() {
  return painel.espaco || 'principal';
}

function desenharSeletorDeEspaco() {
  const e = (painel.dados?.espacos || []).find((x) => x.slug === espacoAberto());
  $$('btEspacoNome').textContent = e?.nome || 'Principal';
  $$('btEspacoCor').style.background = e?.cor || '#111111';
}

/**
 * "Em qual espaço?" — os espaços em cartões, como a troca de equipe do Figma. Ao abrir o app (com mais de
 * um espaço) não tem volta: é escolher. Pelo seletor do painel, Esc e "Voltar ao painel" fecham.
 */
async function abrirEntradaEspaco({ podeVoltar = false } = {}) {
  const tela = $$('entradaEspaco');
  const lista = await window.gerador.espacos().catch(() => [{ slug: 'principal', nome: 'Principal', cor: '#111111', clientes: 0 }]);
  const lembrado = localStorage.getItem('espaco');
  const atual = podeVoltar ? espacoAberto() : lista.find((e) => e.slug === lembrado)?.slug || 'principal';
  const grade = $$('eeGrade');
  grade.innerHTML = '';
  for (const e of lista) {
    const b = document.createElement('button');
    b.className = 'ee-cartao' + (e.slug === atual ? ' atual' : '');
    b.dataset.espaco = e.slug;
    b.innerHTML = capaDoEspaco(e) + (e.slug === lembrado ? '<span class="ee-selo">último</span>' : '') +
      `<span class="ee-base"><span class="ee-cor" style="background:${e.cor}">${escaparTexto(e.nome.slice(0, 1).toUpperCase())}</span>` +
      `<span class="ee-txt"><b>${escaparTexto(e.nome)}</b><small>${e.clientes} cliente${e.clientes === 1 ? '' : 's'}</small></span></span>`;
    b.title = 'Clique para entrar · botão direito para editar nome e capa';
    b.onclick = () => (grade.classList.contains('editando') ? b.replaceWith(formularioDoEspaco(e, b, podeVoltar)) : entrarNoEspaco(e.slug));
    // como no Figma: o botão direito edita sem passar pelo "Editar espaços"
    b.oncontextmenu = (ev) => { ev.preventDefault(); b.replaceWith(formularioDoEspaco(e, b, podeVoltar)); };
    grade.appendChild(b);
  }
  grade.appendChild(cartaoNovoEspaco());
  grade.classList.remove('editando');
  $$('eeEditar').textContent = 'Editar espaços';
  $$('eeEditar').onclick = () => {
    const editando = grade.classList.toggle('editando');
    $$('eeEditar').textContent = editando ? 'Pronto' : 'Editar espaços';
    $$('eeDica').textContent = editando ? 'Clique num espaço para renomear, trocar a cor ou apagar.' : podeVoltar ? 'Esc volta ao painel.' : 'Enter abre o último espaço.';
  };

  const fechar = () => { tela.classList.add('escondido'); document.removeEventListener('keydown', teclas, true); };
  const teclas = (ev) => {
    if (ev.key === 'Escape' && podeVoltar && !tela.classList.contains('escondido')) { ev.preventDefault(); fechar(); }
  };
  if (tela.teclas) document.removeEventListener('keydown', tela.teclas, true); // redesenhada: um ouvinte só
  document.addEventListener('keydown', teclas, true);
  tela.teclas = teclas;
  tela.fechar = fechar;
  $$('eeFechar').classList.toggle('escondido', !podeVoltar);
  $$('eeFechar').onclick = fechar;
  $$('eeDica').textContent = podeVoltar ? 'Esc volta ao painel.' : 'Enter abre o último espaço.';
  tela.classList.remove('escondido');
  grade.querySelector('.ee-cartao.atual')?.focus();
}

/**
 * A capa do cartão (22/10/2026, a referência dele: a grade de arquivos do Figma). Com imagem, ela cobre a
 * área; sem, a cor do espaço em degradê com a inicial grande.
 */
function capaDoEspaco(e) {
  if (e.capaCaminho) return `<span class="ee-capa"><img src="${arquivoUrl(e.capaCaminho)}" alt="" /></span>`;
  return `<span class="ee-capa sem-imagem" style="--cor:${e.cor}"><span>${escaparTexto(e.nome.slice(0, 1).toUpperCase())}</span></span>`;
}

/**
 * Editar um espaço (Story 10.3): nome e cor no próprio cartão. Apagar só o vazio — o núcleo recusa o que
 * tem cliente e o espaço principal, com a frase do porquê. Apagar pede confirmação no próprio botão.
 */
function formularioDoEspaco(e, cartao, podeVoltar) {
  const f = document.createElement('div');
  f.className = 'ee-cartao ee-form';
  f.dataset.espaco = e.slug;
  f.innerHTML = '<b>Editar espaço</b>' +
    '<div class="ee-capa-ed" id="eeCapaEd"></div>' +
    '<div class="linha"><button id="eeTrocarCapa">Trocar capa</button><button id="eeTirarCapa">Tirar capa</button></div>' +
    '<input type="text" id="eeNomeEd" maxlength="40" />' +
    '<div class="linha"><input type="color" id="eeCorEd" title="A cor do espaço" />' +
    '<button class="principal" id="eeSalvar">Salvar</button><button id="eeCancelarEd">Cancelar</button></div>' +
    // Google POR ESPAÇO (26/10/2026): o espaço pessoal tem a conta Google dele, com o cliente OAuth pessoal
    // (o do espaço principal é interno da organização e bloqueia a conta pessoal). Fica AQUI, com a pasta: ele não
    // achava onde colar o link — só via o login dos Ajustes.
    (e.slug === 'principal' ? '' : '<div class="ee-google"><span class="ee-rot">Google Drive deste espaço</span>' +
      '<span id="eeGoogleEstado" class="sutil">…</span>' +
      '<div class="linha"><button id="eeGoogleConectar">Conectar o Google</button><button id="eeGoogleSair" class="escondido">Desconectar</button>' +
      '<button id="eeGoogleCliente" class="escondido" title="O client_secret_….json do Google Cloud da conta pessoal">Escolher o cliente OAuth pessoal</button></div></div>') +
    // 10.4: o que é do espaço — a pasta do Drive (no principal, a que tem as pastas dos clientes)
    (e.slug === 'principal' ? '<label class="ee-rot">Pasta do Drive onde ficam os seus clientes (opcional)<input type="text" id="eeDriveEd" placeholder="https://drive.google.com/drive/folders/…" title="Dentro dela, uma pasta por cliente. É para lá que a arte vai quando você clica em Enviar" /></label>' : '<label class="ee-rot">Link da pasta do Drive (a que tem a "Posts")<input type="text" id="eeDriveEd" placeholder="https://drive.google.com/drive/folders/…" title="Ao enviar, a arte vai para a subpasta Posts desta pasta, em &quot;data título&quot;" /></label>') +
    // 10.5: as demandas deste espaço vêm do app-design, por esta pasta
    (e.slug === 'principal' ? '' : '<label class="ee-rot">Link da pasta das demandas (app-design)<input type="text" id="eeDemandasEd" placeholder="https://drive.google.com/drive/folders/…" title="O app-design publica cada demanda aqui; o painel lista e o estúdio monta" /></label>') +
    (e.slug === 'principal' ? '' : `<div class="linha"><button id="eeApagar" title="${e.clientes ? 'Tem cliente: mude os clientes de espaço antes' : 'Apagar este espaço vazio'}">Apagar espaço</button></div>`) +
    '<span class="ee-erro" id="eeErroEd"></span>';
  f.querySelector('#eeNomeEd').value = e.nome;
  // a capa vale na hora (como a troca de imagem no Figma); o nome, a cor e a pasta, no Salvar
  let capaAtual = e;
  const desenharCapa = () => {
    f.querySelector('#eeCapaEd').innerHTML = capaDoEspaco({ ...capaAtual, cor: f.querySelector('#eeCorEd').value, nome: f.querySelector('#eeNomeEd').value || e.nome });
    f.querySelector('#eeTirarCapa').disabled = !capaAtual.capaCaminho;
  };
  f.querySelector('#eeTrocarCapa').onclick = async () => {
    try {
      const caminho = await window.gerador.escolherArquivo('Escolher a capa do espaço');
      if (!caminho) return;
      capaAtual = await window.gerador.espacoCapa({ slug: e.slug, caminho });
      desenharCapa();
    } catch (err) { erro(err); }
  };
  f.querySelector('#eeTirarCapa').onclick = async () => {
    try { capaAtual = await window.gerador.espacoCapa({ slug: e.slug, caminho: null }); desenharCapa(); } catch (err) { erro(err); }
  };
  f.querySelector('#eeCorEd').value = e.cor;
  desenharCapa();
  f.querySelector('#eeCorEd').oninput = desenharCapa;
  if (e.slug !== 'principal') desenharGoogleDoEspaco(f, e, (err) => { f.querySelector('#eeErroEd').textContent = err.message; });
  if (e.drive?.pasta) f.querySelector('#eeDriveEd').value = `https://drive.google.com/drive/folders/${e.drive.pasta}`;
  if (e.demandas?.pasta) f.querySelector('#eeDemandasEd').value = `https://drive.google.com/drive/folders/${e.demandas.pasta}`;
  // redesenha os cartões e o painel atrás (o seletor do topo mostra o nome e a cor novos)
  const recarregar = async () => {
    await abrirEntradaEspaco({ podeVoltar });
    void carregarPainel();
  };
  const erro = (err) => { f.querySelector('#eeErroEd').textContent = err.message; };
  const salvar = async () => {
    try {
      await window.gerador.espacoRenomear({ slug: e.slug, nome: f.querySelector('#eeNomeEd').value, cor: f.querySelector('#eeCorEd').value });
      const drive = f.querySelector('#eeDriveEd');
      const demandas = f.querySelector('#eeDemandasEd');
      await window.gerador.espacoConfigurar({ slug: e.slug, ...(drive ? { drive: drive.value.trim() } : {}), ...(demandas ? { demandas: demandas.value.trim() } : {}) });
      await recarregar();
    } catch (err) { erro(err); }
  };
  f.querySelector('#eeSalvar').onclick = () => void salvar();
  f.querySelector('#eeNomeEd').onkeydown = (ev) => { if (ev.key === 'Enter') void salvar(); if (ev.key === 'Escape') { ev.stopPropagation(); f.replaceWith(cartao); } };
  f.querySelector('#eeCancelarEd').onclick = () => (capaAtual !== e ? void abrirEntradaEspaco({ podeVoltar }) : f.replaceWith(cartao));
  const apagar = f.querySelector('#eeApagar');
  if (apagar) {
    apagar.onclick = async () => {
      if (apagar.dataset.confirmar !== '1') { apagar.dataset.confirmar = '1'; apagar.textContent = 'Apagar mesmo?'; return; }
      try {
        await window.gerador.espacoRemover(e.slug);
        if (painel.espaco === e.slug) { painel.espaco = 'principal'; localStorage.setItem('espaco', 'principal'); }
        if (localStorage.getItem('espaco') === e.slug) localStorage.setItem('espaco', 'principal');
        await recarregar();
      } catch (err) { erro(err); }
    };
  }
  setTimeout(() => f.querySelector('#eeNomeEd').focus(), 0);
  return f;
}

function entrarNoEspaco(slug) {
  painel.espaco = slug;
  localStorage.setItem('espaco', slug);
  const tela = $$('entradaEspaco');
  if (tela.fechar) tela.fechar(); else tela.classList.add('escondido');
  painel.selecionadas = new Set(); // a marcação do lote é de demandas do espaço principal
  void carregarPainel();
}

/**
 * O Google do espaço pessoal no formulário (26/10/2026): a conta conectada, ou o que falta — o cliente
 * OAuth pessoal primeiro (sem ele, o Google bloqueia a conta pessoal), depois o login.
 */
function desenharGoogleDoEspaco(f, e, erro) {
  const estado = f.querySelector('#eeGoogleEstado');
  const conectar = f.querySelector('#eeGoogleConectar');
  const sair = f.querySelector('#eeGoogleSair');
  const cliente = f.querySelector('#eeGoogleCliente');
  const mostrar = (g) => {
    estado.textContent = !g.temCliente ? 'Falta o cliente OAuth do Google (o GUIA-DA-IA.md explica como criar).'
      : g.conectado ? `Conectado como ${g.conta || 'conta pessoal'}.` : 'Não conectado — conecte com a sua conta pessoal.';
    cliente.classList.toggle('escondido', g.temCliente);
    conectar.classList.toggle('escondido', !g.temCliente || g.conectado);
    sair.classList.toggle('escondido', !g.conectado);
  };
  const atualizar = () => window.gerador.googleEstado(e.slug).then(mostrar).catch(erro);
  cliente.onclick = async () => {
    try {
      const arquivo = await window.gerador.escolherArquivo('O client_secret do Google Cloud (conta pessoal)', { extensoes: ['json'], nome: 'JSON do Google Cloud' });
      if (arquivo) mostrar(await window.gerador.googleClientePessoal({ arquivo, espaco: e.slug }));
    } catch (err) { erro(err); }
  };
  conectar.onclick = async () => {
    conectar.disabled = true;
    estado.textContent = 'Abrindo o navegador — escolha a conta pessoal e autorize…';
    try { mostrar(await window.gerador.googleEntrar(e.slug)); } catch (err) { erro(err); void atualizar(); } finally { conectar.disabled = false; }
  };
  sair.onclick = async () => { try { mostrar(await window.gerador.googleSair(e.slug)); } catch (err) { erro(err); } };
  void atualizar();
}

/** O cartão "+ Novo espaço": vira o formulário (nome e cor) no lugar, e criar já entra no espaço novo. */
function cartaoNovoEspaco() {
  const b = document.createElement('button');
  b.className = 'ee-cartao novo';
  b.id = 'eeNovo';
  b.innerHTML = '<span class="ee-capa sem-imagem novo"><span>+</span></span><span class="ee-base"><span class="ee-cor">+</span><span class="ee-txt"><b>Novo espaço</b><small>ex.: loja</small></span></span>';
  b.onclick = () => {
    const f = document.createElement('div');
    f.className = 'ee-cartao novo ee-form';
    f.innerHTML = '<b>Novo espaço</b>' +
      '<input type="text" id="eeNome" placeholder="Nome do espaço" maxlength="40" />' +
      '<div class="linha"><input type="color" id="eeCor" value="#0066ff" title="A cor do espaço" />' +
      '<button class="principal" id="eeCriar">Criar</button><button id="eeCancelar">Cancelar</button></div>' +
      '<span class="ee-erro" id="eeErro"></span>';
    b.replaceWith(f);
    const nome = f.querySelector('#eeNome');
    nome.focus();
    const criar = async () => {
      try {
        const e = await window.gerador.espacoCriar({ nome: nome.value, cor: f.querySelector('#eeCor').value });
        entrarNoEspaco(e.slug);
      } catch (err) {
        f.querySelector('#eeErro').textContent = err.message;
      }
    };
    f.querySelector('#eeCriar').onclick = () => void criar();
    nome.onkeydown = (ev) => { if (ev.key === 'Enter') void criar(); };
    f.querySelector('#eeCancelar').onclick = () => f.replaceWith(cartaoNovoEspaco());
  };
  return b;
}

$$('btEspaco').onclick = () => void abrirEntradaEspaco({ podeVoltar: true });

/** Ao abrir: com um espaço só (o espaço principal), direto ao painel; com mais, a pergunta. */
async function iniciarPainel() {
  const lista = await window.gerador.espacos().catch(() => []);
  if (!lista.some((e) => e.slug === painel.espaco)) painel.espaco = 'principal';
  if (lista.length > 1) await abrirEntradaEspaco();
  else void carregarPainel();
}

void iniciarPainel();
