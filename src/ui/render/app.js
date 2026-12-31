'use strict';
/**
 * Caminho de arquivo → endereço file:// que vale no Mac E no Windows (27/09/2026, Epic 005). O
 * `file://${encodeURI(p)}` de antes, com `C:\\Users\\…`, virava `file://C:%5CUsers…` — endereço
 * inválido, e a foto não aparecia no PC. `#` e `?` no nome também cortavam o endereço.
 */
function arquivoUrl(p) {
  const barra = String(p).replace(/\\/g, '/');
  return `file://${barra.startsWith('/') ? '' : '/'}${encodeURI(barra).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
}

/**
 * A foto do acervo em MINIATURA (29/10/2026, "na cliente Gama está muito lento por conta que adicionei
 * várias fotos dela"): o original de câmera (25 MP) era decodificado inteiro para um quadrinho. O main
 * reduz para 480 px uma vez (cache); aqui a promessa fica guardada por caminho, então redesenhar não pede de novo.
 */
const miniaturasDeFoto = new Map();
function miniDaFoto(caminho) {
  if (!miniaturasDeFoto.has(caminho)) miniaturasDeFoto.set(caminho, Promise.resolve(window.gerador.fotoMiniatura?.(caminho)).then((m) => m || caminho, () => caminho));
  return miniaturasDeFoto.get(caminho);
}
function mostrarMiniatura(img, caminho) {
  img.decoding = 'async';
  void miniDaFoto(caminho).then((m) => { img.src = arquivoUrl(m); });
}


/**
 * A tela.
 *
 * Ela não conhece banco, Figma nem Drive: só chama os canais do preload, que chamam
 * o mesmo core da CLI. Toda decisão — qual foto pode entrar, se o texto cabe, para
 * onde vai no Drive — continua lá.
 */

const $ = (id) => document.getElementById(id);

const ORDEM_PADRAO = ['headline', 'destaque', 'apoio'];
const estado = {
  // Antes e depois (29/09/2026): qual foto do quadro a escolha e o enquadramento mexem (1 = a de
  // sempre), e as da 2ª em diante — { 2: { foto, rotulo, enquadramento } }, guardadas por quadro.
  fotoAlvo: 1,
  fotosExtras: {},
  // O tamanho da caixa de cada texto adicionado NESTA peça (29/09/2026): { titulo_2: { largura, altura } }.
  caixas: {},
  // a posição que ESTE card deu a cada texto: { titulo_1: { dx, dy } } (07/10/2026)
  desloc: {},
  // os cards que o Enviar sobe (números a partir de 1); vazio = todos (08/10/2026)
  cardsAEnviar: [],
  // A fonte de cada texto escolhida na peça (29/09/2026): { slot: 'destaque' | 'familia:Nome' }.
  fontes: {},
  slug: null,
  cliente: null,
  modelos: [],
  modelo: null,
  // Carrossel: os quadros da peça e qual deles está sendo editado. Peça de um quadro só
  // continua sem nada disto.
  quadros: [],
  quadroAtivo: 0,
  cores: {},
  // a cor de cada FORMA do modelo do Figma, nesta peça/card (30/09/2026)
  coresElementos: {},
  // as camadas deste card (Story 8.4): { ocultas, opacidade, ordem, travadas }
  camadas: {},
  // o que o CARD acrescenta (Story 8.6): o degradê sobre a foto
  elementosDoCard: [],
  // as notas do revisor deste card (Story 8.14): [{ x, y, texto, feita }] em px da arte — só na tela
  notas: [],
  // a tipografia de cada texto deste card (Story 8.7): { slot: { alinhar, entrelinha, espaco, caixaAlta, equilibrar } }
  tipografia: {},
  // variantes deste card / peça (Story 8.6): [{ nome, modelo, dados }]
  variantes: [],
  // card / peça SÓ TEXTO (01/10/2026): sem foto nenhuma
  soTexto: false,
  // de qual foto do Drive veio cada imagem baixada (caminho local → id): a peça guarda os ids, e a
  // próxima demanda sabe o que já foi usado (30/09/2026)
  fotosDoDrive: {},
  foto: 'auto',
  // 🔴 Ordem e posição do bloco são da PEÇA (o rascunho guarda), não da máquina (08/10/2026, QA).
  // Eram memória global: um "Meio" clicado numa peça fazia toda capa seguinte abrir com a faixa em
  // cima do rosto — a "faixa travada no meio" de 05/10.
  ordem: [...ORDEM_PADRAO],
  posicaoBloco: 'base',
  demanda: null,
  // o vidro fosco saiu da tela (22/10/2026): desligado sempre, para não ficar ligado sem como desligar
  efeitos: false,
  pecaId: null,
  arquivo: null,
  offset: 0,
  // Enquadramento da foto. Guardado por CLIENTE: o corte que serve para o
  // retrato de um médico não serve para o de outro, e reajustar a cada capa é o
  // tipo de trabalho que este app existe para tirar da frente.
  enquadramento: null,
  // Corpo de texto definido à mão. Por CLIENTE e MODELO: o tamanho que serve na
  // faixa do Modelo 01 não é o que serve no Modelo 02, e cada médico tem a sua
  // fonte — um número só para tudo estaria errado em quase todo caso.
  corpos: {},
  pesos: {},
  vivoPronto: false,
};

const ENQUADRAMENTO_PADRAO = { zoom: 100, x: 50, y: 20, dx: 0, dy: 0, giro: 0 };

// A peça aberta veio do lote (9.1b): os selos de foto dele saem quando outra peça entra, e o recado
// "montada pelo lote" sai na primeira mudança dele (a peça passou a ser dele).
let selosDoLote = false;
let recadoDoLoteNaTela = false;
// Aberta do lote e ainda INTOCADA (gate @qa da 9.1b): voltar ao painel chama `salvarRascunhoJa` sem
// mudança nenhuma e regravava o rascunho sem `origem` — só abrir e voltar já fazia a peça "dele" (AC 2).
let loteIntocado = false;
// Aberta pelo "Ajustar" da revisão do lote (9.3b): ele mexeu desde que abriu? Ao voltar à revisão, só
// gera se mexeu. É o `loteIntocado` da 9.1b, mas vale também quando o rascunho já era dele (um segundo
// ajuste): ali `loteIntocado` nasce falso e voltar sem mexer geraria de novo à toa.
let mexeuNaPecaDaRevisao = false;

/**
 * 🔴 Peça nova começa LIMPA (08/10/2026, revisão de QA). Nada zerava a peça ao abrir outra: os
 * cards, os textos, as fotos, as cores e o "só texto" do cliente anterior apareciam na nova; a
 * demanda anterior continuava amarrada — o Enviar comentava e mudava o status na tarefa ERRADA —
 * e a data dela levava a arte para a pasta de outro dia. O que é da peça entra aqui.
 */
function zerarPeca() {
  Object.assign(estado, {
    demanda: null, quadros: [], quadroAtivo: 0, fotoAlvo: 1, fotosExtras: {}, caixas: {}, desloc: {},
    cardsAEnviar: [], fontes: {}, cores: {}, coresElementos: {}, camadas: {}, elementosDoCard: [], tipografia: {}, notas: [], variantes: [], sincronia: false, bandeja: [], versoes: [], soTexto: false, progresso: false,
    fotosDoDrive: {}, fotosDaPasta: null, ladoALado: null, foto: 'auto', pecaId: null, arquivo: null,
    avisosAceitos: null, ordem: [...ORDEM_PADRAO], posicaoBloco: 'base',
    enquadramento: estado.slug ? lerEnquadramentoGuardado(estado.slug) : null,
  });
  pedidoDasCapas += 1;
  $('listaCapas').innerHTML = ''; // a lista é do espaço de antes
  $('filtroDemandasEstudio').classList.add('escondido');
  $('tarefa').value = '';
  $('data').value = '';
  $('infoDemanda').textContent = '';
  $('fotoEscolhida').textContent = 'o sistema escolhe';
  for (const c of document.querySelectorAll('#campos [data-slot]')) c.value = '';
  for (const o of $('posicaoBloco').children) o.classList.toggle('principal', o.dataset.pos === 'base');
  $('estadoVivo').textContent = estado.ordem.join(' → ');
  $('btBaixar').disabled = true;
  $('btPasta').disabled = true;
  if (estado.modelo) {
    prepararCarrossel(estado.modelo); // carrossel: um card vazio, e a barra de cards de novo
    desenharCores();
    desenharChaveSoTexto();
  }
  try { desenharLinksDaDemanda(null); } catch { /* a lista de links ainda não existe na abertura */ }
  // os selos de foto do lote eram da peça de antes (9.1b); os outros chips seguem como sempre foram
  if (selosDoLote) { selos([]); selosDoLote = false; }
  recadoDoLoteNaTela = false;
  loteIntocado = false;
}

function lerEnquadramentoGuardado(slug) {
  try {
    const guardado = JSON.parse(localStorage.getItem('enquadramento:' + slug) || 'null');
    return { ...ENQUADRAMENTO_PADRAO, ...(guardado || {}) };
  } catch {
    return { ...ENQUADRAMENTO_PADRAO };
  }
}

// ------------------------------------------------------------------- utilidades

/**
 * Os tipos de peça, na ordem em que aparecem. O nome curto é o do banco
 * (CHECK tipo IN ('capa','estatico','carrossel','story')); o rótulo é o que ele lê.
 */
const TIPOS_DE_MODELO = [
  ['capa', 'Capa de Reels'],
  ['estatico', 'Estático (feed)'],
  ['carrossel', 'Carrossel'],
  ['story', 'Story'],
];
const rotuloDoTipo = (tipo) => (TIPOS_DE_MODELO.find(([t]) => t === tipo) || [null, tipo || 'capa'])[1];

function recado(texto, tipo = 'bom') {
  const el = $('recado');
  el.textContent = texto;
  el.className = `aviso ${tipo}`;
  el.classList.toggle('escondido', !texto);
}

function selos(itens) {
  $('selos').innerHTML = '';
  for (const s of itens) {
    const d = document.createElement('span');
    d.className = `chip ${s.tipo || ''}`;
    d.textContent = s.texto;
    $('selos').appendChild(d);
  }
}

async function tentar(fn, oQue) {
  try {
    return await fn();
  } catch (e) {
    recado(`${oQue}: ${e.message}`, 'erro');
    return null;
  }
}

// --------------------------------------------------------------------- carregar

/**
 * Abre o estúdio. Recebe de onde veio o clique no painel: cliente, modelo e a
 * demanda, quando houver — chegar aqui já com o contexto é o que faz o painel
 * valer a pena em vez de ser uma tela a mais para atravessar.
 */
let estudioPronto = false;
/**
 * O modelo veio de um clique no painel?
 *
 * Se veio, a demanda NÃO pode trocá-lo pelo aprendido: quem clicou num modelo na
 * grade pediu aquele modelo. Sem esta distinção, escolher o Modelo 01 no painel e
 * abrir uma demanda de cliente que usa o 02 trocava o modelo por baixo.
 */
let estudioVeioDeCliqueEmModelo = false;

/** O modelo serve ao cliente aberto? Geral serve a todos; o de um cliente, só a ele (13/10/2026). */
// O de um cliente, só a ele; o geral, pelo alcance (Epic 010): `todos`, o espaço do cliente, ou vazio (Principal).
// A mesma regra do `modelos.servePara` do núcleo.
const espacoDosClientes = new Map();
const serveAoCliente = (m) => {
  if (!m) return false;
  if (m.dono) return m.dono === estado.slug;
  return m.espaco === 'todos' || (m.espaco || 'principal') === (espacoDosClientes.get(estado.slug) || 'principal');
};

/**
 * O alcance ao guardar (Story 10.3): "Desta marca · Este espaço · Todos os espaços". Os valores do rádio
 * são `cliente`, `geral` (o geral do espaço do cliente aberto, como era) e `todos`. Com um espaço só, a
 * terceira opção some e o "geral" continua "Geral (todos os clientes)".
 */
const espacoDoClienteAberto = () => espacoDosClientes.get(estado.slug) || 'principal';
const espacosConhecidos = () => (typeof painel !== 'undefined' && painel.dados?.espacos) || [];
const nomeDoEspaco = (slug) => espacosConhecidos().find((e) => e.slug === slug)?.nome || (slug === 'principal' ? 'Principal' : slug);
const temVariosEspacos = () => espacosConhecidos().length > 1;
function ondeDoAlcance(valor) {
  if (valor === 'todos') return { slug: estado.slug, geral: true, espaco: 'todos' };
  if (valor === 'geral') return { slug: estado.slug, geral: true, espaco: espacoDoClienteAberto() };
  return { slug: estado.slug };
}
function rotuloDoAlcance(valor) {
  if (valor === 'todos') return 'de todos os espaços';
  if (valor === 'geral') return temVariosEspacos() ? `do espaço ${nomeDoEspaco(espacoDoClienteAberto())}` : 'gerais';
  return 'desta marca';
}
const radiosDeAlcance = (nome) => `<div class="radios-alcance" style="margin-top:10px;display:flex;gap:14px;flex-wrap:wrap">
  <label><input type="radio" name="${nome}" value="cliente" checked/> desta marca</label>
  <label><input type="radio" name="${nome}" value="geral"/> <span class="rot-este-espaco">geral (todos os clientes)</span></label>
  <label class="so-com-espacos escondido"><input type="radio" name="${nome}" value="todos"/> todos os espaços</label></div>`;
/** Com vários espaços: "Este espaço (Nome)" e a opção "Todos os espaços" aparecem. */
function ajustarRadiosDeAlcance(raiz) {
  const varios = temVariosEspacos();
  for (const l of raiz.querySelectorAll('.so-com-espacos')) l.classList.toggle('escondido', !varios);
  for (const r of raiz.querySelectorAll('.rot-este-espaco')) {
    if (!r.dataset.original) r.dataset.original = r.textContent;
    r.textContent = varios ? `este espaço (${nomeDoEspaco(espacoDoClienteAberto())})` : r.dataset.original;
  }
}
/** "Para quem é" de um item geral (biblioteca ou modelo de card): os espaços e todos. */
function abrirParaQuemDoGeral(item, gravar) {
  if (typeof abrirFolhaParaQuem !== 'function') return;
  abrirFolhaParaQuem({
    titulo: item.nome,
    subtitulo: 'Em qual espaço este item aparece',
    opcoes: opcoesDeEspaco(espacoDoClienteAberto()),
    atual: item.espaco === 'todos' ? 'todos' : item.espaco || 'principal',
    aoEscolher: async (valor) => {
      await gravar(valor);
      recado(`"${item.nome}" agora é ${valor === 'todos' ? 'de todos os espaços' : `do espaço ${nomeDoEspaco(valor)}`}.`, 'bom');
    },
  });
}

/**
 * A lista de modelos do estúdio: só os que servem ao cliente aberto — os gerais e os DELE, os dele
 * primeiro e marcados (13/10/2026, "quais são gerais e quais são do cliente específico"). Agrupada
 * por tipo: capa de Reels, estático e carrossel são trabalhos diferentes, com formato e campos
 * diferentes. Se o modelo que estava escolhido não serve mais, fica o primeiro do mesmo tipo.
 */
function desenharSeletorDeModelos() {
  const atual = $('modelo').value;
  const tipoAtual = estado.modelos.find((m) => m.codigo === atual)?.tipo;
  $('modelo').innerHTML = TIPOS_DE_MODELO
    .map(([tipo, rotulo]) => {
      const dele = estado.modelos.filter((m) => (m.tipo || 'capa') === tipo && serveAoCliente(m))
        .sort((a, b) => (b.dono === estado.slug) - (a.dono === estado.slug));
      if (!dele.length) return '';
      const itens = dele.map((m) => `<option value="${escaparHtml(m.codigo)}">${m.dono ? '★ ' : ''}${escaparHtml(m.nome)} · ${m.largura}×${m.altura}</option>`).join('');
      return `<optgroup label="${rotulo}">${itens}</optgroup>`;
    })
    .join('');
  if (atual && [...$('modelo').options].some((o) => o.value === atual)) $('modelo').value = atual;
  else {
    const mesmoTipo = estado.modelos.find((m) => m.tipo === tipoAtual && serveAoCliente(m));
    if (mesmoTipo) $('modelo').value = mesmoTipo.codigo;
  }
}
// Qual pedido de demanda é o da vez (08/10/2026, QA): clicar na demanda errada e logo na certa
// deixava as duas preenchendo a tela intercaladas — a copy de uma com a tarefa da outra.
let pedidoDemanda = 0;
let abrindoDemanda = 0; // quantas cargas de demanda estão em curso (a gravação do rascunho espera)
async function iniciarEstudio({ slug, modelo, tarefa, preenchido } = {}) {
  // A gravação do rascunho que estava para sair (1,5 s depois da última mudança) sai AGORA, na peça
  // de antes. Sem isto ela disparava no meio da abertura, com o modelo novo na tela, e a peça nova
  // "achava" um rascunho que não era dela (30/09/2026, o teste do lado a lado pegou).
  if (estudioPronto && rascunhoAgendado) await salvarRascunhoJa();
  clearTimeout(historicoAgendado);
  estudioPronto = false;
  estudioVeioDeCliqueEmModelo = !!modelo;
  pedidoDemanda += 1; // uma demanda que ainda estava chegando é da peça de antes: não entra nesta
  zerarPeca();
  // só os clientes do espaço aberto (Story 10.2) — mais o que veio pedido, se for de outro
  const espaco = typeof espacoAberto === 'function' ? espacoAberto() : null;
  const clientes = await tentar(() => window.gerador.clientes({ espaco, incluir: slug || null }), 'carregar clientes');
  if (!clientes?.length) {
    recado('Nenhum cliente cadastrado. Volte ao painel e use "+ Cliente".', 'erro');
    return;
  }

  for (const c of clientes) espacoDosClientes.set(c.slug, c.espaco || 'principal');
  $('cliente').innerHTML = clientes
    .map((c) => `<option value="${escaparHtml(c.slug)}">${escaparHtml(c.nome)}</option>`)
    .join('');
  estado.slug = clientes.some((c) => c.slug === slug) ? slug : clientes[0].slug;
  $('cliente').value = estado.slug;

  estado.modelos = await tentar(() => window.gerador.modelos(), 'carregar modelos');
  desenharSeletorDeModelos();

  // O modelo do clique manda; sem ele, o último usado, que é o mais provável.
  const lembrado = modelo || localStorage.getItem('modelo');
  if (lembrado && serveAoCliente(estado.modelos.find((m) => m.codigo === lembrado))) $('modelo').value = lembrado;

  $('estadoVivo').textContent = estado.ordem.join(' → ');
  for (const b of $('posicaoBloco').children) {
    b.classList.toggle('principal', b.dataset.pos === estado.posicaoBloco);
  }
  await trocarModelo();
  if (!estado.modelo) return; // nenhum modelo serve (o recado já disse): sem prévia nem rascunho
  await carregarCliente();
  await montarVivo();
  estudioPronto = true;

  // Demanda vinda do painel: puxa sozinha, senão a pessoa teria de colar o id
  // que ela já tinha clicado.
  if (tarefa) {
    $('tarefa').value = tarefa;
    await puxarDemanda(tarefa);
  } else if (!preenchido && estado.slug && estado.modelo) {
    // sem demanda: o rascunho deste cliente + modelo, se houver
    const r = await window.gerador.rascunhoLer({ slug: estado.slug, modelo: estado.modelo.codigo }).catch(() => null);
    if (r && !r.tarefa && (await perguntarRascunho(r)) === 'continuar') await aplicarRascunho(r);
  }
  comecarHistorico();

  // Veio de uma opção sem demanda (Story 1.3, 23/09/2026): a frase já dividida para ESTE
  // modelo e a foto que a opção usou. Mesmo caminho da sugestão da demanda — campo a campo,
  // com o evento de digitação para a prévia viva acompanhar. O autor fica com os campos do
  // próprio estúdio, que já vêm do cliente.
  if (preenchido) {
    for (const [slot, texto] of Object.entries(preenchido.valores || {})) {
      if (slot.startsWith('autor_')) continue;
      const campo = document.querySelector(`#campos [data-slot="${slot}"]`);
      if (!campo) continue;
      campo.value = texto;
      campo.dispatchEvent(new Event('input'));
    }
    if (preenchido.foto) escolherFoto(preenchido.foto, preenchido.rotuloFoto || 'foto da opção');
    $('infoDemanda').textContent = 'aberto de uma opção — confira o corte da frase';
    await montarVivo();
  }
}

/** O que há ligado para o cliente aberto (nada é obrigatório): some do estúdio o que não teria efeito. */
let ligadas = { fonte: null, clickup: false };
async function atualizarFerramentas() {
  ligadas = await window.gerador.fonteDasDemandas(espacoDoClienteAberto()).catch(() => ({ fonte: null, clickup: false }));
  $('semFerramenta').classList.toggle('escondido', !!ligadas.fonte);
  $('linhaMinhas').classList.toggle('escondido', !ligadas.fonte);
  $('linhaTarefa').classList.toggle('escondido', ligadas.fonte !== 'clickup');
  $('btTodas').classList.toggle('escondido', ligadas.fonte !== 'clickup');
  desenharEnvioDoEspaco();
}
/** O envio avisa o ClickUp? Só no espaço principal, com a chave, e nunca numa demanda do Cadu. */
const podeAvisarClickUp = () => ligadas.clickup && espacoDoClienteAberto() === 'principal' && !/^ad:/.test(estado.demanda?.id || '');

/** Sem o ClickUp ligado, a caixa dele não aparece; fora do espaço principal (10.4), o envio diz para onde a arte vai. */
function desenharEnvioDoEspaco() {
  const slug = espacoDoClienteAberto();
  const e = espacosConhecidos().find((x) => x.slug === slug);
  const fora = slug !== 'principal';
  $('linhaAvisarClickUp').classList.toggle('escondido', !podeAvisarClickUp());
  $('envioDoEspaco').classList.toggle('escondido', !fora);
  if (fora) $('envioDoEspaco').textContent = e?.drive?.pasta
    ? `Espaço ${e.nome}: ao enviar, a arte vai para a pasta Posts do Drive do espaço, em "<data> <título>".`
    : `Espaço ${e?.nome || slug}: ainda sem pasta do Drive — configure em "Editar espaços" no painel antes de enviar.`;
}

async function carregarCliente() {
  const c = await tentar(() => window.gerador.cliente(estado.slug), 'carregar cliente');
  if (!c) return;
  estado.cliente = c;
  estado.sorteouDoCliente = false;
  void carregarBiblioteca(); // Story 8.32: a biblioteca desta marca e a geral
  desenharSortearDoCliente();
  // A paleta é do cliente, e ele chega DEPOIS do modelo: sem redesenhar aqui, os seletores de
  // cor abriam vazios na primeira vez (achado no teste de tela, 17/09/2026).
  if (estado.modelo) desenharCores();

  await atualizarFerramentas();
  const fonteDestaque = c.tokens?.tipografia?.headline_font || '—';
  $('assinatura').textContent = `${c.nome} · ${Object.keys(c.tokens.cores || {}).length} cores · ${fonteDestaque}`;

  // Card do autor: o que estiver salvo manda; senão, o nome do cliente.
  $('autorNome').value = c.tokens?.textos?.autor_nome || c.nome;
  $('autorHandle').value = c.tokens?.textos?.autor_handle || '';
  desenharAssets();
  // O enquadramento é por cliente: trocar de médico traz o corte dele de volta.
  estado.enquadramento = lerEnquadramentoGuardado(estado.slug);
  desenharEnquadramento({ enviar: false });

  desenharAcervo();
  escolherFoto(estado.foto);
  $('amostraSem').classList.toggle('ativa', !estado.efeitos);
  $('amostraCom').classList.toggle('ativa', estado.efeitos);
}

function desenharAcervo() {
  const alvo = $('acervo');
  alvo.innerHTML = '';

  const auto = document.createElement('div');
  auto.className = `item ${estado.foto === 'auto' ? 'ativa' : ''}`;
  auto.style.display = 'grid';
  auto.style.placeItems = 'center';
  auto.style.fontSize = '11px';
  auto.style.color = 'var(--suave)';
  auto.textContent = 'auto';
  auto.title = 'O sistema escolhe a foto menos usada do acervo';
  auto.onclick = () => escolherFoto('auto');
  alvo.appendChild(auto);

  if (!estado.cliente.fotos.length) {
    const vazio = document.createElement('div');
    vazio.className = 'subtitulo';
    vazio.style.gridColumn = '1 / -1';
    vazio.textContent = 'Acervo vazio — pegue uma foto no Drive do cliente.';
    alvo.appendChild(vazio);
  }

  for (const f of estado.cliente.fotos) {
    const d = document.createElement('div');
    const bloqueada = !f.classificada || f.paciente;
    d.className = `item ${bloqueada ? 'bloqueada' : ''} ${estado.foto === String(f.id) ? 'ativa' : ''}`;
    d.title = f.paciente
      ? 'foto de paciente: não entra em peça automática'
      : !f.classificada
        ? 'sem classificação — classifique pela CLI antes de usar'
        : `${f.tipo} · usada ${f.vezes_usada}x`;

    const img = document.createElement('img');
    mostrarMiniatura(img, f.arquivo_path);
    d.appendChild(img);

    // Apagar do acervo (16/10/2026): 1º clique pergunta, o 2º apaga (sem janela do sistema)
    const x = document.createElement('button');
    x.className = 'apagar-foto';
    x.textContent = '✕';
    x.title = 'Apagar esta foto do acervo do cliente';
    x.onclick = async (ev) => {
      ev.stopPropagation();
      if (!x.classList.contains('confirmar')) {
        x.classList.add('confirmar');
        x.textContent = 'apagar?';
        setTimeout(() => { x.classList.remove('confirmar'); x.textContent = '✕'; }, 3000);
        return;
      }
      const r = await tentar(() => window.gerador.apagarFoto(f.id), 'apagar a foto');
      if (!r) return;
      if (estado.foto === String(f.id)) escolherFoto('auto');
      await carregarCliente();
      desenharAcervo();
      recado('Foto apagada do acervo do cliente (e da pasta de fotos do app).', 'bom');
    };
    d.appendChild(x);

    if (bloqueada) {
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.textContent = f.paciente ? 'paciente' : 'sem classe';
      d.appendChild(tag);

      // Classificar aqui mesmo: sem isto o banco de fotos fica travado e a
      // pessoa precisa sair para a linha de comando para liberar uma foto.
      if (!f.classificada) {
        const caixa = document.createElement('div');
        caixa.className = 'classificar';
        const sel = document.createElement('select');
        sel.innerHTML =
          '<option value="">classificar…</option>' +
          ['retrato', 'equipe', 'clinica', 'procedimento', 'paciente']
            .map((t) => `<option value="${t}">${t}</option>`)
            .join('');
        sel.onclick = (ev) => ev.stopPropagation();
        sel.onchange = async (ev) => {
          if (!ev.target.value) return;
          await tentar(() => window.gerador.classificar(f.id, ev.target.value), 'classificar');
          await carregarCliente();
          await montarVivo();
        };
        caixa.appendChild(sel);
        d.appendChild(caixa);
      }
    } else {
      d.onclick = () => escolherFoto(String(f.id));
    }
    alvo.appendChild(d);
  }
}

/**
 * Oferece guardar no acervo a foto que veio de fora. Não guarda sozinho: o
 * acervo alimenta a escolha automática, e print de teste sujando esse banco é
 * pior que ter de clicar um botão.
 */
function oferecerGuardar(caminho) {
  const alvo = $('guardarFoto');
  alvo.innerHTML = '';
  // Do acervo ou automática: não há o que guardar.
  if (!caminho || caminho === 'auto' || /^\d+$/.test(String(caminho))) {
    alvo.classList.add('escondido');
    return;
  }

  const texto = document.createElement('span');
  texto.textContent = 'Guardar esta foto no acervo do cliente?';

  const tipo = document.createElement('select');
  tipo.innerHTML = ['retrato', 'equipe', 'clinica', 'procedimento', 'avulsa', 'paciente']
    .map((t) => `<option value="${t}"${t === 'retrato' ? ' selected' : ''}>${t}</option>`)
    .join('');

  const guardar = document.createElement('button');
  guardar.className = 'principal';
  guardar.textContent = 'Guardar';
  guardar.onclick = async () => {
    const r = await tentar(
      () => window.gerador.guardarFoto(estado.slug, caminho, tipo.value),
      'guardar a foto',
    );
    if (!r) return;
    alvo.classList.add('escondido');
    await carregarCliente();
    // Passa a apontar para a cópia do acervo: assim a peça pode ser regerada
    // depois mesmo que o arquivo de fora tenha sido apagado.
    estado.foto = String(r.id);
    recado('Guardada no acervo.', 'bom');
  };

  const agora = document.createElement('button');
  agora.textContent = 'Só desta vez';
  agora.onclick = () => alvo.classList.add('escondido');

  alvo.append(texto, tipo, guardar, agora);
  alvo.classList.remove('escondido');
}

function escolherFoto(valor, rotulo) {
  agendarRascunho();
  // A 2ª foto em diante tem a sua (29/09/2026): escolher com ela selecionada não mexe na de cima.
  if (estado.fotoAlvo > 1) {
    const k = estado.fotoAlvo;
    estado.fotosExtras[k] = { foto: valor, rotulo: rotulo || '', enquadramento: { ...(estado.fotosExtras[k]?.enquadramento || ENQUADRAMENTO_PADRAO) } };
    $('fotoEscolhida').textContent = `foto ${k}: ${rotulo || 'escolhida'}`;
    desenharEnquadramento({ enviar: false });
    void montarVivo();
    return;
  }
  estado.foto = valor;
  // As amostras do acabamento usam a MESMA foto da capa: comparar o efeito
  // sobre outra imagem não diz nada, porque o vidro depende do que está atrás.
  const daVez =
    valor === 'auto'
      ? estado.cliente?.fotos.find((f) => f.classificada && !f.paciente)?.arquivo_path
      : estado.cliente?.fotos.find((f) => String(f.id) === valor)?.arquivo_path || valor;
  // a amostra é um quadrinho de 92 px com blur por cima: a miniatura basta (29/10/2026, lentidão com 25 MP)
  if (daVez) void miniDaFoto(daVez).then((m) => { if (estado.foto === valor) document.documentElement.style.setProperty('--amostra-foto', `url("${arquivoUrl(m)}")`); });
  $('fotoEscolhida').textContent = rotulo || (valor === 'auto' ? 'o sistema escolhe' : '');
  oferecerGuardar(valor);
  desenharAcervo();

  // Foto nova, rosto novo: o enquadramento aprendido é recalculado ANTES de
  // remontar, senão a prévia aparece com o corte da foto anterior e o ajuste
  // chega depois, piscando. Silencioso porque é o caminho normal — só fala
  // quando quem clicou pediu explicitamente.
  if (estado.modelo) {
    void (async () => {
      await enquadrarPeloRosto({ silencioso: true });
      // Foto é pesada (vai em base64 dentro do html), então aqui remonta.
      await montarVivo();
    })();
  }
}

async function trocarModelo() {
  const codigo = $('modelo').value;
  // as formas são do modelo: a cor escolhida para o "el-1" de um não vale para o do outro
  if (codigo !== estado.modelo?.codigo) { estado.coresElementos = {}; estado.camadas = {}; for (const q of estado.quadros) delete q.camadas; }
  // e a posição dos textos também: o titulo_1 de um modelo não é o do outro
  if (codigo !== estado.modelo?.codigo) { estado.desloc = {}; for (const q of estado.quadros) delete q.desloc; }
  localStorage.setItem('modelo', codigo);
  estado.modelo = estado.modelos.find((m) => m.codigo === codigo);
  // nenhum modelo serve a este cliente (um espaço novo, Epic 010): diz, em vez de quebrar a tela
  if (!estado.modelo) {
    $('descModelo').textContent = 'nenhum modelo para este cliente';
    recado('Nenhum modelo serve a este cliente ainda. No painel, ponha um modelo neste espaço ou crie um (Do Figma, Do zero).', 'atencao');
    return;
  }
  $('descModelo').textContent = `${rotuloDoTipo(estado.modelo.tipo)} · ${estado.modelo.largura}×${estado.modelo.altura} · ${estado.modelo.usos} uso(s)`;
  aplicarFormatoDoModelo(estado.modelo);
  prepararCarrossel(estado.modelo);
  desenharSortearDoCliente();
  desenharCores();
  void desenharAlvosDeFoto();

  // Os tamanhos à mão deste cliente+modelo, antes de desenhar os campos: eles
  // preenchem o valor de cada caixinha.
  lerCorpos();
  lerPesos();
  // o PADRÃO do cliente + modelo: é com ele que um card ainda não mexido começa (29/09/2026)
  estado.corposBase = { ...estado.corpos };
  estado.pesosBase = { ...estado.pesos };

  desenharCampos(codigo);
  desenharLayoutDoCard();
}

/**
 * Os campos de texto da peça (refeitos em 22/10/2026, Epic 011): os do modelo e os que só o layout
 * próprio de algum card tem (um modelo de card trocado no card). Antes moravam no fim do trocarModelo;
 * agora a troca de layout de um card chama esta função de novo quando o layout traz campo novo.
 */
function slotsDaPeca() {
  const doModelo = estado.modelo?.slots || [];
  const vistos = new Set(doModelo.map((s) => s.slot));
  const extras = [];
  for (const q of [...(estado.quadros || []), ...(estado.layoutUnico ? [{ layout: estado.layoutUnico }] : [])]) {
    for (const s of q?.layout?.slots || []) {
      if (s?.slot && s.tipo === 'texto' && !vistos.has(s.slot)) { vistos.add(s.slot); extras.push(s); }
    }
  }
  return [...doModelo, ...extras];
}

function desenharCampos(codigo = estado.modelo?.codigo) {
  // Um campo por slot de texto do modelo: modelo novo ganha os campos dele sem
  // ninguém mexer na tela.
  const campos = $('campos');
  // a seção "Texto" (mockup V2) pode estar dentro dos campos: sai antes de eles serem refeitos
  if ($('textoSel')?.parentElement === campos) document.querySelector('.ferramentas-card').prepend($('textoSel'));
  campos.innerHTML = '';

  for (const s of slotsDaPeca()) {
    if (s.tipo !== 'texto') continue;
    if (s.slot.startsWith('autor_')) continue; // esses vivem no card do autor

    const id = `campo-${s.slot}`;
    const rotulo = document.createElement('label');
    rotulo.setAttribute('for', id);
    rotulo.textContent = s.descricao ? `${s.slot} — ${s.descricao}` : s.slot;

    // Textarea onde a quebra de linha faz sentido: é por ela que o texto maior
    // do que o modelo pede vira duas linhas em vez de ser recusado.
    // 07/10/2026 ("na aba do titulo_1 não consigo quebrar texto com o enter"): só o campo que o
    // modelo marca como UMA linha fica sem Enter. Antes a regra era pelo nome (headline, apoio) ou
    // pelo limite acima de 40 — e o titulo_1 dos modelos do Figma, sem limite, caía fora.
    const quebravel = !s.uma_linha;
    const campo = document.createElement(quebravel ? 'textarea' : 'input');
    if (campo.tagName === 'INPUT') campo.type = 'text';
    campo.id = id;
    campo.dataset.slot = s.slot;
    campo.dataset.max = s.max_caracteres || '';
    // por cliente (08/10/2026, QA): a memória era só por modelo, e a capa de um cliente abria com
    // a frase digitada para outro
    campo.value = localStorage.getItem(`v:${estado.slug}:${codigo}:${s.slot}`) || '';

    const conta = document.createElement('div');
    conta.className = 'conta';
    conta.id = `conta-${s.slot}`;

    /**
     * Tamanho da fonte deste texto, à mão.
     *
     * 🔴 Pedido do autor: "quero poder definir o tamanho das fontes
     * manualmente". Fica ao lado da contagem de caracteres porque é a mesma
     * decisão — quanto texto cabe e de que tamanho.
     *
     * Vazio = o tamanho do modelo. É o que garante que não exista estado
     * "tamanho misterioso": ou está escrito, ou é o do Figma.
     */
    const linhaCorpo = document.createElement('div');
    linhaCorpo.className = 'desliza';
    linhaCorpo.style.marginTop = '2px';
    const rotCorpo = document.createElement('span');
    rotCorpo.textContent = 'tamanho';
    const campoCorpo = document.createElement('input');
    campoCorpo.type = 'number';
    campoCorpo.min = '20';
    campoCorpo.max = '400';
    campoCorpo.step = '2';
    campoCorpo.style.cssText = 'flex:0 0 84px;width:84px;padding:5px 8px;font-size:12px';
    campoCorpo.dataset.corpo = s.slot;
    campoCorpo.dataset.num = ''; // setas com Shift, duplo clique = padrão, rótulo arrastável (Story 8.9)
    campoCorpo.dataset.passo = '2';
    campoCorpo.placeholder = 'do modelo';
    campoCorpo.value = estado.corpos[s.slot] || '';
    const voltar = document.createElement('button');
    voltar.textContent = 'padrão';
    voltar.style.cssText = 'font-size:11px;padding:5px 9px';
    voltar.title = 'volta ao tamanho que o modelo traz do Figma';

    const mudarCorpo = () => {
      const v = Number(campoCorpo.value);
      if (v > 0) estado.corpos[s.slot] = v;
      else delete estado.corpos[s.slot];
      guardarCorpos();
      // Mensagem em vez de remontar: remontar reembutiria a foto em base64 a
      // cada tecla do campo.
      $('palcoVivo').contentWindow?.postMessage(
        { tipo: 'corpos', valor: { [s.slot]: estado.corpos[s.slot] || 0 } },
        '*',
      );
    };
    campoCorpo.onchange = mudarCorpo;
    voltar.onclick = () => { campoCorpo.value = ''; mudarCorpo(); };

    linhaCorpo.append(rotCorpo, campoCorpo, voltar);

    // A FONTE deste texto, na hora de montar (29/09/2026, "quero poder alterar a fonte a hora que
    // eu quiser"): as da marca por papel, ou qualquer família que o app tem.
    const linhaFonte = document.createElement('div');
    linhaFonte.className = 'desliza';
    const rotFonte = document.createElement('span');
    rotFonte.textContent = 'fonte';
    const seletorFonte = document.createElement('select');
    seletorFonte.dataset.fonteSlot = s.slot;
    seletorFonte.style.cssText = 'flex:1;min-width:0;padding:5px 8px;font-size:12px';
    seletorFonte.innerHTML = '<option value="">a do modelo</option><option value="headline">título da marca</option><option value="body">texto da marca</option><option value="destaque">destaque da marca</option>';
    void window.gerador.familiasDeFonte().then((l) => {
      for (const f of l) seletorFonte.add(new Option(f, `familia:${f}`));
      seletorFonte.value = estado.fontes[s.slot] || '';
    }).catch(() => {});
    seletorFonte.value = estado.fontes[s.slot] || '';
    seletorFonte.onchange = () => {
      if (seletorFonte.value) estado.fontes[s.slot] = seletorFonte.value;
      else delete estado.fontes[s.slot];
      agendarRascunho();
      void montarVivo();
    };
    linhaFonte.append(rotFonte, seletorFonte);

    // A caixa do texto adicionado, só nesta peça (29/09/2026, "poder ajustar isso quando estamos
    // montando o conteúdo"): largura × altura; vazio = o tamanho que o editor predefiniu.
    let linhaCaixa = null;
    if (/^(titulo|apoio)_\d+$/.test(s.slot)) {
      linhaCaixa = document.createElement('div');
      linhaCaixa.className = 'desliza linha-caixa';
      linhaCaixa.dataset.caixa = s.slot;
      const rot = document.createElement('span');
      rot.textContent = 'caixa';
      const campoL = document.createElement('input');
      const campoA = document.createElement('input');
      for (const [c, dica] of [[campoL, 'largura'], [campoA, 'altura']]) {
        c.type = 'number'; c.min = '0'; c.max = '4000'; c.step = '10';
        c.placeholder = dica; c.title = `${dica} da caixa nesta peça (vazio = a do modelo)`;
        c.style.cssText = 'flex:0 0 72px;width:72px;padding:5px 8px;font-size:12px';
      }
      campoL.dataset.caixaL = s.slot;
      campoA.dataset.caixaA = s.slot;
      campoL.value = estado.caixas[s.slot]?.largura || '';
      campoA.value = estado.caixas[s.slot]?.altura || '';
      const x = document.createElement('span');
      x.textContent = '×';
      const padrao = document.createElement('button');
      padrao.textContent = 'padrão';
      padrao.style.cssText = 'font-size:11px;padding:5px 9px';
      padrao.title = 'volta ao tamanho que o modelo traz';
      const mudarCaixa = () => {
        const l = Number(campoL.value);
        const a = Number(campoA.value);
        if (l > 0 || a > 0) estado.caixas[s.slot] = { ...(l > 0 ? { largura: l } : {}), ...(a > 0 ? { altura: a } : {}) };
        else delete estado.caixas[s.slot];
        agendarRascunho();
        void montarVivo();
      };
      campoL.onchange = mudarCaixa;
      campoA.onchange = mudarCaixa;
      padrao.title = 'volta ao tamanho e ao lugar que o modelo traz';
      padrao.onclick = () => {
        campoL.value = ''; campoA.value = '';
        delete estado.desloc[s.slot];
        $('palcoVivo').contentWindow?.postMessage({ tipo: 'desloc', slot: s.slot, dx: 0, dy: 0 }, '*');
        mudarCaixa();
      };
      linhaCaixa.append(rot, campoL, x, campoA, padrao);
    }

    // Peso da fonte deste texto (25/09/2026): preenchida quando a prévia fica pronta, porque
    // os pesos oferecidos dependem da fonte que o modelo usa NESTE texto.
    const linhaPeso = document.createElement('div');
    linhaPeso.className = 'pesos-texto';
    linhaPeso.dataset.pesosSlot = s.slot;

    const atualizar = () => {
      localStorage.setItem(`v:${estado.slug}:${codigo}:${s.slot}`, campo.value);
      atualizarTextoVivo();

      // 🔴 Contagem, não limite.
      //
      // O "25/24" em vermelho era um jeito indireto de perguntar "isso cabe?",
      // de quando o corpo da fonte era fixo. Agora o tamanho é escolhido e o
      // auto-ajuste encolhe até caber — quem responde se cabe é o pixel, e a
      // barra da prévia já diz quando encolheu e quando não cabe nem no menor
      // corpo. Manter o vermelho era reprovar texto que sai perfeito.
      const linhas = campo.value.split('\n');
      const maior = linhas.reduce((a, l) => (l.length > a.length ? l : a), '');
      conta.textContent = campo.value
        ? linhas.length > 1
          ? `${campo.value.length} caracteres · ${linhas.length} linhas (maior: ${maior.length})`
          : `${maior.length} caracteres · Enter quebra a linha`
        : 'Enter quebra a linha';
      conta.classList.remove('estourou');
    };
    campo.oninput = atualizar;

    campos.append(rotulo, campo, conta, linhaCorpo, linhaFonte, ...(linhaCaixa ? [linhaCaixa] : []), linhaPeso);

    if (s.slot === 'apoio') {
      const dica = document.createElement('div');
      dica.className = 'subtitulo';
      dica.style.marginTop = '4px';
      dica.textContent = '↕ arraste os textos na prévia para trocar a ordem';
      campos.appendChild(dica);
    }

    atualizar();
  }
}

// ------------------------------------------------------------- prévia ao vivo

/**
 * Remonta a prévia inteira. Só para o que é pesado — foto, cliente, modelo,
 * acabamento —, porque envolve reembutir a imagem em base64. Texto e posição
 * viajam por mensagem, sem recarregar.
 */
/**
 * 🔴 O pedido da arte, UM SÓ para a prévia e para o Gerar (08/10/2026, revisão de QA).
 *
 * Eram listas escritas à mão em cada lugar, e sempre faltava um campo em uma delas: o Gerar da
 * peça única não levava `coresElementos` nem `semFoto` — a cor trocada numa forma e o "Só texto"
 * apareciam na prévia e sumiam no PNG. Campo novo da arte entra AQUI, e chega aos dois.
 */
function pedidoDaPeca() {
  return {
    slug: estado.slug,
    modelo: estado.modelo.codigo,
    valores: valoresDaTela(),
    foto: estado.foto,
    efeitos: acabamentoValido(),
    offset: estado.offset,
    ordem: estado.ordem,
    ancoraY: ancoraDaPosicao(),
    enquadramento: enquadramentoPedido(),
    corpos: estado.corpos,
    cores: estado.cores,
    soltos: soltosDaPeca(),
    pesos: estado.pesos,
    fotosExtras: fotosExtrasPedidas(),
    caixas: caixasDoCard(),
    fontes: estado.fontes,
    divisao: divisaoDaPeca(),
    coresElementos: estado.coresElementos,
    camadas: estado.camadas,
    elementosDoCard: estado.elementosDoCard,
    tipografia: estado.tipografia,
    semFoto: !!estado.soTexto,
    // Carrossel: a posição do quadro vai junto — é dela que sai a barra "i/N" (Story 1.8).
    ...(estado.modelo?.tipo === 'carrossel'
      ? { progresso: !!estado.progresso, quadro: { atual: estado.quadroAtivo + 1, total: estado.quadros.length || 1, soTexto: !!estado.soTexto, layout: layoutAtivo() } }
      // estático e capa com layout trocado: o layout vai como o de um card só
      : estado.layoutUnico ? { quadro: { atual: 1, total: 1, soTexto: false, layout: estado.layoutUnico } } : {}),
  };
}

/**
 * O pedido de UM card do carrossel, do jeito que a prévia dele mostraria (08/10/2026, QA).
 *
 * 🔴 Card que nunca foi aberto não tem tamanho, peso, fonte nem cor guardados. Antes ele caía nos
 * do card que estava na tela na hora de gerar: aumentar a fonte e trocar a cor só no card 3 fazia
 * os cards 4 a 8 saírem com a fonte e a cor do 3 — e, abertos depois, a prévia mostrava o padrão.
 * Aqui vale a regra do `mostrarQuadro`: sem o seu, o padrão do cliente + modelo.
 */
/** O layout próprio do card aberto (Epic 011): a cópia do modelo de card, ou null (o do modelo). */
function layoutAtivo() {
  // a peça de um card só (estático, capa) tem o layout dela (10/11/2026, "trocar os layouts de cada card/modelo")
  if (!estado.quadros.length) return estado.layoutUnico || null;
  return estado.quadros[estado.quadroAtivo]?.layout || null;
}

function pedidoDoQuadro(q) {
  const e = q.enquadramento || ENQUADRAMENTO_PADRAO;
  return {
    valores: q.valores,
    foto: q.foto || null,
    enquadramento: { zoom: e.zoom / 100, x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0, giro: e.giro || 0, ...(e.fundo ? { fundo: e.fundo } : {}) },
    ordem: q.ordem || null,
    fotosExtras: fotosExtrasPedidas(q.fotosExtras || {}),
    corpos: q.corpos || estado.corposBase || {},
    pesos: q.pesos || estado.pesosBase || {},
    fontes: q.fontes || {},
    coresElementos: q.coresElementos || {},
    camadas: q.camadas || {},
    elementosDoCard: q.elementosDoCard || [],
    tipografia: q.tipografia || {},
    cores: q.cores || {},
    soTexto: !!q.soTexto,
    layout: q.layout || null,
    caixas: caixasDoCard(q.desloc || {}),
    ancoraY: q.posicaoBloco ? (q.posicaoBloco === 'topo' ? 300 : q.posicaoBloco === 'meio' ? 820 : null) : undefined,
  };
}

/**
 * Antes de gerar: o card com foto que nunca foi aberto ganha o corte que ganharia ao abrir — pelo
 * rosto, no alvo aprendido do cliente (só no Mac; no PC, o corte padrão). Sem isto ele saía com o
 * zoom do card que estava na tela, em cima de outra foto.
 */
async function enquadrarQuadrosNaoVisitados() {
  for (const q of estado.quadros) {
    if (q.enquadramento || !q.foto || q.soTexto) continue;
    const r = ehMac ? await window.gerador.enquadrarRosto(estado.slug, q.foto, medidasDoModelo()).catch(() => null) : null;
    q.enquadramento = r?.ok ? { zoom: Math.round(r.zoom * 100), x: Math.round(r.x), y: Math.round(r.y), dx: 0, dy: 0 } : { ...ENQUADRAMENTO_PADRAO };
  }
}

let remontando = null;
/** A medida da arte aberta (o enquadramento pelo rosto calcula nela, não na capa de Reels). */
function medidasDoModelo() {
  return { largura: estado.modelo?.largura || 1080, altura: estado.modelo?.altura || 1920 };
}

async function montarVivo() {
  // Chamadas seguidas (trocar foto e modelo junto) esperariam uma à outra e a
  // última venceria fora de ordem; encadear evita prévia de um estado velho.
  remontando = (remontando || Promise.resolve()).then(async () => {
    const r = await tentar(
      () =>
        window.gerador.htmlPreview(pedidoDaPeca()),
      'prévia',
    );
    if (!r) return;

    // Guarda a resolução da foto para o aviso de zoom: a capa tem 1080px de
    // largura, e foto menor que isso já entra esticada.
    estado.fotoLargura = r.foto?.largura || null;
    estado.fotoMedidas = r.foto || null;
    desenharEnquadramento({ enviar: false });
    desenharMelhorar();

    estado.vivoPronto = false;
    const palco = $('palcoVivo');
    palco.srcdoc = r.html;
    palco.classList.remove('escondido');
    $('preview').classList.add('escondido');
    $('vazio').classList.add('escondido');
    ajustarEscala();
  });
  return remontando;
}

// ------------------------------------------------------------- logo e seta soltas

/**
 * Logo e seta desta peça (25/09/2026, pedido dele olhando o carrossel do Dr. Exemplo Cinco:
 * "para conseguirmos colocar a logo onde eu quiser" e "tenho que ter a liberdade de colocar
 * essa seta ou remover ela").
 *
 * Valem para a peça inteira — todos os quadros do carrossel —, porque logo pulando de lugar
 * entre um card e outro não é marca. Ficam lembradas por cliente + modelo: o próximo carrossel
 * do mesmo cliente já sai com a logo onde ele deixou. O modelo não muda (o calibrado continua
 * intacto); o que muda o modelo é o editor.
 */
function chaveSoltos() {
  return `soltos:${estado.slug}:${estado.modelo?.codigo}`;
}

function soltosDaPeca() {
  const chave = chaveSoltos();
  if (estado.soltosChave !== chave) {
    estado.soltosChave = chave;
    try {
      estado.soltos = JSON.parse(localStorage.getItem(chave) || '{}') || {};
    } catch {
      estado.soltos = {};
    }
  }
  return estado.soltos;
}

/** Junta `valor` no bloco; chave com `undefined` volta para o que o modelo diz. */
function mudarSolto(elemento, valor) {
  const soltos = soltosDaPeca();
  const novo = { ...(soltos[elemento] || {}), ...valor };
  for (const k of Object.keys(novo)) if (novo[k] === undefined) delete novo[k];
  if (Object.keys(novo).length) soltos[elemento] = novo;
  else delete soltos[elemento];
  try {
    localStorage.setItem(chaveSoltos(), JSON.stringify(soltos));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

/** Os controles só aparecem quando o modelo tem logo ou seta — controle sem efeito é defeito. */
function desenharSoltos() {
  const doc = $('palcoVivo').contentDocument;
  const logo = doc?.querySelector('[data-elemento="logo"]');
  const seta = doc?.querySelector('[data-elemento="seta"]');
  $('fsSoltos').classList.toggle('escondido', !logo && !seta);
  $('linhaLogoSolta').classList.toggle('escondido', !logo);
  $('linhaSetaSolta').classList.toggle('escondido', !seta);
  const soltos = soltosDaPeca();
  if (logo) {
    const altura = soltos.logo?.altura || Math.round(logo.getBoundingClientRect().height) || 87;
    $('logoAltura').value = altura;
    $('logoAlturaValor').textContent = `${altura}px`;
  }
  const comSeta = soltos.seta?.visivel !== false;
  $('btSetaSim').classList.toggle('principal', comSeta);
  $('btSetaNao').classList.toggle('principal', !comSeta);
}

$('logoAltura').oninput = () => {
  const altura = Number($('logoAltura').value);
  $('logoAlturaValor').textContent = `${altura}px`;
  $('palcoVivo').contentWindow?.postMessage({ tipo: 'solto', elemento: 'logo', valor: { altura } }, '*');
};
$('logoAltura').onchange = () => mudarSolto('logo', { altura: Number($('logoAltura').value) });
$('btLogoLugar').onclick = () => {
  mudarSolto('logo', { x: undefined, y: undefined, altura: undefined });
  void montarVivo();
};
$('btSetaSim').onclick = () => {
  mudarSolto('seta', { visivel: undefined });
  void montarVivo();
};
$('btSetaNao').onclick = () => {
  mudarSolto('seta', { visivel: false });
  void montarVivo();
};
$('btSetaLugar').onclick = () => {
  mudarSolto('seta', { x: undefined, y: undefined });
  void montarVivo();
};

/**
 * "+ caixa de texto" na tela de gerar (29/09/2026). Relato dele no antes e depois da Dra. Exemplo:
 * "não tem como adicionar uma caixa de texto" — os campos vêm do modelo, e a caixa nova só nascia
 * no editor, que ele não achava daqui. Abre o editor na posição DESTE quadro (capa, miolo ou
 * final) com a caixa já criada; ao fechar, o campo novo aparece aqui, e os textos dos quadros
 * continuam onde estavam.
 */
$('btMaisCaixa').onclick = async () => {
  const m = estado.modelo;
  if (!m) return;
  guardarQuadroAtual();
  const posicao = m.tipo === 'carrossel' && estado.quadros.length
    ? await window.gerador.posicaoDoQuadro({ codigo: m.codigo, atual: estado.quadroAtivo + 1, total: estado.quadros.length, soTexto: !!estado.soTexto })
    : undefined;
  await abrirEditorModelo(m, {
    posicao,
    novoTexto: true,
    aoFechar: async () => {
      const ativo = estado.quadroAtivo;
      estado.modelos = await window.gerador.modelos();
      await trocarModelo();
      if (estado.quadros.length) mostrarQuadro(Math.min(ativo, estado.quadros.length - 1));
    },
  });
};

/**
 * Qual foto do quadro está sendo mexida (29/09/2026, antes e depois do Figma: "quando coloco uma
 * foto ele espelha a de cima com a de baixo"). Só aparece com duas fotos ou mais no layout
 * DESTE quadro — a capa e o final podem ter um número diferente do miolo.
 */
async function desenharAlvosDeFoto() {
  const alvo = $('alvoFoto');
  const m = estado.modelo;
  const fotosDoLayout = m
    ? await window.gerador.fotosDoQuadro({ codigo: m.codigo, atual: estado.quadroAtivo + 1, total: estado.quadros.length || 1, soTexto: !!estado.soTexto }).catch(() => [])
    : [];
  if (divisaoDaPeca()) return desenharAlvosDoLadoALado(alvo);
  if (fotosDoLayout.length < 2) {
    alvo.classList.add('escondido');
    alvo.innerHTML = '';
    estado.fotoAlvo = 1;
    return;
  }
  if (estado.fotoAlvo > fotosDoLayout.length) estado.fotoAlvo = 1;
  const ys = fotosDoLayout.map((f) => f.y);
  const onde = (f) => (f.y === Math.min(...ys) ? 'em cima' : f.y === Math.max(...ys) ? 'embaixo' : 'no meio');
  alvo.innerHTML = '';
  alvo.classList.remove('escondido');
  for (const f of fotosDoLayout) {
    const b = document.createElement('button');
    b.dataset.foto = String(f.indice);
    b.className = f.indice === estado.fotoAlvo ? 'principal' : '';
    const propria = f.indice === 1 || estado.fotosExtras[f.indice]?.foto;
    b.textContent = `Foto ${f.indice} · ${onde(f)}${propria ? '' : ' (igual à 1)'}`;
    b.title = 'A escolha da foto e o zoom/posição valem para esta';
    b.onclick = () => { estado.fotoAlvo = f.indice; void desenharAlvosDeFoto(); desenharEnquadramento({ enviar: false }); };
    alvo.append(b);
  }
  // O material da tarefa já vem com o antes em cima e o depois embaixo (29/09/2026): um botão monta
  // os quadros com ele — uma foto por quadro, dividida nos dois recortes.
  const material = materialDaDemanda();
  if (material) {
    const b = document.createElement('button');
    b.id = 'btMontarMaterial';
    b.className = 'principal';
    b.textContent = 'Montar com o material';
    b.title = 'Uma foto do material por quadro: a metade de cima na foto 1, a de baixo na foto 2';
    b.onclick = () => void montarComMaterial(material);
    alvo.append(b);
  }
}

/** O link do material (pasta ou arquivo do Drive) da demanda aberta, se houver. */
function materialDaDemanda() {
  const links = estado.demanda?.todosOsLinks || [];
  return links.find((l) => l.papel === 'material' && (l.tipo === 'pasta' || l.tipo === 'arquivo'))
    || links.find((l) => l.tipo === 'pasta') || null;
}

// A metade do comparativo centrada: o rosto do antes e depois está no meio do recorte, não no
// terço de cima (que é a mira das fotos de médico).
const ENQUADRAMENTO_METADE = { zoom: 100, x: 50, y: 50 };

/** Divide uma foto (caminho local) e põe as metades no quadro i. */
async function usarDivididaNoQuadro(i, caminho, rotulo) {
  const d = await window.gerador.dividirFoto(caminho);
  const q = estado.quadros[i] || (estado.quadros[i] = { valores: {} });
  q.foto = d.cima;
  q.enquadramento = { ...ENQUADRAMENTO_METADE };
  q.fotosExtras = { 2: { foto: d.baixo, rotulo: `${rotulo} (embaixo)`, enquadramento: { ...ENQUADRAMENTO_METADE } } };
  return d;
}

/**
 * Monta o antes e depois com o material (29/09/2026, pedido dele: "você tem que já sugerir quais
 * imagens vão em quadro"). Uma foto do material por quadro, NA ORDEM da pasta; se o material tem
 * mais fotos que quadros, os quadros que faltam nascem com o texto do último (a copy do antes e
 * depois repete o mesmo texto: "manter a mesma copy nos cards"). Cada metade segue ajustável.
 */
async function montarComMaterial(link) {
  const bt = $('btMontarMaterial');
  if (bt) bt.disabled = true;
  try {
    recado('Lendo o material no Drive…', 'atencao');
    const imagens = (await window.gerador.arquivosDoMaterial({ url: link.url })).filter((a) => a.tipo === 'imagem');
    if (!imagens.length) throw new Error('o material não tem foto');
    guardarQuadroAtual();
    if (!estado.quadros.length) estado.quadros = [{ valores: valoresDaTela() }];
    while (estado.quadros.length < imagens.length) {
      const ultimo = estado.quadros[estado.quadros.length - 1];
      estado.quadros.push({ valores: { ...(ultimo?.valores || {}) } });
    }
    let divisorias = 0;
    for (const [i, a] of imagens.entries()) {
      recado(`Dividindo a foto ${i + 1} de ${imagens.length} (${a.nome})…`, 'atencao');
      const local = await baixarDoDrive({ tarefa: estado.demanda?.id, id: a.id, nome: a.nome });
      const d = await usarDivididaNoQuadro(i, local, a.nome);
      if (d.achouDivisoria) divisorias++;
    }
    desenharBarraQuadros();
    mostrarQuadro(estado.quadroAtivo);
    void montarVivo();
    agendarRascunho();
    recado(`Montado: ${imagens.length} foto(s) do material em ${imagens.length} quadro(s)${divisorias < imagens.length ? ` — em ${imagens.length - divisorias} não achei o filete e cortei no meio` : ''}. Arraste na prévia em cima de cada foto para ajustar.`);
  } catch (e) {
    recado(`Não montei com o material: ${e.message}`, 'erro');
  } finally {
    if (bt) bt.disabled = false;
  }
}

/** O enquadramento da foto selecionada (a 1ª é o de sempre). */
function enquadramentoDoAlvo() {
  if (estado.fotoAlvo > 1) return estado.fotosExtras[estado.fotoAlvo]?.enquadramento || ENQUADRAMENTO_PADRAO;
  return estado.enquadramento || ENQUADRAMENTO_PADRAO;
}

/** As fotos da 2ª em diante como a arte pede: { 2: { foto, zoom, x, y } }. */
function fotosExtrasPedidas(extras = estado.fotosExtras) {
  const saida = {};
  for (const [k, f] of Object.entries(extras || {})) {
    if (!f?.foto) continue;
    const e = f.enquadramento || ENQUADRAMENTO_PADRAO;
    saida[k] = { foto: f.foto, zoom: e.zoom / 100, x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0, giro: e.giro || 0, ...(e.fundo ? { fundo: e.fundo } : {}) };
  }
  return saida;
}

/**
 * Rascunho da peça em andamento (29/09/2026, pergunta dele: "se eu precisar ir pro menu, salva o
 * conteúdo feito? fica como rascunho? pq se não, é para ficar"). Grava sozinho 1,5 s depois de
 * cada mudança FEITA POR ELE, e ao voltar ao painel; reabrir a demanda (ou o cliente + modelo)
 * volta como estava, com "Começar do zero". Gerar a peça não apaga — ele pode voltar e gerar de
 * novo. Tamanho, peso e posição da logo/seta já ficavam por cliente + modelo (localStorage).
 */
let rascunhoAgendado = null;
let restaurandoRascunho = false;
function fotografarRascunho() {
  if (!estado.slug || !estado.modelo) return null;
  if (estado.quadros.length) guardarQuadroAtual();
  return {
    tarefa: estado.demanda?.id || null,
    nomeDemanda: estado.demanda?.nome || null,
    slug: estado.slug,
    modelo: estado.modelo.codigo,
    quadros: estado.quadros,
    quadroAtivo: estado.quadroAtivo,
    valores: estado.quadros.length ? null : valoresDaTela(),
    foto: estado.foto,
    enquadramento: estado.enquadramento,
    fotosExtras: estado.fotosExtras,
    cores: estado.cores,
    ordem: estado.ordem,
    posicaoBloco: estado.posicaoBloco,
    progresso: !!estado.progresso,
    caixas: estado.caixas,
    desloc: estado.desloc,
    fontes: estado.fontes,
    ladoALado: estado.ladoALado,
    coresElementos: estado.coresElementos,
    camadas: estado.camadas,
    elementosDoCard: estado.elementosDoCard,
    tipografia: estado.tipografia,
    notas: estado.notas,
    variantes: estado.variantes,
    versoes: estado.versoes || [],
    soTexto: !!estado.soTexto,
    layoutUnico: estado.layoutUnico || null,
    // os ids do Drive das fotos EM USO — é o que "já usada" procura nas peças (30/09/2026)
    fotosDoDrive: idsDoDriveEmUso(),
    mapaDoDrive: estado.fotosDoDrive,
  };
}
/**
 * Desfazer na tela de gerar (29/09/2026, pedido dele: "na parte de criar o conteúdo ter como
 * desfazer o que foi feito, como se fosse um botão de voltar"). Cada mudança dele vira um passo
 * (o mesmo retrato do rascunho: textos, quadros, fotos, cortes, cores, ordem), até 50; ↶ volta um.
 */
const historico = []; // [{ passo, rotulo, quando }] — Story 8.13: com nome, e refazer
let posicaoNoHistorico = -1;
let proximoRotulo = null;
let historicoAgendado = null;
const NOME_DO_CAMPO = {
  valores: 'Texto', foto: 'Foto', enquadramento: 'Corte da foto', fotosExtras: 'Fotos do card', corpos: 'Tamanho do texto',
  pesos: 'Peso do texto', fontes: 'Fonte', tipografia: 'Tipografia', cores: 'Cores', coresElementos: 'Cor da forma',
  camadas: 'Camadas', elementosDoCard: 'Degradê', desloc: 'Posição do texto', soTexto: 'Só texto', variantes: 'Variantes', notas: 'Nota',
  ordem: 'Ordem do texto', posicaoBloco: 'Posição do bloco', caixas: 'Caixa do texto', progresso: 'Barra de progresso',
  modelo: 'Modelo', ladoALado: 'Lado a lado', slug: 'Cliente',
};
/** O nome do passo: o que mudou de um retrato para o outro (o painel History do PhotoCraft). */
function rotuloDoPasso(antes, depois) {
  if (!antes) return 'Abriu a peça';
  const q0 = antes.quadros || [], q1 = depois.quadros || [];
  if (q1.length > q0.length) return '+ card';
  if (q1.length < q0.length) return 'Card tirado';
  const ids0 = q0.map((q) => q.cardId).join(), ids1 = q1.map((q) => q.cardId).join();
  if (q0.length && ids0 && ids1 && ids0 !== ids1 && [...ids0.split(',')].sort().join() === [...ids1.split(',')].sort().join()) return 'Ordem dos cards';
  for (let i = 0; i < q1.length; i++) {
    for (const c of Object.keys(NOME_DO_CAMPO)) {
      if (JSON.stringify(q0[i]?.[c] ?? null) !== JSON.stringify(q1[i]?.[c] ?? null)) return `${NOME_DO_CAMPO[c]} (card ${i + 1})`;
    }
  }
  for (const c of Object.keys(NOME_DO_CAMPO)) {
    if (c === 'quadros') continue;
    if (JSON.stringify(antes[c] ?? null) !== JSON.stringify(depois[c] ?? null)) return NOME_DO_CAMPO[c];
  }
  return 'Mudança';
}
/** O retrato do passo: o do rascunho SEM as versões (desfazer não apaga versão guardada). */
function retratoDoPasso() {
  const r = fotografarRascunho();
  if (!r) return null;
  const { versoes: _v, ...resto } = r;
  return resto;
}
function registrarPasso() {
  const r = retratoDoPasso();
  if (!r) return;
  const passo = JSON.stringify(r);
  if (historico[posicaoNoHistorico]?.passo === passo) return;
  const antes = historico[posicaoNoHistorico] ? JSON.parse(historico[posicaoNoHistorico].passo) : null;
  historico.splice(posicaoNoHistorico + 1); // mudou depois de desfazer: o que estava "à frente" sai
  historico.push({ passo, rotulo: proximoRotulo || rotuloDoPasso(antes, r), quando: Date.now() });
  proximoRotulo = null;
  if (historico.length > 50) historico.shift();
  posicaoNoHistorico = historico.length - 1;
  desenharHistorico();
}
function comecarHistorico() {
  historico.length = 0;
  posicaoNoHistorico = -1;
  antesDoCard.clear();
  registrarPasso();
}
async function irParaPasso(i) {
  if (i < 0 || i >= historico.length || i === posicaoNoHistorico) return;
  clearTimeout(historicoAgendado);
  posicaoNoHistorico = i;
  await aplicarRascunho(JSON.parse(historico[i].passo), { silencioso: true });
  // o retrato depois de aplicar é o que vale (o estado se acomoda): sem isto, o próximo registro
  // achava diferença e apagava o que estava à frente
  const r = retratoDoPasso();
  if (r) historico[i].passo = JSON.stringify(r);
  desenharHistorico();
  agendarRascunho();
}
async function desfazer() {
  if (posicaoNoHistorico <= 0) return recado('Nada para desfazer.', 'atencao');
  await irParaPasso(posicaoNoHistorico - 1);
  recado(`Desfeito: ${historico[posicaoNoHistorico + 1]?.rotulo || ''}`.trim());
}
async function refazer() {
  if (posicaoNoHistorico >= historico.length - 1) return recado('Nada para refazer.', 'atencao');
  await irParaPasso(posicaoNoHistorico + 1);
  recado(`Refeito: ${historico[posicaoNoHistorico]?.rotulo || ''}`.trim());
}

function desenharHistorico() {
  $('btDesfazer').disabled = posicaoNoHistorico <= 0;
  const lista = $('listaHistorico');
  if (!lista) return;
  lista.innerHTML = '';
  for (let i = historico.length - 1; i >= 0; i--) {
    const h = historico[i];
    const b = document.createElement('button');
    b.className = 'passo' + (i === posicaoNoHistorico ? ' atual' : i > posicaoNoHistorico ? ' futuro' : '');
    b.dataset.passo = String(i);
    b.textContent = h.rotulo;
    b.title = `${new Date(h.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} — clique para voltar a este ponto`;
    b.onclick = () => void irParaPasso(i);
    lista.append(b);
  }
  $('btRefazer').disabled = posicaoNoHistorico >= historico.length - 1;
  $('btDesfazerLat').disabled = posicaoNoHistorico <= 0;
  desenharVersoes();
}

/**
 * Versões com nome (as Versions do LightCraft, as snapshots do PhotoCraft): "Aprovada pela Dra.",
 * "Antes de trocar as fotos". Ficam na peça (vão no rascunho) e FORA do desfazer.
 */
function desenharVersoes() {
  const lista = $('listaVersoes');
  if (!lista) return;
  lista.innerHTML = '';
  (estado.versoes || []).forEach((v, i) => {
    const linha = document.createElement('div');
    linha.className = 'versao';
    linha.dataset.versao = String(i);
    linha.innerHTML = '<button class="n"></button><span class="q"></span><button class="x" title="Apagar esta versão">✕</button>';
    linha.querySelector('.n').textContent = v.nome;
    linha.querySelector('.n').title = 'Voltar a esta versão (o desfazer volta de novo)';
    linha.querySelector('.q').textContent = new Date(v.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    linha.querySelector('.n').onclick = async () => {
      clearTimeout(historicoAgendado);
      registrarPasso();
      proximoRotulo = `Voltou à versão "${v.nome}"`;
      await aplicarRascunho(JSON.parse(v.passo), { silencioso: true });
      registrarPasso();
      agendarRascunho();
      recado(`Versão "${v.nome}" aplicada (⌘Z volta).`);
    };
    linha.querySelector('.x').onclick = () => { estado.versoes.splice(i, 1); desenharVersoes(); agendarRascunho(); };
    lista.append(linha);
  });
}
function guardarVersao(nome) {
  const r = retratoDoPasso();
  if (!r) return;
  estado.versoes = [...(estado.versoes || []), { nome: String(nome || '').trim() || `Versão ${(estado.versoes || []).length + 1}`, quando: Date.now(), passo: JSON.stringify(r) }].slice(-10);
  desenharVersoes();
  agendarRascunho();
  recado(`Versão "${estado.versoes[estado.versoes.length - 1].nome}" guardada.`);
}

/** Segurar \ mostra o card como ele abriu (o "antes" do LightCraft); soltar volta. Só na tela. */
const antesDoCard = new Map();
function chaveDoAntes() { return eCarrosselAberto() ? estado.quadros[estado.quadroAtivo]?.cardId || 'c' : 'peca'; }
function lembrarAntes() {
  const k = chaveDoAntes();
  if (!antesDoCard.has(k) && $('palcoVivo').srcdoc) antesDoCard.set(k, $('palcoVivo').srcdoc);
}
function mostrarAntes(ligar) {
  const f = $('antesPrevia');
  if (!ligar) { f.classList.add('escondido'); $('rotuloAntes').classList.add('escondido'); f.srcdoc = ''; return; }
  const html = antesDoCard.get(chaveDoAntes());
  if (!html) return recado('Ainda não há um "antes" deste card.', 'atencao');
  f.style.cssText = $('palcoVivo').style.cssText;
  f.srcdoc = html;
  f.classList.remove('escondido');
  $('rotuloAntes').classList.remove('escondido');
}
addEventListener('keydown', (e) => {
  if (e.key !== '\\' || e.repeat || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  e.preventDefault();
  mostrarAntes(true);
});
addEventListener('keyup', (e) => { if (e.key === '\\') mostrarAntes(false); });

function agendarRascunho() {
  // Enquanto a demanda chega nada é rascunho ainda (08/10/2026, QA): a gravação automática saía no
  // meio da carga, com a peça vazia, e a própria demanda "achava" esse rascunho e perguntava se
  // era para continuar nele.
  if (restaurandoRascunho || abrindoDemanda || !estudioPronto) return;
  loteIntocado = false; // ele mexeu: a peça do lote passa a ser dele (9.1b, AC 3)
  mexeuNaPecaDaRevisao = true; // "voltar à revisão" só gera se ele mexeu (9.3b, AC 8)
  clearTimeout(historicoAgendado);
  historicoAgendado = setTimeout(registrarPasso, 700);
  if (estado.sincronia) { clearTimeout(agendarRascunho.sinc); agendarRascunho.sinc = setTimeout(sincronizarEstilo, 120); }
  if (eCarrosselAberto()) agendarFaixa();
  clearTimeout(rascunhoAgendado);
  rascunhoAgendado = setTimeout(() => { rascunhoAgendado = null; void salvarRascunhoJa(); }, 1500);
}
async function salvarRascunhoJa() {
  clearTimeout(rascunhoAgendado);
  rascunhoAgendado = null; // "tem gravação pendente?" só é verdade enquanto o relógio corre
  if (restaurandoRascunho) return;
  if (loteIntocado) return; // peça do lote sem mudança: o arquivo segue do lote (9.1b, AC 2)
  const r = fotografarRascunho();
  if (r) await window.gerador.rascunhoSalvar(r).catch(() => {});
  // gravou sem `origem`: a peça é dele agora, e "montada pelo lote" não vale mais (9.1b, AC 3)
  if (r && recadoDoLoteNaTela) {
    recadoDoLoteNaTela = false;
    if (/^Montada pelo lote/.test($('recado').textContent)) recado('');
  }
}
/**
 * Achou rascunho: PERGUNTA antes (30/09/2026). Pedido dele: "tem que ter uma forma de apagar o
 * rascunho deixado salvo … um pop-up abrindo avisando do rascunho e perguntando se vai continuar
 * nele ou se descarta". Antes o rascunho voltava sozinho e o "Começar do zero" ficava numa barra.
 * Descartar apaga o arquivo: a peça abre como da primeira vez (a copy da demanda, se houver).
 */
let ajustandoPeca = false; // "Ajustar (alteração)": a peça gerada entra por cima, o rascunho fica guardado
function perguntarRascunho(r) {
  if (ajustandoPeca) return Promise.resolve('ignorar');
  return new Promise((resolver) => {
    const quando = r.salvoEm ? new Date(r.salvoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const n = r.quadros?.length;
    const texto = (r.valores && Object.values(r.valores).find((v) => String(v || '').trim())) || r.quadros?.[0]?.valores && Object.values(r.quadros[0].valores).find((v) => String(v || '').trim()) || '';
    const folha = document.createElement('div');
    folha.className = 'folha';
    folha.id = 'folhaRascunho';
    folha.innerHTML = `<div class="caixa" style="max-width:460px">
      <h3>Tem um rascunho desta peça</h3>
      <div class="subtitulo">Salvo em ${quando}${n ? ` · ${n} cards` : ''}${r.nomeDemanda ? ` · ${escaparHtml(r.nomeDemanda)}` : ''}</div>
      ${texto ? `<div class="aviso" style="margin-top:12px">“${escaparHtml(String(texto).slice(0, 140))}”</div>` : ''}
      <div class="rodape">
        <button class="principal" data-r="continuar">Continuar de onde parei</button>
        <button data-r="descartar">Descartar e começar do zero</button>
      </div></div>`;
    document.body.append(folha);
    for (const b of folha.querySelectorAll('[data-r]')) {
      b.onclick = async () => {
        folha.remove();
        if (b.dataset.r === 'descartar') {
          await window.gerador.rascunhoApagar(r.tarefa ? { tarefa: r.tarefa } : { slug: r.slug, modelo: r.modelo }).catch(() => {});
          // do zero de verdade: o texto da sessão anterior ficava nos campos (mesmo modelo, mesma tela)
          for (const c of document.querySelectorAll('#campos [data-slot]')) { c.value = ''; c.dispatchEvent(new Event('input')); }
          estado.quadros = [];
          estado.quadroAtivo = 0;
          estado.fotosExtras = {};
          estado.ladoALado = null;
          if (typeof desenharBarraQuadros === 'function') desenharBarraQuadros();
          recado('Rascunho descartado.');
        }
        resolver(b.dataset.r);
      };
    }
  });
}
function escaparHtml(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/**
 * O recado da peça que o LOTE montou (Story 9.1b, 20/10/2026). "Do jeito que você deixou" seria
 * falso: quem deixou foi o lote. Diz a hora em que ele preparou, os avisos dele e, por card, a foto
 * que o APP escolheu (selo; a que veio da copy não leva). Nada é recalculado aqui: tudo sai do bloco
 * `lote` do rascunho. Montada no outro computador, avisa — as fotos baixadas da copy e da pasta
 * (`dados/demandas`) não viajam pela sincronia, e a foto faltando precisa de explicação.
 */
async function recadoDoLote(r) {
  const l = r.lote || {};
  const quando = l.preparadoEm || r.salvoEm;
  const hora = quando ? new Date(quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const aqui = await window.gerador.esteComputador().catch(() => null);
  const outro = l.computador && aqui && l.computador !== aqui;
  const avisos = Array.isArray(l.avisos) ? l.avisos : [];
  recado(
    `Montada pelo lote${outro ? ` em ${l.computador}` : ''}${hora ? ` em ${hora}` : ''} — confira e ajuste.`
      + (outro ? ' As fotos baixadas da copy ficaram no outro computador e podem faltar aqui.' : '')
      + (avisos.length ? ` ⚠ ${avisos.join(' · ')}` : ''),
    avisos.length || outro ? 'atencao' : 'bom',
  );
  recadoDoLoteNaTela = true;
  const fotosDoApp = (Array.isArray(l.fotos) ? l.fotos : []).filter((f) => f?.selo);
  const varios = (l.fotos || []).length > 1;
  selos(fotosDoApp.map((f) => ({ texto: `${varios ? `card ${f.card}: ` : ''}${[f.selo, f.de, f.nome].filter(Boolean).join(' · ')}`, tipo: '' })));
  selosDoLote = fotosDoApp.length > 0;
}

async function aplicarRascunho(r, { silencioso = false, doLote = false } = {}) {
  restaurandoRascunho = true;
  try {
    if (r.modelo && r.modelo !== estado.modelo?.codigo && estado.modelos.some((m) => m.codigo === r.modelo)) {
      $('modelo').value = r.modelo;
      await trocarModelo();
    }
    if (r.foto) estado.foto = r.foto;
    if (r.enquadramento) estado.enquadramento = { ...r.enquadramento };
    estado.fotosExtras = r.fotosExtras ? JSON.parse(JSON.stringify(r.fotosExtras)) : {};
    if (r.cores) estado.cores = r.cores;
    if (Array.isArray(r.ordem) && r.ordem.length) estado.ordem = [...r.ordem];
    if (r.posicaoBloco) aplicarPosicaoBloco(r.posicaoBloco);
    estado.progresso = !!r.progresso;
    estado.caixas = r.caixas ? JSON.parse(JSON.stringify(r.caixas)) : {};
    estado.desloc = r.desloc ? JSON.parse(JSON.stringify(r.desloc)) : {};
    estado.fontes = r.fontes ? { ...r.fontes } : {};
    estado.ladoALado = r.ladoALado ? { ...r.ladoALado } : null;
    estado.coresElementos = r.coresElementos ? { ...r.coresElementos } : {};
    estado.camadas = r.camadas ? JSON.parse(JSON.stringify(r.camadas)) : {};
    estado.elementosDoCard = Array.isArray(r.elementosDoCard) ? JSON.parse(JSON.stringify(r.elementosDoCard)) : [];
    estado.tipografia = r.tipografia ? JSON.parse(JSON.stringify(r.tipografia)) : {};
    estado.notas = Array.isArray(r.notas) ? JSON.parse(JSON.stringify(r.notas)) : [];
    // as versões só vêm do rascunho do disco; o passo do desfazer não as tem (não apaga versão)
    if (Array.isArray(r.versoes)) estado.versoes = JSON.parse(JSON.stringify(r.versoes));
    estado.variantes = Array.isArray(r.variantes) ? JSON.parse(JSON.stringify(r.variantes)) : [];
    estado.soTexto = !!r.soTexto;
    if (r.layoutUnico) estado.layoutUnico = JSON.parse(JSON.stringify(r.layoutUnico)); else delete estado.layoutUnico;
    estado.fotosDoDrive = r.mapaDoDrive ? { ...r.mapaDoDrive } : {};
    desenharCaixas();
    if (estado.modelo?.tipo === 'carrossel' && r.quadros?.length) {
      estado.quadros = JSON.parse(JSON.stringify(r.quadros));
      estado.quadroAtivo = Math.min(Number(r.quadroAtivo) || 0, estado.quadros.length - 1);
      desenharBarraQuadros();
      mostrarQuadro(estado.quadroAtivo);
    } else if (r.valores) {
      for (const [slot, texto] of Object.entries(r.valores)) {
        const campo = document.querySelector(`#campos [data-slot="${slot}"]`);
        if (campo) { campo.value = texto; campo.dispatchEvent(new Event('input')); }
      }
    }
    desenharCores();
    desenharEnquadramento({ enviar: false });
    await desenharAlvosDeFoto();
    await montarVivo();
  } finally {
    restaurandoRascunho = false;
  }
  if (silencioso) return;
  const quando = r.salvoEm ? new Date(r.salvoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  if (doLote) await recadoDoLote(r);
  else recado(`Rascunho de ${quando} restaurado — do jeito que você deixou.`);
  const barra = $('barraRascunho');
  barra.innerHTML = '';
  barra.classList.remove('escondido');
  const rotulo = document.createElement('span');
  rotulo.className = 'subtitulo';
  rotulo.textContent = doLote ? `Montada pelo lote` : `Rascunho de ${quando}`;
  const zero = document.createElement('button');
  zero.textContent = 'Começar do zero';
  zero.onclick = async () => {
    barra.classList.add('escondido');
    await window.gerador.rascunhoApagar(r.tarefa ? { tarefa: r.tarefa } : { slug: r.slug, modelo: r.modelo });
    if (r.tarefa) await puxarDemanda(r.tarefa);
    else { estado.quadros = []; estado.fotosExtras = {}; await iniciarEstudio({ slug: r.slug, modelo: r.modelo }); }
    recado('Recomeçado do zero.');
  };
  barra.append(rotulo, zero);
}
$('btDesfazer').onclick = () => void desfazer();
addEventListener('keydown', (e) => {
  // Cmd+Z fora de campo de texto (dentro dele, é o desfazer da digitação, do próprio navegador);
  // só na tela de gerar — o editor de modelo tem o dele.
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || document.querySelector('.editor-modelo')) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  e.preventDefault();
  // ⇧⌘Z refaz (Story 8.13)
  if (e.shiftKey) void refazer(); else void desfazer();
});
// tudo o que ele mexe no painel da peça conta como mudança
for (const tipo of ['input', 'change']) document.querySelector('.controles').addEventListener(tipo, () => agendarRascunho());

/**
 * O que vai para o motor como `caixas`: o tamanho da caixa (da PEÇA) junto da posição que o card
 * deu ao texto (07/10/2026). Sem argumento, o card que está na tela.
 */
function caixasDoCard(desloc = estado.desloc) {
  const junto = JSON.parse(JSON.stringify(estado.caixas || {}));
  for (const [slot, d] of Object.entries(desloc || {})) {
    if (!d || (!d.dx && !d.dy)) continue;
    junto[slot] = { ...(junto[slot] || {}), dx: d.dx || 0, dy: d.dy || 0 };
  }
  return junto;
}

/** Põe nos campos "caixa L × A" o que estado.caixas tem (depois de restaurar ou desfazer). */
function desenharCaixas() {
  for (const l of document.querySelectorAll('#campos [data-caixa-l]')) l.value = estado.caixas[l.dataset.caixaL]?.largura || '';
  for (const a of document.querySelectorAll('#campos [data-caixa-a]')) a.value = estado.caixas[a.dataset.caixaA]?.altura || '';
}

/** Os campos de texto que o modelo pede, na ordem — é o que cada quadro guarda. */
function slotsDeTexto(m) {
  return m.slots.filter((x) => x.tipo === 'texto' && !x.slot.startsWith('autor_')).map((x) => x.slot);
}

/**
 * Carrossel: a peça vira uma SEQUÊNCIA de quadros.
 *
 * Um quadro é um conjunto de valores; a barra troca entre eles, e o que está na tela é sempre
 * o quadro ativo. Modelo que não é carrossel esconde tudo isto e continua como antes.
 */
function prepararCarrossel(m) {
  const eCarrossel = m.tipo === 'carrossel';
  // o layout da peça era do modelo de antes (outro formato, outros campos)
  delete estado.layoutUnico;
  if (!eCarrossel) { estado.cardsAEnviar = []; estado.quadros = []; desenharCardsAEnviar(); }
  $('legendaTexto').textContent = eCarrossel ? 'Texto do quadro' : 'Texto da capa';
  $('barraQuadros').classList.toggle('escondido', !eCarrossel);
  if (!eCarrossel) {
    estado.quadros = [];
    desenharFaixa(); // a faixa, o relatório e o ◀ ▶ são do carrossel (Story 8.1): somem na capa e no estático
    return;
  }
  if (!estado.quadros.length) {
    estado.quadros = [{ valores: {} }];
    estado.quadroAtivo = 0;
  }
  desenharBarraQuadros();
}

/**
 * O quadro guarda o que é DELE (24/09/2026). Relato dele testando o carrossel: "toda vez que eu
 * mudava algo de um card, e ia pra outro, o que eu fazia no card sumia". Só o texto era do
 * quadro; foto, enquadramento e posição do bloco eram um só para a peça — a foto voltava para a
 * da copy e o zoom do card 2 aparecia no card 1. Cada card tem foto diferente, e cada foto pede
 * o seu corte. Cores, corpos, acabamento e barra continuam da peça: dão unidade ao carrossel.
 */
function guardarQuadroAtual() {
  if (!estado.quadros.length) return;
  estado.quadros[estado.quadroAtivo] = {
    ...estado.quadros[estado.quadroAtivo],
    valores: valoresDaTela(),
    foto: estado.foto,
    enquadramento: { ...(estado.enquadramento || ENQUADRAMENTO_PADRAO) },
    fotosExtras: JSON.parse(JSON.stringify(estado.fotosExtras || {})),
    // tamanho, peso e fonte do CARD (29/09/2026, "cada card individual")
    corpos: { ...estado.corpos },
    pesos: { ...estado.pesos },
    fontes: { ...estado.fontes },
    coresElementos: { ...estado.coresElementos },
    camadas: JSON.parse(JSON.stringify(estado.camadas || {})),
    elementosDoCard: JSON.parse(JSON.stringify(estado.elementosDoCard || [])),
    tipografia: JSON.parse(JSON.stringify(estado.tipografia || {})),
    notas: JSON.parse(JSON.stringify(estado.notas || [])),
    variantes: JSON.parse(JSON.stringify(estado.variantes || [])),
    // as cores do bloco também são do CARD (01/10/2026, "troquei a cor em um card e trocou de todos")
    cores: { ...estado.cores },
    soTexto: !!estado.soTexto,
    ordem: [...estado.ordem],
    posicaoBloco: estado.posicaoBloco,
    // onde este card pôs cada texto (07/10/2026)
    desloc: JSON.parse(JSON.stringify(estado.desloc || {})),
  };
}

/** Põe na tela a posição do bloco guardada no quadro (mesmo caminho do botão). */
function aplicarPosicaoBloco(pos) {
  estado.posicaoBloco = pos;
  for (const o of $('posicaoBloco').children) o.classList.toggle('principal', o.dataset.pos === pos);
}

function mostrarQuadro(i) {
  if (i !== estado.quadroAtivo) estado.camadasMais?.clear(); // o grupo escolhido é do card que estava aberto
  estado.quadroAtivo = i;
  const q = estado.quadros[i] || { valores: {} };
  // as fotos da 2ª em diante são do QUADRO, como a 1ª
  estado.fotosExtras = JSON.parse(JSON.stringify(q.fotosExtras || {}));
  // e o tamanho, o peso e a fonte (29/09/2026): card ainda não mexido começa no padrão, não no
  // que se fez em outro card
  estado.corpos = { ...(q.corpos || estado.corposBase || {}) };
  estado.pesos = { ...(q.pesos || estado.pesosBase || {}) };
  estado.fontes = { ...(q.fontes || {}) };
  estado.coresElementos = { ...(q.coresElementos || {}) };
  estado.camadas = JSON.parse(JSON.stringify(q.camadas || {}));
  estado.elementosDoCard = JSON.parse(JSON.stringify(q.elementosDoCard || []));
  estado.tipografia = JSON.parse(JSON.stringify(q.tipografia || {}));
  estado.notas = JSON.parse(JSON.stringify(q.notas || []));
  estado.variantes = JSON.parse(JSON.stringify(q.variantes || []));
  estado.desloc = JSON.parse(JSON.stringify(q.desloc || {}));
  // card ainda não mexido começa nas cores do modelo, não nas que se escolheu em outro card
  estado.cores = { ...(q.cores || {}) };
  desenharCores();
  estado.soTexto = !!q.soTexto;
  desenharChaveSoTexto();
  desenharLayoutDoCard();
  void desenharCoresDasFormas();
  for (const c of document.querySelectorAll('#campos [data-corpo]')) c.value = estado.corpos[c.dataset.corpo] || '';
  for (const s of document.querySelectorAll('#campos [data-fonte-slot]')) s.value = estado.fontes[s.dataset.fonteSlot] || '';
  estado.fotoAlvo = 1;
  void desenharAlvosDeFoto();
  // O que o quadro guardou volta ANTES de remontar a prévia. Quadro que nunca foi visitado
  // (acabou de chegar da copy ou de "+ quadro") herda o estado da tela.
  if (q.ordem) estado.ordem = [...q.ordem];
  if (q.posicaoBloco) aplicarPosicaoBloco(q.posicaoBloco);
  let remontar = true; // o tamanho, o peso e a fonte são do quadro (29/09/2026): a prévia vem de novo
  if (q.foto && q.enquadramento) {
    // Já visitado: foto e corte DELE, sem o enquadramento automático passar por cima do ajuste.
    estado.foto = q.foto;
    estado.enquadramento = { ...q.enquadramento };
    desenharEnquadramento({ enviar: false });
    $('fotoEscolhida').textContent = `foto do card ${i + 1}`;
    remontar = true;
  } else if (q.foto) {
    // Primeira vez com a foto da copy: escolherFoto enquadra pelo rosto e remonta.
    escolherFoto(q.foto, `foto do card ${i + 1}`);
    remontar = false;
  }
  for (const el of document.querySelectorAll('#campos [data-slot]')) el.value = q.valores[el.dataset.slot] || '';
  $('estadoVivo').textContent = estado.ordem.join(' → ');
  desenharBarraQuadros();
  atualizarTextoVivo();
  if (remontar) void montarVivo();
  // A contagem de caracteres é do próprio campo: dispara o oninput que trocarModelo montou.
  for (const el of document.querySelectorAll('#campos [data-slot]')) el.dispatchEvent(new Event('input'));
}

/**
 * Card SÓ TEXTO (01/10/2026, demanda da Dra. Quarta: "vai ter card que pede só o texto … é bom ter a
 * opção de selecionar se vai ter imagem ou só o texto … card 1 tem foto e card 2 só texto, mas no
 * card 3 está com foto e depois mudo de ideia para só texto"). Liga sozinho quando a copy pede ("Só
 * texto" no card) ou quando o layout do Figma daquela posição não tem foto; a chave troca a qualquer
 * hora, card por card. Na arte: sem foto nenhuma, fica a cor da marca.
 */
function desenharChaveSoTexto() {
  const alvo = $('chaveSoTexto');
  if (!alvo) return;
  alvo.innerHTML = '';
  const rotulo = document.createElement('span');
  rotulo.className = 'subtitulo';
  rotulo.textContent = estado.quadros.length ? `Card ${estado.quadroAtivo + 1}:` : 'Esta peça:';
  alvo.append(rotulo);
  for (const [so, texto] of [[false, 'Com foto'], [true, 'Só texto']]) {
    const b = document.createElement('button');
    b.dataset.soTexto = String(so);
    b.textContent = texto;
    b.className = !!estado.soTexto === so ? 'principal' : '';
    b.onclick = () => trocarSoTexto(so);
    alvo.append(b);
  }
}

/**
 * O layout DESTE card (Epic 011, 22/10/2026 — pedido dele: "quando estou criando o carrossel no editor de
 * conteúdo eu consiga trocar aquele modelo daquele card, podendo ser qualquer um do carrossel, pelo
 * modelo selecionado"; e "leva o layout e adapta ao texto"). Só nos carrosséis do Figma (tela em branco):
 * os modelos em HTML não têm camadas.
 */
const ehCarrosselDoFigma = () => estado.modelo?.tipo === 'carrossel' && /-branco\.html$/.test(estado.modelo?.html_path || '') && estado.quadros.length > 0;
/**
 * Onde o layout troca (10/11/2026, pedido dele: "criar modelos únicos e poder trocar os layouts de cada card/modelo
 * criado conforme eu escolher"): o card do carrossel do Figma e, agora, a peça de um card só — estático e capa do
 * Figma (tela em branco). Os modelos em HTML não têm camadas.
 */
const podeTrocarLayout = () => ehCarrosselDoFigma() || (!!estado.modelo && estado.modelo.tipo !== 'carrossel' && /-branco\.html$/.test(estado.modelo.html_path || ''));
const rotuloDoCard = () => (estado.quadros.length ? `card ${estado.quadroAtivo + 1}` : estado.modelo?.tipo === 'capa' ? 'capa' : 'peça');
/** O formato do layout serve nesta peça? (a capa 9:16 não entra no card 4:5) */
const formatoServe = (item) => {
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1350;
  return !item?.largura || !item?.altura || Math.abs(item.altura / item.largura - A / L) < 0.03;
};

function desenharLayoutDoCard() {
  const alvo = $('layoutDoCard');
  if (!alvo) return;
  alvo.classList.toggle('escondido', !podeTrocarLayout());
  alvo.innerHTML = '';
  if (!podeTrocarLayout()) return;
  const l = layoutAtivo();
  const rot = document.createElement('span');
  rot.className = 'nome-layout';
  rot.textContent = `Layout: ${l ? `${l.nome} (${l.onde === 'geral' ? 'geral' : l.onde === 'fila' ? 'fila de cadastro' : 'desta marca'})` : 'do modelo'}`;
  const trocar = document.createElement('button');
  trocar.textContent = 'Trocar o layout…';
  trocar.title = `Escolher um layout (desta marca ou geral) para ${estado.quadros.length ? 'ESTE card' : 'esta peça'} — o texto se adapta`;
  trocar.onclick = () => void abrirFolhaDeLayouts();
  alvo.append(rot, trocar);
  if (l) {
    const voltar = document.createElement('button');
    voltar.textContent = 'Voltar ao do modelo';
    voltar.onclick = () => void aplicarLayoutNoCard(null);
    alvo.append(voltar);
  }
  const guardar = document.createElement('button');
  guardar.textContent = 'Guardar como modelo de card';
  guardar.title = 'Guarda o layout deste card para usar em qualquer card (desta marca ou de todos os clientes)';
  guardar.onclick = () => void guardarCardComoModelo();
  alvo.append(guardar);
}

/** Troca o layout do card ativo (null = volta ao do modelo) e redivide o texto do card nos campos novos. */
async function aplicarLayoutNoCard(copia, { calado = false } = {}) {
  if (!estado.quadros.length) return aplicarLayoutNaPeca(copia, { calado });
  guardarQuadroAtual();
  const i = estado.quadroAtivo;
  const q = { ...estado.quadros[i] };
  if (copia) q.layout = copia; else delete q.layout;
  // o texto do card vai para os campos do layout novo ("leva o layout e adapta ao texto")
  const novos = await window.gerador.encaixarCopy({ modelo: estado.modelo.codigo, quadros: [{ valores: q.valores || {}, copia: estado.demanda?.quadros?.[i] || '', soTexto: !!q.soTexto, layout: q.layout || null, redividir: true }] }).catch(() => null);
  if (novos?.[0]) q.valores = novos[0];
  // a posição e a caixa dos textos eram do layout antigo
  delete q.desloc;
  estado.quadros[i] = q;
  // campo que só o layout novo tem: os campos da tela são refeitos
  const naTela = new Set([...document.querySelectorAll('#campos [data-slot]')].map((c) => c.dataset.slot));
  if ((q.layout?.slots || []).some((s) => s.tipo === 'texto' && !naTela.has(s.slot))) desenharCampos();
  const m = minis.get(q.cardId);
  if (m) m.chave = null;
  estado.desloc = {};
  mostrarQuadro(i);
  desenharBarraQuadros();
  agendarRascunho();
  if (!calado) recado(copia ? `Card ${i + 1} com o layout "${copia.nome}" — confira o texto em cada campo.` : `Card ${i + 1} voltou ao layout do modelo.`);
}

/**
 * O mesmo na peça de um card só (estático, capa — 10/11/2026): o layout fica em `estado.layoutUnico` (vai no
 * rascunho e no pedido da prévia e do Gerar como o de um card só) e o texto vai para os campos do layout novo.
 */
async function aplicarLayoutNaPeca(copia, { calado = false } = {}) {
  if (!estado.modelo) return;
  if (copia && !formatoServe(copia)) return recado(`"${copia.nome}" é de outro formato — use numa peça ${copia.altura / copia.largura > 1.6 ? 'de capa (9:16)' : 'de card (4:5)'}.`, 'atencao');
  const antes = valoresDaTela();
  if (copia) estado.layoutUnico = copia; else delete estado.layoutUnico;
  const novos = await window.gerador.encaixarCopy({ modelo: estado.modelo.codigo, quadros: [{ valores: antes, copia: '', soTexto: false, layout: estado.layoutUnico || null, redividir: true }] }).catch(() => null);
  estado.desloc = {};
  desenharCampos();
  const valores = novos?.[0] || antes;
  for (const campo of document.querySelectorAll('#campos [data-slot]')) campo.value = valores[campo.dataset.slot] ?? '';
  desenharLayoutDoCard();
  // o input do campo é o que redesenha a prévia (e agenda o rascunho)
  document.querySelector('#campos [data-slot]')?.dispatchEvent(new Event('input'));
  agendarRascunho();
  if (!calado) recado(copia ? `A ${rotuloDoCard()} com o layout "${copia.nome}" — confira o texto em cada campo.` : `A ${rotuloDoCard()} voltou ao layout do modelo.`);
}

/** A cópia que vai dentro do card, a partir do item da lista (sem mais nada do modelo de card). */
const copiaDoItem = (item) => ({ nome: item.nome, onde: item.onde, papel: item.papel, largura: item.largura, altura: item.altura, elementos: JSON.parse(JSON.stringify(item.elementos)), estilos: item.estilos ? JSON.parse(JSON.stringify(item.estilos)) : null, slots: item.slots || [], temFoto: !!item.temFoto });

async function miniaturaDoLayout(caixa, item) {
  const i = estado.quadroAtivo;
  const q = estado.quadros[i] || {};
  const copia = copiaDoItem(item);
  const novos = await window.gerador.encaixarCopy({ modelo: estado.modelo.codigo, quadros: [{ valores: q.valores || {}, copia: estado.demanda?.quadros?.[i] || '', soTexto: !!q.soTexto, layout: copia, redividir: true }] }).catch(() => null);
  const base = pedidoDaPeca();
  const pedido = { ...base, valores: novos?.[0] || base.valores, caixas: {}, quadro: { ...(base.quadro || {}), layout: copia } };
  const r = await window.gerador.htmlPreview(pedido).catch(() => null);
  const f = caixa.querySelector('iframe');
  if (!f || !r?.html) return;
  const L = estado.modelo.largura || 1080;
  const A = estado.modelo.altura || 1350;
  const w = caixa.clientWidth || 140;
  const k = w / L;
  f.style.cssText = `width:${L}px;height:${A}px;transform:scale(${k});left:0;top:0`;
  f.srcdoc = r.html;
}

async function abrirFolhaDeLayouts() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaLayouts';
  const caixa = document.createElement('div');
  caixa.className = 'caixa lc-caixa';
  caixa.innerHTML = `<h3>Layout ${estado.quadros.length ? `do card ${estado.quadroAtivo + 1}` : `da ${rotuloDoCard()}`}</h3><div class="subtitulo">O texto se adapta ao layout escolhido. A foto e as cores continuam as de agora. Só aparecem os layouts deste formato.</div><div id="lcCorpo">lendo os modelos de card…</div><div class="rodape"><button id="lcFila" title="Cole o link de um carrossel ou de uma SEÇÃO do Figma: cada card/frame vira um item da fila, que você ajusta aqui e salva">Cadastrar do Figma em fila…</button><button id="lcModelo">Voltar ao layout do modelo</button><button id="lcFechar">Fechar</button></div>`;
  folha.append(caixa);
  document.body.append(folha);
  const fechar = () => folha.remove();
  caixa.querySelector('#lcFechar').onclick = fechar;
  caixa.querySelector('#lcModelo').onclick = () => { fechar(); void aplicarLayoutNoCard(null); };
  caixa.querySelector('#lcModelo').disabled = !layoutAtivo();
  caixa.querySelector('#lcFila').onclick = () => { fechar(); abrirFolhaDaFila(); };
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  let tudo;
  try {
    tudo = await window.gerador.modelosDeCard(estado.slug);
  } catch (e) {
    caixa.querySelector('#lcCorpo').textContent = `Não li os modelos de card: ${e.message}`;
    return;
  }
  const corpo = caixa.querySelector('#lcCorpo');
  corpo.innerHTML = '';
  const atual = layoutAtivo();
  const rotPapel = { corpo: 'corpo', cta: 'CTA (último card)', capa: 'capa', 'so-texto': 'só texto' };
  // só os do formato desta peça (a seção do Figma traz capa 9:16 e card 4:5 juntos — 10/11/2026)
  for (const [titulo, itens, onde] of [[`Desta marca (${estado.cliente?.nome || estado.slug})`, (tudo.marca || []).filter(formatoServe), 'cliente'], [temVariosEspacos() ? 'Gerais (deste espaço e de todos)' : 'Gerais (todos os clientes)', (tudo.geral || []).filter(formatoServe), 'geral']]) {
    const h = document.createElement('h4');
    h.textContent = titulo;
    h.style.margin = '12px 0 0';
    corpo.append(h);
    if (!itens.length) {
      const v = document.createElement('div');
      v.className = 'subtitulo';
      v.textContent = 'Nenhum ainda. Guarde um card com "Guardar como modelo de card".';
      corpo.append(v);
      continue;
    }
    const grade = document.createElement('div');
    grade.className = 'lc-grade';
    for (const item of itens) {
      const b = document.createElement('div');
      b.className = 'lc-item' + (atual && atual.nome === item.nome && atual.onde === onde ? ' atual' : '');
      b.dataset.layout = item.nome;
      b.dataset.onde = onde;
      b.innerHTML = '<div class="lc-th"><iframe tabindex="-1" aria-hidden="true"></iframe></div><div class="lc-nome"></div><div class="lc-sub"></div><div class="lc-acoes"><button class="para-quem escondido" title="Para quem é — este espaço ou todos os espaços">◎</button><button class="ren" title="Renomear">✎</button><button class="apaga" title="Apagar o modelo de card (os cards que já usam ficam como estão)">✕</button></div>';
      b.querySelector('.lc-nome').textContent = item.nome;
      b.querySelector('.lc-sub').textContent = `${rotPapel[item.papel] || item.papel} · ${item.temFoto ? 'com foto' : 'sem foto'}${onde === 'geral' && temVariosEspacos() ? (item.espaco === 'todos' ? ' · todos os espaços' : ' · este espaço') : ''}`;
      if (onde === 'geral' && temVariosEspacos()) {
        const pq = b.querySelector('.para-quem');
        pq.classList.remove('escondido');
        pq.onclick = () => abrirParaQuemDoGeral(item, async (espaco) => { await window.gerador.modelosDeCardAlcance({ nome: item.nome, espaco }); fechar(); void abrirFolhaDeLayouts(); });
      }
      b.onclick = (e) => {
        if (e.target.closest('button')) return;
        fechar();
        void aplicarLayoutNoCard(copiaDoItem({ ...item, onde }));
      };
      // renomear no próprio nome (o prompt() não existe no Electron)
      b.querySelector('.ren').onclick = () => {
        const nomeEl = b.querySelector('.lc-nome');
        const inp = document.createElement('input');
        inp.value = item.nome;
        inp.maxLength = 60;
        inp.style.cssText = 'width:100%;font-size:12px';
        nomeEl.replaceWith(inp);
        inp.focus();
        inp.select();
        const concluir = async (salvar) => {
          if (!salvar || !inp.value.trim() || inp.value.trim() === item.nome) { inp.replaceWith(nomeEl); return; }
          try { await window.gerador.modelosDeCardRenomear({ slug: estado.slug, geral: onde === 'geral', nome: item.nome, novo: inp.value }); fechar(); void abrirFolhaDeLayouts(); } catch (e) { recado(`Não renomeei: ${e.message}`); inp.replaceWith(nomeEl); }
        };
        inp.onkeydown = (e) => { if (e.key === 'Enter') void concluir(true); if (e.key === 'Escape') void concluir(false); };
        inp.onblur = () => void concluir(true);
      };
      b.querySelector('.apaga').onclick = async () => {
        if (b.dataset.confirmar !== '1') { b.dataset.confirmar = '1'; b.querySelector('.apaga').textContent = 'apagar?'; return; }
        try { await window.gerador.modelosDeCardApagar({ slug: estado.slug, geral: onde === 'geral', nome: item.nome }); b.remove(); recado(`"${item.nome}" saiu dos modelos de card.`); } catch (e) { recado(`Não apaguei: ${e.message}`); }
      };
      grade.append(b);
      void miniaturaDoLayout(b.querySelector('.lc-th'), item);
    }
    corpo.append(grade);
  }
}

/** Guarda o layout do card aberto (o do modelo ou o próprio) como modelo de card. */
async function guardarCardComoModelo() {
  if (!podeTrocarLayout()) return;
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaGuardarLayout';
  const total = estado.quadros.length;
  const i = estado.quadroAtivo;
  const papelSugerido = !total ? (estado.modelo?.tipo === 'capa' ? 'capa' : 'corpo') : i === 0 ? 'capa' : i === total - 1 ? 'cta' : estado.soTexto ? 'so-texto' : 'corpo';
  folha.innerHTML = `<div class="caixa"><h3>Guardar o layout ${total ? `do card ${i + 1}` : `da ${rotuloDoCard()}`}</h3>
    <div class="subtitulo">Só o layout (camadas, posições e estilos). O texto e a foto ficam no card.</div>
    <label style="display:block;margin-top:12px">Nome<input id="glNome" maxlength="60" placeholder="ex.: Corpo com número grande" style="width:100%"/></label>
    <label style="display:block;margin-top:10px">Papel<select id="glPapel"><option value="corpo">corpo</option><option value="cta">CTA (último card)</option><option value="capa">capa</option><option value="so-texto">só texto</option></select></label>
    ${radiosDeAlcance('glOnde')}
    <div class="aviso escondido" id="glErro"></div>
    <div class="rodape"><button id="glCancelar">Cancelar</button><button id="glGuardar" class="ok">Guardar</button></div></div>`;
  document.body.append(folha);
  folha.querySelector('#glPapel').value = papelSugerido;
  ajustarRadiosDeAlcance(folha);
  const fechar = () => folha.remove();
  folha.querySelector('#glCancelar').onclick = fechar;
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  folha.querySelector('#glNome').focus();
  folha.querySelector('#glGuardar').onclick = async () => {
    const nome = folha.querySelector('#glNome').value;
    const alcance = folha.querySelector('input[name=glOnde]:checked').value;
    try {
      const layout = await window.gerador.layoutDoQuadro({ codigo: estado.modelo.codigo, quadro: { atual: i + 1, total: total || 1, soTexto: !!estado.soTexto, layout: layoutAtivo() } });
      const r = await window.gerador.modelosDeCardGuardar({ ...ondeDoAlcance(alcance), nome, layout, papel: folha.querySelector('#glPapel').value, ajustes: ajustesDoCard() });
      fechar();
      recado(`"${r.nome}" guardado nos modelos de card ${rotuloDoAlcance(alcance)}.`);
    } catch (e) {
      const erro = folha.querySelector('#glErro');
      erro.textContent = e.message;
      erro.classList.remove('escondido');
    }
  };
}

/** O que ele ajustou no card aberto e vai junto ao guardar o layout: posição e caixa dos textos, cor das formas. */
const ajustesDoCard = () => ({ caixas: caixasDoCard(), coresElementos: estado.coresElementos || {} });

/**
 * A fila de cadastro (Story 11.3, pedido dele: "cadastrar mais de um de uma vez e no fim ir ajustando ele no
 * editor, salvando e editando o próximo da fila de cadastro"). Os cards de um link do Figma entram na fila;
 * cada um é aplicado no card aberto, ele ajusta e "Salvar e próximo" guarda e abre o seguinte. No fim (ou
 * ao encerrar) o card volta ao layout que tinha.
 */
let fila = null;

function abrirFolhaDaFila() {
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaFila';
  folha.innerHTML = `<div class="caixa"><h3>Cadastrar modelos de card em fila</h3>
    <div class="subtitulo">Cole o link de um carrossel, de um card ou de uma <b>seção</b> do Figma com os modelos soltos. Cada card/frame vira um item da fila: abre aqui na ${rotuloDoCard()}, você ajusta e salva. O de outro formato (capa 9:16 num card 4:5) vai como veio.</div>
    <label style="display:block;margin-top:12px">Link do Figma<input id="fiLink" type="text" placeholder="https://www.figma.com/design/…?node-id=…" style="width:100%"/></label>
    ${radiosDeAlcance('fiOnde')}
    <div class="aviso escondido" id="fiErro"></div>
    <div class="rodape"><button id="fiCancelar">Cancelar</button><button id="fiLer" class="ok">Ler os cards</button></div></div>`;
  document.body.append(folha);
  const fechar = () => folha.remove();
  folha.querySelector('#fiCancelar').onclick = fechar;
  ajustarRadiosDeAlcance(folha);
  folha.querySelector('#fiLink').focus();
  folha.querySelector('#fiLer').onclick = async () => {
    const bt = folha.querySelector('#fiLer');
    const erro = folha.querySelector('#fiErro');
    bt.disabled = true;
    bt.textContent = 'lendo e conferindo com o Figma…';
    try {
      const r = await window.gerador.modelosDeCardDoFigma({ url: folha.querySelector('#fiLink').value.trim(), slug: estado.slug || null });
      if (!r?.layouts?.length) throw new Error('o link não tem cards');
      fechar();
      comecarFila(r.layouts, folha.querySelector('input[name=fiOnde]:checked').value, r.avisos || []);
    } catch (e) {
      erro.textContent = e.message;
      erro.classList.remove('escondido');
      bt.disabled = false;
      bt.textContent = 'Ler os cards';
    }
  };
}

function comecarFila(layouts, alcance, avisos = []) {
  const i = estado.quadroAtivo;
  fila = { itens: layouts, pos: 0, alcance, salvos: 0, card: i, antes: layoutAtivo() };
  if (avisos.length) recado(avisos.join(' · '), 'aviso');
  void abrirItemDaFila();
}

const papelDoItem = (n, total) => (n === 0 && total > 1 ? 'capa' : n === total - 1 && total > 1 ? 'cta' : 'corpo');

async function abrirItemDaFila() {
  if (!fila) return;
  const item = fila.itens[fila.pos];
  if (estado.quadros.length && estado.quadroAtivo !== fila.card) abrirCard(fila.card);
  // de outro formato (a seção traz capa 9:16 e card 4:5 juntos — 10/11/2026): não cabe na peça aberta;
  // vai para a biblioteca como está, e o ajuste fica para quando ele abrir uma peça daquele formato
  fila.foraDoFormato = !formatoServe(item);
  if (fila.foraDoFormato) { estado.desloc = {}; return desenharFila(); }
  await aplicarLayoutNoCard({ nome: item.nome, onde: 'fila', papel: papelDoItem(fila.pos, fila.itens.length), elementos: JSON.parse(JSON.stringify(item.elementos)), estilos: item.estilos || null, slots: item.slots || [], temFoto: item.elementos.some((e) => e.tipo === 'foto' || e.slot === 'foto') }, { calado: true });
  estado.desloc = {};
  estado.coresElementos = {};
  desenharFila();
}

function desenharFila() {
  const alvo = $('filaDeCards');
  if (!alvo) return;
  alvo.classList.toggle('escondido', !fila);
  alvo.innerHTML = '';
  if (!fila) return;
  const item = fila.itens[fila.pos];
  alvo.innerHTML = `<div class="fc-topo"></div>
    <div class="fc-conferencia"></div>
    <div class="fc-linha"><input type="text" id="fcNome" maxlength="60"/><select id="fcPapel"><option value="corpo">corpo</option><option value="cta">CTA (último card)</option><option value="capa">capa</option><option value="so-texto">só texto</option></select></div>
    <div class="fc-linha"><button id="fcSalvar" class="ok">Salvar e próximo</button><button id="fcPular">Pular</button><button id="fcEncerrar">Encerrar a fila</button></div>`;
  alvo.querySelector('.fc-topo').textContent = `Fila de cadastro: ${fila.pos + 1} de ${fila.itens.length} (${rotuloDoAlcance(fila.alcance)}) — ${fila.foraDoFormato ? `"${item.nome}" é ${item.altura / item.largura > 1.6 ? 'capa 9:16' : 'de outro formato'}: salva como está (para ajustar, abra uma peça desse formato)` : 'ajuste o card e salve'}`;
  // a conferência com o Figma deste card (09/11/2026): fiel, difere (com o destaque) ou não conferido
  const c = item.conferencia;
  const conf = alvo.querySelector('.fc-conferencia');
  conf.classList.toggle('escondido', !c);
  if (c) {
    conf.className = `fc-conferencia ${c.erro ? 'sem' : c.passou ? 'fiel' : 'difere'}`;
    conf.textContent = `${c.erro ? '◌' : c.passou ? '✓' : '⚠'} ${c.frase}`;
    if (c.imagem) {
      const ver = document.createElement('button');
      ver.textContent = 'ver onde difere';
      ver.onclick = () => { const img = alvo.querySelector('.fc-destaque'); img.classList.toggle('escondido'); ver.textContent = img.classList.contains('escondido') ? 'ver onde difere' : 'esconder'; };
      const img = document.createElement('img');
      img.className = 'fc-destaque escondido';
      img.src = c.imagem;
      img.alt = 'Em magenta, o que difere do Figma';
      conf.append(' ', ver, img);
    }
  }
  alvo.querySelector('#fcNome').value = item.nome;
  alvo.querySelector('#fcPapel').value = papelDoItem(fila.pos, fila.itens.length);
  alvo.querySelector('#fcSalvar').onclick = () => void salvarItemDaFila();
  alvo.querySelector('#fcPular').onclick = () => void proximoDaFila();
  alvo.querySelector('#fcEncerrar').onclick = () => void encerrarFila();
}

async function salvarItemDaFila() {
  if (!fila) return;
  const item = fila.itens[fila.pos];
  const nome = $('fcNome').value;
  try {
    if (estado.quadros.length) guardarQuadroAtual();
    // fora do formato, nada da peça aberta vai junto: o item sobe como veio do Figma
    await window.gerador.modelosDeCardGuardar({ ...ondeDoAlcance(fila.alcance), nome, layout: { largura: item.largura, altura: item.altura, elementos: item.elementos, estilos: item.estilos, origem: item.origem }, papel: $('fcPapel').value, ajustes: fila.foraDoFormato ? null : ajustesDoCard() });
    fila.salvos++;
    recado(`"${nome.trim()}" guardado (${fila.salvos} na fila até agora).`);
    await proximoDaFila();
  } catch (e) {
    recado(`Não guardei: ${e.message}`, 'erro');
  }
}

async function proximoDaFila() {
  if (!fila) return;
  if (fila.pos + 1 >= fila.itens.length) return encerrarFila();
  fila.pos++;
  await abrirItemDaFila();
}

async function encerrarFila() {
  if (!fila) return;
  const { antes, salvos, card } = fila;
  fila = null;
  desenharFila();
  if (estado.quadros.length && estado.quadroAtivo !== card) abrirCard(card);
  await aplicarLayoutNoCard(antes, { calado: true });
  estado.desloc = {};
  recado(`Fila encerrada: ${salvos} layout(s) guardado(s). ${estado.quadros.length ? `O card ${card + 1}` : `A ${rotuloDoCard()}`} voltou ao layout que tinha.`);
}

function trocarSoTexto(so) {
  if (!!estado.soTexto === so) return;
  estado.soTexto = so;
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], soTexto: so };
  agendarRascunho();
  desenharChaveSoTexto();
  if (estado.quadros.length) desenharBarraQuadros();
  void montarVivo();
  recado(so ? 'Só texto: este card sai sem foto, com a cor da marca.' : 'Com foto de novo.');
}

/**
 * Os cards nos campos do modelo que está aberto AGORA (07/10/2026, "não está pegando a copy das
 * descrições nos cards"). O card que ficou sem texto nos campos do modelo novo recebe o texto de
 * novo — o que ele tinha no modelo antigo, ou a copy da demanda. Ver o canal 'encaixar-copy'.
 */
async function reencaixarCopy({ daCopy = false } = {}) {
  if (!estado.modelo) return 0;
  const copia = estado.demanda?.quadros || [];
  const pedido = estado.quadros.length
    ? estado.quadros.map((q, i) => ({ valores: daCopy ? {} : q.valores || {}, copia: copia[i] || '', soTexto: !!q.soTexto, layout: q.layout || null }))
    : null;
  if (!pedido) return 0;
  const novos = await window.gerador.encaixarCopy({ modelo: estado.modelo.codigo, quadros: pedido }).catch(() => null);
  let n = 0;
  for (const [i, v] of (novos || []).entries()) {
    if (!v) continue;
    estado.quadros[i] = { ...estado.quadros[i], valores: v };
    n += 1;
  }
  return n;
}

/** Modelo do Figma: a posição (capa/miolo/final) que não tem foto no layout já nasce só texto. */
async function marcarSoTextoDoModelo() {
  const m = estado.modelo;
  if (!m || !/-branco\.html$/.test(m.html_path || '') || !estado.quadros.length) return;
  const total = estado.quadros.length;
  for (const [i, q] of estado.quadros.entries()) {
    if (q.soTexto) continue;
    const fotos = await window.gerador.fotosDoQuadro({ codigo: m.codigo, atual: i + 1, total, layout: q.layout || null }).catch(() => null);
    if (fotos && !fotos.length) q.soTexto = true;
  }
  estado.soTexto = !!estado.quadros[estado.quadroAtivo]?.soTexto;
  desenharChaveSoTexto();
  desenharBarraQuadros();
}

/**
 * "Cards a enviar" (08/10/2026, pedido dele: "alterei o card 3 e 5, aí eu seleciono eles e envia
 * para o Drive"). Nenhum marcado = todos, que é o envio de sempre. Com marcados, só eles sobem —
 * e substituem os de mesmo nome na pasta; os outros cards ficam como estão lá.
 */
function desenharCardsAEnviar() {
  const n = estado.modelo?.tipo === 'carrossel' ? estado.quadros.length : 0;
  estado.cardsAEnviar = estado.cardsAEnviar.filter((c) => c <= n);
  $('cardsAEnviar').classList.toggle('escondido', n < 2);
  const lista = $('cardsAEnviarLista');
  lista.innerHTML = '';
  const escolhidos = estado.cardsAEnviar;
  const todos = document.createElement('button');
  todos.textContent = 'Todos';
  todos.style.cssText = 'font-size:11px;padding:6px 10px';
  todos.className = escolhidos.length ? '' : 'principal';
  todos.onclick = () => { estado.cardsAEnviar = []; desenharCardsAEnviar(); };
  lista.append(todos);
  for (let c = 1; c <= n; c++) {
    const b = document.createElement('button');
    b.textContent = String(c);
    b.dataset.card = String(c);
    b.title = `Enviar o card ${c}`;
    b.style.cssText = 'font-size:11px;padding:6px 10px;min-width:32px';
    b.className = escolhidos.includes(c) ? 'principal' : '';
    b.onclick = () => {
      estado.cardsAEnviar = escolhidos.includes(c) ? escolhidos.filter((x) => x !== c) : [...escolhidos, c].sort((a, z) => a - z);
      desenharCardsAEnviar();
    };
    lista.append(b);
  }
  $('btEnviar').textContent = n > 1 && escolhidos.length ? `Enviar ${escolhidos.length === 1 ? 'card' : 'cards'} ${listaDeCards(escolhidos)}` : 'Enviar';
}

/** "3", "3 e 5", "2, 3 e 5". */
function listaDeCards(l) {
  return l.length < 2 ? String(l[0] ?? '') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`;
}

function desenharBarraQuadros() {
  const barra = $('barraQuadros');
  barra.innerHTML = '';
  estado.quadros.forEach((_, i) => {
    const b = document.createElement('button');
    b.textContent = estado.quadros[i]?.soTexto ? `${i + 1} 𝐓` : String(i + 1);
    if (estado.quadros[i]?.soTexto) b.title = `Quadro ${i + 1} — só texto`;
    b.className = i === estado.quadroAtivo ? 'atual' : '';
    b.title = `Quadro ${i + 1}`;
    b.onclick = () => { guardarQuadroAtual(); mostrarQuadro(i); };
    barra.appendChild(b);
  });

  desenharCardsAEnviar();

  const mais = document.createElement('button');
  mais.textContent = '+ quadro';
  mais.onclick = () => {
    guardarQuadroAtual();
    estado.quadros.push({ valores: {} });
    mostrarQuadro(estado.quadros.length - 1);
  };
  barra.appendChild(mais);

  if (estado.quadros.length > 1) {
    const some = document.createElement('button');
    some.textContent = '✕';
    some.className = 'some';
    some.title = 'Tira este quadro';
    some.onclick = () => {
      estado.quadros.splice(estado.quadroAtivo, 1);
      mostrarQuadro(Math.max(0, estado.quadroAtivo - 1));
    };
    barra.appendChild(some);
  }

  const conta = document.createElement('span');
  conta.className = 'conta';
  conta.style.cssText = 'align-self:center;margin-left:6px';
  conta.textContent = `${estado.quadros.length} quadro(s) · a seta some no último`;
  barra.appendChild(conta);

  // Barra de progresso "i/N" no pé dos quadros (Story 1.8): escolha desta peça, desligada por padrão.
  const progresso = document.createElement('label');
  progresso.style.cssText = 'display:flex;align-items:center;gap:6px;margin:0;font-size:11px;color:var(--texto);flex-basis:100%';
  progresso.innerHTML = `<input type="checkbox" id="chkProgresso" style="width:auto" ${estado.progresso ? 'checked' : ''}/> barra de progresso nos quadros`;
  progresso.querySelector('input').onchange = (e) => {
    estado.progresso = e.target.checked;
    void montarVivo();
  };
  barra.appendChild(progresso);
  desenharFaixa();
}

// ------------------------------------------------------------- faixa de cards (Story 8.1)

/**
 * A faixa com a miniatura de VERDADE de cada card (14/10/2026, Story 8.1 — ideia do painel de
 * páginas do DesignCraft). Cada miniatura é um iframe pequeno com o MESMO HTML da prévia, montado
 * com o mesmo pedido que o Gerar manda para aquele card: o que se vê na faixa é o que vai para o
 * Drive.
 *
 * 🔴 O iframe NUNCA muda de lugar no DOM: mover um iframe recarrega o conteúdo dele. A ordem da
 * faixa é a do `order` do CSS; o nó fica onde nasceu. Cada card tem um `cardId` que o acompanha
 * ao reordenar, e a miniatura é dele, não da posição.
 */
const minis = new Map(); // cardId → { el, iframe, chave, sobra }
let faixaRodando = false;
let faixaDeNovo = false;
let faixaAgendada = null;
const rostoDaMiniatura = new Map(); // foto → enquadramento pelo rosto (card ainda não aberto)

function idDoCard(q) {
  if (!q.cardId) q.cardId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return q.cardId;
}

function eCarrosselAberto() {
  return estado.modelo?.tipo === 'carrossel' && estado.quadros.length > 0;
}

/** O pedido de prévia do card i — o mesmo que o gerar-carrossel monta para ele. */
function pedidoDaMiniatura(i) {
  const base = pedidoDaPeca();
  const total = estado.quadros.length;
  // o card aberto é a tela: o pedido da peça já é ele
  if (i === estado.quadroAtivo) return { ...base, quadro: { atual: i + 1, total, soTexto: !!estado.soTexto, layout: layoutAtivo() } };
  const q = estado.quadros[i];
  const pq = pedidoDoQuadro(q);
  const rosto = !q.enquadramento && q.foto ? rostoDaMiniatura.get(q.foto) : null;
  return {
    ...base,
    valores: pq.valores,
    foto: q.foto || base.foto,
    enquadramento: rosto || pq.enquadramento,
    fotosExtras: pq.fotosExtras,
    coresElementos: pq.coresElementos,
    camadas: pq.camadas,
    elementosDoCard: pq.elementosDoCard,
    tipografia: pq.tipografia,
    semFoto: !!q.soTexto,
    caixas: pq.caixas,
    fontes: pq.fontes,
    corpos: pq.corpos,
    cores: pq.cores,
    pesos: pq.pesos,
    ordem: pq.ordem || base.ordem,
    ancoraY: pq.ancoraY !== undefined ? pq.ancoraY : base.ancoraY,
    quadro: { atual: i + 1, total, soTexto: !!q.soTexto, layout: q.layout || null },
  };
}

/** Os nós da faixa batem com os cards: cria o que falta, tira o que sumiu, põe na ordem. */
function desenharFaixa() {
  const faixa = $('faixaCards');
  if (!faixa) return;
  const ligada = eCarrosselAberto() && !$('barraQuadros').classList.contains('escondido');
  faixa.classList.toggle('escondido', !ligada);
  document.querySelector('.palco')?.classList.toggle('com-faixa', ligada);
  $('navCards').classList.toggle('escondido', !ligada || estado.quadros.length < 2);
  $('btTodosCards').classList.toggle('escondido', !ligada || estado.quadros.length < 2);
  if (!ligada) { desenharRelatorio(); fecharTodosOsCards(); return; }
  const vivos = new Set();
  const L = estado.modelo.largura || 1080;
  const A = estado.modelo.altura || 1350;
  faixa.style.setProperty('--mini-escala', String(64 / L));
  faixa.style.setProperty('--mini-a', String(Math.round((64 * A) / L)));
  estado.quadros.forEach((q, i) => {
    const id = idDoCard(q);
    vivos.add(id);
    let m = minis.get(id);
    if (!m) {
      const el = document.createElement('div');
      el.className = 'mini';
      el.dataset.card = id;
      el.draggable = true;
      el.innerHTML = '<div class="tela"><iframe tabindex="-1" aria-hidden="true"></iframe></div><span class="selo escondido"></span><span class="num"></span>';
      el.querySelector('iframe').style.cssText = `width:${L}px;height:${A}px`;
      el.onclick = () => abrirCard(estado.quadros.findIndex((x) => x.cardId === id));
      el.ondragstart = (e) => { e.dataTransfer.setData('text/card', id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('arrastando'); };
      el.ondragend = () => { el.classList.remove('arrastando'); for (const x of faixa.querySelectorAll('.cai')) x.classList.remove('cai'); };
      el.ondragover = (e) => { e.preventDefault(); for (const x of faixa.querySelectorAll('.cai')) if (x !== el) x.classList.remove('cai'); el.classList.add('cai'); };
      el.ondragleave = () => el.classList.remove('cai');
      el.ondrop = (e) => {
        e.preventDefault();
        el.classList.remove('cai');
        const de = estado.quadros.findIndex((x) => x.cardId === e.dataTransfer.getData('text/card'));
        const para = estado.quadros.findIndex((x) => x.cardId === id);
        if (de >= 0 && para >= 0 && de !== para) moverCard(de, para);
      };
      faixa.append(el);
      m = { el, iframe: el.querySelector('iframe'), chave: null, sobra: false };
      minis.set(id, m);
    }
    m.el.style.order = String(i);
    m.el.classList.toggle('atual', i === estado.quadroAtivo);
    m.el.querySelector('.num').textContent = i === 0 ? '1 capa' : String(i + 1);
    m.el.title = `Card ${i + 1} — clique para abrir, arraste para mudar a ordem`;
    desenharSeloDoCard(i);
  });
  for (const [id, m] of minis) if (!vivos.has(id)) { m.el.remove(); minis.delete(id); }
  desenharNavCards();
  agendarFaixa();
}

/** O selo do card: o que está errado nele, para achar antes de enviar. */
function desenharSeloDoCard(i) {
  const q = estado.quadros[i];
  const m = q && minis.get(q.cardId);
  if (!m) return;
  const selo = m.el.querySelector('.selo');
  const soTexto = i === estado.quadroAtivo ? !!estado.soTexto : !!q.soTexto;
  const foto = i === estado.quadroAtivo ? estado.foto : q.foto;
  const temSlotDeFoto = (estado.modelo?.slots || []).some((s) => s.tipo === 'imagem');
  let texto = '';
  let tipo = 'ruim';
  let dica = '';
  if (m.sobra) { texto = 'sobra'; dica = 'Um texto deste card não coube na caixa: encurte a frase ou aumente a caixa.'; }
  else if (!soTexto && !foto && temSlotDeFoto) { texto = 'sem foto'; dica = 'Este card não tem foto escolhida: sai com a foto do card que estiver aberto ao gerar. Escolha uma foto ou marque Só texto.'; }
  else if (soTexto) { texto = '𝐓'; tipo = 'neutro'; dica = 'Card só texto'; }
  selo.textContent = texto;
  selo.title = dica;
  selo.className = `selo ${tipo}${texto ? '' : ' escondido'}`;
  agendarRelatorio();
}

// ------------------------------------------------------------- camadas do card (Story 8.4)

/**
 * As camadas DESTE card (14/10/2026, Story 8.4 — pedido dele no estudo: "a camadas eu acho legal
 * ter"). Ideia do painel de camadas do PhotoCraft e do DesignCraft: olho, cadeado, ordem (arrastar)
 * e opacidade, com a de cima na frente. A lista sai do DOM da prévia — os filhos diretos do body
 * que são camada de verdade —, e o que se muda vai no pedido (`camadas`), que o motor transforma em
 * CSS no fim do body: prévia e PNG iguais. O cadeado é só da tela (trava o arrasto na prévia).
 */
const ROTULO_CAMADA = {
  '.foto': 'Foto', '.veu': 'Véu sobre a foto', '.veu-topo': 'Véu do topo', texto: 'Texto', logo: 'Logo',
  seta: 'Seta', progresso: 'Barra de progresso', autor: 'Card do autor', rodape: 'Rodapé',
  'el-carddegrade': 'Degradê do card',
};
const NOME_DO_TIPO_CAMADA = { retangulo: 'Retângulo', elipse: 'Círculo', logo: 'Logo', card: 'Card do autor', linha: 'Linha', imagem: 'Imagem', foto: 'Foto do cliente', arroba: '@ do cliente' };

function idDaCamada(el) {
  if (el.dataset.elemento) return el.dataset.elemento;
  const c = [...el.classList][0];
  return c ? '.' + c : null;
}

function elementosDoModelo() {
  const m = estado.modelo || {};
  // as camadas coladas neste card (16/10/2026) entram com o elemento que copiaram — nome e miniatura certos
  const todos = [...(m.elementos || []), ...Object.values(m.posicoes || {}).flatMap((p) => p?.elementos || []), ...(estado.elementosDoCard || [])];
  return new Map(todos.filter((e) => e?.id).map((e) => [e.id, e]));
}

function rotuloDaCamada(id, el, doModelo) {
  const e = doModelo.get(id);
  let nome = ROTULO_CAMADA[id];
  // o que veio da biblioteca (Story 8.32) leva o nome do item: "CTA Agende", "CTA Agende · texto"
  if (!nome && e?.bib) nome = e.tipo === 'texto' ? `${e.bib} · texto` : e.bib;
  if (!nome && e) {
    if (e.tipo === 'texto' && e.slot) nome = /^titulo_/.test(e.slot) ? `Título ${e.slot.split('_')[1]}` : /^apoio_/.test(e.slot) ? `Apoio ${e.slot.split('_')[1]}` : e.slot;
    else nome = NOME_DO_TIPO_CAMADA[e.tipo === 'retangulo' && e.forma === 'elipse' ? 'elipse' : e.tipo] || e.tipo;
  }
  if (!nome) nome = id.replace(/^\./, '');
  // texto: o começo do que está escrito, como no DesignCraft — acha-se a camada pelo conteúdo
  const escrito = (el.innerText || '').replace(/\s+/g, ' ').trim();
  return { nome, escrito: escrito && (e?.tipo === 'texto' || id === 'texto') ? escrito.slice(0, 24) + (escrito.length > 24 ? '…' : '') : '' };
}

/** As camadas da prévia, da de cima (na frente) para a de baixo. */
function camadasDaPrevia() {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return [];
  const lista = [];
  [...doc.body.children].forEach((el, i) => {
    if (/^(STYLE|SCRIPT|LINK)$/.test(el.tagName) || el.dataset.bielSobra !== undefined || el.hasAttribute('data-biel-guia')) return;
    const c = doc.defaultView.getComputedStyle(el);
    if (c.position === 'static' || c.display === 'none') return;
    const id = idDaCamada(el);
    if (!id || lista.some((x) => x.id === id)) return;
    lista.push({ id, el, z: parseInt(c.zIndex, 10) || 0, i, opacidade: Math.round(parseFloat(c.opacity) * 100) });
  });
  return lista.sort((a, z) => z.z - a.z || z.i - a.i);
}

function mudarCamadas(muda, { remontar = true } = {}) {
  estado.camadas = JSON.parse(JSON.stringify(estado.camadas || {}));
  muda(estado.camadas);
  for (const k of ['ocultas', 'travadas']) if (estado.camadas[k] && !estado.camadas[k].length) delete estado.camadas[k];
  if (estado.camadas.opacidade && !Object.keys(estado.camadas.opacidade).length) delete estado.camadas.opacidade;
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], camadas: JSON.parse(JSON.stringify(estado.camadas)) };
  agendarRascunho();
  if (remontar) { clearTimeout(mudarCamadas.t); mudarCamadas.t = setTimeout(() => void montarVivo(), 250); }
  else { aplicarTravasNaPrevia(); desenharCamadas(); }
}

/** O cadeado: marca a camada na prévia; o script dela não deixa arrastar o que está marcado. */
function aplicarTravasNaPrevia() {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  const travadas = new Set(estado.camadas?.travadas || []);
  for (const { id, el } of camadasDaPrevia()) {
    if (travadas.has(id)) el.dataset.travada = '1';
    else delete el.dataset.travada;
  }
}

/** Modos de mesclagem que o Chromium faz igual na prévia e no PNG, nos grupos do Photoshop. */
// O olho e a trava em traço: o emoji muda de desenho (e de cor) entre o Mac e o Windows.
const icone = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONE_OLHO = {
  aberto: icone('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>'),
  fechado: icone('<path d="M3 10c2 3 5 5 9 5s7-2 9-5M7 14.4 5.6 17M12 15v3M17 14.4l1.4 2.6"/>'),
};
const ICONE_TRAVA = {
  fechada: icone('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  aberta: icone('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>'),
};
const MODOS = [
  ['', [['normal', 'Normal']]],
  ['Escurecer', [['darken', 'Escurecer'], ['multiply', 'Multiplicação'], ['color-burn', 'Superexposição de cor']]],
  ['Clarear', [['lighten', 'Clarear'], ['screen', 'Divisão (Screen)'], ['color-dodge', 'Subexposição de cor'], ['plus-lighter', 'Soma (Add)']]],
  ['Contraste', [['overlay', 'Sobrepor'], ['soft-light', 'Luz suave'], ['hard-light', 'Luz direta']]],
  ['Inversão', [['difference', 'Diferença'], ['exclusion', 'Exclusão']]],
  ['Componente', [['hue', 'Matiz'], ['saturation', 'Saturação'], ['color', 'Cor'], ['luminosity', 'Luminosidade']]],
];
const MODOS_EM_ORDEM = MODOS.flatMap(([, l]) => l.map(([v]) => v));
const NOME_DO_MODO = Object.fromEntries(MODOS.flatMap(([, l]) => l));

function seletorNaPrevia(id) {
  const limpo = String(id || '').replace(/[^A-Za-z0-9_.-]/g, '');
  return limpo.startsWith('.') ? `body > ${limpo}` : `body > [data-elemento="${limpo}"]`;
}

/** A luz da marca: o ângulo das sombras, lembrado por cliente (o "Global Light" do Photoshop). */
function luzDaMarca() {
  try { return Number(localStorage.getItem('luz:' + estado.slug)) || 120; } catch { return 120; }
}
function guardarLuzDaMarca(angulo) {
  try { localStorage.setItem('luz:' + estado.slug, String(angulo)); } catch { /* vale só nesta sessão */ }
}

function desenharCamadas() {
  const lista = $('listaCamadas');
  if (!lista) return;
  const camadas = camadasDaPrevia();
  $('vazioCamadas').classList.toggle('escondido', camadas.length > 0);
  $('legendaCamadas').textContent = estado.quadros.length ? `Camadas do card ${estado.quadroAtivo + 1}` : 'Camadas desta peça';
  lista.innerHTML = '';
  const doModelo = elementosDoModelo();
  // nomes repetidos ganham número, como no editor: "Retângulo 1", "Retângulo 2"
  const nomes = camadas.map((c) => rotuloDaCamada(c.id, c.el, doModelo).nome);
  const repetidos = nomes.filter((n, i) => nomes.indexOf(n) !== i);
  const contagem = {};
  const nomeFinal = camadas.map((c, i) => { const n = nomes[i]; if (!repetidos.includes(n)) return n; contagem[n] = (contagem[n] || 0) + 1; return `${n} ${contagem[n]}`; });
  const k = estado.camadas || {};
  const ocultas = new Set(k.ocultas || []);
  const travadas = new Set(k.travadas || []);
  const ids = camadas.map((c) => c.id); // de cima para baixo
  if (!ids.includes(estado.camadaSel)) estado.camadaSel = ids.find((x) => x === 'texto' || /^el-/.test(x) && doModelo.get(x)?.tipo === 'texto') || ids[0] || null;
  camadas.forEach((c, pos) => {
    const { escrito } = rotuloDaCamada(c.id, c.el, doModelo);
    const nome = nomeFinal[pos];
    const linha = document.createElement('div');
    linha.className = 'camada';
    linha.dataset.camada = c.id;
    linha.draggable = true;
    const modo = k.modo?.[c.id];
    const temFx = !!(k.efeitos?.[c.id] && Object.keys(k.efeitos[c.id]).length);
    linha.innerHTML = `<button class="olho" title="Mostrar / esconder (⌥ clique: só esta)">${ocultas.has(c.id) ? ICONE_OLHO.fechado : ICONE_OLHO.aberto}</button><button class="trava${travadas.has(c.id) ? ' on' : ''}" title="Travar: não arrasta na prévia">${travadas.has(c.id) ? ICONE_TRAVA.fechada : ICONE_TRAVA.aberta}</button><span class="th"></span><span class="nome"><b></b><small></small></span><button class="sobe" title="Para a frente">↑</button><button class="desce" title="Para trás">↓</button>`;
    miniaturaDaCamada(linha.querySelector('.th'), c.el, doModelo.get(c.id));
    const b = linha.querySelector('b');
    b.textContent = nome;
    if (temFx) { const fx = document.createElement('span'); fx.className = 'fx'; fx.textContent = 'fx'; b.append(fx); }
    const op = k.opacidade?.[c.id];
    linha.querySelector('small').textContent = [escrito, modo && modo !== 'normal' ? NOME_DO_MODO[modo] : '', op != null ? `${op}%` : ''].filter(Boolean).join(' · ');
    linha.classList.toggle('oculta', ocultas.has(c.id));
    linha.classList.toggle('sel', c.id === estado.camadaSel || estado.camadasMais.has(c.id));
    linha.onclick = (e) => {
      if (e.target.closest('button')) return;
      // Shift + clique: mais uma camada para alinhar junto (16/10/2026)
      if (e.shiftKey && estado.camadaSel && c.id !== estado.camadaSel) {
        if (estado.camadasMais.has(c.id)) estado.camadasMais.delete(c.id); else estado.camadasMais.add(c.id);
      } else { estado.camadasMais.clear(); estado.camadaSel = c.id; estado.textosJuntos = c.id; }
      desenharCamadas();
    };
    linha.querySelector('.olho').onclick = (e) => mudarCamadas((kk) => {
      const s2 = new Set(kk.ocultas || []);
      if (e.altKey) {
        // ⌥ clique (PhotoCraft): só esta camada; de novo, volta como estava antes
        const soEsta = ids.every((x) => x === c.id || s2.has(x)) && !s2.has(c.id);
        if (soEsta && kk.antesDoSolo) { kk.ocultas = kk.antesDoSolo; delete kk.antesDoSolo; return; }
        if (soEsta) { kk.ocultas = []; return; }
        kk.antesDoSolo = [...s2];
        kk.ocultas = ids.filter((x) => x !== c.id);
        return;
      }
      delete kk.antesDoSolo;
      if (s2.has(c.id)) s2.delete(c.id); else s2.add(c.id);
      kk.ocultas = [...s2];
    });
    linha.querySelector('.trava').onclick = () => mudarCamadas((kk) => {
      const s2 = new Set(kk.travadas || []);
      if (s2.has(c.id)) s2.delete(c.id); else s2.add(c.id);
      kk.travadas = [...s2];
    }, { remontar: false });
    const mover = (de, para) => {
      if (para < 0 || para >= ids.length || de === para) return;
      const nova = [...ids];
      const [x] = nova.splice(de, 1);
      nova.splice(para, 0, x);
      mudarCamadas((kk) => { kk.ordem = [...nova].reverse(); }); // o motor quer de baixo para cima
    };
    linha.querySelector('.sobe').onclick = () => mover(pos, pos - 1);
    linha.querySelector('.desce').onclick = () => mover(pos, pos + 1);
    linha.querySelector('.sobe').disabled = pos === 0;
    linha.querySelector('.desce').disabled = pos === ids.length - 1;
    linha.ondragstart = (e) => { e.dataTransfer.setData('text/camada', c.id); linha.classList.add('arrastando'); };
    linha.ondragend = () => { linha.classList.remove('arrastando'); for (const x of lista.querySelectorAll('.cai')) x.classList.remove('cai'); };
    linha.ondragover = (e) => { e.preventDefault(); for (const x of lista.querySelectorAll('.cai')) if (x !== linha) x.classList.remove('cai'); linha.classList.add('cai'); };
    linha.ondragleave = () => linha.classList.remove('cai');
    linha.ondrop = (e) => { e.preventDefault(); linha.classList.remove('cai'); mover(ids.indexOf(e.dataTransfer.getData('text/camada')), pos); };
    lista.append(linha);
  });
  desenharCamadaEscolhida(camadas);
  desenharBotaoDegrade();
  desenharVariantes();
  desenharLevarEstilo();
  $('btCamadasPadrao').disabled = !Object.keys(k).some((x) => x !== 'travadas');
}

/**
 * A miniatura da camada (mockup V2, o painel de camadas do PhotoCraft): o que a camada mostra, em 30 px.
 * Foto e imagem: a própria imagem; forma: a cor ou o degradê dela; texto: "T"; logo: a logo.
 */
function miniaturaDaCamada(th, el, doModelo) {
  if (!th || !el) return;
  const st = el.ownerDocument.defaultView.getComputedStyle(el);
  const img = el.tagName === 'IMG' ? el : el.querySelector('img');
  const ehTexto = !!el.querySelector('[data-slot]') || el.dataset.slot || doModelo?.tipo === 'texto';
  if (ehTexto && !img) { th.textContent = 'T'; return; }
  if (img?.src) { th.style.backgroundImage = `url("${img.src}")`; th.style.backgroundSize = 'contain'; return; }
  if (st.backgroundImage && st.backgroundImage !== 'none') { th.style.backgroundImage = st.backgroundImage; return; }
  const filho = [...el.querySelectorAll('*')].map((x) => el.ownerDocument.defaultView.getComputedStyle(x)).find((x) => x.backgroundImage !== 'none');
  if (filho) { th.style.backgroundImage = filho.backgroundImage; return; }
  if (st.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(st.backgroundColor)) { th.style.background = st.backgroundColor; return; }
  th.textContent = '·';
}

// ------------------------------------------------------------- mockup V2: abas, blocos recolhíveis e a marca

/** Em que abas a moldura de mover a camada aparece: Camadas, e Marca — a biblioteca mora lá desde o visual
 *  Muro (31/12/2026), e o que se insere dela se move na hora, sem trocar de aba. */
function abaDaMoldura() {
  return ['camadas', 'marca'].includes(document.querySelector('#abasLat .on')?.dataset.aba);
}

/** Abas da coluna da direita: Camadas · Histórico · Notas · Marca (lembrada). */
function trocarAba(aba) {
  for (const b of document.querySelectorAll('#abasLat [data-aba]')) b.classList.toggle('on', b.dataset.aba === aba);
  for (const el of document.querySelectorAll('#lateral > [data-aba]')) el.classList.toggle('fora-da-aba', el.dataset.aba !== aba);
  try { localStorage.setItem('abaLateral', aba); } catch { /* sem memória */ }
  if (aba === 'marca') desenharPainelDaMarca();
  if (abaDaMoldura()) setTimeout(desenharMoldaDaCamada, 0); else $('moverCamada')?.classList.add('escondido');
}
for (const b of document.querySelectorAll('#abasLat [data-aba]')) b.onclick = () => trocarAba(b.dataset.aba);
trocarAba((() => { try { return localStorage.getItem('abaLateral') || 'camadas'; } catch { return 'camadas'; } })());

/** Os blocos do formulário que se usa pouco ficam recolhíveis (clique no título), lembrado. */
const RECOLHIVEIS = ['Identidade do cliente', 'Acabamento', 'Logo e seta', 'Cores desta peça', 'Demanda', 'Foto'];
for (const fs of document.querySelectorAll('.controles fieldset')) {
  const leg = fs.querySelector(':scope > legend');
  const nome = leg?.textContent.trim();
  if (!RECOLHIVEIS.includes(nome)) continue;
  fs.classList.add('recolhivel');
  let fechado = ['Identidade do cliente', 'Acabamento', 'Logo e seta'].includes(nome);
  try { const v = localStorage.getItem('recolhido:' + nome); if (v !== null) fechado = v === '1'; } catch { /* padrão */ }
  fs.classList.toggle('fechado', fechado);
  leg.title = 'Clique para abrir ou fechar';
  leg.onclick = () => { fs.classList.toggle('fechado'); try { localStorage.setItem('recolhido:' + nome, fs.classList.contains('fechado') ? '1' : '0'); } catch { /* sessão */ } };
}

/** Com a demanda aberta, o bloco dela recolhe e o título diz qual é (mockup V2: o texto do card sobe). */
function recolherDemanda(d) {
  const fs = [...document.querySelectorAll('.controles fieldset')].find((f) => /^Demanda/.test(f.querySelector(':scope > legend')?.textContent.trim() || ''));
  if (!fs) return;
  const leg = fs.querySelector(':scope > legend');
  leg.textContent = d?.nome ? `Demanda: ${d.nome.slice(0, 48)}${d.nome.length > 48 ? '…' : ''}` : 'Demanda';
  fs.classList.toggle('fechado', !!d?.nome);
}

/** A aba Marca: a paleta do cliente com nome e tons, o "!" na cor do card fora dela, fontes e estilos. */
function desenharPainelDaMarca() {
  const c = estado.cliente;
  if (!c) return;
  $('tituloMarca').textContent = `Marca de ${c.nome}`;
  const pal = $('paletaMarca');
  pal.innerHTML = '';
  const cores = Object.entries(c.tokens?.cores || {}).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(String(v)));
  for (const [nome, hex] of cores) {
    const l = document.createElement('div');
    l.className = 'cor';
    l.innerHTML = '<span></span><span class="tons"></span>';
    l.firstChild.textContent = nome.replace(/_/g, ' ');
    for (const a of [100, 60, 25]) {
      const i = document.createElement('i');
      i.style.background = `color-mix(in srgb, ${hex} ${a}%, transparent)`;
      i.title = `${hex} · ${a}% — clique para copiar`;
      i.onclick = () => { void navigator.clipboard?.writeText(hex).catch(() => {}); recado(`${nome}: ${hex} copiado.`); };
      l.querySelector('.tons').append(i);
    }
    pal.append(l);
  }
  // cores do card que não são da paleta
  const paleta = hexDaPaleta();
  const q = estado.quadros.length ? { ...estado.quadros[estado.quadroAtivo], camadas: estado.camadas, elementosDoCard: estado.elementosDoCard } : estado;
  const fora = new Set();
  for (const ef of Object.values(q.camadas?.efeitos || {})) for (const e of Object.values(ef || {})) if (e?.cor && !paleta.has(String(e.cor).toLowerCase())) fora.add(String(e.cor).toLowerCase());
  for (const e of q.elementosDoCard || []) for (const p of e.fundo?.paradas || []) if (/^#[0-9a-f]{6}$/i.test(p.cor || '') && !paleta.has(p.cor.toLowerCase())) fora.add(p.cor.toLowerCase());
  for (const hex of fora) {
    const l = document.createElement('div');
    l.className = 'cor fora';
    l.innerHTML = '<span></span><span class="tons"><i></i></span>';
    l.firstChild.textContent = `${hex} (neste card)`;
    l.querySelector('i').style.background = hex;
    l.querySelector('i').title = 'Não é da paleta da marca';
    pal.append(l);
  }
  if (!cores.length && !fora.size) pal.innerHTML = '<div class="dica">O cliente ainda não tem cores na identidade.</div>';
  const t = c.tokens?.tipografia || {};
  const fl = $('fontesDaMarcaLat');
  fl.innerHTML = '';
  for (const [papel, f] of [['título', t.headline_font], ['texto', t.body_font], ['destaque', t.destaque_font]]) {
    if (!f) continue;
    const d = document.createElement('div');
    d.style.fontFamily = `"${f}", sans-serif`;
    d.textContent = f;
    d.append(Object.assign(document.createElement('small'), { textContent: papel }));
    fl.append(d);
  }
  const est = Object.keys(estilosDaMarca());
  const rec = Object.keys(receitasDaMarca());
  $('estilosDaMarcaLat').textContent = `${est.length ? `Estilos: ${est.join(', ')}` : 'Nenhum estilo de texto ainda (escolha um texto e "+ salvar").'}${rec.length ? ` · Receitas: ${rec.join(', ')}` : ''}`;
}

// ------------------------------------------------------------- mover a camada no card (15/10/2026)

/**
 * Mover os elementos que vieram do modelo, só neste card (pedido dele: "conseguir mover quando eu quiser os
 * elementos que vieram do modelo! e não alterar no modelo, só naquele momento"). A camada escolhida ganha
 * uma moldura azul na prévia: arrastar move, setas andam 1 px (Shift 10). Vai em `camadas.posicao` — o
 * motor desloca a camada com `translate`, igual na prévia e no PNG. A foto de fundo tem o enquadramento
 * dela, e o texto que já se arrasta (o do editor/Figma) usa o arraste dele.
 */
function camadaQueSeMove(id) {
  if (!id || id === '.foto' || id === '.foto-fundo') return null;
  const doc = $('palcoVivo').contentDocument;
  const el = doc?.querySelector(seletorNaPrevia(id));
  if (!el || el.hasAttribute('data-movel')) return null;
  // um texto preso numa caixa (a forma do Figma) se move pelo arraste dele; a camada com VÁRIOS textos (a
  // pilha do carrossel HTML) se move inteira — os dois juntos
  if (el.querySelectorAll('[data-movel]').length === 1) return null;
  return el;
}

/**
 * A moldura da camada escolhida (22/10/2026, "não consigo mover apenas um texto, só movo os dois"). A camada
 * com vários textos só ganha moldura quando ele pede os dois juntos: clique nela na lista de camadas ou
 * Shift + clique no segundo texto. Sem isso a moldura cobria os textos e arrastar um levava todos.
 *
 * A camada de FOTO segue a mesma regra (Story 8.33, "não consigo editar a foto de baixo"): a lista de
 * camadas abre com uma escolhida, e quando era a foto 2 a moldura ficava por cima dela — arrastar movia a
 * camada em vez da imagem. Agora arrastar na foto mexe o enquadramento; a moldura (mover a camada inteira)
 * só aparece quando ele clica na camada da foto na lista.
 */
const ehCamadaDeFoto = (el) => el.matches('[data-foto]') || !!el.querySelector('[data-foto]');
function molduraDaCamada(id) {
  const el = camadaQueSeMove(id);
  if (el && (el.querySelector('[data-movel]') || ehCamadaDeFoto(el)) && estado.textosJuntos !== id) return null;
  return el;
}
function desenharMoldaDaCamada() {
  if (selecionados().length > 1) { $('tamanhoCamada')?.classList.add('escondido'); desenharGrupo(); return; }
  $('grupoSel')?.classList.add('escondido');
  const caixa = $('moverCamada');
  const el = molduraDaCamada(estado.camadaSel);
  if (!el) $('tamanhoCamada')?.classList.add('escondido');
  if (!el || !abaDaMoldura()) { caixa.classList.add('escondido'); return; }
  const k = escalaDaPrevia();
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) { caixa.classList.add('escondido'); return; }
  caixa.style.cssText = `left:${r.left * k}px;top:${r.top * k}px;width:${r.width * k}px;height:${r.height * k}px`;
  desenharTamanhoDaCamada();
  caixa.querySelector('span').textContent = `✥ ${$('listaCamadas').querySelector(`.camada[data-camada="${CSS.escape(estado.camadaSel)}"] .nome b`)?.firstChild?.textContent || 'camada'} — arraste (só neste card)`;
  caixa.classList.remove('escondido');
}
function previaDaPosicao(id, dx, dy) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  let st = doc.getElementById('bielMover');
  if (!st) { st = doc.createElement('style'); st.id = 'bielMover'; doc.body.append(st); }
  st.textContent = `${seletorNaPrevia(id)} { translate: ${Math.round(dx)}px ${Math.round(dy)}px !important; }`;
}
function gravarPosicao(id, dx, dy) {
  mudarCamadas((kk) => {
    kk.posicao = { ...(kk.posicao || {}) };
    if (Math.round(dx) || Math.round(dy)) kk.posicao[id] = { dx: Math.round(dx), dy: Math.round(dy) };
    else delete kk.posicao[id];
    if (!Object.keys(kk.posicao).length) delete kk.posicao;
  });
}
$('moverCamada').addEventListener('dblclick', (e) => {
  const k = escalaDaPrevia();
  const f = $('palcoVivo').getBoundingClientRect();
  const el = slotNoPonto($('palcoVivo').contentDocument, (e.clientX - f.left) / k, (e.clientY - f.top) / k);
  if (el) { escolherTexto(el.dataset.slot); editarTextoNoCampo(el.dataset.slot); }
});
// ------------------------------------------------------------- tamanho da camada (22/10/2026)
//
// Pedido dele: "os elementos que ficam nas camadas, temos que conseguir diminuir o tamanho deles! exemplo:
// não consigo diminuir ou aumentar o tamanho da logo". `camadas.escala[id]` em %, só neste card (o
// render faz `scale`, que cresce do centro). Pelos cantos da moldura o canto oposto fica parado (como no
// Figma; com Alt, do centro) — a posição compensa o crescer do centro.
const escalaDaCamada = (id) => Number(estado.camadas?.escala?.[id]) || 100;
function desenharTamanhoDaCamada() {
  const alvo = $('tamanhoCamada');
  if (!alvo) return;
  const ok = !!molduraDaCamada(estado.camadaSel) && selecionados().length < 2;
  alvo.classList.toggle('escondido', !ok);
  if (ok && document.activeElement !== $('tamanhoCamadaValor')) $('tamanhoCamadaValor').value = String(escalaDaCamada(estado.camadaSel));
  // a logo: as duas do cadastro (22/10/2026) — só quando o cliente tem a quadrada também
  const el = elementosDoModelo().get(estado.camadaSel);
  const assets = estado.cliente?.tokens?.assets || {};
  const temAsDuas = !!(assets.logo_topo && assets.logo_icone);
  const ehLogo = ok && el?.tipo === 'logo';
  $('qualLogo').classList.toggle('escondido', !ehLogo || !temAsDuas);
  if (ehLogo) {
    const atual = estado.camadas?.logo?.[estado.camadaSel] || el.variante || 'topo';
    for (const b of document.querySelectorAll('#qualLogo [data-logo]')) b.classList.toggle('on', b.dataset.logo === atual);
  }
}
for (const b of document.querySelectorAll('#qualLogo [data-logo]')) {
  b.onclick = () => {
    const id = estado.camadaSel;
    if (!camadaQueSeMove(id)) return;
    const qual = b.dataset.logo;
    const doModelo = elementosDoModelo().get(id)?.variante || 'topo';
    mudarCamadas((kk) => {
      kk.logo = { ...(kk.logo || {}) };
      if (qual === doModelo) delete kk.logo[id]; else kk.logo[id] = qual;
      if (!Object.keys(kk.logo).length) delete kk.logo;
    });
    desenharTamanhoDaCamada();
    recado(qual === 'icone' ? 'Logo quadrada (ícone) só neste card.' : 'Logo principal neste card.');
  };
}
function previaDoTamanho(id, escala, dx, dy) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  let st = doc.getElementById('bielMover');
  if (!st) { st = doc.createElement('style'); st.id = 'bielMover'; doc.body.append(st); }
  st.textContent = `${seletorNaPrevia(id)} { translate: ${Math.round(dx)}px ${Math.round(dy)}px !important; scale: ${escala / 100} !important; }`;
}
/** Grava o tamanho (e a posição que o acompanha) da camada neste card. */
function gravarTamanho(id, escala, posicao = null) {
  const s = Math.max(5, Math.min(800, Math.round(escala)));
  mudarCamadas((kk) => {
    kk.escala = { ...(kk.escala || {}) };
    if (s !== 100) kk.escala[id] = s; else delete kk.escala[id];
    if (!Object.keys(kk.escala).length) delete kk.escala;
    if (posicao) {
      kk.posicao = { ...(kk.posicao || {}) };
      if (Math.round(posicao.dx) || Math.round(posicao.dy)) kk.posicao[id] = { dx: Math.round(posicao.dx), dy: Math.round(posicao.dy) };
      else delete kk.posicao[id];
      if (!Object.keys(kk.posicao).length) delete kk.posicao;
    }
  });
  desenharTamanhoDaCamada();
  recado(`Tamanho ${s}% só neste card. "100%" volta ao do modelo.`);
}
for (const b of document.querySelectorAll('#tamanhoCamada [data-t]')) {
  b.onclick = () => {
    const id = estado.camadaSel;
    if (!camadaQueSeMove(id)) return;
    const t = Number(b.dataset.t);
    gravarTamanho(id, t === 100 ? 100 : escalaDaCamada(id) + t);
  };
}
$('tamanhoCamadaValor').addEventListener('change', () => {
  const id = estado.camadaSel;
  const v = Number($('tamanhoCamadaValor').value);
  if (camadaQueSeMove(id) && Number.isFinite(v) && v > 0) gravarTamanho(id, v);
});

$('moverCamada').addEventListener('pointerdown', (e) => {
  const canto = e.target.closest?.('.alca')?.dataset.canto;
  if (!canto) return;
  const id = estado.camadaSel;
  const el = camadaQueSeMove(id);
  if (!el) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const caixa = $('moverCamada');
  caixa.setPointerCapture(e.pointerId);
  const k = escalaDaPrevia();
  const r = el.getBoundingClientRect();
  const s0 = escalaDaCamada(id);
  const d0 = estado.camadas?.posicao?.[id] || { dx: 0, dy: 0 };
  const w0 = r.width, h0 = r.height;
  const sx = canto.includes('e') ? 1 : -1, sy = canto.includes('s') ? 1 : -1;
  const x0 = e.clientX, y0 = e.clientY;
  let s = s0, dx = d0.dx || 0, dy = d0.dy || 0, mexeu = false;
  const mover = (ev) => {
    const ax = ((ev.clientX - x0) / k) * sx, ay = ((ev.clientY - y0) / k) * sy;
    if (!mexeu && Math.abs(ax) + Math.abs(ay) < 2) return;
    mexeu = true;
    const centro = ev.altKey;
    // proporcional: o quanto o mouse andou NA DIAGONAL da camada (numa logo larga e baixa, seguir a altura
    // fazia 30 px virarem 3×)
    const f = 1 + ((centro ? 2 : 1) * (ax * w0 + ay * h0)) / (w0 * w0 + h0 * h0);
    s = Math.max(5, Math.min(800, s0 * f));
    const w = (w0 * s) / s0, h = (h0 * s) / s0;
    // cresce do centro: anda meio crescimento para o lado puxado (o canto oposto fica)
    dx = (d0.dx || 0) + (centro ? 0 : (sx * (w - w0)) / 2);
    dy = (d0.dy || 0) + (centro ? 0 : (sy * (h - h0)) / 2);
    previaDoTamanho(id, s, dx, dy);
    const cx = (r.left + r.right) / 2 + (dx - (d0.dx || 0)), cy = (r.top + r.bottom) / 2 + (dy - (d0.dy || 0));
    caixa.style.cssText = `left:${(cx - w / 2) * k}px;top:${(cy - h / 2) * k}px;width:${w * k}px;height:${h * k}px`;
    caixa.querySelector('span').textContent = `${Math.round(s)}%`;
  };
  const soltar = () => {
    caixa.removeEventListener('pointermove', mover);
    caixa.removeEventListener('pointerup', soltar);
    if (mexeu) gravarTamanho(id, s, { dx, dy });
  };
  caixa.addEventListener('pointermove', mover);
  caixa.addEventListener('pointerup', soltar);
}, true);
$('moverCamada').addEventListener('pointerdown', (e) => {
  const id = estado.camadaSel;
  if (!camadaQueSeMove(id)) return;
  e.preventDefault();
  const caixa = $('moverCamada');
  caixa.setPointerCapture(e.pointerId);
  const k = escalaDaPrevia();
  const d0 = estado.camadas?.posicao?.[id] || { dx: 0, dy: 0 };
  const x0 = e.clientX, y0 = e.clientY;
  const l0 = parseFloat(caixa.style.left), t0 = parseFloat(caixa.style.top);
  let dx = d0.dx, dy = d0.dy, mexeu = false;
  const mover = (ev) => {
    const ax = (ev.clientX - x0) / k, ay = (ev.clientY - y0) / k;
    if (!mexeu && Math.abs(ax) + Math.abs(ay) < 2) return;
    mexeu = true;
    // Shift prende num eixo, como no Figma
    dx = d0.dx + (ev.shiftKey && Math.abs(ay) > Math.abs(ax) ? 0 : ax);
    dy = d0.dy + (ev.shiftKey && Math.abs(ax) >= Math.abs(ay) ? 0 : ay);
    previaDaPosicao(id, dx, dy);
    caixa.style.left = `${l0 + (dx - d0.dx) * k}px`;
    caixa.style.top = `${t0 + (dy - d0.dy) * k}px`;
  };
  const soltar = (ev) => {
    caixa.removeEventListener('pointermove', mover);
    caixa.removeEventListener('pointerup', soltar);
    if (!mexeu && ev?.shiftKey) {
      const f2 = $('palcoVivo').getBoundingClientRect();
      return alternarNaSelecao($('palcoVivo').contentDocument, (x0 - f2.left) / k, (y0 - f2.top) / k);
    }
    if (mexeu) { gravarPosicao(id, dx, dy); recado(`Movido só neste card: ${Math.round(dx)} × ${Math.round(dy)} px do lugar do modelo. "Voltar ao modelo" desfaz.`); return; }
    // clique sem arrastar: escolhe o texto que está embaixo (a moldura não pode engolir o clique) — e, na
    // camada com os dois textos juntos, volta a mover só ele
    const f = $('palcoVivo').getBoundingClientRect();
    const el = slotNoPonto($('palcoVivo').contentDocument, (x0 - f.left) / k, (y0 - f.top) / k);
    if (el && estado.textosJuntos === id) { estado.textosJuntos = null; desenharMoldaDaCamada(); }
    // na camada da foto, o clique sem arrastar devolve o gesto à imagem (o enquadramento)
    const cam = camadaQueSeMove(id);
    if (!el && cam && ehCamadaDeFoto(cam) && estado.textosJuntos === id) { estado.textosJuntos = null; desenharMoldaDaCamada(); recado('De volta ao enquadramento: arrastar na foto mexe a imagem. Para mover a camada inteira, clique nela na lista de camadas.'); }
    if (el) escolherTexto(el.dataset.slot);
  };
  caixa.addEventListener('pointermove', mover);
  caixa.addEventListener('pointerup', soltar);
});
let setasAgendadas = null;
addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  if (!$('grupoSel').classList.contains('escondido') && selecionados().length > 1) {
    e.preventDefault();
    const p2 = e.shiftKey ? 10 : 1;
    const [mx, my] = { ArrowLeft: [-p2, 0], ArrowRight: [p2, 0], ArrowUp: [0, -p2], ArrowDown: [0, p2] }[e.key];
    deslocarCamadas(selecionados().map((id2) => ({ id: id2, dx: mx, dy: my })));
    clearTimeout(setasAgendadas);
    setasAgendadas = setTimeout(desenharGrupo, 350);
    return;
  }
  if ($('moverCamada').classList.contains('escondido')) return;
  const id = estado.camadaSel;
  if (!camadaQueSeMove(id)) return;
  e.preventDefault();
  const p = e.shiftKey ? 10 : 1;
  const d = estado.camadas?.posicao?.[id] || { dx: 0, dy: 0 };
  const passo = { ArrowLeft: [-p, 0], ArrowRight: [p, 0], ArrowUp: [0, -p], ArrowDown: [0, p] }[e.key];
  const novo = { dx: (d.dx || 0) + passo[0], dy: (d.dy || 0) + passo[1] };
  estado.camadas = { ...(estado.camadas || {}), posicao: { ...(estado.camadas?.posicao || {}), [id]: novo } };
  previaDaPosicao(id, novo.dx, novo.dy);
  setTimeout(desenharMoldaDaCamada, 0);
  clearTimeout(setasAgendadas);
  setasAgendadas = setTimeout(() => gravarPosicao(id, novo.dx, novo.dy), 500);
});

// ------------------------------------------------------------- alinhar e copiar camadas (16/10/2026)
//
// Pedido dele: "a parte da camada no editor de conteúdo, eu não consigo alinhar os objetos" e "tenho que
// conseguir copiar camadas de um card e trazer para outro". Tudo só no card — o modelo não muda.

estado.camadasMais = new Set(); // as outras camadas escolhidas com Shift (para alinhar entre si)

/** Desloca camadas na arte: a que se move pela moldura vai em `camadas.posicao`; texto, pelo arraste dele. */
function deslocarCamadas(lista) {
  const porPosicao = [];
  for (const { id, dx, dy } of lista) {
    if (!dx && !dy) continue;
    if (camadaQueSeMove(id)) { porPosicao.push({ id, dx, dy }); continue; }
    const doc = $('palcoVivo').contentDocument;
    const movel = doc?.querySelector(seletorNaPrevia(id))?.closest('[data-movel]') || doc?.querySelector(seletorNaPrevia(id))?.querySelector('[data-movel]');
    if (movel) moverTextoPara(movel.dataset.movel, dx, dy);
  }
  if (porPosicao.length) mudarCamadas((kk) => {
    kk.posicao = { ...(kk.posicao || {}) };
    for (const { id, dx, dy } of porPosicao) {
      const d = kk.posicao[id] || { dx: 0, dy: 0 };
      kk.posicao[id] = { dx: Math.round((d.dx || 0) + dx), dy: Math.round((d.dy || 0) + dy) };
    }
  });
}
function caixaNaArte(id) {
  const el = $('palcoVivo').contentDocument?.querySelector(seletorNaPrevia(id));
  const r = el?.getBoundingClientRect();
  return r && r.width && r.height ? r : null;
}
/** Alinha a camada à arte (área segura; centro = centro da arte) — ou as escolhidas com Shift, entre si. */
function alinharCamadas(onde) {
  const ids = [estado.camadaSel, ...estado.camadasMais].filter((x, i, a) => x && a.indexOf(x) === i && x !== '.foto' && x !== '.foto-fundo');
  const caixas = ids.map((id) => ({ id, r: caixaNaArte(id) })).filter((c) => c.r);
  if (!caixas.length) return recado('Escolha uma camada na lista para alinhar.', 'atencao');
  const a = areaSeguraDaArte();
  const varias = caixas.length > 1;
  // em bloco (22/10/2026, pedido dele: "centralizar eles em bloco"): o grupo vai junto, com o mesmo desenho
  // entre eles — o retângulo que abraça todos é que encosta/centraliza na arte
  if (varias && estado.modoGrupo !== 'entre') {
    const g = caixaDoGrupo(caixas.map((c) => c.r));
    const dx = { esquerda: a.esq - g.esq, 'centro-h': a.cx - g.cx, direita: a.dir - g.dir }[onde] || 0;
    const dy = { topo: a.topo - g.topo, 'meio-v': a.cy - g.cy, base: a.base - g.base }[onde] || 0;
    deslocarCamadas(caixas.map(({ id }) => ({ id, dx, dy })));
    setTimeout(desenharGrupo, 60);
    return recado(`${caixas.length} itens alinhados em bloco na arte (só neste card).`);
  }
  const alvo = varias
    ? (() => { const esq = Math.min(...caixas.map((c) => c.r.left)), dir = Math.max(...caixas.map((c) => c.r.right)), topo = Math.min(...caixas.map((c) => c.r.top)), base = Math.max(...caixas.map((c) => c.r.bottom)); return { esq, dir, topo, base, cx: (esq + dir) / 2, cy: (topo + base) / 2 }; })()
    : a;
  deslocarCamadas(caixas.map(({ id, r }) => ({
    id,
    dx: { esquerda: alvo.esq - r.left, 'centro-h': alvo.cx - (r.left + r.right) / 2, direita: alvo.dir - r.right }[onde] || 0,
    dy: { topo: alvo.topo - r.top, 'meio-v': alvo.cy - (r.top + r.bottom) / 2, base: alvo.base - r.bottom }[onde] || 0,
  })));
  if (varias) setTimeout(desenharGrupo, 60);
  recado(varias ? `${caixas.length} camadas alinhadas entre si (só neste card).` : `Camada alinhada à arte (só neste card).`);
}

// ------------------------------------------------------------- vários de uma vez na prévia (22/10/2026)
//
// Pedido dele: "sinto falta de ter como selecionar mais de um texto/elemento e centralizar eles em bloco,
// assim consigo centralizar/alinhar os dois/três/quatro juntos". Shift + clique na prévia junta textos e
// elementos na seleção (a mesma da lista de camadas, `camadaSel` + `camadasMais`); a moldura do grupo
// tem a barra de alinhar (em bloco ou entre si), arrasta o grupo, e as setas movem todos.
estado.modoGrupo = 'bloco';

const caixaDoGrupo = (rs) => {
  const esq = Math.min(...rs.map((r) => r.left)), dir = Math.max(...rs.map((r) => r.right));
  const topo = Math.min(...rs.map((r) => r.top)), base = Math.max(...rs.map((r) => r.bottom));
  return { esq, dir, topo, base, cx: (esq + dir) / 2, cy: (topo + base) / 2 };
};

/** Os itens escolhidos (sem a foto de fundo, que não se alinha). */
function selecionados() {
  return [estado.camadaSel, ...(estado.camadasMais || [])].filter((x, i, a) => x && a.indexOf(x) === i && x !== '.foto' && x !== '.foto-fundo');
}

/** A camada sob o ponto: o texto, se houver; senão a menor que contém o ponto (o fundo inteiro fica por último). */
function camadaNoPonto(doc, x, y) {
  const travadas = new Set(estado.camadas?.travadas || []);
  const texto = slotNoPonto(doc, x, y);
  const doTexto = texto && [...doc.body.children].find((c) => c.contains(texto));
  if (doTexto && idDaCamada(doTexto)) return idDaCamada(doTexto);
  const sob = camadasDaPrevia()
    .filter((c) => c.id !== '.foto' && c.id !== '.foto-fundo' && !travadas.has(c.id))
    .map((c) => ({ id: c.id, r: c.el.getBoundingClientRect() }))
    .filter(({ r }) => r.width && r.height && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
    .sort((a, z) => a.r.width * a.r.height - z.r.width * z.r.height);
  return sob[0]?.id || null;
}

/** Shift + clique: põe ou tira o item da seleção. O texto escolhido antes entra como o primeiro. */
function alternarNaSelecao(doc, x, y) {
  const id = camadaNoPonto(doc, x, y);
  if (!id) return;
  // Shift + clique no segundo texto da MESMA camada (a pilha do carrossel HTML): os dois juntos — a camada
  // inteira com moldura. O arraste do texto já marcou o clicado como escolhido; o outro é o de antes.
  const clicado = slotNoPonto(doc, x, y)?.dataset.slot;
  const outro = estado.textoSel !== clicado ? estado.textoSel : estado.textoAnterior;
  const camadaDe = (slot) => { const t = elementoDoTexto(slot); const c = t && [...doc.body.children].find((b) => b.contains(t)); return c && idDaCamada(c); };
  if (!estado.camadasMais.size && clicado && outro && outro !== clicado && camadaDe(outro) === id && camadaQueSeMove(id)) {
    estado.camadaSel = id;
    estado.textosJuntos = id;
    escolherTexto(null);
    desenharCamadas();
    desenharMoldaDaCamada();
    recado('Os dois textos juntos: arraste a moldura para mover os dois. Clique num texto para voltar a mover só ele.');
    return;
  }
  if (!estado.camadasMais.size) {
    const elTexto = elementoDoTexto(estado.textoSel);
    const doTexto = elTexto && [...doc.body.children].find((c) => c.contains(elTexto));
    const base = (doTexto && idDaCamada(doTexto)) || estado.camadaSel;
    if (base && base !== id && caixaNaArte(base)) estado.camadaSel = base;
    else { estado.camadaSel = id; desenharCamadas(); desenharGrupo(); return; }
  }
  if (id === estado.camadaSel) {
    const [prox, ...resto] = [...estado.camadasMais];
    estado.camadaSel = prox || null;
    estado.camadasMais = new Set(resto);
  } else if (estado.camadasMais.has(id)) estado.camadasMais.delete(id);
  else estado.camadasMais.add(id);
  escolherTexto(null);
  desenharCamadas();
  desenharGrupo();
}

function limparGrupo() {
  if (!estado.camadasMais.size) return;
  estado.camadasMais.clear();
  desenharCamadas();
  desenharGrupo();
}

function desenharGrupo() {
  const caixa = $('grupoSel');
  if (!caixa) return;
  const itens = selecionados().map((id) => ({ id, r: caixaNaArte(id) })).filter((c) => c.r);
  if (itens.length < 2 || document.querySelector('.controles')?.classList.contains('escondido')) { caixa.classList.add('escondido'); return; }
  $('moverCamada').classList.add('escondido');
  const k = escalaDaPrevia();
  const g = caixaDoGrupo(itens.map((c) => c.r));
  caixa.style.cssText = `left:${g.esq * k - 3}px;top:${g.topo * k - 3}px;width:${(g.dir - g.esq) * k + 6}px;height:${(g.base - g.topo) * k + 6}px`;
  caixa.querySelectorAll('.item-grupo').forEach((x) => x.remove());
  for (const { r } of itens) {
    const d = document.createElement('div');
    d.className = 'item-grupo';
    d.style.cssText = `left:${(r.left - g.esq) * k + 1}px;top:${(r.top - g.topo) * k + 1}px;width:${r.width * k}px;height:${r.height * k}px`;
    caixa.append(d);
  }
  const barra = $('barraGrupo');
  barra.classList.toggle('embaixo', g.topo * k < 50);
  barra.innerHTML = '';
  const n = document.createElement('b');
  n.textContent = `${itens.length} itens`;
  barra.append(n);
  for (const [modo, rot, dica] of [['bloco', 'Em bloco', 'O grupo vai junto, com o mesmo desenho entre eles'], ['entre', 'Entre si', 'Cada um encosta/centraliza no grupo']]) {
    const b = document.createElement('button');
    b.textContent = rot;
    b.title = dica;
    b.dataset.modoGrupo = modo;
    b.className = estado.modoGrupo === modo ? 'on' : '';
    b.onclick = (e) => { e.stopPropagation(); estado.modoGrupo = modo; desenharGrupo(); };
    barra.append(b);
  }
  barra.append(document.createElement('i'));
  const nomes = { esquerda: 'Esquerda', 'centro-h': 'Centro (horizontal)', direita: 'Direita', topo: 'Topo', 'meio-v': 'Meio (vertical)', base: 'Base' };
  for (const [onde, rot] of Object.entries(nomes)) {
    const b = document.createElement('button');
    b.dataset.alinharGrupo = onde;
    b.title = `${rot} — ${estado.modoGrupo === 'entre' ? 'entre si' : 'em bloco, na arte'}`;
    b.innerHTML = typeof ICONE_ALINHAR !== 'undefined' ? ICONE_ALINHAR[onde] : rot[0];
    b.onclick = (e) => { e.stopPropagation(); alinharCamadas(onde); };
    barra.append(b);
  }
  barra.append(document.createElement('i'));
  const x = document.createElement('button');
  x.textContent = '✕';
  x.title = 'Desfazer a seleção (Esc)';
  x.onclick = (e) => { e.stopPropagation(); limparGrupo(); };
  barra.append(x);
  caixa.classList.remove('escondido');
  // a moldura da arte corta o que sai dela: a barra anda para dentro quando o grupo está na beirada
  const meio = caixa.offsetLeft + caixa.offsetWidth / 2;
  const meia = barra.offsetWidth / 2 + 4;
  const larguraDaMoldura = document.querySelector('.moldura').clientWidth;
  barra.style.marginLeft = `${Math.max(meia, Math.min(larguraDaMoldura - meia, meio)) - meio}px`;
}

/** Mostra o grupo deslocado (sem gravar): as camadas pela posição, os textos pelo desloc deles. */
function previaDoGrupo(ids, ax, ay) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  let st = doc.getElementById('bielGrupo');
  if (!st) { st = doc.createElement('style'); st.id = 'bielGrupo'; doc.body.append(st); }
  const regras = [];
  for (const id of ids) {
    if (camadaQueSeMove(id)) {
      const d = estado.camadas?.posicao?.[id] || { dx: 0, dy: 0 };
      regras.push(`${seletorNaPrevia(id)} { translate: ${Math.round((d.dx || 0) + ax)}px ${Math.round((d.dy || 0) + ay)}px !important; }`);
      continue;
    }
    const el = doc.querySelector(seletorNaPrevia(id));
    const movel = el?.closest('[data-movel]') || el?.querySelector('[data-movel]');
    if (!movel) continue;
    const d = estado.desloc?.[movel.dataset.movel] || { dx: 0, dy: 0 };
    $('palcoVivo').contentWindow?.postMessage({ tipo: 'desloc', slot: movel.dataset.movel, dx: Math.round((d.dx || 0) + ax), dy: Math.round((d.dy || 0) + ay) }, '*');
  }
  st.textContent = regras.join('\n');
}

/**
 * O tamanho do GRUPO pelos cantos (22/10/2026, "pode fazer o tamanho em grupo também"): o canto oposto do
 * grupo fica parado (Alt: o centro) e cada item cresce na mesma proporção, mantendo o desenho.
 * - **Elementos (logo, forma, imagem):** pelo `escala` deles.
 * - **Textos:** pelo corpo da letra, que é do card (esticar texto como imagem borraria; a caixa do texto
 *   vale para a peça toda, então não muda aqui).
 * Na hora do arrasto, só a moldura mostra; ao soltar, aplica.
 */
function redimensionarGrupo(ids, f, ancora) {
  const doc = $('palcoVivo').contentDocument;
  const camadasNovas = [];
  for (const id of ids) {
    const r = caixaNaArte(id);
    if (!r) continue;
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const ncx = ancora.x + (cx - ancora.x) * f, ncy = ancora.y + (cy - ancora.y) * f;
    if (camadaQueSeMove(id)) {
      // o scale cresce do centro: o centro só anda para o lugar novo
      camadasNovas.push({ id, escala: escalaDaCamada(id) * f, dx: ncx - cx, dy: ncy - cy });
      continue;
    }
    const el = doc?.querySelector(seletorNaPrevia(id));
    const movel = el?.closest('[data-movel]') || el?.querySelector('[data-movel]');
    if (!movel) continue;
    const slot = movel.dataset.movel;
    const rm = movel.getBoundingClientRect();
    // o texto cresce a partir do canto de cima à esquerda: o canto vai para onde o centro novo manda
    moverTextoPara(slot, ncx - (rm.width * f) / 2 - rm.left, ncy - (rm.height * f) / 2 - rm.top);
    const campo = document.querySelector(`#campos [data-corpo="${CSS.escape(slot)}"]`);
    if (campo) {
      const atual = Number(campo.value) || Math.round(tipografiaAtual(slot).corpo);
      campo.value = String(Math.max(8, Math.min(400, Math.round(atual * f))));
    }
    campo?.onchange?.();
  }
  if (camadasNovas.length) mudarCamadas((kk) => {
    kk.escala = { ...(kk.escala || {}) };
    kk.posicao = { ...(kk.posicao || {}) };
    for (const { id, escala, dx, dy } of camadasNovas) {
      const s = Math.max(5, Math.min(800, Math.round(escala)));
      if (s !== 100) kk.escala[id] = s; else delete kk.escala[id];
      const d = kk.posicao[id] || { dx: 0, dy: 0 };
      const nd = { dx: Math.round((d.dx || 0) + dx), dy: Math.round((d.dy || 0) + dy) };
      if (nd.dx || nd.dy) kk.posicao[id] = nd; else delete kk.posicao[id];
    }
    if (!Object.keys(kk.escala).length) delete kk.escala;
    if (!Object.keys(kk.posicao).length) delete kk.posicao;
  });
  agendarRascunho();
  void montarVivo();
}

$('grupoSel').addEventListener('pointerdown', (e) => {
  const canto = e.target.closest?.('.alca')?.dataset.canto;
  if (!canto) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const caixa = $('grupoSel');
  caixa.setPointerCapture(e.pointerId);
  const k = escalaDaPrevia();
  const ids = selecionados();
  const rs = ids.map(caixaNaArte).filter(Boolean);
  if (rs.length < 2) return;
  const g = caixaDoGrupo(rs);
  const w0 = g.dir - g.esq, h0 = g.base - g.topo;
  const sx = canto.includes('e') ? 1 : -1, sy = canto.includes('s') ? 1 : -1;
  const x0 = e.clientX, y0 = e.clientY;
  let f = 1, centro = false, mexeu = false;
  const mover = (ev) => {
    const ax = ((ev.clientX - x0) / k) * sx, ay = ((ev.clientY - y0) / k) * sy;
    if (!mexeu && Math.abs(ax) + Math.abs(ay) < 2) return;
    mexeu = true;
    centro = ev.altKey;
    f = Math.max(0.05, 1 + ((centro ? 2 : 1) * (ax * w0 + ay * h0)) / (w0 * w0 + h0 * h0));
    const w = w0 * f, h = h0 * f;
    const esq = centro ? g.cx - w / 2 : sx > 0 ? g.esq : g.dir - w;
    const topo = centro ? g.cy - h / 2 : sy > 0 ? g.topo : g.base - h;
    caixa.style.left = `${esq * k - 3}px`;
    caixa.style.top = `${topo * k - 3}px`;
    caixa.style.width = `${w * k + 6}px`;
    caixa.style.height = `${h * k + 6}px`;
    caixa.querySelectorAll('.item-grupo').forEach((x) => { x.style.display = 'none'; });
    $('barraGrupo').querySelector('b').textContent = `${Math.round(f * 100)}%`;
  };
  const soltar = () => {
    caixa.removeEventListener('pointermove', mover);
    caixa.removeEventListener('pointerup', soltar);
    if (!mexeu || Math.abs(f - 1) < 0.005) { desenharGrupo(); return; }
    const ancora = centro ? { x: g.cx, y: g.cy } : { x: sx > 0 ? g.esq : g.dir, y: sy > 0 ? g.topo : g.base };
    redimensionarGrupo(ids, f, ancora);
    recado(`${ids.length} itens em ${Math.round(f * 100)}% do tamanho (só neste card).`);
    setTimeout(desenharGrupo, 900);
  };
  caixa.addEventListener('pointermove', mover);
  caixa.addEventListener('pointerup', soltar);
}, true);
$('grupoSel').addEventListener('pointerdown', (e) => {
  if (e.target.closest('#barraGrupo')) return;
  e.preventDefault();
  const caixa = $('grupoSel');
  caixa.setPointerCapture(e.pointerId);
  const k = escalaDaPrevia();
  const ids = selecionados();
  const x0 = e.clientX, y0 = e.clientY;
  const l0 = parseFloat(caixa.style.left), t0 = parseFloat(caixa.style.top);
  let ax = 0, ay = 0, mexeu = false;
  const mover = (ev) => {
    ax = (ev.clientX - x0) / k;
    ay = (ev.clientY - y0) / k;
    if (!mexeu && Math.abs(ax) + Math.abs(ay) < 2) return;
    mexeu = true;
    if (ev.shiftKey) { if (Math.abs(ay) > Math.abs(ax)) ax = 0; else ay = 0; }
    previaDoGrupo(ids, ax, ay);
    caixa.style.left = `${l0 + ax * k}px`;
    caixa.style.top = `${t0 + ay * k}px`;
  };
  const soltar = (ev) => {
    caixa.removeEventListener('pointermove', mover);
    caixa.removeEventListener('pointerup', soltar);
    const f = $('palcoVivo').getBoundingClientRect();
    if (!mexeu) {
      // clique sem arrastar: Shift põe/tira o item de baixo; sem Shift, desfaz o grupo e escolhe o de baixo
      const doc = $('palcoVivo').contentDocument;
      const px = (x0 - f.left) / k, py = (y0 - f.top) / k;
      if (ev.shiftKey) return alternarNaSelecao(doc, px, py);
      limparGrupo();
      const el = slotNoPonto(doc, px, py);
      if (el) escolherTexto(el.dataset.slot);
      return;
    }
    deslocarCamadas(ids.map((id) => ({ id, dx: Math.round(ax), dy: Math.round(ay) })));
    recado(`${ids.length} itens movidos juntos (só neste card).`);
    setTimeout(desenharGrupo, 350);
  };
  caixa.addEventListener('pointermove', mover);
  caixa.addEventListener('pointerup', soltar);
});
function desenharAlinharCamada() {
  const alvo = $('alinharCamada');
  if (!alvo || alvo.childElementCount) return;
  const nomes = { esquerda: 'Esquerda', 'centro-h': 'Centro (horizontal)', direita: 'Direita', topo: 'Topo', 'meio-v': 'Meio (vertical)', base: 'Base' };
  for (const [onde, rot] of Object.entries(nomes)) {
    const b = document.createElement('button');
    b.dataset.alinhar = onde;
    b.title = `Alinhar: ${rot}`;
    b.innerHTML = typeof ICONE_ALINHAR !== 'undefined' ? ICONE_ALINHAR[onde] : rot[0];
    b.onclick = () => alinharCamadas(onde);
    alvo.appendChild(b);
  }
}

/** Copiar a camada escolhida: o elemento do layout DESTE card (ou o colado nele) e o que o card mudou nela. */
async function copiarCamada() {
  const id = estado.camadaSel;
  if (!id) return recado('Escolha a camada na lista para copiar.', 'atencao');
  if (id === '.foto' || id === '.foto-fundo') return recado('A foto de fundo não se copia — cada card tem a sua (troque a foto no card).', 'atencao');
  let el = (estado.elementosDoCard || []).find((e) => e.id === id);
  if (!el) {
    const total = estado.quadros.length || 1;
    const lista = await tentar(() => window.gerador.elementosDoQuadro({ codigo: estado.modelo.codigo, quadro: { atual: (estado.quadros.length ? estado.quadroAtivo : 0) + 1, total, soTexto: !!estado.soTexto, layout: layoutAtivo() } }), 'ler a camada');
    el = (lista || []).find((e) => e.id === id);
  }
  if (!el) return recado('Esta camada é do desenho do modelo (não um elemento) — ela já existe em todo card que usa esse layout.', 'atencao');
  if (el.tipo === 'texto') return recado('Texto não se copia como camada: ele é campo da copy. Para levar o estilo, use "Copiar estilo".', 'atencao');
  const k = estado.camadas || {};
  const nome = $('listaCamadas').querySelector(`.camada[data-camada="${CSS.escape(id)}"] .nome b`)?.firstChild?.textContent || 'camada';
  estado.camadaCopiada = {
    el: JSON.parse(JSON.stringify(el)), nome, de: estado.quadros.length ? estado.quadroAtivo : -1,
    posicao: k.posicao?.[id] || null, escala: k.escala?.[id] ?? null, logo: k.logo?.[id] || null, opacidade: k.opacidade?.[id] ?? null, modo: k.modo?.[id] || null,
    efeitos: k.efeitos?.[id] ? JSON.parse(JSON.stringify(k.efeitos[id])) : null, oculta: (k.ocultas || []).includes(id),
  };
  desenharCopiarColar();
  recado(`"${nome}" copiada${estado.quadros.length ? ` do card ${estado.quadroAtivo + 1}` : ''}. Abra outro card e clique em "Colar neste card".`, 'bom');
}
function camadaParaColar() {
  const c = estado.camadaCopiada;
  const id = `el-cola${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const el = { ...JSON.parse(JSON.stringify(c.el)), id, x: Math.round((Number(c.el.x) || 0) + (c.posicao?.dx || 0)), y: Math.round((Number(c.el.y) || 0) + (c.posicao?.dy || 0)) };
  delete el.grupo; delete el.sobre; delete el.travado;
  return el;
}
function extrasDaColada(kk, id) {
  const c = estado.camadaCopiada;
  if (c.opacidade != null) kk.opacidade = { ...(kk.opacidade || {}), [id]: c.opacidade };
  if (c.escala != null && c.escala !== 100) kk.escala = { ...(kk.escala || {}), [id]: c.escala };
  if (c.logo) kk.logo = { ...(kk.logo || {}), [id]: c.logo };
  if (c.modo) kk.modo = { ...(kk.modo || {}), [id]: c.modo };
  if (c.efeitos) kk.efeitos = { ...(kk.efeitos || {}), [id]: JSON.parse(JSON.stringify(c.efeitos)) };
}
function colarCamada({ todos = false } = {}) {
  const c = estado.camadaCopiada;
  if (!c) return recado('Copie uma camada antes (escolha na lista e clique em "Copiar camada").', 'atencao');
  proximoRotulo = todos ? `Colar "${c.nome}" em todos os cards` : `Colar "${c.nome}"`;
  if (todos && estado.quadros.length) {
    guardarQuadroAtual();
    let n = 0;
    estado.quadros = estado.quadros.map((q, i) => {
      if (i === c.de) return q;
      n++;
      const el = camadaParaColar();
      const kk = JSON.parse(JSON.stringify(q.camadas || {}));
      extrasDaColada(kk, el.id);
      return { ...q, elementosDoCard: [...(q.elementosDoCard || []), el], camadas: kk };
    });
    mostrarQuadro(estado.quadroAtivo);
    desenharFaixa();
    void montarVivo();
    agendarRascunho();
    return recado(`"${c.nome}" colada em ${n} card(s). Em cada um ela é só daquele card: dá para mover ou tirar.`, 'bom');
  }
  const el = camadaParaColar();
  estado.camadaSel = el.id;
  estado.elementosDoCard = [...(estado.elementosDoCard || []), el];
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], elementosDoCard: JSON.parse(JSON.stringify(estado.elementosDoCard)) };
  mudarCamadas((kk) => extrasDaColada(kk, el.id));
  recado(`"${c.nome}" colada neste card, no mesmo lugar. Arraste a moldura azul ou use os botões de alinhar.`, 'bom');
}
function tirarColada(id) {
  mudarElementosDoCard((l) => { const i = l.findIndex((e) => e.id === id); if (i >= 0) l.splice(i, 1); });
  mudarCamadas((kk) => { for (const g of ['opacidade', 'modo', 'efeitos', 'posicao']) if (kk[g]) delete kk[g][id]; kk.ocultas = (kk.ocultas || []).filter((x) => x !== id); });
  estado.camadaSel = null;
  recado('Camada colada tirada deste card.');
}
function desenharCopiarColar() {
  const c = estado.camadaCopiada;
  $('btColarCamada').disabled = !c;
  $('btColarTodos').disabled = !c || estado.quadros.length < 2;
  $('btColarTodos').classList.toggle('escondido', estado.quadros.length < 2);
  $('copiadaInfo').textContent = c ? `copiada: ${c.nome}${c.de >= 0 ? ` (card ${c.de + 1})` : ''}` : '';
  const sel = estado.camadaSel;
  $('btTirarColada').classList.toggle('escondido', !/^el-cola/.test(sel || ''));
}
$('btCopiarCamada').onclick = () => void copiarCamada();
$('btColarCamada').onclick = () => colarCamada();
$('btColarTodos').onclick = () => colarCamada({ todos: true });
$('btTirarColada').onclick = () => { if (/^el-cola/.test(estado.camadaSel || '')) tirarColada(estado.camadaSel); };
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || !['c', 'v'].includes(e.key.toLowerCase())) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  e.preventDefault();
  if (e.key.toLowerCase() === 'c') void copiarCamada(); else colarCamada();
});

// ------------------------------------------------------------- biblioteca da marca (20/10/2026, Story 8.32)
//
// Item G4 do estudo de UX (pedido dele: "3. legal, fazer logo!"): o selo, o CTA e a assinatura que se
// repetem ficam guardados — na marca do cliente ou na geral (todos os clientes, decisão dele) — e vão a
// qualquer card com um clique ou arrastando. Tudo passa pelo núcleo (src/core/biblioteca-da-marca.js),
// o mesmo da CLI: a tela só junta a seleção e põe no card o que o núcleo devolve (o mesmo caminho do
// "Colar camada" da 8.25 — ids el-cola…, só daquele card).

estado.biblioteca = { marca: [], geral: [] };
const miniaturasDaBiblioteca = new Map(); // chave (cliente + cores + item) → html da miniatura

async function carregarBiblioteca() {
  if (!estado.slug) return;
  const r = await tentar(() => window.gerador.biblioteca(estado.slug), 'ler a biblioteca da marca');
  if (r) estado.biblioteca = r;
  desenharBiblioteca();
}
const ondeDaBiblioteca = (onde) => (onde === 'geral' || onde === 'todos' ? ondeDoAlcance(onde) : { slug: estado.slug });

function desenharBiblioteca() {
  const nomeCliente = estado.cliente?.nome || 'este cliente';
  const partes = [
    ['marca', 'bibMarca', 'cliente', `Nada guardado para ${nomeCliente} ainda. Escolha a camada na lista (Shift para várias) e clique em "+ guardar na biblioteca".`],
    ['geral', 'bibGeral', 'geral', 'Nada na biblioteca geral ainda. Ao guardar, escolha "Geral (todos os clientes)" — vale para toda marca.'],
  ];
  for (const [parte, alvo, onde, vazio] of partes) {
    const caixa = $(alvo);
    if (!caixa) continue;
    caixa.innerHTML = '';
    const itens = estado.biblioteca?.[parte] || [];
    if (!itens.length) { caixa.append(Object.assign(document.createElement('div'), { className: 'dica', textContent: vazio })); continue; }
    for (const item of itens) caixa.append(linhaDaBiblioteca(item, onde));
  }
}

/** A miniatura: o mesmo HTML da arte (o núcleo monta com as cores da marca aberta), reduzido. */
async function desenharMiniaturaDaBiblioteca(caixa, item) {
  const chave = JSON.stringify([estado.slug, estado.cliente?.tokens?.cores || null, item.elementos, item.largura, item.altura]);
  let html = miniaturasDaBiblioteca.get(chave);
  if (!html) {
    html = await window.gerador.bibliotecaMiniatura({ slug: estado.slug, item }).catch(() => '');
    if (html) miniaturasDaBiblioteca.set(chave, html);
  }
  const f = caixa.querySelector('iframe');
  if (!f || !html) return;
  const k = Math.min(56 / item.largura, 40 / item.altura);
  f.style.cssText = `width:${item.largura}px;height:${item.altura}px;transform:scale(${k});left:${(56 - item.largura * k) / 2}px;top:${(40 - item.altura * k) / 2}px`;
  f.srcdoc = html;
}

function linhaDaBiblioteca(item, onde) {
  const l = document.createElement('div');
  l.className = 'item-bib';
  l.dataset.bib = item.nome;
  l.dataset.onde = onde;
  l.draggable = true;
  l.title = `${item.nome} (${onde === 'geral' ? 'geral' : 'desta marca'}) — clique: no centro da área segura · arraste para o card · Shift + clique: em todos os cards`;
  l.innerHTML = '<span class="th-bib"><iframe tabindex="-1" aria-hidden="true"></iframe></span><span class="nome"></span><button class="para-quem escondido" title="Para quem é — este espaço ou todos os espaços">◎</button><button class="ren" title="Renomear">✎</button><button class="apaga" title="Apagar da biblioteca (os cards que já receberam ficam como estão)">✕</button>';
  l.querySelector('.nome').textContent = item.faltando ? `${item.nome} ⚠` : item.nome;
  if (item.faltando) l.title = `${item.faltando} imagem(ns) de "${item.nome}" ainda não chegaram a este computador (a sincronia traz) — ao inserir, ficam de fora. ${l.title}`;
  void desenharMiniaturaDaBiblioteca(l.querySelector('.th-bib'), item);
  if (onde === 'geral' && temVariosEspacos()) {
    const pq = l.querySelector('.para-quem');
    pq.classList.remove('escondido');
    l.title = `${item.espaco === 'todos' ? 'De todos os espaços' : 'Deste espaço'} · ${l.title}`;
    pq.onclick = () => abrirParaQuemDoGeral(item, async (espaco) => { await window.gerador.bibliotecaAlcance({ nome: item.nome, espaco }); await carregarBiblioteca(); });
  }
  l.onclick = (e) => {
    if (e.target.closest('button') || e.target.tagName === 'INPUT') return;
    void inserirDaBiblioteca(onde, item.nome, { todos: e.shiftKey });
  };
  l.ondragstart = (e) => { e.dataTransfer.setData('text/biblioteca', JSON.stringify({ onde, nome: item.nome })); e.dataTransfer.effectAllowed = 'copy'; };
  l.querySelector('.ren').onclick = () => {
    const inp = document.createElement('input');
    inp.value = item.nome;
    inp.maxLength = 60;
    l.querySelector('.nome').replaceWith(inp);
    inp.focus();
    inp.select();
    inp.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); desenharBiblioteca(); }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const novo = inp.value.trim();
      if (!novo || novo === item.nome) { desenharBiblioteca(); return; }
      void tentar(async () => {
        await window.gerador.bibliotecaRenomear({ ...ondeDaBiblioteca(onde), nome: item.nome, novo });
        await carregarBiblioteca();
        recado(`"${item.nome}" agora se chama "${novo}".`);
      }, 'renomear');
    };
  };
  // apagar pede confirmação no próprio botão (o padrão do app: "Confirmar: apagar?")
  const apaga = l.querySelector('.apaga');
  apaga.onclick = () => {
    if (!apaga.classList.contains('confirmar')) { apaga.classList.add('confirmar'); apaga.textContent = 'Apagar?'; setTimeout(() => { apaga.classList.remove('confirmar'); apaga.textContent = '✕'; }, 4000); return; }
    void tentar(async () => {
      await window.gerador.bibliotecaApagar({ ...ondeDaBiblioteca(onde), nome: item.nome });
      await carregarBiblioteca();
      recado(`"${item.nome}" saiu da biblioteca${onde === 'geral' ? ' geral' : ''}. Os cards que já receberam o item ficam como estão.`);
    }, 'apagar da biblioteca');
  };
  return l;
}

/** Os campos de texto que o card já usa (modelo + elementos do card): o texto fixo inserido vai acima deles. */
function slotsEmUsoNoCard(lista) {
  return [
    ...(estado.modelo?.slots || []).map((s) => s.slot),
    ...[...elementosDoModelo().values()].map((e) => e.slot),
    ...(lista || []).map((e) => e?.slot),
  ].filter(Boolean);
}
function extrasDaBiblioteca(kk, extras) {
  if (extras?.efeitos) kk.efeitos = { ...(kk.efeitos || {}), ...JSON.parse(JSON.stringify(extras.efeitos)) };
}

/** Insere o item: no centro da área segura, ou com o centro em `ponto` (px da arte, onde soltou); Shift = todos os cards. */
async function inserirDaBiblioteca(onde, nome, { todos = false, ponto = null } = {}) {
  if (!estado.modelo) return recado('Abra um modelo antes de inserir da biblioteca.', 'atencao');
  const pedir = (lista) => window.gerador.bibliotecaInserir({
    ...ondeDaBiblioteca(onde), nome, largura: estado.modelo.largura || 1080, altura: estado.modelo.altura || 1350, ponto, slotsEmUso: slotsEmUsoNoCard(lista),
  });
  if (todos && estado.quadros.length > 1) {
    guardarQuadroAtual();
    const avisos = new Set();
    const novos = [];
    for (const q of estado.quadros) {
      const r = await tentar(() => pedir(q.elementosDoCard), `inserir "${nome}"`);
      if (!r) return;
      for (const a of r.avisos) avisos.add(a);
      const kk = JSON.parse(JSON.stringify(q.camadas || {}));
      extrasDaBiblioteca(kk, r.extras);
      novos.push({ ...q, elementosDoCard: [...(q.elementosDoCard || []), ...r.elementos], camadas: kk });
    }
    proximoRotulo = `Inserir "${nome}" em todos os cards`;
    estado.quadros = novos;
    mostrarQuadro(estado.quadroAtivo);
    desenharFaixa();
    void montarVivo();
    agendarRascunho();
    return recado(`"${nome}" inserido em ${novos.length} cards. Em cada um é só daquele card: dá para mover ou tirar.${avisos.size ? ' ' + [...avisos].join(' ') : ''}`, avisos.size ? 'atencao' : 'bom');
  }
  const r = await tentar(() => pedir(estado.elementosDoCard), `inserir "${nome}"`);
  if (!r) return;
  proximoRotulo = `Inserir "${nome}" da biblioteca`;
  estado.elementosDoCard = [...(estado.elementosDoCard || []), ...r.elementos];
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], elementosDoCard: JSON.parse(JSON.stringify(estado.elementosDoCard)) };
  // as camadas do item ficam escolhidas juntas: alinhar já move o conjunto
  estado.camadaSel = r.elementos[0].id;
  estado.camadasMais = new Set(r.elementos.slice(1).map((e) => e.id));
  mudarCamadas((kk) => extrasDaBiblioteca(kk, r.extras));
  recado(`"${nome}" inserido neste card${ponto ? ' onde você soltou' : ', no centro da área segura'}. Arraste a moldura azul ou use os botões de alinhar.${r.avisos.length ? ' ' + r.avisos.join(' ') : ''}`, r.avisos.length ? 'atencao' : 'bom');
}

/**
 * Guardar a seleção: as camadas escolhidas na lista (Shift para várias), com o que ESTE card mudou nelas
 * (posição, opacidade, mesclagem, efeitos, a cor escolhida e o tamanho/peso do texto). O núcleo recusa a
 * foto e o texto da copy, com a frase do porquê.
 */
async function guardarNaBiblioteca(nome, onde) {
  const ids = [estado.camadaSel, ...estado.camadasMais].filter((x, i, a) => x && a.indexOf(x) === i);
  if (!ids.length) { recado('Escolha uma ou mais camadas na lista (Shift para várias) para guardar.', 'atencao'); return false; }
  const total = estado.quadros.length || 1;
  const doQuadro = await tentar(() => window.gerador.elementosDoQuadro({ codigo: estado.modelo.codigo, quadro: { atual: (estado.quadros.length ? estado.quadroAtivo : 0) + 1, total, soTexto: !!estado.soTexto, layout: layoutAtivo() } }), 'ler as camadas');
  const k = estado.camadas || {};
  const elementos = [];
  const medidas = {};
  for (const id of ids) {
    if (id === '.foto' || id === '.foto-fundo') { elementos.push({ id, tipo: 'foto' }); continue; }
    const achado = (estado.elementosDoCard || []).find((e) => e.id === id) || (doQuadro || []).find((e) => e.id === id);
    if (!achado) { elementos.push({ id, tipo: 'desenho' }); continue; }
    const el = JSON.parse(JSON.stringify(achado));
    const d = k.posicao?.[id];
    if (d) { el.x = Math.round((Number(el.x) || 0) + (d.dx || 0)); el.y = Math.round((Number(el.y) || 0) + (d.dy || 0)); }
    if (k.opacidade?.[id] != null) el.opacidade = k.opacidade[id];
    if (k.modo?.[id] && k.modo[id] !== 'normal') el.mesclagem = k.modo[id];
    if (k.efeitos?.[id]) el.efeitos = JSON.parse(JSON.stringify(k.efeitos[id]));
    // a cor que ele escolheu neste card ("qualquer cor", 8.29) fica como foi escolhida
    const cor = estado.coresElementos?.[id];
    if (cor && ['texto', 'linha', 'card', 'arroba'].includes(el.tipo)) el.cor = cor;
    else if (cor && el.tipo === 'retangulo') el.fundo = el.fundo?.tipo === 'degrade' ? { ...el.fundo, paradas: (el.fundo.paradas || []).map((p) => ({ ...p, cor })) } : { ...(el.fundo || {}), tipo: 'cor', cor };
    if (el.tipo === 'texto' && el.slot) {
      if (Number(estado.corpos?.[el.slot]) > 0) el.corpo = Number(estado.corpos[el.slot]);
      if (Number(estado.pesos?.[el.slot]) > 0) el.peso = Number(estado.pesos[el.slot]);
    }
    const r = caixaNaArte(id);
    if (r) medidas[id] = { x: r.left, y: r.top, largura: r.width, altura: r.height };
    elementos.push(el);
  }
  const r = await tentar(() => window.gerador.bibliotecaGuardar({ ...ondeDaBiblioteca(onde), nome, elementos, medidas }), 'guardar na biblioteca');
  if (!r) return false;
  await carregarBiblioteca();
  recado(`"${r.item.nome}" guardado ${onde === 'cliente' ? `na biblioteca de ${estado.cliente?.nome || 'este cliente'}` : temVariosEspacos() ? `na biblioteca geral ${rotuloDoAlcance(onde)}` : 'na biblioteca geral (todos os clientes)'}.${r.avisos.length ? ' Ficou de fora: ' + r.avisos.join(' ') : ''}`, r.avisos.length ? 'atencao' : 'bom');
  return true;
}
function abrirGuardarNaBiblioteca() {
  if (!estado.camadaSel) return recado('Escolha a camada na lista (Shift para várias) e depois "+ guardar na biblioteca".', 'atencao');
  $('fsBiblioteca')?.classList.remove('fechado');
  $('formGuardarBib').classList.remove('escondido');
  $('nomeBib').value = '';
  ajustarRadiosDeAlcance($('formGuardarBib'));
  $('nomeBib').focus();
}
function fecharGuardarNaBiblioteca() { $('formGuardarBib').classList.add('escondido'); }
$('btGuardarBib').onclick = () => abrirGuardarNaBiblioteca();
$('btCancelarBib').onclick = () => fecharGuardarNaBiblioteca();
$('btConfirmarBib').onclick = () => {
  const onde = document.querySelector('input[name="ondeBib"]:checked')?.value || 'cliente';
  void guardarNaBiblioteca($('nomeBib').value, onde).then((ok) => { if (ok) fecharGuardarNaBiblioteca(); });
};
$('nomeBib').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('btConfirmarBib').click(); } if (e.key === 'Escape') fecharGuardarNaBiblioteca(); };

/** Soltar o item no card: na prévia (o documento dela já está em px da arte) ou na moldura em volta. */
function soltarDaBiblioteca(e, ponto) {
  const dado = e.dataTransfer?.getData('text/biblioteca');
  if (!dado) return;
  e.preventDefault();
  e.stopPropagation();
  let d;
  try { d = JSON.parse(dado); } catch { return; }
  void inserirDaBiblioteca(d.onde, d.nome, { ponto: { x: Math.round(ponto.x), y: Math.round(ponto.y) } });
}
const vemDaBiblioteca = (e) => [...(e.dataTransfer?.types || [])].includes('text/biblioteca');
function ligarSoltarDaBiblioteca() {
  const doc = $('palcoVivo').contentDocument;
  if (!doc || doc.__bibliotecaLigada) return;
  doc.__bibliotecaLigada = true;
  doc.addEventListener('dragover', (e) => { if (vemDaBiblioteca(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  doc.addEventListener('drop', (e) => soltarDaBiblioteca(e, { x: e.clientX, y: e.clientY }));
}
{
  const moldura = $('palcoVivo').parentElement;
  moldura.addEventListener('dragover', (e) => { if (vemDaBiblioteca(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  moldura.addEventListener('drop', (e) => {
    const f = $('palcoVivo').getBoundingClientRect();
    const k = escalaDaPrevia();
    soltarDaBiblioteca(e, { x: (e.clientX - f.left) / k, y: (e.clientY - f.top) / k });
  });
}

/** Modo e opacidade da camada escolhida, no topo; efeitos embaixo da lista. */
function desenharCamadaEscolhida(camadas) {
  const id = estado.camadaSel;
  const c = camadas.find((x) => x.id === id);
  $('camadaSel').classList.toggle('escondido', !c);
  $('efeitosSel').classList.toggle('escondido', !c);
  if (!c) { $('moverCamada').classList.add('escondido'); return; }
  const k = estado.camadas || {};
  const modo = k.modo?.[id] || 'normal';
  $('btModo').textContent = `${NOME_DO_MODO[modo] || 'Normal'} ▾`;
  const op = $('opSel');
  op.value = k.opacidade?.[id] ?? '';
  op.placeholder = String(c.opacidade);
  op.onchange = () => definirOpacidade(id, op.value.trim() === '' ? null : Number(op.value));
  desenharEfeitos(id);
  if (id === 'el-carddegrade') desenharEditorDoDegrade();
  setTimeout(desenharMoldaDaCamada, 0);
  desenharAlinharCamada();
  desenharCopiarColar();
  void desenharCorDaCamada(id);
  desenharFotoDaCamada(id);
}

/**
 * "Gerenciar fotos do cliente" (16/10/2026, pedido dele: "não vi nada sobre apagar foto — precisamos de um
 * botão"): todas as fotos do acervo numa folha, marcar e "Apagar as marcadas". Apaga a foto da base e a
 * CÓPIA na pasta do app (o original no computador fica) — ver fotos.apagarDoAcervo.
 */
function abrirGerenciarFotos() {
  if (!estado.cliente) return recado('Abra um cliente primeiro.', 'atencao');
  document.querySelector('.folha[data-folha="gerenciar-fotos"]')?.remove();
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.dataset.folha = 'gerenciar-fotos';
  const caixa = document.createElement('div');
  caixa.className = 'caixa';
  caixa.style.maxWidth = '860px';
  folha.appendChild(caixa);
  document.body.appendChild(folha);
  const marcadas = new Set();
  const fechar = () => folha.remove();
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  const desenhar = () => {
    const lista = estado.cliente.fotos || [];
    caixa.innerHTML = `<h3>Fotos do acervo — ${escaparHtml(estado.cliente.nome || '')}</h3>
      <div class="subtitulo">${lista.length} foto(s). Marque as que não servem e apague. Sai do app (e do outro computador, pela sincronia); o arquivo original no seu computador fica.</div>
      <div class="linha solta" style="margin-top:8px;gap:8px">
        <button id="gfTodas">Marcar todas</button><button id="gfNenhuma">Desmarcar</button>
        <button id="gfApagar" class="apagar" disabled>Apagar as marcadas</button>
        <span class="subtitulo" id="gfConta"></span>
      </div>
      <div class="gerenciar-fotos" id="gfGrade"></div>
      <div class="rodape"><button id="gfFechar">Fechar</button></div>`;
    const grade = caixa.querySelector('#gfGrade');
    for (const f of lista) {
      const l = document.createElement('label');
      l.className = marcadas.has(f.id) ? 'marcada' : '';
      l.title = `${f.tipo || 'sem classe'} · usada ${f.vezes_usada || 0}x`;
      l.innerHTML = `<img alt=""><input type="checkbox" ${marcadas.has(f.id) ? 'checked' : ''}><small>${escaparHtml(f.paciente ? 'paciente' : f.tipo || 'sem classe')}${estado.foto === String(f.id) ? ' · nesta peça' : ''}</small>`;
      mostrarMiniatura(l.querySelector('img'), f.arquivo_path);
      l.querySelector('input').onchange = (e) => { if (e.target.checked) marcadas.add(f.id); else marcadas.delete(f.id); l.classList.toggle('marcada', e.target.checked); conta(); };
      grade.appendChild(l);
    }
    const conta = () => {
      caixa.querySelector('#gfConta').textContent = marcadas.size ? `${marcadas.size} marcada(s)` : '';
      const b = caixa.querySelector('#gfApagar');
      b.disabled = !marcadas.size;
      b.textContent = `Apagar as marcadas${marcadas.size ? ` (${marcadas.size})` : ''}`;
      b.classList.remove('confirmar');
    };
    conta();
    caixa.querySelector('#gfTodas').onclick = () => { for (const f of lista) marcadas.add(f.id); desenhar(); };
    caixa.querySelector('#gfNenhuma').onclick = () => { marcadas.clear(); desenhar(); };
    caixa.querySelector('#gfFechar').onclick = fechar;
    const apagar = caixa.querySelector('#gfApagar');
    apagar.onclick = async () => {
      // 1º clique confirma (sem janela do sistema), o 2º apaga
      if (!apagar.classList.contains('confirmar')) { apagar.classList.add('confirmar'); apagar.textContent = `Confirmar: apagar ${marcadas.size} foto(s)?`; return; }
      apagar.disabled = true;
      let n = 0;
      for (const id of [...marcadas]) { if (await tentar(() => window.gerador.apagarFoto(id), 'apagar a foto')) { n++; if (estado.foto === String(id)) escolherFoto('auto'); } }
      marcadas.clear();
      await carregarCliente();
      desenharAcervo();
      desenhar();
      recado(`${n} foto(s) apagada(s) do acervo do cliente.`, 'bom');
    };
  };
  desenhar();
}
$('btGerenciarFotos').onclick = abrirGerenciarFotos;

/** Qual foto (1, 2…) é a camada escolhida — a de fundo do modelo é a 1; o recorte, o data-foto dele. */
function fotoDaCamadaEscolhida(id) {
  if (id === '.foto' || id === '.foto-fundo') return 1;
  const el = $('palcoVivo').contentDocument?.querySelector(seletorNaPrevia(id));
  const k = el?.matches?.('.el-foto') ? Number(el.dataset.foto || 1) : null;
  return k || null;
}
function desenharFotoDaCamada(id) {
  const alvo = $('fotoDaCamada');
  const k = fotoDaCamadaEscolhida(id);
  alvo.classList.toggle('escondido', !k);
  if (!k) return;
  const e = (k > 1 ? estado.fotosExtras[k]?.enquadramento : estado.enquadramento) || ENQUADRAMENTO_PADRAO;
  $('giroDaCamada').textContent = `${e.giro || 0}° · ${e.zoom}%`;
}
for (const b of document.querySelectorAll('#fotoDaCamada [data-f]')) {
  b.onclick = async () => {
    if (b.dataset.f === 'gerenciar') return abrirGerenciarFotos();
    const k = fotoDaCamadaEscolhida(estado.camadaSel);
    if (!k) return;
    if (estado.fotoAlvo !== k) { estado.fotoAlvo = k; if (typeof desenharAlvosDeFoto === 'function') await desenharAlvosDeFoto(); }
    const f = b.dataset.f;
    if (f === 'esq') girarFoto(-90);
    else if (f === 'dir') girarFoto(90);
    else if (f === 'zero') girarFoto(0);
    else if (f === 'inteira') $('btFotoInteira').click();
    else if (f === 'preencher') $('btFotoPreencher').click();
    setTimeout(() => desenharFotoDaCamada(estado.camadaSel), 50);
  };
}

/**
 * A COR da camada escolhida, ali mesmo na aba Camadas (16/10/2026, "não aparece onde eu possa mudar a cor"):
 * a forma, o texto, a linha, o card do autor e o @ — "modelo", a paleta do cliente e qualquer cor. É a mesma
 * cor do quadro "Cores dos elementos" (vale só neste card).
 */
async function desenharCorDaCamada(id) {
  const alvo = $('corDaCamada');
  if (!alvo) return;
  const total = estado.quadros.length || 1;
  const chave = `${estado.modelo?.codigo}|${estado.quadroAtivo}|${total}|${!!estado.soTexto}|${layoutAtivo()?.nome || ''}`;
  if (desenharCorDaCamada.chave !== chave) {
    desenharCorDaCamada.chave = chave;
    desenharCorDaCamada.formas = await window.gerador.formasDoQuadro({ codigo: estado.modelo.codigo, atual: estado.quadroAtivo + 1, total, soTexto: !!estado.soTexto, layout: layoutAtivo() }).catch(() => []);
  }
  const f = (desenharCorDaCamada.formas || []).find((x) => x.id === id);
  alvo.classList.toggle('escondido', !f);
  alvo.innerHTML = '';
  if (!f) return;
  const atual = estado.coresElementos[f.id] || '';
  const escolher = (cor) => {
    agendarRascunho();
    if (cor) estado.coresElementos[f.id] = cor; else delete estado.coresElementos[f.id];
    if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], coresElementos: { ...estado.coresElementos } };
    void desenharCoresDasFormas();
    void desenharCorDaCamada(id);
    void montarVivo();
  };
  const rot = document.createElement('span');
  rot.textContent = 'Cor';
  alvo.appendChild(rot);
  const modelo = document.createElement('button');
  modelo.className = 'amostra-modelo' + (!atual ? ' escolhida' : '');
  modelo.textContent = 'modelo';
  modelo.title = 'A cor que veio do modelo';
  modelo.onclick = () => escolher('');
  alvo.appendChild(modelo);
  for (const [k, v] of Object.entries(estado.cliente?.tokens?.cores || {}).filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(String(v)))) {
    const b = document.createElement('button');
    b.className = 'amostra' + (atual === k ? ' escolhida' : '');
    b.style.background = v;
    b.title = `${k} — ${v}`;
    b.onclick = () => escolher(k);
    alvo.appendChild(b);
  }
  const livre = document.createElement('input');
  livre.type = 'color';
  livre.className = 'amostra amostra-fixa' + (/^#/.test(atual) ? ' escolhida' : '');
  livre.title = 'Qualquer cor (fora da paleta do cliente)';
  livre.value = /^#[0-9a-f]{6}$/i.test(atual) ? atual : '#888888';
  livre.onchange = () => escolher(livre.value.toLowerCase());
  alvo.appendChild(livre);
}

function definirOpacidade(id, valor) {
  mudarCamadas((kk) => {
    kk.opacidade = { ...(kk.opacidade || {}) };
    if (valor == null || !Number.isFinite(valor)) delete kk.opacidade[id];
    else kk.opacidade[id] = Math.max(0, Math.min(100, Math.round(valor)));
  });
}

function definirModo(id, modo) {
  mudarCamadas((kk) => {
    kk.modo = { ...(kk.modo || {}) };
    if (!modo || modo === 'normal') delete kk.modo[id];
    else kk.modo[id] = modo;
    if (!Object.keys(kk.modo).length) delete kk.modo;
  });
}

/** Prévia do modo ao passar o mouse (PhotoCraft, blend_preview.rs): só na tela, nada é gravado. */
function previaDoModo(id, modo) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.head) return;
  let st = doc.getElementById('bielPreviaModo');
  if (!modo) { st?.remove(); return; }
  if (!st) { st = doc.createElement('style'); st.id = 'bielPreviaModo'; doc.body.append(st); }
  st.textContent = `${seletorNaPrevia(id)} { mix-blend-mode: ${modo} !important; }`;
}

function abrirListaDeModos() {
  const caixa = $('listaModos');
  const id = estado.camadaSel;
  if (!id) return;
  if (!caixa.classList.contains('escondido')) return fecharListaDeModos();
  const atual = estado.camadas?.modo?.[id] || 'normal';
  caixa.innerHTML = '';
  for (const [grupo, modos] of MODOS) {
    if (grupo) { const g = document.createElement('div'); g.className = 'grp'; g.textContent = grupo; caixa.append(g); }
    for (const [valor, nome] of modos) {
      const b = document.createElement('button');
      b.dataset.modo = valor;
      b.textContent = nome;
      b.className = valor === atual ? 'atual' : '';
      b.onmouseenter = () => previaDoModo(id, valor);
      b.onclick = () => { fecharListaDeModos(); definirModo(id, valor); };
      caixa.append(b);
    }
  }
  caixa.onmouseleave = () => previaDoModo(id, null);
  caixa.classList.remove('escondido');
}
function fecharListaDeModos() {
  $('listaModos').classList.add('escondido');
  previaDoModo(estado.camadaSel, null);
}
$('btModo').onclick = () => abrirListaDeModos();
addEventListener('pointerdown', (e) => { if (!e.target.closest('#listaModos, #btModo') && !$('listaModos').classList.contains('escondido')) fecharListaDeModos(); });

/** Sombra, contorno e brilho externo da camada (estilos de camada do PhotoCraft, só os que o CSS faz igual). */
function desenharEfeitos(id) {
  const caixa = $('efeitosSel');
  const ef = estado.camadas?.efeitos?.[id] || {};
  const PADRAO = {
    sombra: { angulo: luzDaMarca(), distancia: 8, desfoque: 16, opacidade: 45, cor: '#000000' },
    contorno: { espessura: 2, cor: '#ffffff' },
    brilho: { tamanho: 24, opacidade: 60, cor: '#ffffff' },
  };
  const CAMPOS = {
    sombra: [['angulo', 'luz (°)'], ['distancia', 'distância'], ['desfoque', 'desfoque'], ['opacidade', 'opac. %'], ['cor', 'cor']],
    contorno: [['espessura', 'espessura'], ['cor', 'cor']],
    brilho: [['tamanho', 'tamanho'], ['opacidade', 'opac. %'], ['cor', 'cor']],
  };
  const NOMES = { sombra: 'Sombra', contorno: 'Contorno', brilho: 'Brilho externo' };
  caixa.innerHTML = '<div class="dica" style="font-weight:700;color:var(--texto)">Efeitos</div>';
  for (const tipo of ['sombra', 'contorno', 'brilho']) {
    const ligado = !!ef[tipo];
    const v = { ...PADRAO[tipo], ...(ef[tipo] || {}) };
    const bloco = document.createElement('div');
    bloco.className = 'ef';
    bloco.dataset.efeito = tipo;
    bloco.innerHTML = `<label><input type="checkbox" ${ligado ? 'checked' : ''}/> ${NOMES[tipo]}</label>`;
    bloco.querySelector('input').onchange = (e) => mudarEfeito(id, tipo, e.target.checked ? v : null);
    if (ligado) {
      const params = document.createElement('div');
      params.className = 'params';
      for (const [campo, rotulo] of CAMPOS[tipo]) {
        const l = document.createElement('label');
        l.textContent = rotulo;
        const inp = document.createElement('input');
        inp.type = campo === 'cor' ? 'color' : 'text';
        if (campo !== 'cor') { inp.inputMode = 'decimal'; inp.dataset.num = ''; inp.dataset.passo = campo === 'angulo' ? '15' : '1'; }
        inp.dataset.campo = campo;
        inp.value = v[campo];
        inp.onchange = () => {
          const valor = campo === 'cor' ? inp.value : Number(inp.value);
          if (tipo === 'sombra' && campo === 'angulo' && Number.isFinite(valor)) guardarLuzDaMarca(valor);
          mudarEfeito(id, tipo, { ...v, [campo]: valor });
        };
        l.append(inp);
        params.append(l);
      }
      bloco.append(params);
    }
    caixa.append(bloco);
  }
}

function mudarEfeito(id, tipo, valor) {
  mudarCamadas((kk) => {
    kk.efeitos = { ...(kk.efeitos || {}) };
    const doId = { ...(kk.efeitos[id] || {}) };
    if (valor) doId[tipo] = valor; else delete doId[tipo];
    if (Object.keys(doId).length) kk.efeitos[id] = doId; else delete kk.efeitos[id];
    if (!Object.keys(kk.efeitos).length) delete kk.efeitos;
  });
}

// ------------------------------------------------------------- texto escolhido (Story 8.7)

/**
 * Ferramentas de texto (15/10/2026, Story 8.7 — pedido dele: "vai ter melhoria para o texto certo,
 * ferramentas de texto, centralização de textos"). Clique num texto da prévia escolhe; aparece a
 * barra rápida embaixo dele (a "Contextual Task Bar" do DesignCraft) e a seção "Texto" na coluna da
 * direita. Duplo clique leva ao campo do texto. Tudo é do card e vai no pedido (`tipografia`).
 */
function slotsDaPrevia(doc) {
  return [...(doc?.querySelectorAll('[data-slot]') || [])].filter((el) => el.getClientRects().length && el.getBoundingClientRect().width > 0);
}

function slotNoPonto(doc, x, y) {
  // o de cima primeiro: o último na ordem do documento costuma ser o da frente
  return slotsDaPrevia(doc).reverse().find((el) => { const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) || null;
}

function ligarEscolhaDeTexto() {
  const doc = $('palcoVivo').contentDocument;
  if (!doc || doc.__textoLigado) return;
  doc.__textoLigado = true;
  doc.addEventListener('click', (e) => {
    if (e.shiftKey) { e.preventDefault(); e.stopPropagation(); alternarNaSelecao(doc, e.clientX, e.clientY); return; }
    limparGrupo();
    const el = slotNoPonto(doc, e.clientX, e.clientY);
    // clicar num texto é escolher SÓ ele: a camada com os dois juntos sai de cena
    if (estado.textosJuntos) { estado.textosJuntos = null; desenharMoldaDaCamada(); }
    escolherTexto(el ? el.dataset.slot : null);
  }, true);
  doc.addEventListener('dblclick', (e) => {
    const el = slotNoPonto(doc, e.clientX, e.clientY);
    if (el) { escolherTexto(el.dataset.slot); editarTextoNoCampo(el.dataset.slot); }
  }, true);
}

function editarTextoNoCampo(slot) {
  const campo = document.querySelector(`#campos [data-slot="${CSS.escape(slot)}"]`);
  if (!campo) return;
  mostrarPassoDe(campo); // o campo mora no passo Texto (muro.js)
  campo.scrollIntoView({ block: 'center', behavior: 'smooth' });
  campo.focus();
  campo.select?.();
}

function escolherTexto(slot) {
  if (slot !== estado.textoSel) estado.textoAnterior = estado.textoSel;
  estado.textoSel = slot;
  desenharTextoEscolhido();
}

function nomeDoSlot(slot) {
  const s = (estado.modelo?.slots || []).find((x) => x.slot === slot);
  if (/^titulo_\d+$/.test(slot)) return `Título ${slot.split('_')[1]}`;
  if (/^apoio_\d+$/.test(slot)) return `Apoio ${slot.split('_')[1]}`;
  return { headline: 'Título', destaque: 'Destaque', apoio: 'Apoio', texto: 'Texto', assinatura: 'Assinatura' }[slot] || s?.slot || slot;
}

function elementoDoTexto(slot) {
  const doc = $('palcoVivo').contentDocument;
  return slot ? doc?.querySelector(`[data-slot="${CSS.escape(slot)}"]`) : null;
}

function desenharTextoEscolhido() {
  const slot = estado.textoSel;
  const el = elementoDoTexto(slot);
  const barra = $('barraTexto');
  // mockup V2: a seção "Texto" fica logo depois do campo do texto escolhido, no formulário
  const fimDoCampo = slot && document.querySelector(`#campos [data-pesos-slot="${CSS.escape(slot)}"]`);
  if (el && fimDoCampo && fimDoCampo.nextElementSibling !== $('textoSel')) fimDoCampo.after($('textoSel'));
  else if (!el && $('textoSel').parentElement?.id === 'campos') document.querySelector('.ferramentas-card').prepend($('textoSel'));
  $('textoSel').classList.toggle('escondido', !el);
  barra.classList.toggle('escondido', !el);
  if (!el) return;
  const t = estado.tipografia?.[slot] || {};
  const st = el.ownerDocument.defaultView.getComputedStyle(el);
  const corpo = parseFloat(st.fontSize) || 48;
  const alinhado = t.alinhar || ({ left: 'esquerda', start: 'esquerda', center: 'centro', right: 'direita', end: 'direita' }[st.textAlign] || 'esquerda');
  // seção da coluna
  $('nomeTextoSel').textContent = `Texto: ${nomeDoSlot(slot)}`;
  for (const b of document.querySelectorAll('#textoSel [data-tipo-alinhar]')) b.classList.toggle('on', b.dataset.tipoAlinhar === alinhado);
  $('tipoEntrelinha').value = t.entrelinha ?? '';
  $('tipoEntrelinha').placeholder = (parseFloat(st.lineHeight) / corpo || 1.2).toFixed(2);
  $('tipoEspaco').value = t.espaco ?? '';
  $('tipoEspaco').placeholder = String(Math.round(((parseFloat(st.letterSpacing) || 0) / corpo) * 1000));
  $('tipoCaixaAlta').checked = t.caixaAlta ?? st.textTransform === 'uppercase';
  $('tipoEquilibrar').checked = !!t.equilibrar;
  $('btTipoPadrao').disabled = !Object.keys(t).filter((k) => k !== 'fundo' && k !== 'semFundo').length;
  desenharFundoDoTexto(slot, t.fundo || null);
  desenharEstilosDaMarca();
  desenharFontesDaMarca();
  const movel = el.closest('[data-movel]');
  $('posicaoTexto').classList.toggle('desligado', !movel);
  $('posicaoTexto').title = movel ? '' : 'Este texto é do bloco do modelo: a posição dele vem do modelo (use "posição do bloco").';
  // barra rápida embaixo do texto, na tela
  $('barraTextoNome').textContent = nomeDoSlot(slot);
  for (const b of barra.querySelectorAll('[data-acao]')) {
    const a = b.dataset.acao;
    b.classList.toggle('on', a === alinhado || (a === 'caixaAlta' && $('tipoCaixaAlta').checked) || (a === 'equilibrar' && !!t.equilibrar));
  }
  posicionarBarraTexto();
}

function posicionarBarraTexto() {
  const el = elementoDoTexto(estado.textoSel);
  const barra = $('barraTexto');
  if (!el || barra.classList.contains('escondido')) return;
  const f = $('palcoVivo');
  const k = f.getBoundingClientRect().width / f.offsetWidth;
  const r = el.getBoundingClientRect();
  const moldura = document.querySelector('.moldura');
  const alto = moldura.clientHeight;
  let topo = r.bottom * k + 8;
  // a barra mede o que mede (quebra linha na moldura estreita): meia largura de cada lado, nunca cortada
  const meia = barra.offsetWidth / 2 + 4;
  const altoDaBarra = barra.offsetHeight + 4;
  if (topo > alto - altoDaBarra) topo = Math.max(4, Math.min(r.top * k - altoDaBarra - 4, alto - altoDaBarra));
  barra.style.left = `${Math.max(meia, Math.min(moldura.clientWidth - meia, ((r.left + r.right) / 2) * k))}px`;
  barra.style.top = `${topo}px`;
}

/** Muda a tipografia do texto escolhido NESTE card e remonta a prévia (a medida do texto muda). */
function mudarTipografia(slot, muda) {
  if (!slot) return;
  estado.tipografia = JSON.parse(JSON.stringify(estado.tipografia || {}));
  const t = { ...(estado.tipografia[slot] || {}) };
  muda(t);
  for (const k of Object.keys(t)) if (t[k] === undefined || t[k] === null || t[k] === '') delete t[k];
  if (Object.keys(t).length) estado.tipografia[slot] = t; else delete estado.tipografia[slot];
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], tipografia: JSON.parse(JSON.stringify(estado.tipografia)) };
  agendarRascunho();
  desenharTextoEscolhido();
  clearTimeout(mudarTipografia.t);
  mudarTipografia.t = setTimeout(() => void montarVivo(), 200);
}

/** O valor que está valendo agora (o do card, ou o que a prévia mostra) — base do + e do −. */
function tipografiaAtual(slot) {
  const el = elementoDoTexto(slot);
  const t = estado.tipografia?.[slot] || {};
  const st = el ? el.ownerDocument.defaultView.getComputedStyle(el) : null;
  const corpo = st ? parseFloat(st.fontSize) || 48 : 48;
  return {
    corpo,
    entrelinha: t.entrelinha ?? (st ? Math.round((parseFloat(st.lineHeight) / corpo || 1.2) * 100) / 100 : 1.2),
    espaco: t.espaco ?? (st ? Math.round(((parseFloat(st.letterSpacing) || 0) / corpo) * 1000) : 0),
  };
}

/**
 * O retângulo do MODELO atrás do texto (22/10/2026, pedido dele: "tem modelos que já vêm com retângulo no
 * fundo do texto, gostaria de ter como ativar o retângulo e desativar ele na hora que eu quiser"). A forma é
 * a que o texto tem presa (`data-sobre`, do Figma) ou, sem isso, o menor retângulo atrás do centro do texto.
 * Desligar é esconder a camada só neste card (`camadas.ocultas`) — a mesma do olho da lista de camadas.
 */
function formaAtrasDoTexto(slot) {
  const el = elementoDoTexto(slot);
  if (!el) return null;
  const doc = el.ownerDocument;
  const presa = el.closest('[data-sobre]')?.dataset.sobre;
  if (presa && doc.querySelector(seletorNaPrevia(presa))) return presa;
  const r = el.getBoundingClientRect();
  const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  const A = (estado.modelo?.largura || 1080) * (estado.modelo?.altura || 1350);
  const sob = [...doc.querySelectorAll('body > .el-retangulo[data-elemento]')]
    .map((f) => ({ id: f.dataset.elemento, r: f.getBoundingClientRect() }))
    .filter(({ r: f }) => f.width && f.height && f.width * f.height < A * 0.5 && cx >= f.left && cx <= f.right && cy >= f.top && cy <= f.bottom
      // a forma tem que abraçar boa parte do texto (não um detalhe que passa por trás)
      && Math.min(f.right, r.right) - Math.max(f.left, r.left) >= r.width * 0.6)
    .sort((a, z) => a.r.width * a.r.height - z.r.width * z.r.height);
  return sob[0]?.id || null;
}
/**
 * O fundo que o MODELO dá ao texto (22/10/2026): a forma do Figma atrás dele (uma camada) ou o bloco de cor
 * do modelo HTML (o fundo CSS no próprio texto ou num bloco em volta — o "4 sinais" do carrossel 01).
 * { tipo: 'camada', id } | { tipo: 'css', nivel } , com `tirado` quando este card já tirou.
 */
function fundoDoModelo(slot) {
  const t = estado.tipografia?.[slot] || {};
  if (t.semFundo != null) return { tipo: 'css', nivel: Number(t.semFundo), tirado: true };
  const camada = formaAtrasDoTexto(slot);
  if (camada) return { tipo: 'camada', id: camada, tirado: (estado.camadas?.ocultas || []).includes(camada) };
  const el = elementoDoTexto(slot);
  if (!el) return null;
  const win = el.ownerDocument.defaultView;
  const A = (estado.modelo?.largura || 1080) * (estado.modelo?.altura || 1350);
  let no = el;
  for (let nivel = 0; no && no !== el.ownerDocument.body && nivel <= 4; nivel++, no = no.parentElement) {
    if (nivel === 0 && t.fundo) continue; // o fundo do próprio texto é o que ELE pôs
    const cs = win.getComputedStyle(no);
    const cor = /rgba\([^)]*,\s*0\)|transparent/.test(cs.backgroundColor) ? '' : cs.backgroundColor;
    const r = no.getBoundingClientRect();
    if ((cor || cs.backgroundImage !== 'none') && r.width * r.height < A * 0.5) return { tipo: 'css', nivel, tirado: false };
  }
  return null;
}

function mudarTamanhoDoTexto(slot, passo) {
  const campo = document.querySelector(`#campos [data-corpo="${CSS.escape(slot)}"]`);
  if (!campo) return recado('Este texto não tem tamanho por campo neste modelo.', 'atencao');
  const atual = Number(campo.value) || Math.round(tipografiaAtual(slot).corpo);
  campo.value = String(Math.max(20, Math.min(400, atual + passo)));
  campo.onchange?.();
  agendarRascunho();
  setTimeout(desenharTextoEscolhido, 300);
}

/**
 * Parte do texto selecionada no campo (com o foco nele): o A−/A+ da barra vira o do trecho (28/10/2026, "não
 * consigo só aumentar o tamanho do texto selecionado! só aumenta todo o texto" — a barra em cima do texto
 * só conhecia o texto inteiro). O campo todo selecionado (o ✎ e o duplo clique fazem isso) é o texto inteiro.
 */
function trechoSelecionadoNoCampo(slot) {
  const c = document.querySelector(`#campos [data-slot="${CSS.escape(slot)}"]`);
  if (!c || document.activeElement !== c || c.selectionStart === c.selectionEnd) return false;
  return !(c.selectionStart === 0 && c.selectionEnd === c.value.length);
}

// o clique na barra não tira o foco do campo: sem isso a seleção do trecho se perdia antes do A+
$('barraTexto').onmousedown = (e) => { if (e.target.closest('[data-acao]')) e.preventDefault(); };
$('barraTexto').onclick = (e) => {
  const a = e.target.closest('[data-acao]')?.dataset.acao;
  const slot = estado.textoSel;
  if (!a || !slot) return;
  const atual = tipografiaAtual(slot);
  const r2 = (v) => Math.round(v * 100) / 100;
  if ((a === 'menor' || a === 'maior') && trechoSelecionadoNoCampo(slot)) return tamanhoNoTrecho(slot, a === 'maior' ? 1 : -1);
  if (a === 'menor' || a === 'maior') return mudarTamanhoDoTexto(slot, a === 'maior' ? 4 : -4);
  if (a === 'editar') return editarTextoNoCampo(slot);
  mudarTipografia(slot, (t) => {
    if (['esquerda', 'centro', 'direita'].includes(a)) t.alinhar = a;
    if (a === 'linhaMenos') t.entrelinha = r2(Math.max(0.7, atual.entrelinha - 0.05));
    if (a === 'linhaMais') t.entrelinha = r2(Math.min(2.5, atual.entrelinha + 0.05));
    if (a === 'espacoMenos') t.espaco = Math.max(-100, atual.espaco - 10);
    if (a === 'espacoMais') t.espaco = Math.min(300, atual.espaco + 10);
    if (a === 'caixaAlta') t.caixaAlta = !$('tipoCaixaAlta').checked;
    if (a === 'equilibrar') t.equilibrar = t.equilibrar ? undefined : true;
  });
};
for (const b of document.querySelectorAll('#textoSel [data-tipo-alinhar]')) b.onclick = () => mudarTipografia(estado.textoSel, (t) => { t.alinhar = b.dataset.tipoAlinhar; });
$('tipoEntrelinha').onchange = () => mudarTipografia(estado.textoSel, (t) => { const v = $('tipoEntrelinha').value.trim(); t.entrelinha = v === '' ? undefined : Number(v); });
$('tipoEspaco').onchange = () => mudarTipografia(estado.textoSel, (t) => { const v = $('tipoEspaco').value.trim(); t.espaco = v === '' ? undefined : Number(v); });
$('tipoCaixaAlta').onchange = () => mudarTipografia(estado.textoSel, (t) => { t.caixaAlta = $('tipoCaixaAlta').checked; });
$('tipoEquilibrar').onchange = () => mudarTipografia(estado.textoSel, (t) => { t.equilibrar = $('tipoEquilibrar').checked || undefined; });
// "Padrão" volta a tipografia ao modelo, mas não tira o retângulo de fundo (ele tem a chave dele)
$('btTipoPadrao').onclick = () => mudarTipografia(estado.textoSel, (t) => { for (const k of Object.keys(t)) if (k !== 'fundo' && k !== 'semFundo') delete t[k]; });

/**
 * O retângulo atrás do texto (21/10/2026, pedido dele: "colocar os retângulos a qualquer momento de uma
 * caixa no fundo de texto, e eles serem editáveis com cor e tamanho"). Mora na tipografia do texto, no
 * card (`tipografia[slot].fundo`) — vai junto no "copiar estilo", nos estilos da marca e no envio. A cor:
 * a do modelo não existe aqui; a marca do cliente ou qualquer cor (como a 8.29).
 */
const FUNDO_PADRAO = { alfa: 100, margem: 16, raio: 0 };
function corInicialDoFundo() {
  const cores = estado.cliente?.tokens?.cores || {};
  for (const k of ['accent', 'primary', 'primaria', 'secondary']) if (/^#[0-9a-f]{3,8}$/i.test(String(cores[k] || ''))) return k;
  const k = Object.keys(cores).find((x) => /^#[0-9a-f]{3,8}$/i.test(String(cores[x])));
  return k || '#000000';
}
function mudarFundoDoTexto(muda) {
  mudarTipografia(estado.textoSel, (t) => {
    const f = { ...(t.fundo || {}) };
    muda(f);
    t.fundo = f.cor ? f : undefined;
  });
}
function desenharFundoDoTexto(slot, fundo) {
  // uma caixa só (22/10/2026): marcada quando há retângulo atrás — o do modelo ou o dele
  const doModelo = slot ? fundoDoModelo(slot) : null;
  $('tipoFundo').checked = !!fundo || !!(doModelo && !doModelo.tirado);
  $('origemFundo').textContent = fundo ? '' : doModelo && !doModelo.tirado ? '(do modelo)' : '';
  $('fundoTextoControles').classList.toggle('escondido', !fundo);
  const alvo = $('fundoTextoCor');
  alvo.innerHTML = '';
  if (!fundo) return;
  $('fundoMargem').value = fundo.margem ?? FUNDO_PADRAO.margem;
  $('fundoRaio').value = fundo.raio ?? FUNDO_PADRAO.raio;
  $('fundoAlfa').value = fundo.alfa ?? FUNDO_PADRAO.alfa;
  const rot = document.createElement('span');
  rot.textContent = 'Cor';
  alvo.appendChild(rot);
  for (const [k, v] of Object.entries(estado.cliente?.tokens?.cores || {}).filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(String(v)))) {
    const b = document.createElement('button');
    b.className = 'amostra' + (fundo.cor === k ? ' escolhida' : '');
    b.style.background = v;
    b.title = `${k} — ${v}`;
    b.onclick = () => mudarFundoDoTexto((f) => { f.cor = k; });
    alvo.appendChild(b);
  }
  const livre = document.createElement('input');
  livre.type = 'color';
  livre.className = 'amostra amostra-fixa' + (/^#/.test(fundo.cor || '') ? ' escolhida' : '');
  livre.title = 'Qualquer cor (fora da paleta do cliente)';
  livre.value = /^#[0-9a-f]{6}$/i.test(fundo.cor || '') ? fundo.cor : '#000000';
  livre.onchange = () => mudarFundoDoTexto((f) => { f.cor = livre.value.toLowerCase(); });
  alvo.appendChild(livre);
}
$('tipoFundo').onchange = () => {
  const slot = estado.textoSel;
  const doModelo = fundoDoModelo(slot);
  if ($('tipoFundo').checked) {
    // ligar: o do modelo volta, se este card tirou; sem retângulo no modelo, entra o dele
    if (doModelo?.tirado && doModelo.tipo === 'camada') {
      mudarCamadas((kk) => { kk.ocultas = (kk.ocultas || []).filter((x) => x !== doModelo.id); });
      setTimeout(() => desenharFundoDoTexto(slot, estado.tipografia?.[slot]?.fundo || null), 400);
      return recado('O retângulo do modelo voltou (só neste card).');
    }
    if (doModelo?.tirado) {
      mudarTipografia(slot, (t) => { delete t.semFundo; });
      return recado('O retângulo do modelo voltou (só neste card).');
    }
    mudarFundoDoTexto((f) => { Object.assign(f, FUNDO_PADRAO, { cor: corInicialDoFundo() }); });
    return;
  }
  // desligar: sai o que houver — o dele e o do modelo
  mudarTipografia(slot, (t) => {
    t.fundo = undefined;
    if (doModelo && !doModelo.tirado && doModelo.tipo === 'css') t.semFundo = doModelo.nivel;
  });
  if (doModelo && !doModelo.tirado && doModelo.tipo === 'camada') mudarCamadas((kk) => { kk.ocultas = [...new Set([...(kk.ocultas || []), doModelo.id])]; });
  if (doModelo && !doModelo.tirado) recado('Retângulo do modelo tirado deste card. A cor do texto pode precisar de ajuste; marcar de novo traz de volta.');
};
for (const [id, chave, max] of [['fundoMargem', 'margem', 200], ['fundoRaio', 'raio', 200], ['fundoAlfa', 'alfa', 100]]) {
  $(id).addEventListener('change', () => {
    const v = Number(String($(id).value).replace(',', '.'));
    mudarFundoDoTexto((f) => { f[chave] = Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : FUNDO_PADRAO[chave]; });
  });
}
/**
 * Centralizar e alinhar a CAIXA do texto na arte (Story 8.8 — o painel Align do DesignCraft): à área
 * segura (o quadrado da grade do perfil), com a margem de 6% da largura nas bordas. Só para os
 * textos que se movem (os do editor/Figma); o texto do bloco dos modelos antigos tem a posição dele.
 */
function areaSeguraDaArte() {
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1350;
  const q = Math.min(L, A);
  const m = Math.round(L * 0.06);
  return { L, A, esq: m, dir: L - m, topo: (A - q) / 2 + m, base: (A + q) / 2 - m, cx: L / 2, cy: A / 2 };
}

function moverTextoPara(slot, dxMais, dyMais) {
  const d = estado.desloc?.[slot] || { dx: 0, dy: 0 };
  const dx = Math.round((d.dx || 0) + dxMais);
  const dy = Math.round((d.dy || 0) + dyMais);
  if (dx || dy) estado.desloc[slot] = { dx, dy }; else delete estado.desloc[slot];
  $('palcoVivo').contentWindow?.postMessage({ tipo: 'desloc', slot, dx, dy }, '*');
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], desloc: JSON.parse(JSON.stringify(estado.desloc)) };
  agendarRascunho();
}

function alinharTextoNaArte(slot, onde) {
  // a caixa que se move é a de fora (o texto preso numa forma fica num bloco dentro dela)
  const el = elementoDoTexto(slot)?.closest('[data-movel]');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const a = areaSeguraDaArte();
  const dx = { esquerda: a.esq - r.left, direita: a.dir - r.right, centroX: a.cx - (r.left + r.right) / 2 }[onde] || 0;
  const dy = { topo: a.topo - r.top, base: a.base - r.bottom, centroY: a.cy - (r.top + r.bottom) / 2 }[onde] || 0;
  moverTextoPara(el.dataset.movel, dx, dy);
  setTimeout(posicionarBarraTexto, 50);
  recado(onde.startsWith('centro') ? 'Texto centralizado na arte.' : 'Texto alinhado na área segura.');
}

/** Os textos que se movem, com o mesmo espaço entre eles na vertical (o primeiro e o último ficam). */
function distribuirTextos() {
  const doc = $('palcoVivo').contentDocument;
  const els = [...(doc?.querySelectorAll('[data-movel]') || [])].filter((el) => el.getBoundingClientRect().height > 0 && el.textContent.trim());
  if (els.length < 3) return recado('Distribuir precisa de 3 textos ou mais neste card.', 'atencao');
  const caixas = els.map((el) => ({ el, r: el.getBoundingClientRect() })).sort((a, z) => a.r.top - z.r.top);
  const total = caixas.reduce((s2, c) => s2 + c.r.height, 0);
  const vao = (caixas[caixas.length - 1].r.bottom - caixas[0].r.top - total) / (caixas.length - 1);
  let y = caixas[0].r.top;
  for (const c of caixas) {
    moverTextoPara(c.el.dataset.movel, 0, y - c.r.top);
    y += c.r.height + vao;
  }
  recado(`${caixas.length} textos com ${Math.round(vao)} px entre eles.`);
}
for (const b of document.querySelectorAll('#posicaoTexto [data-pos]')) b.onclick = () => alinharTextoNaArte(estado.textoSel, b.dataset.pos);
$('btDistribuir').onclick = () => distribuirTextos();

// escolher pelo formulário também: clicar no campo do texto escolhe o texto na prévia
document.querySelector('.controles').addEventListener('focusin', (e) => {
  const slot = e.target.closest?.('#campos [data-slot]')?.dataset.slot;
  if (slot && slot !== estado.textoSel && elementoDoTexto(slot)) escolherTexto(slot);
});
addEventListener('resize', () => posicionarBarraTexto());
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && estado.camadasMais.size && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && !algoPorCima()) { limparGrupo(); return; }
  if (e.key === 'Escape' && estado.textoSel && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && !algoPorCima()) escolherTexto(null);
});

// ------------------------------------------------------------- conferência antes de enviar (Story 8.10)

/**
 * A conferência da peça antes de subir (15/10/2026, Story 8.10 — o Preflight do DesignCraft): o que
 * sai errado no Drive, card por card, com o clique que leva ao card. Erro para o envio; aviso só
 * avisa. Mede nos documentos de verdade (a miniatura de cada card, ou a prévia na capa).
 *   erro: texto sobrando · foto que vai ficar borrada (ampliada 1,5× ou mais) · fonte que não carregou
 *   aviso: card sem texto · card sem foto (usa a da tela) · foto ampliada além do tamanho dela ·
 *          cor de efeito ou degradê fora da paleta da marca
 */
function documentosDosCards() {
  if (!eCarrosselAberto()) return [{ i: 0, doc: $('palcoVivo').contentDocument, foto: estado.fotoMedidas, q: estado, ativo: true }];
  return estado.quadros.map((q, i) => {
    const m = minis.get(q.cardId);
    const ativo = i === estado.quadroAtivo;
    return { i, doc: ativo ? $('palcoVivo').contentDocument : m?.iframe.contentDocument, foto: ativo ? estado.fotoMedidas : m?.foto, q: ativo ? { ...q, ...estado, valores: valoresDaTela() } : q, ativo, sobra: m?.sobra };
  });
}

/** As cores da marca + preto e branco: a regra mora no núcleo (`conferencia.hexDaPaleta`, 9.3b). */
function hexDaPaleta() {
  return conferencia.hexDaPaleta(estado.cliente?.tokens?.cores || {});
}

function fontesQueFaltam(doc) {
  if (!doc?.fonts) return [];
  const genericas = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|blinkmacsystemfont|inherit|initial)$/i;
  const faltam = new Set();
  for (const el of slotsDaPrevia(doc)) {
    if (!el.textContent.trim()) continue;
    const fam = (doc.defaultView.getComputedStyle(el).fontFamily.split(',')[0] || '').trim().replace(/^["']|["']$/g, '');
    if (!fam || genericas.test(fam)) continue;
    try { if (!doc.fonts.check(`48px "${fam}"`)) faltam.add(fam); } catch { /* fonte com nome estranho: não dá para conferir */ }
  }
  return [...faltam];
}

/**
 * Desde a 9.3b (20/10/2026) as regras moram no núcleo (`conferirEstado`, src/core/conferencia.js, a
 * mesma do lote): aqui fica SÓ o que mede o documento — o texto que sobra e a fonte que não carregou —
 * passado como `doDom`. Mesma lista de antes, item por item e na mesma ordem (test/conferencia.test.js).
 * O índice do card volta ao `i` (0-based) que a folha e o "ir ao card" usam.
 */
async function conferirPeca() {
  if (eCarrosselAberto()) { guardarQuadroAtual(); await refazerMiniaturas(); await new Promise((r) => setTimeout(r, 400)); }
  const carrossel = eCarrosselAberto();
  const docs = documentosDosCards();
  const doDom = docs.map((c) => ({
    sobra: carrossel && !c.ativo ? !!c.sobra : textosQueSobram(c.doc, ultimoAjusteDaPrevia).length > 0,
    fontes: fontesQueFaltam(c.doc),
  }));
  const lista = conferencia.conferirEstado({
    estado: carrossel ? { quadros: docs.map((c) => c.q || {}) } : docs[0]?.q || {},
    // o carrossel da conferência é o ABERTO (com cards), não só o tipo do modelo — como a 8.10
    modelo: { ...(estado.modelo || {}), tipo: carrossel ? 'carrossel' : 'capa' },
    medidasDasFotos: docs.map((c) => c.foto || null),
    paleta: estado.cliente?.tokens?.cores || {},
    doDom,
  });
  return lista.map(({ gravidade, card, texto }) => ({ gravidade, i: (card || 1) - 1, texto }));
}

function abrirConferencia(lista, { paraEnviar = false } = {}) {
  const folha = $('folhaConferencia');
  const corpo = folha.querySelector('.itens-conf');
  corpo.innerHTML = '';
  const erros = lista.filter((p) => p.gravidade === 'erro').length;
  folha.querySelector('.titulo').textContent = lista.length ? `Conferência: ${erros} erro(s), ${lista.length - erros} aviso(s)` : 'Conferência: nada errado';
  if (!lista.length) corpo.innerHTML = '<div class="conf-item conf-ok"><b>✓</b><span>Texto, fotos, fontes e cores conferidos. Pode enviar.</span></div>';
  for (const p of lista) {
    const item = document.createElement('div');
    item.className = `conf-item conf-${p.gravidade}`;
    item.innerHTML = `<b>${p.gravidade === 'erro' ? '✕' : '!'}</b><span></span>`;
    item.querySelector('span').textContent = p.texto;
    if (eCarrosselAberto()) {
      const ir = document.createElement('button');
      ir.textContent = 'ir ao card →';
      ir.onclick = () => { fecharConferencia(); abrirCard(p.i); };
      item.append(ir);
    }
    corpo.append(item);
  }
  const chave = lista.filter((p) => p.gravidade === 'erro').map((p) => p.texto).join(' | ');
  const assim = folha.querySelector('[data-r="enviar"]');
  assim.classList.toggle('escondido', !paraEnviar || !erros);
  assim.onclick = () => { estado.conferenciaAceita = chave; fecharConferencia(); void enviar(); };
  folha.classList.remove('escondido');
}
function fecharConferencia() { $('folhaConferencia').classList.add('escondido'); }
$('folhaConferencia').querySelector('[data-r="fechar"]').onclick = () => fecharConferencia();
$('btConferir').onclick = async () => abrirConferencia(await conferirPeca());

// ------------------------------------------------------------- ver limpo, revisão e PDF (Story 8.10)

/** W = ver limpo (DesignCraft): a peça como vai sair, sem área segura, "+", guias, barra nem ◀ ▶. */
function aplicarVerLimpo() {
  document.body.classList.toggle('ver-limpo', !!estado.verLimpo);
  $('btVerLimpo').classList.toggle('principal', !!estado.verLimpo);
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.head) return;
  let st = doc.getElementById('bielVerLimpo');
  if (!estado.verLimpo) { st?.remove(); return; }
  if (!st) { st = doc.createElement('style'); st.id = 'bielVerLimpo'; doc.body.append(st); }
  st.textContent = '[data-biel-sobra], [data-biel-guia] { display: none !important; } [data-movel], [data-arrastavel] { outline: none !important; }';
}
function trocarVerLimpo() { estado.verLimpo = !estado.verLimpo; aplicarVerLimpo(); recado(estado.verLimpo ? 'Ver limpo: a peça como vai sair (W volta).' : 'Guias de volta.'); }
$('btVerLimpo').onclick = () => trocarVerLimpo();

/** Revisão em tela cheia (o Lights Out do LightCraft): card grande sobre fundo neutro, ◀ ▶, Esc sai. */
let revisaoEm = 0;
function abrirRevisao(i = estado.quadros.length ? estado.quadroAtivo : 0) {
  const caixa = $('revisao');
  const n = eCarrosselAberto() ? estado.quadros.length : 1;
  revisaoEm = Math.max(0, Math.min(n - 1, i));
  if (eCarrosselAberto()) guardarQuadroAtual();
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1350;
  const html = eCarrosselAberto() ? (revisaoEm === estado.quadroAtivo ? $('palcoVivo').srcdoc : minis.get(estado.quadros[revisaoEm]?.cardId)?.html) : $('palcoVivo').srcdoc;
  caixa.classList.remove('escondido');
  const k = Math.min((innerWidth - 160) / L, (innerHeight - 110) / A);
  const tela = caixa.querySelector('.tela');
  tela.style.cssText = `width:${Math.round(L * k)}px;height:${Math.round(A * k)}px`;
  const f = caixa.querySelector('iframe');
  f.style.cssText = `width:${L}px;height:${A}px;transform:scale(${k});transform-origin:top left;border:0;pointer-events:none`;
  f.srcdoc = html || '';
  caixa.querySelector('.rot').textContent = `${estado.cliente?.nome || ''} · ${estado.modelo?.nome?.split('—')[0].trim() || ''}${n > 1 ? ` · card ${revisaoEm + 1} de ${n}` : ''}`;
  caixa.querySelector('[data-r="antes"]').disabled = revisaoEm <= 0;
  caixa.querySelector('[data-r="depois"]').disabled = revisaoEm >= n - 1;
}
function fecharRevisao() { $('revisao').classList.add('escondido'); $('revisao').querySelector('iframe').srcdoc = ''; }
$('btRevisao').onclick = () => abrirRevisao();
$('revisao').querySelector('[data-r="antes"]').onclick = () => abrirRevisao(revisaoEm - 1);
$('revisao').querySelector('[data-r="depois"]').onclick = () => abrirRevisao(revisaoEm + 1);
$('revisao').querySelector('[data-r="fechar"]').onclick = () => fecharRevisao();
addEventListener('keydown', (e) => {
  const naRevisao = !$('revisao').classList.contains('escondido');
  if (naRevisao) {
    if (e.key === 'Escape') fecharRevisao();
    if (e.key === 'ArrowLeft') abrirRevisao(revisaoEm - 1);
    if (e.key === 'ArrowRight') abrirRevisao(revisaoEm + 1);
    return;
  }
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  if (e.key === 'w' || e.key === 'W') { e.preventDefault(); trocarVerLimpo(); }
  if (e.key === 'f' || e.key === 'F') { e.preventDefault(); abrirRevisao(); }
});

/** PDF para aprovação: gera o que está na tela (como o Enviar) e junta os PNGs num PDF. */
async function pdfParaAprovacao() {
  if (estado.gerando || estado.enviando) return;
  atividade('Gerando os cards para o PDF…');
  try {
    const feito = await gerar({ doEnvio: true });
    if (!feito) return recado('Não gerou — o PDF não foi feito.', 'ruim');
    atividade('Montando o PDF…');
    const r = await tentar(() => window.gerador.pdfAprovacao({ arquivos: estado.arquivosDaPeca || [estado.arquivo], largura: estado.modelo?.largura, altura: estado.modelo?.altura, nome: estado.demanda?.nome || `${estado.cliente?.nome || 'peça'}` }), 'montar o PDF');
    if (!r) return;
    estado.ultimoPdf = r.arquivo;
    recado(`PDF para aprovar: ${r.paginas} página(s). Está na pasta da peça.`, 'bom');
    void window.gerador.abrirArquivo?.(r.arquivo);
  } finally {
    atividade(null);
  }
}
$('btPdf').onclick = () => void pdfParaAprovacao();

/** Um só lugar de progresso (LightCraft, background-tasks): aparece depois de 0,5 s, some no fim. */
let atividadeT = null;
function atividade(texto) {
  clearTimeout(atividadeT);
  const a = $('atividade');
  if (!texto) { a.classList.add('escondido'); return; }
  a.querySelector('span').textContent = texto;
  atividadeT = setTimeout(() => a.classList.remove('escondido'), 500);
}

// ------------------------------------------------------------- campo numérico (Story 8.9)

/**
 * Campo de número como no PhotoCraft/LightCraft (15/10/2026, Story 8.9): ↑ ↓ andam um passo (Shift:
 * 10 passos), aceita conta ("+40", "-10", "1080/2", "(30+15)*2"), duplo clique volta ao padrão
 * (vazio), e arrastar o RÓTULO para os lados muda o valor (Shift: 10×; ⌥: fino). Vale para todo
 * `input[data-num]`; o valor só é gravado no fim (change), como hoje.
 */
const CAMPO_NUM = 'input[data-num]';
function numeroDoCampo(i) {
  const v = Number(String(i.value || i.placeholder || '').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
}
function limitarCampo(i, v) {
  const min = i.dataset.min !== undefined ? Number(i.dataset.min) : -Infinity;
  const max = i.dataset.max !== undefined ? Number(i.dataset.max) : Infinity;
  const passo = Number(i.dataset.passo) || 1;
  const casas = (String(passo).split('.')[1] || '').length;
  return Number(Math.max(min, Math.min(max, v)).toFixed(casas));
}
function contaDoCampo(texto, anterior) {
  const t = String(texto).trim().replace(/−/g, '-').replace(/,/g, '.');
  if (/^[+-]\s*\d/.test(t) && Number.isFinite(anterior) && !/[*/()]/.test(t)) return anterior + Number(t.replace(/\s+/g, ''));
  if (/^[\d.\s+\-*/()]+$/.test(t) && /[+\-*/]/.test(t.slice(1))) {
    try { const v = Function(`"use strict"; return (${t});`)(); if (Number.isFinite(v)) return v; } catch { /* não é conta */ }
  }
  return null;
}
document.addEventListener('focusin', (e) => { const i = e.target.closest?.(CAMPO_NUM); if (i) i.dataset.anterior = String(numeroDoCampo(i)); });
document.addEventListener('change', (e) => {
  const i = e.target.closest?.(CAMPO_NUM);
  if (!i || i.value.trim() === '') return;
  const v = contaDoCampo(i.value, Number(i.dataset.anterior));
  if (v !== null) i.value = String(limitarCampo(i, v));
  i.dataset.anterior = String(numeroDoCampo(i));
}, true);
document.addEventListener('keydown', (e) => {
  const i = e.target.closest?.(CAMPO_NUM);
  if (!i || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const passo = (Number(i.dataset.passo) || 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
  i.value = String(limitarCampo(i, numeroDoCampo(i) + passo));
  i.dispatchEvent(new Event('change', { bubbles: true }));
});
document.addEventListener('dblclick', (e) => {
  const i = e.target.closest?.(CAMPO_NUM);
  if (!i) return;
  i.value = '';
  i.dispatchEvent(new Event('change', { bubbles: true }));
});
document.addEventListener('pointerdown', (e) => {
  const rotulo = e.target.closest?.('label');
  const i = rotulo?.querySelector(':scope > input[data-num]');
  if (!i || e.target === i) return;
  e.preventDefault();
  const x0 = e.clientX;
  const v0 = numeroDoCampo(i);
  const passo = Number(i.dataset.passo) || 1;
  let mexeu = false;
  const mover = (ev) => {
    const px = ev.clientX - x0;
    if (!mexeu && Math.abs(px) < 3) return;
    mexeu = true;
    const k = ev.shiftKey ? 10 : ev.altKey ? 0.25 : 1;
    i.value = String(limitarCampo(i, v0 + Math.round(px / 3) * passo * k));
  };
  const soltar = () => {
    removeEventListener('pointermove', mover);
    removeEventListener('pointerup', soltar);
    if (mexeu) i.dispatchEvent(new Event('change', { bubbles: true }));
  };
  addEventListener('pointermove', mover);
  addEventListener('pointerup', soltar);
});

// ------------------------------------------------------------- levar estilo para outros cards (Story 8.9)

/**
 * Copiar o estilo de um card e colar em outros, escolhendo o que vai (15/10/2026, Story 8.9 — o
 * Copy/Paste Settings com grupos e o Auto Sync do LightCraft). O texto nunca vai junto.
 */
const GRUPOS_DE_ESTILO = {
  texto: ['corpos', 'pesos', 'fontes', 'tipografia'],
  posicao: ['desloc', 'ordem', 'posicaoBloco'],
  cores: ['cores', 'coresElementos'],
  camadas: ['camadas', 'elementosDoCard'],
};
let estiloCopiado = null;
const cardsAlvo = new Set();

function estiloDoCardAberto() {
  guardarQuadroAtual();
  const q = estado.quadros[estado.quadroAtivo] || {};
  return JSON.parse(JSON.stringify(Object.fromEntries(Object.values(GRUPOS_DE_ESTILO).flat().map((c) => [c, q[c] ?? null]))));
}

function gruposMarcados() {
  return [...document.querySelectorAll('#levarEstilo [data-grupo]')].filter((c) => c.checked).map((c) => c.dataset.grupo);
}

function copiarEstilo() {
  if (!eCarrosselAberto()) return;
  estiloCopiado = { de: estado.quadroAtivo, dados: estiloDoCardAberto() };
  cardsAlvo.clear();
  estado.quadros.forEach((_, i) => { if (i !== estado.quadroAtivo) cardsAlvo.add(i); });
  desenharLevarEstilo();
  recado(`Estilo do card ${estado.quadroAtivo + 1} copiado: marque os cards e clique em Colar.`);
}

function colarEstilo() {
  if (!estiloCopiado || !cardsAlvo.size) return;
  guardarQuadroAtual();
  const campos = gruposMarcados().flatMap((g) => GRUPOS_DE_ESTILO[g]);
  if (!campos.length) return recado('Marque o que vai: fonte, posição, cores ou camadas.', 'atencao');
  for (const i of cardsAlvo) {
    const q = estado.quadros[i];
    if (!q) continue;
    const novo = { ...q };
    for (const c of campos) {
      const v = estiloCopiado.dados[c];
      if (v === null || v === undefined) delete novo[c];
      else novo[c] = JSON.parse(JSON.stringify(v));
    }
    estado.quadros[i] = novo;
  }
  for (const q of estado.quadros) { const m = minis.get(q.cardId); if (m) m.chave = null; }
  const n = cardsAlvo.size;
  const lista = listaDeCards([...cardsAlvo].map((i) => i + 1).sort((a, z) => a - z));
  mostrarQuadro(estado.quadroAtivo);
  agendarRascunho();
  recado(`Estilo colado em ${n === 1 ? 'card' : 'cards'} ${lista}.`);
}

function desenharLevarEstilo() {
  const caixa = $('levarEstilo');
  const ligado = eCarrosselAberto() && estado.quadros.length > 1;
  caixa.classList.toggle('escondido', !ligado);
  if (!ligado) { $('barraSincronia').classList.add('escondido'); return; }
  const alvo = $('cardsAlvo');
  alvo.innerHTML = '';
  if (estiloCopiado) {
    const rot = document.createElement('span');
    rot.className = 'dica';
    rot.textContent = `do card ${estiloCopiado.de + 1} para:`;
    alvo.append(rot);
    estado.quadros.forEach((_, i) => {
      const b = document.createElement('button');
      b.textContent = String(i + 1);
      b.dataset.card = String(i + 1);
      b.className = cardsAlvo.has(i) ? 'on' : '';
      b.onclick = () => { if (cardsAlvo.has(i)) cardsAlvo.delete(i); else cardsAlvo.add(i); desenharLevarEstilo(); };
      alvo.append(b);
    });
  }
  $('btColarEstilo').disabled = !estiloCopiado || !cardsAlvo.size;
  $('btColarEstilo').textContent = estiloCopiado && cardsAlvo.size ? `Colar nos cards ${listaDeCards([...cardsAlvo].map((i) => i + 1).sort((a, z) => a - z))}` : 'Colar';
  $('chkSincronia').checked = !!estado.sincronia;
  $('barraSincronia').classList.toggle('escondido', !estado.sincronia);
  desenharReceitas();
}
$('btCopiarEstilo').onclick = () => copiarEstilo();
$('btColarEstilo').onclick = () => colarEstilo();
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido') || document.querySelector('.editor-modelo')) return;
  if (e.code === 'KeyC') { e.preventDefault(); copiarEstilo(); }
  if (e.code === 'KeyV') { e.preventDefault(); colarEstilo(); }
});

/**
 * Sincronia (o Auto Sync do LightCraft): com ela ligada, cada mudança de ESTILO no card aberto vai
 * para os outros cards — só a chave que mudou (o tamanho do título, a cor de uma forma), nunca o
 * texto nem o que o card já tinha nas outras chaves.
 */
let estiloAntes = null;
function lembrarEstiloParaSincronia() {
  estiloAntes = eCarrosselAberto() ? estiloDoCardAberto() : null;
}
function sincronizarEstilo() {
  if (!estado.sincronia || !eCarrosselAberto() || !estiloAntes) return;
  const agora = estiloDoCardAberto();
  const mudou = [];
  for (const campo of Object.values(GRUPOS_DE_ESTILO).flat()) {
    const a = estiloAntes[campo];
    const b = agora[campo];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const ehMapa = (v) => v && typeof v === 'object' && !Array.isArray(v);
    if (ehMapa(a) || ehMapa(b)) {
      for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
        if (JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) mudou.push([campo, k, b?.[k]]);
      }
    } else mudou.push([campo, null, b]);
  }
  estiloAntes = agora;
  if (!mudou.length) return;
  estado.quadros.forEach((q, i) => {
    if (i === estado.quadroAtivo) return;
    const novo = { ...q };
    for (const [campo, k, v] of mudou) {
      if (k === null) { if (v === null || v === undefined) delete novo[campo]; else novo[campo] = JSON.parse(JSON.stringify(v)); continue; }
      const mapa = { ...(novo[campo] || {}) };
      if (v === undefined) delete mapa[k]; else mapa[k] = JSON.parse(JSON.stringify(v));
      novo[campo] = mapa;
    }
    estado.quadros[i] = novo;
  });
  for (const q of estado.quadros) { const m = minis.get(q.cardId); if (m && q !== estado.quadros[estado.quadroAtivo]) m.chave = null; }
}
$('chkSincronia').onchange = () => { estado.sincronia = $('chkSincronia').checked; lembrarEstiloParaSincronia(); desenharLevarEstilo(); recado(estado.sincronia ? 'Sincronia ligada: o estilo deste card vai para todos.' : 'Sincronia desligada.'); };
$('desligarSincronia').onclick = (e) => { e.preventDefault(); estado.sincronia = false; desenharLevarEstilo(); };

// ------------------------------------------------------------- degradê do card (Story 8.6)

/**
 * Um degradê por cima da foto e por baixo do texto, só neste card (14/10/2026, Story 8.6 — o
 * "gradiente ao vivo" do PhotoCraft): o jeito de o texto ler bem numa foto clara sem mexer no
 * modelo. É um retângulo com degradê do editor (Story 4.1), que o motor põe logo acima da foto;
 * aparece no painel de camadas como "Degradê do card", com opacidade, modo e ordem.
 */
const DEGRADE_PADRAO = { id: 'el-carddegrade', tipo: 'retangulo', fundo: { tipo: 'degrade', angulo: 180, paradas: [{ cor: '#000000', alfa: 0, pos: 40 }, { cor: '#000000', alfa: 85, pos: 100 }] } };

function mudarElementosDoCard(muda) {
  estado.elementosDoCard = JSON.parse(JSON.stringify(estado.elementosDoCard || []));
  muda(estado.elementosDoCard);
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], elementosDoCard: JSON.parse(JSON.stringify(estado.elementosDoCard)) };
  agendarRascunho();
  clearTimeout(mudarElementosDoCard.t);
  mudarElementosDoCard.t = setTimeout(() => void montarVivo(), 250);
}

function desenharBotaoDegrade() {
  const tem = (estado.elementosDoCard || []).some((e) => e.id === 'el-carddegrade');
  $('btMaisDegrade').classList.toggle('escondido', tem || !estado.modelo);
}
$('btMaisDegrade').onclick = () => {
  mudarElementosDoCard((l) => { if (!l.some((e) => e.id === 'el-carddegrade')) l.push(JSON.parse(JSON.stringify(DEGRADE_PADRAO))); });
  estado.camadaSel = 'el-carddegrade';
  desenharBotaoDegrade();
  recado('Degradê posto sobre a foto deste card: ajuste na coluna da direita.');
};

function desenharEditorDoDegrade() {
  const caixa = $('efeitosSel');
  const d = (estado.elementosDoCard || []).find((e) => e.id === 'el-carddegrade');
  if (!d) return;
  const [p1, p2] = d.fundo.paradas;
  const bloco = document.createElement('div');
  bloco.className = 'ef';
  bloco.dataset.efeito = 'degrade';
  bloco.innerHTML = `<label>Degradê</label><div class="params">
    <label>direção (°)<input type="text" inputmode="decimal" data-num data-passo="15" data-campo="angulo" /></label>
    <label>cor<input type="color" data-campo="cor" /></label>
    <label>força %<input type="text" inputmode="decimal" data-num data-passo="5" data-min="0" data-max="100" data-campo="forca" /></label>
    <label>começa em %<input type="text" inputmode="decimal" data-num data-passo="5" data-min="0" data-max="100" data-campo="inicio" /></label>
    <label>cheio em %<input type="text" inputmode="decimal" data-num data-passo="5" data-min="0" data-max="100" data-campo="fim" /></label>
    <label>&nbsp;<button data-campo="tirar" style="font-size:11px;padding:3px">Tirar</button></label></div>
    <div class="dica">180° = escurece para baixo · 0° = para cima · 90° = para a direita</div>`;
  const campo = (c) => bloco.querySelector(`[data-campo="${c}"]`);
  campo('angulo').value = d.fundo.angulo;
  campo('cor').value = /^#[0-9a-f]{6}$/i.test(p2.cor) ? p2.cor : '#000000';
  campo('forca').value = p2.alfa;
  campo('inicio').value = p1.pos;
  campo('fim').value = p2.pos;
  const salvar = () => mudarElementosDoCard((l) => {
    const e = l.find((x) => x.id === 'el-carddegrade');
    if (!e) return;
    const cor = campo('cor').value;
    const num = (c, min, max, padrao) => { const n = Number(campo(c).value); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao; };
    e.fundo = { tipo: 'degrade', angulo: num('angulo', -360, 360, 180), paradas: [{ cor, alfa: 0, pos: num('inicio', 0, 100, 40) }, { cor, alfa: num('forca', 0, 100, 85), pos: num('fim', 0, 100, 100) }] };
  });
  for (const c of ['angulo', 'cor', 'forca', 'inicio', 'fim']) campo(c).onchange = salvar;
  campo('tirar').onclick = () => { mudarElementosDoCard((l) => { const i = l.findIndex((x) => x.id === 'el-carddegrade'); if (i >= 0) l.splice(i, 1); }); mudarCamadas((kk) => { for (const k of ['opacidade', 'modo', 'efeitos']) if (kk[k]) delete kk[k]['el-carddegrade']; if (kk.ordem) kk.ordem = kk.ordem.filter((x) => x !== 'el-carddegrade'); }); desenharBotaoDegrade(); };
  caixa.prepend(bloco);
}

// ------------------------------------------------------------- variantes do card (Story 8.6)

/**
 * Variantes do card (14/10/2026, Story 8.6 — as Layer Comps do PhotoCraft): guardar "foto à
 * esquerda" e "foto à direita", "com selo" e "sem selo", e trocar num clique. A variante guarda o
 * que é DESENHO do card (foto, corte, cores, camadas, degradê, posição dos textos, tamanhos); o
 * texto fica como está. Variante de outro modelo aparece apagada: os ids de camada são do modelo.
 */
const CAMPOS_DA_VARIANTE = ['foto', 'enquadramento', 'fotosExtras', 'cores', 'coresElementos', 'camadas', 'elementosDoCard', 'tipografia', 'desloc', 'corpos', 'pesos', 'fontes', 'soTexto', 'ordem', 'posicaoBloco'];

function dadosDaVariante() {
  if (estado.quadros.length) guardarQuadroAtual();
  const fonte = estado.quadros.length ? estado.quadros[estado.quadroAtivo] : estado;
  return JSON.parse(JSON.stringify(Object.fromEntries(CAMPOS_DA_VARIANTE.map((c) => [c, fonte[c] ?? null]))));
}

function mudarVariantes(muda) {
  estado.variantes = JSON.parse(JSON.stringify(estado.variantes || []));
  muda(estado.variantes);
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], variantes: JSON.parse(JSON.stringify(estado.variantes)) };
  agendarRascunho();
  desenharVariantes();
}

function aplicarVariante(v) {
  if (v.modelo !== estado.modelo?.codigo) return recado('Esta variante é de outro modelo: as camadas dele são outras.', 'atencao');
  const dados = JSON.parse(JSON.stringify(v.dados));
  if (estado.quadros.length) {
    guardarQuadroAtual();
    estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], ...dados };
    mostrarQuadro(estado.quadroAtivo);
  } else {
    Object.assign(estado, dados);
    desenharCores();
    desenharChaveSoTexto();
    desenharEnquadramento({ enviar: false });
    void montarVivo();
  }
  agendarRascunho();
  recado(`Variante "${v.nome}" aplicada.`);
}

function desenharVariantes() {
  const caixa = $('variantesCard');
  if (!caixa) return;
  caixa.innerHTML = '';
  if (!estado.modelo) return;
  const rot = document.createElement('span');
  rot.className = 'rot';
  rot.textContent = 'Variantes:';
  caixa.append(rot);
  const agora = JSON.stringify(dadosDaVariante());
  (estado.variantes || []).forEach((v, i) => {
    const chip = document.createElement('span');
    chip.className = 'var' + (v.modelo !== estado.modelo.codigo ? ' outro' : JSON.stringify(v.dados) === agora ? ' atual' : '');
    chip.dataset.variante = String(i);
    chip.title = 'Clique para aplicar · duplo clique para renomear';
    chip.innerHTML = '<span class="n"></span><button title="Atualizar com o que está na tela">↻</button><button title="Apagar esta variante">✕</button>';
    chip.querySelector('.n').textContent = v.nome;
    chip.onclick = (e) => { if (!e.target.closest('button') && !e.target.closest('input')) aplicarVariante(v); };
    chip.ondblclick = () => {
      const inp = document.createElement('input');
      inp.value = v.nome;
      chip.querySelector('.n').replaceWith(inp);
      inp.focus();
      inp.select();
      const fim = () => mudarVariantes((l) => { l[i].nome = inp.value.trim() || v.nome; });
      inp.onkeydown = (e) => { if (e.key === 'Enter') fim(); if (e.key === 'Escape') desenharVariantes(); };
      inp.onblur = fim;
    };
    const [atualizar, apagar] = chip.querySelectorAll('button');
    atualizar.onclick = () => mudarVariantes((l) => { l[i] = { ...l[i], modelo: estado.modelo.codigo, dados: dadosDaVariante() }; });
    apagar.onclick = () => mudarVariantes((l) => l.splice(i, 1));
    caixa.append(chip);
  });
  const mais = document.createElement('button');
  mais.className = 'guardar';
  mais.textContent = '+ guardar esta';
  mais.title = 'Guarda o desenho deste card (foto, corte, cores, camadas, degradê, posição dos textos) como variante';
  mais.onclick = () => mudarVariantes((l) => l.push({ nome: `Variante ${l.length + 1}`, modelo: estado.modelo.codigo, dados: dadosDaVariante() }));
  caixa.append(mais);
}

$('btRefazer').onclick = () => void refazer();
$('btDesfazerLat').onclick = () => void desfazer();
$('btGuardarVersao').onclick = () => {
  const campo = $('nomeVersao');
  guardarVersao(campo.value);
  campo.value = '';
};
$('nomeVersao').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('btGuardarVersao').click(); } };
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.key.toLowerCase() !== 's' || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido')) return;
  e.preventDefault();
  guardarVersao($('nomeVersao').value);
  $('nomeVersao').value = '';
});
$('btCamadasPadrao').onclick = () => mudarCamadas((kk) => { for (const x of ['ocultas', 'opacidade', 'ordem', 'antesDoSolo', 'modo', 'efeitos', 'posicao']) delete kk[x]; });

/**
 * Teclas do PhotoCraft na camada escolhida: 1–9 = 10–90%, 0 = 100%, dois dígitos rápidos = o valor
 * exato (4 e 5 = 45%); ⇧+ e ⇧− passam pelos modos de mesclagem. Fora de campo de texto.
 */
/** Folha, revisão ou editor por cima: os atalhos do estúdio não valem (a tecla é de quem está na frente). */
function algoPorCima() {
  return !!document.querySelector('.folha:not(.escondido), .revisao:not(.escondido), .editor-modelo');
}
let digitoAntes = null;
addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido') || document.querySelector('.editor-modelo')) return;
  const id = estado.camadaSel;
  if (!id || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^[0-9]$/.test(e.key) && !e.shiftKey) {
    e.preventDefault();
    const agora = Date.now();
    let valor;
    if (digitoAntes && agora - digitoAntes.quando < 600) { valor = Number(digitoAntes.d + e.key); digitoAntes = null; }
    else { valor = e.key === '0' ? 100 : Number(e.key) * 10; digitoAntes = { d: e.key, quando: agora }; }
    if (valor === 0 && digitoAntes === null) valor = 100; // "0" e "0" = 100, como o Photoshop
    definirOpacidade(id, valor);
    return;
  }
  if (e.shiftKey && (e.key === '+' || e.key === '=' || e.key === '_' || e.key === '-')) {
    e.preventDefault();
    const atual = estado.camadas?.modo?.[id] || 'normal';
    const i = MODOS_EM_ORDEM.indexOf(atual);
    const passo = e.key === '+' || e.key === '=' ? 1 : -1;
    definirModo(id, MODOS_EM_ORDEM[(i + passo + MODOS_EM_ORDEM.length) % MODOS_EM_ORDEM.length]);
  }
});

// ------------------------------------------------------------- relatório dos cards (Story 8.2)

/**
 * O que está errado em cada card, numa linha só, embaixo da faixa (14/10/2026, Story 8.2 — ideia do
 * relatório do Data Merge do DesignCraft: "record 3: overset"). Clicar leva ao card; os problemas
 * que têm conserto rápido trazem o botão junto: dividir o texto que sobrou em dois cards e tirar os
 * cards vazios.
 */
let relatorioAgendado = null;
function agendarRelatorio() {
  clearTimeout(relatorioAgendado);
  relatorioAgendado = setTimeout(desenharRelatorio, 150);
}

function valoresDoCard(i) {
  return i === estado.quadroAtivo ? valoresDaTela() : estado.quadros[i]?.valores || {};
}

function cardVazio(i) {
  return !Object.values(valoresDoCard(i)).some((v) => String(v || '').trim());
}

function problemasDosCards() {
  const lista = [];
  const temSlotDeFoto = (estado.modelo?.slots || []).some((s) => s.tipo === 'imagem');
  estado.quadros.forEach((q, i) => {
    const m = minis.get(q.cardId);
    const soTexto = i === estado.quadroAtivo ? !!estado.soTexto : !!q.soTexto;
    const foto = i === estado.quadroAtivo ? estado.foto : q.foto;
    if (cardVazio(i)) lista.push({ i, tipo: 'vazio', texto: 'sem texto' });
    else if (m?.sobra) lista.push({ i, tipo: 'sobra', texto: 'texto sobrando', slot: m.sobraSlots?.[0] });
    if (!soTexto && !foto && temSlotDeFoto) lista.push({ i, tipo: 'foto', texto: 'sem foto' });
    const notas = (i === estado.quadroAtivo ? estado.notas : q.notas) || [];
    const abertas = notas.filter((n) => !n.feita).length;
    if (abertas) lista.push({ i, tipo: 'nota', texto: `${abertas} nota${abertas > 1 ? 's' : ''} aberta${abertas > 1 ? 's' : ''}` });
  });
  return lista;
}

function desenharRelatorio() {
  const alvo = $('relatorioCards');
  if (!alvo) return;
  const ligado = eCarrosselAberto() && !$('faixaCards').classList.contains('escondido');
  const lista = ligado ? problemasDosCards() : [];
  alvo.classList.toggle('escondido', !ligado);
  alvo.innerHTML = '';
  if (!ligado) return;
  if (!lista.length) {
    alvo.innerHTML = `<span class="ok">✓ ${estado.quadros.length} cards sem problema</span>`;
    return;
  }
  for (const p of lista) {
    const b = document.createElement('button');
    b.className = 'problema';
    b.dataset.card = String(p.i + 1);
    b.dataset.tipo = p.tipo;
    b.textContent = `card ${p.i + 1}: ${p.texto}`;
    b.title = 'Abrir este card';
    b.onclick = () => abrirCard(p.i);
    alvo.append(b);
    if (p.tipo === 'sobra' && p.slot && dividirTexto(String(valoresDoCard(p.i)[p.slot] || ''))) {
      const d = document.createElement('button');
      d.className = 'acao';
      d.dataset.acao = 'dividir';
      d.textContent = 'dividir em 2 cards';
      d.title = `Passa a segunda metade do texto do card ${p.i + 1} para um card novo logo depois dele`;
      d.onclick = () => dividirCard(p.i, p.slot);
      alvo.append(d);
    }
  }
  const vazios = lista.filter((p) => p.tipo === 'vazio' && p.i > 0).map((p) => p.i);
  if (vazios.length && vazios.length < estado.quadros.length) {
    const t = document.createElement('button');
    t.className = 'acao';
    t.dataset.acao = 'tirar-vazios';
    t.textContent = vazios.length === 1 ? 'tirar o card vazio' : `tirar os ${vazios.length} cards vazios`;
    t.onclick = () => tirarCards(vazios);
    alvo.append(t);
  }
}

/**
 * Onde cortar um texto em dois: no fim de frase mais perto do meio; sem frase, na quebra de linha;
 * sem quebra, no espaço mais perto do meio. Devolve null quando não há como (uma palavra só).
 */
function dividirTexto(texto) {
  const t = texto.trim();
  if (t.split(/\s+/).length < 2) return null;
  const meio = t.length / 2;
  const cortes = (re) => [...t.matchAll(re)].map((m) => m.index + m[0].length).filter((c) => c > 0 && c < t.length);
  for (const re of [/[.!?…]["”»)]?\s+/g, /\n+/g, /\s+/g]) {
    const c = cortes(re);
    if (!c.length) continue;
    const melhor = c.reduce((a, z) => (Math.abs(z - meio) < Math.abs(a - meio) ? z : a));
    const [a, b] = [t.slice(0, melhor).trim(), t.slice(melhor).trim()];
    if (a && b) return [a, b];
  }
  return null;
}

/** O texto que sobrou no card i: metade fica, metade vai para um card novo logo depois dele. */
function dividirCard(i, slot) {
  guardarQuadroAtual();
  const q = estado.quadros[i];
  const partes = dividirTexto(String(q?.valores?.[slot] || ''));
  if (!partes) return recado('Não achei onde dividir este texto.', 'atencao');
  q.valores = { ...q.valores, [slot]: partes[0] };
  const novo = { valores: { [slot]: partes[1] }, soTexto: !!q.soTexto };
  estado.quadros.splice(i + 1, 0, novo);
  const copia = estado.demanda?.quadros;
  if (Array.isArray(copia) && copia.length >= i + 1) copia.splice(i + 1, 0, '');
  estado.cardsAEnviar = estado.cardsAEnviar.map((c) => (c > i + 1 ? c + 1 : c));
  for (const x of estado.quadros) { const m = minis.get(x.cardId); if (m) m.chave = null; }
  mostrarQuadro(i);
  agendarRascunho();
  recado(`Card ${i + 1} dividido: a segunda metade virou o card ${i + 2}.`);
}

/** Tira os cards (índices); sempre sobra pelo menos um. */
function tirarCards(indices) {
  guardarQuadroAtual();
  const fora = new Set(indices.filter((i) => i >= 0 && i < estado.quadros.length));
  if (!fora.size || fora.size >= estado.quadros.length) return;
  const ativo = estado.quadros[estado.quadroAtivo];
  const copia = estado.demanda?.quadros;
  const posicoes = estado.quadros.map((_, i) => i).filter((i) => !fora.has(i));
  if (Array.isArray(copia) && copia.length === estado.quadros.length) estado.demanda.quadros = posicoes.map((i) => copia[i]);
  estado.cardsAEnviar = estado.cardsAEnviar.map((c) => posicoes.indexOf(c - 1) + 1).filter((c) => c > 0);
  estado.quadros = posicoes.map((i) => estado.quadros[i]);
  for (const x of estado.quadros) { const m = minis.get(x.cardId); if (m) m.chave = null; }
  const novoAtivo = estado.quadros.indexOf(ativo);
  mostrarQuadro(novoAtivo >= 0 ? novoAtivo : 0);
  agendarRascunho();
  recado(fora.size === 1 ? 'Card vazio tirado.' : `${fora.size} cards vazios tirados.`);
}

// ------------------------------------------------------------- todos os cards (Story 8.3)

/**
 * O carrossel inteiro de uma vez, grande, como as pranchas do PhotoCraft (14/10/2026, Story 8.3).
 * Usa o HTML que a faixa já montou para cada card — o mesmo do Gerar. Clicar abre o card; Esc fecha.
 */
function abrirTodosOsCards() {
  if (!eCarrosselAberto()) return;
  guardarQuadroAtual();
  const caixa = $('todosCards');
  const grade = caixa.querySelector('.grade');
  grade.innerHTML = '';
  caixa.classList.remove('escondido'); // visível antes de medir: escondida, a área mede zero
  const n = estado.quadros.length;
  const L = estado.modelo.largura || 1080;
  const A = estado.modelo.altura || 1350;
  // o maior tamanho em que todos cabem na área da prévia
  const largura = caixa.clientWidth - 48;
  const altura = caixa.clientHeight - 90;
  let melhor = 80;
  for (let colunas = 1; colunas <= n; colunas++) {
    const linhas = Math.ceil(n / colunas);
    // cada linha leva o número do card embaixo (~28 px) e 40 px de vão até a próxima
    const w = Math.min((largura - (colunas - 1) * 16) / colunas, ((altura - linhas * 28 - (linhas - 1) * 40) / linhas) * (L / A));
    if (w > melhor) melhor = w;
  }
  const w = Math.floor(melhor);
  estado.quadros.forEach((q, i) => {
    const m = minis.get(q.cardId);
    const item = document.createElement('div');
    item.className = 'item';
    item.dataset.card = String(i + 1);
    item.style.width = w + 'px';
    item.innerHTML = `<div class="tela" style="width:${w}px;height:${Math.round((w * A) / L)}px"><iframe tabindex="-1" aria-hidden="true" style="width:${L}px;height:${A}px;transform:scale(${w / L})"></iframe></div><span class="selo escondido"></span><span class="num">${i === 0 ? '1 · capa' : i + 1}</span>`;
    if (m?.html) item.querySelector('iframe').srcdoc = m.html;
    const selo = m?.el.querySelector('.selo');
    if (selo && !selo.classList.contains('escondido')) {
      const s2 = item.querySelector('.selo');
      s2.textContent = selo.textContent;
      s2.className = selo.className;
      s2.title = selo.title;
    }
    item.classList.toggle('atual', i === estado.quadroAtivo);
    item.onclick = () => { fecharTodosOsCards(); abrirCard(i); };
    grade.append(item);
  });
  caixa.classList.remove('escondido');
}

function fecharTodosOsCards() {
  const caixa = $('todosCards');
  caixa.classList.add('escondido');
  caixa.querySelector('.grade').innerHTML = '';
}
$('btTodosCards').onclick = () => abrirTodosOsCards();
$('todosCards').querySelector('.fechar').onclick = () => fecharTodosOsCards();
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('todosCards').classList.contains('escondido')) fecharTodosOsCards();
});

function agendarFaixa() {
  clearTimeout(faixaAgendada);
  faixaAgendada = setTimeout(() => void refazerMiniaturas(), 700);
}

/** Uma por vez, a partir do card aberto; só refaz a miniatura cujo pedido mudou. */
async function refazerMiniaturas() {
  if (faixaRodando) { faixaDeNovo = true; return; }
  if (!eCarrosselAberto() || $('faixaCards').classList.contains('escondido')) return;
  faixaRodando = true;
  try {
    const ativo = estado.quadroAtivo;
    desenharSeloDoCard(ativo); // a foto e o "só texto" do card aberto mudam na tela
    const ordem = estado.quadros.map((_, i) => i).sort((a, z) => Math.abs(a - ativo) - Math.abs(z - ativo));
    for (const i of ordem) {
      const q = estado.quadros[i];
      if (!q) continue;
      const m = minis.get(q.cardId);
      if (!m) continue;
      if (i !== ativo && q.foto && !q.enquadramento && !q.soTexto && ehMac && !rostoDaMiniatura.has(q.foto)) {
        const r = await window.gerador.enquadrarRosto(estado.slug, q.foto, medidasDoModelo()).catch(() => null);
        rostoDaMiniatura.set(q.foto, r?.ok ? { zoom: Math.round(r.zoom * 100) / 100, x: Math.round(r.x), y: Math.round(r.y), dx: 0, dy: 0 } : null);
      }
      const pedido = pedidoDaMiniatura(i);
      const chave = JSON.stringify(pedido);
      if (chave === m.chave) continue;
      const r = await window.gerador.htmlPreview(pedido).catch(() => null);
      if (!r || !minis.has(q.cardId)) continue;
      m.chave = chave;
      m.html = r.html; // a vista "todos os cards" (Story 8.3) usa o mesmo HTML
      m.foto = r.foto || null; // a conferência mede a resolução da foto do card (Story 8.10)
      m.iframe.srcdoc = r.html;
    }
  } finally {
    faixaRodando = false;
    if (faixaDeNovo) { faixaDeNovo = false; agendarFaixa(); }
  }
}

/**
 * Os textos que sobram num documento da arte: o que o motor diz que não coube (AJUSTAR/CABER) e o
 * texto que passou da borda da arte ou da própria caixa — nos modelos em que a caixa cresce com o
 * texto, o motor não reclama: a frase só vaza para fora do card.
 */
function textosQueSobram(doc, lista) {
  const fora = new Set((lista || []).filter((a) => !a.coube && a.slot).map((a) => a.slot));
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1350;
  for (const el of doc?.querySelectorAll('[data-slot]') || []) {
    if (!el.textContent.trim() || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    const vaza = r.bottom > A + 1 || r.right > L + 1 || r.top < -1 || r.left < -1;
    const transborda = el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY !== 'visible';
    if (vaza || transborda) fora.add(el.dataset.slot);
  }
  return [...fora];
}

// A miniatura mede o texto como a prévia (mesmo AJUSTAR/CABER) e avisa quando fica pronta: é daí o selo.
window.addEventListener('message', (e) => {
  const tipo = e.data?.tipo;
  if (tipo !== 'ajuste' && tipo !== 'pronto') return;
  for (const [id, m] of minis) {
    if (m.iframe.contentWindow !== e.source) continue;
    if (tipo === 'ajuste') m.ajuste = e.data.valor || [];
    m.sobraSlots = textosQueSobram(m.iframe.contentDocument, m.ajuste);
    m.sobra = m.sobraSlots.length > 0;
    desenharSeloDoCard(estado.quadros.findIndex((x) => x.cardId === id));
  }
});

function abrirCard(i) {
  if (i < 0 || i >= estado.quadros.length || i === estado.quadroAtivo) return;
  if (estado.sincronia) sincronizarEstilo(); // o que mudou aqui vai antes de trocar
  guardarQuadroAtual();
  mostrarQuadro(i);
  if (estado.sincronia) lembrarEstiloParaSincronia();
}

/** Card de `de` vai para `para`. A copy da demanda e os "cards a enviar" vão junto. */
function moverCard(de, para) {
  guardarQuadroAtual();
  const ativo = estado.quadros[estado.quadroAtivo];
  const [card] = estado.quadros.splice(de, 1);
  estado.quadros.splice(para, 0, card);
  const copia = estado.demanda?.quadros;
  if (Array.isArray(copia) && copia.length > Math.max(de, para)) {
    const [c] = copia.splice(de, 1);
    copia.splice(para, 0, c);
  }
  // os números marcados para enviar seguem o card, não a posição
  const n = estado.quadros.length;
  const posicoes = [...Array(n).keys()];
  const [p] = posicoes.splice(de, 1);
  posicoes.splice(para, 0, p);
  estado.cardsAEnviar = estado.cardsAEnviar.map((c) => posicoes.indexOf(c - 1) + 1).filter((c) => c > 0).sort((a, z) => a - z);
  // a "capa" e o "sem seta" dependem da posição: os cards que mudaram de lugar refazem
  for (const q of estado.quadros) { const m = minis.get(q.cardId); if (m) m.chave = null; }
  mostrarQuadro(estado.quadros.indexOf(ativo));
  agendarRascunho();
  recado(`Card ${de + 1} agora é o card ${para + 1}.`);
}

function desenharNavCards() {
  const n = estado.quadros.length;
  const i = estado.quadroAtivo;
  $('navTexto').textContent = `Card ${i + 1} de ${n}`;
  $('navAntes').disabled = i <= 0;
  $('navDepois').disabled = i >= n - 1;
}
$('navAntes').onclick = () => abrirCard(estado.quadroAtivo - 1);
$('navDepois').onclick = () => abrirCard(estado.quadroAtivo + 1);
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable || algoPorCima()) return;
  if (document.querySelector('.controles')?.classList.contains('escondido') || !eCarrosselAberto()) return;
  e.preventDefault();
  abrirCard(estado.quadroAtivo + (e.key === 'ArrowLeft' ? -1 : 1));
});

/**
 * O "+" vermelho no canto da caixa cujo texto não coube (ideia do DesignCraft: o texto que sobra
 * fica marcado no próprio quadro). Mora numa camada por cima da prévia, fora do HTML da arte: a
 * prévia mede e o PNG sai sem ele.
 */
let ultimoAjusteDaPrevia = [];
function marcarSobraNaPrevia(lista) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  for (const x of doc.querySelectorAll('[data-biel-sobra]')) x.remove();
  if (lista) ultimoAjusteDaPrevia = lista;
  for (const slot of textosQueSobram(doc, ultimoAjusteDaPrevia)) {
    const a = { slot };
    const el = doc.querySelector(`[data-slot="${CSS.escape(a.slot)}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const mais = doc.createElement('div');
    mais.dataset.bielSobra = a.slot;
    mais.textContent = '+';
    mais.title = `${a.slot}: o texto não coube`;
    const L = estado.modelo?.largura || 1080;
    const A = estado.modelo?.altura || 1350;
    mais.style.cssText = `position:fixed;left:${Math.round(Math.min(r.right, L) - 52)}px;top:${Math.round(Math.min(r.bottom, A) - 52)}px;width:44px;height:44px;border-radius:8px;background:#e5484d;color:#fff;font:700 38px/44px -apple-system,sans-serif;text-align:center;z-index:2147483647;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.4)`;
    doc.body.append(mais);
  }
}

/**
 * As cores desta peça, escolhidas entre os tokens de cor do cliente.
 *
 * Pedido dele em 17/09/2026: "a pessoa consegue escolher as cores dos blocos atrás do texto
 * baseada na id. visual do cliente". A lista é a do cliente — não há paleta genérica aqui, e
 * é isso que faz a peça continuar sendo da marca.
 */
const CORES_DA_PECA = [
  ['bloco-fundo', 'Bloco do texto'],
  ['bloco-texto', 'Texto do bloco'],
  ['bloco2-fundo', 'Bloco de apoio'],
  ['bloco2-texto', 'Texto do apoio'],
  ['rodape-texto', 'Rodapé'],
  ['carrossel_fundo', 'Fundo (sem foto)'],
];

/**
 * A cor de cada forma do card (30/09/2026, carrossel do Figma: "todos os fundos ficaram pretos …
 * o certo é todos ficarem editáveis para eu escolher a cor"). Uma linha por forma — "Fundo",
 * "Faixa 1"… com a miniatura de onde ela fica —, as cores do cliente, "modelo" (a do Figma) e um
 * seletor livre. No carrossel, a cor é do CARD; "em todos os cards" acha a mesma forma nos outros
 * pela cor original do modelo (o id da forma muda na capa e no final).
 */
async function desenharCoresDasFormas() {
  const alvo = $('coresFormas');
  if (!alvo || !estado.modelo) return;
  const total = estado.quadros.length || 1;
  const formas = await window.gerador.formasDoQuadro({ codigo: estado.modelo.codigo, atual: estado.quadroAtivo + 1, total, soTexto: !!estado.soTexto, layout: layoutAtivo() }).catch(() => []);
  alvo.innerHTML = '';
  alvo.classList.toggle('escondido', !formas.length);
  if (!formas.length) return;
  const titulo = document.createElement('div');
  titulo.className = 'subtitulo';
  titulo.textContent = estado.quadros.length ? `Cores dos elementos do card ${estado.quadroAtivo + 1}` : 'Cores dos elementos da peça';
  alvo.append(titulo);
  const paleta = estado.cliente?.tokens?.cores || {};
  for (const f of formas) {
    const linha = document.createElement('div');
    linha.className = 'linha-cor';
    linha.dataset.forma = f.id;
    const k = 26 / Math.max(f.arte.largura, f.arte.altura);
    linha.innerHTML = `<span class="mini-forma" title="onde fica na arte"><i style="left:${Math.max(0, f.x * k)}px;top:${Math.max(0, f.y * k)}px;width:${Math.max(2, f.largura * k)}px;height:${Math.max(2, f.altura * k)}px"></i></span><span>${f.tipo && f.tipo !== 'retangulo' ? (f.tipo === 'texto' ? 'T ' : '') : ''}${escaparHtml(f.rotulo)}</span>`;
    const atual = estado.coresElementos[f.id] || '';
    const escolher = (cor) => {
      agendarRascunho();
      if (cor) estado.coresElementos[f.id] = cor;
      else delete estado.coresElementos[f.id];
      void desenharCoresDasFormas();
      void montarVivo();
    };
    const botao = (classe, chave, cor, titulo, texto) => {
      const b = document.createElement('button');
      b.className = classe + (chave === atual ? ' escolhida' : '');
      b.dataset.chave = chave;
      b.title = titulo;
      if (cor) b.style.background = cor;
      if (texto) b.textContent = texto;
      b.onclick = () => escolher(chave);
      linha.append(b);
    };
    botao('amostra-modelo', '', '', 'A cor que veio do modelo', 'modelo');
    for (const [chave, valor] of Object.entries(paleta)) botao('amostra', chave, valor, `${chave} — ${valor}`);
    const livre = document.createElement('input');
    livre.type = 'color';
    livre.className = 'amostra amostra-fixa' + (/^#/.test(atual) ? ' escolhida' : '');
    livre.title = 'Qualquer cor (fora da paleta do cliente)';
    livre.value = /^#[0-9a-f]{6}$/i.test(atual) ? atual : '#888888';
    livre.onchange = () => escolher(livre.value.toLowerCase());
    linha.append(livre);
    if (estado.quadros.length > 1) {
      const todos = document.createElement('button');
      todos.className = 'todos-cards';
      todos.textContent = 'em todos os cards';
      todos.title = 'A mesma cor nesta forma em todos os cards do carrossel';
      todos.onclick = () => void corEmTodosOsCards(f, estado.coresElementos[f.id] || '');
      linha.append(todos);
    }
    alvo.append(linha);
  }
}

async function corEmTodosOsCards(forma, cor) {
  guardarQuadroAtual();
  const total = estado.quadros.length;
  for (let i = 0; i < total; i++) {
    const formas = await window.gerador.formasDoQuadro({ codigo: estado.modelo.codigo, atual: i + 1, total, soTexto: !!estado.quadros[i]?.soTexto, layout: estado.quadros[i]?.layout || null }).catch(() => []);
    // a mesma forma: a mesma cor original; se houver mais de uma, a de mesmo rótulo
    const iguais = formas.filter((x) => x.original === forma.original);
    const alvoForma = iguais.find((x) => x.rotulo === forma.rotulo) || iguais[0];
    if (!alvoForma) continue;
    const q = estado.quadros[i];
    q.coresElementos = { ...(q.coresElementos || {}) };
    if (cor) q.coresElementos[alvoForma.id] = cor;
    else delete q.coresElementos[alvoForma.id];
  }
  estado.coresElementos = { ...(estado.quadros[estado.quadroAtivo].coresElementos || {}) };
  agendarRascunho();
  void desenharCoresDasFormas();
  void montarVivo();
  recado(`${forma.rotulo}: a mesma cor em todos os ${total} cards.`);
}

/** As cores da MARCA trocadas só nesta peça (16/10/2026): vale para todo modelo, capa inclusive. */
const NOME_DA_COR_DA_MARCA = { accent: 'Destaque', background_primary: 'Fundo da marca', text_primary: 'Texto', text_secondary: 'Texto 2' };
function desenharCoresDaMarca(alvo, paleta) {
  const titulo = document.createElement('div');
  titulo.className = 'subtitulo';
  titulo.textContent = 'Cores da marca nesta peça (troca a cor em tudo que a usa, só aqui)';
  alvo.appendChild(titulo);
  for (const [token, valor] of Object.entries(paleta).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(String(v)))) {
    const linha = document.createElement('div');
    linha.className = 'linha-cor';
    linha.dataset.token = token;
    const atual = estado.cores[token];
    linha.innerHTML = `<span>${escaparHtml(NOME_DA_COR_DA_MARCA[token] || token)}</span>`;
    const escolher = (cor) => {
      agendarRascunho();
      if (cor) estado.cores[token] = cor; else delete estado.cores[token];
      desenharCores();
      void montarVivo();
    };
    const doCadastro = document.createElement('button');
    doCadastro.className = 'amostra' + (!atual ? ' escolhida' : '');
    doCadastro.style.background = valor;
    doCadastro.title = `a do cadastro — ${valor}`;
    doCadastro.onclick = () => escolher('');
    linha.appendChild(doCadastro);
    const livre = document.createElement('input');
    livre.type = 'color';
    livre.className = 'amostra amostra-fixa' + (atual ? ' escolhida' : '');
    livre.title = 'Qualquer cor (fora da paleta do cliente)';
    livre.value = /^#[0-9a-f]{6}$/i.test(atual || '') ? atual : valor;
    livre.onchange = () => escolher(livre.value.toLowerCase());
    linha.appendChild(livre);
    if (atual) { const t = document.createElement('small'); t.textContent = atual; linha.appendChild(t); }
    alvo.appendChild(linha);
  }
}

function desenharCores() {
  // 16/10/2026 ("não aparece onde eu possa mudar a cor"): o quadro vale para TODO modelo — na capa ele sumia
  $('fsCores').classList.remove('escondido');
  const usaBlocos = /carrossel|estatico/.test(estado.modelo?.tipo || '') && !/-branco\.html$/.test(estado.modelo?.html_path || '');

  const paleta = estado.cliente?.tokens?.cores || {};
  const alvo = $('cores');
  alvo.innerHTML = '';
  void desenharCoresDasFormas();
  desenharCoresDaMarca(alvo, paleta);
  // Modelo do Figma (tela em branco + formas) e capa: as cores "do bloco" são dos modelos HTML de
  // carrossel/estático e aqui não mudariam nada. Ficam as formas e as cores da marca.
  if (!usaBlocos) return;
  // Amostras, não lista (25/09/2026): ele pediu que as opções "fossem visuais" — escolher
  // "accent — #553735" numa lista obriga a imaginar a cor. Cada bolinha é um token de cor do
  // cliente (o nome e o código ficam no title); "modelo" é a cor que o modelo já escolhe.
  for (const [variavel, rotulo] of CORES_DA_PECA) {
    const linha = document.createElement('div');
    linha.className = 'linha-cor';
    linha.dataset.variavel = variavel;
    const nome = document.createElement('span');
    nome.textContent = rotulo;
    linha.appendChild(nome);

    const escolher = (chave) => {
      agendarRascunho();
      if (chave) estado.cores[variavel] = chave;
      else delete estado.cores[variavel];
      for (const b of linha.querySelectorAll('button')) b.classList.toggle('escolhida', (b.dataset.chave || '') === (chave || ''));
      void montarVivo();
    };

    const doModelo = document.createElement('button');
    doModelo.className = 'amostra-modelo';
    doModelo.textContent = 'modelo';
    doModelo.title = 'A cor que o modelo escolhe na marca do cliente';
    doModelo.dataset.chave = '';
    doModelo.onclick = () => escolher('');
    linha.appendChild(doModelo);

    for (const [chave, valor] of Object.entries(paleta)) {
      const b = document.createElement('button');
      b.className = 'amostra';
      b.dataset.chave = chave;
      b.title = `${chave} — ${valor}`;
      b.style.background = valor;
      b.onclick = () => escolher(chave);
      linha.appendChild(b);
    }
    // qualquer cor, fora da paleta do cliente (16/10/2026)
    const livre = document.createElement('input');
    livre.type = 'color';
    livre.className = 'amostra amostra-fixa' + (/^#/.test(estado.cores[variavel] || '') ? ' escolhida' : '');
    livre.title = 'Qualquer cor (fora da paleta do cliente)';
    livre.value = /^#[0-9a-f]{6}$/i.test(estado.cores[variavel] || '') ? estado.cores[variavel] : '#888888';
    livre.onchange = () => { escolher(livre.value.toLowerCase()); livre.classList.add('escolhida'); };
    linha.appendChild(livre);
    for (const b of linha.querySelectorAll('button')) b.classList.toggle('escolhida', (b.dataset.chave || '') === (estado.cores[variavel] || ''));
    if (estado.quadros.length > 1) {
      const todos = document.createElement('button');
      todos.className = 'todos-cards';
      todos.textContent = 'em todos os cards';
      todos.title = 'A mesma cor em todos os cards do carrossel';
      todos.onclick = () => {
        guardarQuadroAtual();
        const cor = estado.cores[variavel];
        for (const q of estado.quadros) {
          q.cores = { ...(q.cores || {}) };
          if (cor) q.cores[variavel] = cor;
          else delete q.cores[variavel];
        }
        agendarRascunho();
        recado(`${rotulo}: a mesma cor em todos os ${estado.quadros.length} cards.`);
      };
      linha.appendChild(todos);
    }
    alvo.appendChild(linha);
  }
}

/**
 * A tela se ajusta ao modelo: moldura, prévia viva e guia da área segura passam a ter o
 * formato dele. Pedido dele em 17/09/2026, quando o primeiro card de feed entrou e a tela
 * ainda era toda 1080x1920 — a prévia saía esticada e o guia caía no lugar errado.
 */
/**
 * O acabamento (vidro fosco no card do autor + brilho atrás da logo) só existe em modelo com
 * card do autor (25/09/2026). No carrossel não há card: as amostras mostravam um "Dr. Fulano"
 * que o modelo nem tem, e a escolha ia escondida para o PNG — controle sem efeito visível e
 * efeito sem controle visível. Aí as amostras somem e o PNG sai sem ele.
 */
function acabamentoServe() {
  return !!estado.modelo?.slots?.some((s) => s.slot === 'autor_nome');
}
function acabamentoValido() {
  return estado.efeitos && acabamentoServe();
}

function aplicarFormatoDoModelo(m) {
  $('amostrasAcabamento').classList.toggle('escondido', !acabamentoServe());
  const palco = document.querySelector('.palco');
  palco.style.setProperty('--arte-l', m.largura);
  palco.style.setProperty('--arte-a', m.altura);
  const quadrado = Math.min(m.largura, m.altura);
  // Guia só quando a peça é mais alta que larga: em arte quadrada não há corte a mostrar.
  const temCorte = m.altura > m.largura;
  $('guia').classList.toggle('escondido', !temCorte || !$('verGuia').checked);
  $('verGuia').closest('label').classList.toggle('escondido', !temCorte);
  const etiqueta = document.querySelector('.guia .etiqueta');
  if (etiqueta) etiqueta.textContent = `área segura ${quadrado} × ${quadrado}`; // curta: o resto está na dica do "área segura" em cima do palco
  $('formatoDoModelo').textContent = `${rotuloDoTipo(m.tipo)}: ${m.largura} × ${m.altura}. ⌘+Enter pinta.`;
  $('btGerar').textContent = m.tipo === 'carrossel' ? 'Pintar carrossel' : m.tipo === 'capa' ? 'Pintar capa' : 'Pintar peça';
  ajustarEscala();
}

/** A arte tem o tamanho do MODELO; a moldura muda de tamanho com a janela. */
function ajustarEscala() {
  const moldura = document.querySelector('.moldura');
  // A arte COBRE a moldura (30/09/2026, "borda preta na arte"): a conta só pela altura deixava
  // meio pixel sem arte do lado — e aparecia o preto da moldura. Pelo maior dos dois lados, com 1 px
  // de folga que a moldura corta.
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1920;
  const fator = Math.max((moldura.clientWidth + 1) / L, (moldura.clientHeight + 1) / A);
  $('palcoVivo').style.transform = `scale(${fator})`;
}

/** Texto: só uma mensagem, sem recarregar nada. É o que torna "ao vivo" possível. */
function atualizarTextoVivo() {
  if (!estado.vivoPronto) return;
  $('palcoVivo').contentWindow?.postMessage({ tipo: 'valores', valores: valoresDaTela() }, '*');
}

/** Devolve os textos à ordem do modelo. */
function ordemPadrao() {
  estado.ordem = ['headline', 'destaque', 'apoio'];
  localStorage.setItem('ordem', JSON.stringify(estado.ordem));
  $('palcoVivo').contentWindow?.postMessage({ tipo: 'ordem', valor: estado.ordem }, '*');
  $('estadoVivo').textContent = estado.ordem.join(' → ');
}

window.addEventListener('message', (e) => {
  // Só a prévia DO ESTÚDIO fala com o estúdio. O editor de modelo e a grade de opções também têm
  // iframes com a prévia viva, e o "pronto" deles fazia o estúdio atualizar o texto sem modelo
  // aberto — "Cannot read properties of null (reading 'slots')" (achado em 24/09/2026).
  if (e.source !== $('palcoVivo').contentWindow) return;
  const m = e.data || {};
  if (m.tipo === 'pronto') {
    estado.vivoPronto = true;
    setTimeout(() => marcarSobraNaPrevia(), 50);
    aplicarTravasNaPrevia();
    desenharCamadas();
    ligarEscolhaDeTexto();
    ligarSoltarDaBiblioteca();
    desenharTextoEscolhido();
    lembrarAntes();
    ligarCliqueDeNota();
    desenharNotas();
    if (!$('marcaLat').classList.contains('fora-da-aba')) desenharPainelDaMarca();
    if (estado.verLimpo) aplicarVerLimpo();
    atualizarTextoVivo();
    desenharSoltos();
    desenharAlinhar();
    desenharChaveSoTexto();
    void desenharPesos();
  }
  // Logo ou seta arrastada (ou a logo redimensionada pela roda) na prévia: a prévia já está
  // assim, então só guarda — é o que faz o PNG sair com a logo onde ela foi deixada.
  if (m.tipo === 'cobertura') mostrarCobertura(m.vazadas);
  if (m.tipo === 'solto-final') {
    mudarSolto(m.elemento, m.valor);
    desenharSoltos();
  }
  // O arrasto terminou lá dentro: guardar aqui é o que faz o PNG sair na mesma
  // ordem que se viu na tela.
  if (m.tipo === 'ordem-final') {
    estado.ordem = m.valor;
    $('estadoVivo').textContent = m.valor.join(' → ');
  }
  // O auto-ajuste contou o que precisou encolher. Antes isso era silencioso: a
  // frase da Dra. Exemplo saía pela borda da faixa e a tela não dizia nada — quem
  // olhava culpava o modelo. Agora o encolhimento aparece, e o que não cabe nem
  // no menor corpo aparece em vermelho, com o número.
  if (m.tipo === 'ajuste') { mostrarAjuste(m.valor); marcarSobraNaPrevia(m.valor); }
  // O enquadramento foi feito ARRASTANDO a foto na prévia. Guardar aqui é o que
  // faz o PNG sair com o mesmo corte que se viu — e os números atualizam para
  // dar como voltar depois.
  // A 2ª foto em diante (antes e depois, 29/09/2026): o gesto foi no recorte dela. Ela passa a
  // ser a selecionada; se ainda repetia a 1ª, vira independente com a MESMA imagem.
  // Um texto foi arrastado (ou andou pelas setas) na prévia: a prévia já está assim; guardar aqui
  // é o que faz o PNG — e o card, ao voltar — sair com o texto onde ele deixou (07/10/2026).
  if (m.tipo === 'desloc-final' && /^[a-z0-9_]+$/.test(m.slot || '')) {
    if (m.dx || m.dy) estado.desloc[m.slot] = { dx: Math.round(m.dx || 0), dy: Math.round(m.dy || 0) };
    else delete estado.desloc[m.slot];
    setTimeout(posicionarBarraTexto, 30);
    recado(`${m.slot}: ${m.dx > 0 ? '+' : ''}${Math.round(m.dx || 0)} × ${m.dy > 0 ? '+' : ''}${Math.round(m.dy || 0)} px do lugar do modelo. Setas movem 1 px (Shift: 10); "padrão" devolve.`);
  }
  if (['enquadramento-final', 'ordem-final', 'solto-final', 'desloc-final'].includes(m.tipo)) agendarRascunho();
  if (m.tipo === 'enquadramento-final' && m.foto > 1) {
    const k = m.foto;
    const f = estado.fotosExtras[k] || { foto: estado.foto, rotulo: 'a mesma da foto 1' };
    estado.fotosExtras[k] = { ...f, enquadramento: { ...(f.enquadramento?.fundo ? { fundo: f.enquadramento.fundo } : {}), ...(f.enquadramento?.giro ? { giro: f.enquadramento.giro } : {}), zoom: Math.round(m.valor.zoom * 100), x: Math.round(m.valor.x), y: Math.round(m.valor.y), dx: Math.round(m.valor.dx || 0), dy: Math.round(m.valor.dy || 0) } };
    estado.fotoAlvo = k;
    void desenharAlvosDeFoto();
    // enviar: true — a prévia tinha décimos; o que fica guardado é inteiro (ver abaixo)
    desenharEnquadramento();
    return;
  }
  if (m.tipo === 'enquadramento-final') {
    if (estado.fotoAlvo !== 1) { estado.fotoAlvo = 1; void desenharAlvosDeFoto(); }
    estado.enquadramento = {
      ...(estado.enquadramento?.fundo ? { fundo: estado.enquadramento.fundo } : {}),
      // o giro não vem do arrasto: fica o que estava
      ...(estado.enquadramento?.giro ? { giro: estado.enquadramento.giro } : {}),
      zoom: Math.round(m.valor.zoom * 100),
      x: Math.round(m.valor.x),
      y: Math.round(m.valor.y),
      dx: Math.round(m.valor.dx || 0),
      dy: Math.round(m.valor.dy || 0),
    };
    if (estado.slug) {
      // o deslize é desta foto: não vira o corte de partida das próximas do cliente
      const { dx: _dx, dy: _dy, ...mira } = estado.enquadramento;
      localStorage.setItem('enquadramento:' + estado.slug, JSON.stringify(mira));
    }
    // 🔴 Reenviar o valor ARREDONDADO (08/10/2026, QA): a prévia arrasta em décimos (zoom 1,234,
    // deslize 12,4%) e o que se guarda — e vai para o PNG — é inteiro (1,23 e 12%). Sem reenviar, a
    // prévia mostrava a foto uns 4 px fora de onde o arquivo a punha.
    desenharEnquadramento();
  }
});

function mostrarAjuste(lista) {
  const chip = $('chipAjuste');
  const encolhidos = (lista || []).filter((a) => a.para < a.de - 1);
  const estourou = (lista || []).filter((a) => !a.coube);

  if (estourou.length) {
    chip.textContent = `${estourou[0].slot || 'texto'} não cabe — encurte a frase`;
    chip.className = 'chip estourou';
    return;
  }
  if (encolhidos.length) {
    const a = encolhidos[0];
    chip.textContent = `${a.slot || 'texto'} reduzido para caber (${Math.round(a.de)}→${Math.round(a.para)}px)`;
    chip.className = 'chip atencao';
    return;
  }
  chip.className = 'chip escondido';
}

addEventListener('resize', ajustarEscala);

/**
 * Onde o bloco de texto se apoia, em pixels da arte.
 *
 * `base` devolve null de propósito: aí vale a âncora que o template traz do
 * Figma (1155 no Modelo 01, 1184 no Modelo 02). Fixar um número aqui faria a
 * capa sair diferente do modelo sem ninguém pedir.
 */
/**
 * O enquadramento como o núcleo espera: zoom em fator, posição em porcentagem.
 * A tela fala em 100–300% porque é o que se entende num controle; o CSS quer 1–3.
 */
/** A chave é cliente + modelo: o tamanho certo depende dos dois. */
function chaveCorpos() {
  return `corpos:${estado.slug}:${estado.modelo?.codigo || ''}`;
}

function guardarCorpos() {
  if (!estado.slug || !estado.modelo) return;
  // no carrossel o tamanho é do CARD (29/09/2026): não vira o padrão do cliente + modelo
  if (estado.modelo.tipo === 'carrossel') return;
  localStorage.setItem(chaveCorpos(), JSON.stringify(estado.corpos));
}

function lerCorpos() {
  try {
    estado.corpos = JSON.parse(localStorage.getItem(chaveCorpos()) || '{}') || {};
  } catch {
    estado.corpos = {};
  }
}

/**
 * Peso da fonte por texto (25/09/2026). Ele reclamou que "todas as fontes estão vindo em bold"
 * e pediu "as variações da fonte disponíveis: regular, light, bold". Vale para a peça inteira
 * (como o tamanho) e fica lembrado por cliente + modelo.
 */
const NOME_DO_PESO = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };

function chavePesos() {
  return `pesos:${estado.slug}:${estado.modelo?.codigo || ''}`;
}

function lerPesos() {
  try {
    estado.pesos = JSON.parse(localStorage.getItem(chavePesos()) || '{}') || {};
  } catch {
    estado.pesos = {};
  }
}

/**
 * O peso só no TRECHO selecionado (30/09/2026, "selecionar o texto e apertar o peso e só mudar
 * aquela frase selecionada"). Com parte do campo selecionada, o botão de peso marca aquele trecho
 * — [700]trecho[/] — em vez de mudar a linha inteira; "padrão" com trecho selecionado tira a marca
 * dele. Sem seleção, o de sempre. Devolve true se tratou como trecho.
 */
// a marca inteira do trecho (peso, cor, sublinhado, tamanho) e o fecho — a mesma gramática do motor
const RE_MARCA_DO_TRECHO = /\[(?:[1-9]00)?(?: ?(?:[a-z][a-z0-9_]*\|)?#[0-9a-fA-F]{6})?(?: ?_)?(?: ?%\d{2,3})?\]|\[\/\]/g;

/**
 * Muda a marca do trecho selecionado, sem perder o resto dela (23/10/2026): o peso, a cor, o sublinhado e o
 * tamanho moram na mesma marca — `[700 #ffd400 _ %80]trecho[/]`. `mudar(partes)` devolve as partes novas.
 * A seleção que já começa com uma marca é lida (clicar de novo em A+ soma em cima do que já tinha). Devolve
 * o trecho limpo, ou null quando não há trecho selecionado.
 */
function mudarMarcaDoTrecho(campo, mudar) {
  if (!campo || campo.selectionStart === campo.selectionEnd) return null;
  const v = campo.value;
  const [ini, fim] = [campo.selectionStart, campo.selectionEnd];
  const sel = v.slice(ini, fim);
  const trecho = sel.replace(RE_MARCA_DO_TRECHO, ''); // não aninha marca dentro de marca
  if (!trecho.trim()) return null;
  const marca = /^\[([^\]]*)\]/.exec(sel)?.[1] || '';
  const partes = mudar({
    peso: /(?:^| )([1-9]00)(?= |$)/.exec(marca)?.[1] || null,
    cor: /(?:[a-z][a-z0-9_]*\|)?#[0-9a-fA-F]{6}/.exec(marca)?.[0] || null,
    sublinhado: /(?:^| )_(?= |$)/.test(marca),
    tamanho: Number(/%(\d{2,3})/.exec(marca)?.[1]) || 100,
  });
  const nova = [partes.peso, partes.cor, partes.sublinhado ? '_' : '', partes.tamanho && partes.tamanho !== 100 ? `%${partes.tamanho}` : ''].filter(Boolean).join(' ');
  const novo = nova ? `[${nova}]${trecho}[/]` : trecho;
  campo.value = v.slice(0, ini) + novo + v.slice(fim);
  campo.setSelectionRange(ini, ini + novo.length);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  return trecho;
}

function pesoNoTrecho(campo, peso) {
  const trecho = mudarMarcaDoTrecho(campo, (p) => ({ ...p, peso: peso || null }));
  if (trecho === null) return false;
  recado(peso ? `Peso ${NOME_DO_PESO[peso] || peso} só em “${trecho.slice(0, 40)}”.` : `“${trecho.slice(0, 40)}” volta ao peso da linha.`);
  return true;
}

/**
 * O TAMANHO só do trecho selecionado (23/10/2026, "selecionar o texto na caixa de texto e diminuir só aquele
 * tamanho de texto, só diminuir ou aumentar! igual e feito no peso"). Cada clique soma ou tira 10% do
 * tamanho da linha (de 30% a 300%); 100% tira a marca de tamanho.
 */
const PASSO_DO_TRECHO = 10;
function tamanhoNoTrecho(slot, sinal) {
  const campo = document.querySelector(`#campos [data-slot="${slot}"]`);
  let final = 100;
  const trecho = mudarMarcaDoTrecho(campo, (p) => {
    final = Math.min(300, Math.max(30, p.tamanho + sinal * PASSO_DO_TRECHO));
    return { ...p, tamanho: final };
  });
  if (trecho === null) {
    recado('Selecione no campo de texto o trecho que vai mudar de tamanho e clique em A− ou A+.', 'atencao');
    return;
  }
  recado(final === 100 ? `“${trecho.slice(0, 40)}” volta ao tamanho da linha.` : `“${trecho.slice(0, 40)}” com ${final}% do tamanho da linha.`);
}

function mudarPeso(slot, peso) {
  if (pesoNoTrecho(document.querySelector(`#campos [data-slot="${slot}"]`), peso)) return;
  if (peso) estado.pesos[slot] = peso;
  else delete estado.pesos[slot];
  agendarRascunho();
  // no carrossel o peso é do CARD (29/09/2026): não vira o padrão do cliente + modelo
  if (estado.modelo?.tipo !== 'carrossel') try {
    localStorage.setItem(chavePesos(), JSON.stringify(estado.pesos));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  // Remonta em vez de mandar mensagem: peso que só existe como "extra" só é embutido na peça
  // que o pede, então a prévia precisa vir de novo com o arquivo dele.
  void montarVivo();
}

/**
 * Uma fileira de botões por texto, com os pesos que a fonte DAQUELE texto tem cadastrados — só
 * o que muda alguma coisa. Se o Google Fonts tem mais pesos da família, um botão os traz.
 * Fonte comprada (Aeonik) não está no Google: aí só aparecem os pesos que já existem.
 */
async function desenharPesos() {
  const doc = $('palcoVivo').contentDocument;
  if (!doc || !estado.slug) return;
  if (estado.pesosDaMarcaDe !== estado.slug) {
    estado.pesosDaMarca = (await tentar(() => window.gerador.pesosDaMarca(estado.slug), 'pesos da fonte')) || {};
    estado.pesosDaMarcaDe = estado.slug;
  }
  for (const linha of document.querySelectorAll('[data-pesos-slot]')) {
    const slot = linha.dataset.pesosSlot;
    const el = doc.querySelector(`[data-slot="${slot}"]`);
    linha.innerHTML = '';
    if (!el) continue;
    const estilo = getComputedStyle(el);
    const familia = estilo.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    const fonte = estado.pesosDaMarca[familia];
    // o tamanho do TRECHO selecionado (23/10/2026): vale para qualquer fonte, e fica no começo da fileira
    const rotT = document.createElement('span');
    rotT.textContent = 'trecho';
    rotT.title = 'Selecione parte do texto no campo e clique: só aquele trecho muda de tamanho';
    linha.appendChild(rotT);
    for (const [txt, sinal, dica] of [['A−', -1, 'Diminui só o trecho selecionado (10% por clique)'], ['A+', 1, 'Aumenta só o trecho selecionado (10% por clique)']]) {
      const b = document.createElement('button');
      b.textContent = txt;
      b.title = dica;
      b.dataset.tamanhoTrecho = String(sinal);
      // o clique não tira a seleção do campo (o mousedown no botão roubaria o foco antes)
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => tamanhoNoTrecho(slot, sinal);
      linha.appendChild(b);
    }
    if (!fonte) continue;
    const atual = estado.pesos[slot] || Number(estilo.fontWeight);
    const rot = document.createElement('span');
    rot.textContent = 'peso';
    linha.appendChild(rot);
    for (const peso of fonte.tem) {
      const b = document.createElement('button');
      b.textContent = NOME_DO_PESO[peso] || String(peso);
      b.title = `${familia} ${peso}`;
      b.dataset.peso = peso;
      b.className = peso === atual ? 'principal' : '';
      b.onclick = () => mudarPeso(slot, peso);
      linha.appendChild(b);
    }
    if (estado.pesos[slot]) {
      const volta = document.createElement('button');
      volta.textContent = 'padrão';
      volta.title = 'volta ao peso que o modelo usa';
      volta.onclick = () => mudarPeso(slot, null);
      linha.appendChild(volta);
    }
    const faltam = (fonte.noGoogle || []).filter((p) => !fonte.tem.includes(p));
    if (faltam.length) {
      const mais = document.createElement('button');
      mais.textContent = `+ ${faltam.map((p) => NOME_DO_PESO[p]).join(', ')}`;
      mais.title = `Baixa do Google Fonts os pesos que faltam da ${familia}`;
      mais.onclick = async () => {
        mais.disabled = true;
        mais.textContent = 'baixando…';
        const novos = await tentar(() => window.gerador.baixarPesos(familia), 'baixar pesos');
        estado.pesosDaMarcaDe = null;
        if (novos) recado(`${familia}: ${novos.length} peso(s) novo(s).`, 'bom');
        await desenharPesos();
      };
      linha.appendChild(mais);
    }
  }
}

function enquadramentoPedido() {
  const e = estado.enquadramento || ENQUADRAMENTO_PADRAO;
  return { zoom: e.zoom / 100, x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0, giro: e.giro || 0, ...(e.fundo ? { fundo: e.fundo } : {}) };
}

function desenharEnquadramento({ enviar = true } = {}) {
  const e = enquadramentoDoAlvo();
  $('fotoZoom').value = e.zoom;
  $('fotoX').value = e.x;
  $('fotoY').value = e.y;
  $('fotoZoomValor').textContent = e.zoom + '%';
  $('fotoXValor').textContent = e.x + '%';
  $('fotoYValor').textContent = e.y + '%';
  $('fotoDx').value = e.dx || 0;
  $('fotoDy').value = e.dy || 0;
  $('fotoDxValor').textContent = (e.dx || 0) + '%';
  $('fotoDyValor').textContent = (e.dy || 0) + '%';
  $('fotoGiro').value = e.giro || 0;
  $('fotoGiroValor').textContent = (e.giro || 0) + '°';

  // Até onde o zoom aguenta: a capa tem 1080px, então uma foto de 2160px suporta
  // 200% sem esticar. Acima disso o pixel aparece — e o aviso é melhor que o
  // limite, porque às vezes a foto ruim é a única que existe.
  $('enquadraResumo').textContent = `${e.zoom}% · ↔ ${e.x}% · ↕ ${e.y}%`;
  if (estado.vivoPronto) desenharAlinhar(); // o alvo "Foto" diz qual foto (a 1ª ou a 2ª)

  // a medida de nitidez é da foto 1 (é a que a prévia mede)
  const nitido = estado.fotoLargura && estado.fotoAlvo === 1 ? Math.floor((estado.fotoLargura / 1080) * 100) : null;
  const zoomValor = $('fotoZoomValor');
  zoomValor.style.color = nitido && e.zoom > Math.max(nitido, 100) ? 'var(--erro)' : '';
  zoomValor.title = nitido
    ? `a foto tem ${estado.fotoLargura}px; nítida até ${Math.max(nitido, 100)}%`
    : '';
  if (enviar && estado.vivoPronto) {
    $('palcoVivo').contentWindow?.postMessage(
      { tipo: 'enquadramento', valor: { zoom: e.zoom / 100, x: e.x, y: e.y, dx: e.dx || 0, dy: e.dy || 0, giro: e.giro || 0, fundo: e.fundo || 'desfocado' }, foto: estado.fotoAlvo },
      '*',
    );
  }
  if (typeof desenharTamanhoDaFoto === 'function' && $('emVoltaFoto')) desenharTamanhoDaFoto();
}

function mudarEnquadramento(campo, valor) {
  agendarRascunho();
  if (estado.fotoAlvo > 1) {
    const k = estado.fotoAlvo;
    // "Foto 2 (igual à 1)" ainda não tem arquivo próprio: nasce com a foto 1, como no arrasto da
    // prévia. Sem arquivo ela era descartada no pedido, e o zoom valia só até a próxima remontagem.
    const f = estado.fotosExtras[k]?.foto ? estado.fotosExtras[k] : { ...(estado.fotosExtras[k] || {}), foto: estado.foto, rotulo: 'a mesma da foto 1' };
    estado.fotosExtras[k] = { ...f, enquadramento: { ...(f.enquadramento || ENQUADRAMENTO_PADRAO), [campo]: Number(valor) } };
    desenharEnquadramento();
    return;
  }
  estado.enquadramento = { ...(estado.enquadramento || ENQUADRAMENTO_PADRAO), [campo]: Number(valor) };
  if (estado.slug) {
    const { dx: _dx, dy: _dy, giro: _g, ...mira } = estado.enquadramento; // o deslize e o giro são só desta foto
    localStorage.setItem('enquadramento:' + estado.slug, JSON.stringify(mira));
  }
  desenharEnquadramento();
}

/** Girar a foto (16/10/2026): de 90 em 90 pelos botões; o ajuste fino é a régua (−180° a 180°). */
function girarFoto(passo) {
  const atual = Number(enquadramentoDaFotoAlvo().giro) || 0;
  let novo = passo === 0 ? 0 : atual + passo;
  if (novo > 180) novo -= 360;
  if (novo < -180) novo += 360;
  proximoRotulo = novo ? `Girar a foto ${novo}°` : 'Foto sem giro';
  mudarEnquadramento('giro', novo);
}
$('btGirarEsq').onclick = () => girarFoto(-90);
$('btGirarDir').onclick = () => girarFoto(90);

for (const [campo, id] of [['zoom', 'fotoZoom'], ['x', 'fotoX'], ['y', 'fotoY'], ['dx', 'fotoDx'], ['dy', 'fotoDy'], ['giro', 'fotoGiro']]) {
  // `input` e não `change`: o ajuste se faz OLHANDO, arrastando o controle — com
  // change a prévia só mudava ao soltar e não havia como mirar nada.
  $(id).oninput = () => mudarEnquadramento(campo, $(id).value);
}

/**
 * Tamanho da foto (15/10/2026): "Inteira" afasta até a foto caber toda no recorte (o zoom do `contain`
 * em relação ao `cover`); "Preencher" volta a 100%. Abaixo de 100%, "em volta" escolhe a foto
 * desfocada (o padrão) ou a cor da marca.
 */
async function medidasDaFotoAlvo() {
  const k = estado.fotoAlvo || 1;
  const caminho = k > 1 ? estado.fotosExtras[k]?.foto || estado.foto : estado.foto;
  if (k === 1 && estado.fotoMedidas?.largura) return { w: estado.fotoMedidas.largura, h: estado.fotoMedidas.altura };
  if (!caminho || caminho === 'auto') return null;
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => ok(null); i.src = arquivoUrl(caminho); });
}
function caixaDaFotoAlvo() {
  const k = estado.fotoAlvo || 1;
  const d = $('palcoVivo').contentDocument;
  const el = d?.querySelector(`[data-foto="${k}"]`) || (k === 1 ? d?.querySelector('body > .foto') : null);
  return el ? { W: el.offsetWidth, H: el.offsetHeight } : { W: estado.modelo?.largura || 1080, H: estado.modelo?.altura || 1350 };
}
function enquadramentoDaFotoAlvo() {
  const k = estado.fotoAlvo || 1;
  return (k > 1 ? estado.fotosExtras[k]?.enquadramento : estado.enquadramento) || ENQUADRAMENTO_PADRAO;
}
function desenharTamanhoDaFoto() {
  const e = enquadramentoDaFotoAlvo();
  const afastada = Number(e.zoom) < 100;
  $('emVoltaFoto').classList.toggle('escondido', !afastada);
  for (const b of document.querySelectorAll('#emVoltaFoto [data-fundo]')) b.classList.toggle('on', (e.fundo || 'desfocado') === b.dataset.fundo);
  $('btFotoPreencher').classList.toggle('on', Number(e.zoom) === 100);
}
$('btFotoInteira').onclick = async () => {
  const m = await medidasDaFotoAlvo();
  if (!m) return recado('Escolha uma foto primeiro.', 'atencao');
  const { W, H } = caixaDaFotoAlvo();
  const cover = Math.max(W / m.w, H / m.h);
  const contain = Math.min(W / m.w, H / m.h);
  const zoom = Math.max(30, Math.min(100, Math.floor((contain / cover) * 100)));
  mudarEnquadramento('x', 50); mudarEnquadramento('y', 50); mudarEnquadramento('dx', 0); mudarEnquadramento('dy', 0);
  mudarEnquadramento('zoom', zoom);
  desenharTamanhoDaFoto();
  recado(zoom >= 100 ? 'A foto já tem a proporção do card: inteira é preencher.' : `Foto inteira (${zoom}%). Em volta: ${(enquadramentoDaFotoAlvo().fundo || 'desfocado') === 'cor' ? 'a cor da marca' : 'a foto desfocada'}.`);
};
$('btFotoPreencher').onclick = () => { mudarEnquadramento('zoom', 100); desenharTamanhoDaFoto(); };
for (const b of document.querySelectorAll('#emVoltaFoto [data-fundo]')) {
  b.onclick = () => {
    const k = estado.fotoAlvo || 1;
    if (k > 1) { const f = estado.fotosExtras[k]; if (f) f.enquadramento = { ...(f.enquadramento || ENQUADRAMENTO_PADRAO), fundo: b.dataset.fundo }; }
    else estado.enquadramento = { ...(estado.enquadramento || ENQUADRAMENTO_PADRAO), fundo: b.dataset.fundo };
    agendarRascunho();
    desenharEnquadramento();
    desenharTamanhoDaFoto();
  };
}

$('btEnquadrarPadrao').onclick = () => {
  if (estado.fotoAlvo > 1) {
    const f = estado.fotosExtras[estado.fotoAlvo];
    if (f) f.enquadramento = { ...ENQUADRAMENTO_PADRAO };
    desenharEnquadramento();
    return;
  }
  estado.enquadramento = { ...ENQUADRAMENTO_PADRAO };
  if (estado.slug) localStorage.removeItem('enquadramento:' + estado.slug);
  desenharEnquadramento();
};

/**
 * Põe o rosto no alvo APRENDIDO deste cliente.
 *
 * 🔴 O autor mostrou as três capas da Dra. Exemplo e disse "veja como sempre
 * posiciono o rosto dela centralizado". Medidas com detecção de rosto, as três
 * deram ↔54,3% ↕41,6% com o rosto ocupando 31,8% da capa — 3% de dispersão. Ou
 * seja: existe régua, ela é dele, e estava só na cabeça dele.
 *
 * Então o alvo não é um número que eu escolhi: é a mediana do que ele fez. E cada
 * capa nova entra na conta.
 */
// Epic 005: no PC com Windows não há o detector de rosto (Vision da Apple)
// — os botões somem lá (controle que não funciona é defeito) e o enquadramento é à mão.
let ehMac = true;
window.gerador.plataforma().then((p) => {
  ehMac = p === 'darwin';
  if (!ehMac) for (const id of ['btEnquadrarRosto2']) document.getElementById(id)?.classList.add('escondido');
}).catch(() => {});

async function enquadrarPeloRosto({ silencioso = false } = {}) {
  if (!ehMac) return false;
  const onde = ondeEstou();
  const r = await tentar(
    () => window.gerador.enquadrarRosto(estado.slug, estado.foto, medidasDoModelo()),
    'enquadrar pelo rosto',
  );
  if (!r) return false;
  if (!r.ok) {
    if (!silencioso) recado(r.motivo, 'atencao');
    return false;
  }
  // A detecção terminou com OUTRO card (ou outra foto) na tela: o corte é do card de origem. Antes
  // ele virava o corte do card que estava na tela, e o de origem nunca mais era enquadrado.
  if (onde.slug !== estado.slug || onde.quadro !== estado.quadroAtivo || onde.foto !== estado.foto) {
    const q = onde.slug === estado.slug && onde.n === estado.quadros.length ? estado.quadros[onde.quadro] : null;
    if (q && q.foto === onde.foto) q.enquadramento = { zoom: Math.round(r.zoom * 100), x: Math.round(r.x), y: Math.round(r.y), dx: 0, dy: 0 };
    return false;
  }

  estado.enquadramento = {
    zoom: Math.round(r.zoom * 100),
    x: Math.round(r.x),
    y: Math.round(r.y),
  };
  if (estado.slug) {
    localStorage.setItem('enquadramento:' + estado.slug, JSON.stringify(estado.enquadramento));
  }
  desenharEnquadramento();

  const a = r.alvo;
  const quanto = a.aprovadas ? `${a.aprovadas} aprovada(s)` : `${a.amostras} capa(s)`;
  recado(
    `Rosto no alvo aprendido de ${quanto} deste cliente (↔${a.cx}% ↕${a.cy}%)` +
      (r.limitado ? ` — ${r.limitado}, cheguei perto` : ''),
    r.limitado ? 'atencao' : 'bom',
  );
  return true;
}

$('btEnquadrarRosto2').onclick = () => void enquadrarPeloRosto();

function ancoraDaPosicao() {
  if (estado.posicaoBloco === 'topo') return 300;
  if (estado.posicaoBloco === 'meio') return 820;
  return null;
}

// ------------------------------------------------------------------- demanda

async function puxarDemanda(entrada) {
  abrindoDemanda += 1;
  try {
    return await puxarDemandaDeFato(entrada);
  } finally {
    abrindoDemanda -= 1;
  }
}

async function puxarDemandaDeFato(entrada) {
  // O modelo vai junto: é ele que diz quantos campos existem e o limite de cada
  // um, e sem isso não há como sugerir a divisão da frase.
  const meu = ++pedidoDemanda;
  const velha = () => meu !== pedidoDemanda;
  // Ele abriu esta demanda: se ela está na fila do lote, a fila pula (Story 9.2a). Antes do `await`
  // do canal `demanda`, senão a fila podia começar a prepará-la enquanto a tela puxava a tarefa.
  window.gerador.loteEleAbriu?.(entrada)?.catch?.(() => {});
  const d = await tentar(
    // `doClique`: o canal escolhe o modelo pela regra do núcleo, e o clique dele num modelo manda (9.1b)
    () => window.gerador.demanda(entrada, estado.modelo?.codigo, { doClique: estudioVeioDeCliqueEmModelo }),
    'puxar a demanda',
  );
  if (!d || velha()) return;

  // a peça que estava na tela grava o rascunho DELA antes de dar lugar a esta
  if (estudioPronto && rascunhoAgendado) await salvarRascunhoJa();
  if (velha()) return;
  zerarPeca();
  estado.demanda = d;
  desenharEnvioDoEspaco(); // a do Cadu não avisa o ClickUp
  $('tarefa').value = d.id || '';
  recolherDemanda(d);
  $('listaCapas').innerHTML = '';

  const partes = [d.nome];
  if (!d.titulo) partes.push('⚠ sem seção "TÍTULO DA CAPA" na descrição');
  if (!d.slug) partes.push(`⚠ "${d.cliente}" não está cadastrado aqui`);
  $('infoDemanda').textContent = partes.join(' · ');
  desenharLinksDaDemanda(d);

  if (d.slug && d.slug !== estado.slug) {
    estado.slug = d.slug;
    $('cliente').value = d.slug;
    desenharSeletorDeModelos();
    if ($('modelo').value !== estado.modelo?.codigo) await trocarModelo();
    estado.foto = 'auto';
    await carregarCliente();
    if (velha()) return;
  }
  // sem data na demanda o campo fica vazio (= hoje), nunca com a data da demanda anterior
  $('data').value = d.dataPostagem || '';

  // O MODELO que o canal escolheu pela regra do núcleo (Story 9.1b, 20/10/2026): do tipo da peça
  // (1.6), que serve ao cliente, o próprio dele primeiro, o mais aprovado que não é o último (1.7),
  // e o clique dele num modelo mandando — a mesma função do lote (`src/core/escolher-modelo.js`).
  // A tela só aplica; não decide nada (teste: test/tela-sem-regra-do-modelo.test.js).
  // Só troca se o escolhido está na lista da tela: puxar a demanda antes de a lista carregar
  // quebrava em trocarModelo (achado na sonda do material, 29/09/2026).
  const escolhido = d.modeloEscolhido;
  if (escolhido && escolhido !== estado.modelo?.codigo && estado.modelos?.some((m) => m.codigo === escolhido)) {
    $('modelo').value = escolhido;
    await trocarModelo();
    if (velha()) return;
  }
  const parteDoModelo = partes.length; // o lote troca esta parte pelo porquê dele (abaixo)
  if (escolhido && estado.modelo?.codigo === escolhido && d.porqueDoModelo) {
    partes.push(`modelo ${estado.modelo.nome.split('—')[0].trim()} (${d.porqueDoModelo})`);
    $('infoDemanda').textContent = partes.join(' · ');
  }

  // O rascunho desta demanda vence a copy: ele já tinha trabalhado nela (29/09/2026).
  const rascunho = await window.gerador.rascunhoLer({ tarefa: d.id }).catch(() => null);
  if (velha()) return;
  // Montada pelo LOTE (Story 9.1b): abre direto, sem "continuar ou descartar" — ele confere e ajusta.
  // Abrir não regrava (`aplicarRascunho` roda com `restaurandoRascunho`): o arquivo segue do lote até
  // ele mexer, e aí `fotografarRascunho` grava sem `origem` — a peça passa a ser dele.
  if (rascunho?.origem === 'lote' && !ajustandoPeca) {
    await aplicarRascunho(rascunho, { doLote: true });
    if (velha()) return;
    loteIntocado = true;
    // o modelo é o que o LOTE escolheu, com o porquê dele ("tpl-x: mais aprovado…"), não o do canal agora
    const doLote = String(rascunho.lote?.escolhas?.modelo || '').replace(/^[^:]+:\s*/, '');
    if (doLote && estado.modelo) partes.splice(parteDoModelo, partes.length > parteDoModelo ? 1 : 0, `modelo ${estado.modelo.nome.split('—')[0].trim()} (${doLote})`);
    partes.push('montada pelo lote');
    $('infoDemanda').textContent = partes.join(' · ');
    comecarHistorico();
    return;
  }
  if (rascunho && (await perguntarRascunho(rascunho)) === 'continuar') {
    await aplicarRascunho(rascunho);
    if (velha()) return;
    partes.push('rascunho restaurado');
    $('infoDemanda').textContent = partes.join(' · ');
    comecarHistorico();
    return;
  }

  // A frase dividida entre os campos, conforme o modelo. Sugestão: o corte
  // acerta a virada quando ela existe ("A massa que descansava virou | a curva
  // que faltava") e cai no razoável quando não existe.
  // Carrossel: um quadro por card da copy, cada um com a foto do próprio card (Story 1.6).
  if (estado.modelo?.tipo === 'carrossel' && d.sugestoesQuadros?.length) {
    // o card que pede imagem de fora começa com a imagem-espaço "FOTO A DEFINIR" (21/10/2026): nunca
    // herda a foto do cliente; a conferência acusa erro até ele pôr a foto
    const deFora = (i) => d.quadrosFotoPedida?.[i]?.tipo === 'fora' && !d.fotosQuadros?.[i];
    estado.quadros = d.sugestoesQuadros.map((valores, i) => ({
      valores,
      foto: d.quadrosSoTexto?.[i] ? null : deFora(i) ? d.fotoVagaCaminho || null : d.fotosQuadros?.[i] || null,
      soTexto: !!d.quadrosSoTexto?.[i],
      ...(deFora(i) && !d.quadrosSoTexto?.[i] ? { fotoVaga: d.quadrosFotoPedida[i].texto } : {}),
    }));
    await marcarSoTextoDoModelo();
    if (velha()) return;
    // o modelo pode ter trocado depois que a copy foi dividida (o sugerido, o mais usado do
    // cliente): os campos dele são outros, e o card abria vazio (07/10/2026)
    await reencaixarCopy();
    if (velha()) return;
    estado.quadroAtivo = 0;
    mostrarQuadro(0);
    partes.push(`${estado.quadros.length} quadros da copy — confira cada um`);
    for (const a of d.avisosQuadros || []) partes.push(`⚠ ${a}`);
    $('infoDemanda').textContent = partes.join(' · ');
  } else if (d.sugestao && Object.keys(d.sugestao).length) {
    for (const [slot, texto] of Object.entries(d.sugestao)) {
      const campo = document.querySelector(`#campos [data-slot="${slot}"]`);
      if (!campo) continue;
      campo.value = texto;
      campo.dispatchEvent(new Event('input'));
    }
    partes.push('frase dividida — confira o corte');
    $('infoDemanda').textContent = partes.join(' · ');
  } else if (d.titulo) {
    const primeiro = document.querySelector('#campos [data-slot]');
    if (primeiro) {
      primeiro.value = d.titulo;
      primeiro.dispatchEvent(new Event('input'));
    }
  }
  // A FOTO que a copy escolheu. Quando ela vem no briefing, a capa nasce montada:
  // era o pedido do autor — "quando for assim é bom já vir a capa junto na
  // demanda para gerar".
  if (d.fotoLocal?.caminho) {
    estado.foto = d.fotoLocal.caminho;
    const m = d.fotoLocal.medidas;
    $('fotoEscolhida').textContent =
      `foto da copy (${d.fotoLocal.de})${m?.largura ? ` · ${m.largura}×${m.altura}` : ''}`;
    estado.fotoLargura = m?.largura || null;
    partes.push('foto que a copy escolheu');
    $('infoDemanda').textContent = partes.join(' · ');
  } else if (d.fotoLocal?.erro) {
    partes.push(`⚠ não baixei a foto do briefing: ${d.fotoLocal.erro}`);
    $('infoDemanda').textContent = partes.join(' · ');
  }

  // Metade esquerda e metade direita na copy (29/09/2026): a foto já nasce montada lado a lado.
  estado.ladoALado = null;
  let montouLadoALado = false;
  if (estado.modelo?.tipo !== 'carrossel' && d.ladoALadoLocal?.esquerda) {
    montouLadoALado = await tentar(() => aplicarLadoALado(d.ladoALadoLocal), 'montar o lado a lado');
    if (velha()) return;
    if (montouLadoALado) {
      partes.push(`lado a lado da copy (${d.ladoALadoLocal.modo === 'rosto' ? 'metade do rosto de cada foto' : 'as duas fotos inteiras'})`);
      $('infoDemanda').textContent = partes.join(' · ');
    }
  } else if (d.fotosDaPasta && !montouLadoALado && !d.fotoLocal?.caminho && !(d.fotosQuadros || []).some(Boolean)) {
    // "usar as fotos dessa pasta" (30/09/2026): sorteia uma por card, evitando as já usadas
    const r = await tentar(() => distribuirFotosDaPasta(), 'sortear as fotos da pasta');
    if (velha()) return;
    if (r) { partes.push(r.resumo); $('infoDemanda').textContent = partes.join(' · '); }
  } else if (d.ladoALadoLocal?.erro) {
    partes.push(`⚠ não baixei as fotos do lado a lado: ${d.ladoALadoLocal.erro}`);
    $('infoDemanda').textContent = partes.join(' · ');
  }

  // Rosto no alvo aprendido, antes de montar: é o que faz a prévia nascer com o
  // enquadramento certo em vez de com o corte padrão do modelo. No lado a lado não: a imagem
  // montada já tem o tamanho da foto do modelo, e mexer no corte tiraria o meio do lugar.
  const enquadrou = montouLadoALado ? false : await enquadrarPeloRosto({ silencioso: true });
  if (velha()) return;
  await montarVivo();
  if (velha()) return;

  if (enquadrou) {
    partes.push('rosto no alvo aprendido');
    $('infoDemanda').textContent = partes.join(' · ');
  }

  // Layout com foto em cima e embaixo + material na tarefa: já monta (29/09/2026, "você tem que
  // já sugerir quais imagens vão em quadro"). Ele ajusta depois; o botão refaz.
  await desenharAlvosDeFoto();
  if (velha()) return;
  const material = materialDaDemanda();
  if (material && document.querySelectorAll('#alvoFoto [data-foto]').length >= 2) await montarComMaterial(material);
  if (velha()) return;
  comecarHistorico();
}

/**
 * O lado a lado (29/09/2026, demanda da Dra. Árvore: "metade esquerda (antes)" e "metade direita
 * (depois)" com os links). Desde 30/09/2026 são DUAS fotos editáveis — "preciso que seja
 * editável, que eu consiga ajustar as fotos tranquilamente": a esquerda é a foto 1, a direita a
 * foto 2, cada uma com o seu zoom e a sua posição (arrastar e a roda da prévia, ou os controles).
 * O render divide a área da foto (render.js, metadesDaFoto). Modos:
 *   - "rosto": cada foto cobre a área inteira e aparece a sua metade (o rosto dividido);
 *   - "lado": cada foto inteira na sua metade.
 * Só em peça única: no carrossel cada card já tem as suas fotos.
 */
const divisaoDaPeca = () => (estado.modelo?.tipo !== 'carrossel' && estado.ladoALado?.modo) || null;
const MEIO_DA_FOTO = { zoom: 100, x: 50, y: 30, dx: 0, dy: 0 };

async function aplicarLadoALado(l) {
  estado.ladoALado = { modo: l.modo === 'rosto' ? 'rosto' : 'lado' };
  estado.fotoAlvo = 1;
  estado.foto = l.esquerda;
  estado.enquadramento = { ...MEIO_DA_FOTO };
  estado.fotosExtras = { ...estado.fotosExtras, 2: { foto: l.direita, rotulo: 'direita (depois)', enquadramento: { ...MEIO_DA_FOTO } } };
  desenharEnquadramento({ enviar: false });
  $('fotoEscolhida').textContent = 'lado a lado';
  agendarRascunho();
  await desenharAlvosDeFoto();
  await montarVivo();
  recado('Lado a lado montado: arraste ou use a roda do mouse em cada metade da prévia para ajustar aquela foto.');
  return true;
}

/** Os botões do lado a lado: qual foto os controles ajustam, o modo, trocar os lados, uma foto só. */
function desenharAlvosDoLadoALado(alvo) {
  alvo.innerHTML = '';
  alvo.classList.remove('escondido');
  if (estado.fotoAlvo > 2) estado.fotoAlvo = 1;
  const botao = (texto, dica, acao, principal) => {
    const b = document.createElement('button');
    b.textContent = texto;
    b.title = dica;
    if (principal) b.className = 'principal';
    b.onclick = acao;
    alvo.append(b);
    return b;
  };
  for (const [k, nome] of [[1, 'Esquerda'], [2, 'Direita']]) {
    botao(`${nome} · foto ${k}`, 'Escolher foto, zoom e posição valem para esta metade', () => {
      estado.fotoAlvo = k;
      desenharAlvosDoLadoALado(alvo);
      desenharEnquadramento({ enviar: false });
    }, estado.fotoAlvo === k).dataset.foto = String(k);
  }
  const rosto = estado.ladoALado.modo === 'rosto';
  botao(rosto ? '⇆ As duas fotos inteiras' : '⇆ Metade do rosto de cada foto',
    rosto ? 'Cada foto inteira na sua metade' : 'Cada foto cobre a área toda e aparece a sua metade (o rosto dividido)',
    () => { estado.ladoALado = { modo: rosto ? 'lado' : 'rosto' }; agendarRascunho(); desenharAlvosDoLadoALado(alvo); void montarVivo(); });
  botao('⇄ Trocar os lados', 'A foto da esquerda vai para a direita e vice-versa, cada uma com o seu corte', () => {
    const d = estado.fotosExtras[2] || {};
    const esquerda = { foto: estado.foto, enquadramento: { ...(estado.enquadramento || MEIO_DA_FOTO) } };
    estado.foto = d.foto || estado.foto;
    estado.enquadramento = { ...(d.enquadramento || MEIO_DA_FOTO) };
    estado.fotosExtras = { ...estado.fotosExtras, 2: { ...d, foto: esquerda.foto, enquadramento: esquerda.enquadramento } };
    agendarRascunho();
    desenharEnquadramento({ enviar: false });
    void montarVivo();
  });
  botao('✕ Uma foto só', 'Desfaz o lado a lado: fica a foto da esquerda, inteira', () => {
    estado.ladoALado = null;
    delete estado.fotosExtras[2];
    estado.fotoAlvo = 1;
    agendarRascunho();
    void desenharAlvosDeFoto();
    desenharEnquadramento({ enviar: false });
    void montarVivo();
  });
}

/**
 * Os links da descrição da tarefa, fixos embaixo da demanda (29/09/2026). Pedido dele: "quando
 * tem o link do material na descrição é para estar acessível para visualizar". Antes o material
 * vinha num recado — e o recado seguinte (o das fontes, por exemplo) apagava o botão. Cada link
 * com o rótulo da origem, como no plugin do Figma; pasta ou arquivo do Drive ganha "Ver aqui".
 */
function botaoDeLink(texto, acao, dica) {
  const b = document.createElement('button');
  b.textContent = texto;
  b.onclick = acao;
  if (dica) b.title = dica;
  return b;
}
function desenharLinksDaDemanda(d) {
  const alvo = $('linksDemanda');
  alvo.innerHTML = '';
  const links = d?.todosOsLinks || [];
  alvo.classList.toggle('escondido', !links.length && !d?.referencia);
  if (d?.referencia) {
    const r = document.createElement('div');
    r.className = 'subtitulo';
    r.textContent = `Referência: ${d.referencia}`;
    alvo.append(r);
  }
  const PAPEL = { material: 'Material', referencia: 'Referência' };
  for (const l of links) {
    const linha = document.createElement('div');
    linha.className = 'linha solta';
    const rotulo = PAPEL[l.papel] ? `${PAPEL[l.papel]} · ${l.rotulo}` : l.rotulo;
    linha.append(botaoDeLink(`${rotulo} ↗`, () => window.gerador.abrirLink(l.url), l.url));
    if (l.tipo === 'pasta' || l.tipo === 'arquivo') {
      const ver = botaoDeLink('Ver aqui', () => void abrirFolhaMaterial(l, d));
      ver.className = 'principal';
      linha.append(ver);
    }
    alvo.append(linha);
  }
  if (d?.fotosDaPasta) {
    alvo.classList.remove('escondido');
    const linha = document.createElement('div');
    linha.className = 'linha solta';
    linha.id = 'linhaFotosDaPasta';
    linha.append(
      botaoDeLink('Sortear de novo', () => void tentar(() => distribuirFotosDaPasta({ deNovo: true }), 'sortear as fotos'), 'Outra combinação das fotos da pasta da copy, em todos os cards'),
      botaoDeLink(estado.modelo?.tipo === 'carrossel' ? 'Outra foto neste card' : 'Outra foto', () => void tentar(() => outraFotoDaPasta(), 'trocar a foto'), 'Uma foto da mesma pasta que não está em nenhum card'),
    );
    alvo.append(linha);
  }
  desenharComentarios(d, alvo);
}

/** Baixa a foto do Drive e anota de qual arquivo ela veio (para o "já usada"). */
async function baixarDoDrive(pedido) {
  const local = await window.gerador.baixarDoMaterial(pedido);
  if (local && pedido.id) estado.fotosDoDrive[local] = pedido.id;
  return local;
}

/** Os ids do Drive das fotos que a peça usa agora (a 1ª e as extras, em todos os cards). */
function idsDoDriveEmUso() {
  const caminhos = new Set();
  const juntar = (dono) => { if (dono?.foto) caminhos.add(dono.foto); for (const x of Object.values(dono?.fotosExtras || {})) if (x?.foto) caminhos.add(x.foto); };
  if (estado.quadros.length) estado.quadros.forEach(juntar);
  juntar({ foto: estado.foto, fotosExtras: estado.fotosExtras });
  return [...new Set([...caminhos].map((c) => estado.fotosDoDrive[c]).filter(Boolean))];
}

const dataCurta = (q) => (q ? String(q).slice(8, 10) + '/' + String(q).slice(5, 7) : '');

/** A pasta da copy: as fotos (uma vez por demanda) e as já usadas em outras peças do cliente. */
async function fotosDaPastaDaCopy() {
  if (!estado.fotosDaPasta) {
    const imagens = (await window.gerador.arquivosDoMaterial({ url: estado.demanda.fotosDaPasta.url })).filter((a) => a.tipo === 'imagem');
    if (!imagens.length) throw new Error('a pasta da copy não tem foto');
    const usadas = await window.gerador.fotosJaUsadas({ slug: estado.slug, excetoTarefa: estado.demanda?.id }).catch(() => ({}));
    estado.fotosDaPasta = { imagens, usadas };
  }
  return estado.fotosDaPasta;
}

/** Os links de "Fotos no Drive" do cadastro do cliente (um por linha). */
function pastasDeFotosDoCliente() {
  return String(estado.cliente?.tokens?.drive?.fotos || '').split('\n').map((l) => l.trim()).filter(Boolean);
}

/**
 * As fotos das pastas CADASTRADAS do cliente (07/10/2026, o que ele fez no plugin do Figma: "quem
 * tem pasta no Drive cadastrada libera um botão que traz pro carrossel fotos aleatórias"). Todas
 * as pastas juntas, sem repetir arquivo; uma vez por cliente aberto. 🔴 Só o cadastro vale aqui —
 * a Fotos-Cliente-Clínica achada pelo caminho não libera o botão.
 */
async function fotosDasPastasDoCliente() {
  if (estado.fotosDoCliente?.slug !== estado.slug) {
    const vistos = new Set();
    const imagens = [];
    for (const url of pastasDeFotosDoCliente()) {
      for (const a of await window.gerador.arquivosDoMaterial({ url })) {
        if (a.tipo !== 'imagem' || vistos.has(a.id)) continue;
        vistos.add(a.id);
        imagens.push(a);
      }
    }
    if (!imagens.length) throw new Error('as pastas cadastradas do cliente não têm foto');
    const usadas = await window.gerador.fotosJaUsadas({ slug: estado.slug, excetoTarefa: estado.demanda?.id }).catch(() => ({}));
    estado.fotosDoCliente = { slug: estado.slug, imagens, usadas };
  }
  return estado.fotosDoCliente;
}

/** O botão de sortear só existe para quem tem pasta cadastrada. */
function desenharSortearDoCliente() {
  const b = $('btSortearCliente');
  const tem = pastasDeFotosDoCliente().length > 0;
  b.classList.toggle('escondido', !tem);
  b.textContent = estado.modelo?.tipo === 'carrossel' ? 'Sortear nos cards' : 'Sortear foto';
}

/**
 * "Usar as fotos dessa pasta" (30/09/2026, demanda da Dra. Exemplo): uma foto sorteada por card —
 * nunca a que outra peça do cliente já usou, enquanto houver; se precisar repetir, avisa qual e
 * quando. "Sortear de novo" refaz; "Outra foto neste card" troca só um. Cada foto segue
 * ajustável (e trocável à mão) como sempre.
 */
async function distribuirFotosDaPasta({ deNovo = false, fonte = 'copy' } = {}) {
  const doCliente = fonte === 'cliente';
  const deOnde = doCliente ? 'das pastas do cliente' : 'da pasta da copy';
  const { imagens, usadas } = doCliente ? await fotosDasPastasDoCliente() : await fotosDaPastaDaCopy();
  recado(`Sorteando as fotos ${deOnde} (${imagens.length})…`, 'atencao');
  guardarQuadroAtual();
  const carrossel = estado.modelo?.tipo === 'carrossel' && estado.quadros.length;
  // card só texto não recebe foto (01/10/2026)
  const comFoto = carrossel ? estado.quadros.map((q, i) => (q.soTexto ? -1 : i)).filter((i) => i >= 0) : [0];
  const n = comFoto.length;
  const escolhidas = sorteioFotos.sortear(imagens, n, { usadas });
  const onde = ondeEstou();
  for (const [j, f] of escolhidas.entries()) {
    const i = comFoto[j];
    const local = await baixarDoDrive({ tarefa: estado.demanda?.id, id: f.id, nome: f.nome });
    // a peça mudou enquanto baixava: as fotos eram da outra
    if (onde.slug !== estado.slug || onde.tarefa !== (estado.demanda?.id || null) || onde.n !== estado.quadros.length) return null;
    if (carrossel) {
      estado.quadros[i].foto = local;
      delete estado.quadros[i].enquadramento; // foto nova: o corte vem pelo rosto, ao mostrar o card
    } else {
      estado.fotoAlvo = 1;
      escolherFoto(local, `${deOnde}: ${f.nome}`);
    }
  }
  if (carrossel) mostrarQuadro(estado.quadroAtivo);
  agendarRascunho();
  const repetidas = escolhidas.filter((f) => f.jaUsada);
  const aviso = repetidas.length
    ? ` ⚠ ${repetidas.length} já usada(s) antes: ${repetidas.map((f) => `${f.nome} (${dataCurta(f.jaUsada.quando)}${f.jaUsada.demanda ? ` · ${f.jaUsada.demanda.slice(0, 40)}` : ''})`).join(', ')} — a pasta não tinha fotos novas para todos.`
    : '';
  const resumo = `${deNovo ? 'de novo: ' : ''}${escolhidas.length} foto(s) sorteada(s) ${deOnde} (${imagens.length} ${doCliente ? 'nas pastas' : 'na pasta'})`;
  recado(`${resumo}.${aviso}`, aviso ? 'atencao' : 'bom');
  return { resumo: `${resumo}${repetidas.length ? ` · ⚠ ${repetidas.length} já usada(s)` : ''}`, escolhidas };
}

async function outraFotoDaPasta() {
  const { imagens, usadas } = await fotosDaPastaDaCopy();
  guardarQuadroAtual();
  const emUso = idsDoDriveEmUso();
  const f = sorteioFotos.trocarUma(imagens, emUso, { usadas });
  if (!f) return recado('A pasta não tem outra foto fora das que já estão nos cards.', 'atencao');
  const local = await baixarDoDrive({ tarefa: estado.demanda?.id, id: f.id, nome: f.nome });
  estado.fotoAlvo = 1;
  escolherFoto(local, `da pasta da copy: ${f.nome}`);
  recado(`${f.nome}${f.jaUsada ? ` — ⚠ já usada em ${dataCurta(f.jaUsada.quando)}` : ''}.`, f.jaUsada ? 'atencao' : 'bom');
}

/**
 * Os comentários da tarefa (29/09/2026): os 5 mais recentes, com o texto e os links como botões.
 * Resolvido fica de fora — é recado que já foi atendido.
 */
function desenharComentarios(d, alvo) {
  const lista = (d?.comentarios || []).filter((c) => !c.resolvido && (c.texto || c.links.length)).slice(0, 5);
  if (!lista.length) return;
  alvo.classList.remove('escondido');
  const titulo = document.createElement('div');
  titulo.className = 'subtitulo';
  titulo.textContent = `Comentários da tarefa (${lista.length}${d.comentarios.length > lista.length ? ` de ${d.comentarios.length}` : ''})`;
  alvo.append(titulo);
  for (const c of lista) {
    const caixa = document.createElement('div');
    caixa.className = 'comentario-demanda';
    const quem = document.createElement('div');
    quem.className = 'subtitulo';
    quem.textContent = `${c.autor}${c.quando ? ` · ${new Date(c.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}`;
    const texto = document.createElement('div');
    texto.className = 'comentario-texto';
    texto.textContent = c.texto.length > 280 ? `${c.texto.slice(0, 280)}…` : c.texto;
    if (c.texto.length > 280) texto.title = c.texto;
    caixa.append(quem, texto);
    if (c.links.length) {
      const linha = document.createElement('div');
      linha.className = 'linha solta';
      for (const l of c.links) {
        linha.append(botaoDeLink(`${l.rotulo} ↗`, () => window.gerador.abrirLink(l.url), l.url));
        if (l.tipo === 'pasta' || l.tipo === 'arquivo') linha.append(botaoDeLink('Ver aqui', () => void abrirFolhaMaterial(l, d)));
      }
      caixa.append(linha);
    }
    alvo.append(caixa);
  }
}

// ------------------------------------------------------------- marca do cliente (Story 8.15)

/**
 * Estilos de texto da marca (15/10/2026, Story 8.15 — estilos de parágrafo do DesignCraft, com o "+"
 * quando mexido à mão e ⌥ clique que volta ao estilo): "Título", "Apoio", "CTA" com tamanho, peso,
 * fonte e tipografia. Ficam na identidade do cliente (`marca_token`, grupo `estilos`) — valem para
 * o time todo e vão pela sincronia para o PC.
 */
function estilosDaMarca() {
  const brutos = estado.cliente?.tokens?.estilos || {};
  const saida = {};
  for (const [nome, v] of Object.entries(brutos)) { try { saida[nome] = JSON.parse(v); } catch { /* estilo quebrado fica de fora */ } }
  return saida;
}
function estiloAtualDoTexto(slot) {
  return {
    corpo: Number(estado.corpos?.[slot]) || null,
    peso: Number(estado.pesos?.[slot]) || null,
    fonte: estado.fontes?.[slot] || null,
    tipografia: (() => { const { estilo: _e, ...t } = estado.tipografia?.[slot] || {}; return Object.keys(t).length ? t : null; })(),
  };
}
function mesmoEstilo(a, b) {
  const n = (x) => JSON.stringify({ corpo: x?.corpo || null, peso: x?.peso || null, fonte: x?.fonte || null, tipografia: x?.tipografia || null });
  return n(a) === n(b);
}
async function aplicarEstiloNoTexto(slot, nome) {
  const e = estilosDaMarca()[nome];
  if (!slot || !e) return;
  const campo = document.querySelector(`#campos [data-corpo="${CSS.escape(slot)}"]`);
  if (campo) { campo.value = e.corpo ? String(e.corpo) : ''; campo.onchange?.(); }
  if (typeof mudarPeso === 'function') mudarPeso(slot, e.peso || null);
  const fonte = document.querySelector(`#campos [data-fonte-slot="${CSS.escape(slot)}"]`);
  if (fonte) { fonte.value = e.fonte || ''; fonte.dispatchEvent(new Event('change')); }
  mudarTipografia(slot, (t) => { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, e.tipografia || {}); t.estilo = nome; });
  recado(`Estilo "${nome}" da marca no ${nomeDoSlot(slot)}.`);
}
async function salvarEstiloDaMarca(slot, nome) {
  nome = String(nome || '').trim();
  if (!slot || !nome) return;
  const valor = estiloAtualDoTexto(slot);
  await tentar(() => window.gerador.salvarToken(estado.slug, 'estilos', nome, JSON.stringify(valor)), 'guardar o estilo da marca');
  estado.cliente.tokens.estilos = { ...(estado.cliente.tokens.estilos || {}), [nome]: JSON.stringify(valor) };
  mudarTipografia(slot, (t) => { t.estilo = nome; });
  recado(`Estilo "${nome}" guardado na marca de ${estado.cliente.nome}.`);
}
function desenharEstilosDaMarca() {
  const caixa = $('estilosMarca');
  const slot = estado.textoSel;
  caixa.innerHTML = '';
  if (!slot || !estado.cliente) return;
  const estilos = estilosDaMarca();
  const aplicado = estado.tipografia?.[slot]?.estilo;
  caixa.append(Object.assign(document.createElement('span'), { className: 'rot', textContent: 'Estilo da marca:' }));
  for (const nome of Object.keys(estilos)) {
    const b = document.createElement('button');
    b.dataset.estilo = nome;
    const mexido = aplicado === nome && !mesmoEstilo(estiloAtualDoTexto(slot), estilos[nome]);
    b.className = aplicado === nome ? 'on' : '';
    b.innerHTML = '<span></span>' + (mexido ? '<b class="mais">+</b>' : '');
    b.querySelector('span').textContent = nome;
    b.title = mexido ? `Mexido à mão depois do estilo "${nome}" — clique (ou ⌥ clique) volta ao estilo` : `Aplicar o estilo "${nome}" da marca`;
    b.onclick = () => void aplicarEstiloNoTexto(slot, nome);
    caixa.append(b);
  }
  const mais = document.createElement('button');
  mais.textContent = Object.keys(estilos).length ? '+ salvar' : '+ salvar como estilo da marca';
  mais.title = 'Guarda o tamanho, peso, fonte e tipografia deste texto como estilo da marca (Título, Apoio, CTA…)';
  mais.onclick = () => {
    const inp = document.createElement('input');
    inp.placeholder = ['Título', 'Apoio', 'CTA'].find((x) => !estilos[x]) || 'nome do estilo';
    mais.replaceWith(inp);
    inp.focus();
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void salvarEstiloDaMarca(slot, inp.value || inp.placeholder).then(desenharEstilosDaMarca); } if (e.key === 'Escape') desenharEstilosDaMarca(); };
  };
  caixa.append(mais);
}

/** As fontes da identidade, cada uma escrita nela mesma; passar o mouse mostra no card sem gravar. */
function desenharFontesDaMarca() {
  const caixa = $('fontesMarca');
  const slot = estado.textoSel;
  caixa.innerHTML = '';
  const t = estado.cliente?.tokens?.tipografia || {};
  const papeis = [['headline', t.headline_font, 'título'], ['body', t.body_font, 'texto'], ['destaque', t.destaque_font, 'destaque']].filter(([, f]) => f);
  if (!slot || !papeis.length) return;
  caixa.append(Object.assign(document.createElement('span'), { className: 'rot', textContent: 'Fonte:' }));
  const atual = estado.fontes?.[slot] || '';
  for (const [valor, familia, papel] of [['', null, 'do modelo'], ...papeis]) {
    const b = document.createElement('button');
    b.dataset.fonte = valor;
    b.className = atual === valor ? 'on' : '';
    b.innerHTML = '<span>Aa</span><small></small>';
    b.querySelector('small').textContent = papel;
    if (familia) b.querySelector('span').style.fontFamily = `"${familia}", sans-serif`;
    b.title = familia ? `${familia} (${papel} da marca) — passe o mouse para ver no card` : 'a fonte que o modelo usa';
    b.onmouseenter = () => previaDaFonte(slot, valor ? `var(--${valor}-font)` : null);
    b.onmouseleave = () => previaDaFonte(slot, null);
    b.onclick = () => {
      previaDaFonte(slot, null);
      const sel = document.querySelector(`#campos [data-fonte-slot="${CSS.escape(slot)}"]`);
      if (sel) { sel.value = valor; sel.dispatchEvent(new Event('change')); }
      else { if (valor) estado.fontes[slot] = valor; else delete estado.fontes[slot]; agendarRascunho(); void montarVivo(); }
      setTimeout(desenharFontesDaMarca, 50);
    };
    caixa.append(b);
  }
}
function previaDaFonte(slot, familiaCss) {
  const doc = $('palcoVivo').contentDocument;
  if (!doc?.body) return;
  let st = doc.getElementById('bielPreviaFonte');
  if (!familiaCss) { st?.remove(); return; }
  if (!st) { st = doc.createElement('style'); st.id = 'bielPreviaFonte'; doc.body.append(st); }
  st.textContent = `[data-slot="${CSS.escape(slot)}"] { font-family: ${familiaCss}, sans-serif !important; }`;
}

/**
 * Receitas (o "gravar ação" do PhotoCraft, do jeito que serve aqui): o estilo de um card guardado com
 * nome na marca do cliente ("Escuro com sombra no título"), para aplicar num clique em outro card ou
 * em todos (Shift). Os mesmos grupos do "Levar para outros cards".
 */
function receitasDaMarca() {
  const brutos = estado.cliente?.tokens?.receitas || {};
  const saida = {};
  for (const [nome, v] of Object.entries(brutos)) { try { saida[nome] = JSON.parse(v); } catch { /* fora */ } }
  return saida;
}
function aplicarReceita(nome, { todos = false } = {}) {
  const r = receitasDaMarca()[nome];
  if (!r || !eCarrosselAberto()) return;
  guardarQuadroAtual();
  const campos = (r.grupos || []).flatMap((g) => GRUPOS_DE_ESTILO[g] || []);
  const alvos = todos ? estado.quadros.map((_, i) => i) : [estado.quadroAtivo];
  for (const i of alvos) {
    const novo = { ...estado.quadros[i] };
    for (const c of campos) { const v = r.dados?.[c]; if (v === null || v === undefined) delete novo[c]; else novo[c] = JSON.parse(JSON.stringify(v)); }
    estado.quadros[i] = novo;
  }
  for (const q of estado.quadros) { const m = minis.get(q.cardId); if (m) m.chave = null; }
  mostrarQuadro(estado.quadroAtivo);
  agendarRascunho();
  recado(`Receita "${nome}" ${todos ? 'em todos os cards' : `no card ${estado.quadroAtivo + 1}`}.`);
}
function desenharReceitas() {
  const caixa = $('receitas');
  caixa.innerHTML = '';
  if (!eCarrosselAberto() || !estado.cliente) return;
  caixa.append(Object.assign(document.createElement('span'), { className: 'rot', textContent: 'Receitas da marca:' }));
  for (const nome of Object.keys(receitasDaMarca())) {
    const b = document.createElement('button');
    b.dataset.receita = nome;
    b.textContent = nome;
    b.title = 'Clique: neste card · Shift + clique: em todos os cards';
    b.onclick = (e) => aplicarReceita(nome, { todos: e.shiftKey });
    caixa.append(b);
  }
  const mais = document.createElement('button');
  mais.textContent = '+ guardar receita';
  mais.title = 'Guarda o estilo deste card (os grupos marcados acima) na marca do cliente';
  mais.onclick = () => {
    const inp = document.createElement('input');
    inp.placeholder = 'nome da receita';
    mais.replaceWith(inp);
    inp.focus();
    inp.onkeydown = async (e) => {
      if (e.key === 'Escape') return desenharReceitas();
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      e.preventDefault();
      const nome = inp.value.trim();
      const valor = JSON.stringify({ grupos: gruposMarcados(), modelo: estado.modelo?.codigo, dados: estiloDoCardAberto() });
      await tentar(() => window.gerador.salvarToken(estado.slug, 'receitas', nome, valor), 'guardar a receita');
      estado.cliente.tokens.receitas = { ...(estado.cliente.tokens.receitas || {}), [nome]: valor };
      desenharReceitas();
      recado(`Receita "${nome}" guardada na marca de ${estado.cliente.nome}.`);
    };
  };
  caixa.append(mais);
}

// ------------------------------------------------------------- notas, ⌘K e ⌘/ (Story 8.14)

/**
 * Notas do revisor presas a um ponto do card (15/10/2026, Story 8.14 — as notas do DesignCraft e do
 * PhotoCraft): "trocar o CTA", "foto mais clara". Moram no card (vão no rascunho e no desfazer),
 * aparecem como alfinete sobre a prévia, na lista da coluna e no relatório, e NUNCA no PNG (ficam
 * fora do HTML da arte). "Copiar" junta todas para colar no ClickUp ou no WhatsApp.
 */
let colocandoNota = false;
function escalaDaPrevia() {
  const f = $('palcoVivo');
  return f.getBoundingClientRect().width / (f.offsetWidth || 1);
}
function salvarNotas() {
  if (estado.quadros.length) estado.quadros[estado.quadroAtivo] = { ...estado.quadros[estado.quadroAtivo], notas: JSON.parse(JSON.stringify(estado.notas || [])) };
  agendarRascunho();
  desenharNotas();
}
function desenharNotas() {
  const alvo = $('notasCard');
  const k = escalaDaPrevia();
  alvo.innerHTML = '';
  (estado.notas || []).forEach((n, i) => {
    const p = document.createElement('div');
    p.className = 'pino' + (n.feita ? ' feita' : '');
    p.dataset.nota = String(i);
    p.style.left = `${n.x * k}px`;
    p.style.top = `${n.y * k}px`;
    p.textContent = `${i + 1}. ${n.texto || '…'}`;
    p.title = n.texto;
    p.onclick = () => editarNota(i);
    alvo.append(p);
  });
  const lista = $('listaNotas');
  lista.innerHTML = '';
  (estado.notas || []).forEach((n, i) => {
    const l = document.createElement('div');
    l.className = 'nota' + (n.feita ? ' feita' : '');
    l.dataset.nota = String(i);
    l.innerHTML = '<input type="checkbox" title="Feita" /><span></span><button title="Apagar">✕</button>';
    l.querySelector('span').textContent = `${i + 1}. ${n.texto}`;
    l.querySelector('input').checked = !!n.feita;
    l.querySelector('input').onchange = (e) => { estado.notas[i].feita = e.target.checked; salvarNotas(); };
    l.querySelector('button').onclick = () => { estado.notas.splice(i, 1); salvarNotas(); };
    l.querySelector('span').ondblclick = () => editarNota(i);
    lista.append(l);
  });
  const abertas = (estado.notas || []).filter((n) => !n.feita).length;
  $('tituloNotas').textContent = abertas ? `Notas (${abertas} aberta${abertas > 1 ? 's' : ''})` : 'Notas';
  agendarRelatorio();
}
function editarNota(i) {
  const n = estado.notas[i];
  if (!n) return;
  const k = escalaDaPrevia();
  const alvo = $('notasCard');
  alvo.querySelector('.editar')?.remove();
  const caixa = document.createElement('div');
  caixa.className = 'editar';
  caixa.style.left = `${n.x * k}px`;
  caixa.style.top = `${n.y * k}px`;
  caixa.innerHTML = '<textarea placeholder="O que mudar aqui? (Enter grava, Esc cancela)"></textarea>';
  const t = caixa.querySelector('textarea');
  t.value = n.texto || '';
  alvo.append(caixa);
  t.focus();
  let feito = false; // tirar a caixa dispara o blur, que gravaria de novo
  const gravar = () => {
    if (feito) return;
    feito = true;
    const v = t.value.trim();
    caixa.remove();
    if (!v && !n.texto) estado.notas.splice(i, 1);
    else if (v) estado.notas[i].texto = v;
    salvarNotas();
  };
  t.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); gravar(); }
    if (e.key === 'Escape') { e.preventDefault(); feito = true; caixa.remove(); if (!n.texto) { estado.notas.splice(i, 1); salvarNotas(); } }
  };
  t.onblur = () => { if (caixa.isConnected) gravar(); };
}
function comecarNota() {
  colocandoNota = true;
  $('notasCard').classList.add('colocando');
  recado('Clique no ponto do card onde vai a nota (Esc cancela).');
}
function pararDeColocarNota() {
  colocandoNota = false;
  $('notasCard').classList.remove('colocando');
}
// A camada das notas fica por cima da prévia: enquanto põe a nota, ela pega o clique (a prévia tem os
// arrastes dela, que viriam antes de qualquer ouvinte de dentro).
$('notasCard').addEventListener('pointerdown', (e) => {
  if (!colocandoNota || e.target !== $('notasCard')) return;
  e.preventDefault();
  pararDeColocarNota();
  const r = $('notasCard').getBoundingClientRect();
  const k = escalaDaPrevia();
  estado.notas = [...(estado.notas || []), { x: Math.round((e.clientX - r.left) / k), y: Math.round((e.clientY - r.top) / k), texto: '', feita: false }];
  desenharNotas();
  editarNota(estado.notas.length - 1);
});
function ligarCliqueDeNota() { /* a camada da tela pega o clique (ver acima) */ }
$('btNota').onclick = () => comecarNota();
$('btCopiarNotas').onclick = async () => {
  if (eCarrosselAberto()) guardarQuadroAtual();
  const linhas = [];
  const donos = eCarrosselAberto() ? estado.quadros.map((q, i) => [i, q.notas || []]) : [[0, estado.notas || []]];
  for (const [i, notas] of donos) for (const n of notas) linhas.push(`${eCarrosselAberto() ? `Card ${i + 1}` : 'Peça'}: ${n.texto}${n.feita ? ' (feita)' : ''}`);
  if (!linhas.length) return recado('Nenhuma nota para copiar.', 'atencao');
  try { await navigator.clipboard.writeText(linhas.join('\n')); } catch { /* sem área de transferência */ }
  estado.notasCopiadas = linhas.join('\n');
  recado(`${linhas.length} nota(s) copiadas.`);
};

/**
 * Os comandos do estúdio num lugar só (15/10/2026, Story 8.14 — o Quick Apply do DesignCraft e o
 * mapa central de atalhos do PhotoCraft/LightCraft): ⌘K busca e faz; ⌘/ mostra todos os atalhos.
 */
function comandosDoEstudio() {
  const l = [];
  const c = (grupo, nome, atalho, fazer, quando = () => true) => { if (quando()) l.push({ grupo, nome, atalho, fazer }); };
  const carrossel = () => eCarrosselAberto();
  if (carrossel()) estado.quadros.forEach((_, i) => c('Ir', `Ir ao card ${i + 1}`, i === 0 ? '' : '', () => abrirCard(i)));
  c('Ir', 'Card anterior', '⌘←', () => abrirCard(estado.quadroAtivo - 1), carrossel);
  c('Ir', 'Próximo card', '⌘→', () => abrirCard(estado.quadroAtivo + 1), carrossel);
  c('Ver', 'Todos os cards', '', () => abrirTodosOsCards(), carrossel);
  c('Ver', 'Revisão em tela cheia', 'F', () => abrirRevisao());
  c('Ver', 'Ver limpo (sem guias)', 'W', () => trocarVerLimpo());
  c('Ver', 'Terços sobre a arte', '', () => $('btTercos').click());
  c('Ver', 'Ver o antes (segure)', '\\', () => recado('Segure a tecla \\ para ver o card como abriu.'));
  c('Conferir e entregar', 'Conferir a peça', '', () => $('btConferir').click());
  c('Conferir e entregar', 'Gerar', '⌘↵', () => void gerar());
  c('Conferir e entregar', 'Enviar ao Drive', '', () => void enviar());
  c('Conferir e entregar', 'PDF para aprovar', '', () => void pdfParaAprovacao());
  c('Card', '+ card', '', () => { guardarQuadroAtual(); estado.quadros.push({ valores: {} }); mostrarQuadro(estado.quadros.length - 1); }, carrossel);
  c('Card', 'Degradê sobre a foto', '', () => $('btMaisDegrade').click());
  c('Card', 'Nota neste ponto', 'N', () => comecarNota());
  c('Card', 'Copiar estilo deste card', '⌥⌘C', () => copiarEstilo(), carrossel);
  c('Card', 'Colar estilo', '⌥⌘V', () => colarEstilo(), carrossel);
  c('Card', 'Ligar/desligar sincronia', '', () => { $('chkSincronia').checked = !$('chkSincronia').checked; $('chkSincronia').onchange(); }, carrossel);
  c('Card', 'Guardar versão', '⇧⌘S', () => guardarVersao(''));
  c('Texto', 'Centralizar o texto na arte', '', () => alinharTextoNaArte(estado.textoSel, 'centroX'), () => !!estado.textoSel);
  c('Texto', 'Centralizar na vertical', '', () => alinharTextoNaArte(estado.textoSel, 'centroY'), () => !!estado.textoSel);
  c('Texto', 'Linhas equilibradas', '', () => mudarTipografia(estado.textoSel, (t) => { t.equilibrar = t.equilibrar ? undefined : true; }), () => !!estado.textoSel);
  c('Texto', 'Caixa alta', '', () => mudarTipografia(estado.textoSel, (t) => { t.caixaAlta = !t.caixaAlta; }), () => !!estado.textoSel);
  c('Fotos', 'Fotos do cliente', '', () => $('btFotosDrive').click());
  c('Fotos', 'Remover fundo', '', () => $('btSemFundo').click());
  c('Fotos', 'Girar a foto 90° para a direita', '', () => girarFoto(90));
  c('Fotos', 'Girar a foto 90° para a esquerda', '', () => girarFoto(-90));
  c('Fotos', 'Foto sem giro', '', () => girarFoto(0));
  c('Fotos', 'Gerenciar / apagar fotos do cliente', '', () => abrirGerenciarFotos());
  c('App', 'Atualizar o app (baixa a versão nova e reinicia)', '', () => void window.atualizarOApp?.());
  c('Editar', 'Desfazer', '⌘Z', () => void desfazer());
  c('Editar', 'Refazer', '⇧⌘Z', () => void refazer());
  c('Camada', 'Opacidade da camada', '1–0', () => recado('Escolha a camada e aperte 1 a 0 (4 e 5 rápido = 45%).'));
  // Story 8.32: um comando por item da biblioteca (os da marca e os gerais) e guardar a seleção
  for (const i of estado.biblioteca?.marca || []) c('Biblioteca', `Inserir da biblioteca: ${i.nome}`, '', () => void inserirDaBiblioteca('cliente', i.nome));
  for (const i of estado.biblioteca?.geral || []) c('Biblioteca', `Inserir da biblioteca geral: ${i.nome}`, '', () => void inserirDaBiblioteca('geral', i.nome));
  c('Biblioteca', 'Guardar seleção na biblioteca', '', () => abrirGuardarNaBiblioteca());
  c('Camada', 'Próximo modo de mesclagem', '⇧+ / ⇧−', () => definirModo(estado.camadaSel, MODOS_EM_ORDEM[(MODOS_EM_ORDEM.indexOf(estado.camadas?.modo?.[estado.camadaSel] || 'normal') + 1) % MODOS_EM_ORDEM.length]), () => !!estado.camadaSel);
  return l;
}
/**
 * A paleta por contexto (Story 9.3b, AC 6): no estúdio, os comandos de sempre (`comandosDoEstudio`,
 * iguais aos de antes); na revisão do lote, os dela (render/revisao-lote.js). Um não aparece no outro.
 * `null` = nem estúdio nem revisão à vista (o painel): ⌘K não abre, como antes.
 */
function contextoDosComandos() {
  if (typeof revisaoLote !== 'undefined' && revisaoLote.naTela()) return 'revisao';
  if (!document.querySelector('.controles')?.classList.contains('escondido')) return 'estudio';
  return null;
}
function comandosDe(contexto) {
  if (contexto === 'revisao') return revisaoLote.comandos();
  if (contexto === 'estudio') return comandosDoEstudio();
  return [];
}
let comandosVistos = [];
let comandoSel = 0;
function sem(t) { return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function desenharComandos(soAtalhos = false) {
  const busca = sem($('buscaComando').value.trim());
  const todos = comandosDe($('folhaComandos').dataset.contexto || 'estudio');
  comandosVistos = (soAtalhos ? todos.filter((x) => x.atalho) : todos).filter((x) => !busca || busca.split(/\s+/).every((p) => sem(`${x.nome} ${x.grupo}`).includes(p)));
  if (comandoSel >= comandosVistos.length) comandoSel = 0;
  const lista = $('listaComandos');
  lista.innerHTML = '';
  let grupo = null;
  comandosVistos.slice(0, 40).forEach((x, i) => {
    if (soAtalhos && x.grupo !== grupo) { grupo = x.grupo; lista.append(Object.assign(document.createElement('div'), { className: 'grp', textContent: grupo })); }
    const b = document.createElement('button');
    b.className = 'cmd' + (i === comandoSel ? ' sel' : '');
    b.innerHTML = '<span></span><kbd></kbd>';
    b.querySelector('span').textContent = x.nome;
    b.querySelector('kbd').textContent = x.atalho || '';
    b.onclick = () => fazerComando(x);
    lista.append(b);
  });
}
function abrirComandos(soAtalhos = false) {
  const contexto = contextoDosComandos();
  if (!contexto) return;
  $('folhaComandos').dataset.contexto = contexto;
  $('folhaComandos').classList.remove('escondido');
  $('folhaComandos').dataset.atalhos = soAtalhos ? '1' : '';
  $('buscaComando').value = '';
  comandoSel = 0;
  desenharComandos(soAtalhos);
  $('buscaComando').focus();
}
function fecharComandos() { $('folhaComandos').classList.add('escondido'); }
function fazerComando(x) { fecharComandos(); try { x.fazer(); } catch (e) { recado(`Não deu: ${e.message}`, 'ruim'); } }
$('btComandos').onclick = () => abrirComandos();
$('buscaComando').oninput = () => { comandoSel = 0; desenharComandos($('folhaComandos').dataset.atalhos === '1'); };
$('buscaComando').onkeydown = (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); comandoSel = Math.min(comandosVistos.length - 1, comandoSel + 1); desenharComandos($('folhaComandos').dataset.atalhos === '1'); }
  if (e.key === 'ArrowUp') { e.preventDefault(); comandoSel = Math.max(0, comandoSel - 1); desenharComandos($('folhaComandos').dataset.atalhos === '1'); }
  if (e.key === 'Enter') { e.preventDefault(); const x = comandosVistos[comandoSel]; if (x) fazerComando(x); }
  if (e.key === 'Escape') { e.preventDefault(); fecharComandos(); }
};
$('folhaComandos').onclick = (e) => { if (e.target === $('folhaComandos')) fecharComandos(); };
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey)) {
    // N = nota (fora de campo e sem nada por cima); Esc cancela a nota que ia ser posta
    if (e.key === 'Escape' && colocandoNota) { pararDeColocarNota(); recado(''); }
    if ((e.key === 'n' || e.key === 'N') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && !algoPorCima() && !document.querySelector('.controles')?.classList.contains('escondido')) { e.preventDefault(); comecarNota(); }
    return;
  }
  if (e.key.toLowerCase() === 'k' && !e.shiftKey) { e.preventDefault(); if ($('folhaComandos').classList.contains('escondido')) abrirComandos(); else fecharComandos(); }
  if (e.key === '/' || e.code === 'Slash') { e.preventDefault(); abrirComandos(true); }
});
addEventListener('resize', () => { desenharNotas(); desenharMoldaDaCamada(); });

// ------------------------------------------------------------- duelo, terços e referência (Story 8.12)

/**
 * Duelo de fotos (15/10/2026, Story 8.12 — o Compare "select × candidate" do LightCraft): as fotos
 * separadas, duas a duas, JÁ DENTRO do card aberto (o mesmo pedido da prévia, com o corte pelo rosto
 * no Mac). ← → trocam a candidata; "Esta é melhor" a promove; "Usar" põe a escolhida no card.
 */
const duelo = { fotos: [], escolhida: 0, candidata: 1 };
async function htmlDaFotoNoCard(local) {
  const pedido = { ...pedidoDaPeca(), foto: local };
  if (ehMac) {
    const r = await window.gerador.enquadrarRosto(estado.slug, local, medidasDoModelo()).catch(() => null);
    if (r?.ok) pedido.enquadramento = { zoom: r.zoom, x: r.x, y: r.y, dx: 0, dy: 0 };
  }
  return (await window.gerador.htmlPreview(pedido)).html;
}
async function desenharDuelo() {
  const folha = $('folhaDuelo');
  const L = estado.modelo?.largura || 1080;
  const A = estado.modelo?.altura || 1350;
  const w = Math.min(360, Math.round((innerHeight - 330) * (L / A)));
  for (const [lado, i] of [['escolhida', duelo.escolhida], ['candidata', duelo.candidata]]) {
    const caixa = folha.querySelector(`[data-lado="${lado}"]`);
    const f = duelo.fotos[i];
    caixa.querySelector('.tela').style.cssText = `width:${w}px;height:${Math.round((w * A) / L)}px`;
    const fr = caixa.querySelector('iframe');
    fr.style.cssText = `width:${L}px;height:${A}px;transform:scale(${w / L})`;
    caixa.querySelector('.nome').textContent = f?.nome || '';
    caixa.dataset.foto = f?.id || '';
    fr.srcdoc = f ? await htmlDaFotoNoCard(f.local) : '';
  }
  folha.querySelector('[data-lado="candidata"] .n').textContent = duelo.fotos.length > 2 ? `(${duelo.candidata} de ${duelo.fotos.length - 1})` : '';
}
async function abrirDuelo(fotos) {
  duelo.fotos = fotos;
  duelo.escolhida = 0;
  duelo.candidata = 1;
  $('folhaDuelo').classList.remove('escondido');
  await desenharDuelo();
}
function trocarCandidata(passo) {
  const n = duelo.fotos.length;
  if (n < 3) return;
  let c = duelo.candidata;
  do { c = (c + passo + n) % n; } while (c === duelo.escolhida);
  duelo.candidata = c;
  void desenharDuelo();
}
$('folhaDuelo').querySelector('[data-r="promover"]').onclick = () => { [duelo.escolhida, duelo.candidata] = [duelo.candidata, duelo.escolhida]; void desenharDuelo(); };
$('folhaDuelo').querySelector('[data-r="fechar"]').onclick = () => $('folhaDuelo').classList.add('escondido');
$('folhaDuelo').querySelector('[data-r="usar"]').onclick = () => {
  const f = duelo.fotos[duelo.escolhida];
  $('folhaDuelo').classList.add('escondido');
  if (f) escolherFoto(f.local, `comparada: ${f.nome}`);
};
addEventListener('keydown', (e) => {
  if ($('folhaDuelo').classList.contains('escondido')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); trocarCandidata(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); trocarCandidata(-1); }
  if (e.key === 'Escape') $('folhaDuelo').classList.add('escondido');
});

/** Terços sobre a arte (os overlays de corte do LightCraft): só na tela, lembrado. */
function aplicarTercos() {
  let ligado = false;
  try { ligado = localStorage.getItem('tercos') === '1'; } catch { /* sem memória */ }
  $('tercos').classList.toggle('escondido', !ligado);
  $('btTercos').classList.toggle('principal', ligado);
}
$('btTercos').onclick = () => {
  const ligado = $('tercos').classList.contains('escondido');
  try { localStorage.setItem('tercos', ligado ? '1' : '0'); } catch { /* vale nesta sessão */ }
  aplicarTercos();
};
aplicarTercos();

/** Referência ao lado na revisão: uma peça anterior do cliente (a que foi para o Drive primeiro). */
async function mostrarReferencia(ligar) {
  const ref = $('referencia');
  if (!ligar) { ref.classList.add('escondido'); return; }
  const lista = await window.gerador.referenciasDoCliente({ slug: estado.slug, excetoTarefa: estado.demanda?.id }).catch(() => []);
  if (!lista.length) { ref.classList.add('escondido'); return recado('Ainda não há peça anterior deste cliente neste computador.', 'atencao'); }
  const sel = $('refEscolha');
  sel.innerHTML = '';
  for (const p of lista) sel.add(new Option(`${dataCurta(p.quando)} · ${p.tipo || 'peça'}${p.enviada ? ' · no Drive' : ''}`, p.arquivo));
  sel.onchange = () => { $('refImagem').src = arquivoUrl(sel.value); };
  sel.onchange();
  ref.classList.remove('escondido');
}
$('revisao').querySelector('[data-r="referencia"]').onclick = () => void mostrarReferencia($('referencia').classList.contains('escondido'));
addEventListener('keydown', (e) => {
  if ($('revisao').classList.contains('escondido') || e.metaKey || e.ctrlKey) return;
  if (e.key === 'r' || e.key === 'R') void mostrarReferencia($('referencia').classList.contains('escondido'));
});

// ------------------------------------------------------------- escolher fotos (Story 8.11)

/** Etiquetas com o nome do fluxo (as etiquetas de cor do LightCraft, com nome editável). */
const ETIQUETAS_DE_FOTO = [
  { id: 'capa', nome: 'Capa', cor: '#c2185b' },
  { id: 'consultorio', nome: 'Consultório', cor: '#1976d2' },
  { id: 'centro', nome: 'Centro cirúrgico', cor: '#f9a825' },
  { id: 'naousar', nome: 'Não usar', cor: '#555555' },
];
function lerEtiquetas() {
  try { return JSON.parse(localStorage.getItem('etiquetas:' + estado.slug) || '{}') || {}; } catch { return {}; }
}
function guardarEtiquetas(e) {
  try { localStorage.setItem('etiquetas:' + estado.slug, JSON.stringify(e)); } catch { /* vale nesta sessão */ }
}

/** O mesmo agrupar do core/culling.js (o renderer não carrega módulo do node): 0,93 e 10 s. */
function agruparFotos(itens, { limiar = 0.93, janela = 10000 } = {}) {
  const tem = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const sem = (a, b) => { if (!a || !b || a.length !== b.length) return 0; let s2 = 0; for (let i = 0; i < a.length; i++) s2 += a[i] * b[i]; return s2; };
  const lista = [...itens].map((x, i) => ({ ...x, i })).sort((a, z) => (tem(a.quando) && tem(z.quando) ? a.quando - z.quando : a.i - z.i));
  const grupos = [];
  for (const x of lista) {
    const g = grupos[grupos.length - 1];
    const ultimo = g?.[g.length - 1];
    const perto = !ultimo || !tem(x.quando) || !tem(ultimo.quando) || Math.abs(x.quando - ultimo.quando) <= janela;
    if (ultimo && x.assinatura && ultimo.assinatura && perto && sem(x.assinatura, ultimo.assinatura) >= limiar) g.push(x);
    else grupos.push([x]);
  }
  const saida = {};
  grupos.forEach((g, n) => {
    const melhor = g.reduce((a, z) => ((z.nitidez || 0) > (a.nitidez || 0) ? z : a));
    for (const x of g) saida[x.id] = { grupo: n, tamanho: g.length, melhor: x === melhor };
  });
  return saida;
}

/** As fotos separadas com B vão para os cards em ordem (os só texto ficam sem). */
async function encherCardsComBandeja(demanda) {
  const fotos = [];
  for (const f of estado.bandeja) fotos.push({ ...f, local: await baixarDoDrive({ tarefa: demanda?.id, id: f.id, nome: f.nome }) });
  if (!estado.quadros.length) {
    if (fotos[0]) escolherFoto(fotos[0].local, `nesta demanda: ${fotos[0].nome}`);
    return;
  }
  guardarQuadroAtual();
  let k = 0;
  estado.quadros.forEach((q, i) => {
    if (q.soTexto || k >= fotos.length) return;
    const f = fotos[k++];
    // sem o corte de antes: ao abrir (e na miniatura), o corte sai pelo rosto, no alvo do cliente
    const { enquadramento: _e, ...resto } = q;
    estado.quadros[i] = { ...resto, foto: f.local };
  });
  const ativo = estado.quadros[estado.quadroAtivo];
  for (const q of estado.quadros) { const m = minis.get(q.cardId); if (m) m.chave = null; }
  mostrarQuadro(estado.quadroAtivo);
  if (ativo?.foto) escolherFoto(ativo.foto, `card ${estado.quadroAtivo + 1}`);
  agendarRascunho();
  recado(`${k} foto(s) postas nos cards em ordem.`);
}

/**
 * O material dentro do app: as fotos da pasta do Drive em grade (baixadas para a pasta da tarefa,
 * uma de cada vez — a mesma demanda reaberta não baixa de novo), vídeos e o resto com "abrir".
 * Tocar numa foto amplia; "Usar neste quadro" põe a foto na peça (no quadro ativo, no carrossel).
 */
async function abrirFolhaMaterial(link, demanda, { titulo = 'Material da tarefa' } = {}) {
  const folha = document.createElement('div');
  folha.className = 'folha';
  const caixa = document.createElement('div');
  caixa.className = 'caixa mat-caixa';
  caixa.innerHTML = `<h3>${escaparHtml(titulo)}</h3><div class="subtitulo" id="matInfo">lendo o Drive…</div>
    <div id="matCorpo"></div><div class="rodape"><button id="matDrive">Abrir a pasta no Drive ↗</button><button id="matFechar">Fechar</button></div>`;
  folha.append(caixa);
  document.body.append(folha);
  const fechar = () => folha.remove();
  caixa.querySelector('#matFechar').onclick = fechar;
  caixa.querySelector('#matDrive').onclick = () => window.gerador.abrirLink(link.url);
  folha.onclick = (e) => { if (e.target === folha) fechar(); };

  let arquivos;
  try {
    arquivos = await window.gerador.arquivosDoMaterial({ url: link.url });
  } catch (e) {
    caixa.querySelector('#matInfo').textContent = `Não li o material: ${e.message}`;
    return;
  }
  const n = (t) => arquivos.filter((a) => a.tipo === t).length;
  caixa.querySelector('#matInfo').textContent = arquivos.length
    ? `${n('imagem')} foto(s) · ${n('video')} vídeo(s)${n('outro') ? ` · ${n('outro')} outro(s)` : ''}`
    : 'A pasta está vazia.';
  const corpo = caixa.querySelector('#matCorpo');
  const locais = new Map();
  // Story 8.11: escolher fotos de pasta grande — melhor de cada sequência, não usadas, etiquetas,
  // B = "nesta demanda" e encher os cards em ordem (o culling do LightCraft).
  const imagens = arquivos.filter((a) => a.tipo === 'imagem');
  const filtro = { melhor: imagens.length >= 8, naoUsadas: false, novas: false, bandeja: false, etiqueta: '', abertos: new Set() };
  let grupos = {};
  let usadas = {};
  const etiquetas = lerEtiquetas();
  if (!estado.bandeja) estado.bandeja = [];
  // Fotos novas desde a última vez que esta pasta foi aberta neste computador (o Auto Import do LightCraft)
  const chaveVistas = `vistas:${estado.slug}:${link.url}`;
  let vistas = null;
  try { vistas = JSON.parse(localStorage.getItem(chaveVistas) || 'null'); } catch { /* primeira vez */ }
  const novas = new Set(vistas ? imagens.filter((a) => !vistas.includes(a.id)).map((a) => a.id) : []);
  try { localStorage.setItem(chaveVistas, JSON.stringify(imagens.map((a) => a.id))); } catch { /* sem memória */ }
  if (novas.size) caixa.querySelector('#matInfo').textContent += ` · ${novas.size} nova(s) desde a última vez`;
  void (async () => {
    usadas = (await window.gerador.fotosJaUsadas({ slug: estado.slug, excetoTarefa: estado.demanda?.id }).catch(() => ({}))) || {};
    if (imagens.length >= 2) {
      caixa.querySelector('#matInfo').textContent += ' · comparando as fotos…';
      const an = (await window.gerador.analisarFotos({ itens: imagens.map((a) => ({ id: a.id, miniatura: a.miniatura })) }).catch(() => ({}))) || {};
      grupos = agruparFotos(imagens.map((a) => ({ id: a.id, quando: a.quando, ...(an[a.id] || {}) })));
      caixa.querySelector('#matInfo').textContent = caixa.querySelector('#matInfo').textContent.replace(' · comparando as fotos…', '');
    }
    if (folha.isConnected && !corpo.querySelector('.mat-grande')) grade();
  })();
  const visivel = (a) => {
    if (a.tipo !== 'imagem') return !filtro.naoUsadas && !filtro.novas && !filtro.bandeja && !filtro.etiqueta;
    const gr = grupos[a.id];
    if (filtro.melhor && gr && gr.tamanho > 1 && !gr.melhor && !filtro.abertos.has(gr.grupo)) return false;
    if (filtro.naoUsadas && usadas[a.id]) return false;
    if (filtro.novas && !novas.has(a.id)) return false;
    if (filtro.bandeja && !estado.bandeja.some((b) => b.id === a.id)) return false;
    if (filtro.etiqueta && etiquetas[a.id] !== filtro.etiqueta) return false;
    return true;
  };

  const grade = () => {
    corpo.innerHTML = '';
    if (imagens.length) corpo.append(barraDeFiltros());
    const g = document.createElement('div');
    g.className = 'mat-grade';
    corpo.append(g);
    for (const a of arquivos) {
      if (!visivel(a)) { a.item = null; continue; }
      const item = document.createElement('button');
      item.className = 'mat-item';
      item.dataset.tipo = a.tipo;
      const medida = a.largura ? ` · ${a.largura}×${a.altura}` : '';
      const icone = { imagem: '', video: 'vídeo', outro: 'arquivo' }[a.tipo];
      // pelo DOM, não por innerHTML: o nome vem do Drive e pode ter < ou "
      const vazio = document.createElement('div');
      vazio.className = 'mat-vazio';
      vazio.textContent = icone || 'baixando…';
      const nome = document.createElement('div');
      nome.className = 'mat-nome';
      nome.textContent = `${a.onde ? `${a.onde} / ` : ''}${a.nome}${medida}`;
      nome.title = a.nome;
      item.append(vazio, nome);
      item.onclick = () => (a.tipo === 'imagem' ? void ampliar(a) : window.gerador.abrirLink(a.link));
      if (a.tipo === 'imagem') marcarItemDaFoto(item, a);
      g.append(item);
      a.item = item;
    }
    const contaVis = imagens.filter(visivel).length;
    const conta = corpo.querySelector('.mat-conta');
    if (conta) conta.textContent = `${contaVis} de ${imagens.length} fotos${estado.cliente?.nome ? ` de ${estado.cliente.nome}` : ''}`;
    if (estado.bandeja.length) corpo.append(desenharBandeja());
    for (const a of arquivos.filter((x) => x.tipo === 'imagem' && x.miniatura && x.item)) {
      const img = document.createElement('img');
      img.src = a.miniatura;
      img.alt = a.nome;
      img.onerror = () => { img.replaceWith(Object.assign(document.createElement('div'), { className: 'mat-vazio', textContent: 'sem miniatura' })); };
      a.item.querySelector('.mat-vazio')?.replaceWith(img);
    }
    void (async () => {
      // Só baixa para a grade o que o Drive não deu miniatura.
      for (const a of arquivos.filter((x) => x.tipo === 'imagem' && !x.miniatura && x.item)) {
        if (!folha.isConnected) return;
        try {
          if (!locais.has(a.id)) locais.set(a.id, await baixarDoDrive({ tarefa: demanda?.id, id: a.id, nome: a.nome }));
          const img = document.createElement('img');
          img.src = arquivoUrl(locais.get(a.id));
          img.alt = a.nome;
          a.item.querySelector('.mat-vazio')?.replaceWith(img);
        } catch (e) {
          const v = a.item.querySelector('.mat-vazio');
          if (v) v.textContent = 'não baixou';
        }
      }
    })();
  };

  function barraDeFiltros() {
    const barra = document.createElement('div');
    barra.className = 'mat-filtros';
    const chip = (rotulo, chave, dica) => {
      const b = document.createElement('button');
      b.className = 'mat-chip' + (filtro[chave] ? ' on' : '');
      b.dataset.filtro = chave;
      b.textContent = rotulo;
      b.title = dica;
      b.onclick = () => { filtro[chave] = !filtro[chave]; grade(); };
      return b;
    };
    const temGrupos = Object.values(grupos).some((x) => x.tamanho > 1);
    if (temGrupos || filtro.melhor) barra.append(chip('Só a melhor de cada sequência', 'melhor', 'Das fotos parecidas tiradas em sequência, mostra só a mais nítida ("+4 parecidas" abre as outras)'));
    if (novas.size) barra.append(chip(`Novas (${novas.size})`, 'novas', 'Só as que chegaram na pasta desde a última vez que você abriu'));
    barra.append(chip('Não usadas', 'naoUsadas', 'Esconde as fotos que outra peça deste cliente já usou'));
    barra.append(chip(`Nesta demanda (${estado.bandeja.length})`, 'bandeja', 'Só as que você separou com B'));
    const sel = document.createElement('select');
    sel.className = 'mat-etiqueta';
    sel.innerHTML = '<option value="">todas as etiquetas</option>' + ETIQUETAS_DE_FOTO.map((e) => `<option value="${e.id}">${escaparHtml(e.nome)}</option>`).join('');
    sel.value = filtro.etiqueta;
    sel.onchange = () => { filtro.etiqueta = sel.value; grade(); };
    const conta = document.createElement('span');
    conta.className = 'mat-conta';
    const dica = document.createElement('span');
    dica.className = 'mat-dica';
    dica.textContent = 'Com a foto escolhida (Tab ou mouse): B separa para a demanda · 6 Capa · 7 Consultório · 8 Centro cirúrgico · 9 Não usar · 0 tira · Shift avança';
    barra.append(sel, conta, dica);
    return barra;
  }

  function marcarItemDaFoto(item, a) {
    item.dataset.foto = a.id;
    const gr = grupos[a.id];
    const selos = document.createElement('div');
    selos.className = 'mat-selos';
    if (gr && gr.tamanho > 1 && gr.melhor && !filtro.abertos.has(gr.grupo) && filtro.melhor) {
      const mais = document.createElement('span');
      mais.className = 'mat-selo grupo';
      mais.textContent = `+${gr.tamanho - 1} parecidas`;
      mais.title = 'Mostrar as outras fotos desta sequência';
      mais.onclick = (e) => { e.stopPropagation(); filtro.abertos.add(gr.grupo); grade(); };
      selos.append(mais);
    }
    if (gr && gr.tamanho > 1 && gr.melhor) selos.append(Object.assign(document.createElement('span'), { className: 'mat-selo melhor', textContent: 'mais nítida' }));
    if (novas.has(a.id)) selos.append(Object.assign(document.createElement('span'), { className: 'mat-selo nova', textContent: 'nova' }));
    if (usadas[a.id]) selos.append(Object.assign(document.createElement('span'), { className: 'mat-selo usada', textContent: `usada ${dataCurta(usadas[a.id].quando)}`, title: usadas[a.id].demanda || '' }));
    if (estado.bandeja.some((b) => b.id === a.id)) selos.append(Object.assign(document.createElement('span'), { className: 'mat-selo bandeja', textContent: '✓ nesta demanda' }));
    item.append(selos);
    const et = ETIQUETAS_DE_FOTO.find((e) => e.id === etiquetas[a.id]);
    if (et) { item.dataset.etiqueta = et.id; item.querySelector('.mat-nome').style.boxShadow = `inset 0 -3px 0 ${et.cor}`; item.querySelector('.mat-nome').textContent += ` · ${et.nome}`; }
    item.onkeydown = (e) => {
      const tecla = e.key.toLowerCase();
      const proximo = () => { if (e.shiftKey) { const todos = [...corpo.querySelectorAll('.mat-item[data-foto]')]; todos[todos.indexOf(item) + 1]?.focus(); } };
      if (tecla === 'b') {
        e.preventDefault();
        const i = estado.bandeja.findIndex((b) => b.id === a.id);
        if (i >= 0) estado.bandeja.splice(i, 1); else estado.bandeja.push({ id: a.id, nome: a.nome, miniatura: a.miniatura });
        const foco = a.id;
        grade();
        (corpo.querySelector(`.mat-item[data-foto="${CSS.escape(foco)}"]`) || corpo.querySelector('.mat-item'))?.focus();
        if (e.shiftKey) proximoDe(foco);
        return;
      }
      const et2 = { 6: 'capa', 7: 'consultorio', 8: 'centro', 9: 'naousar', 0: '' }[e.key];
      if (et2 === undefined) return;
      e.preventDefault();
      if (et2) etiquetas[a.id] = et2; else delete etiquetas[a.id];
      guardarEtiquetas(etiquetas);
      const foco = a.id;
      grade();
      corpo.querySelector(`.mat-item[data-foto="${CSS.escape(foco)}"]`)?.focus();
      if (e.shiftKey) proximoDe(foco);
      void proximo;
    };
  }

  function proximoDe(id) {
    const todos = [...corpo.querySelectorAll('.mat-item[data-foto]')];
    const i = todos.findIndex((x) => x.dataset.foto === id);
    todos[i + 1]?.focus();
  }

  function desenharBandeja() {
    const b = document.createElement('div');
    b.className = 'mat-bandeja';
    const rot = document.createElement('span');
    rot.className = 'rot';
    rot.textContent = `Nesta demanda (B) · ${estado.bandeja.length}`;
    b.append(rot);
    for (const f of estado.bandeja) {
      const t = document.createElement('button');
      t.className = 'mat-mini';
      t.title = `${f.nome} — clique para tirar`;
      t.innerHTML = f.miniatura ? `<img src="${escaparHtml(f.miniatura)}" alt="">` : '·';
      t.onclick = () => { estado.bandeja = estado.bandeja.filter((x) => x.id !== f.id); grade(); };
      b.append(t);
    }
    const encher = document.createElement('button');
    encher.className = 'principal';
    encher.dataset.acao = 'encher';
    encher.textContent = estado.quadros.length ? 'Encher os cards em ordem' : 'Usar a 1ª na peça';
    encher.title = estado.quadros.length ? 'A 1ª foto vai para o card 1, a 2ª para o 2… (cards só texto ficam sem)' : '';
    encher.onclick = async () => {
      encher.disabled = true;
      caixa.querySelector('#matInfo').textContent = 'baixando as fotos escolhidas…';
      try {
        await encherCardsComBandeja(demanda);
        fechar();
      } catch (e) {
        caixa.querySelector('#matInfo').textContent = `Não consegui: ${e.message}`;
        encher.disabled = false;
      }
    };
    if (estado.bandeja.length >= 2) {
      const duelo = document.createElement('button');
      duelo.dataset.acao = 'duelo';
      duelo.textContent = 'Comparar no molde';
      duelo.title = 'As separadas, duas a duas, já dentro do card aberto';
      duelo.onclick = async () => {
        duelo.disabled = true;
        caixa.querySelector('#matInfo').textContent = 'baixando as fotos para comparar…';
        try {
          const fotos = [];
          for (const f of estado.bandeja) fotos.push({ ...f, local: await baixarDoDrive({ tarefa: demanda?.id, id: f.id, nome: f.nome }) });
          fechar();
          await abrirDuelo(fotos);
        } catch (e) {
          caixa.querySelector('#matInfo').textContent = `Não consegui: ${e.message}`;
          duelo.disabled = false;
        }
      };
      b.append(duelo);
    }
    b.append(encher);
    return b;
  }

  const ampliar = async (a) => {
    if (!locais.has(a.id)) {
      caixa.querySelector('#matInfo').textContent = `baixando ${a.nome}…`;
      try {
        locais.set(a.id, await baixarDoDrive({ tarefa: demanda?.id, id: a.id, nome: a.nome }));
      } catch (e) {
        caixa.querySelector('#matInfo').textContent = `Não baixei ${a.nome}: ${e.message}`;
        return;
      }
      caixa.querySelector('#matInfo').textContent = `${n('imagem')} foto(s) · ${n('video')} vídeo(s)`;
    }
    corpo.innerHTML = '';
    const img = document.createElement('img');
    img.className = 'mat-grande';
    img.src = arquivoUrl(locais.get(a.id));
    const linha = document.createElement('div');
    linha.className = 'linha solta';
    const usar = botaoDeLink(estado.quadros.length ? 'Usar neste quadro' : 'Usar na peça', () => {
      escolherFoto(locais.get(a.id), `material: ${a.nome}`);
      fechar();
    });
    usar.className = 'principal';
    linha.append(botaoDeLink('← Voltar', grade), botaoDeLink('Abrir no Drive ↗', () => window.gerador.abrirLink(a.link)), usar);
    // layout com foto em cima e embaixo: a foto do material (o comparativo) dividida nas duas
    if (document.querySelectorAll('#alvoFoto [data-foto]').length >= 2) {
      const dividir = botaoDeLink('Dividir e usar neste quadro (em cima / embaixo)', async () => {
        try {
          guardarQuadroAtual();
          await usarDivididaNoQuadro(estado.quadroAtivo, locais.get(a.id), a.nome);
          fechar();
          mostrarQuadro(estado.quadroAtivo);
          void montarVivo();
        } catch (e) { caixa.querySelector('#matInfo').textContent = `Não dividi: ${e.message}`; }
      });
      dividir.className = 'principal';
      linha.append(dividir);
    }
    corpo.append(img, linha);
  };
  grade();
}

/**
 * Remover o fundo da foto selecionada (29/09/2026, "conseguimos colocar um botão para remover o
 * fundo?" — escolha dele: no próprio app, grátis). A biblioteca (vendor/remover-fundo.js, 860 KB)
 * só carrega no primeiro clique; o modelo (~123 MB) baixa uma vez e fica na pasta de dados. O
 * recorte vira a foto da vez (a 1ª ou a selecionada no antes e depois), como PNG transparente.
 */
/**
 * O recorte SEM mexer na foto (29/09/2026, print dele: "o removedor de fundo está alterando a
 * imagem! isso prejudica mais que ajuda"). A máscara da IA sai macia: a pessoa ficava parcialmente
 * transparente e o fundo da arte (vinho, na Dra. Exemplo) aparecia através da pele. Aqui os pixels
 * são os da foto ORIGINAL; da IA só vem a transparência, firmada — claramente pessoa fica 100%
 * opaca, claramente fundo some, e só a borda (entre 25% e 60% na máscara) fica suave.
 */
async function recorteFirme(originalBlob, mascaraBlob) {
  const [orig, masc] = await Promise.all([createImageBitmap(originalBlob), createImageBitmap(mascaraBlob)]);
  const c = document.createElement('canvas');
  c.width = orig.width;
  c.height = orig.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(masc, 0, 0, c.width, c.height);
  masc.close();
  const alfa = g.getImageData(0, 0, c.width, c.height).data;
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(orig, 0, 0);
  orig.close(); // idem: no "remover de todas" eram duas por foto esperando a limpeza
  const img = g.getImageData(0, 0, c.width, c.height);
  const px = img.data;
  const DE = 0.25 * 255;
  const ATE = 0.6 * 255;
  for (let i = 3; i < px.length; i += 4) {
    const a = alfa[i];
    px[i] = a <= DE ? 0 : a >= ATE ? 255 : Math.round(((a - DE) / (ATE - DE)) * 255);
  }
  g.putImageData(img, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

let bibliotecaDeRecorte = null;
function carregarBibliotecaDeRecorte() {
  if (window.removerFundoLib) return Promise.resolve(window.removerFundoLib);
  bibliotecaDeRecorte = bibliotecaDeRecorte || new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'vendor/remover-fundo.js';
    s.onload = () => (window.removerFundoLib ? ok(window.removerFundoLib) : erro(new Error('a biblioteca não carregou')));
    s.onerror = () => erro(new Error('não achei vendor/remover-fundo.js — rode npm run vendor:remover-fundo'));
    document.head.append(s);
  });
  return bibliotecaDeRecorte;
}
/**
 * O recorte novo (29/09/2026): BiRefNet, que não mistura roupa e cabelo escuros com fundo escuro
 * (o defeito que ele via no ISNet). Roda à parte (ver core/birefnet.js); aqui a tela só prepara os
 * pixels — createImageBitmap respeita a rotação da foto do celular — e aplica a máscara com o
 * mesmo recorteFirme. O ISNet fica de reserva: se o novo falhar, a foto sai recortada assim mesmo.
 */
const mb = (b) => Math.round((b || 0) / 1e6);
async function prepararRecorteNovo() {
  const e = await window.gerador.recorteEstado();
  if (e.pronto) return;
  recado(`Baixando o recorte novo (uma vez só, ~${mb(e.totalBytes)} MB)…`, 'atencao');
  const vigia = setInterval(async () => {
    const x = await window.gerador.recorteEstado().catch(() => null);
    if (x?.andamento) recado(`Baixando o recorte novo (uma vez só): ${mb(x.andamento.bytes)} de ${mb(x.andamento.total)} MB…`, 'atencao');
  }, 1500);
  try { await window.gerador.recorteBaixar(); } finally { clearInterval(vigia); }
}

const LADO_RECORTE = 1024; // o do modelo
async function pixelsParaRecorte(blob) {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = LADO_RECORTE;
  c.height = LADO_RECORTE;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, LADO_RECORTE, LADO_RECORTE);
  img.close(); // a foto decodificada (80 MB numa de 4000×5000) sai da memória já, não na limpeza
  return g.getImageData(0, 0, LADO_RECORTE, LADO_RECORTE).data;
}

/** A máscara (um byte por pixel) como imagem cuja transparência é ela — o que o recorteFirme lê. */
async function mascaraEmBlob(m) {
  const c = document.createElement('canvas');
  c.width = LADO_RECORTE;
  c.height = LADO_RECORTE;
  const g = c.getContext('2d');
  const img = g.createImageData(LADO_RECORTE, LADO_RECORTE);
  for (let i = 0; i < m.length; i++) img.data[i * 4 + 3] = m[i];
  g.putImageData(img, 0, 0);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

async function recorteAntigo(entrada) {
  let rf = await window.gerador.removerFundoEstado();
  if (!rf.pronto) rf = await window.gerador.removerFundoBaixar();
  const lib = await carregarBibliotecaDeRecorte();
  return lib.removeBackground(entrada, { publicPath: `${arquivoUrl(rf.pasta)}/`, model: 'isnet_fp16', output: { format: 'image/png' } });
}

/** Caminhos das fotos → caminhos dos recortes, na mesma ordem. Um lote só: o modelo carrega uma vez. */
/**
 * 🔴 O resultado de uma operação demorada volta para ONDE ela começou (08/10/2026, revisão de QA).
 * "Remover fundo" leva ~10 s e "Melhorar" mais que isso: quem trocava de card esperando recebia a
 * foto recortada do card 2 em cima do card 4. `ondeEstou()` antes da espera, `porFotoEm()` depois:
 * no mesmo lugar, o caminho de sempre; em outro card da mesma peça, grava no card de origem e
 * avisa; em outra peça, descarta e avisa.
 */
function ondeEstou() {
  return { slug: estado.slug, tarefa: estado.demanda?.id || null, modelo: estado.modelo?.codigo, quadro: estado.quadroAtivo, alvo: estado.fotoAlvo, foto: estado.foto, n: estado.quadros.length };
}
function porFotoEm(onde, foto, rotulo) {
  const mesmaPeca = onde.slug === estado.slug && onde.tarefa === (estado.demanda?.id || null) && onde.modelo === estado.modelo?.codigo && onde.n === estado.quadros.length;
  if (!mesmaPeca) { recado(`${rotulo}: ficou pronta depois que a peça mudou — não apliquei nesta.`, 'atencao'); return false; }
  if (!estado.quadros.length || onde.quadro === estado.quadroAtivo) {
    estado.fotoAlvo = onde.alvo;
    escolherFoto(foto, rotulo);
    return true;
  }
  // outro card na tela: grava no card onde o pedido nasceu
  const q = estado.quadros[onde.quadro];
  if (!q) return false;
  if (onde.alvo > 1) q.fotosExtras = { ...(q.fotosExtras || {}), [onde.alvo]: { ...(q.fotosExtras?.[onde.alvo] || {}), foto, rotulo } };
  else q.foto = foto;
  agendarRascunho();
  recado(`${rotulo}: apliquei no card ${onde.quadro + 1}, onde você pediu.`, 'bom');
  return 'outro-card';
}

async function removerFundoDe(caminhos) {
  const entradas = await Promise.all(caminhos.map(async (c) => (await fetch(arquivoUrl(c))).blob()));
  let mascaras = null;
  let aviso = '';
  try {
    await prepararRecorteNovo();
    recado(`Recortando o fundo${caminhos.length > 1 ? ` de ${caminhos.length} fotos` : ''}… (~10 s por foto)`, 'atencao');
    const lista = await Promise.all(entradas.map(pixelsParaRecorte));
    mascaras = await Promise.all((await window.gerador.recorteMascaras({ lista })).map(mascaraEmBlob));
  } catch (e) {
    aviso = ` (o recorte novo falhou — ${e.message} — usei o antigo)`;
    recado(`O recorte novo falhou; usando o antigo… (${e.message})`, 'atencao');
    mascaras = [];
    for (const en of entradas) mascaras.push(await recorteAntigo(en));
  }
  const saida = [];
  for (let i = 0; i < caminhos.length; i++) {
    const png = await recorteFirme(entradas[i], mascaras[i]);
    saida.push(await window.gerador.guardarRecorte({ png, nome: caminhos[i].split(/[\\/]/).pop() }));
  }
  return { recortes: saida, aviso };
}

$('btSemFundo').onclick = async () => {
  const bt = $('btSemFundo');
  if (bt.disabled) return;
  bt.disabled = true;
  try {
    const k = estado.fotoAlvo;
    const escolha = k > 1 ? estado.fotosExtras[k]?.foto : estado.foto;
    const caminho = escolha ? await window.gerador.caminhoDaFoto({ slug: estado.slug, foto: escolha }) : null;
    if (!caminho) throw new Error(k > 1 ? `a foto ${k} ainda não tem imagem — escolha uma antes` : 'escolha a foto antes');
    const onde = ondeEstou();
    const { recortes: [recortada], aviso } = await removerFundoDe([caminho]);
    if (porFotoEm(onde, recortada, 'sem fundo') !== true) return;
    recado(`Fundo removido${k > 1 ? ` da foto ${k}` : ''}.${aviso}`, aviso ? 'atencao' : 'bom');
    // voltar à foto de antes do recorte, num clique
    const voltar = document.createElement('button');
    voltar.textContent = '↩ Voltar à foto original';
    voltar.onclick = () => { if (k > 1) estado.fotoAlvo = k; escolherFoto(escolha, 'foto original'); recado('Foto original de volta.'); };
    $('recado').append(' ', voltar);
  } catch (e) {
    recado(`Não removi o fundo: ${e.message}`, 'erro');
  } finally {
    bt.disabled = false;
  }
};

/**
 * Todas as fotos da peça (29/09/2026, "uma opção de remover todas as fotos no lugar de uma por
 * vez"): a 1ª e as extras, e no carrossel as de TODOS os cards. Foto repetida recorta uma vez; a
 * que já está sem fundo fica. O corte (zoom e posição) de cada uma é mantido: o recorte tem o
 * mesmo tamanho da foto.
 */
function fotosDaPeca() {
  guardarQuadroAtual();
  const fotos = [];
  const juntar = (v) => { if (v && !fotos.includes(v)) fotos.push(v); };
  for (const q of estado.quadros.length ? estado.quadros : [{ foto: estado.foto, fotosExtras: estado.fotosExtras }]) {
    juntar(q.foto);
    for (const x of Object.values(q.fotosExtras || {})) juntar(x?.foto);
  }
  return fotos;
}

/** Troca cada foto pela do mapa, em todos os cards, e redesenha — ida (recorte) e volta (original). */
function trocarFotosDaPeca(mapa) {
  agendarRascunho();
  const trocar = (dono) => {
    if (mapa[dono.foto]) dono.foto = mapa[dono.foto];
    for (const x of Object.values(dono.fotosExtras || {})) if (x && mapa[x.foto]) x.foto = mapa[x.foto];
  };
  if (estado.quadros.length) {
    estado.quadros.forEach(trocar);
    mostrarQuadro(estado.quadroAtivo);
    return;
  }
  const tela = { foto: estado.foto, fotosExtras: estado.fotosExtras };
  trocar(tela);
  estado.foto = tela.foto;
  $('fotoEscolhida').textContent = 'sem fundo';
  void montarVivo();
}

$('btSemFundoTodas').onclick = async () => {
  const bt = $('btSemFundoTodas');
  if (bt.disabled) return;
  bt.disabled = true;
  try {
    const fotos = fotosDaPeca();
    const caminhos = await Promise.all(fotos.map((f) => window.gerador.caminhoDaFoto({ slug: estado.slug, foto: f }).catch(() => null)));
    // pelo NOME do arquivo que o recorte grava: uma pasta com "sem-fundo" no nome não conta
    const alvo = fotos.map((f, i) => ({ foto: f, caminho: caminhos[i] })).filter((x) => x.caminho && !/-sem-fundo-[0-9a-f]{10}\.png$/.test(x.caminho));
    if (!alvo.length) throw new Error(fotos.length ? 'as fotos da peça já estão sem fundo' : 'a peça ainda não tem foto');
    const { recortes, aviso } = await removerFundoDe(alvo.map((x) => x.caminho));
    const ida = {};
    const volta = {};
    alvo.forEach((x, i) => { ida[x.foto] = recortes[i]; volta[recortes[i]] = x.foto; });
    trocarFotosDaPeca(ida);
    recado(`Fundo removido de ${alvo.length} foto${alvo.length > 1 ? 's' : ''}.${aviso}`, aviso ? 'atencao' : 'bom');
    const voltar = document.createElement('button');
    voltar.textContent = '↩ Voltar às fotos originais';
    voltar.onclick = () => { trocarFotosDaPeca(volta); recado('Fotos originais de volta.'); };
    $('recado').append(' ', voltar);
  } catch (e) {
    recado(`Não removi o fundo: ${e.message}`, 'erro');
  } finally {
    bt.disabled = false;
  }
};
// Fotos-Cliente-Clínica (item 4 do plano lado a lado, 29/09/2026): a mesma folha do material.
// Os links do cadastro vêm primeiro (30/09/2026): com um, abre direto; com vários, pergunta qual. Sem
// nenhum, a Fotos-Cliente-Clínica achada pelo caminho, como antes.
$('btSortearCliente').onclick = () => void tentar(() => distribuirFotosDaPasta({ fonte: 'cliente', deNovo: !!estado.sorteouDoCliente }).then((r) => { estado.sorteouDoCliente = true; return r; }), 'sortear as fotos do cliente');

$('btFotosDrive').onclick = async () => {
  const links = String(estado.cliente?.tokens?.drive?.fotos || '').split('\n').filter(Boolean);
  const abrir = (url, titulo) => abrirFolhaMaterial({ url }, estado.demanda, { titulo });
  if (links.length === 1) return void abrir(links[0], `Fotos do cliente — ${estado.cliente.nome}`);
  if (links.length > 1) {
    const f = avisoEmFolha(`<b>Fotos de ${escaparHtml(estado.cliente.nome)}</b> — qual pasta?<div class="lista" id="escolhaPasta" style="margin-top:10px"></div>`);
    const lista = document.getElementById('escolhaPasta');
    links.forEach((url, i) => {
      const b = document.createElement('button');
      b.textContent = `Pasta ${i + 1} · …${url.slice(-18)}`;
      b.title = url;
      b.onclick = () => { f.fechar(); void abrir(url, `Fotos do cliente — pasta ${i + 1}`); };
      lista.append(b);
    });
    return;
  }
  const p = await tentar(() => window.gerador.fotosDoClienteNoDrive(estado.slug), 'achar as fotos do cliente no Drive');
  if (p) await abrir(p.url, `Fotos do cliente — ${p.nome}`);
};

/**
 * Melhorar a foto com IA.
 *
 * 🔴 O botão só aparece quando a foto é MENOR que a capa. Os vídeos da Dra.
 * Exemplo são 720x1280 contra os 1080x1920 da capa: é exatamente o caso em que
 * isto serve. Foto que já tem pixel sobrando não ganha nada e gastaria crédito.
 *
 * E o custo aparece no botão. São 90 créditos por imagem (medido numa
 * imagem 2x) — gasto pequeno, mas gasto real, e
 * quem clica tem que saber antes.
 */
function precisaMelhorar() {
  const m = estado.fotoMedidas;
  if (!m?.largura || !m?.altura) return null;
  const fator = Math.max((estado.modelo?.largura || 1080) / m.largura, (estado.modelo?.altura || 1920) / m.altura);
  if (fator <= 1.05) return null;
  return { fator: Math.round(fator * 100) / 100, escala: fator > 2 ? '4x' : '2x' };
}

function desenharMelhorar() {
  const p = precisaMelhorar();
  const b = $('btMelhorar');
  b.classList.toggle('escondido', !p);
  if (!p) return;
  const m = estado.fotoMedidas;
  b.textContent = `Melhorar ${p.escala}`;
  b.title =
    `A foto tem ${m.largura}×${m.altura} e a peça pede ${estado.modelo?.largura || 1080}×${estado.modelo?.altura || 1920} — ela entra esticada ${p.fator}x. ` +
    `Melhorar usa IA (Magnific) e gasta ~90 créditos.`;
}

$('btMelhorar').onclick = async () => {
  const p = precisaMelhorar();
  if (!p) return;
  const b = $('btMelhorar');
  b.disabled = true;
  b.textContent = 'melhorando…';
  recado('Mandando a foto para o Magnific — isso gasta ~90 créditos.', 'atencao');

  // é a FOTO 1 que melhora: o resultado volta para ela, mesmo com a foto 2 selecionada depois
  const onde = { ...ondeEstou(), alvo: 1 };
  const r = await tentar(
    () => window.gerador.melhorarFoto(estado.slug, estado.foto, p.escala),
    'melhorar a foto',
  );
  b.disabled = false;
  desenharMelhorar();
  if (!r) return;

  // A foto melhorada entra como a foto da capa, e o enquadramento é recalculado:
  // as porcentagens continuam valendo, mas o limite de zoom nítido muda.
  if (porFotoEm(onde, r.arquivo, `foto melhorada ${p.escala}`) !== true) return;
  recado(
    `Foto de ${r.antes?.largura}×${r.antes?.altura} virou ${r.depois?.largura}×${r.depois?.altura}` +
      (r.doCache ? ' (já estava pronta, sem gastar crédito).' : ' — ~90 créditos.'),
    'bom',
  );
};

/**
 * Gerar imagem por IA (26/10/2026, aprovado por ele). Uma folha: a descrição, e o custo ANTES — os
 * créditos e de qual conta (o espaço principal ou a pessoal, pelo espaço do cliente). Só o botão "Gerar" gasta; o
 * resultado entra como a foto da peça, como o Melhorar. Sem a chave do espaço, a folha diz onde colar.
 */
$('btGerarImagem').onclick = async () => {
  if (!estado.slug) return recado('Escolha o cliente antes de gerar a imagem.', 'atencao');
  const o = await tentar(() => window.gerador.imagemOrcamento(estado.slug), 'gerar imagem');
  if (!o) return;
  const folha = document.createElement('div');
  folha.className = 'folha';
  folha.id = 'folhaGerarImagem';
  folha.innerHTML = `<div class="caixa"><h3>Gerar imagem por IA</h3>
    <textarea id="giTexto" rows="4" placeholder="Descreva a foto: quem/o quê, onde, luz, enquadramento…" style="width:100%"></textarea>
    <div class="subtitulo" id="giCusto"></div>
    <div class="rodape"><button id="giCancelar">Cancelar</button><button class="principal" id="giGerar"></button></div></div>`;
  document.body.appendChild(folha);
  const fechar = () => folha.remove();
  folha.querySelector('#giCancelar').onclick = fechar;
  folha.onclick = (e) => { if (e.target === folha) fechar(); };
  const custo = folha.querySelector('#giCusto');
  const gerar = folha.querySelector('#giGerar');
  custo.textContent = o.falta || o.frase;
  custo.classList.toggle('erro', !!o.falta);
  gerar.textContent = `Gerar (~${o.creditos} créditos)`;
  gerar.disabled = !!o.falta;
  folha.querySelector('#giTexto').focus();
  gerar.onclick = async () => {
    const prompt = folha.querySelector('#giTexto').value.trim();
    if (!prompt) { custo.textContent = 'Descreva a imagem primeiro.'; return; }
    gerar.disabled = true;
    gerar.textContent = 'gerando…';
    const onde = { ...ondeEstou(), alvo: estado.fotoAlvo || 1 };
    recado(`Gerando a imagem — ${o.frase}`, 'atencao');
    const r = await tentar(() => window.gerador.imagemGerar({ slug: estado.slug, prompt, largura: estado.modelo?.largura, altura: estado.modelo?.altura }), 'gerar imagem');
    fechar();
    if (!r) return;
    if (porFotoEm(onde, r.arquivo, 'imagem gerada por IA') === false) return;
    recado(`Imagem gerada (${r.medidas?.largura}×${r.medidas?.altura}) — ~${r.creditos} créditos da ${o.conta === 'principal' ? 'conta do espaço principal' : 'conta pessoal'}.`, 'bom');
  };
};

// ----------------------------------------------------------------------- ações

function valoresDaTela() {
  const v = {};
  for (const el of document.querySelectorAll('#campos [data-slot]')) v[el.dataset.slot] = el.value;
  for (const s of estado.modelo.slots) {
    if (s.slot === 'autor_nome') v[s.slot] = $('autorNome').value;
    if (s.slot === 'autor_handle') v[s.slot] = $('autorHandle').value;
  }
  return v;
}

/** O carrossel inteiro: guarda o quadro que está na tela e manda todos de uma vez. */
async function gerarCarrossel({ doEnvio = false } = {}) {
  if (estado.gerando || (estado.enviando && !doEnvio)) return;
  estado.gerando = true;
  try {
    return await gerarCarrosselDeFato();
  } finally {
    estado.gerando = false;
    $('carregando').classList.add('escondido');
    $('btGerar').disabled = false;
  }
}

async function gerarCarrosselDeFato() {
  guardarQuadroAtual();
  await enquadrarQuadrosNaoVisitados();
  const vazios = estado.quadros
    .map((q, i) => (Object.values(q.valores || {}).some((v) => String(v).trim()) ? null : i + 1))
    .filter(Boolean);
  // quadro sem texto não barra (29/09/2026, "se eu não coloquei é porque não vai ter"): avisa e segue
  if (vazios.length) recado(`quadro ${vazios.join(', ')} sem texto — gerando assim mesmo`, 'atencao');

  $('carregando').classList.remove('escondido');
  $('btGerar').disabled = true;
  recado('');
  const r = await tentar(
    () =>
      window.gerador.gerarCarrossel({
        estado: fotografarRascunho(),
        caixas: estado.caixas,
        fontes: estado.fontes,
        slug: estado.slug,
        modelo: estado.modelo.codigo,
        // Cada quadro leva o que é DELE — e o padrão do modelo no que nunca foi mexido.
        quadros: estado.quadros.map(pedidoDoQuadro),
        foto: estado.foto,
        efeitos: acabamentoValido(),
        ordem: estado.ordem,
        ancoraY: ancoraDaPosicao(),
        enquadramento: enquadramentoPedido(),
        corpos: estado.corpos,
        cores: estado.cores,
        soltos: soltosDaPeca(),
          pesos: estado.pesos,
        progresso: !!estado.progresso,
        data: $('data').value.trim() || null,
        tarefa: estado.demanda?.id || null,
      }),
    'gerar carrossel',
  );
  $('carregando').classList.add('escondido');
  $('btGerar').disabled = false;
  if (!r) return;

  // O último quadro fica como peça "atual" para baixar e enviar; os outros estão na pasta.
  const ultimo = r.quadros[r.quadros.length - 1];
  estado.pecaId = ultimo.pecaId;
  estado.arquivo = ultimo.arquivo;
  estado.arquivosDaPeca = r.quadros.map((q) => q.arquivo); // o PDF de aprovação usa todos (Story 8.10)
  $('btBaixar').disabled = false;
  $('btPasta').disabled = false;
  $('btEnviar').disabled = !!estado.enviando;
  // 🔴 Os avisos FICAM (08/10/2026, QA): cada recado apagava o anterior, e "quadro 3: a foto NÃO
  // vai aparecer" sumia atrás de "6 quadros gerados" — o carrossel subia com recado verde.
  const avisos = r.avisos || [];
  const graves = avisos.filter((a) => !/saiu sem ele/.test(a));
  recado(`${r.quadros.length} quadros gerados${avisos.length ? ` · ⚠ ${avisos.join(' · ')}` : ''}`, graves.length ? 'ruim' : avisos.length ? 'atencao' : 'bom');
  return { avisos: graves };
}

async function gerar({ doEnvio = false } = {}) {
  if (estado.modelo?.tipo === 'carrossel') return gerarCarrossel({ doEnvio });
  // uma geração por vez, e nenhuma por fora enquanto um envio está em curso (⌘+Enter)
  if (estado.gerando || (estado.enviando && !doEnvio)) return;
  estado.gerando = true;
  try {
    return await gerarDeFato();
  } finally {
    estado.gerando = false;
    $('carregando').classList.add('escondido');
    $('btGerar').disabled = false;
  }
}

async function gerarDeFato() {
  $('carregando').classList.remove('escondido');
  $('btGerar').disabled = true;
  recado('');

  const r = await tentar(
    () =>
      window.gerador.gerar({
        ...pedidoDaPeca(),
        estado: fotografarRascunho(),
        data: $('data').value.trim() || null,
        tarefa: estado.demanda?.id || null,
      }),
    'gerar',
  );

  $('carregando').classList.add('escondido');
  $('btGerar').disabled = false;
  if (!r) return;

  estado.pecaId = r.pecaId;
  estado.arquivo = r.arquivo;
  estado.arquivosDaPeca = [r.arquivo];
  $('btBaixar').disabled = false;
  $('btPasta').disabled = false;
  $('btEnviar').disabled = !!estado.enviando;
  // O palco continua vivo depois de gerar: o PNG usa o MESMO html, então não há
  // o que conferir numa imagem estática — e trocar para ela interromperia a
  // edição, que é justamente o que se quer poder continuar.
  $('guia').classList.toggle('escondido', !$('verGuia').checked);

  const marcas = [];
  const ajustes = r.medidas.ajustes || [];
  for (const a of ajustes) {
    if (a.problema) marcas.push({ texto: a.problema, tipo: 'ruim' });
    else if (a.para < a.de) marcas.push({ texto: `${a.slot}: ${a.de}→${a.para}px para caber`, tipo: '' });
  }
  const fonteRuim = r.medidas.fontes.filter((f) => !f.disponivel);
  marcas.push(
    fonteRuim.length
      ? { texto: `fonte trocada em: ${fonteRuim.map((f) => f.slot).join(', ')}`, tipo: 'ruim' }
      : { texto: 'fontes da marca aplicadas', tipo: 'bom' },
  );
  marcas.push({ texto: `peça ${r.pecaId}`, tipo: '' });
  selos(marcas);

  if (r.avisos.length) recado(`⚠ ${r.avisos.join(' · ')}`, 'atencao');
  return { avisos: r.avisos.filter((a) => !/saiu sem ele/.test(a)) };
}

async function enviar() {
  // 🔴 Um envio por vez (08/10/2026, QA): o Gerar de dentro reabilitava o botão no meio do envio,
  // e um segundo clique gerava, subia e comentava no ClickUp de novo.
  if (estado.enviando || estado.gerando) return;
  estado.enviando = true;
  $('btEnviar').disabled = true;
  atividade('Conferindo, gerando e enviando ao Drive…');
  try {
    await enviarDeFato();
  } finally {
    atividade(null);
    estado.enviando = false;
    $('btEnviar').disabled = false;
  }
}

async function enviarDeFato() {
  // A conferência antes de subir (Story 8.10): erro abre a lista e o envio para; "Enviar assim
  // mesmo" na lista é a decisão dele, vendo os problemas.
  const conferencia = await conferirPeca();
  const erros = conferencia.filter((p) => p.gravidade === 'erro');
  const chaveConf = erros.map((p) => p.texto).join(' | ');
  if (erros.length && estado.conferenciaAceita !== chaveConf) {
    abrirConferencia(conferencia, { paraEnviar: true });
    recado(`Não enviei: a conferência achou ${erros.length} problema(s). Veja a lista.`, 'ruim');
    return;
  }
  estado.conferenciaAceita = null;
  const cards = estado.modelo?.tipo === 'carrossel' && estado.quadros.length > 1 ? [...estado.cardsAEnviar] : [];
  // 🔴 Enviar gera de novo ANTES de subir, sempre (08/10/2026, "o card que fiz e o que foi
  // exportado, completamente diferente! O que foi feito tem que ser 100% passado para o Drive").
  // O que sobe é o PNG, e o da última geração pode ser de antes da última mexida — o botão não
  // tinha como saber. Agora o arquivo que sobe é feito na hora, do que está na tela.
  recado(cards.length ? `gerando de novo para enviar ${cards.length === 1 ? 'o card' : 'os cards'} ${listaDeCards(cards)}…` : 'gerando o que está na tela para enviar…', 'atencao');
  const feito = await gerar({ doEnvio: true });
  if (!feito) { recado('Não gerou — nada foi enviado. Veja o aviso e tente de novo.', 'ruim'); return; }
  // Aviso grave da geração (foto que não vai aparecer, foto que não baixou): o envio PARA. O
  // segundo clique, com os mesmos avisos, sobe assim mesmo — a decisão é dele, mas vendo o aviso.
  const chave = feito.avisos.join(' | ');
  if (chave && estado.avisosAceitos !== chave) {
    estado.avisosAceitos = chave;
    recado(`⚠ NÃO ENVIEI. A geração avisou: ${feito.avisos.join(' · ')} — corrija, ou clique em Enviar de novo para subir assim mesmo.`, 'ruim');
    return;
  }
  estado.avisosAceitos = null;
  recado('subindo no Drive…', 'atencao');

  const r = await tentar(
    () =>
      window.gerador.enviar({
        pecaId: estado.pecaId,
        data: $('data').value.trim() || null,
        tarefa: estado.demanda?.id || null,
        avisarClickUp: podeAvisarClickUp() && $('avisarClickUp').checked,
        cards: cards.length ? cards : null,
      }),
    'enviar',
  );
  if (!r) return;

  const quais = r.cards?.length ? ` (só ${r.cards.length === 1 ? 'o card' : 'os cards'} ${listaDeCards(r.cards)})` : r.arquivos > 1 ? ` (${r.arquivos} cards)` : '';
  const partes = [`${r.substituiu ? 'Substituído' : 'Enviado'}${quais} em ${r.caminho}`];
  if (podeAvisarClickUp() && !$('avisarClickUp').checked) partes.push('ClickUp não avisado (caixa desmarcada)');
  // o carrossel ficou menor que o que já estava na pasta: os de número maior são da versão antiga
  if (r.sobrando?.length) partes.push(`⚠ na pasta ainda ${r.sobrando.length === 1 ? 'há' : 'há'} ${r.sobrando.join(', ')} de uma versão anterior — apague no Drive`);

  // Cada etapa do ciclo aparece separada: se o comentário entrou e o status
  // falhou, quem está olhando precisa saber para não repetir o comentário.
  if (r.ciclo) {
    if (r.ciclo.comentario) partes.push(`comentário — ${r.ciclo.comentario}`);
    if (r.ciclo.status) partes.push(`status — ${r.ciclo.status}`);
    if (r.ciclo.responsavel) partes.push(`responsável — ${r.ciclo.responsavel}`);
  } else if (!r.tarefa && podeAvisarClickUp()) {
    partes.push('sem tarefa vinculada: o ClickUp não foi avisado');
  }

  const houveFalha = r.ciclo && Object.values(r.ciclo).some((v) => typeof v === 'string' && v.startsWith('falhou'));
  recado(partes.join(' · '), houveFalha || r.sobrando?.length ? 'atencao' : 'bom');

  const link = document.createElement('button');
  link.textContent = 'Abrir pasta no Drive';
  link.onclick = () => window.gerador.abrirLink(r.link);
  $('recado').append(' ', link);
}

// --------------------------------------------------------------------- eventos

$('cliente').onchange = async (e) => {
  // outro cliente é outra peça: a demanda, os cards e as fotos do anterior não vão junto
  if (rascunhoAgendado) await salvarRascunhoJa();
  pedidoDemanda += 1;
  estado.slug = e.target.value;
  zerarPeca();
  desenharSeletorDeModelos(); // os modelos DESTE cliente: o de outro cliente sai da lista
  await trocarModelo(); // os campos nascem de novo, com a memória DESTE cliente
  await carregarCliente();
  await montarVivo();
  comecarHistorico();
};
$('modelo').onchange = async () => {
  // o que está nos campos é do card: guarda antes de os campos do modelo novo nascerem
  const antes = estado.quadros.length ? null : Object.fromEntries([...document.querySelectorAll('#campos [data-slot]')].map((c) => [c.dataset.slot, c.value]));
  if (estado.quadros.length) guardarQuadroAtual();
  await trocarModelo();
  if (estado.modelo.tipo === 'carrossel' && estado.quadros.length) {
    const n = await reencaixarCopy();
    mostrarQuadro(Math.min(estado.quadroAtivo, estado.quadros.length - 1));
    if (n) recado(`Texto de ${n} card(s) passado para os campos deste modelo — confira.`);
  } else if (antes && Object.values(antes).some((v) => String(v).trim())) {
    // capa e estático: a frase que estava na tela segue para os campos do modelo novo — no campo
    // de mesmo nome quando ele existe; senão, dividida de novo pelos campos deste modelo
    const r = await window.gerador.encaixarCopy({ modelo: estado.modelo.codigo, quadros: [{ valores: antes }] }).catch(() => null);
    const v = r?.[0] || antes;
    for (const c of document.querySelectorAll('#campos [data-slot]')) {
      if (!(c.dataset.slot in v)) continue;
      c.value = v[c.dataset.slot] || '';
      c.dispatchEvent(new Event('input'));
    }
  }
  await montarVivo();
};
$('btGerar').onclick = gerar;
$('btEnviar').onclick = enviar;

$('btPrint').onclick = async () => {
  const p = await tentar(() => window.gerador.printRecente(), 'print');
  if (p) escolherFoto(p, /colada-/.test(p) ? 'imagem copiada' : `print: ${p.split(/[\\/]/).pop()}`);
};

/**
 * Cmd/Ctrl+V no estúdio (22/10/2026): a imagem copiada vira a foto do card (a selecionada, como o botão).
 * Dentro de um campo de texto, o colar é do texto — não mexe.
 */
// pelo evento de colar (o menu "Colar" do Electron) e pela tecla, se o evento não vier — um só por vez
let colando = 0;
const foraDoTexto = (alvo) => !alvo?.closest?.('input, textarea, select, [contenteditable="true"], .folha');
// o editor de modelo tem o Cmd+V dele (colar camadas)
const noEstudio = () => !!(estado.slug && estado.modelo && !document.body.classList.contains('no-painel') && !document.querySelector('.editor-modelo'));
async function colarImagemNoCard() {
  if (Date.now() - colando < 800) return;
  colando = Date.now();
  const p = await tentar(() => window.gerador.imagemColada(), 'colar a imagem');
  if (p) { escolherFoto(p, 'imagem colada'); recado('Imagem colada no card.'); }
  else if (p === null) recado('Nenhuma imagem copiada para colar.', 'atencao');
}
document.addEventListener('paste', (e) => {
  if (!foraDoTexto(e.target) || !noEstudio()) return;
  const temImagem = [...(e.clipboardData?.items || [])].some((i) => i.kind === 'file' || i.type.startsWith('image/'));
  if (!temImagem) return;
  e.preventDefault();
  void colarImagemNoCard();
});
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'v' || e.shiftKey || e.altKey) return;
  if (!foraDoTexto(e.target) || !noEstudio()) return;
  // o evento de colar chega logo depois quando o menu existe; sem ele, a tecla resolve
  setTimeout(() => { if (Date.now() - colando > 800) void colarImagemNoCard(); }, 150);
});

$('btDrive').onclick = async () => {
  const alvo = $('pastasDrive');
  if (alvo.children.length) { alvo.innerHTML = ''; return; }

  const pastas = await tentar(() => window.gerador.pastasDrive(estado.slug), 'abrir o Drive');
  if (!pastas) return;
  for (const p of pastas) {
    const b = document.createElement('button');
    b.textContent = p.curto;
    b.onclick = () => window.gerador.abrirLink(p.url);
    alvo.appendChild(b);
  }
  recado('Baixe a foto do Drive e traga em "Arquivo…".', 'atencao');
};

/**
 * Várias fotos no acervo (30/09/2026): pelo botão (seleção múltipla) ou soltando as fotos em cima do
 * acervo. Todas com o tipo escolhido ao lado; a repetida não entra de novo.
 */
async function guardarLote(caminhos) {
  if (!estado.slug) return;
  recado('Guardando as fotos no acervo…', 'atencao');
  const r = await tentar(() => window.gerador.guardarFotosLote({ slug: estado.slug, tipo: $('tipoLote').value, caminhos }), 'guardar as fotos');
  if (!r) { recado(''); return; }
  await carregarCliente();
  const partes = [`${r.guardadas} foto(s) guardada(s) no acervo`];
  if (r.repetidas) partes.push(`${r.repetidas} já estava(m) lá`);
  if (r.puladas.length) partes.push(`fora: ${r.puladas.join(', ')}`);
  recado(partes.join(' · ') + '.', r.puladas.length ? 'atencao' : 'bom');
}
$('btFotosLote').onclick = () => void guardarLote(null);

/**
 * Alinhar no editor de conteúdo (30/09/2026, "um botão de alinhamento na parte de conteúdo, só tem no
 * editor! assim ficaria fácil de alinhar fotos e outras coisas"). Os mesmos seis botões do editor.
 *   - Foto (a da vez): encosta a borda da foto na borda do recorte, ou centra — é a mira no canto
 *     (0/50/100) e o deslize zerado.
 *   - Logo e seta: a posição na arte, com a margem do editor (a mesma que ele deixa lá).
 */
let alvoDoAlinhar = 'foto';
function desenharAlinhar() {
  const doc = $('palcoVivo').contentDocument;
  const alvos = [['foto', estado.fotoAlvo > 1 ? `Foto ${estado.fotoAlvo}` : 'Foto']];
  // só o que aparece na arte: logo sem arquivo (ou desligada) não vira botão sem efeito
  const visivel = (sel) => (doc?.querySelector(sel)?.getBoundingClientRect().width || 0) > 0;
  if (visivel('[data-elemento="logo"]')) alvos.push(['logo', 'Logo']);
  if (visivel('[data-elemento="seta"]')) alvos.push(['seta', 'Seta']);
  if (!alvos.some(([a]) => a === alvoDoAlinhar)) alvoDoAlinhar = 'foto';
  const linha = $('alinharAlvo');
  linha.innerHTML = '';
  for (const [a, rotulo] of alvos) {
    const b = document.createElement('button');
    b.textContent = rotulo;
    b.className = a === alvoDoAlinhar ? 'principal' : '';
    b.onclick = () => { alvoDoAlinhar = a; desenharAlinhar(); };
    linha.append(b);
  }
  const botoes = $('alinharBotoes');
  if (!botoes.children.length && typeof ICONE_ALINHAR !== 'undefined') {
    for (const [lado, dica] of [['esquerda', 'Encosta na esquerda'], ['centro-h', 'Centro na horizontal'], ['direita', 'Encosta na direita'], ['topo', 'Encosta no topo'], ['meio-v', 'Centro na vertical'], ['base', 'Encosta na base']]) {
      const b = document.createElement('button');
      b.dataset.alinhar = lado;
      b.title = dica;
      b.innerHTML = ICONE_ALINHAR[lado];
      b.onclick = () => alinharNoConteudo(lado);
      botoes.append(b);
    }
  }
}

function alinharNoConteudo(lado) {
  const horizontal = ['esquerda', 'centro-h', 'direita'].includes(lado);
  const pos = { esquerda: 0, 'centro-h': 50, direita: 100, topo: 0, 'meio-v': 50, base: 100 }[lado];
  if (alvoDoAlinhar === 'foto') {
    // a borda da foto na borda do recorte: mira no canto, deslize zerado
    if (horizontal) { mudarEnquadramento('x', pos); mudarEnquadramento('dx', 0); } else { mudarEnquadramento('y', pos); mudarEnquadramento('dy', 0); }
    recado(`Foto ${{ esquerda: 'encostada à esquerda', 'centro-h': 'no centro', direita: 'encostada à direita', topo: 'encostada no topo', 'meio-v': 'no meio', base: 'encostada na base' }[lado]}.`);
    return;
  }
  const doc = $('palcoVivo').contentDocument;
  const el = doc?.querySelector(`[data-elemento="${alvoDoAlinhar}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const W = estado.modelo?.largura || 1080;
  const H = estado.modelo?.altura || 1350;
  let margem = 0;
  try { margem = Number(localStorage.getItem('editorMargem')) || 0; } catch { /* sem memória */ }
  const valor = horizontal
    ? { x: Math.round(pos === 0 ? margem : pos === 100 ? W - margem - r.width : (W - r.width) / 2) }
    : { y: Math.round(pos === 0 ? margem : pos === 100 ? H - margem - r.height : (H - r.height) / 2) };
  agendarRascunho();
  mudarSolto(alvoDoAlinhar, valor);
  desenharSoltos();
  void montarVivo();
  recado(`${alvoDoAlinhar === 'logo' ? 'Logo' : 'Seta'} alinhada${margem ? ` (margem ${margem} px)` : ''}.`);
}

/** O aviso da foto que não cobre o recorte (a prévia mede e conta; ver render.js, COBERTURA). */
function mostrarCobertura(vazadas) {
  const el = $('avisoFotoVazada');
  const lista = (vazadas || []).filter((v) => v.lados?.length);
  el.classList.toggle('escondido', !lista.length);
  if (!lista.length) return;
  el.textContent = `⚠ ${lista.map((v) => `A foto${v.foto > 1 ? ` ${v.foto}` : ''} não cobre o fundo inteiro — aparece o fundo ${v.lados.join(', ')}`).join(' · ')}. (É só um aviso: arraste de volta, use "Voltar ao padrão" ou alinhe.)`;
}
{
  const alvo = $('acervo');
  alvo.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); alvo.classList.add('soltando'); } });
  alvo.addEventListener('dragleave', () => alvo.classList.remove('soltando'));
  alvo.addEventListener('drop', (e) => {
    e.preventDefault();
    alvo.classList.remove('soltando');
    const caminhos = [...(e.dataTransfer?.files || [])].map((f) => window.gerador.caminhoDoArquivo(f)).filter(Boolean);
    if (caminhos.length) void guardarLote(caminhos);
  });
}

$('btArquivo').onclick = async () => {
  const p = await window.gerador.escolherArquivo('Escolher a foto da capa');
  if (p) escolherFoto(p, p.split(/[\\/]/).pop());
};

/**
 * O resumo da identidade no estúdio (30/09/2026): as três miniaturas, o que o card mostra, o @ e
 * a logo do topo — e o botão para o cadastro, onde tudo isso se muda. Antes eram oito botões
 * soltos aqui; ele pediu para levar logos e afins para o cadastro do cliente.
 */
function desenharAssets() {
  const t = estado.cliente?.tokens?.assets || {};
  const pintar = (id, p) => {
    const el = $(id);
    el.style.backgroundImage = p ? `url("${arquivoUrl(p)}?v=${Date.now()}")` : 'none';
    el.classList.toggle('vazia', !p);
  };
  pintar('resumoLogoTopo', t.logo_topo);
  pintar('resumoLogoIcone', t.logo_icone);
  pintar('resumoPfp', t.pfp);
  const usaLogo = t.icone_card === 'logo';
  const doCard = usaLogo ? t.logo_icone || t.logo_topo : t.pfp;
  const handle = estado.cliente?.tokens?.textos?.autor_handle;
  const partes = [
    doCard ? `card com ${usaLogo ? 'a logo' : 'a foto'}` : `⚠ card sem ${usaLogo ? 'logo' : 'foto'} cadastrada`,
    handle || 'sem @',
    usaLogo ? 'logo no card (sem logo no topo)' : t.logo_topo_ligada === 'nao' ? 'sem logo no topo' : t.logo_topo ? 'logo no topo' : 'sem logo horizontal',
  ];
  $('resumoCadastro').textContent = partes.join(' · ');
}

$('btEditarCadastro').onclick = () => {
  if (!estado.cliente) return;
  void abrirFolhaCliente(estado.cliente, {
    // o que mudou no cadastro aparece na peça ao fechar
    aoFechar: async () => { await carregarCliente(); await montarVivo(); recado('Cadastro do cliente atualizado na peça.'); },
  });
};

for (const id of ['amostraSem', 'amostraCom']) {
  $(id).onclick = () => {
    estado.efeitos = $(id).dataset.efeitos === '1';
    localStorage.setItem('efeitos', estado.efeitos ? '1' : '0');
    $('amostraSem').classList.toggle('ativa', !estado.efeitos);
    $('amostraCom').classList.toggle('ativa', estado.efeitos);
    // Classe no body: barata, vai por mensagem.
    $('palcoVivo').contentWindow?.postMessage(
      { tipo: 'classe', nome: 'com-efeitos', ligada: acabamentoValido() },
      '*',
    );
  };
}

// Clicar no selo desfaz o arrasto: sem isso, voltar à posição original exigiria
// acertar o pixel de novo na mão.
$('estadoVivo').style.cursor = 'pointer';
$('estadoVivo').title = 'clique para voltar à ordem do modelo';
$('estadoVivo').onclick = ordemPadrao;

$('btPuxar').onclick = () => {
  const v = $('tarefa').value.trim();
  if (v) void puxarDemanda(v);
};
$('tarefa').onkeydown = (e) => { if (e.key === 'Enter') $('btPuxar').click(); };

/**
 * A lista de demandas do estúdio. Igual ao painel (Story 1.5): "minhas" são TODAS as demandas
 * dele nas 5 listas do /agenda — carrossel, estático, capa —; "todas as capas" é a lista de capas
 * do time. Antes só lia capas, e ele achou que o pedido "pode colocar todas as minhas" não tinha
 * chegado (24/09/2026).
 */
/**
 * A barra de pesquisa e de status das demandas (30/09/2026, "pesquisar o nome da demanda … e poder
 * filtrar por status"). A regra mora em core/filtro-demandas.js; aqui só a tela. Os status marcados
 * ficam lembrados por lista (painel, estúdio) neste computador; a busca começa vazia.
 *
 * Filtros prontos (Story 9.2b, 20/10/2026, só onde `prontos` vem — o painel): "até sexta", "deste
 * cliente" (entre os clientes da lista) e o tipo ("carrosséis" e os outros presentes), combinando com a
 * busca e os status. O critério é `filtroDemandas.filtrarPorLista`, o mesmo da CLI (`--ate`, `--cliente`,
 * `--tipo`); o "hoje" vem do processo principal (`prontos.hoje()`), nunca do relógio da tela.
 */
const PLURAL_DO_TIPO = { capa: 'capas', estatico: 'estáticos', carrossel: 'carrosséis', story: 'stories', reels: 'reels', outro: 'outros' };
function filtroDeDemandas(el, chave, redesenhar, { prontos = null } = {}) {
  const memoria = `filtroStatus:${chave}`;
  let lembrados = [];
  try { lembrados = JSON.parse(localStorage.getItem(memoria) || '[]'); } catch { /* sem memória, sem filtro */ }
  const f = { busca: '', status: new Set(lembrados), lista: [], ateSexta: false, slug: null, tipo: null };
  el.innerHTML = '<input type="search" placeholder="Pesquisar: cliente, título, tipo, data (14/10)…" /><div class="chips-status"></div>' +
    (prontos ? '<div class="chips-prontos"></div>' : '') + '<div class="subtitulo contagem"></div>';
  const campo = el.querySelector('input');
  campo.oninput = () => { f.busca = campo.value; redesenhar(); };
  const guardar = () => { try { localStorage.setItem(memoria, JSON.stringify([...f.status])); } catch { /* sem memória */ } };
  const chips = () => {
    const alvo = el.querySelector('.chips-status');
    alvo.innerHTML = '';
    const todos = document.createElement('button');
    todos.textContent = `todos · ${f.lista.length}`;
    todos.className = f.status.size ? '' : 'ativo';
    todos.onclick = () => { f.status.clear(); guardar(); redesenhar(); };
    alvo.append(todos);
    for (const { status, quantas } of filtroDemandas.statusDaLista(f.lista)) {
      const b = document.createElement('button');
      b.dataset.status = status;
      b.textContent = `${status} · ${quantas}`;
      b.className = f.status.has(status) ? 'ativo' : '';
      b.onclick = () => { if (f.status.has(status)) f.status.delete(status); else f.status.add(status); guardar(); redesenhar(); };
      alvo.append(b);
    }
  };
  const chipsProntos = () => {
    const alvo = el.querySelector('.chips-prontos');
    if (!alvo) return;
    alvo.innerHTML = '';
    const hoje = prontos.hoje();
    const sexta = document.createElement('button');
    sexta.dataset.pronto = 'ate-sexta';
    sexta.textContent = hoje ? `até sexta · ${filtroDemandas.proximaSexta(hoje).slice(8, 10)}/${filtroDemandas.proximaSexta(hoje).slice(5, 7)}` : 'até sexta';
    sexta.className = f.ateSexta ? 'ativo' : '';
    sexta.disabled = !hoje;
    sexta.onclick = () => { f.ateSexta = !f.ateSexta; redesenhar(); };
    alvo.append(sexta);
    // deste cliente: só os presentes na lista (e casados com um cliente daqui — o critério é o slug)
    const clientes = new Map();
    for (const c of f.lista) if (c.slug && !clientes.has(c.slug)) clientes.set(c.slug, c.cliente || c.slug);
    if (clientes.size) {
      const sel = document.createElement('select');
      sel.dataset.pronto = 'cliente';
      sel.className = f.slug ? 'ativo' : '';
      sel.innerHTML = `<option value="">de todos os clientes</option>` +
        [...clientes].sort((a, b) => a[1].localeCompare(b[1])).map(([slug, nome]) => `<option value="${escaparHtml(slug)}"${slug === f.slug ? ' selected' : ''}>deste cliente: ${escaparHtml(nome)}</option>`).join('');
      sel.onchange = () => { f.slug = sel.value || null; redesenhar(); };
      alvo.append(sel);
    }
    const tipos = new Map();
    for (const c of f.lista) tipos.set(c.tipo, (tipos.get(c.tipo) || 0) + 1);
    for (const [tipo, quantas] of [...tipos].sort((a, b) => b[1] - a[1])) {
      const b = document.createElement('button');
      b.dataset.pronto = `tipo-${tipo}`;
      b.textContent = `${PLURAL_DO_TIPO[tipo] || tipo} · ${quantas}`;
      b.className = f.tipo === tipo ? 'ativo' : '';
      b.onclick = () => { f.tipo = f.tipo === tipo ? null : tipo; redesenhar(); };
      alvo.append(b);
    }
  };
  /** A lista que chegou → a que aparece. */
  f.aplicar = (lista) => {
    f.lista = lista || [];
    // status lembrado que não existe mais nesta lista não esconde tudo sem ninguém entender
    for (const s of [...f.status]) if (!f.lista.some((c) => String(c.status || '').toLowerCase() === s)) f.status.delete(s);
    // o mesmo para o cliente e o tipo escolhidos que sumiram da lista
    if (f.slug && !f.lista.some((c) => c.slug === f.slug)) f.slug = null;
    if (f.tipo && !f.lista.some((c) => c.tipo === f.tipo)) f.tipo = null;
    el.classList.toggle('escondido', !f.lista.length);
    chips();
    let saida = filtroDemandas.filtrar(f.lista, f);
    if (prontos) {
      chipsProntos();
      const hoje = prontos.hoje();
      saida = filtroDemandas.filtrarPorLista(saida, { ate: f.ateSexta && hoje ? filtroDemandas.proximaSexta(hoje) : null, slug: f.slug, tipo: f.tipo });
    }
    el.querySelector('.contagem').textContent = saida.length === f.lista.length ? '' : `${saida.length} de ${f.lista.length}`;
    return saida;
  };
  f.vazio = () => (f.ateSexta || f.slug || f.tipo) && !f.busca && !f.status.size
    ? '<div class="subtitulo">Nenhuma demanda com esses filtros.</div>'
    : `<div class="subtitulo">Nenhuma demanda com ${f.busca ? `“${escaparHtml(f.busca)}”` : 'esses status'}${f.busca && f.status.size ? ' nesses status' : ''}${f.ateSexta || f.slug || f.tipo ? ' e esses filtros' : ''}.</div>`;
  return f;
}

const TIPO_CURTO = { capa: 'Capa', estatico: 'Estático', carrossel: 'Carrossel', story: 'Story', reels: 'Reels', outro: 'Outro' };

let pedidoDasCapas = 0; // trocou de cliente ou de botão no meio: a resposta velha não desenha
async function listarCapas(minhas) {
  const pedido = ++pedidoDasCapas;
  const alvo = $('listaCapas');
  alvo.innerHTML = '<div class="subtitulo">buscando…</div>';
  $('btMinhas').classList.toggle('principal', minhas);
  $('btTodas').classList.toggle('principal', !minhas);

  const r = minhas ? await tentar(() => window.gerador.minhasDemandas({ espaco: espacoDoClienteAberto() }), 'listar demandas') : null;
  const lista = minhas
    ? r?.demandas
    : (await tentar(() => window.gerador.capasAbertas({ minhas: false }), 'listar capas'))?.capas
        .map((c) => ({ ...c, tipo: 'capa', temModelo: true }));
  if (!lista || pedido !== pedidoDasCapas) return;
  demandasDoEstudio = { lista, minhas, avisos: r?.avisos || [] };
  desenharDemandasDoEstudio();
}
let demandasDoEstudio = { lista: [], minhas: true };
let filtroEstudio = null;
function desenharDemandasDoEstudio() {
  const { lista, minhas } = demandasDoEstudio;
  // o arquivo da pasta que não deu para ler aparece, com o porquê
  const ruins = demandasDoEstudio.avisos || [];
  const avisos = ruins.length ? `<div class="aviso">${ruins.length} arquivo(s) da pasta não foram lidos: ${ruins.map(escaparHtml).join(' · ')}</div>` : '';
  const alvo = $('listaCapas');
  filtroEstudio ||= filtroDeDemandas($('filtroDemandasEstudio'), 'estudio', desenharDemandasDoEstudio);
  const vistas = filtroEstudio.aplicar(lista);
  alvo.innerHTML = '';

  if (!lista.length) {
    alvo.innerHTML = `<div class="subtitulo">${ligadas.fonte === 'cadu' ? 'Nenhuma demanda aberta na pasta do Cadu.' : minhas ? 'Nenhuma demanda aberta no seu nome.' : 'Nenhuma capa aberta.'}</div>${avisos}`;
    return;
  }
  if (!vistas.length) { alvo.innerHTML = filtroEstudio.vazio(); return; }

  for (const c of vistas) {
    const b = document.createElement('button');
    const data = c.dataPostagem ? `${c.dataPostagem.slice(8, 10)}/${c.dataPostagem.slice(5, 7)}` : 'sem data';
    // O tipo e a data identificam a demanda; o TEXTO da arte confirma que é esta.
    b.innerHTML =
      `<b>${data} · ${escaparHtml(TIPO_CURTO[c.tipo] || c.tipo)} · ${escaparHtml(c.status)}` +
      `${minhas ? '' : ' · ' + escaparHtml(c.responsaveis?.[0] || 'sem responsável')}` +
      `${c.slug ? '' : ' · cliente não cadastrado'}${c.temModelo === false ? ' · sem modelo deste tipo' : ''}</b>` +
      escaparHtml(c.cliente || c.nome) +
      (c.titulo ? `<i>“${escaparHtml(c.titulo.slice(0, 58))}${c.titulo.length > 58 ? '…' : ''}”</i>` : '');
    b.onclick = () => {
      $('tarefa').value = c.id;
      void puxarDemanda(c.id);
    };
    alvo.appendChild(b);
  }
  if (avisos) alvo.insertAdjacentHTML('beforeend', avisos);
  $('infoDemanda').textContent = `${lista.length} ${minhas ? 'demanda(s) suas' : 'capa(s) no total'}`;
}

$('btMinhas').onclick = () => void listarCapas(true);
$('btTodas').onclick = () => void listarCapas(false);

for (const b of $('posicaoBloco').children) {
  b.onclick = async () => {
    estado.posicaoBloco = b.dataset.pos;
    agendarRascunho();
    for (const o of $('posicaoBloco').children) {
      o.classList.toggle('principal', o.dataset.pos === estado.posicaoBloco);
    }
    $('palcoVivo').contentWindow?.postMessage({ tipo: 'ancora', valor: ancoraDaPosicao() }, '*');
  };
}

$('verGuia').onchange = () => {
  $('guia').classList.toggle('escondido', !$('verGuia').checked || !estado.arquivo);
};

$('btBaixar').onclick = async () => {
  const destino = await tentar(() => window.gerador.baixar(estado.arquivo), 'baixar');
  if (destino) recado(`Salvo em ${destino}`, 'bom');
};

$('btPasta').onclick = () => window.gerador.abrirArquivo(estado.arquivo);

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') gerar();
});

// Quem abre o estúdio é o painel (painel.js), não este arquivo.
