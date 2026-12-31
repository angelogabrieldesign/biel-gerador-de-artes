'use strict';

/**
 * O EDITOR DE MODELO (Epic 003 e 004). Separado de painel.js em 26/09/2026: com o editor "tipo
 * Canva" (texto, logo, card, camadas, guias, alinhar — e os pacotes que ele pediu depois:
 * organizar, formas, texto completo, área de trabalho) a função passava de 600 linhas dentro do
 * arquivo do painel. Continua script comum: usa `painel`, `carregarPainel`, `avisoEmFolha` e
 * `abrirFolhaDuplicar` do painel.js, carregado antes.
 */

// ------------------------------------------------------------ editor de modelo

// Ícones dos botões de alinhar (traço + caixa, como no Figma e no Canva).
const svgAlinhar = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${d}</svg>`;
const ICONE_ALINHAR = {
  esquerda: svgAlinhar('<path d="M4 3v18"/><rect x="7" y="7" width="12" height="10" rx="1.5"/>'),
  'centro-h': svgAlinhar('<path d="M12 3v18"/><rect x="5" y="7" width="14" height="10" rx="1.5"/>'),
  direita: svgAlinhar('<path d="M20 3v18"/><rect x="5" y="7" width="12" height="10" rx="1.5"/>'),
  topo: svgAlinhar('<path d="M3 4h18"/><rect x="7" y="7" width="10" height="12" rx="1.5"/>'),
  'meio-v': svgAlinhar('<path d="M3 12h18"/><rect x="7" y="5" width="10" height="14" rx="1.5"/>'),
  base: svgAlinhar('<path d="M3 20h18"/><rect x="7" y="5" width="10" height="12" rx="1.5"/>'),
};

// Copiar/colar entre modelos (pacote "organizar", 26/09/2026): fica fora do editor, então o que
// foi copiado num modelo cola em outro.
let areaDeTransferencia = null;

// Os modos de mesclagem do estúdio (app.js carrega antes), em lista plana para o <select>.
const MODOS_DO_EDITOR = MODOS.flatMap(([, l]) => l);
const ROTULO_BLOCO = { texto: 'Texto', logo: 'Logo', autor: 'Card do autor', rodape: 'Rodapé', topo: 'Topo (logo e selo)', progresso: 'Barra de progresso', seta: 'Seta' };

/**
 * O editor de modelo (Story 3.3, Epic 003, 24/09/2026). Pedido dele: "uma forma de editar o
 * layout/modelo já criado manualmente e deixar salvo" — arrastar e redimensionar.
 *
 * A arte é a prévia viva do estúdio (o HTML real do modelo num iframe); por cima, uma caixa por
 * bloco (`data-elemento`). As mudanças entram como CSS injetado — remontar reembutiria a foto a
 * cada passo do arrasto. O TEXTO não ganha `top`: move pela âncora (o comando "ancora" da prévia),
 * e continua fugindo do card do autor como no PNG.
 */
async function abrirEditorModelo(m, { posicao, novoTexto = false, aoFechar = null } = {}) {
  let d;
  try {
    d = await window.gerador.modeloParaEditor({ codigo: m.codigo, slug: painel.amostra, posicao });
  } catch (e) {
    return avisoEmFolha(`Não abri o editor: ${escaparTexto(e.message)}`);
  }
  // Pediu a capa e veio outra posição: o processo do app é mais velho que a tela (28/09/2026) —
  // dizer isso, em vez de abrir o miolo calado.
  if (posicao && d.posicao !== posicao) {
    return avisoEmFolha(`O Biel está com uma versão antiga carregada e não abriu a ${posicao}. Feche o app de vez (Cmd+Q no Mac) e abra de novo.`);
  }
  // Todo modelo abre para edição desde 29/09/2026 — o calibrado no Figma também ("editar os
  // modelos já prontos sem duplicar"); o original fica guardado no núcleo.

  const W = d.largura;
  const H = d.altura;
  // Zoom (pacote "área de trabalho", 26/09/2026): `k` muda; o "ajustar" é o que cabe na janela.
  // Um palpite para montar; depois de montada, a conta é pela sobra de verdade do palco.
  let kAjustado = Math.min((window.innerHeight - 226) / H, (window.innerWidth - 540) / W, 0.6);
  let k = kAjustado;
  let layout = JSON.parse(JSON.stringify(d.layout || {}));
  // Epic 004 (25/09/2026): os elementos que o editor ADICIONA (retângulo com cor ou degradê). A
  // posição deles mora no próprio elemento, não no layout — o HTML do modelo não os tem.
  let adicionados = JSON.parse(JSON.stringify(d.adicionados || []));
  // Pacote "texto completo" (26/09/2026): estilo de cada texto, por campo.
  let estilos = JSON.parse(JSON.stringify(d.estilos || {}));
  let campoEmEstilo = null;
  const eAdicionado = (el) => adicionados.some((a) => a.id === el);
  const blocos = () => [...d.elementos, ...adicionados.map((a) => a.id)];
  const NOME_DO_TIPO = { retangulo: 'Retângulo', elipse: 'Círculo', logo: 'Logo', card: 'Card', linha: 'Linha', imagem: 'Imagem', foto: 'Foto do cliente', arroba: '@ do cliente' };
  const rotulo = (el) => {
    const a = adicionados.find((x) => x.id === el);
    if (!a) return ROTULO_BLOCO[el] || el;
    if (a.tipo === 'texto') return a.slot.startsWith('titulo_') ? `Título ${a.slot.split('_')[1]}` : `Apoio ${a.slot.split('_')[1]}`;
    const tipoDe = (x) => (x.tipo === 'retangulo' && x.forma === 'elipse' ? 'elipse' : x.tipo);
    const iguais = adicionados.filter((x) => tipoDe(x) === tipoDe(a));
    return iguais.length > 1 ? `${NOME_DO_TIPO[tipoDe(a)]} ${iguais.indexOf(a) + 1}` : NOME_DO_TIPO[tipoDe(a)];
  };
  // Guias de alinhamento (Story 4.4): as linhas que o arrasto encaixou agora.
  let guiasAtivas = [];

  /**
   * Seleção de VÁRIOS (pacote "organizar", 26/09/2026): Shift soma ou tira; clicar num membro de
   * grupo seleciona o grupo. `selecionado` continua sendo o principal (o do painel).
   */
  let selecao = [];
  const doAdicionado = (el) => adicionados.find((a) => a.id === el);
  const grupoDe = (el) => {
    const a = doAdicionado(el);
    return a?.grupo ? adicionados.filter((x) => x.grupo === a.grupo).map((x) => x.id) : [el];
  };
  const travado = (el) => doAdicionado(el)?.travado === true;
  function selecionar(el, somar = false) {
    if (!el) { selecao = []; selecionado = null; return; }
    const g = grupoDe(el);
    if (somar) selecao = selecao.includes(el) ? selecao.filter((x) => !g.includes(x)) : [...new Set([...selecao, ...g])];
    else selecao = g;
    selecionado = selecao.includes(el) ? el : selecao[selecao.length - 1] || null;
  }
  // Quem mexer em `selecionado` direto (botões antigos) continua funcionando: a seleção acompanha.
  const sincronizarSelecao = () => {
    const existe = new Set(blocos());
    selecao = selecao.filter((id) => existe.has(id));
    if (selecionado && !existe.has(selecionado)) selecionado = selecao[selecao.length - 1] || null;
    if (selecionado && !selecao.includes(selecionado)) selecao = grupoDe(selecionado);
    if (!selecionado) selecao = [];
  };
  const historico = [];
  // Refazer (Story 8.20): o que o desfazer tirou, até a próxima mudança.
  const refeitos = [];
  let selecionado = null;
  let alterado = false;
  let medidas = {};

  const folha = document.createElement('div');
  folha.className = 'folha editor-modelo';
  folha.innerHTML = `
    <div class="caixa larga ed-caixa">
      <header class="muro-topo ed-topo">
        <span class="moldura-biel" data-biel></span>
        <div class="trilha"><span>Modelos</span><h3>${escaparTexto(d.nome)}</h3><small class="subtitulo">${escaparTexto(d.codigo)} · ${W}×${H}</small></div>
        <div class="rodape">
          <button id="edDesfazer" title="Desfazer (Cmd+Z)" class="so-icone" aria-label="Desfazer"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6 4 11l5 5M4 11h10a6 6 0 0 1 0 12h-1"/></svg></button>
          <button id="edRefazer" title="Refazer (Shift+Cmd+Z)" class="so-icone" aria-label="Refazer"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6 5 5-5 5M20 11H10a6 6 0 0 0 0 12h1"/></svg></button>
          <button id="edOriginal" class="${d.temOriginal ? '' : 'escondido'}" title="Desfaz TODAS as edições deste modelo, desde a primeira">Voltar ao original</button>
          <button id="edFechar">Fechar</button>
          <button class="acao" id="edSalvar">Salvar modelo</button>
        </div>
      </header>
      <div class="ed-adicionar" role="toolbar" aria-label="Adicionar ao modelo">
        <button id="edMaisTitulo" title="Um campo novo de título: a copy preenche no estúdio"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M12 6v13"/></svg><span>Título</span></button>
        <button id="edMaisApoio" title="Um campo novo de texto de apoio: a copy preenche no estúdio"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg><span>Apoio</span></button>
        <button id="edMaisFoto" title="A foto do cliente num recorte (a que o estúdio escolhe para a peça)"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m4 18 5-6 4 4 3-3 4 4"/><circle cx="15.5" cy="8.5" r="1.4"/></svg><span>Foto</span></button>
        <button id="edMaisLogo" title="A logo do cliente, onde você quiser"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/></svg><span>Logo</span></button>
        <button id="edMaisRet" title="Um retângulo novo, na cor da marca — vira degradê no painel"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="12" rx="1.5"/></svg><span>Retâng.</span></button>
        <button id="edMaisCirculo" title="Um círculo na cor da marca"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg><span>Círculo</span></button>
        <button id="edMaisLinha" title="Uma linha, com seta se quiser"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 20 4"/></svg><span>Linha</span></button>
        <button id="edMaisImagem" title="Selo, ícone, textura ou foto (PNG/JPG) — recorta em círculo"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9" r="2"/></svg><span>Imagem</span></button>
        <button id="edMaisCard" title="O card do cliente (foto, nome e @), onde você quiser"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="12" height="15" rx="2"/><path d="M5 7v12a2 2 0 0 0 2 2h9"/></svg><span>Card</span></button>
      </div>
      <div class="ed-coluna">
      <div class="ed-rolagem">

      <div class="ed-palco" style="width:${Math.round(W * k)}px;height:${Math.round(H * k)}px">
        <iframe class="ed-arte" style="width:${W}px;height:${H}px;transform:scale(${k})"></iframe>
        ${H > W ? `<div class="ed-guia" style="top:${((H - W) / 2) * k}px;height:${W * k}px" title="o que aparece no grid do perfil"></div>` : ''}
        <div class="ed-grade"></div>
        <div class="ed-tercos escondido"></div>
        <div class="ed-reguas"></div>
        <div class="ed-camada"></div>
      </div>
      </div>
      <div class="ed-barra">
        <button id="edZoomMenos" title="Diminuir (Cmd −)">−</button>
        <span id="edZoomValor" class="ed-zoom-valor"></span>
        <button id="edZoomMais" title="Aumentar (Cmd +)">+</button>
        <button id="edZoomAjustar" title="Caber na janela (Cmd 0)">Ajustar</button>
        <span class="ed-sep"></span>
        <button id="edVerGrade" title="Grade — ligada, o arrasto encaixa nela">Grade</button>
        <select id="edPassoGrade" title="Tamanho da grade (px da arte)">${[20, 40, 60, 120].map((p) => `<option value="${p}">${p}px</option>`).join('')}</select>
        <button id="edVerReguas" title="Réguas com a medida da arte">Réguas</button>
        <button id="edVerTercos" title="Terços: as linhas da regra dos terços (só na tela)">Terços</button>
        <span class="ed-sep"></span>
        <select id="edCliente" title="Ver o modelo com a identidade de outro cliente"></select>
        ${(d.posicoes || []).length > 1 ? `<span class="ed-sep"></span><span class="ed-posicoes" title="Carrossel: o 1º quadro usa a capa, o último usa o final, os do meio usam o miolo">${d.posicoes.map((p) => `<button data-posicao="${p}" class="${p === d.posicao ? 'principal' : ''}">${/^card-\d+$/.test(p) ? `Card ${p.slice(5)}` : p === 'miolo' && d.posicoes.some((x) => /^card-/.test(x)) ? 'Card 2' : { capa: 'Capa', miolo: 'Miolo', final: 'Final', 'so-texto': 'Só texto' }[p]}</button>`).join('')}</span>` : ''}
      </div>
      </div>
      <div class="ed-lado">
        <div class="subtitulo ed-dica">Clique num bloco, arraste, puxe o canto · setas movem 1 px (Shift: 10 px)</div>
        ${d.usos.pecas ? `<div class="aviso atencao" style="margin-top:10px">Usado em ${d.usos.pecas} peça(s) de ${d.usos.clientes} cliente(s). Salvar muda as PRÓXIMAS peças com este modelo.</div>` : ''}
        <label class="ed-titulo-blocos">Blocos <button id="edVerCentro" class="ed-ver-centro" title="Linhas fixas no centro da arte">+ centro</button></label>
        <div class="ed-blocos"></div>
        <label>Camadas <span class="subtitulo">— o de cima fica na frente</span></label>
        <div class="ed-camadas"></div>
        <div class="ed-alinhar escondido">
          <label>Alinhar na arte</label>
          <div class="ed-alinhar-botoes">
            <button data-alinhar="esquerda" title="Encosta na esquerda">${ICONE_ALINHAR.esquerda}</button>
            <button data-alinhar="centro-h" title="Centro na horizontal">${ICONE_ALINHAR['centro-h']}</button>
            <button data-alinhar="direita" title="Encosta na direita">${ICONE_ALINHAR.direita}</button>
            <button data-alinhar="topo" title="Encosta no topo">${ICONE_ALINHAR.topo}</button>
            <button data-alinhar="meio-v" title="Centro na vertical">${ICONE_ALINHAR['meio-v']}</button>
            <button data-alinhar="base" title="Encosta na base">${ICONE_ALINHAR.base}</button>
            <label class="ed-margem" title="Distância da borda nos alinhamentos de borda">margem<input type="number" id="edMargem" min="0" max="500" value="0"></label>
          </div>
        </div>
        <div class="ed-campos"></div>
        <div id="edAviso"></div>
      </div>
    </div>`;
  document.body.appendChild(folha);
  porBiel(folha);

  const $e = (sel) => folha.querySelector(sel);
  const arte = $e('.ed-arte');
  // A arte inteira com 24 px de respiro (o padding do .ed-rolagem): a barra de baixo quebra em duas linhas
  // quando o modelo tem posições ou a janela é estreita, e uma conta fixa cortava o pé da arte.
  {
    const sobra = $e('.ed-rolagem');
    kAjustado = Math.max(0.1, Math.min((sobra.clientHeight - 48) / H, (sobra.clientWidth - 48) / W, 0.6));
    k = kAjustado;
    $e('.ed-palco').style.cssText = `width:${Math.round(W * k)}px;height:${Math.round(H * k)}px`;
    arte.style.transform = `scale(${k})`;
    const guia = $e('.ed-guia');
    if (guia) guia.style.cssText = `top:${((H - W) / 2) * k}px;height:${W * k}px`;
  }
  const camada = $e('.ed-camada');
  const aviso = (texto, tipo = 'bom') => { $e('#edAviso').innerHTML = texto ? `<div class="aviso ${tipo}" style="margin-top:10px">${texto}</div>` : ''; };

  const doc = () => arte.contentDocument;
  const retrato = () => JSON.stringify({ layout, adicionados, estilos });
  const empilhar = () => { historico.push(retrato()); refeitos.length = 0; alterado = true; };

  /** Estilo dos textos na arte, sem remontar: um <style> próprio, com o mesmo CSS do PNG. */
  async function aplicarEstilos() {
    const css = await window.gerador.cssDosEstilos(estilos);
    const dc = doc();
    if (!dc) return;
    let st = dc.getElementById('editor-estilos');
    if (!st) { st = dc.createElement('style'); st.id = 'editor-estilos'; dc.head.appendChild(st); }
    st.textContent = css;
    clearTimeout(pedindo);
    pedindo = setTimeout(() => { medir(); desenhar(); }, 60);
  }
  function mudarEstilo(slot, campos) {
    empilhar();
    const atual = { ...(estilos[slot] || {}), ...campos };
    for (const [c, v] of Object.entries(atual)) if (v === undefined || v === '' || v === null) delete atual[c];
    if (Object.keys(atual).length) estilos[slot] = atual;
    else delete estilos[slot];
    void aplicarEstilos();
  }

  /**
   * Os controles de estilo de UM texto. `completo`: cor, fonte, peso, tamanho, alinhamento e caixa
   * alta (texto do modelo); sem ele, só o que o texto adicionado ainda não tinha.
   */
  function painelDeEstilo(caixa, slot, completo) {
    const e = estilos[slot] || {};
    const pesos = Object.entries(NOME_DO_PESO).map(([p, nome]) => `<option value="${p}" ${Number(p) === e.peso ? 'selected' : ''}>${nome}</option>`).join('');
    caixa.innerHTML = `
      ${completo ? `
        <div class="subtitulo">Cor</div><div data-es="cor"></div>
        <div class="linha solta">
          ${[['', 'Fonte do modelo'], ['headline', 'Título'], ['body', 'Texto'], ['destaque', 'Destaque']].map(([v, t]) => `<button data-es-fonte="${v}" class="${(e.fonte || '') === v ? 'principal' : ''}">${t}</button>`).join('')}
        </div>
        <div class="ed-numeros">
          <label>tamanho<input type="number" data-es-num="corpo" min="8" max="400" placeholder="do modelo" value="${e.corpo || ''}"></label>
          <label>peso<select data-es-peso><option value="">do modelo</option>${pesos}</select></label>
        </div>
        <div class="linha solta">
          ${[['', 'do modelo'], ['esquerda', '⟸'], ['centro', '≡'], ['direita', '⟹']].map(([v, t]) => `<button data-es-alinha="${v}" class="${(e.alinhamento || '') === v ? 'principal' : ''}">${t}</button>`).join('')}
          <select data-es-caixa><option value="">Aa do modelo</option><option value="sim" ${e.caixaAlta === true ? 'selected' : ''}>CAIXA ALTA</option><option value="nao" ${e.caixaAlta === false ? 'selected' : ''}>normal</option></select>
        </div>` : ''}
      <label>Espaço entre letras <span class="subtitulo">${((e.letra || 0) / 100).toFixed(2)}em</span><input type="range" data-es-num="letra" min="-20" max="60" value="${e.letra || 0}"></label>
      <label>Espaço entre linhas <span class="subtitulo">${e.linha ? (e.linha / 100).toFixed(2) : 'do modelo'}</span><input type="range" data-es-num="linha" min="60" max="250" value="${e.linha || 115}"></label>
      <div class="linha solta">
        <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-es-sombra style="width:auto" ${e.sombra ? 'checked' : ''}> sombra no texto</label>
      </div>
      <label>Contorno <span class="subtitulo">${e.contorno?.espessura || 0}px</span><input type="range" data-es-num="contorno" min="0" max="10" value="${e.contorno?.espessura || 0}"></label>
      ${e.contorno?.espessura ? '<div data-es="contornoCor"></div>' : ''}
      <div class="subtitulo">Cor da *palavra destacada*</div><div data-es="realce"></div>`;
    const com = (cor, alvo, campo, montar) => {
      const linha = amostras(cor, (c) => mudarEstilo(slot, montar(c)));
      const limpar = document.createElement('button');
      limpar.className = 'amostra-modelo';
      limpar.textContent = 'modelo';
      limpar.onclick = () => mudarEstilo(slot, { [campo]: undefined });
      linha.prepend(limpar);
      caixa.querySelector(`[data-es="${alvo}"]`)?.appendChild(linha);
    };
    if (completo) com(e.cor, 'cor', 'cor', (c) => ({ cor: c }));
    com(e.corRealce, 'realce', 'corRealce', (c) => ({ corRealce: c }));
    if (e.contorno?.espessura) com(e.contorno.cor, 'contornoCor', 'contorno', (c) => ({ contorno: { ...e.contorno, cor: c } }));
    for (const b of caixa.querySelectorAll('[data-es-fonte]')) b.onclick = () => mudarEstilo(slot, { fonte: b.dataset.esFonte || undefined });
    for (const b of caixa.querySelectorAll('[data-es-alinha]')) b.onclick = () => mudarEstilo(slot, { alinhamento: b.dataset.esAlinha || undefined });
    caixa.querySelector('[data-es-peso]')?.addEventListener('change', (ev) => mudarEstilo(slot, { peso: Number(ev.target.value) || undefined }));
    caixa.querySelector('[data-es-caixa]')?.addEventListener('change', (ev) => mudarEstilo(slot, { caixaAlta: ev.target.value === 'sim' ? true : ev.target.value === 'nao' ? false : undefined }));
    for (const inp of caixa.querySelectorAll('[data-es-num]')) {
      inp.onchange = () => {
        const v = inp.value === '' ? undefined : Number(inp.value);
        const campo = inp.dataset.esNum;
        if (campo === 'contorno') mudarEstilo(slot, { contorno: v ? { cor: e.contorno?.cor || '#000000', espessura: v } : undefined });
        else if (campo === 'letra') mudarEstilo(slot, { letra: v || undefined });
        else mudarEstilo(slot, { [campo]: v });
      };
    }
    caixa.querySelector('[data-es-sombra]').onchange = (ev) => mudarEstilo(slot, { sombra: ev.target.checked ? { desfoque: 12, alfa: 45, dist: 3 } : undefined });
  }

  /** Redesenha só os elementos adicionados na arte (sem remontar a foto) e mede de novo. */
  async function redesenharAdicionados() {
    const dc = doc();
    if (!dc) return;
    const h = await window.gerador.htmlDosElementos({ lista: adicionados, slug: d.slug, codigo: d.codigo });
    for (const velho of dc.querySelectorAll('[data-adicionado]')) velho.remove();
    const primeiro = dc.body.querySelector('[data-elemento]');
    if (h.atras) {
      if (primeiro) primeiro.insertAdjacentHTML('beforebegin', h.atras);
      // sem bloco do modelo (o do Figma, a tela em branco): DEPOIS da foto de fundo, como o motor faz —
      // no começo do body a foto do cliente cobria o fundo do card (print dele, Vitrine com a Dra. Tau)
      else dc.body.insertAdjacentHTML('beforeend', h.atras);
    }
    if (h.frente) dc.body.insertAdjacentHTML('beforeend', h.frente);
    clearTimeout(pedindo);
    pedindo = setTimeout(() => { medir(); desenhar(); }, 40);
  }

  /** Texto em cima de forma vai para o meio dela (núcleo: texto-na-forma.js). */
  async function prenderTextos() {
    if (adicionados.some((a) => a.tipo === 'texto')) adicionados = await window.gerador.prenderTextos({ lista: adicionados, largura: W, altura: H });
    await redesenharAdicionados();
  }

  /** Posição/tamanho: no elemento, se for adicionado; no layout, se for bloco do modelo. */
  function mudarGeo(el, campos) {
    if (eAdicionado(el)) {
      const a = adicionados.find((x) => x.id === el);
      // Mover o PRÓPRIO texto o solta da forma (29/09/2026); ao soltar o mouse, `prenderTextos`
      // prende de novo se ele caiu em cima de uma — e aí vai para o meio dela.
      if (a.tipo === 'texto' && a.sobre && ('x' in campos || 'y' in campos)) delete a.sobre;
      Object.assign(a, campos);
      void redesenharAdicionados();
    } else {
      layout[el] = { ...(layout[el] || {}), ...campos };
      void aplicar();
    }
  }
  /**
   * Da caixa VISÍVEL (medida) para a posição do elemento: girado, a caixa medida é maior que o
   * elemento, e pôr a borda da caixa no x do elemento o faria pular. Blocos do modelo não giram.
   */
  function paraCoord(id, campos) {
    const a = doAdicionado(id);
    const md = medidas[id];
    // Sem giro, a caixa visível É o elemento: nada a converter — e nada que dependa de uma medida
    // que pode estar velha (a do limbo, 28/09/2026: ver o desvio fixo em arrastar).
    if (!a || !md || !a.rotacao) return campos;
    const r = { ...campos };
    if (r.x !== undefined) r.x = Math.round(a.x + (r.x - md.x));
    if (r.y !== undefined) r.y = Math.round(a.y + (r.y - md.y));
    return r;
  }

  /** Mexe no elemento adicionado selecionado (cor, degradê, canto…) e redesenha. */
  function mudarAdicionado(campos) {
    empilhar();
    const alvo = adicionados.find((a) => a.id === selecionado);
    Object.assign(alvo, campos);
    for (const [c, v] of Object.entries(campos)) if (v === undefined) delete alvo[c];
    void redesenharAdicionados();
  }

  /** Onde cada bloco está AGORA na arte (px da arte). O texto guarda também a linha da âncora. */
  function medir() {
    medidas = {};
    for (const el of blocos()) {
      const no = doc()?.querySelector(`[data-elemento="${el}"]`);
      if (!no) continue;
      const visivel = doc().defaultView.getComputedStyle(no).display !== 'none';
      const r = no.getBoundingClientRect();
      const ancora = el === 'texto' ? (no.querySelector('[data-item="destaque"]') || no.querySelector('[data-item="headline"]') || no) : null;
      medidas[el] = { x: r.left, y: r.top, largura: r.width, altura: r.height, visivel, ancoraY: ancora ? ancora.getBoundingClientRect().top : null, caixa: el === 'texto' ? alturaDaCaixa(no) : null };
    }
  }

  /**
   * A altura da caixa atrás do texto (05/10/2026): a `.faixa`, se o modelo tem uma; senão o fundo
   * dos itens da pilha (o Modelo 02). É o número que o campo "altura" do texto mostra e muda —
   * a mesma conta do ESTICAR (render.js).
   */
  function alturaDaCaixa(pilha) {
    const v = doc().defaultView;
    const faixa = pilha.querySelector('.faixa');
    if (faixa) return v.getComputedStyle(faixa).display === 'none' ? null : Math.round(faixa.getBoundingClientRect().height);
    const comFundo = [...pilha.children].filter((x) => x.getBoundingClientRect().height > 0 && v.getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)');
    if (!comFundo.length) return null;
    const rs = comFundo.map((x) => x.getBoundingClientRect());
    return Math.round(Math.max(...rs.map((r) => r.bottom)) - Math.min(...rs.map((r) => r.top)));
  }

  /** Aplica o layout na arte: CSS dos blocos fixos + âncora do texto. */
  let pedindo = null;
  async function aplicar() {
    const css = await window.gerador.cssDoLayout(layout);
    const dc = doc();
    if (!dc) return;
    let estilo = dc.getElementById('editor-layout');
    if (!estilo) { estilo = dc.createElement('style'); estilo.id = 'editor-layout'; dc.head.appendChild(estilo); }
    estilo.textContent = css;
    const y = layout.texto?.y;
    dc.body.classList.toggle('layout-ancora', Number.isFinite(y));
    arte.contentWindow.postMessage({ tipo: 'ancora', valor: Number.isFinite(y) ? y : null }, '*');
    // setTimeout, não requestAnimationFrame: o navegador PAUSA o rAF com a janela atrás de outra,
    // e o editor ficava sem caixas (achado no teste de tela, 24/09/2026). 40 ms dão tempo de a
    // arte reancorar o texto antes de medir.
    clearTimeout(pedindo);
    // A correção do limite só com a arte PARADA (30/09/2026): medida no meio da reancoragem
    // gravava uma posição intermediária (o ↑ pulava 7 px). Duas medidas iguais, 40 ms apart.
    const medirParado = (tentativas = 0, antes = null) => {
      medir();
      const agora = JSON.stringify(conferirDepois.map((id) => [medidas[id]?.x, medidas[id]?.y, medidas[id]?.ancoraY]));
      if (conferirDepois.length && agora !== antes && tentativas < 10) {
        desenhar();
        pedindo = setTimeout(() => medirParado(tentativas + 1, agora), 40);
        return;
      }
      conferirLimites();
      desenhar();
    };
    pedindo = setTimeout(() => medirParado(), 40);
  }

  /**
   * O bloco do modelo que PAROU num limite (29/09/2026, setas do teclado). O modelo segura o bloco
   * do texto 30 px acima do card do autor; a seta continuava somando por baixo (y 1168, 1178, 1188
   * com o bloco parado em 1065) e o ↑ depois ficava "morto" por vários toques. Depois de mover pelo
   * teclado, o valor guardado vira o que a arte mostra — o limite aparece, não trava.
   */
  let conferirDepois = [];
  function conferirLimites() {
    const ids = conferirDepois;
    conferirDepois = [];
    let mudou = false;
    for (const id of ids) {
      const l = layout[id];
      const md = medidas[id];
      if (!l || !md) continue;
      const visto = { x: md.x, y: id === 'texto' ? md.ancoraY : md.y };
      for (const c of ['x', 'y']) {
        if (Number.isFinite(l[c]) && Number.isFinite(visto[c]) && Math.abs(l[c] - visto[c]) > 1) { l[c] = Math.round(visto[c]); mudou = true; }
      }
    }
    if (mudou) void aplicar();
  }

  function desenhar() {
    sincronizarSelecao();
    camada.innerHTML = '';
    for (const el of blocos()) {
      const md = medidas[el];
      if (!md || !md.visivel) continue;
      const c = document.createElement('div');
      const sel = selecao.includes(el);
      c.className = 'ed-bloco' + (sel ? ' sel' : '') + (travado(el) ? ' travado' : '');
      c.dataset.el = el;
      Object.assign(c.style, { left: `${md.x * k}px`, top: `${md.y * k}px`, width: `${md.largura * k}px`, height: `${md.altura * k}px` });
      const alca = sel && selecao.length === 1 && !travado(el) ? '<span class="ed-alca" title="puxe para redimensionar"></span>' : '';
      c.innerHTML = `<span class="ed-rotulo">${travado(el) ? ICONE_TRAVA.fechada : ''}${escaparTexto(rotulo(el))}</span>${alca}`;
      c.onpointerdown = (e) => {
        if (e.shiftKey) { e.preventDefault(); e.stopPropagation(); selecionar(el, true); desenhar(); return; }
        if (travado(el)) { e.preventDefault(); e.stopPropagation(); selecionar(el); desenhar(); return; }
        arrastar(e, el, e.target.classList.contains('ed-alca') ? 'tamanho' : 'posicao');
      };
      camada.appendChild(c);
    }
    for (const g of guiasAtivas) {
      const linha = document.createElement('div');
      linha.className = `ed-guia-linha ${g.eixo}`;
      linha.style[g.eixo === 'x' ? 'left' : 'top'] = `${g.linha * k}px`;
      camada.appendChild(linha);
    }
    desenharLado();
    desenharCamadas();
  }

  function desenharLado() {
    $e('.ed-alinhar').classList.toggle('escondido', !selecionado);
    $e('.ed-alinhar label').textContent = selecao.length > 1 ? `Alinhar entre os ${selecao.length}` : 'Alinhar na arte';
    $e('.ed-blocos').innerHTML = blocos()
      // apagado (bloco do modelo escondido) fica riscado: é por aqui que ele volta
      .map((el) => `<button data-el="${el}" class="${selecao.includes(el) ? 'ativo' : ''}${layout[el]?.visivel === false ? ' apagado' : ''}" title="${layout[el]?.visivel === false ? 'Apagado desta arte — clique e marque “visível” para voltar' : ''}">${rotulo(el)}${layout[el] ? ' •' : ''}</button>`)
      .join('');
    for (const b of folha.querySelectorAll('.ed-blocos button')) b.onclick = (e) => { selecionar(b.dataset.el, e.shiftKey); desenhar(); };

    const alvo = $e('.ed-campos');
    if (!selecionado) { alvo.innerHTML = '<div class="subtitulo" style="margin-top:12px">Selecione um bloco na arte ou na lista. Shift soma vários.</div>'; return; }
    if (selecao.length > 1) { desenharPainelDeVarios(alvo); return; }
    if (eAdicionado(selecionado)) { desenharPainelDoAdicionado(alvo); return; }
    const l = layout[selecionado] || {};
    const md = medidas[selecionado] || {};
    const valor = (campo) => {
      if (l[campo] !== undefined) return l[campo];
      if (campo === 'y' && selecionado === 'texto') return Math.round(md.ancoraY ?? 0);
      if (campo === 'altura' && selecionado === 'texto') return md.caixa ?? 0;
      return Math.round(md[campo] ?? 0);
    };
    // O texto tem altura quando o modelo tem caixa atrás dele (05/10/2026): é a altura DA CAIXA.
    const campos = selecionado === 'texto' ? ['x', 'y', 'largura', ...(md.caixa ? ['altura'] : [])] : ['x', 'y', 'largura', 'altura'];
    alvo.innerHTML = `
      <label>${ROTULO_BLOCO[selecionado] || selecionado}${selecionado === 'texto' ? ' — y é a linha do destaque' : ''}</label>
      <div class="ed-numeros">${campos.map((c) => `<label>${c}<input type="number" data-campo="${c}" value="${valor(c)}"></label>`).join('')}</div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="edVisivel" style="width:auto" ${l.visivel === false ? '' : 'checked'}> visível</label>
      <div class="linha solta" style="margin-top:8px">
        <button id="edVoltar" ${layout[selecionado] ? '' : 'disabled'}>Voltar ao do modelo</button>
        <button id="edApagarBloco" class="apagar" ${l.visivel === false ? 'disabled' : ''} title="Tira este bloco da arte (Delete). Volta marcando “visível”.">Apagar</button>
      </div>
      <div class="ed-textos-bloco"></div>`;
    for (const inp of alvo.querySelectorAll('[data-campo]')) {
      inp.onchange = () => {
        empilhar();
        layout[selecionado] = { ...(layout[selecionado] || {}), [inp.dataset.campo]: Number(inp.value) };
        void aplicar();
      };
    }
    alvo.querySelector('#edVisivel').onchange = (e) => {
      empilhar();
      const atual = { ...(layout[selecionado] || {}) };
      if (e.target.checked) delete atual.visivel; else atual.visivel = false;
      layout[selecionado] = atual;
      void aplicar();
    };
    alvo.querySelector('#edApagarBloco').onclick = () => { selecao = [selecionado]; apagarSelecionados(); };
    alvo.querySelector('#edVoltar').onclick = () => {
      empilhar();
      delete layout[selecionado];
      void aplicar();
    };
    // Os textos que moram neste bloco (pacote "texto completo"): cada um com o seu estilo.
    const no = doc()?.querySelector(`[data-elemento="${selecionado}"]`);
    const slots = no ? [...no.querySelectorAll('[data-slot]')].map((x) => x.dataset.slot).filter((sl, i, l) => l.indexOf(sl) === i) : [];
    if (slots.length) {
      if (!slots.includes(campoEmEstilo)) campoEmEstilo = slots[0];
      const caixa = alvo.querySelector('.ed-textos-bloco');
      caixa.innerHTML = `<label>Textos deste bloco</label><div class="linha solta">${slots.map((sl) => `<button data-campo-estilo="${sl}" class="${sl === campoEmEstilo ? 'principal' : ''}">${sl}${estilos[sl] ? ' •' : ''}</button>`).join('')}</div><div class="ed-estilo"></div>`;
      for (const b of caixa.querySelectorAll('[data-campo-estilo]')) b.onclick = () => { campoEmEstilo = b.dataset.campoEstilo; desenharLado(); };
      painelDeEstilo(caixa.querySelector('.ed-estilo'), campoEmEstilo, true);
    }
  }

  /** Arrastar (posição) ou puxar a alça (tamanho). Números da arte = pixels da tela ÷ escala. */
  function arrastar(e, el, modo) {
    e.preventDefault();
    e.stopPropagation();
    if (!selecao.includes(el)) selecionar(el);
    else selecionado = el;
    if (travado(el)) return desenhar();
    // Vários selecionados (ou um grupo): movem juntos, sem guias — o desenho entre eles se mantém.
    if (modo === 'posicao' && selecao.length > 1) return arrastarVarios(e);
    const md = medidas[el];
    const inicio = { px: e.clientX, py: e.clientY, x: md.x, y: el === 'texto' ? md.ancoraY : md.y, largura: md.largura, altura: el === 'texto' ? md.caixa : md.altura };
    // A distância entre a posição do elemento e a caixa VISÍVEL dele (girado, a caixa é maior),
    // medida UMA vez, aqui. Antes, cada movimento lia a medida de novo — e ela só se atualiza depois
    // do redesenho: no PC os movimentos chegavam antes, cada um somava o deslocamento inteiro outra
    // vez, e o bloco ia para o limbo ("movi um pouco algo e ele ja foi para em y 19644835327",
    // 28/09/2026). Reproduzido no qa-retangulo com 30 movimentos sem pausa.
    const adicionado = doAdicionado(el);
    const desvio = adicionado && adicionado.rotacao ? { x: adicionado.x - md.x, y: adicionado.y - md.y } : null;
    let mexeu = false;
    const mover = (ev) => {
      const dx = (ev.clientX - inicio.px) / k;
      const dy = (ev.clientY - inicio.py) / k;
      if (!mexeu && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!mexeu) { empilhar(); mexeu = true; }
      const atual = {};
      const tipo = adicionados.find((a) => a.id === el)?.tipo;
      guiasAtivas = [];
      if (modo === 'posicao') {
        atual.x = Math.round(inicio.x + dx);
        atual.y = Math.round(inicio.y + dy);
        // Guias (Story 4.4): encaixa borda ou centro do bloco no centro da arte e nas bordas e
        // centros dos outros blocos, a até 8 px. Alt segura o encaixe (arrasto livre).
        if (!ev.altKey) {
          const outros = Object.entries(medidas).filter(([id, o]) => id !== el && o.visivel);
          const alvosX = [0, W / 2, W, ...outros.flatMap(([, o]) => [o.x, o.x + o.largura / 2, o.x + o.largura])];
          const alvosY = [0, H / 2, H, ...outros.flatMap(([, o]) => [o.y, o.y + o.altura / 2, o.y + o.altura])];
          const encaixe = (pos, tam, alvos) => {
            let melhor = null;
            for (const parte of [0, tam / 2, tam]) {
              for (const a of alvos) {
                const dist = a - (pos + parte);
                if (Math.abs(dist) <= 8 && (!melhor || Math.abs(dist) < Math.abs(melhor.dist))) melhor = { dist, linha: a };
              }
            }
            return melhor;
          };
          const ex = encaixe(atual.x, md.largura, alvosX);
          if (ex) { atual.x = Math.round(atual.x + ex.dist); guiasAtivas.push({ eixo: 'x', linha: ex.linha }); }
          // O texto do modelo se move pela linha do destaque, não pelo topo: só encaixa na horizontal.
          if (el !== 'texto') {
            const ey = encaixe(atual.y, md.altura, alvosY);
            if (ey) { atual.y = Math.round(atual.y + ey.dist); guiasAtivas.push({ eixo: 'y', linha: ey.linha }); }
          }
        }
        // Grade ligada: encaixa nela onde nenhuma guia encaixou (Alt solta as duas).
        if (gradeLigada && !ev.altKey) {
          if (!guiasAtivas.some((g) => g.eixo === 'x')) atual.x = Math.round(atual.x / passoGrade) * passoGrade;
          if (el !== 'texto' && !guiasAtivas.some((g) => g.eixo === 'y')) atual.y = Math.round(atual.y / passoGrade) * passoGrade;
        }
        // As contas acima são na caixa visível; o elemento girado guarda outra posição.
        if (desvio) {
          atual.x = Math.round(atual.x + desvio.x);
          atual.y = Math.round(atual.y + desvio.y);
        }
      } else if (tipo === 'linha') {
        atual.largura = Math.max(4, Math.round(inicio.largura + dx));
      } else if (tipo === 'logo' || tipo === 'card') {
        // Logo e card crescem pela altura, na proporção deles.
        atual.altura = Math.max(10, Math.round(inicio.altura + dy));
      } else if ((tipo === 'imagem' || tipo === 'foto') && !ev.shiftKey) {
        // Imagem e foto crescem NA PROPORÇÃO (29/09/2026, pedido dele: "mover a imagem para tamanhos
        // idênticos sem distorcer; crescer proporcionalmente igual para todos os lados"). Alt: a
        // partir do centro, igual para todos os lados. Shift: livre (distorce, se ele quiser).
        const fator = Math.max(20 / inicio.largura, 20 / inicio.altura, Math.max((inicio.largura + dx * (ev.altKey ? 2 : 1)) / inicio.largura, (inicio.altura + dy * (ev.altKey ? 2 : 1)) / inicio.altura));
        atual.largura = Math.round(inicio.largura * fator);
        atual.altura = Math.round(inicio.altura * fator);
        if (ev.altKey) {
          atual.x = Math.round(inicio.x - (atual.largura - inicio.largura) / 2 + (desvio?.x || 0));
          atual.y = Math.round(inicio.y - (atual.altura - inicio.altura) / 2 + (desvio?.y || 0));
        }
      } else {
        atual.largura = Math.max(20, Math.round(inicio.largura + dx));
        // o texto ADICIONADO também tem altura: é a caixa predefinida (29/09/2026); o bloco de texto
        // do modelo, desde 05/10/2026, muda a altura da CAIXA atrás dele (quando o modelo tem uma)
        if (el !== 'texto') atual.altura = Math.max(20, Math.round(inicio.altura + dy));
        else if (inicio.altura) atual.altura = Math.max(20, Math.round(inicio.altura + dy));
      }
      mudarGeo(el, atual);
    };
    const soltar = () => {
      removeEventListener('pointermove', mover);
      removeEventListener('pointerup', soltar);
      guiasAtivas = [];
      desenhar();
      void prenderTextos();
    };
    addEventListener('pointermove', mover);
    addEventListener('pointerup', soltar);
    desenhar();
  }

  function arrastarVarios(e) {
    const inicio = { px: e.clientX, py: e.clientY };
    const partida = selecao.filter((id) => !travado(id) && medidas[id]).map((id) => {
      const a = doAdicionado(id);
      return { id, x: a ? a.x : medidas[id].x, y: a ? a.y : id === 'texto' ? medidas[id].ancoraY : medidas[id].y };
    });
    let mexeu = false;
    const mover = (ev) => {
      const dx = (ev.clientX - inicio.px) / k;
      const dy = (ev.clientY - inicio.py) / k;
      if (!mexeu && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!mexeu) { empilhar(); mexeu = true; }
      for (const p of partida) mudarGeo(p.id, { x: Math.round(p.x + dx), y: Math.round(p.y + dy) });
    };
    const soltar = () => {
      removeEventListener('pointermove', mover);
      removeEventListener('pointerup', soltar);
      desenhar();
      if (mexeu) void prenderTextos();
    };
    addEventListener('pointermove', mover);
    addEventListener('pointerup', soltar);
    desenhar();
  }

  /** Painel com vários selecionados: agrupar, distribuir, duplicar, apagar. */
  function desenharPainelDeVarios(alvo) {
    const soAdicionados = selecao.every((id) => eAdicionado(id));
    const temGrupo = selecao.some((id) => doAdicionado(id)?.grupo);
    alvo.innerHTML = `
      <label>${selecao.length} selecionados <span class="subtitulo">— ${selecao.map(rotulo).join(', ')}</span></label>
      <div class="linha solta">
        <button id="edDistH" ${selecao.length < 3 ? 'disabled' : ''} title="Mesmo espaço entre eles, na horizontal">Distribuir ↔</button>
        <button id="edDistV" ${selecao.length < 3 ? 'disabled' : ''} title="Mesmo espaço entre eles, na vertical">Distribuir ↕</button>
      </div>
      <div class="linha solta">
        ${soAdicionados ? '<button id="edAgrupar" title="Cmd+G">Agrupar</button>' : ''}
        ${temGrupo ? '<button id="edDesagrupar" title="Shift+Cmd+G">Desagrupar</button>' : ''}
        ${soAdicionados ? '<button id="edDuplicarVarios" title="Cmd+D">Duplicar</button>' : ''}
        ${soAdicionados ? '<button id="edApagarVarios" class="apagar" title="Delete">Apagar</button>' : ''}
      </div>
      ${soAdicionados ? '' : '<div class="subtitulo">Blocos do modelo entram no alinhar e no distribuir; agrupar, duplicar e apagar valem só para o que foi adicionado.</div>'}`;
    alvo.querySelector('#edDistH').onclick = () => distribuir('x');
    alvo.querySelector('#edDistV').onclick = () => distribuir('y');
    alvo.querySelector('#edAgrupar')?.addEventListener('click', agrupar);
    alvo.querySelector('#edDesagrupar')?.addEventListener('click', desagrupar);
    alvo.querySelector('#edDuplicarVarios')?.addEventListener('click', () => duplicar(selecao));
    alvo.querySelector('#edApagarVarios')?.addEventListener('click', apagarSelecionados);
  }

  /** Mesmo espaço entre eles: o primeiro e o último ficam; os do meio se repartem. */
  function distribuir(eixo) {
    const tam = eixo === 'x' ? 'largura' : 'altura';
    const itens = selecao.filter((id) => medidas[id] && !travado(id)).map((id) => ({ id, ...medidas[id] })).sort((a, b) => a[eixo] - b[eixo]);
    if (itens.length < 3) return;
    const inicio = itens[0][eixo];
    const fim = itens[itens.length - 1][eixo] + itens[itens.length - 1][tam];
    const vao = (fim - inicio - itens.reduce((s, i) => s + i[tam], 0)) / (itens.length - 1);
    empilhar();
    let pos = inicio;
    for (const i of itens) {
      const novo = Math.round(pos);
      if (eixo === 'x') mudarGeo(i.id, paraCoord(i.id, { x: novo }));
      else mudarGeo(i.id, i.id === 'texto' ? { y: i.ancoraY + (novo - i.y) } : paraCoord(i.id, { y: novo }));
      pos += i[tam] + vao;
    }
  }

  function agrupar() {
    if (!selecao.every((id) => eAdicionado(id))) return;
    empilhar();
    const g = `g-${Date.now().toString(36)}`;
    for (const id of selecao) doAdicionado(id).grupo = g;
    void redesenharAdicionados();
  }
  function desagrupar() {
    empilhar();
    for (const id of selecao) if (doAdicionado(id)) delete doAdicionado(id).grupo;
    void redesenharAdicionados();
  }

  /** Cópia deslocada 30 px; texto ganha campo novo; o grupo copiado vira um grupo novo. */
  function colarElementos(lista, desloc = 30) {
    if (!lista?.length) return;
    empilhar();
    const novosGrupos = {};
    const ids = [];
    for (const orig of lista) {
      const n = proximoN();
      const copia = JSON.parse(JSON.stringify(orig));
      copia.id = `el-${n}`;
      copia.x = Math.round((orig.x ?? 0) + desloc);
      copia.y = Math.round((orig.y ?? 0) + desloc);
      if (copia.tipo === 'texto') copia.slot = `${orig.slot.split('_')[0]}_${n}`;
      if (orig.grupo) copia.grupo = novosGrupos[orig.grupo] ||= `g-${Date.now().toString(36)}${Object.keys(novosGrupos).length}`;
      delete copia.travado;
      adicionados.push(copia);
      ids.push(copia.id);
    }
    selecao = ids;
    selecionado = ids[ids.length - 1];
    void redesenharAdicionados();
  }
  const duplicar = (ids) => colarElementos(ids.map(doAdicionado).filter(Boolean));

  /**
   * Apagar (29/09/2026, relato dele: "não consigo apagar um item de qualquer modelo já criado
   * antigo"). O adicionado sai da lista; o bloco DO MODELO (título, @, selo, rodapé do HTML) sai
   * desta arte pelo layout (`visivel: false`) — o desenho do HTML fica, e ele volta pela lista de
   * Blocos (riscado) ou por "Voltar ao do modelo". Antes o Delete ignorava o bloco do modelo.
   */
  function apagarSelecionados() {
    const alvos = selecao.filter((id) => !travado(id));
    if (!alvos.length) return;
    empilhar();
    const doModelo = alvos.filter((id) => !eAdicionado(id));
    adicionados = adicionados.filter((a) => !alvos.includes(a.id));
    for (const id of doModelo) layout[id] = { ...(layout[id] || {}), visivel: false };
    selecionar(null);
    if (doModelo.length) void aplicar();
    void redesenharAdicionados();
  }

  // "+ Retângulo": nasce no meio da arte, na primeira cor da marca, atrás do texto.
  $e('#edMaisRet').onclick = () => {
    empilhar();
    let n = adicionados.length + 1;
    while (adicionados.some((a) => a.id === `el-${n}`)) n++;
    const cor = Object.keys(d.cores || {})[0] || '#000000';
    adicionados.push({ id: `el-${n}`, tipo: 'retangulo', x: Math.round(W * 0.2), y: Math.round(H * 0.4), largura: Math.round(W * 0.6), altura: Math.round(H * 0.15), fundo: { tipo: 'cor', cor, alfa: 100 }, raio: 0, opacidade: 100, camada: 'atras' });
    selecionado = `el-${n}`;
    void redesenharAdicionados();
  };

  /** Um id e um número livres: el-N para o elemento, e titulo_N / apoio_N para o campo da copy. */
  const proximoN = () => {
    let n = adicionados.length + 1;
    while (adicionados.some((a) => a.id === `el-${n}` || a.slot?.endsWith(`_${n}`))) n++;
    return n;
  };
  const adicionar = (el) => {
    empilhar();
    adicionados.push({ opacidade: 100, camada: 'frente', ...el });
    selecionado = el.id;
    void prenderTextos();
  };
  // Texto novo nasce no meio, na fonte e na cor do texto da marca.
  const maisTexto = (papel) => {
    const n = proximoN();
    const titulo = papel === 'titulo';
    adicionar({
      id: `el-${n}`, tipo: 'texto', slot: `${papel}_${n}`, x: Math.round(W * 0.1), y: Math.round(H * (titulo ? 0.3 : 0.45)), largura: Math.round(W * 0.8),
      fonte: titulo ? 'headline' : 'body', peso: titulo ? 700 : 400, corpo: titulo ? 72 : 40, cor: 'text_primary', alinhamento: 'centro',
      caixaAlta: false, exemplo: titulo ? 'Título novo' : 'Texto de apoio novo',
    });
  };
  $e('#edMaisTitulo').onclick = () => maisTexto('titulo');
  $e('#edMaisApoio').onclick = () => maisTexto('apoio');
  $e('#edMaisLogo').onclick = () => adicionar({ id: `el-${proximoN()}`, tipo: 'logo', x: Math.round(W * 0.35), y: Math.round(H * 0.06), altura: 80 });
  $e('#edMaisCard').onclick = () => adicionar({ id: `el-${proximoN()}`, tipo: 'card', x: Math.round(W * 0.3), y: Math.round(H * 0.8), altura: 72, cor: 'text_primary' });
  // Pacote "formas e imagens" (26/09/2026).
  const primeiraCor = () => Object.keys(d.cores || {})[0] || '#000000';
  $e('#edMaisCirculo').onclick = () => adicionar({
    id: `el-${proximoN()}`, tipo: 'retangulo', forma: 'elipse', x: Math.round(W / 2 - 150), y: Math.round(H / 2 - 150), largura: 300, altura: 300,
    fundo: { tipo: 'cor', cor: primeiraCor(), alfa: 100 }, raio: 0, camada: 'atras',
  });
  $e('#edMaisLinha').onclick = () => adicionar({ id: `el-${proximoN()}`, tipo: 'linha', x: Math.round(W * 0.25), y: Math.round(H * 0.5), largura: Math.round(W * 0.5), espessura: 4, cor: 'text_primary', seta: 'nenhuma' });
  $e('#edMaisFoto').onclick = () => adicionar({ id: `el-${proximoN()}`, tipo: 'foto', x: Math.round(W * 0.1), y: Math.round(H * 0.1), largura: Math.round(W * 0.8), altura: Math.round(H * 0.45), forma: 'retangulo', raio: 0 });
  $e('#edMaisImagem').onclick = async () => {
    const caminho = await window.gerador.escolherArquivo('Imagem para o modelo (selo, ícone, textura, foto)');
    if (!caminho) return;
    try {
      const img = await window.gerador.guardarImagemElemento(caminho);
      // Nasce com até 400 px no lado maior, na proporção do arquivo.
      const escala = Math.min(1, 400 / Math.max(img.largura || 400, img.altura || 400));
      const largura = Math.round((img.largura || 400) * escala);
      const altura = Math.round((img.altura || 400) * escala);
      adicionar({ id: `el-${proximoN()}`, tipo: 'imagem', arquivo: img.arquivo, x: Math.round((W - largura) / 2), y: Math.round((H - altura) / 2), largura, altura, forma: 'retangulo', raio: 0, ajuste: 'cobrir' });
    } catch (e) {
      aviso(escaparTexto(e.message), 'erro');
    }
  };

  /**
   * Camadas (Story 4.4): os elementos adicionados na ordem em que são pintados, o de cima na
   * frente. Subir e descer trocam a ordem dentro da mesma camada (atrás do texto / na frente);
   * o olho esconde sem apagar.
   */
  function desenharCamadas() {
    const alvo = $e('.ed-camadas');
    if (!adicionados.length) { alvo.innerHTML = '<div class="subtitulo">Nada adicionado ainda.</div>'; return; }
    alvo.innerHTML = '';
    // Pintura: atrás primeiro, depois frente; dentro de cada uma, a ordem da lista. A tela mostra
    // de cima para baixo — o primeiro da lista é o que está mais na frente.
    const pintura = [...adicionados.filter((a) => a.camada !== 'frente'), ...adicionados.filter((a) => a.camada === 'frente')];
    for (const a of [...pintura].reverse()) {
      const linha = document.createElement('div');
      linha.className = 'ed-camada-linha' + (selecao.includes(a.id) ? ' sel' : '') + (a.visivel === false ? ' oculta' : '') + (a.grupo ? ' agrupada' : '');
      linha.dataset.id = a.id;
      linha.innerHTML = `<span class="nome"></span><span class="onde"></span>
        <button data-acao="subir" title="Mais para a frente">↑</button>
        <button data-acao="descer" title="Mais para trás">↓</button>
        <button data-acao="olho" title="${a.visivel === false ? 'Mostrar' : 'Esconder'}">${a.visivel === false ? '◌' : '●'}</button>
        <button data-acao="trava" title="${a.travado ? 'Destravar' : 'Travar: não se arrasta sem querer'}">${a.travado ? ICONE_TRAVA.fechada : ICONE_TRAVA.aberta}</button>
        <button data-acao="apagar" class="apagar" title="Apagar">✕</button>`;
      linha.querySelector('.nome').textContent = rotulo(a.id);
      linha.querySelector('.onde').textContent = a.camada === 'frente' ? 'frente' : 'atrás do texto';
      linha.querySelector('.nome').onclick = (e) => { selecionar(a.id, e.shiftKey); desenhar(); };
      for (const b of linha.querySelectorAll('button')) b.onclick = () => mexerNaCamada(a.id, b.dataset.acao);
      alvo.appendChild(linha);
    }
  }

  function mexerNaCamada(id, acao) {
    empilhar();
    const i = adicionados.findIndex((a) => a.id === id);
    const a = adicionados[i];
    if (acao === 'apagar') {
      adicionados.splice(i, 1);
      if (selecionado === id) selecionado = null;
    } else if (acao === 'olho') {
      if (a.visivel === false) delete a.visivel; else a.visivel = false;
    } else if (acao === 'trava') {
      if (a.travado) delete a.travado; else a.travado = true;
    } else {
      // Troca com o vizinho da MESMA camada na direção pedida (subir = pintado depois = na frente).
      const mesma = adicionados.map((x, j) => ({ x, j })).filter(({ x }) => (x.camada === 'frente') === (a.camada === 'frente'));
      const pos = mesma.findIndex(({ j }) => j === i);
      const viz = mesma[acao === 'subir' ? pos + 1 : pos - 1];
      if (viz) [adicionados[i], adicionados[viz.j]] = [adicionados[viz.j], adicionados[i]];
      else if (acao === 'descer' && a.camada === 'frente') {
        // No fundo da "frente": passa para o topo de "atrás do texto" (29/09/2026, relato dele: a
        // imagem adicionada ficou "bugada no topo" — num modelo do Figma, tudo é "atrás" e ela era a
        // única da frente, então o ↓ não tinha com quem trocar).
        adicionados.splice(i, 1);
        a.camada = 'atras';
        const ultimoAtras = adicionados.map((x) => x.camada !== 'frente').lastIndexOf(true);
        adicionados.splice(ultimoAtras + 1, 0, a);
      } else if (acao === 'subir' && a.camada !== 'frente') {
        // No topo de "atrás": passa para o fundo da "frente"
        adicionados.splice(i, 1);
        a.camada = 'frente';
        const primeiroFrente = adicionados.findIndex((x) => x.camada === 'frente');
        adicionados.splice(primeiroFrente < 0 ? adicionados.length : primeiroFrente, 0, a);
      }
    }
    void redesenharAdicionados();
  }

  /** Amostras de cor da marca (mesmo padrão das "cores desta peça"), mais o preto e o branco. */
  function amostras(escolhida, aoEscolher) {
    const div = document.createElement('div');
    div.className = 'linha-cor';
    const paleta = { ...(d.cores || {}), '#000000': '#000000', '#ffffff': '#ffffff' };
    for (const [chave, valor] of Object.entries(paleta)) {
      // Token da marca que não é cor (um degradê metálico, por exemplo) não serve de parada.
      if (!CSS.supports('color', valor)) continue;
      const b = document.createElement('button');
      b.className = 'amostra' + (chave === escolhida ? ' escolhida' : '');
      b.dataset.chave = chave;
      b.title = chave.startsWith('#') ? chave : `${chave} — ${valor}`;
      b.style.background = valor;
      b.onclick = () => aoEscolher(chave);
      div.appendChild(b);
    }
    // Cor FIXA (29/09/2026): qualquer cor, que não muda com a identidade visual do cliente — a
    // do modelo que veio do Figma com "cores fixas" aparece marcada aqui.
    const hexAtual = /(#[0-9a-f]{6})$/i.exec(String(escolhida || ''))?.[1];
    const fixa = document.createElement('input');
    fixa.type = 'color';
    fixa.className = 'amostra amostra-fixa' + (/^#[0-9a-f]{6}$/i.test(String(escolhida || '')) && !(escolhida in paleta) ? ' escolhida' : '');
    fixa.title = 'Cor fixa: não muda com a identidade do cliente';
    fixa.value = hexAtual || '#888888';
    fixa.onchange = () => aoEscolher(fixa.value.toLowerCase());
    div.appendChild(fixa);
    return div;
  }

  const NOME_DO_PESO = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };

  /** Painel do elemento adicionado: o que é comum (posição, opacidade, camada, apagar) e o do tipo. */
  /**
   * "Tamanho" proporcional, pelo centro (29/09/2026): a base é a caixa de quando o painel abriu;
   * 100% é ela, e o controle cresce/encolhe as duas medidas juntas, sem sair do lugar.
   */
  function controleProporcional(r) {
    return `<label>Tamanho <span class="subtitulo" id="edPropValor">100%</span> <span class="subtitulo">— cresce igual para todos os lados, sem distorcer</span>
      <input type="range" id="edProp" min="20" max="300" step="1" value="100"></label>`;
  }
  function ligarProporcional(alvo, r) {
    const campo = alvo.querySelector('#edProp');
    if (!campo) return;
    const base = { l: Number(r.largura), a: Number(r.altura), cx: Number(r.x) + Number(r.largura) / 2, cy: Number(r.y) + Number(r.altura) / 2 };
    let empilhado = false;
    campo.oninput = () => {
      if (!empilhado) { empilhar(); empilhado = true; }
      const f = Number(campo.value) / 100;
      const largura = Math.max(20, Math.round(base.l * f));
      const altura = Math.max(20, Math.round(base.a * f));
      alvo.querySelector('#edPropValor').textContent = `${campo.value}%`;
      mudarGeo(r.id, { largura, altura, x: Math.round(base.cx - largura / 2), y: Math.round(base.cy - altura / 2) });
    };
  }

  function desenharPainelDoAdicionado(alvo) {
    const r = adicionados.find((a) => a.id === selecionado);
    if (r.tipo !== 'retangulo') desenharPainelDeOutro(alvo, r);
    else desenharPainelDoRetangulo(alvo, r);
    // Travado (29/09/2026, "a pessoa trava aquela função e não deixa mudar"): além de não arrastar,
    // o painel fica bloqueado — nada muda até destravar.
    if (r.travado) {
      for (const c of alvo.querySelectorAll('input, select, textarea, button')) c.disabled = true;
      const aviso = document.createElement('div');
      aviso.className = 'ed-travado';
      aviso.innerHTML = '<b>Travado</b> — não se move nem muda. <button id="edDestravar">Destravar</button>';
      alvo.prepend(aviso);
      aviso.querySelector('#edDestravar').onclick = () => { mexerNaCamada(r.id, 'trava'); desenharLado(); };
    }
  }

  function rodapeComum(r) {
    const s = r.sombra;
    return `
      <label>Girar <span class="subtitulo">${r.rotacao || 0}°</span><input type="range" id="edGiro" min="-180" max="180" step="1" value="${r.rotacao || 0}"></label>
      <div class="linha solta">
        <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="edSombra" style="width:auto" ${s ? 'checked' : ''}> sombra</label>
        ${s ? `<label style="flex:1;margin:0">força <input type="range" id="edSombraForca" min="5" max="100" value="${s.alfa}"></label>` : ''}
      </div>
      <label>Opacidade <span class="subtitulo">${r.opacidade}%</span><input type="range" id="edOpacidade" min="0" max="100" value="${r.opacidade}"></label>
      <label>Mesclagem <select id="edMesclagem">${MODOS_DO_EDITOR.map(([v, nome]) => `<option value="${v}" ${(r.mesclagem || 'normal') === v ? 'selected' : ''}>${nome}</option>`).join('')}</select></label>
      <div class="linha solta">
        <button id="edAtras" class="${r.camada === 'frente' ? '' : 'principal'}">Atrás do texto</button>
        <button id="edFrente" class="${r.camada === 'frente' ? 'principal' : ''}">Na frente</button>
      </div>
      <button id="edApagarEl" class="apagar" style="margin-top:8px">Apagar ${rotulo(r.id).toLowerCase()}</button>`;
  }
  function ligarComum(alvo) {
    for (const inp of alvo.querySelectorAll('[data-campo]')) {
      inp.onchange = () => { empilhar(); mudarGeo(selecionado, { [inp.dataset.campo]: Number(inp.value) }); };
    }
    alvo.querySelector('#edOpacidade').onchange = (e) => mudarAdicionado({ opacidade: Number(e.target.value) });
    alvo.querySelector('#edMesclagem').onchange = (e) => mudarAdicionado({ mesclagem: e.target.value === 'normal' ? undefined : e.target.value });
    ligarArrasteNosNumeros(alvo);
    alvo.querySelector('#edAtras').onclick = () => mudarAdicionado({ camada: 'atras' });
    alvo.querySelector('#edFrente').onclick = () => mudarAdicionado({ camada: 'frente' });
    alvo.querySelector('#edApagarEl').onclick = () => mexerNaCamada(selecionado, 'apagar');
    alvo.querySelector('#edGiro').onchange = (e) => mudarAdicionado({ rotacao: Number(e.target.value) });
    // Sombra ligada nasce suave (desfoque 24, 35%, 8 px); a força mexe na opacidade e no desfoque juntos.
    alvo.querySelector('#edSombra').onchange = (e) => mudarAdicionado({ sombra: e.target.checked ? { desfoque: 24, alfa: 35, dist: 8 } : undefined });
    alvo.querySelector('#edSombraForca')?.addEventListener('change', (e) => {
      const f = Number(e.target.value);
      mudarAdicionado({ sombra: { desfoque: Math.round(10 + f * 0.5), alfa: f, dist: Math.round(4 + f / 10) } });
    });
  }
  /** Campo numérico (Story 8.20, como no estúdio): arrastar o rótulo para os lados muda o valor (Shift ×10). */
  function ligarArrasteNosNumeros(alvo) {
    for (const lab of alvo.querySelectorAll('.ed-numeros label')) {
      const inp = lab.querySelector('input[type=number]');
      if (!inp || lab.dataset.arraste) continue;
      lab.dataset.arraste = '1';
      lab.classList.add('arrastavel');
      lab.addEventListener('pointerdown', (e) => {
        if (e.target === inp) return;
        e.preventDefault();
        const x0 = e.clientX, v0 = Number(inp.value) || 0;
        let mexeu = false;
        const mover = (ev) => { const dv = Math.round((ev.clientX - x0) / 2) * (ev.shiftKey ? 10 : 1); if (dv) mexeu = true; inp.value = String(v0 + dv); };
        const soltar = () => { removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); if (mexeu) inp.dispatchEvent(new Event('change')); };
        addEventListener('pointermove', mover);
        addEventListener('pointerup', soltar);
      });
    }
  }
  const numeros = (r, campos) => {
    const md = medidas[r.id] || {};
    return `<div class="ed-numeros">${campos.map((c) => `<label>${c}<input type="number" data-campo="${c}" value="${Math.round(r[c] ?? md[c] ?? 0)}"></label>`).join('')}</div>`;
  };

  /** Texto (4.2), logo e card (4.3). */
  function desenharPainelDeOutro(alvo, r) {
    if (r.tipo === 'texto') {
      alvo.innerHTML = `
        <label>${rotulo(r.id)} <span class="subtitulo">— campo "${r.slot}": a copy preenche no estúdio</span></label>
        ${numeros(r, ['x', 'y', 'largura', 'altura'])}
        <div class="subtitulo">A caixa (largura × altura) é o tamanho predefinido: o texto encolhe para caber nela. Altura 0 = a do texto.</div>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="edFixo" style="width:auto" ${r.fixo ? 'checked' : ''}> Texto fixo <span class="subtitulo">— sai sempre igual em toda peça; não vira campo da copy</span></label>
        <label>${r.fixo ? 'O texto fixo (vai em todas as peças)' : 'Exemplo (só na prévia e na miniatura)'}<textarea id="edExemplo" rows="2"></textarea></label>
        <div class="linha solta">
          ${r.familia ? `<button data-fixa class="principal" title="Fonte fixa, a do Figma: todo cliente sai com ela">Fixa: ${r.familia.replace(/</g, '&lt;')}</button>` : ''}
          <button data-fonte="headline" class="${!r.familia && r.fonte === 'headline' ? 'principal' : ''}">Fonte do título</button>
          <button data-fonte="body" class="${!r.familia && r.fonte === 'body' ? 'principal' : ''}">Fonte do texto</button>
          <button data-fonte="destaque" class="${!r.familia && r.fonte === 'destaque' ? 'principal' : ''}">Fonte do destaque</button>
        </div>
        <label class="ed-fixa">Fonte fixa <span class="subtitulo">— todo cliente sai com ela; vazio = a do cliente</span>
          <span class="linha solta"><input type="text" id="edFamilia" list="edFamilias" value="${(r.familia || '').replace(/"/g, '&quot;')}" placeholder="a do cliente"><button id="edFamiliaOk">Usar</button></span></label>
        <datalist id="edFamilias"></datalist>
        <div class="ed-numeros">
          <label>tamanho<input type="number" id="edCorpo" min="8" max="400" value="${r.corpo}"></label>
          <label>peso<select id="edPeso">${Object.entries(NOME_DO_PESO).map(([p, nome]) => `<option value="${p}" ${Number(p) === r.peso ? 'selected' : ''}>${nome}</option>`).join('')}</select></label>
        </div>
        <div class="linha solta" title="Selecione parte do texto acima e clique: só aquele trecho muda de tamanho (10% por clique)">
          <span class="subtitulo">tamanho do trecho</span><button id="edTrechoMenor" data-tamanho-trecho="-1">A−</button><button id="edTrechoMaior" data-tamanho-trecho="1">A+</button>
        </div>
        <div class="linha solta">
          <button data-alinha="esquerda" class="${r.alinhamento === 'esquerda' ? 'principal' : ''}">⟸</button>
          <button data-alinha="centro" class="${r.alinhamento === 'centro' ? 'principal' : ''}">≡</button>
          <button data-alinha="direita" class="${r.alinhamento === 'direita' ? 'principal' : ''}">⟹</button>
          <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="edCaixaAlta" style="width:auto" ${r.caixaAlta ? 'checked' : ''}> CAIXA ALTA</label>
        </div>
        <div class="subtitulo">Cor</div><div id="edCorTexto"></div>
        <details class="ed-mais-estilo"><summary>Mais: letras, linhas, sombra, contorno, realce</summary><div class="ed-estilo"></div></details>
        ${rodapeComum(r)}`;
      painelDeEstilo(alvo.querySelector('.ed-mais-estilo .ed-estilo'), r.slot, false);
      if (estilos[r.slot]) alvo.querySelector('.ed-mais-estilo').open = true;
      alvo.querySelector('#edExemplo').value = r.exemplo || '';
      alvo.querySelector('#edExemplo').onchange = (e) => mudarAdicionado({ exemplo: e.target.value });
      alvo.querySelector('#edFixo').onchange = (e) => { mudarAdicionado({ fixo: e.target.checked || undefined }); desenharLado(); };
      // A fonte fixa, escolhida à mão (29/09/2026): uma que o app tem, ou qualquer família do Google
      // Fonts (baixada na hora); vazio volta para a do cliente.
      void window.gerador.familiasDeFonte().then((l) => { const dl = alvo.querySelector('#edFamilias'); if (dl) dl.innerHTML = l.map((f) => `<option value="${f.replace(/"/g, '&quot;')}">`).join(''); }).catch(() => {});
      alvo.querySelector('#edFamiliaOk').onclick = async () => {
        const familia = alvo.querySelector('#edFamilia').value.trim();
        if (!familia) { mudarAdicionado({ familia: undefined }); desenharLado(); return; }
        const temos = await window.gerador.familiasDeFonte().catch(() => []);
        if (!temos.includes(familia)) {
          aviso(`Baixando a ${escaparTexto(familia)} do Google Fonts…`, 'atencao');
          try { await window.gerador.baixarFamilia(familia); } catch (e) { return aviso(escaparTexto(e.message), 'erro'); }
        }
        mudarAdicionado({ familia });
        // a fonte entra na arte do editor na hora (o HTML aberto só tinha as de antes)
        const css = await window.gerador.cssDasFamilias(adicionados.map((a) => a.familia));
        const dc = doc();
        if (dc) { let st = dc.getElementById('editor-fixas'); if (!st) { st = dc.createElement('style'); st.id = 'editor-fixas'; dc.head.appendChild(st); } st.textContent = css; }
        aviso(`Fonte fixa: ${escaparTexto(familia)}.`);
        desenharLado();
      };
      // escolher uma fonte do cliente tira a fixa do Figma (29/09/2026)
      for (const b of alvo.querySelectorAll('[data-fonte]')) b.onclick = () => { mudarAdicionado({ fonte: b.dataset.fonte, familia: undefined }); desenharLado(); };
      for (const b of alvo.querySelectorAll('[data-alinha]')) b.onclick = () => mudarAdicionado({ alinhamento: b.dataset.alinha });
      alvo.querySelector('#edCorpo').onchange = (e) => mudarAdicionado({ corpo: Number(e.target.value) });
      // Trecho selecionado no texto de exemplo: o peso vale só para ele (30/09/2026), como na tela
      // de gerar — [700]trecho[/] no texto; sem seleção, o peso do texto inteiro.
      // A marca é a mesma da tela de gerar (`mudarMarcaDoTrecho`, app.js): peso, cor, sublinhado e tamanho
      // na mesma marca — mudar o peso não apaga o tamanho do trecho, e vice-versa (23/10/2026).
      alvo.querySelector('#edPeso').onchange = (e) => {
        const campo = alvo.querySelector('#edExemplo');
        const peso = Number(e.target.value);
        const trecho = mudarMarcaDoTrecho(campo, (p) => ({ ...p, peso: String(peso) }));
        if (trecho !== null) {
          e.target.value = String(r.peso);
          mudarAdicionado({ exemplo: campo.value });
          aviso(`Peso ${NOME_DO_PESO[peso] || peso} só em “${escaparTexto(trecho.slice(0, 40))}”.`);
          return;
        }
        mudarAdicionado({ peso });
      };
      // o TAMANHO só do trecho (23/10/2026, "faz o mesmo no editor de modelos"): 10% por clique, de 30% a 300%
      for (const b of alvo.querySelectorAll('[data-tamanho-trecho]')) {
        b.onmousedown = (e) => e.preventDefault(); // o clique não tira a seleção do texto
        b.onclick = () => {
          const campo = alvo.querySelector('#edExemplo');
          let final = 100;
          const trecho = mudarMarcaDoTrecho(campo, (p) => {
            final = Math.min(300, Math.max(30, p.tamanho + Number(b.dataset.tamanhoTrecho) * PASSO_DO_TRECHO));
            return { ...p, tamanho: final };
          });
          if (trecho === null) return aviso('Selecione no texto o trecho que vai mudar de tamanho e clique em A− ou A+.', 'atencao');
          mudarAdicionado({ exemplo: campo.value });
          aviso(final === 100 ? `“${escaparTexto(trecho.slice(0, 40))}” volta ao tamanho da linha.` : `“${escaparTexto(trecho.slice(0, 40))}” com ${final}% do tamanho da linha.`);
        };
      }
      alvo.querySelector('#edCaixaAlta').onchange = (e) => mudarAdicionado({ caixaAlta: e.target.checked });
      alvo.querySelector('#edCorTexto').appendChild(amostras(r.cor, (cor) => mudarAdicionado({ cor })));
    } else if (r.tipo === 'linha') {
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'largura'])}
        <label>Espessura <span class="subtitulo">${r.espessura}px</span><input type="range" id="edEspessura" min="1" max="40" value="${r.espessura}"></label>
        <div class="linha solta">
          ${[['nenhuma', 'Sem seta'], ['fim', '→'], ['inicio', '←'], ['ambas', '↔']].map(([v, t]) => `<button data-seta="${v}" class="${r.seta === v ? 'principal' : ''}">${t}</button>`).join('')}
        </div>
        <div class="subtitulo">Cor</div><div id="edCorLinha"></div>
        ${rodapeComum(r)}`;
      alvo.querySelector('#edEspessura').onchange = (e) => mudarAdicionado({ espessura: Number(e.target.value) });
      for (const b of alvo.querySelectorAll('[data-seta]')) b.onclick = () => mudarAdicionado({ seta: b.dataset.seta });
      alvo.querySelector('#edCorLinha').appendChild(amostras(r.cor, (cor) => mudarAdicionado({ cor })));
    } else if (r.tipo === 'imagem') {
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'largura', 'altura'])}
        ${controleProporcional(r)}
        <div class="subtitulo">Na alça do canto a imagem já cresce na proporção; com Alt, a partir do centro; com Shift, livre.</div>
        <div class="linha solta">
          <button data-forma-img="retangulo" class="${r.forma === 'circulo' ? '' : 'principal'}">Retângulo</button>
          <button data-forma-img="circulo" class="${r.forma === 'circulo' ? 'principal' : ''}">Círculo</button>
          <button data-ajuste="cobrir" class="${r.ajuste === 'conter' ? '' : 'principal'}" title="Preenche a forma (corta o que sobra)">Preencher</button>
          <button data-ajuste="conter" class="${r.ajuste === 'conter' ? 'principal' : ''}" title="A imagem inteira, sem cortar">Inteira</button>
        </div>
        ${r.forma === 'circulo' ? '' : `<label>Cantos <span class="subtitulo">${r.raio}px</span><input type="range" id="edRaioImg" min="0" max="400" value="${r.raio}"></label>`}
        <button id="edTrocarImg">Trocar imagem…</button>
        ${rodapeComum(r)}`;
      ligarProporcional(alvo, r);
      for (const b of alvo.querySelectorAll('[data-forma-img]')) b.onclick = () => mudarAdicionado({ forma: b.dataset.formaImg });
      for (const b of alvo.querySelectorAll('[data-ajuste]')) b.onclick = () => mudarAdicionado({ ajuste: b.dataset.ajuste });
      alvo.querySelector('#edRaioImg')?.addEventListener('change', (e) => mudarAdicionado({ raio: Number(e.target.value) }));
      alvo.querySelector('#edTrocarImg').onclick = async () => {
        const caminho = await window.gerador.escolherArquivo('Outra imagem');
        if (!caminho) return;
        try { mudarAdicionado({ arquivo: (await window.gerador.guardarImagemElemento(caminho)).arquivo }); } catch (e) { aviso(escaparTexto(e.message), 'erro'); }
      };
    } else if (r.tipo === 'arroba') {
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'largura', 'corpo'])}
        <div class="subtitulo">O @ do cadastro de cada cliente (Ajustes do cliente → textos). Sem @ cadastrado, não aparece.</div>
        <div class="linha solta">${[['esquerda', '⟵'], ['centro', '≡'], ['direita', '⟶']].map(([v, t]) => `<button data-alinha-arroba="${v}" class="${(r.alinhamento || 'centro') === v ? 'principal' : ''}">${t}</button>`).join('')}</div>
        <div class="subtitulo">Cor</div><div id="edCorArroba"></div>
        ${rodapeComum(r)}`;
      for (const b of alvo.querySelectorAll('[data-alinha-arroba]')) b.onclick = () => mudarAdicionado({ alinhamento: b.dataset.alinhaArroba });
      alvo.querySelector('#edCorArroba').appendChild(amostras(r.cor, (cor) => mudarAdicionado({ cor })));
    } else if (r.tipo === 'foto') {
      // A foto do cliente num recorte (28/09/2026, modelo do Figma): o enquadramento (zoom e mira)
      // continua no estúdio, peça a peça; aqui é só o recorte.
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'largura', 'altura'])}
        <div class="subtitulo">A foto que o estúdio escolhe para a peça, dentro deste recorte. Sem foto na peça, ele não aparece.</div>
        ${controleProporcional(r)}
        <div class="linha solta">
          <button data-forma-foto="retangulo" class="${r.forma === 'circulo' ? '' : 'principal'}">Retângulo</button>
          <button data-forma-foto="circulo" class="${r.forma === 'circulo' ? 'principal' : ''}">Círculo</button>
        </div>
        ${r.forma === 'circulo' ? '' : `<label>Cantos <span class="subtitulo">${r.raio || 0}px</span><input type="range" id="edRaioFoto" min="0" max="400" value="${r.raio || 0}"></label>`}
        ${rodapeComum(r)}`;
      ligarProporcional(alvo, r);
      for (const b of alvo.querySelectorAll('[data-forma-foto]')) b.onclick = () => mudarAdicionado({ forma: b.dataset.formaFoto });
      alvo.querySelector('#edRaioFoto')?.addEventListener('change', (e) => mudarAdicionado({ raio: Number(e.target.value) }));
    } else if (r.tipo === 'logo') {
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'altura'])}
        <div class="subtitulo">A logo horizontal do cliente, na proporção dela. Some quando o cliente está "Sem logo".</div>
        ${rodapeComum(r)}`;
    } else {
      alvo.innerHTML = `
        <label>${rotulo(r.id)}</label>
        ${numeros(r, ['x', 'y', 'altura'])}
        <div class="subtitulo">Foto de perfil (ou a logo, se o cliente usa logo no card), nome e @ do cadastro — a altura é a da foto.</div>
        <div class="subtitulo">Cor do nome</div><div id="edCorCard"></div>
        ${rodapeComum(r)}`;
      alvo.querySelector('#edCorCard').appendChild(amostras(r.cor, (cor) => mudarAdicionado({ cor })));
    }
    ligarComum(alvo);
  }

  function desenharPainelDoRetangulo(alvo, r) {
    const md = medidas[selecionado] || {};
    const f = r.fundo;
    const degrade = f.tipo === 'degrade';
    alvo.innerHTML = `
      <label>${rotulo(selecionado)}</label>
      <div class="ed-numeros">${['x', 'y', 'largura', 'altura'].map((c) => `<label>${c}<input type="number" data-campo="${c}" value="${Math.round(r[c] ?? md[c] ?? 0)}"></label>`).join('')}</div>
      <div class="linha solta" style="margin-top:8px">
        <button id="edCor" class="${degrade ? '' : 'principal'}">Cor</button>
        <button id="edDegrade" class="${degrade ? 'principal' : ''}">Degradê</button>
      </div>
      <div id="edFundo"></div>
      <div class="linha solta">
        <button id="edFormaRet" class="${r.forma === 'elipse' ? '' : 'principal'}">Retângulo</button>
        <button id="edFormaElipse" class="${r.forma === 'elipse' ? 'principal' : ''}">Círculo / elipse</button>
      </div>
      ${r.forma === 'elipse' ? '' : `<label>Cantos <span class="subtitulo">${r.raios ? 'cada um o seu' : `${r.raio}px`}</span><input type="range" id="edRaio" min="0" max="400" value="${r.raio}"></label>
      <div class="linha solta"><button id="edCadaCanto" class="${r.raios ? 'principal' : ''}" title="Um raio para cada canto — arredondar só os de cima, por exemplo">cada canto</button></div>
      ${r.raios ? `<div class="ed-numeros ed-cantos">${[['↖', 0], ['↗', 1], ['↙', 3], ['↘', 2]].map(([s, i]) => `<label>${s}<input type="number" min="0" max="2000" data-canto="${i}" value="${r.raios[i]}"></label>`).join('')}</div>` : ''}`}
      <label>Contorno <span class="subtitulo">${r.contorno?.espessura || 0}px</span><input type="range" id="edContorno" min="0" max="40" value="${r.contorno?.espessura || 0}"></label>
      ${r.contorno?.espessura ? '<div id="edCorContorno"></div>' : ''}
      ${rodapeComum(r)}`;
    const fundo = alvo.querySelector('#edFundo');
    if (!degrade) {
      fundo.appendChild(amostras(f.cor, (cor) => mudarAdicionado({ fundo: { ...f, cor } })));
    } else {
      f.paradas.forEach((p, i) => {
        const rot = document.createElement('div');
        rot.className = 'subtitulo';
        rot.textContent = i === 0 ? 'Começa em' : 'Termina em';
        fundo.appendChild(rot);
        fundo.appendChild(amostras(p.cor, (cor) => mudarAdicionado({ fundo: { ...f, paradas: f.paradas.map((x, j) => (j === i ? { ...x, cor } : x)) } })));
        const alfa = document.createElement('label');
        alfa.innerHTML = `transparência <span class="subtitulo">${100 - p.alfa}%</span><input type="range" min="0" max="100" value="${100 - p.alfa}">`;
        alfa.querySelector('input').onchange = (e) =>
          mudarAdicionado({ fundo: { ...f, paradas: f.paradas.map((x, j) => (j === i ? { ...x, alfa: 100 - Number(e.target.value) } : x)) } });
        fundo.appendChild(alfa);
      });
      const ang = document.createElement('label');
      ang.innerHTML = `ângulo <span class="subtitulo">${f.angulo}°</span><input type="range" id="edAngulo" min="0" max="360" step="15" value="${f.angulo}">`;
      ang.querySelector('input').onchange = (e) => mudarAdicionado({ fundo: { ...f, angulo: Number(e.target.value) } });
      fundo.appendChild(ang);
    }
    // Degradê nasce da cor atual até ela mesma transparente — o "escurecer a foto" do dia a dia.
    alvo.querySelector('#edDegrade').onclick = () => {
      if (degrade) return;
      mudarAdicionado({ fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: f.cor, alfa: 0, pos: 0 }, { cor: f.cor, alfa: 100, pos: 100 }] } });
    };
    alvo.querySelector('#edCor').onclick = () => {
      if (!degrade) return;
      mudarAdicionado({ fundo: { tipo: 'cor', cor: f.paradas[f.paradas.length - 1].cor, alfa: 100 } });
    };
    // o controle geral mexe nos quatro juntos (e desfaz o "cada canto")
    alvo.querySelector('#edRaio')?.addEventListener('change', (e) => { mudarAdicionado({ raio: Number(e.target.value), raios: undefined }); desenharLado(); });
    alvo.querySelector('#edCadaCanto')?.addEventListener('click', () => {
      mudarAdicionado({ raios: r.raios ? undefined : [r.raio || 0, r.raio || 0, r.raio || 0, r.raio || 0] });
      desenharLado();
    });
    for (const c of alvo.querySelectorAll('[data-canto]')) {
      c.onchange = () => {
        const raios = [...(r.raios || [0, 0, 0, 0])];
        raios[Number(c.dataset.canto)] = Math.max(0, Number(c.value) || 0);
        mudarAdicionado({ raios });
      };
    }
    alvo.querySelector('#edFormaRet').onclick = () => mudarAdicionado({ forma: 'retangulo' });
    alvo.querySelector('#edFormaElipse').onclick = () => mudarAdicionado({ forma: 'elipse' });
    alvo.querySelector('#edContorno').onchange = (e) => {
      const esp = Number(e.target.value);
      mudarAdicionado({ contorno: esp ? { cor: r.contorno?.cor || 'text_primary', espessura: esp } : undefined });
    };
    alvo.querySelector('#edCorContorno')?.appendChild(amostras(r.contorno?.cor, (cor) => mudarAdicionado({ contorno: { ...r.contorno, cor } })));
    ligarComum(alvo);
  }

  /**
   * Alinhar na arte (26/09/2026). Pedido dele: "botão para centralizar os itens — no centro,
   * esquerda, direita, baixo, cima". Em relação à ARTE, com margem opcional. Vale para qualquer
   * bloco; o texto do modelo se move pela linha do destaque, então o topo pedido vira âncora.
   */
  function alinhar(lado) {
    if (!selecionado) return;
    if (selecao.length > 1) return alinharEntreVarios(lado);
    if (travado(selecionado)) return;
    const md = medidas[selecionado];
    if (!md) return;
    const margem = Math.max(0, Number($e('#edMargem').value) || 0);
    const campos = {};
    if (lado === 'esquerda') campos.x = margem;
    if (lado === 'centro-h') campos.x = (W - md.largura) / 2;
    if (lado === 'direita') campos.x = W - md.largura - margem;
    let topo = null;
    if (lado === 'topo') topo = margem;
    if (lado === 'meio-v') topo = (H - md.altura) / 2;
    if (lado === 'base') topo = H - md.altura - margem;
    if (topo !== null) campos.y = selecionado === 'texto' ? md.ancoraY + (topo - md.y) : topo;
    for (const c of Object.keys(campos)) campos[c] = Math.round(campos[c]);
    empilhar();
    mudarGeo(selecionado, paraCoord(selecionado, campos));
  }
  /** Vários: a referência é a caixa que envolve a seleção (como no Figma), não a arte. */
  function alinharEntreVarios(lado) {
    const itens = selecao.filter((id) => medidas[id] && !travado(id)).map((id) => ({ id, ...medidas[id] }));
    if (itens.length < 2) return;
    const esq = Math.min(...itens.map((i) => i.x));
    const dir = Math.max(...itens.map((i) => i.x + i.largura));
    const cima = Math.min(...itens.map((i) => i.y));
    const baixo = Math.max(...itens.map((i) => i.y + i.altura));
    empilhar();
    for (const i of itens) {
      const campos = {};
      if (lado === 'esquerda') campos.x = esq;
      if (lado === 'centro-h') campos.x = (esq + dir) / 2 - i.largura / 2;
      if (lado === 'direita') campos.x = dir - i.largura;
      let topo = null;
      if (lado === 'topo') topo = cima;
      if (lado === 'meio-v') topo = (cima + baixo) / 2 - i.altura / 2;
      if (lado === 'base') topo = baixo - i.altura;
      if (topo !== null) campos.y = i.id === 'texto' ? i.ancoraY + (topo - i.y) : topo;
      for (const c of Object.keys(campos)) campos[c] = Math.round(campos[c]);
      mudarGeo(i.id, paraCoord(i.id, campos));
    }
  }
  for (const b of folha.querySelectorAll('[data-alinhar]')) b.onclick = () => alinhar(b.dataset.alinhar);
  try { $e('#edMargem').value = localStorage.getItem('editorMargem') || '0'; } catch { /* sem memória */ }
  $e('#edMargem').onchange = () => { try { localStorage.setItem('editorMargem', $e('#edMargem').value); } catch { /* sem memória */ } };

  // Linhas fixas no centro da arte: "que me ajude a achar o centro do conteúdo".
  let verCentro = false;
  try { verCentro = localStorage.getItem('editorCentro') === '1'; } catch { /* sem memória */ }
  const desenharCentro = () => {
    for (const velha of folha.querySelectorAll('.ed-centro')) velha.remove();
    $e('#edVerCentro').classList.toggle('principal', verCentro);
    $e('#edVerCentro').textContent = verCentro ? '✓ centro' : '+ centro';
    if (!verCentro) return;
    const palco = $e('.ed-palco');
    for (const eixo of ['x', 'y']) {
      const l = document.createElement('div');
      l.className = `ed-centro ${eixo}`;
      l.style[eixo === 'x' ? 'left' : 'top'] = `${(eixo === 'x' ? W : H) / 2 * k}px`;
      palco.appendChild(l);
    }
  };
  $e('#edVerCentro').onclick = () => {
    verCentro = !verCentro;
    try { localStorage.setItem('editorCentro', verCentro ? '1' : '0'); } catch { /* sem memória */ }
    desenharCentro();
  };
  desenharCentro();

  // ------------------------------------------------ área de trabalho (pacote 4, 26/09/2026)
  let gradeLigada = false;
  let passoGrade = 60;
  let reguasLigadas = false;
  try {
    gradeLigada = localStorage.getItem('editorGrade') === '1';
    passoGrade = Number(localStorage.getItem('editorPasso')) || 60;
    reguasLigadas = localStorage.getItem('editorReguas') === '1';
  } catch { /* sem memória */ }
  const guardar = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch { /* sem memória */ } };

  function desenharGrade() {
    const g = $e('.ed-grade');
    g.classList.toggle('escondido', !gradeLigada);
    g.style.backgroundSize = `${passoGrade * k}px ${passoGrade * k}px`;
    $e('#edVerGrade').classList.toggle('principal', gradeLigada);
    $e('#edPassoGrade').value = String(passoGrade);
  }
  /** Réguas: marcas a cada 100 px da arte (200 quando o zoom está pequeno), com o número. */
  function desenharReguas() {
    const r = $e('.ed-reguas');
    r.innerHTML = '';
    $e('#edVerReguas').classList.toggle('principal', reguasLigadas);
    if (!reguasLigadas) return;
    const passo = k < 0.3 ? 200 : 100;
    for (let x = 0; x <= W; x += passo) {
      const t = document.createElement('span');
      t.className = 'ed-regua-x';
      t.style.left = `${x * k}px`;
      t.textContent = x;
      r.appendChild(t);
    }
    for (let y = 0; y <= H; y += passo) {
      const t = document.createElement('span');
      t.className = 'ed-regua-y';
      t.style.top = `${y * k}px`;
      t.textContent = y;
      r.appendChild(t);
    }
  }
  function aplicarZoom(novo) {
    k = Math.min(1.5, Math.max(0.1, novo));
    const palco = $e('.ed-palco');
    palco.style.width = `${Math.round(W * k)}px`;
    palco.style.height = `${Math.round(H * k)}px`;
    arte.style.transform = `scale(${k})`;
    const guiaGrid = $e('.ed-guia');
    if (guiaGrid) { guiaGrid.style.top = `${((H - W) / 2) * k}px`; guiaGrid.style.height = `${W * k}px`; }
    $e('#edZoomValor').textContent = `${Math.round(k * 100)}%`;
    desenharCentro();
    desenharGrade();
    desenharReguas();
    desenhar();
  }
  $e('#edZoomMenos').onclick = () => aplicarZoom(k / 1.25);
  $e('#edZoomMais').onclick = () => aplicarZoom(k * 1.25);
  $e('#edZoomAjustar').onclick = () => aplicarZoom(kAjustado);
  $e('#edVerGrade').onclick = () => { gradeLigada = !gradeLigada; guardar('editorGrade', gradeLigada ? '1' : '0'); desenharGrade(); };
  $e('#edPassoGrade').onchange = (e) => { passoGrade = Number(e.target.value) || 60; guardar('editorPasso', String(passoGrade)); desenharGrade(); };
  $e('#edVerReguas').onclick = () => { reguasLigadas = !reguasLigadas; guardar('editorReguas', reguasLigadas ? '1' : '0'); desenharReguas(); };

  /**
   * Ver o modelo com a identidade de OUTRO cliente, sem sair do editor: a arte é remontada e o
   * que ainda não foi salvo (elementos, estilos, layout) é reaplicado por cima.
   */
  const sel = $e('#edCliente');
  sel.innerHTML = (painel.dados?.clientes || []).map((c) => `<option value="${escaparTexto(c.slug)}">${escaparTexto(c.nome)}</option>`).join('');
  sel.value = d.slug || '';
  sel.onchange = async () => {
    try {
      const nd = await window.gerador.modeloParaEditor({ codigo: d.codigo, slug: sel.value, posicao: d.posicao });
      d.slug = nd.slug;
      d.cores = nd.cores;
      arte.srcdoc = nd.html;
    } catch (e) {
      aviso(`Não troquei o cliente: ${escaparTexto(e.message)}`, 'erro');
    }
  };
  $e('#edZoomValor').textContent = `${Math.round(k * 100)}%`;
  desenharGrade();
  desenharReguas();

  const voltarPara = (antes) => {
    layout = antes.layout;
    adicionados = antes.adicionados;
    estilos = antes.estilos || {};
    void aplicarEstilos();
    selecao = selecao.filter((id) => !id.startsWith('el-') || adicionados.some((a) => a.id === id));
    if (selecionado && !selecao.includes(selecionado)) selecionado = selecao[selecao.length - 1] || null;
    alterado = historico.length > 0;
    void redesenharAdicionados();
    void aplicar();
  };
  const desfazer = () => {
    if (!historico.length) return;
    refeitos.push(retrato());
    voltarPara(JSON.parse(historico.pop()));
  };
  const refazer = () => {
    if (!refeitos.length) return;
    historico.push(retrato());
    voltarPara(JSON.parse(refeitos.pop()));
    alterado = true;
  };

  /** Setas movem o bloco (1 px, 10 com Shift); Cmd+Z desfaz; Esc tira a seleção. */
  const teclado = (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    const cmd = e.metaKey || e.ctrlKey;
    const tecla = e.key.toLowerCase();
    if (cmd && tecla === 'z') { e.preventDefault(); if (e.shiftKey) refazer(); else desfazer(); return; }
    if (e.key === 'Escape') { selecionar(null); desenhar(); return; }
    // Pacote "organizar" (26/09/2026): os atalhos do Figma e do Canva.
    if (cmd && (tecla === '=' || tecla === '+')) { e.preventDefault(); aplicarZoom(k * 1.25); return; }
    if (cmd && tecla === '-') { e.preventDefault(); aplicarZoom(k / 1.25); return; }
    if (cmd && tecla === '0') { e.preventDefault(); aplicarZoom(kAjustado); return; }
    if (cmd && tecla === 'a') { e.preventDefault(); selecao = blocos().filter((id) => medidas[id]?.visivel); selecionado = selecao[selecao.length - 1] || null; desenhar(); return; }
    if (cmd && tecla === 'd') { e.preventDefault(); duplicar(selecao); return; }
    if (cmd && tecla === 'c') { const l = selecao.map(doAdicionado).filter(Boolean); if (l.length) areaDeTransferencia = JSON.parse(JSON.stringify(l)); return; }
    if (cmd && tecla === 'v') { e.preventDefault(); colarElementos(areaDeTransferencia); return; }
    if (cmd && tecla === 'g') { e.preventDefault(); if (e.shiftKey) desagrupar(); else agrupar(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); apagarSelecionados(); return; }
    const passo = e.shiftKey ? 10 : 1;
    const setas = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] };
    if (!selecionado || !setas[e.key]) return;
    e.preventDefault();
    empilhar();
    for (const id of selecao.filter((x) => !travado(x) && medidas[x])) {
      const md = medidas[id];
      const atual = eAdicionado(id) ? doAdicionado(id) : layout[id] || {};
      if (!eAdicionado(id)) conferirDepois.push(id);
      mudarGeo(id, {
        x: Math.round((atual.x ?? md.x) + setas[e.key][0]),
        y: Math.round((atual.y ?? (id === 'texto' ? md.ancoraY : md.y)) + setas[e.key][1]),
      });
    }
  };
  addEventListener('keydown', teclado);

  let confirmarFechar = false;
  const fechar = () => {
    if (alterado && !confirmarFechar) {
      confirmarFechar = true;
      aviso('Há mudança não salva — clique em Fechar de novo para descartar.', 'atencao');
      return;
    }
    removeEventListener('keydown', teclado);
    folha.remove();
    void carregarPainel();
    if (aoFechar) void aoFechar();
  };
  $e('#edFechar').onclick = fechar;
  // Carrossel com layout por posição (28/09/2026): troca de posição reabre o editor nela. Com
  // mudança não salva, pede para salvar antes — trocar descartaria o que foi feito sem aviso.
  for (const b of folha.querySelectorAll('[data-posicao]')) {
    b.onclick = () => {
      if (b.dataset.posicao === d.posicao) return;
      if (alterado) return aviso('Salve antes de trocar de posição (ou desfaça o que mudou).', 'atencao');
      removeEventListener('keydown', teclado);
      folha.remove();
      void abrirEditorModelo(m, { posicao: b.dataset.posicao, aoFechar });
    };
  }
  $e('#edDesfazer').onclick = desfazer;
  $e('#edRefazer').onclick = refazer;
  let tercosLigados = false;
  $e('#edVerTercos').onclick = () => { tercosLigados = !tercosLigados; $e('.ed-tercos').classList.toggle('escondido', !tercosLigados); $e('#edVerTercos').classList.toggle('principal', tercosLigados); };
  // Voltar ao original (29/09/2026): dois cliques, como o Fechar com mudança — desfaz tudo.
  let confirmarOriginal = false;
  const btOriginal = folha.querySelector('#edOriginal');
  btOriginal.onclick = async () => {
    if (!confirmarOriginal) {
      confirmarOriginal = true;
      return aviso('Clique de novo para desfazer TODAS as edições e voltar ao modelo como veio.', 'atencao');
    }
    try {
      await window.gerador.voltarAoOriginal({ codigo: d.codigo });
      removeEventListener('keydown', teclado);
      folha.remove();
      void abrirEditorModelo(m, { posicao: d.posicao, aoFechar });
    } catch (e) {
      aviso(escaparTexto(e.message), 'erro');
    }
  };
  $e('#edSalvar').onclick = async () => {
    try {
      const r = await window.gerador.salvarLayout({ codigo: d.codigo, layout });
      layout = JSON.parse(JSON.stringify(r.layout || {}));
      const re = await window.gerador.salvarElementos({ codigo: d.codigo, elementos: adicionados, posicao: d.posicao });
      adicionados = JSON.parse(JSON.stringify(re.elementos || []));
      // Estilos depois dos elementos: o estilo de um texto adicionado precisa do campo já gravado.
      const rs = await window.gerador.salvarEstilos({ codigo: d.codigo, estilos, posicao: d.posicao });
      estilos = JSON.parse(JSON.stringify(rs.estilos || {}));
      alterado = false;
      confirmarFechar = false;
      aviso(`Salvo. As próximas peças com ${escaparTexto(d.nome)} saem assim.`);
      btOriginal.classList.remove('escondido'); // a 1ª gravação guardou o original
      desenharLado();
    } catch (e) {
      aviso(escaparTexto(e.message), 'erro');
    }
  };

  arte.onload = () => {
    // Mede JÁ, e de novo quando as fontes chegam (o texto muda de tamanho com a fonte da marca).
    // Esperar só pelo `fonts.ready` deixava o editor sem caixas quando ele demorava — achado no
    // teste de tela em 24/09/2026, uma rodada em duas.
    void aplicar();
    // Arte remontada (troca de cliente): o que ainda não foi salvo volta por cima.
    void redesenharAdicionados();
    void aplicarEstilos();
    const dc = doc();
    if (dc.fonts) dc.fonts.ready.then(() => setTimeout(() => void aplicar(), 150));
    setTimeout(() => void aplicar(), 1500);
  };
  arte.srcdoc = d.html;
  // Veio do "+ caixa de texto" da tela de gerar: a caixa já nasce, selecionada — falta só salvar.
  if (novoTexto) maisTexto('titulo');
  // Para o teste de tela conseguir falar com o editor sem simular cada pixel.
  folha.editor = { get layout() { return layout; }, get adicionados() { return adicionados; }, get guias() { return guiasAtivas; }, get selecionado() { return selecionado; }, get selecao() { return selecao; }, get estilos() { return estilos; }, get slug() { return d.slug; }, get medidas() { return medidas; }, get k() { return k; }, selecionar: (el, somar) => { if (Array.isArray(el)) { selecao = el; selecionado = el[el.length - 1] || null; } else selecionar(el, somar); desenhar(); } };
}

