// Teste de tela: o PAINEL no visual Muro (etapa 1 do Biel, 24/12/2026).
// O que não pode quebrar ao trocar o visual:
//   - cada cliente vira uma lata, na prateleira, e o nome aparece (até duas linhas);
//   - clicar escolhe a lata e a nuvem mostra o cliente; "Criar peça" abre o estúdio dele;
//   - rosa só na ação principal: um único botão .acao na tela;
//   - o número de "Demandas" no menu é o da lista que a coluna mostra;
//   - nenhum id de antes sumiu (os scripts ligam os botões pelo id) e os botões seguem funcionando;
//   - a janela do app (1180 e o mínimo de 980) não rola para o lado.
// A base é INVENTADA, criada aqui pela CLI, e o ClickUp é o de mentira, sem rede.
//
// Roda com:  npm run test:painel-muro
'use strict';

const { spawn, execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORTA = 9613;
const raiz = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-painel-muro-'));
const MODELOS = path.join(tmp, 'templates');
require('./_modelos-do-git.js').copiarModelosDoGit(MODELOS);
const MEMORIA = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-memoria-'));
process.on('exit', () => { try { fs.rmSync(MEMORIA, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporária */ } });

// ── a base inventada: 7 clientes, um com nome comprido e um com cor quase igual ao fundo. Como na base
// real, o fundo da capa (background_primary) é escuro em todos e a cor da marca está no accent ──
const CLIENTES = [
  ['padaria-aurora', 'Padaria Aurora', '#f6b73c', '#fbd98f'],
  ['barbearia-74', 'Barbearia 74', '#b33a2b', '#e59a8f'],
  ['clinica-girassol', 'Clínica Girassol', '#2f8a70', '#8fd0bb'],
  ['casa-umbu', 'Casa Umbu', '#94bb45', '#cfe39c'],
  ['estudio-no', 'Estúdio Nó', '#5a78e0', '#b3c2f5'],
  ['cafe-breu', 'Café Breu', '#16161a', '#3a3a44'],
  ['artesaos-do-vale', 'Associação dos Artesãos do Vale do Salitre', '#c2703d', '#e8b48f'],
];
const BRANDS = path.join(tmp, 'brands');
const ENV = {
  ...process.env, GERADOR_TEMPLATES: MODELOS, GERADOR_BASE: path.join(tmp, 'base.db'), GERADOR_MEMORIA: MEMORIA,
  GERADOR_RAIZ_DADOS: path.join(tmp, 'dados'), GERADOR_SAIDA: path.join(tmp, 'saida'), GERADOR_ELEMENTOS: path.join(tmp, 'elementos'),
  GERADOR_ENV_AIOS: path.join(tmp, 'sem.env'), GERADOR_HOJE: '2026-12-22', GERADOR_NOTIFICACOES: path.join(tmp, 'avisos.jsonl'),
};
ENV.CLICKUP_API_KEY = 'pk_falso_para_teste'; // ligado, mas o ClickUp é o de mentira, sem rede
for (const [slug, nome, cor, cor2] of CLIENTES) {
  fs.mkdirSync(path.join(BRANDS, slug), { recursive: true });
  fs.writeFileSync(path.join(BRANDS, slug, 'design-analysis.yaml'),
    `cliente: "${nome}"\ntokens:\n  cores:\n    background_primary: "#141414"\n    accent: "${cor}"\n    text_primary: "#111111"\n  tipografia:\n    headline_font: "Unbounded"\n    headline_peso: "800"\n`);
  execFileSync(process.execPath, ['src/cli/index.js', 'importar', slug, '--de', BRANDS], { cwd: raiz, env: ENV, stdio: 'ignore' });
}
// as demandas do ClickUp de mentira: 3 abertas no nome dele
const LISTA = [
  { id: 'd1', nome: '22/12 Capa | Padaria Aurora', status: 'a fazer', cliente: 'Padaria Aurora', tipo: 'capa', titulo: 'Pão quente às seis', dataPostagem: '2026-12-22', url: 'https://app.clickup.com/t/d1' },
  { id: 'd2', nome: '23/12 Capa | Barbearia 74', status: 'a fazer', cliente: 'Barbearia 74', tipo: 'capa', titulo: 'Sábado tem encaixe', dataPostagem: '2026-12-23', url: 'https://app.clickup.com/t/d2' },
  { id: 'd3', nome: '26/12 Capa | Casa Umbu', status: 'a fazer', cliente: 'Casa Umbu', tipo: 'capa', titulo: 'O doce de umbu voltou', dataPostagem: '2026-12-26', url: 'https://app.clickup.com/t/d3' },
];
const CLICKUP = path.join(tmp, 'clickup.json');
fs.writeFileSync(CLICKUP, JSON.stringify({ demandas: Object.fromEntries(LISTA.map((d) => [d.id, d])), lista: LISTA }));
const REDE = path.join(tmp, 'rede.jsonl');

// Os ids do painel antes do Muro: nenhum pode sumir.
const IDS_DE_ANTES = ['painel', 'btEspaco', 'btEspacoCor', 'btEspacoNome', 'painelSub', 'btNovoCliente', 'btAtualizarPainel', 'btAtualizarApp',
  'btAjustes', 'seloSync', 'chipLote', 'contaClientes', 'gradeClientes', 'contaModelos', 'btNovoModelo', 'btDoZero', 'btDoFigma', 'btVerModelos',
  'filtroModelos', 'btMarcarModelos', 'btLixeira', 'barraMarcados', 'bmConta', 'bmParaQuem', 'bmCancelar', 'gradeModelos', 'btDemandasPainel',
  'btTodasDemandas', 'filtroDemandasPainel', 'lotePainel', 'listaDemandas', 'listaPecas'];

try { execSync(`pkill -f remote-debugging-port=${PORTA}`); } catch { /* nenhuma aberta */ }
const app = spawn(require('electron'), ['.', `--remote-debugging-port=${PORTA}`], {
  cwd: raiz, stdio: 'ignore',
  env: { ...ENV, CLICKUP_FALSO: CLICKUP, CLICKUP_FALSO_REGISTRO: REDE, NODE_OPTIONS: `--require ${JSON.stringify(path.join(__dirname, '_clickup-falso.js'))}` },
});
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const DA_TELA = (t) => t.type === 'page' && /render\/index\.html/.test(t.url);

const resultados = [];
function caso(nome, ok, detalhe = '') { resultados.push({ nome, ok }); console.log(`${ok ? '✅' : '❌'} ${nome.padEnd(64)} ${detalhe}`); }

async function principal() {
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    await dorme(1000);
    try { alvo = (await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json()).find(DA_TELA); } catch { /* subindo */ }
  }
  if (!alvo) throw new Error('o app não abriu a porta de teste');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pend = new Map();
  const errosDaTela = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errosDaTela.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const esperar = async (cond, s = 30) => { for (let i = 0; i < s * 4; i++) { if (await js(cond)) return true; await dorme(250); } return false; };
  await cmd('Runtime.enable');

  await esperar(`typeof painel !== 'undefined' && !!painel.dados && document.querySelectorAll('#gradeClientes figure[data-cliente]').length > 0`, 60);
  await esperar(`document.querySelectorAll('#listaDemandas .demanda').length > 0`, 30);

  const faltando = await js(`${JSON.stringify(IDS_DE_ANTES)}.filter((i) => !document.getElementById(i))`);
  caso('nenhum id do painel de antes sumiu', Array.isArray(faltando) && faltando.length === 0, JSON.stringify(faltando));

  const latas = await js(`document.querySelectorAll('#gradeClientes .prat figure[data-cliente] svg.lata').length`);
  caso('uma lata por cliente, na prateleira', latas === CLIENTES.length, `${latas} de ${CLIENTES.length}`);
  const corDaLata = await js(`document.querySelector('#gradeClientes figure[data-cliente="padaria-aurora"] svg.lata path:nth-of-type(2)').getAttribute('fill')`);
  caso('a lata leva a cor da marca (accent), não o fundo da capa', String(corDaLata).toLowerCase() === '#f6b73c', corDaLata);
  const nomeInteiro = await js(`document.querySelector('#gradeClientes figure[data-cliente="artesaos-do-vale"]').title`);
  caso('o nome comprido fica inteiro ao passar o mouse', nomeInteiro === 'Associação dos Artesãos do Vale do Salitre', nomeInteiro);

  await js(`document.querySelector('#gradeClientes figure[data-cliente="barbearia-74"]').click(), 1`);
  const nuvem = await js(`document.querySelector('#nuvemCliente .nuvem strong')?.textContent`);
  caso('clicar na lata escolhe o cliente e a nuvem mostra ele', nuvem === 'Barbearia 74' && (await js(`document.querySelector('#gradeClientes figure.sel')?.dataset.cliente`)) === 'barbearia-74', nuvem);
  const acoes = await js(`[...document.querySelectorAll('#painel button.acao')].filter((b) => b.offsetParent).map((b) => b.textContent)`);
  caso('rosa só na ação principal: um botão .acao, "Criar peça"', JSON.stringify(acoes) === '["Criar peça"]', JSON.stringify(acoes));
  const rosa = await js(`[...document.querySelectorAll('#painel *')].filter((e) => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(255, 111, 181)').length`);
  caso('nada mais pintado de rosa', rosa === 1, `${rosa} elemento(s)`);

  // as ações que estavam no cartão e foram para a nuvem
  await js(`[...document.querySelectorAll('#nuvemCliente .links button')].find((b) => b.textContent === 'Editar cadastro').click(), 1`);
  caso('"Editar cadastro" abre o cadastro do cliente', await esperar(`/Barbearia 74/.test(document.getElementById('fTitulo')?.textContent || '')`, 10), String(await js(`document.getElementById('fTitulo')?.textContent`)));
  const salvou = await js(`window.gerador.salvarCliente({ slug: 'barbearia-74', nome: 'Barbearia 74', tokens: {} }).then(() => 'ok', (e) => e.message)`);
  const novoRuim = await js(`window.gerador.salvarCliente({ slug: 'novo-cliente', nome: 'Novo', tokens: {} }).then(() => 'ok', (e) => e.message)`);
  caso('cliente que já existe com hífen salva; o apelido novo segue a regra', salvou === 'ok' && /só aceita/.test(novoRuim), `${salvou} | ${novoRuim}`);
  await js(`document.querySelectorAll('.folha:not([id])').forEach((f) => f.remove()), 1`);
  await js(`[...document.querySelectorAll('#nuvemCliente button')].find((b) => b.textContent === 'Opções com uma frase').click(), 1`);
  caso('"Opções com uma frase" abre a folha das opções', await esperar(`!!document.getElementById('opFrase')`, 10));
  await js(`document.getElementById('opFechar')?.click(); document.querySelectorAll('.folha:not([id])').forEach((f) => f.remove()), 1`);
  caso('a paleta do cliente aparece na nuvem, com o hex', (await js(`[...document.querySelectorAll('#nuvemCliente .amostras-cor i')].map((i) => i.title).join()`))?.includes('#b33a2b'));
  await js(`[...document.querySelectorAll('#nuvemCliente .links button')].find((b) => b.textContent === 'Modelos com a cara dele').click(), 1`);
  caso('"Modelos com a cara dele" abre Modelos com a identidade dele', (await js(`document.getElementById('painel').dataset.vista === 'modelos' && painel.amostra`)) === 'barbearia-74');
  // o chip do lote, aberto na vista Modelos, volta à coluna onde o lote mora
  await js(`irAoPainelDoLote(), 1`);
  caso('o chip do lote leva ao lote mesmo da vista Modelos', (await js(`document.getElementById('painel').dataset.vista`)) === 'inicio');
  // o atalho da lixeira repete o botão da grade
  await js(`(() => { const b = document.getElementById('btLixeira'); b.textContent = 'lixeira · 2'; b.classList.remove('escondido'); })(), 1`);
  await dorme(200);
  caso('o atalho "Lixeira" do painel acompanha o botão da grade', (await js(`(() => { const a = document.getElementById('btIrLixeira'); return !a.classList.contains('escondido') && a.textContent; })()`)) === 'Lixeira · 2');
  await js(`document.getElementById('btLixeira').classList.add('escondido'), 1`);
  const pecaNoTeclado = await js(`(() => {
    const antes = painel.dados.pecas;
    painel.dados.pecas = [{ id: 9, cliente: 'Casa Umbu', modelo: 'tpl-card-01', status: 'gerada', arquivo_path: null, tem_estado: 1, drive_url: 'https://exemplo.invalido/x' }];
    desenharPecas();
    const d = document.querySelector('#listaPecas .demanda'); d.focus();
    const focou = document.activeElement === d;
    d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const botoes = d.querySelectorAll('.destinos button').length;
    painel.dados.pecas = antes; desenharPecas();
    return [focou, botoes].join();
  })()`);
  caso('a peça colada no muro recebe foco e abre com Enter', pecaNoTeclado === 'true,2', pecaNoTeclado);
  caso('as fontes da tela carregaram do app (Muro Unbounded e Muro Figtree)', (await js(`document.fonts.check('800 20px "Muro Unbounded"') && document.fonts.check('600 15px "Muro Figtree"') && [...document.fonts].some((f) => f.family.includes('Muro Unbounded') && f.status === 'loaded')`)) === true);

  const n = await js(`document.getElementById('navDemandasN').textContent`);
  const naLista = await js(`document.querySelectorAll('#listaDemandas .demanda').length`);
  caso('o número de Demandas no menu é o da lista', Number(n) === naLista && naLista === LISTA.length, `menu ${n} · lista ${naLista}`);

  await js(`document.querySelector('#navPainel [data-vista="modelos"]').click(), 1`);
  const vModelos = await js(`document.getElementById('gradeModelos').checkVisibility() && !document.getElementById('gradeClientes').checkVisibility()`);
  caso('o menu Modelos mostra a grade de modelos', vModelos === true);
  await js(`document.querySelector('#navPainel [data-vista="inicio"]').click(), 1`);
  caso('o menu Painel volta às latas', (await js(`document.getElementById('gradeClientes').checkVisibility() && !document.getElementById('gradeModelos').checkVisibility()`)) === true);

  await cmd('Emulation.setDeviceMetricsOverride', { width: 1180, height: 320, deviceScaleFactor: 1, mobile: false });
  await dorme(400);
  await js(`document.querySelector('#navPainel [data-vista="demandas"]').click(), 1`);
  await dorme(900);
  const titulo = await js(`(() => { const t = document.querySelector('#secaoDemandas h3').getBoundingClientRect(); const barra = document.querySelector('.muro-topo').getBoundingClientRect(); return { titulo: Math.round(t.top), barra: Math.round(barra.bottom), naTela: t.top >= barra.bottom - 1 && t.bottom <= innerHeight }; })()`);
  caso('o menu Demandas leva à coluna, com o título à vista', titulo && titulo.naTela, JSON.stringify(titulo));
  await js(`document.getElementById('painel').scrollTop = 0, 1`);

  await js(`document.getElementById('btFiltrarDemandas').click(), 1`);
  caso('"Filtrar" abre o filtro de hoje', (await js(`!document.getElementById('filtroCaixa').classList.contains('fechado') && !!document.querySelector('#filtroDemandasPainel input[type=search]')`)) === true);

  for (const w of [1180, 980]) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: 872, deviceScaleFactor: 1, mobile: false });
    await dorme(700);
    const m = await js(`(() => { const p = document.getElementById('painel'); const fora = [...p.querySelectorAll('button, figure, .nuvem')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && (r.right > innerWidth + 1 || r.left < -1); }).length; return { rola: p.scrollWidth > p.clientWidth, fora, porPrat: document.querySelector('#gradeClientes .prat').children.length }; })()`);
    caso(`${w}: não rola para o lado e nada sai pela borda`, m && !m.rola && m.fora === 0, JSON.stringify(m));
  }

  await js(`document.getElementById('btCriarPeca').click(), 1`);
  const noEstudio = await esperar(`document.getElementById('painel').classList.contains('escondido') && !document.querySelector('.controles').classList.contains('escondido')`, 20);
  caso('"Criar peça" abre o estúdio do cliente escolhido', noEstudio && (await js(`estado.slug`)) === 'barbearia-74', String(await js(`estado.slug`)));
  await js(`document.getElementById('btVoltarPainel').click(), 1`);
  caso('"← Painel" volta ao painel no Muro', await esperar(`!document.getElementById('painel').classList.contains('escondido') && document.querySelectorAll('#gradeClientes figure[data-cliente]').length > 0`, 20));

  const lataVazia = await js(`(() => {
    const clientes = painel.dados.clientes;
    painel.dados = { ...painel.dados, clientes: [] };
    desenharClientes();
    const lata = document.querySelector('#gradeClientes .lata-tracejada');
    let clicou = 0;
    const contar = () => { clicou++; };
    const botao = document.getElementById('btNovoCliente');
    botao.addEventListener('click', contar);
    lata?.onkeydown({ key: 'Enter', preventDefault() {} });
    botao.removeEventListener('click', contar);
    document.querySelectorAll('.folha:not([id])').forEach((f) => f.remove());
    const resultado = lata?.getAttribute('role') === 'button' && lata?.tabIndex === 0 &&
      lata?.getAttribute('aria-label') === 'Cadastrar o primeiro cliente' && clicou === 1;
    painel.dados = { ...painel.dados, clientes };
    desenharClientes();
    return resultado;
  })()`);
  caso('a lata tracejada do painel vazio também é acessível pelo teclado', lataVazia === true);

  const tentativas = fs.existsSync(REDE) ? fs.readFileSync(REDE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    // a fonte do cliente inventado (Unbounded) é "do Google": o estúdio pede o CSS dela, como já fazia antes do Muro
    .filter((t) => t.detalhe?.host !== 'fonts.googleapis.com') : [];
  caso('nenhum pedido de rede para fora', tentativas.length === 0, tentativas.length ? `${tentativas.length}: ${[...new Set(tentativas.map((t) => `${t.tipo} ${JSON.stringify(t.detalhe).slice(0, 120)}`))].join(' | ')}` : '0');
  caso('sem erro no console da tela', errosDaTela.length === 0, errosDaTela.slice(0, 2).join(' | ') || 'nenhum');
}

principal()
  .catch((e) => { caso('o teste rodou até o fim', false, e.message); })
  .finally(() => {
    app.kill('SIGKILL');
    // o Electron recém-morto ainda grava na pasta: tenta de novo e, se não der, fica para o sistema
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporária */ }
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(falhas ? `\n${falhas} caso(s) falharam` : '\ntodos os casos passaram');
    process.exit(falhas ? 1 : 0);
  });
