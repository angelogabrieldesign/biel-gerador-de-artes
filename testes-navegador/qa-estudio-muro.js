// Teste de tela: o resto do app no visual Muro (etapa 2 do Biel, 31/12/2026). O que mudou de LUGAR não pode
// se perder no caminho:
//   - a coluna do estúdio tem 4 passos (Texto, Foto, Cor e logo, Enviar) e cada controle aparece em UM só;
//   - quem manda focar um campo (duplo clique no texto da prévia) abre antes o passo dele;
//   - o botão rosa é um por tela: Pintar nos 3 primeiros passos, Enviar no último;
//   - o que se digita continua indo para o rascunho (os campos seguem dentro de .controles);
//   - a arte inteira cabe no palco, sem encostar na borda, em 1180, 980 e com a faixa de cards;
//   - em 980 as abas viram um trilho: clicar abre a aba por cima, clicar de novo fecha;
//   - editor, cadastro, ajustes e espaço cabem na janela, com a ação à vista;
//   - o painel fala a língua dele: nome do modelo, "itens da marca" e a falta de fonte só quando falta.
// A base é INVENTADA, criada aqui pela CLI, e o ClickUp é o de mentira, sem rede.
//
// Roda com:  npm run test:estudio-muro
'use strict';

const { spawn, execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORTA = 9617;
const raiz = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-estudio-muro-'));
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
    `cliente: "${nome}"\ntokens:\n  cores:\n    background_primary: "#141414"\n    accent: "${cor}"\n    text_primary: "#111111"\n  tipografia:\n    headline_font: "Letra Inventada"\n    headline_peso: "800"\n`);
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
  const tela = (w, h = 872) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const vis = (id) => js(`!!document.getElementById('${id}')?.checkVisibility()`);
  // o que está pintado de rosa E à vista (o que uma folha cobre não conta)
  const rosas = () => js(`[...document.querySelectorAll('button, span, div')].filter((e) => e.checkVisibility() && getComputedStyle(e).backgroundColor === 'rgb(255, 111, 181)').filter((e) => { const r = e.getBoundingClientRect(); const p = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return p && e.contains(p); }).map((e) => e.id).join()`);
  const foraDaTela = (raiz) => js(`[...document.querySelectorAll('${raiz} :is(button, input, select, textarea)')].filter((e) => { const r = e.getBoundingClientRect(); return e.checkVisibility() && r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.id || e.textContent.trim()).join()`);
  await tela(1180);

  // ── os 3 textos do painel
  const conta = await js(`document.getElementById('contaClientes').textContent`);
  caso('o painel conta quem está sem fonte', conta.includes(`falta fonte em ${CLIENTES.length} clientes`), conta);
  await js(`(() => { window.__c = painel.dados.clientes.map((c) => c.fontesFaltando); painel.dados.clientes.forEach((c, i) => { c.fontesFaltando = i ? 0 : 1; }); desenharClientes(); })(), 1`);
  caso('... no singular quando é um só', (await js(`document.getElementById('contaClientes').textContent`)) === ' · falta fonte em 1 cliente');
  await js(`(() => { painel.dados.clientes.forEach((c) => { c.fontesFaltando = 0; }); desenharClientes(); })(), 1`);
  caso('... e com tudo em dia não diz nada', (await js(`document.getElementById('contaClientes').textContent`)) === '');
  await js(`(() => { painel.dados.clientes.forEach((c, i) => { c.fontesFaltando = window.__c[i]; }); desenharClientes(); })(), 1`);
  const info = await js(`document.querySelector('#nuvemCliente .info').textContent`);
  caso('a nuvem diz "itens da marca", não "tokens"', /\d+ itens da marca/.test(info) && !/token/.test(info), info);

  // ── os passos do estúdio
  await js(`(async () => { await abrirEstudio('clinica-girassol', 'tpl-carrossel-01'); })().then(() => 1)`);
  // o aviso escondido que vem antes deles já os espremeu na borda (24 px): a largura é a prova
  const largs = await js(`['btMinhas', 'btTodas'].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().width)).join()`);
  caso('os botões da caixa Demanda cabem com o texto inteiro', largs.split(',').every((n) => Number(n) > 90), largs);
  await esperar(`estado.modelo?.codigo === 'tpl-carrossel-01' && !!estado.vivoPronto`, 40);
  await js(`(() => { estado.quadros = [{ valores: { texto: 'Um' } }, { valores: { texto: 'Dois' } }, { valores: { texto: 'Tres' } }]; estado.quadroAtivo = 0; mostrarQuadro(0); return 1; })()`);
  await dorme(500); await esperar(`!!estado.vivoPronto && !!document.querySelector('#campos [data-slot="texto"]')`, 40); await dorme(800);
  const PASSO_DE = {
    texto: ['campos', 'btMaisCaixa', 'chaveSoTexto', 'barraQuadros'],
    foto: ['btArquivo', 'btDrive', 'btSemFundo', 'btGerarImagem', 'acervo', 'tamanhoFoto', 'btEnquadrarRosto2'],
    cor: ['fsCores', 'btEditarCadastro', 'levarEstilo', 'fsEsteCard'],
    enviar: ['data', 'linhaAvisarClickUp', 'cardsAEnviar', 'btConferir', 'btPdf', 'btBaixar', 'btPasta', 'btEnviar'],
  };
  await js(`document.querySelectorAll('.controles fieldset.fechado > legend').forEach((l) => l.click()), 1`);
  const errados = [];
  for (const passo of Object.keys(PASSO_DE)) {
    await js(`document.querySelector('#passosEst [data-passo="${passo}"]').click(), 1`);
    for (const [dono, ids] of Object.entries(PASSO_DE)) for (const id of ids) if (dono !== passo ? await vis(id) : !(await js(`(() => { const e = document.getElementById('${id}'); return e.checkVisibility() || (e.classList.contains('escondido') ? 'vazio' : !e.childElementCount && e.id === 'acervo'); })()`))) errados.push(`${id} no passo ${passo}`);
    await dorme(300); // a cor do botão tem transição
    const rosa = await rosas();
    caso(`passo ${passo}: um rosa só, ${passo === 'enviar' ? 'Enviar' : 'Pintar'}`, rosa === (passo === 'enviar' ? 'btEnviar' : 'btGerar'), rosa);
    caso(`passo ${passo}: "Pintar" sempre à mão`, await vis('btGerar'));
  }
  caso('cada controle aparece no passo dele, e só nele', errados.length === 0, errados.join('; '));
  caso('nenhum campo ficou sem passo', (await js(`[...document.querySelectorAll('#estRola > *')].filter((e) => !e.dataset.noPasso).length`)) === 0);

  // focar um campo de outro passo abre o passo dele
  await js(`(() => { mostrarPasso('foto'); editarTextoNoCampo('texto'); return 1; })()`);
  await dorme(200);
  caso('editar o texto da prévia abre o passo Texto e foca o campo', (await js(`document.querySelector('.controles').dataset.passo + ':' + document.activeElement?.dataset?.slot`)) === 'texto:texto');
  await js(`(() => { const b = document.querySelector('#passosEst [data-passo="texto"]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); return 1; })()`);
  caso('os passos andam pela seta do teclado', (await js(`document.activeElement.dataset.passo + ':' + document.querySelector('#passosEst [aria-selected="true"]').dataset.passo`)) === 'foto:foto');

  // o rascunho ouve os campos dentro de .controles
  await js(`(() => { mostrarPasso('texto'); const c = document.querySelector('#campos [data-slot="texto"]'); c.value = 'Texto do rascunho'; c.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const soltos = await js(`[...document.querySelectorAll('#data, #avisarClickUp, #campos [data-slot], #cliente, #modelo, #fotoZoom, #chkSincronia')].filter((e) => !e.closest('.controles')).map((e) => e.id).join()`);
  caso('os campos continuam em .controles (é onde o rascunho ouve)', soltos === '', soltos);
  const rascunhos = path.join(tmp, 'dados');
  const achou = () => { const olhar = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) => (e.isDirectory() ? olhar(path.join(d, e.name)) : /\.json$/.test(e.name) && fs.readFileSync(path.join(d, e.name), 'utf8').includes('Texto do rascunho'))); return fs.existsSync(rascunhos) && olhar(rascunhos); };
  let gravou = false;
  for (let i = 0; i < 40 && !gravou; i++) { await dorme(250); gravou = achou(); }
  caso('digitar grava o rascunho no disco', gravou);

  // ── a arte cabe no palco, com respiro
  for (const w of [1180, 980]) {
    await tela(w);
    await dorme(900);
    const m = await js(`(() => { const p = document.querySelector('.palco').getBoundingClientRect(); const a = document.querySelector('.moldura').getBoundingClientRect(); const f = document.getElementById('palcoVivo').getBoundingClientRect(); const x = document.getElementById('faixaCards').getBoundingClientRect(); return { esq: Math.round(a.left - p.left - 6), dir: Math.round(p.right - 6 - a.right), faixa: Math.round(x.top - a.bottom), larg: Math.round(a.width), prop: +(a.width / a.height).toFixed(2), cobre: f.width >= a.width - 1 && f.height >= a.height - 1 && f.width <= a.width + 6 }; })()`);
    caso(`${w}: a arte inteira no palco, com respiro dos lados e longe da faixa`, m && m.esq >= 14 && m.dir >= 14 && m.faixa >= 4 && m.larg > 220 && m.prop === 0.8 && m.cobre, JSON.stringify(m));
    caso(`${w}: nada do estúdio sai da janela`, (await foraDaTela('body')) === '', await foraDaTela('body'));
  }

  // a moldura muda de tamanho SEM a janela mudar (a faixa some): a arte acompanha
  await js(`document.getElementById('faixaCards').classList.add('escondido'), 1`); await dorme(600);
  const semFaixa = await js(`(() => { const a = document.querySelector('.moldura').getBoundingClientRect(); const f = document.getElementById('palcoVivo').getBoundingClientRect(); return { moldura: Math.round(a.width), arte: Math.round(f.width) }; })()`);
  caso('a arte acompanha a moldura quando a faixa some', semFaixa.moldura > 390 && Math.abs(semFaixa.arte - semFaixa.moldura) <= 3, JSON.stringify(semFaixa));
  await js(`document.getElementById('faixaCards').classList.remove('escondido'), 1`); await dorme(400);

  // ── o trilho das abas em 980
  const larguraDaLateral = () => js(`Math.round(document.getElementById('lateral').getBoundingClientRect().width)`);
  caso('980: as abas viram um trilho', (await larguraDaLateral()) <= 60 && !(await vis('listaCamadas')), `${await larguraDaLateral()} px`);
  await js(`document.querySelector('#abasLat [data-aba="historico"]').click(), 1`);
  caso('980: clicar no trilho abre a aba por cima do palco', (await larguraDaLateral()) > 300 && (await vis('listaHistorico')) && !(await vis('listaCamadas')));
  await js(`document.querySelector('#abasLat [data-aba="camadas"]').click(), 1`);
  caso('980: outra aba troca, sem fechar', (await vis('listaCamadas')) && !(await vis('listaHistorico')));
  await js(`document.querySelector('#abasLat [data-aba="camadas"]').click(), 1`);
  caso('980: clicar na aba aberta fecha', (await larguraDaLateral()) <= 60 && !(await vis('listaCamadas')));
  await tela(1180); await dorme(400);
  caso('1180: a aba volta aberta na coluna', await vis('listaCamadas'));
  await js(`document.querySelector('#abasLat [data-aba="marca"]').click(), 1`);
  caso('a biblioteca mora na aba Marca, com o guardar', (await vis('btGuardarBib')) && (await vis('bibMarca')));
  await js(`document.querySelector('#abasLat [data-aba="camadas"]').click(), 1`);

  // ── a barra do alto
  await js(`document.getElementById('btDesfazer').disabled ? 1 : document.getElementById('btDesfazer').click(), 1`);
  await dorme(500);
  caso('o Refazer do alto acompanha o do Histórico', (await js(`document.getElementById('btRefazerTopo').disabled === document.getElementById('btRefazer').disabled`)) === true);
  await js(`(() => { window.__r = 0; const b = document.getElementById('btRefazer'); b.disabled = false; b.addEventListener('click', () => { window.__r++; }, { once: true }); return 1; })()`);
  await dorme(100);
  await js(`document.getElementById('btRefazerTopo').click(), 1`);
  caso('... e clica nele', (await js(`window.__r`)) === 1);
  await js(`document.getElementById('trilhaPainel').click(), 1`);
  caso('"Painel" na trilha volta ao painel', await esperar(`!document.getElementById('painel').classList.contains('escondido')`, 10));
  caso('fora do estúdio a barra dele some', !(await vis('topoEstudio')));

  // ── as folhas
  await js(`abrirFolhaAjustes(), 1`);
  await esperar(`!!document.getElementById('ajFechar')`, 20); await dorme(300);
  caso('Ajustes abre na gaveta da direita, com o Fechar à vista', (await js(`(() => { const c = document.querySelector('.folha-ajustes .caixa').getBoundingClientRect(); const f = document.getElementById('ajFechar').getBoundingClientRect(); return Math.round(c.right) === innerWidth && c.height === innerHeight && f.top >= 0 && f.bottom <= innerHeight; })()`)) === true);
  await js(`document.getElementById('ajFechar').click(), 1`);
  caso('... e fecha', (await js(`document.querySelectorAll('.folha-ajustes').length`)) === 0);
  await js(`abrirFolhaCliente(painel.dados.clientes.find((c) => c.slug === 'barbearia-74')), 1`);
  await esperar(`!!document.querySelector('#folhaCliente .cad-lata svg') && !!document.querySelector('#folhaCliente [data-chave="accent"]')`, 20); await dorme(200);
  const lataDe = () => js(`document.querySelector('.cad-lata svg path:nth-of-type(2)').getAttribute('fill').toLowerCase()`);
  caso('o cadastro mostra a lata do cliente', (await lataDe()) === '#b33a2b', await lataDe());
  await js(`(() => { const c = document.querySelector('#folhaCliente [data-grupo="cores"][data-chave="accent"]'); c.value = '#2aa7b8'; c.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  caso('... e a lata muda com a cor digitada', (await lataDe()) === '#2aa7b8', await lataDe());
  caso('... com o Salvar à vista, o único rosa', (await rosas()) === 'fSalvar', await rosas());
  await js(`document.getElementById('fCancelar').click(), 1`);

  // ── o editor de modelos
  for (const w of [1180, 980]) {
    await tela(w);
    await js(`abrirEditorModelo(painel.dados.modelos.find((m) => m.codigo === 'tpl-card-01')), 1`);
    await esperar(`!!document.querySelector('.ed-bloco[data-el="texto"]')`, 30); await dorme(500);
    const e = await js(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const col = r('.ed-rolagem'), arte = r('.ed-palco'), s = r('#edSalvar'); return { dentro: arte.left >= col.left + 12 && arte.right <= col.right - 12 && arte.top >= col.top + 12 && arte.bottom <= col.bottom - 12, salvar: s.top >= 0 && s.right <= innerWidth, ferramentas: document.querySelectorAll('.ed-adicionar button').length, folga: [arte.left - col.left, col.right - arte.right, arte.top - col.top, col.bottom - arte.bottom].map(Math.round) }; })()`);
    caso(`${w}: o editor mostra a arte inteira com respiro, as 9 ferramentas e o Salvar`, e.dentro && e.salvar && e.ferramentas === 9, JSON.stringify(e));
    caso(`${w}: nada do editor sai da janela`, (await foraDaTela('.editor-modelo')) === '', await foraDaTela('.editor-modelo'));
    await js(`document.getElementById('edFechar').click(), 1`); await dorme(300);
  }

  // ── em qual espaço?
  await tela(1180);
  await js(`abrirEntradaEspaco({ podeVoltar: true }), 1`);
  await esperar(`!!document.querySelector('#eeGrade .ee-cartao.atual')`, 10);
  caso('a entrada dos espaços: um rosa, "Entrar no …"', (await rosas()) === 'eeEntrar' && /^Entrar no /.test(await js(`document.getElementById('eeEntrar').textContent`)), await rosas());
  await js(`document.getElementById('eeEntrar').click(), 1`);
  caso('... que entra no espaço marcado', (await vis('entradaEspaco')) === false);

  // ── a peça colada no muro com o nome do modelo
  await js(`(() => { painel.dados.pecas = [{ id: 1, cliente: 'Casa Umbu', modelo: 'tpl-card-01', status: 'gerada' }, { id: 2, cliente: 'Casa Umbu', modelo: 'tpl-capa-99', status: 'gerada' }]; desenharPecas(); return 1; })()`);
  const pecas = await js(`[...document.querySelectorAll('#listaPecas .oque small')].map((s) => s.textContent).join(' | ')`);
  caso('"Colado no muro" mostra o nome do modelo, e só o formato do que sumiu', /^Card 01/.test(pecas) && / \| capa · /.test(pecas) && !/tpl-/.test(pecas), pecas);

  caso('nenhum erro na tela', errosDaTela.length === 0, errosDaTela.slice(0, 2).join(' / '));
  ws.close();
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
