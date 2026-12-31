'use strict';

/**
 * A janela.
 *
 * Tudo que ela faz, a CLI já fazia — esta camada não decide nada. Isso não é
 * purismo: é o que garante que gerar capa em lote, por cron ou por skill continue
 * possível no dia em que a tela quebrar ou mudar.
 *
 * O IPC abaixo é fino de propósito: cada canal chama uma função do core e devolve o
 * resultado. Se aparecer regra de negócio aqui dentro, ela está no lugar errado.
 */

const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');

/**
 * 🔴 A pasta de estado da tela continua a ANTIGA.
 *
 * O app passou a se chamar "Biel - Gerador de Artes" em 16/09/2026 — decisão
 * do autor: o gerador é dele, use ou não material do espaço principal. Só que o Electron
 * escolhe a pasta de estado pelo nome do produto, e trocar o nome sem isto abriria
 * o app com a tela zerada: enquadramento aprendido por cliente, tamanhos de fonte
 * à mão, textos digitados — tudo guarda no localStorage dessa pasta.
 *
 * A BASE (clientes, modelos, peças) mora em outro lugar, `Biel/`,
 * que vem de src/core/store/base.js e não depende do nome do produto.
 */
// GERADOR_MEMORIA: pasta própria para os testes de tela (25/09/2026). Eles gravavam texto,
// tamanho e posição da logo no app DELE — a logo do Dr. Exemplo Cinco ficou onde o teste a
// arrastou. `--user-data-dir` não serve: este setPath passa por cima dele.
app.setPath('userData', process.env.GERADOR_MEMORIA || require('node:path').join(app.getPath('appData'), 'Biel'));
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

/**
 * No PC com Windows (Epic 005, 26/09/2026): não há pasta de projeto — o código vem dentro do app —,
 * então os dados, as artes e os modelos moram em %APPDATA%\Biel, ao lado da base.
 * Antes de carregar o resto: vários módulos guardam a pasta deles ao carregar.
 */
if (process.platform === 'win32' && app.isPackaged && !process.env.GERADOR_RAIZ_DADOS) {
  process.env.GERADOR_RAIZ_DADOS = path.join(app.getPath('appData'), 'Biel');
}

const base = require('../core/store/base.js');
const modelos = require('../core/modelos.js');
const render = require('../core/render.js');
const fontes = require('../core/fontes.js');
// O PNG sai pela janela do Electron, não pelo Playwright (Epic 005: no Windows não há Playwright).
render.usarMotor(require('./motor-electron.js').fotografar);
// Medir e reduzir foto pelo nativeImage (o sips só existe no macOS).
require('../core/imagens.js').usar(require('./imagens-electron.js'));
// GERADOR_SAIDA: pasta própria para os testes de tela (25/09/2026) — o PNG leva cliente, modelo
// e data no nome, e o teste do carrossel sobrescrevia o carrossel de verdade do mesmo dia.
const PASTA_SAIDA = require('../core/pastas.js').saida();
const fotos = require('../core/fotos.js');
const pecas = require('../core/pecas.js');
const drive = require('../core/drive.js');
const tempo = require('../core/tempo.js');
const clickup = require('../core/clickup.js');
const figma = require('../core/figma.js');
const frase = require('../core/frase.js');
const material = require('../core/material.js');
const opcoes = require('../core/opcoes.js');
const assets = require('../core/assets.js');
const aprendizado = require('../core/aprendizado.js');
const { escolherModelo } = require('../core/escolher-modelo.js');
const magnific = require('../core/magnific.js');
const importar = require('../core/importar.js');
const miniaturas = require('../core/miniaturas.js');

let janela = null;

/**
 * O código que ESTE processo carregou (28/09/2026). No Mac, fechar a janela não encerra o app: o
 * processo seguia com o main.js de quando abriu, e a janela nova (pelo Dock ou pelo botão do app de
 * design) carregava a tela nova — botões Capa | Final que o processo velho ignorava, e "só funciona
 * o miolo". Janela nova com o código mudado desde que o processo subiu: o app reinicia inteiro.
 */
const INICIO_DO_PROCESSO = Date.now();
function codigoMudou() {
  const raizDoCodigo = path.join(__dirname, '..');
  const mudou = (dir) => fs.readdirSync(dir, { withFileTypes: true }).some((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) return !e.name.startsWith('.') && e.name !== 'fontes' && mudou(f);
    return /\.(js|html|css)$/.test(e.name) && fs.statSync(f).mtimeMs > INICIO_DO_PROCESSO;
  });
  try { return mudou(raizDoCodigo); } catch { return false; }
}

function criarJanela() {
  if (!modoTeste && BrowserWindow.getAllWindows().length === 0 && janela && codigoMudou()) {
    app.relaunch();
    app.exit(0);
    return;
  }
  require('./motor-electron.js').reabrir();
  janela = new BrowserWindow({
    icon: ICONE,
    width: 1180,
    height: 900,
    minWidth: 980,
    title: 'Biel - Gerador de Artes',
    backgroundColor: '#202123',
    // Testes de tela ESCONDIDOS (30/09/2026, ele: "tem como você fazer os testes sem precisar
    // abrir o app toda hora?"): a janela abria na frente dele a cada teste e roubava o foco —
    // e as teclas dele competiam com as do teste. Sem janela visível, o navegador não pode
    // frear os timers de quem está "atrás", senão os testes esperam à toa.
    show: !modoTeste,
    paintWhenInitiallyHidden: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: !modoTeste },
  });
  // Fechou a principal: a do motor (escondida) fecha junto — senão o app não encerra no Windows.
  janela.on('closed', () => require('./motor-electron.js').fechar());
  janela.loadFile(path.join(__dirname, 'render', 'index.html'));

  // Erro dentro da tela morria no console do Electron, que ninguém abre. Com
  // isto ele aparece no terminal de quem rodou o app — foi assim que o defeito
  // da foto ficou invisível por uma rodada inteira.
  janela.webContents.on('console-message', (_e, nivel, texto) => {
    if (nivel >= 2) console.error('[tela]', texto);
  });
  janela.webContents.on('preload-error', (_e, arquivo, erro) => {
    console.error('[preload]', arquivo, erro.message);
  });
}

/**
 * Uma janela só (23/09/2026). O app de design ganhou um botão que abre o gerador; clicar com
 * ele já aberto subia uma SEGUNDA instância, com duas conexões na mesma base. Agora a segunda
 * desiste e a primeira vem para a frente.
 *
 * Os testes de tela ficam de fora: eles sobem o app com `--remote-debugging-port` e precisam
 * da instância deles, mesmo com o app aberto do lado.
 */
const modoTeste = process.argv.some((a) => a.startsWith('--remote-debugging-port'));
if (!modoTeste && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // 19/10/2026: com a janela velha aberta, abrir de novo "passava a vez" para ela e a versão nova, já
    // baixada, nunca entrava. Agora, havendo versão mais nova que a que está rodando, reinicia já nela.
    if (temVersaoMaisNova() && !modoTeste) return reiniciarNaVersaoNova();
    // Janela fechada: no Mac o app segue vivo sem janela, e o clique no botão do app de design
    // vinha parar aqui e não abria nada — "não consigo abrir o gerador pelo mac" (27/09/2026).
    if (!janela || janela.isDestroyed()) {
      if (app.isReady()) criarJanela();
      return;
    }
    if (janela.isMinimized()) janela.restore();
    janela.show();
    janela.focus();
  });
}

// O ícone dele (26/09/2026): o do app de design com as cores opostas — scripts/gerar-icone.js.
// Sem isto o Dock mostrava o ícone genérico do Electron.
const ICONE = path.join(__dirname, '../../assets/icone.png');

// Qualquer erro que escape na abertura: registrado (o app de design grava em diagnostico/) e dito
// numa janela — nunca mais o app vivo sem janela e calado (28/09/2026).
process.on('uncaughtException', (erro) => {
  console.error('[erro]', erro.stack || erro.message);
  if (app.isReady() && !BrowserWindow.getAllWindows().some((j) => j.isVisible())) {
    dialog.showErrorBox('Biel', `O Biel não conseguiu abrir: ${erro.message}`);
    app.exit(1);
  }
});
process.on('unhandledRejection', (erro) => {
  console.error('[erro]', erro?.stack || erro);
  if (app.isReady() && !BrowserWindow.getAllWindows().some((j) => j.isVisible())) {
    dialog.showErrorBox('Biel', `O Biel não conseguiu abrir: ${erro?.message || erro}`);
    app.exit(1);
  }
});

app.whenReady().then(() => {
  if (process.platform === 'darwin' && fs.existsSync(ICONE)) app.dock?.setIcon(ICONE);
  // teste: nem ícone no Dock pulando
  if (modoTeste && process.platform === 'darwin') app.dock?.hide();
  if (!modoTeste && !app.hasSingleInstanceLock()) return;
  // 28/09/2026: o preparo dos modelos rodava ANTES da janela, sem proteção — um erro ali deixava o
  // app vivo sem janela nenhuma, segurando a vez, e todo clique seguinte "passava a vez" para ele.
  // Agora o erro é dito na tela e no console (que o app de design grava em diagnostico/).
  try {
    // No PC, os modelos que vêm com o app vão para a pasta de dados (o HTML sempre; o JSON só se faltar).
    modelos.instalarModelosDoApp(path.join(__dirname, '../../templates'));
    modelos.sincronizar();
    for (const p of modelos.problemas()) console.error('[modelos] pulei', p.arquivo, '—', p.motivo);
  } catch (erro) {
    console.error('[abertura] preparo dos modelos falhou:', erro.stack || erro.message);
    dialog.showErrorBox('Biel', `Abri, mas os modelos não carregaram: ${erro.message}`);
  }
  // Lote que ficou `preparando` com o processo morto (app fechado no meio): `interrompido`. O de um
  // `lote preparar` vivo no terminal não é tocado. Nada retoma sozinho (Story 9.2a).
  try {
    require('../core/lotes.js').marcarInterrompidos();
  } catch (erro) {
    console.error('[lote]', erro.message);
  }
  // A sincronia com o outro computador, ao abrir (e depois pelo relógio e pelas gravações).
  setTimeout(() => void cicloSync(), 3000);
  // na hora (antes: 8 s depois) — a sincronia, que também usa a rede, fica para 3 s
  setTimeout(buscarAtualizacao, 1000);
  criarJanela();
  criarAtalhosNoWindows();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) criarJanela();
  });
});

// ── Windows: atualização sozinha, ícone e atalhos (Epic 005, 26/09/2026 — como no 3D) ─────

/**
 * O PC busca a versão nova ao abrir e a cada 3 horas (ver `core/versoes.js`); no Mac não, porque
 * é lá que as versões nascem. A versão nova vale na próxima abertura — a tela avisa.
 */
const versoes = require('../core/versoes.js');
// o download em andamento: fechar o app ESPERA ele terminar (17/10/2026 — no PC, o app aberto por ~14 s
// e fechado de novo nunca chegava a baixar a versão: a busca começava 8 s depois de abrir)
let atualizacaoEmCurso = null;
function buscarAtualizacao() {
  if (process.platform !== 'win32' || !app.isPackaged || atualizacaoEmCurso) return atualizacaoEmCurso;
  atualizacaoEmCurso = versoes
    .atualizar(path.join(__dirname, '..', '..'))
    .then((meta) => {
      if (meta) for (const j of BrowserWindow.getAllWindows()) j.webContents.send('atualizacao', { versao: meta.versao });
      return meta;
    })
    .catch((erro) => console.error('[versão]', erro.message))
    .finally(() => { atualizacaoEmCurso = null; });
  return atualizacaoEmCurso;
}
let saindoDepoisDaAtualizacao = false;
app.on('before-quit', (e) => {
  if (!atualizacaoEmCurso || saindoDepoisDaAtualizacao) return;
  e.preventDefault();
  saindoDepoisDaAtualizacao = true;
  const limite = new Promise((ok) => setTimeout(ok, 30000));
  void Promise.race([atualizacaoEmCurso, limite]).finally(() => app.quit());
});
setInterval(buscarAtualizacao, 3 * 60 * 60 * 1000);

/**
 * "⟳ Atualizar o app" (16/10/2026, pedido dele: "precisamos de um botão para atualizar o app do PC! isso de
 * fechar ele toda hora e não aparecer a att está chato"). A versão baixada só valia na PRÓXIMA abertura —
 * eram duas aberturas. Agora: no PC, busca e baixa na hora; havendo versão mais nova que a que está rodando
 * (a de agora ou uma baixada antes), o app REINICIA sozinho já nela. No Mac, reinicia com o código da pasta.
 */
const raizRodando = path.join(__dirname, '..', '..');
canal('versao-do-app', () => ({ numero: require('../core/lancamento.js').numeroDoPacote(require('../../package.json').version), versao: versoes.embutida(raizRodando)?.versao || (process.platform === 'win32' ? null : 'pasta do projeto (Mac)'), plataforma: process.platform }));
function temVersaoMaisNova() {
  const inst = versoes.instalada();
  return !!inst && inst.em > (versoes.embutida(raizRodando)?.em || 0);
}
/**
 * Reinicia o mesmo executável com os mesmos argumentos — dentro do app de design é o
 * `Biel.exe --biel`, e a porta de entrada escolhe a versão mais nova. Antes, dentro
 * do app de design o botão só dizia "feche e abra por lá" (19/10/2026: "o botão de atualizar não funciona").
 */
function reiniciarNaVersaoNova() {
  setTimeout(() => { app.relaunch(); app.exit(0); }, 500);
}
// a chave "Atualizar sozinho" dos Ajustes (29/10/2026): só tem sentido no PC; aparece também no modo de teste
canal('atualizacao-sozinha', (ligar) => {
  if (typeof ligar === 'boolean') versoes.definirAtualizaSozinho(ligar);
  return { ligada: versoes.atualizaSozinho(), mostrar: process.platform === 'win32' || modoTeste };
});
canal('atualizar-agora', async () => {
  // desligada, o botão não busca pela internet: a versão nova vem pelo GitHub (Releases), trocando a pasta
  if ((process.platform === 'win32' || modoTeste) && !versoes.atualizaSozinho()) return { desligada: true };
  let meta = null;
  if (process.platform === 'win32' && app.isPackaged) {
    // a busca da abertura pode estar no meio: espera ela, senão as duas baixariam o mesmo pacote
    if (atualizacaoEmCurso) await atualizacaoEmCurso;
    meta = await versoes.atualizar(raizRodando);
  }
  const inst = versoes.instalada();
  const temNova = !!meta || temVersaoMaisNova();
  if (process.platform === 'win32' && !temNova) return { emDia: true, versao: versoes.embutida(raizRodando)?.versao || inst?.versao || null };
  if (modoTeste) return { reiniciaria: true, versao: meta?.versao || inst?.versao || null };
  reiniciarNaVersaoNova();
  return { reiniciando: true, versao: meta?.versao || inst?.versao || null };
});

// sem isto o Windows agrupa a janela sob o ícone genérico do Electron na barra de tarefas
if (process.platform === 'win32') app.setAppUserModelId('app.biel.gerador');

/**
 * Na primeira abertura no Windows, os atalhos na Área de Trabalho e no menu Iniciar — com o
 * ícone do Biel, que o .exe não tem (trocar o ícone de um .exe pede ferramenta que só roda
 * no Windows). Uma vez só: se ele apagar o atalho, o app não insiste.
 */
function criarAtalhosNoWindows() {
  // Dentro do pacote do app de design (Epic 006 do app-design, 27/09/2026), o caminho até o
  // Biel é o botão de lá: atalho próprio abriria o app de design, não este.
  if (process.platform !== 'win32' || !app.isPackaged || process.env.GERADOR_EMBUTIDO) return;
  const marca = path.join(path.dirname(base.caminhoBase()), 'atalhos-criados');
  if (fs.existsSync(marca)) return;
  const ico = path.join(process.resourcesPath, 'app', 'assets', 'icone.ico');
  const opcoes = { target: process.execPath, icon: fs.existsSync(ico) ? ico : process.execPath, iconIndex: 0, appUserModelId: 'app.biel.gerador', description: 'Biel — Gerador de Artes' };
  for (const lugar of [
    path.join(app.getPath('desktop'), 'Biel.lnk'),
    path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Biel.lnk'),
  ]) {
    try {
      shell.writeShortcutLink(lugar, 'create', opcoes);
    } catch (erro) {
      console.error('[atalho]', erro.message);
    }
  }
  fs.mkdirSync(path.dirname(marca), { recursive: true });
  fs.writeFileSync(marca, new Date().toISOString());
}

// ── sincronia Mac ↔ PC e Google Drive (Epic 005, 26/09/2026) ───────────────────────────

/**
 * Quando sincronizar (como no 3D): ao abrir, alguns segundos depois de cada gravação (junta uma
 * rajada de campos num envio só) e a cada minuto, para trazer o que o outro computador fez. Um
 * ciclo por vez; gravação no meio de um ciclo marca `deNovo`, e ele roda mais uma vez no fim.
 */
const sincronia = require('../core/sincronia.js');
const google = require('../core/google.js');
let sincronizando = false;
let deNovo = false;
let esperaSync = null;
const avisarTela = (dados) => { if (janela && !janela.isDestroyed()) janela.webContents.send('sincronia', dados); };
async function cicloSync() {
  if (modoTeste && !process.env.GERADOR_SYNC_NO_TESTE) return { ligada: false }; // teste de tela nunca fala com o servidor dele
  if (sincronizando) return (deNovo = true);
  sincronizando = true;
  let r = null;
  try {
    r = await sincronia.sincronizar({ aoAplicar: (desceram) => avisarTela({ ...sincronia.configuracao(), desceram }) });
  } catch (erro) {
    r = { erro: erro.message };
  } finally {
    sincronizando = false;
  }
  if (r?.ligada !== false) avisarTela({ ...sincronia.configuracao(), desceram: r?.desceram || 0, baixados: r?.baixados || 0 });
  if (deNovo) {
    deNovo = false;
    setTimeout(() => void cicloSync(), 500);
  }
  return r;
}
base.aoGravar(() => {
  // Gravação durante um ciclo: pode ser a própria sincronia aplicando, ou ele gerando uma peça
  // enquanto os downloads correm (08/10/2026, QA). Não dá para distinguir aqui — roda mais uma vez
  // no fim; o ciclo extra que não tem nada para enviar é barato.
  if (sincronizando) { deNovo = true; return; }
  clearTimeout(esperaSync);
  esperaSync = setTimeout(() => void cicloSync(), 4000);
});
setInterval(() => void cicloSync(), 60 * 1000);

// Cmd+Q / app.quit() não passam pelo `window-all-closed`: o filho do lote morre aqui também
app.on('will-quit', () => loteNoApp.encerrar());

app.on('window-all-closed', () => {
  // o lote não segue sem janela: o filho morre junto e o lote fica `interrompido` (Story 9.2a)
  loteNoApp.encerrar();
  base.backup();
  base.fechar();
  if (process.platform !== 'darwin') app.quit();
});

/** Envolve cada canal para o erro chegar à tela em vez de morrer no console. */
/**
 * Quanto cada canal demora (25/09/2026). Ele relatou: "esse gerador está bem travado — sempre
 * quando eu aperto em alguma coisa, ele demora". Antes de mexer, medir: cada chamada da tela
 * entra aqui, e o canal `cronometro` devolve o que demorou mais.
 */
const cronometro = new Map();

/**
 * A fila do lote, em segundo plano (Story 9.2a, 20/10/2026): o trabalho roda num processo filho, e o
 * principal só desenha o PNG (o motor do estúdio) e reduz a foto (nativeImage) quando o filho pede.
 * O evento `lote` vai a todas as janelas, como o `atualizacao`.
 */
const loteNoApp = require('./lote-no-app.js').criar({
  avisar: (estado) => { for (const j of BrowserWindow.getAllWindows()) if (!j.isDestroyed()) j.webContents.send('lote', estado); },
  fotografar: (pedido) => render.fotografar(pedido),
  reduzir: (caminho) => fotos.versaoParaRender(caminho),
  conferirClickUp: () => clickup.minhasDemandas(),
  notificar: avisarNoSistema,
});

/**
 * O aviso do sistema no fim do lote (Story 9.2b, AC 10): "Lote pronto: 9 prontas, 2 com aviso, 1 precisa
 * de você"; o clique traz o app à frente, no painel. Testes de tela NUNCA mostram aviso de verdade (ele
 * não quer nada aparecendo na cara dele): no modo teste o pedido vai para o arquivo de
 * GERADOR_NOTIFICACOES (uma linha JSON por aviso), e sem a variável não vai a lugar nenhum.
 *
 * No PC, dentro do app de design (GERADOR_EMBUTIDO), o Biel não cria atalho no Menu Iniciar, e o
 * Windows pode calar aviso de AUMID sem atalho — sem erro. O chip e a barra bastam (o AC aceita); a
 * conferência é no PC. Sistema que não deixa notificar: `isSupported()` falso, fica só o chip.
 */
let ultimoAviso = null; // segura a referência: sem ela, o clique do aviso se perde quando o objeto é coletado
function avisarNoSistema({ titulo, corpo, lote }) {
  if (modoTeste) {
    if (process.env.GERADOR_NOTIFICACOES) fs.appendFileSync(process.env.GERADOR_NOTIFICACOES, `${JSON.stringify({ titulo, corpo, lote })}\n`);
    return;
  }
  if (!Notification.isSupported()) return;
  ultimoAviso = new Notification({ title: titulo, body: corpo, icon: ICONE, silent: false });
  ultimoAviso.on('click', () => trazerAoPainelDoLote());
  ultimoAviso.show();
}

/** O clique no aviso: o app à frente (reabrindo a janela, se ele a fechou no Mac) e o painel do lote. */
function trazerAoPainelDoLote() {
  if (!janela || janela.isDestroyed()) {
    if (!app.isReady()) return;
    criarJanela();
    janela.webContents.once('did-finish-load', () => janela?.webContents.send('lote-ir-ao-painel'));
  } else {
    if (janela.isMinimized()) janela.restore();
    janela.webContents.send('lote-ir-ao-painel');
  }
  janela.show();
  janela.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}
// Enquanto ele gera ou envia, a fila não começa a próxima demanda (cede a vez). A prévia ao vivo
// (`html-preview`) NÃO conta: com ela a fila nunca andaria enquanto ele edita; o motor já intercala.
const OCUPAM = new Set(['gerar', 'gerar-carrossel', 'enviar']);

function canal(nome, fn) {
  ipcMain.handle(nome, async (_evento, ...args) => {
    const t0 = performance.now();
    const ocupa = OCUPAM.has(nome);
    if (ocupa) loteNoApp.ocupar();
    try {
      return { ok: true, dados: await fn(...args) };
    } catch (e) {
      return { ok: false, erro: e.message };
    } finally {
      if (ocupa) loteNoApp.liberar();
      const ms = performance.now() - t0;
      const c = cronometro.get(nome) || { vezes: 0, total: 0, maior: 0 };
      c.vezes += 1;
      c.total += ms;
      c.maior = Math.max(c.maior, ms);
      cronometro.set(nome, c);
    }
  });
}

canal('cronometro', () =>
  [...cronometro.entries()]
    .map(([nome, c]) => ({ nome, vezes: c.vezes, media: Math.round(c.total / c.vezes), maior: Math.round(c.maior), total: Math.round(c.total) }))
    .sort((a, b) => b.total - a.total),
);

// Com `espaco` (Story 10.2), só os clientes dele — e o `incluir`, o cliente que veio aberto de outro lugar
// (uma peça, uma demanda), para o estúdio nunca abrir no cliente errado.
canal('clientes', ({ espaco = null, incluir = null } = {}) => {
  const todos = base.consultar(`SELECT v.*, COALESCE(c.espaco, 'principal') AS espaco
    FROM v_prontidao_cliente v JOIN cliente c ON c.slug = v.slug ORDER BY v.nome`);
  if (!espaco) return todos;
  const doEspaco = new Set(require('../core/espacos.js').clientesDo(espaco));
  return todos.filter((c) => doEspaco.has(c.slug) || c.slug === incluir);
});

/** Os espaços (Epic 010, Story 10.2): a tela de entrada, o seletor do topo e o "+ Novo espaço". */
canal('espacos', () => require('../core/espacos.js').listar());
canal('espaco-criar', ({ nome, cor } = {}) => require('../core/espacos.js').criar(nome, { cor }));
canal('espaco-renomear', ({ slug, nome, cor } = {}) => require('../core/espacos.js').renomear(slug, nome, { cor }));
canal('espaco-remover', (slug) => require('../core/espacos.js').remover(slug));
// o que é de cada espaço (Story 10.4): a pasta do Drive
canal('espaco-configurar', ({ slug, drive, demandas } = {}) => require('../core/espacos.js').configurar(slug, { drive, demandas }));
canal('espaco-capa', ({ slug, caminho } = {}) => require('../core/espacos.js').definirCapa(slug, caminho || null));
canal('espaco-do-cliente', ({ slug, espaco } = {}) => require('../core/espacos.js').moverCliente(slug, espaco));

canal('modelos', () => {
  modelos.sincronizar();
  return modelos.listar().map((t) => ({ ...t, slots: modelos.porCodigo(t.codigo).slots }));
});

canal('cliente', (slug) => {
  const c = base.consultarUm('SELECT * FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error(`cliente ${slug} não está na base`);
  return {
    ...c,
    tokens: render.tokensDoCliente(c.id),
    fotos: base.consultar(
      `SELECT id, arquivo_path, tipo, paciente, classificada, vezes_usada
         FROM foto WHERE cliente_id = ? ORDER BY classificada DESC, vezes_usada ASC, id`,
      c.id,
    ),
  };
});

// A miniatura de 480 px para a tela (29/10/2026, lentidão da Dra. Gama com fotos de 25 MP): o acervo e as
// amostras pedem uma a uma, depois de desenhar — a primeira vez reduz, as outras vêm do cache.
canal('foto-miniatura', (caminho) => fotos.miniaturaDaFoto(caminho));

/**
 * Grava um token da marca. É por aqui que a tela edita o card do autor: nome, @ e
 * foto de perfil viram tokens do cliente, não campos soltos da peça — assim a próxima
 * capa já nasce com o valor certo, e trocar o @ é uma edição só.
 */
function gravarToken(clienteId, grupo, chave, valor) {
  base.executar(
    `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
     VALUES (?, ?, ?, ?, 'manual', 1.0)
     ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET
       valor = excluded.valor, origem = 'manual',
       atualizado_em = datetime('now','localtime')`,
    clienteId,
    grupo,
    chave,
    valor,
  );
  base.backup();
}

canal('salvar-token', (slug, grupo, chave, valor) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  gravarToken(c.id, grupo, chave, valor);
  return true;
});

/**
 * A biblioteca da marca (20/10/2026, Story 8.32): a tela chama o NÚCLEO por estes canais, não o
 * `salvar-token` — aquele é só UPSERT e não apaga (correção do @po). Onde: `geral` ou o `slug`.
 */
const biblioteca = () => require('../core/biblioteca-da-marca.js');
const ondeDaBiblioteca = ({ slug, geral } = {}) => (geral ? { geral: true } : { cliente: slug });
// ao GUARDAR um geral (Epic 010): o alcance pedido, ou o espaço do cliente aberto — o geral guardado no
// loja é do loja. Renomear e apagar não mudam o alcance (por isso só no guardar).
const ondeAoGuardar = (pedido = {}) => (pedido.geral ? { geral: true, espaco: pedido.espaco || require('../core/espacos.js').doCliente(pedido.slug) } : { cliente: pedido.slug });
canal('biblioteca-da-marca', (slug) => biblioteca().listarTudo(slug));
canal('biblioteca-guardar', (pedido = {}) => {
  const r = biblioteca().guardar(ondeAoGuardar(pedido), pedido.nome, pedido.elementos, { medidas: pedido.medidas });
  base.backup();
  return r;
});
canal('biblioteca-renomear', (pedido = {}) => {
  const r = biblioteca().renomear(ondeDaBiblioteca(pedido), pedido.nome, pedido.novo);
  base.backup();
  return r;
});
canal('biblioteca-apagar', (pedido = {}) => {
  const r = biblioteca().remover(ondeDaBiblioteca(pedido), pedido.nome);
  base.backup();
  return r;
});
// "Para quem é" de um item da biblioteca geral (Story 10.3): `todos` ou um espaço
canal('biblioteca-alcance', ({ nome, espaco } = {}) => { const r = biblioteca().definirAlcance(nome, espaco); base.backup(); return r; });
canal('biblioteca-inserir', (pedido = {}) => biblioteca().inserir(ondeDaBiblioteca(pedido), pedido.nome, {
  largura: pedido.largura, altura: pedido.altura, ponto: pedido.ponto || null, slotsEmUso: pedido.slotsEmUso || [],
}));
// a miniatura com as cores e fontes da marca ONDE está sendo vista (o item geral muda de cliente a cliente)
canal('biblioteca-miniatura', ({ slug, item } = {}) => {
  const c = slug ? base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug) : null;
  return biblioteca().htmlDaMiniatura(item, c?.id || 0);
});

/**
 * Os modelos de card (Epic 011, 22/10/2026): o layout de um card, geral ou do cliente. O card recebe uma
 * CÓPIA (`paraOCard`) — guardada no próprio card; apagar o modelo de card não mexe em peça nenhuma.
 */
const modelosDeCard = () => require('../core/modelos-de-card.js');
canal('modelos-de-card', (slug) => modelosDeCard().listarTudo(slug));
canal('modelos-de-card-guardar', (pedido = {}) => {
  const r = modelosDeCard().guardar(ondeAoGuardar(pedido), pedido.nome, { codigo: pedido.codigo || null, posicao: pedido.posicao || null, layout: pedido.layout || null, papel: pedido.papel || null, ajustes: pedido.ajustes || null });
  base.backup();
  return r;
});
canal('modelos-de-card-renomear', (pedido = {}) => { const r = modelosDeCard().renomear(ondeDaBiblioteca(pedido), pedido.nome, pedido.novo); base.backup(); return r; });
canal('modelos-de-card-apagar', (pedido = {}) => { const r = modelosDeCard().remover(ondeDaBiblioteca(pedido), pedido.nome); base.backup(); return r; });
// a fila de cadastro (Story 11.3): os layouts de cada card de um link do Figma, sem criar modelo
// e cada card conferido com o Figma (09/11/2026): o % e, acima do limite, o destaque — aviso, não barra
canal('modelos-de-card-do-figma', async ({ url, slug } = {}) => {
  if (!url || !/figma\.com/.test(String(url))) throw new Error('cole o link de um carrossel (ou de um card) do Figma');
  const r = await require('../core/figma-modelo.js').layoutsDosCards(String(url));
  const trava = require('../core/trava-figma.js');
  const navegador = require('./motor-electron.js').navegador();
  try {
    r.layouts = await trava.conferirFila(String(url), r.layouts, { cliente: slug || null, navegador });
  } finally {
    await navegador.close();
  }
  for (const l of r.layouts) {
    const c = l.conferencia;
    const d = c.passou === false && c.destaque;
    l.conferencia = { ...c, frase: trava.fraseDoCard(c), imagem: d && fs.existsSync(d) ? `data:image/png;base64,${fs.readFileSync(d).toString('base64')}` : null };
  }
  return r;
});
// "Para quem é" de um modelo de card geral (Story 10.3): `todos` ou um espaço
canal('modelos-de-card-alcance', ({ nome, espaco } = {}) => { const r = modelosDeCard().definirAlcance(nome, espaco); base.backup(); return r; });
canal('modelos-de-card-para-o-card', (pedido = {}) => modelosDeCard().paraOCard(ondeDaBiblioteca(pedido), pedido.nome));
// o layout do card que está aberto agora (para "guardar este card como modelo de card")
canal('layout-do-quadro', ({ codigo, quadro } = {}) => {
  const m = modelos.porCodigo(codigo);
  if (!m) throw new Error(`modelo ${codigo} não existe`);
  const l = modelos.layoutDoQuadro(m, quadro || { atual: 1, total: 1 });
  return { largura: m.largura, altura: m.altura, elementos: l.elementos, estilos: l.estilos, slots: modelosDeCard().slotsDoLayout(l.elementos, [...(m.slots || []), ...(quadro?.layout?.slots || [])]), origem: { modelo: codigo, posicao: l.posicao, nomeDoModelo: m.nome } };
});

/**
 * Arquivo de identidade (logo, logo quadrada, foto de perfil) escolhido do disco.
 *
 * COPIA para dentro do app antes de gravar. Guardar só o caminho escolhido já
 * deixou `pfp = ~/Downloads/PFP.png` em dois clientes: no dia em que a pasta de
 * downloads for esvaziada, o ícone desaparece de toda arte nova, sem erro nenhum
 * — `background-image` de arquivo inexistente simplesmente não pinta.
 */
canal('salvar-asset', (slug, chave, caminho) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const guardado = caminho ? assets.guardar(slug, caminho, chave) : '';
  gravarToken(c.id, 'assets', chave, guardado);
  return guardado;
});

/** As logos do cliente no Drive, na pasta "1-Logo" do time de design. */
canal('logos-drive', (slug) => {
  const c = base.consultarUm('SELECT nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  return drive.logosDoCliente(c.nome);
});

/** Baixa uma dessas logos e já grava no token pedido. */
canal('baixar-logo', (slug, fileId, nomeArquivo, chave) => {
  const c = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const caminho = assets.daNuvem(slug, c.nome, fileId, nomeArquivo);
  gravarToken(c.id, 'assets', chave, caminho);
  return caminho;
});

/** Fontes (29/09/2026, "eu consigo adicionar fonte no Biel? se não, coloque"). */
canal('fontes-lista', () => require('../core/fontes.js').listar());
canal('fontes-adicionar', async () => {
  const lista = process.env.GERADOR_ESCOLHA_FONTES ? process.env.GERADOR_ESCOLHA_FONTES.split('|') : (await dialog.showOpenDialog(janela, {
    title: 'Arquivos de fonte',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Fontes', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
  })).filePaths;
  const feitas = [];
  const erros = [];
  for (const c of lista || []) {
    try { feitas.push(require('../core/fontes.js').adicionarArquivo(c)); } catch (e) { erros.push(e.message); }
  }
  return { feitas, erros };
});
canal('fontes-google', async (familia) => ({ familia, pesos: await require('../core/fontes.js').baixarPesos(String(familia || '').trim()) }));

canal('escolher-arquivo', async (pedido) => {
  // Testes de tela (26/09/2026): a janela nativa não se clica pelo protocolo de depuração.
  if (process.env.GERADOR_ESCOLHA) return process.env.GERADOR_ESCOLHA;
  // o título só (imagem, como sempre) ou { titulo, extensoes, nome } — o client_secret do Google é .json
  const { titulo, extensoes, nome } = pedido && typeof pedido === 'object' ? pedido : { titulo: pedido };
  const r = await dialog.showOpenDialog(janela, {
    title: titulo || 'Escolher imagem',
    properties: ['openFile'],
    filters: [extensoes ? { name: nome || 'Arquivos', extensions: extensoes } : { name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'heic'] }],
  });
  return r.canceled ? null : r.filePaths[0];
});

/**
 * A imagem da área de transferência (22/10/2026, "às vezes tiro print da tela/copio a imagem para colar e
 * não vai! ainda mais no PC"): o print copiado (Cmd+Ctrl+Shift+4, PrtScn, Win+Shift+S) não vira arquivo na
 * Mesa — era por isso que o botão não achava nada. Vira um PNG em saida/colados.
 * - **Arquivo copiado no Finder/Explorer:** o próprio arquivo, se for imagem.
 * - **`novaSo`:** o botão "Print" pula a imagem copiada que JÁ foi usada (a área de transferência não
 *   tem data); assim um print salvo depois dela ganha. O Cmd/Ctrl+V usa sempre.
 */
let ultimaColada = null;
// O clipboard do Electron 44 é o assíncrono, como o do navegador: read() → itens com `types` e getType().
// Provado no Mac em 22/10/2026: imagem copiada vem como 'image/png'; arquivo copiado como 'text/uri-list'.
const textoDoItem = async (item, tipo) => { try { return await (await item.getType(tipo)).text(); } catch { return ''; } };
async function imagemDaAreaDeTransferencia({ novaSo = false } = {}) {
  const { clipboard } = require('electron');
  let itens = [];
  try { itens = await clipboard.read(); } catch { return null; }
  for (const item of itens) {
    const tipos = item.types || [];
    // arquivo copiado no Finder/Explorer: o próprio arquivo, se for imagem
    let arquivos = [];
    if (tipos.includes('text/uri-list')) arquivos = (await textoDoItem(item, 'text/uri-list')).split(/\r?\n/).filter((l) => /^file:/i.test(l)).map((l) => require('node:url').fileURLToPath(l.trim()));
    const doWindows = tipos.find((t) => /format="?FileNameW"?/i.test(t));
    if (!arquivos.length && doWindows) {
      try { arquivos = [Buffer.from(await (await item.getType(doWindows)).arrayBuffer()).toString('ucs2').replace(/\0+$/, '').split('\0')[0]]; } catch { /* outro formato */ }
    }
    const arquivo = arquivos.find((a) => /\.(png|jpe?g|heic|webp)$/i.test(a) && fs.existsSync(a));
    if (arquivo) {
      if (novaSo && ultimaColada === arquivo) return null;
      ultimaColada = arquivo;
      return arquivo;
    }
    const tipoImagem = tipos.find((t) => /^image\/(png|jpeg|webp)$/.test(t));
    if (!tipoImagem) continue;
    const dados = Buffer.from(await (await item.getType(tipoImagem)).arrayBuffer());
    if (!dados.length) continue;
    const marca = require('node:crypto').createHash('sha1').update(dados).digest('hex');
    if (novaSo && ultimaColada === marca) return null;
    ultimaColada = marca;
    const pasta = require('../core/pastas.js').saida('colados');
    fs.mkdirSync(pasta, { recursive: true });
    const destino = path.join(pasta, `colada-${new Date().toISOString().replace(/[:.]/g, '-')}.${tipoImagem === 'image/jpeg' ? 'jpg' : tipoImagem.slice(6)}`);
    fs.writeFileSync(destino, dados);
    return destino;
  }
  return null;
}

/** As pastas onde os prints caem neste computador (fotos.pastasDePrint). */
function pastasDePrintDaqui() {
  let localDoMac = null;
  if (process.platform === 'darwin') {
    try { localDoMac = require('node:child_process').execFileSync('defaults', ['read', 'com.apple.screencapture', 'location'], { encoding: 'utf8', timeout: 2000 }).trim(); } catch { /* não mudou: a Mesa */ }
  }
  const caminho = (nome) => { try { return app.getPath(nome); } catch { return null; } };
  return fotos.pastasDePrint({ mesa: caminho('desktop'), imagens: caminho('pictures'), localDoMac });
}

/** O botão "Print": a imagem copiada nova; senão o print salvo mais recente (24h) de onde os prints caem. */
canal('print-recente', async () => {
  const colada = await imagemDaAreaDeTransferencia({ novaSo: true });
  if (colada) return colada;
  const pastasDeBusca = pastasDePrintDaqui();
  const p = fotos.printMaisRecente(pastasDeBusca, { desde: 24 * 60 * 60 * 1000 });
  if (!p) throw new Error(`nenhuma imagem copiada nem print nas últimas 24h (olhei: ${pastasDeBusca.map((x) => path.basename(x)).join(', ') || 'nenhuma pasta'})`);
  return p;
});

/** Cmd/Ctrl+V no estúdio: a imagem copiada, sempre. */
canal('imagem-colada', () => imagemDaAreaDeTransferencia());

/**
 * O HTML da prévia — a mesma arte, viva dentro da janela.
 *
 * É o que permite ver o texto mudar enquanto se digita: o PNG leva ~2s porque
 * abre um navegador do zero, e esperar isso a cada tecla tornaria a edição
 * inviável. O PNG continua sendo o produto; isto é o espelho.
 *
 * Só é remontado quando muda algo pesado (foto, cliente, modelo, acabamento) —
 * texto e posição viajam por mensagem, sem recarregar nada.
 */
/**
 * As fotos da 2ª em diante (29/09/2026, antes e depois): { 2: { foto, zoom, x, y } } da tela →
 * { 2: { caminho, zoom, x, y } } da arte, com a MESMA preparação da foto principal (HEIC, tamanho).
 */
function fotosExtrasDaPeca(clienteId, extras) {
  const saida = {};
  for (const [k, f] of Object.entries(extras || {})) {
    if (!/^[2-9]$/.test(k) || !f) continue;
    const origem = f.foto ? fotos.resolverOrigem(clienteId, f.foto) : null;
    saida[k] = { caminho: origem?.caminho ? fotos.versaoParaRender(origem.caminho).caminho : null, zoom: f.zoom, x: f.x, y: f.y, dx: f.dx, dy: f.dy, fundo: f.fundo };
  }
  return saida;
}

/** As fotos do layout DESTE quadro (1ª, 2ª…), de cima para baixo — a tela oferece escolher cada uma. */
/**
 * As formas (retângulos) do layout DESTE quadro, para a tela oferecer a cor de cada uma (30/09/2026).
 * "Fundo" é a que cobre quase a arte toda; faixa, a comprida e baixa. `original` é a cor do modelo
 * — é por ela que "aplicar em todos os cards" acha a mesma forma nos outros (o id muda de posição).
 */
/**
 * As fotos do Drive que as peças deste cliente JÁ usaram (30/09/2026, "olhando se não já selecionou
 * na criação anterior, e deixar um aviso"). A peça gerada guarda no estado os ids do Drive das fotos
 * dela (`fotosDoDrive`); a base viaja entre o Mac e o PC pela sincronia, então vale nos dois.
 * `excetoTarefa`: a demanda de agora não conta contra ela mesma. → { id: { tarefa, quando } }
 */
// O miolo mora no núcleo desde a 9.1b (`fotos.jaUsadas`, que o lote também usa).
canal('fotos-ja-usadas', ({ slug, excetoTarefa } = {}) => fotos.jaUsadas(slug, excetoTarefa));

canal('formas-do-quadro', ({ codigo, atual = 1, total = 1, soTexto = false, layout = null } = {}) => {
  const m = modelos.porCodigo(codigo);
  if (!m) return [];
  const { elementos } = modelos.layoutDoQuadro(m, { atual, total, soTexto, layout });
  const area = (m.largura || 1080) * (m.altura || 1350);
  let n = 0;
  let linhas = 0;
  const arte = { largura: m.largura, altura: m.altura };
  // as formas e, desde 16/10/2026, todo elemento que tem cor: texto, linha, card do autor e @
  return (elementos || []).filter((e) => ['retangulo', 'texto', 'linha', 'card', 'arroba'].includes(e.tipo)).map((e) => {
    if (e.tipo !== 'retangulo') {
      const rotulo = e.tipo === 'texto' ? (/^titulo_/.test(e.slot || '') ? `Título ${e.slot.split('_')[1]}` : /^apoio_/.test(e.slot || '') ? `Apoio ${e.slot.split('_')[1]}` : 'Texto')
        : e.tipo === 'linha' ? `Linha ${++linhas}` : e.tipo === 'card' ? 'Card do autor' : '@ do cliente';
      return { id: e.id, tipo: e.tipo, rotulo, original: e.cor || '', x: e.x, y: e.y, largura: e.largura || 200, altura: e.altura || e.corpo || 40, arte };
    }
    const f = e.fundo || {};
    const original = f.tipo === 'degrade' ? f.paradas?.[f.paradas.length - 1]?.cor : f.cor;
    const cobre = (Number(e.largura) * Number(e.altura)) / area;
    const rotulo = cobre > 0.85 ? 'Fundo' : Number(e.largura) > 4 * Number(e.altura) ? `Faixa ${++n}` : `Forma ${++n}`;
    return { id: e.id, tipo: 'retangulo', rotulo, original: original || '', degrade: f.tipo === 'degrade', x: e.x, y: e.y, largura: e.largura, altura: e.altura, arte };
  });
});
canal('fotos-do-quadro', ({ codigo, atual = 1, total = 1, soTexto = false, layout = null } = {}) => {
  const m = modelos.porCodigo(codigo);
  if (!m) return [];
  const { elementos } = modelos.layoutDoQuadro(m, { atual, total, soTexto, layout });
  return (elementos || []).filter((e) => e.tipo === 'foto').map((e, i) => ({ indice: i + 1, y: Number(e.y) || 0, altura: Number(e.altura) || 0 }));
});

canal('html-preview', async ({ slug, modelo: codigo, valores, foto, efeitos, offset, ordem, ancoraY, enquadramento, corpos, cores, progresso, quadro, soltos, pesos, fotosExtras, caixas, fontes, divisao, coresElementos, semFoto, camadas, elementosDoCard, tipografia }) => {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  const modelo = modelos.porCodigo(codigo);
  if (!modelo) throw new Error(`modelo ${codigo} não existe`);

  const origem = fotos.resolverOrigem(cli.id, foto);
  const preparada = fotos.versaoParaRender(origem.caminho);

  const { html } = render.montarHtml({
    clienteId: cli.id,
    criadoPara: modelo.criado_para, // o dono do modelo do Figma vê igual ao Figma (15/10/2026)
    templateHtml: fs.readFileSync(modelo.html_path, 'utf8'),
    largura: modelo.largura,
    altura: modelo.altura,
    fotoPath: preparada.caminho,
    valores,
    // "sem-seta" é do último card do carrossel; o estático com layout trocado também manda um quadro (10/11/2026)
    classes: [efeitos ? 'com-efeitos' : '', quadro && modelo.tipo === 'carrossel' && quadro.atual === quadro.total ? 'sem-seta' : ''].filter(Boolean).join(' '),
    escolhas: progresso === undefined ? modelo.escolhas : { ...(modelo.escolhas || {}), progresso: progresso ? 'barra' : 'nenhuma' },
    // Logo e seta que ESTA peça moveu ou desligou vencem o modelo (25/09/2026).
    layout: render.layoutDaPeca(modelo.layout, soltos),
    elementos: modelo.elementos,
    posicoes: modelo.posicoes,
    estilos: modelo.estilos,
    quadro,
    enquadramento,
    corpos,
    cores,
    pesos,
    interativo: true,
    offset,
    ordem,
    ancoraY,
    fotosExtras: fotosExtrasDaPeca(cli.id, fotosExtras),
    divisao,
    coresElementos,
    semFoto,
    camadas, // esconder, opacidade e ordem das camadas (Story 8.4)
    elementosDoCard, // o degradê sobre a foto, deste card (Story 8.6)
    tipografia, // alinhamento, entrelinha, espaçamento… de cada texto (Story 8.7)
    caixas,
    fontes,
  });
  // As medidas da foto sobem junto: é com elas que a tela sabe até onde o zoom
  // aguenta antes de borrar, e quem está olhando decide.
  return {
    html,
    largura: modelo.largura,
    altura: modelo.altura,
    foto: origem.caminho ? { ...fotos.medidas(origem.caminho), caminho: origem.caminho } : null,
  };
});

canal('gerar', async ({ slug, modelo: codigo, valores, foto, efeitos, data, offset, ordem, ancoraY, tarefa, enquadramento, corpos, cores, soltos, pesos, fotosExtras, estado, caixas, fontes, divisao, coresElementos, semFoto, camadas, elementosDoCard, tipografia, quadro }) => {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  const modelo = modelos.porCodigo(codigo);
  if (!modelo) throw new Error(`modelo ${codigo} não existe`);

  const problemas = modelos.conferirValores(modelo, valores);
  if (problemas.length) throw new Error(problemas.join(' · '));

  const pedido = valores;

  const origem = fotos.resolverOrigem(cli.id, foto);
  const preparada = fotos.versaoParaRender(origem.caminho);

  const { html, avisos } = render.montarHtml({
    clienteId: cli.id,
    criadoPara: modelo.criado_para, // o dono do modelo do Figma vê igual ao Figma (15/10/2026)
    templateHtml: fs.readFileSync(modelo.html_path, 'utf8'),
    largura: modelo.largura,
    altura: modelo.altura,
    fotoPath: preparada.caminho,
    valores: pedido,
    classes: efeitos ? 'com-efeitos' : '',
    escolhas: modelo.escolhas,
    // Logo e seta que ESTA peça moveu ou desligou vencem o modelo (25/09/2026).
    layout: render.layoutDaPeca(modelo.layout, soltos),
    elementos: modelo.elementos,
    posicoes: modelo.posicoes,
    estilos: modelo.estilos,
    // o layout da peça de um card só, trocado no estúdio (10/11/2026): vai como o de um card só
    quadro: quadro?.layout ? { atual: 1, total: 1, soTexto: false, layout: quadro.layout } : undefined,
    enquadramento,
    fotosExtras: fotosExtrasDaPeca(cli.id, fotosExtras),
    divisao,
    coresElementos,
    semFoto,
    camadas, // esconder, opacidade e ordem das camadas (Story 8.4)
    elementosDoCard, // o degradê sobre a foto, deste card (Story 8.6)
    tipografia, // alinhamento, entrelinha, espaçamento… de cada texto (Story 8.7)
    caixas,
    fontes,
    corpos,
    cores,
    pesos,
    offset,
    ordem,
    ancoraY,
  });

  const quando = data || tempo.hoje();
  // a tarefa no nome: a peça de outra demanda, no mesmo modelo e dia, não escreve por cima desta
  const saida = path.join(
    PASTA_SAIDA,
    `${slug}-${modelo.codigo}-${quando}${tarefa ? `-${require('../core/pastas.js').nomeDaTarefa(tarefa)}` : ''}.png`,
  );
  const r = await render.renderizar({ html, largura: modelo.largura, altura: modelo.altura, saida });

  if (origem.fotoId) fotos.registrarUso(origem.fotoId, tempo.hoje());

  const pecaId = pecas.registrar({
    clienteId: cli.id,
    templateId: modelo.id,
    tipo: modelo.tipo,
    dataPostagem: data || null,
    arquivo: r.arquivo,
    valores: pedido,
    clickupTaskId: tarefa || null,
    enquadramento,
    corpos,
    estado, // como estava montada: "Ajustar (alteração)" reabre igual (29/09/2026)
  });

  return {
    pecaId,
    arquivo: r.arquivo,
    // A tela precisa de um caminho que mude a cada render, senão o <img> mostra
    // a versão em cache e parece que nada aconteceu.
    versao: Date.now(),
    avisos: [...avisos, ...(preparada.aviso ? [preparada.aviso] : []), ...modelos.camposVazios(modelo, valores).map((c) => `sem ${c} — saiu sem ele`)],
    medidas: r.medidas,
  };
});

/**
 * O carrossel inteiro: um PNG por quadro, na mesma ordem em que ele escreveu.
 *
 * Mesmo caminho do `gerar` — montarHtml, renderizar, registrar —, só que N vezes. A seta do
 * rodapé sai no ÚLTIMO quadro (não há para onde arrastar) e todos os quadros ficam amarrados
 * pelo mesmo `grupo` na base, que é o que permite reenviar o carrossel como conjunto depois.
 */
canal('gerar-carrossel', async ({ slug, modelo: codigo, quadros, foto, efeitos, data, ordem, ancoraY, tarefa, enquadramento, corpos, cores, progresso, soltos, pesos, estado, caixas, fontes, coresElementos, semFoto, camadas, elementosDoCard, tipografia }) => {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  const modelo = modelos.porCodigo(codigo);
  if (!modelo) throw new Error(`modelo ${codigo} não existe`);
  if (!quadros || !quadros.length) throw new Error('o carrossel precisa de pelo menos um quadro');

  quadros.forEach((q, i) => {
    const problemas = modelos.conferirValores(modelo, q.valores);
    if (problemas.length) throw new Error(`quadro ${i + 1}: ${problemas.join(' · ')}`);
  });
  // campo vazio num quadro não barra (29/09/2026): sai sem ele, e a tela avisa
  const vazios = quadros.flatMap((q, i) => modelos.camposVazios(modelo, q.valores).map((c) => `quadro ${i + 1}: sem ${c} — saiu sem ele`));

  const templateHtml = fs.readFileSync(modelo.html_path, 'utf8');
  const quando = data || tempo.hoje();
  // 🔴 A tarefa entra no grupo e no nome do PNG (08/10/2026): duas demandas do mesmo cliente, no
  // mesmo modelo e na mesma data eram UM grupo e os mesmos arquivos — gerar a segunda escrevia por
  // cima dos PNGs da primeira, e enviar misturava os cards das duas.
  const daTarefa = tarefa ? `-${require('../core/pastas.js').nomeDaTarefa(tarefa)}` : '';
  const grupo = `${slug}-${modelo.codigo}-${quando}${daTarefa}`;
  const feitos = [];
  const avisos = [];

  for (const [i, q] of quadros.entries()) {
    const origem = fotos.resolverOrigem(cli.id, q.foto || foto);
    const preparada = fotos.versaoParaRender(origem.caminho);
    if (preparada.aviso) avisos.push(`quadro ${i + 1}: ${preparada.aviso}`);

    const ultimo = i === quadros.length - 1;
    const { html, avisos: avisosDoQuadro } = render.montarHtml({
      clienteId: cli.id,
      criadoPara: modelo.criado_para, // o dono do modelo do Figma vê igual ao Figma (15/10/2026)
      templateHtml,
      largura: modelo.largura,
      altura: modelo.altura,
      fotoPath: preparada.caminho,
      valores: q.valores,
      classes: [efeitos ? 'com-efeitos' : '', ultimo ? 'sem-seta' : ''].filter(Boolean).join(' '),
      // A barra de progresso marcada NESTA peça vence a escolha do modelo (Story 1.8).
      escolhas: progresso === undefined ? modelo.escolhas : { ...(modelo.escolhas || {}), progresso: progresso ? 'barra' : 'nenhuma' },
      // Logo e seta que ESTA peça moveu ou desligou vencem o modelo (25/09/2026).
      layout: render.layoutDaPeca(modelo.layout, soltos),
      elementos: modelo.elementos,
      posicoes: modelo.posicoes,
      estilos: modelo.estilos,
      quadro: { atual: i + 1, total: quadros.length, soTexto: !!q.soTexto, layout: q.layout || null },
      // O corte e a posição do bloco são do QUADRO quando ele tem (24/09/2026): cada card tem
      // foto diferente. `ancoraY` nulo é "na base" — só `undefined` cai no da peça.
      enquadramento: q.enquadramento || enquadramento,
      // as fotos do quadro da 2ª em diante (antes e depois): de cada quadro
      fotosExtras: fotosExtrasDaPeca(cli.id, q.fotosExtras),
      // a cor de cada forma é do CARD (30/09/2026): cada card com a sua
      coresElementos: q.coresElementos || coresElementos,
      // as camadas são do CARD (Story 8.4): esconder, opacidade e ordem de um card não mexem nos outros
      camadas: q.camadas || camadas,
      elementosDoCard: q.elementosDoCard || elementosDoCard, // o degradê do card (Story 8.6)
      tipografia: q.tipografia || tipografia, // a tipografia do card (Story 8.7)
      // card SÓ TEXTO (01/10/2026): sem foto nenhuma neste card
      semFoto: !!q.soTexto,
      // a posição de cada texto é do CARD (07/10/2026); o tamanho da caixa segue da peça
      caixas: q.caixas || caixas,
      // tamanho, peso e fonte são do QUADRO quando ele tem os seus (29/09/2026, "cada card
      // individual — não quero mudar o tamanho num card e mudar nos outros")
      fontes: q.fontes || fontes,
      corpos: q.corpos || corpos,
      cores: q.cores || cores, // as cores do bloco são do card (01/10/2026)
      pesos: q.pesos || pesos,
      ordem: q.ordem || ordem,
      ancoraY: q.ancoraY !== undefined ? q.ancoraY : ancoraY,
    });
    avisos.push(...avisosDoQuadro.map((a) => `quadro ${i + 1}: ${a}`));

    const saida = path.join(PASTA_SAIDA, `${slug}-${modelo.codigo}-${quando}${daTarefa}-${String(i + 1).padStart(2, '0')}.png`);
    const r = await render.renderizar({ html, largura: modelo.largura, altura: modelo.altura, saida });
    if (origem.fotoId) fotos.registrarUso(origem.fotoId, tempo.hoje());

    const pecaId = pecas.registrar({
      clienteId: cli.id,
      templateId: modelo.id,
      tipo: modelo.tipo,
      dataPostagem: data || null,
      arquivo: r.arquivo,
      valores: q.valores,
      clickupTaskId: tarefa || null,
      enquadramento: q.enquadramento || enquadramento,
      corpos: q.corpos || corpos, // o tamanho que ESTE card usou, não o do card que estava na tela
      grupo,
      quadro: i + 1,
      // o carrossel inteiro, no 1º quadro (é ele que a lista mostra e o "Ajustar" reabre)
      estado: i === 0 ? estado : null,
    });
    feitos.push({ pecaId, arquivo: r.arquivo, quadro: i + 1, medidas: r.medidas });
  }

  return { grupo, quadros: feitos, avisos: [...avisos, ...vazios], versao: Date.now() };
});

/**
 * Sobe a arte e fecha o ciclo da demanda. O miolo mora em src/core/enviar-peca.js desde a 9.4a (o mesmo
 * para a CLI e o lote); este canal só repassa o pedido da tela. Avisar o ClickUp é o padrão aqui: a tela
 * já mostrou a peça antes do clique.
 */
canal('enviar', (pedido) => require('../core/enviar-peca.js').enviarPeca(pedido));

/**
 * Salva uma cópia da capa onde o autor escolher.
 *
 * O PNG já existe em saida/, mas essa pasta é interna: ele precisa da capa na mão
 * para subir no Instagram ou mandar para alguém sem caçar o arquivo do sistema.
 */
canal('baixar', async (arquivo) => {
  const r = await dialog.showSaveDialog(janela, {
    title: 'Salvar a capa',
    defaultPath: path.join(os.homedir(), 'Downloads', path.basename(arquivo)),
    filters: [{ name: 'PNG', extensions: ['png'] }],
  });
  if (r.canceled) return null;
  fs.copyFileSync(arquivo, r.filePath);
  return r.filePath;
});

/** Apagar a foto do acervo (16/10/2026): a da base e a cópia na pasta de fotos do app. */
canal('apagar-foto', (fotoId) => fotos.apagarDoAcervo(fotoId));

/** Classificar sem sair da tela: é o que destrava a foto para uso automático. */
canal('classificar', (fotoId, tipo) => {
  const ehPaciente = tipo === 'paciente' ? 1 : 0;
  base.executar(
    'UPDATE foto SET tipo = ?, paciente = ?, classificada = 1 WHERE id = ?',
    tipo,
    ehPaciente,
    fotoId,
  );
  return true;
});

/**
 * Puxa a demanda do ClickUp.
 *
 * Devolve só o que a capa usa: a frase do "TÍTULO DA CAPA", o cliente e a data.
 * A legenda do Instagram, as hashtags e o aviso do CFM ficam de fora de
 * propósito — texto de post vazando para dentro da arte é o erro mais caro aqui.
 */
canal('demanda', async (entrada, codigoModelo, { doClique = false } = {}) => {
  const d = await clickup.lerDemanda(entrada);

  // A frase da copy é uma só; o modelo tem dois campos. Dividir aqui é o que
  // faz a demanda chegar no estúdio pronta para ajustar em vez de pronta para
  // recortar à mão.
  // O MODELO pela regra do núcleo (Story 9.1b, 20/10/2026): do tipo da peça (1.6), que serve ao
  // cliente, o próprio dele primeiro (13/10), o mais aprovado que não é o último (1.7) — a MESMA
  // função que o lote chama. `doClique` vem da tela (só ela sabe se o modelo aberto foi clicado) e
  // faz o clique mandar. Antes a escolha morava metade aqui e metade em `puxarDemandaDeFato`.
  // Cliente não cadastrado: sem preferência (a tela de antes usava a do cliente ANTERIOR, que ainda
  // estava aberto) — diferença de propósito da 9.1b.
  const casado = material.clienteDaDemanda(d);
  const { modelo: escolhido, porque } = escolherModelo({
    tipo: d.tipo,
    slug: casado?.slug || null,
    modelos: modelos.listar(),
    atual: codigoModelo || null,
    doClique: !!doClique,
    preferencias: casado ? aprendizado.preferencias(casado.id) : null,
  });
  const modelo = escolhido ? modelos.porCodigo(escolhido.codigo) : null;
  d.modeloEscolhido = modelo?.codigo || null;
  d.porqueDoModelo = modelo ? porque : null;
  // pelos campos do layout (com a altura de cada um na arte: a frase se divide na ordem de leitura)
  d.sugestao = d.titulo && modelo ? frase.dividir(d.titulo, modelos.slotsDoQuadro(modelo, { atual: 1, total: 1 })) : null;
  // Carrossel: um conjunto de valores por card, na ordem da copy.
  d.sugestoesQuadros = d.quadros && modelo?.tipo === 'carrossel'
    // cada card pelos campos do layout da posição dele (capa, miolo, final — 28/09/2026)
    ? d.quadros.map((q, i) => (q ? frase.dividir(q, modelos.slotsDoQuadro(modelo, { atual: i + 1, total: d.quadros.length, soTexto: !!d.quadrosSoTexto?.[i] })) : {}))
    : null;

  // Casa com o cliente cadastrado pelo nome que veio na tarefa, com a mesma
  // regra do Drive: exige o prenome, para "Dr. Exemplo" não virar "Dra. Gama
  // Exemplo". (O casamento é o de cima, o mesmo que escolheu o modelo.)
  const achado = casado;

  // A foto que a copy escolheu, já baixada. Falha não derruba a demanda — sem foto, a capa
  // ainda abre com o texto. A regra mora no núcleo (material.js) desde a Story 1.1.
  const fotoLocal = material.fotoDaCopy(d);
  // metade esquerda e metade direita (29/09/2026): as duas, para a tela montar o lado a lado
  const ladoALadoLocal = material.fotosLadoALadoDaCopy(d);
  // A foto de cada card, quando a copy apontou uma imagem por card (só imagem — vídeo fica de fora).
  if (achado && d.sugestoesQuadros) {
    const m = material.montarMaterial({ cliente: achado, demanda: d });
    d.fotosQuadros = m.fotosQuadros;
    d.avisosQuadros = m.avisos.filter((a) => /^quadro/.test(a));
  }
  // O que cada card pede de foto (21/10/2026, pedido dele): "de fora" (IA, banco, outra pessoa) → a
  // imagem-espaço "FOTO A DEFINIR", nunca a foto do cliente; "do cliente" sem a sua → uma do acervo,
  // diferente por card (a regra do lote: escolher-fotos-da-demanda.js).
  d.fotoVagaCaminho = require('../core/foto-vaga.js').CAMINHO;
  if (achado && d.quadrosFotoPedida?.length) {
    const pedidos = d.quadrosFotoPedida;
    d.fotosQuadros = pedidos.map((_, i) => d.fotosQuadros?.[i] || null);
    d.fotosEscolhidasPeloApp = [];
    const faltam = pedidos.map((p, i) => (p?.tipo === 'cliente' && !d.fotosQuadros[i] && !d.quadrosSoTexto?.[i] ? i : -1)).filter((i) => i >= 0);
    const escolhidas = faltam.length ? fotos.escolherFotos(achado.id, faltam.length) : [];
    faltam.forEach((i, j) => {
      const f = escolhidas.length ? escolhidas[j % escolhidas.length] : null;
      if (!f) return;
      d.fotosQuadros[i] = f.arquivo_path;
      d.fotosEscolhidasPeloApp.push(i + 1);
    });
    const avisos = d.avisosQuadros || [];
    if (d.fotosEscolhidasPeloApp.length) avisos.push(`quadro(s) ${d.fotosEscolhidasPeloApp.join(', ')}: a copy pede a foto do cliente — escolhi do acervo (confira)`);
    if (faltam.length && !escolhidas.length) avisos.push('quadros que pedem a foto do cliente: o acervo não tem foto classificada — escolha no Material da tarefa');
    pedidos.forEach((p, i) => { if (p?.tipo === 'fora' && !d.quadrosSoTexto?.[i]) avisos.push(`quadro ${i + 1}: a copy pede "${p.texto}" — deixei o espaço "FOTO A DEFINIR" para você pôr a foto`); });
    d.avisosQuadros = avisos;
  }

  return {
    ...d,
    fotoLocal,
    ladoALadoLocal,
    slug: achado?.slug || null,
    clienteNaBase: achado?.nome || null,
  };
});

/**
 * Reencaixa os cards no modelo que está aberto AGORA (07/10/2026, relato dele: "não está pegando a
 * copy das descrições nos cards, estou fazendo manualmente").
 *
 * A demanda chega dividida pelos campos do modelo da hora em que foi puxada (`texto`, no carrossel
 * calibrado). O modelo troca depois — o sugerido pelo tipo, o mais usado do cliente, ou ele na
 * mão — para um do Figma, cujo campo é `titulo_1`: os nomes não batem e o card abria vazio.
 *
 * Card que já tem texto num campo do modelo novo fica como está (é trabalho dele). O que não tem
 * é dividido de novo: pelo texto que ele tinha nos campos do modelo antigo; vazio, pela copy.
 */
canal('encaixar-copy', ({ modelo: codigo, quadros }) => {
  const modelo = modelos.porCodigo(codigo);
  if (!modelo || !Array.isArray(quadros)) return null;
  const total = quadros.length;
  return quadros.map((q, i) => {
    const campos = modelos.slotsDoQuadro(modelo, { atual: i + 1, total, soTexto: !!q?.soTexto, layout: q?.layout || null })
      .filter((sl) => sl.tipo === 'texto' && !sl.slot.startsWith('autor_'));
    const valores = q?.valores || {};
    // `redividir` (Epic 011): o card trocou de layout — o texto que ele tinha vai para os campos novos
    if (!q?.redividir && campos.some((sl) => String(valores[sl.slot] || '').trim())) return null;
    // o que ele já tinha escrito vence a copy; a copy entra quando o card está vazio
    const texto = Object.values(valores).map((v) => String(v || '').trim()).filter(Boolean).join('\n') || String(q?.copia || '').trim();
    if (!texto || !campos.length) return null;
    return frase.dividir(texto, campos);
  });
});

/**
 * As capas abertas, com o cliente JÁ CASADO pelo núcleo (Story 1.3, 23/09/2026). O painel
 * casava por `includes` do sobrenome — "Dr. Exemplo" pegaria a "Dra. Segunda".
 */
canal('capas-abertas', async (pedido) => {
  if (!clickup.ligado()) return { capas: [], fonte: null };
  const r = await clickup.capasAbertas(pedido || {});
  r.capas = r.capas.map((c) => ({ ...c, slug: material.clienteDaDemanda(c)?.slug || null }));
  return r;
});

/**
 * Todas as demandas dele nas 5 listas do /agenda (Story 1.5, 24/09/2026), cada uma com o cliente
 * casado pelo núcleo e com `temModelo`: o botão "Opções" só aparece quando o gerador tem modelo
 * daquele tipo — reels não tem, e oferecer opção que não sai é controle sem efeito.
 */
// O miolo mora no núcleo desde a 9.1b (`demandas.demandasAbertas`, o mesmo que a CLI e o lote usam).
canal('minhas-demandas', async ({ forcar, espaco } = {}) => {
  // sem ferramenta ligada não há o que buscar: lista vazia, sem rede e sem erro (nenhuma é obrigatória)
  const fonte = require('../core/espacos.js').fonteDasDemandas(espaco);
  if (!fonte) return { demandas: [], avisos: [], fonte };
  if (fonte === 'cadu') {
    const r = { ...(await require('../core/demandas-do-design.js').listar(espaco || 'principal')), fonte };
    const tipos = new Set(modelos.listar().map((m) => m.tipo || 'capa'));
    r.demandas = r.demandas.map((x) => ({ ...x, slug: material.clienteDaDemanda(x)?.slug || null, temModelo: tipos.has(x.tipo) }));
    return r;
  }
  return { ...(await require('../core/demandas.js').demandasAbertas({ forcar })), fonte, semListas: !Object.keys(clickup.LISTAS_DO_DESIGNER).length };
});
/** De onde vêm as demandas do espaço ('cadu', 'clickup' ou null) e se há chave do ClickUp: a tela só mostra o que serve. */
canal('fonte-das-demandas', (espaco) => ({ fonte: require('../core/espacos.js').fonteDasDemandas(espaco), clickup: clickup.ligado() }));

/**
 * As opções da demanda (ou de uma frase): o material da 1.1 em todos os modelos da 1.2.
 * Devolve só o que a tela desenha — a foto vai como caminho, nunca como dado.
 */
canal('opcoes', async ({ slug, tarefa, frase, foto, tipo } = {}) => {
  const { material: m } = await material.lerMaterial({ slug, tarefa, frase, foto });
  // Sem tipo pedido, vale o da demanda (carrossel, estático…); frase solta é capa.
  const lista = await opcoes.gerarOpcoes(m, { tipo: tipo || m.tipo || 'capa' });
  return {
    material: {
      cliente: m.cliente,
      frase: m.frase,
      fraseDe: m.fraseDe,
      foto: m.foto ? { caminho: m.foto.caminho, de: m.foto.de, fotoId: m.foto.fotoId || null } : null,
      tarefa: m.tarefa,
      tipo: tipo || m.tipo || 'capa',
      avisos: m.avisos,
    },
    opcoes: lista,
    versao: Date.now(),
  };
});

/** O que tem no link de material da tarefa (29/09/2026): a lista, sem baixar nada. */
// GERADOR_MATERIAL_FALSO (só nos testes de tela): a "pasta do Drive" é um JSON com arquivos locais —
// nenhum teste lista, baixa ou mexe no Drive dele (item D da QA de 08/10).
const materialFalso = () => (process.env.GERADOR_MATERIAL_FALSO ? JSON.parse(fs.readFileSync(process.env.GERADOR_MATERIAL_FALSO, 'utf8')) : null);
canal('arquivos-do-material', ({ url } = {}) => materialFalso()?.arquivos || material.arquivosDoLink(url));
/**
 * Divide a foto do antes e depois (antes em cima, depois embaixo, numa imagem só) nas duas metades,
 * cortando no filete entre elas (dividir-foto.js). As metades vão para dados/divididas, com nome
 * pelo conteúdo: a mesma foto dividida de novo não duplica.
 */
canal('dividir-foto', (caminho) => {
  const { nativeImage } = require('electron');
  const img = nativeImage.createFromPath(String(caminho || ''));
  if (img.isEmpty()) throw new Error('não consegui abrir a foto para dividir');
  const { width, height } = img.getSize();
  const corte = require('../core/dividir-foto.js').acharCorte(img.toBitmap(), width, height);
  const pasta = require('../core/pastas.js').dados('divididas');
  fs.mkdirSync(pasta, { recursive: true });
  const id = require('node:crypto').createHash('md5').update(fs.readFileSync(caminho)).digest('hex').slice(0, 10);
  const gravar = (parte, rect) => {
    const arq = path.join(pasta, `${id}-${parte}.jpg`);
    if (!fs.existsSync(arq)) fs.writeFileSync(arq, img.crop(rect).toJPEG(92));
    return arq;
  };
  return {
    cima: gravar('cima', { x: 0, y: 0, width, height: corte.corteCima }),
    baixo: gravar('baixo', { x: 0, y: corte.corteBaixo, width, height: height - corte.corteBaixo }),
    achouDivisoria: corte.achouDivisoria,
  };
});

/** Como a peça estava ao gerar (alteração, 29/09/2026). */
canal('estado-da-peca', (id) => pecas.estadoDaPeca(Number(id)));

/** Rascunho da peça em andamento (29/09/2026): por demanda, ou cliente + modelo. */
canal('rascunho-salvar', (dados) => require('../core/rascunhos.js').salvar(dados || {}));
canal('rascunho-ler', (filtro) => require('../core/rascunhos.js').ler(filtro || {}));
canal('rascunho-apagar', (filtro) => require('../core/rascunhos.js').apagar(filtro || {}));

/** Remover fundo (29/09/2026): o modelo mora na pasta de dados, baixado uma vez. */
canal('remover-fundo-estado', () => require('../core/remover-fundo.js').estado());
canal('remover-fundo-baixar', () => require('../core/remover-fundo.js').baixar());
/** O recorte novo, BiRefNet (29/09/2026): motor, Node e modelo baixados uma vez; roda à parte. */
let andamentoDoRecorte = null;
canal('recorte-estado', () => ({ ...require('../core/birefnet.js').estado(), andamento: andamentoDoRecorte }));
canal('recorte-baixar', async () => {
  try {
    return await require('../core/birefnet.js').baixar({ aoAndar: (a) => { andamentoDoRecorte = a; } });
  } finally {
    andamentoDoRecorte = null;
  }
});
canal('recorte-mascaras', ({ lista } = {}) => require('../core/birefnet.js').recortar((lista || []).map((p) => new Uint8ClampedArray(p))));
canal('guardar-recorte', ({ png, nome } = {}) => require('../core/remover-fundo.js').guardarRecorte(Buffer.from(png), nome));
/** O arquivo de verdade de uma escolha de foto ('auto', id do acervo ou caminho) — o recorte precisa dele. */
canal('caminho-da-foto', ({ slug, foto } = {}) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  return fotos.resolverOrigem(c.id, foto).caminho || null;
});

/** A pasta Fotos-Cliente-Clínica do cliente no Drive (item 4 do plano lado a lado, 29/09/2026). */
canal('fotos-do-cliente-no-drive', (slug) => {
  const c = base.consultarUm('SELECT nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  return require('../core/drive.js').pastaDeFotosDoCliente(c.nome);
});
/** Uma foto do material, baixada para a pasta da tarefa (a mesma reaberta não baixa de novo). */
canal('baixar-do-material', ({ tarefa, id, nome } = {}) => {
  const falso = materialFalso()?.arquivos?.find((x) => x.id === id);
  if (falso?.local) return falso.local;
  return fotos.daDemanda(tarefa || 'sem-tarefa', id, nome);
});

/** As pastas de material do cliente no Drive, para abrir direto da tela. */
canal('pastas-drive', (slug) => {
  const c = base.consultarUm('SELECT nome FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  return drive.pastasDeMaterial(c.nome);
});

/**
 * Guarda no acervo uma foto que veio de fora.
 *
 * Só quando pedido: guardar sozinho enche o acervo de print de teste, e o
 * acervo é o que alimenta a escolha automática. Quem decide se aquela imagem
 * merece ficar é quem está olhando para ela.
 */
/**
 * Várias fotos para o acervo de uma vez (30/09/2026, "upar as fotos em lote … hoje faço 1 por 1").
 * `caminhos` vem das fotos soltas em cima do acervo; sem eles, a janela de arquivos com seleção
 * múltipla. GERADOR_ESCOLHA_FOTOS (separadas por "|") é o teste de tela.
 */
canal('guardar-fotos-lote', async ({ slug, tipo, caminhos } = {}) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  let lista = caminhos;
  if (!lista?.length) {
    if (process.env.GERADOR_ESCOLHA_FOTOS) lista = process.env.GERADOR_ESCOLHA_FOTOS.split('|');
    else {
      const r = await dialog.showOpenDialog(janela, {
        title: 'Fotos para o acervo do cliente',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'tif', 'tiff'] }],
      });
      if (r.canceled) return null;
      lista = r.filePaths;
    }
  }
  const r = fotos.adicionarVariasAoAcervo(slug, c.id, lista, { tipo: tipo || 'retrato' });
  base.backup();
  return { guardadas: r.guardadas.length, repetidas: r.repetidas.length, puladas: r.puladas.map((p) => `${path.basename(String(p.arquivo))} (${p.motivo})`) };
});

canal('guardar-foto', (slug, arquivo, tipo) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  return fotos.adicionarAoAcervo(slug, c.id, arquivo, { tipo: tipo || 'avulsa' });
});

/**
 * Tudo que o painel mostra, numa chamada.
 *
 * Numa só porque o painel é a primeira tela: pedir cliente, modelo, miniatura e
 * demanda em chamadas separadas deixaria a tela montando aos pedaços na frente
 * de quem abriu.
 */
canal('painel', async ({ espaco = null } = {}) => {
  modelos.sincronizar();
  // o espaço aberto (Story 10.2): o painel mostra só o que é dele. Espaço apagado em outro computador
  // cai no espaço principal, que existe sempre.
  const esp = require('../core/espacos.js');
  espaco = esp.porSlug(espaco) ? espaco : esp.PADRAO;
  // o Drive de agora em diante pela conta Google deste espaço (26/10/2026): a foto, o material e o vídeo
  // que o estúdio baixa são do Drive dele. O envio e as demandas do Design fixam a conta pelo dado.
  drive.usarContaPadrao(espaco);

  const clientes = base.consultar(`
    SELECT c.id, c.slug, c.nome, c.figma_file_key, c.maturidade, COALESCE(c.espaco, 'principal') AS espaco,
           (SELECT COUNT(*) FROM marca_token m WHERE m.cliente_id = c.id) AS tokens,
           (SELECT COUNT(*) FROM foto f WHERE f.cliente_id = c.id) AS fotos,
           (SELECT COUNT(*) FROM foto f WHERE f.cliente_id = c.id AND f.classificada = 1 AND f.paciente = 0) AS fotosProntas,
           (SELECT COUNT(*) FROM peca p WHERE p.cliente_id = c.id) AS pecas,
           (SELECT COUNT(*) FROM cliente_fonte cf JOIN fonte f2 ON f2.id = cf.fonte_id
             WHERE cf.cliente_id = c.id AND f2.entrega = 'ausente') AS fontesFaltando
      FROM cliente c WHERE c.ativo = 1 AND COALESCE(c.espaco, 'principal') = ? ORDER BY c.nome`, espaco);

  // Cor e fonte de cada um, para o cartão mostrar a identidade em vez de
  // contagem: é a cor que faz alguém reconhecer o cliente na grade.
  for (const c of clientes) {
    const tokens = render.tokensDoCliente(c.id);
    c.cores = tokens.cores || {};
    c.tipografia = tokens.tipografia || {};
    c.fontes = base.consultar(
      `SELECT cf.papel, f.familia, f.peso, f.entrega, f.licenca
         FROM cliente_fonte cf JOIN fonte f ON f.id = cf.fonte_id
        WHERE cf.cliente_id = ? ORDER BY cf.papel`,
      c.id,
    );
  }

  const lista = modelos.listar()
    .filter((t) => modelos.noEspaco(t, espaco))
    .map((t) => ({ ...t, slots: modelos.porCodigo(t.codigo).slots }));

  // As @font-face das marcas, para o painel escrever o nome da fonte NA fonte.
  // Sem isto o cartão mostra "Aeonik" em Helvetica, que não informa nada sobre
  // a identidade do cliente — e a identidade é o que o painel existe para dar.
  const cssFontes = clientes
    .map((c) => render.fontesEmbutidas(c.id).css)
    .filter(Boolean)
    .join('\n');

  return { clientes, modelos: lista, pecas: pecas.ultimas(8, { espaco }), cssFontes, espaco, espacos: esp.listar() };
});

/**
 * Os pesos de cada fonte da marca (25/09/2026): `tem` são os que têm arquivo cadastrado — a
 * tela só oferece esses, porque pedir 300 de uma fonte que só tem 400 e 700 sai 400 e o botão
 * pareceria quebrado —; `noGoogle` são os que dá para buscar no Google Fonts (null quando a
 * família não está lá, como a Aeonik). `{ Unbounded: { tem: [400, 700], noGoogle: [200…900] } }`.
 */
const pesosGoogleGuardados = new Map();
canal('pesos-da-marca', async (slug) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const linhas = base.consultar(
    `SELECT DISTINCT f.familia, f.peso FROM fonte f
      WHERE f.familia IN (SELECT f2.familia FROM cliente_fonte cf JOIN fonte f2 ON f2.id = cf.fonte_id WHERE cf.cliente_id = ?)
        AND COALESCE(f.estilo, 'normal') = 'normal' AND f.entrega != 'ausente'
      ORDER BY f.familia, f.peso`,
    c.id,
  );
  const r = {};
  for (const l of linhas) (r[l.familia] ||= { tem: [], noGoogle: null }).tem.push(Number(l.peso));
  await Promise.all(Object.keys(r).map(async (familia) => {
    if (!pesosGoogleGuardados.has(familia)) {
      pesosGoogleGuardados.set(familia, fontes.pesosNoGoogle(familia).then((l) => l.map((x) => x.peso)).catch(() => []));
    }
    const noGoogle = await pesosGoogleGuardados.get(familia);
    r[familia].noGoogle = noGoogle.length ? noGoogle : null;
  }));
  return r;
});

/** Baixa do Google Fonts os pesos que faltam da família (só família que está lá). */
canal('baixar-pesos', (familia) => fontes.baixarPesos(familia));

/** Lixeira de modelos (25/09/2026): apagar move para a lixeira, restaurar traz de volta. */
canal('apagar-modelo', (codigo) => modelos.apagar(codigo));
canal('restaurar-modelo', (codigo) => modelos.restaurar(codigo));
canal('lixeira-modelos', () => modelos.lixeira());
canal('pecas-do-modelo', (codigo) => modelos.pecasDoModelo(codigo));

/** Miniaturas dos modelos para um cliente. Separado porque renderiza. */
canal('miniaturas', async (slug) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const lista = modelos.listar().map((t) => modelos.porCodigo(t.codigo));
  return miniaturas.paraTodos(lista, c.id);
});

/**
 * Lê um frame do Figma e PROPÕE o DNA do cliente.
 *
 * Proposta, não verdade: a leitura acerta o essencial e erra o que depende de
 * intenção. Medido em 15/09/2026 — no frame do Dr. Exemplo ela troca headline
 * por destaque (a de maior corpo é a de destaque, não a comum), e no da Dra.
 * Exemplo pega o branco do frame como fundo em vez do vinho da faixa. Por isso a
 * tela mostra de onde cada valor saiu e quem confere decide.
 */
canal('ler-figma', (url) => figma.lerFrame(url));

/** Cadastra ou atualiza um cliente com os tokens que a pessoa confirmou. */
canal('salvar-cliente', ({ slug, nome, figmaFileKey, tokens, espaco = null }) => {
  if (!slug || !nome) throw new Error('faltou o apelido ou o nome do cliente');
  // a regra é para cliente novo: o que veio da CLI (o do exemplo, `padaria-aurora`) já tem hífen e precisa salvar
  if (!/^[a-z0-9]+$/.test(slug) && !base.consultarUm('SELECT 1 FROM cliente WHERE slug = ?', slug)) {
    throw new Error('o apelido só aceita letras minúsculas e números, sem espaço');
  }

  return base.emTransacao(() => {
    base.executar(
      // o cliente novo nasce no espaço aberto (Story 10.2); o que já existe fica onde está
      `INSERT INTO cliente (slug, nome, nome_clickup, figma_file_key, maturidade, espaco)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(slug) DO UPDATE SET
         nome = excluded.nome, nome_clickup = excluded.nome,
         figma_file_key = COALESCE(excluded.figma_file_key, cliente.figma_file_key),
         atualizado_em = datetime('now','localtime')`,
      slug, nome, nome, figmaFileKey || null, espaco ? require('../core/espacos.js').exigir(espaco).slug : 'principal',
    );
    const { id } = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);

    for (const [grupo, pares] of Object.entries(tokens || {})) {
      for (const [chave, valor] of Object.entries(pares)) {
        if (valor === '' || valor === null || valor === undefined) {
          base.executar(
            'DELETE FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?',
            id, grupo, chave,
          );
          continue;
        }
        base.executar(
          `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
           VALUES (?, ?, ?, ?, 'manual', 1.0)
           ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET
             valor = excluded.valor, atualizado_em = datetime('now','localtime')`,
          id, grupo, chave, String(valor),
        );
      }
    }

    // Amarra as fontes pelos papéis, buscando o arquivo na máquina.
    const tipo = tokens?.tipografia || {};
    const papeis = [
      ['headline', tipo.headline_font, Number(tipo.headline_peso) || 700],
      ['body', tipo.body_font, 400],
      ['destaque', tipo.destaque_font, 400],
    ];
    const faltando = [];
    for (const [papel, familia, peso] of papeis) {
      if (!familia) continue;
      const fonteId = importar.garantirFonte(familia, peso);
      base.executar(
        `INSERT INTO cliente_fonte (cliente_id, papel, fonte_id) VALUES (?, ?, ?)
         ON CONFLICT(cliente_id, papel) DO UPDATE SET fonte_id = excluded.fonte_id`,
        id, papel, fonteId,
      );
      const f = base.consultarUm('SELECT entrega, familia, peso FROM fonte WHERE id = ?', fonteId);
      if (f.entrega === 'ausente') faltando.push(`${f.familia} ${f.peso}`);
    }

    miniaturas.limpar();
    base.backup();
    return { id, slug, faltando };
  });
});

/**
 * Cria um modelo novo COPIANDO um existente.
 *
 * É o cadastro de modelo que a tela consegue oferecer com honestidade: o HTML
 * vai igual e só os metadados mudam. Desenhar layout novo pela tela seria outro
 * projeto — e enquanto não existe, copiar e ajustar cor, corpo e limite de
 * caracteres já resolve variação de um modelo que funciona.
 */
/**
 * Modelo de capa criado ou editado pela tela.
 *
 * 🔴 Ele NÃO copia HTML. Copiar era o que existia antes, e o autor encontrou o
 * limite disso em 15/09/2026: "criei o modelo 03 e não consegui personalizar,
 * ficou como uma cópia do modelo 01". Um arquivo novo idêntico só muda com editor
 * de código, e a tela não pode oferecer isso como se fosse criação.
 *
 * O que ele grava é um JSON: nome, quais campos de texto existem, com que limite,
 * e as ESCOLHAS visuais (faixa, alinhamento, posição, caixa alta, logo, card,
 * corpos). O layout vem de tpl-capa-base.html, que é compartilhado — então
 * melhoria no layout chega a todos os modelos feitos pela tela de uma vez.
 */
const ESCOLHAS_PADRAO = {
  faixa: 'destaque',
  alinhamento: 'centro',
  posicao: 'baixo',
  caixaAlta: false,
  logo: true,
  autor: true,
  corpoHeadline: 64,
  corpoDestaque: 164,
};

const CAMPOS_POSSIVEIS = [
  { slot: 'headline', descricao: 'primeira linha, em cima da faixa', max: 34 },
  { slot: 'destaque', descricao: 'a frase da faixa, UMA linha; *palavra* fica em itálico', max: 24, uma_linha: true },
  { slot: 'apoio', descricao: 'linha extra; escolha em cima ou embaixo do destaque', max: 60 },
];

function escreverModelo({ codigo, nome, escolhas, campos, limites, novoModelo }) {
  if (!/^[a-z0-9-]+$/.test(codigo || '')) {
    throw new Error('o código só aceita minúsculas, números e hífen (ex.: tpl-capa-05)');
  }
  if (novoModelo && modelos.porCodigo(codigo)) throw new Error(`já existe um modelo ${codigo}`);
  if (!nome || !nome.trim()) throw new Error('o modelo precisa de um nome');

  const escolhidos = (campos && campos.length ? campos : ['headline', 'destaque']).filter((c) =>
    CAMPOS_POSSIVEIS.some((x) => x.slot === c),
  );
  if (!escolhidos.length) throw new Error('escolha pelo menos um campo de texto');

  const e = { ...ESCOLHAS_PADRAO, ...(escolhas || {}) };

  // Sem o campo de destaque não existe faixa para desenhar.
  if (!escolhidos.includes('destaque')) e.faixa = 'nenhuma';

  const slots = [];
  for (const [i, slot] of escolhidos.entries()) {
    const def = CAMPOS_POSSIVEIS.find((x) => x.slot === slot);
    slots.push({
      slot,
      tipo: 'texto',
      obrigatorio: slot !== 'apoio',
      max_caracteres: Number(limites?.[slot]) || def.max,
      descricao: def.descricao,
      posicao: i,
      ...(def.uma_linha ? { uma_linha: true } : {}),
    });
  }
  // Autor, foto e logo não são escolha de campo: são partes do modelo, ligadas ou
  // desligadas nas escolhas visuais.
  if (e.autor !== false) {
    slots.push({ slot: 'autor_nome', tipo: 'texto', obrigatorio: false, max_caracteres: 26 });
    slots.push({ slot: 'autor_handle', tipo: 'texto', obrigatorio: false, max_caracteres: 24 });
  }
  slots.push({ slot: 'foto', tipo: 'imagem', obrigatorio: false, descricao: 'ocupa a capa inteira' });
  if (e.logo !== false) {
    slots.push({ slot: 'logo', tipo: 'logo', obrigatorio: false, descricao: 'assinatura do cliente, no topo' });
  }

  const meta = {
    codigo,
    base: 'tpl-capa-base',
    versao: 1,
    nome: nome.trim(),
    tipo: 'capa',
    subtipo: 'livre',
    largura: 1080,
    altura: 1920,
    amarracao: 'universal',
    escolhas: e,
    slots,
  };

  const destino = path.join(modelos.PASTA, 'capa', `${codigo}.json`);
  fs.writeFileSync(destino, JSON.stringify(meta, null, 2) + '\n');

  // Modelo que era cópia de HTML e virou configurável deixa o .html órfão para
  // trás; apagar evita a lista mostrar um modelo que ninguém mais renderiza.
  const htmlAntigo = destino.replace(/\.json$/, '.html');
  if (fs.existsSync(htmlAntigo)) fs.unlinkSync(htmlAntigo);

  modelos.sincronizar();
  miniaturas.limpar(codigo);
  return { codigo, escolhas: e, campos: escolhidos };
}

/**
 * Prévia de uma CONFIGURAÇÃO de modelo que ainda não existe.
 *
 * A folha de modelo precisa mostrar o efeito da escolha antes de gravar, e a
 * única prévia que vale é a que passa pelo mesmo montarHtml da arte final — uma
 * maquete desenhada à parte mentiria na primeira divergência.
 */
canal('html-previa-modelo', ({ slug, escolhas, campos }) => {
  const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!cli) throw new Error('cliente não está na base');

  const htmlBase = fs.readFileSync(
    path.join(modelos.PASTA, 'capa', 'tpl-capa-base.html'),
    'utf8',
  );
  const tem = (c) => !campos || !campos.length || campos.includes(c);
  const { html } = render.montarHtml({
    clienteId: cli.id,
    templateHtml: htmlBase,
    largura: 1080,
    altura: 1920,
    escolhas,
    // Sem isto a prévia mostrava o texto estourando e o bloco na posição
    // provisória do CSS: quem escolhia "em cima" via o texto no meio.
    autoAjuste: true,
    valores: {
      headline: tem('headline') ? 'A frase que abre a capa' : '',
      destaque: tem('destaque') ? 'com o *destaque* aqui' : '',
      apoio: tem('apoio') ? 'e a linha de apoio' : '',
      autor_nome: 'Dr. Fulano de Tal',
      autor_handle: '@dr.fulano',
    },
  });
  return { html };
});

/**
 * O que o app aprendeu com as capas deste cliente.
 *
 * Pedido do autor: "conforme as capas daquele cliente for saindo, a interface
 * aprenda com o que foi feito, aprovada e gerada". O alvo do rosto sai medindo as
 * capas já geradas — nas três da Dra. Exemplo ele apareceu em ↔54,3% ↕41,6% com o
 * rosto ocupando 31,8% da capa, com 3% de dispersão. Não é palpite: é a régua
 * dele, lida das imagens que ele aprovou.
 */
canal('aprendizado', (slug) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  return { alvo: aprendizado.alvoDoRosto(c.id), preferencias: aprendizado.preferencias(c.id) };
});

/** O enquadramento que põe o rosto DESTA foto no alvo aprendido do cliente. */
// 🔴 15/10/2026 (relato dele: "a foto vem preenchendo a tela, com um zoom travado, muito próxima"): o
// cálculo era sempre na medida da capa de Reels (1080×1920), também no carrossel (1080×1350) — e o
// rosto aprendido nas capas saía grande demais no card. Agora vale a medida do modelo aberto.
canal('enquadrar-rosto', (slug, arquivo, medidas = {}) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const caminho = fotos.resolverOrigem(c.id, arquivo).caminho;
  if (!caminho) return { ok: false, motivo: 'não há foto escolhida' };
  const largura = Number(medidas?.largura) || 1080;
  const altura = Number(medidas?.altura) || 1920;
  return aprendizado.enquadrarPeloRosto(caminho, aprendizado.alvoDoRosto(c.id), { largura, altura });
});

/**
 * Melhora a foto com IA. CUSTA CRÉDITO — 90 por imagem, medido em 15/09/2026 —
 * então só roda quando pedido, nunca junto de outra coisa.
 */
canal('melhorar-foto', async (slug, arquivo, escala) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) throw new Error('cliente não está na base');
  const caminho = fotos.resolverOrigem(c.id, arquivo).caminho;
  if (!caminho) throw new Error('não há foto escolhida');

  const antes = fotos.medidas(caminho);
  // a chave do ESPAÇO do cliente (26/10/2026): o pessoal gasta da conta pessoal, nunca do espaço principal
  const r = await magnific.melhorar(caminho, { escala: escala || '2x', espaco: require('../core/espacos.js').doCliente(slug) });
  return { ...r, antes, depois: fotos.medidas(r.arquivo) };
});
/**
 * Gerar imagem por IA (26/10/2026, aprovado por ele): o orçamento ANTES (créditos e de qual conta) e, só
 * depois do clique, a geração com a chave do espaço do cliente. O resultado vira a foto da peça na tela.
 */
canal('imagem-orcamento', (slug) => {
  const espaco = require('../core/espacos.js').doCliente(slug);
  const o = magnific.orcamentoDeGerar({ espaco });
  let falta = null;
  try { magnific.chaveDoEspaco(espaco); } catch (e) { falta = e.message; }
  return { ...o, espaco, frase: magnific.fraseDoOrcamento(o), falta };
});
canal('imagem-gerar', async ({ slug, prompt, largura, altura } = {}) => {
  if (!base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug)) throw new Error('cliente não está na base');
  const r = await magnific.gerar(prompt, { espaco: require('../core/espacos.js').doCliente(slug), largura, altura });
  return { ...r, medidas: fotos.medidas(r.arquivo) };
});
// os elementos do layout de UM card (16/10/2026): o estúdio copia uma camada dele para outro card
canal('elementos-do-quadro', ({ codigo, quadro }) => {
  const m = modelos.porCodigo(codigo);
  if (!m) return [];
  return modelos.layoutDoQuadro(m, quadro || { atual: 1, total: 1 }).elementos || [];
});

canal('criar-modelo', (pedido) => escreverModelo({ ...pedido, novoModelo: true }));
canal('editar-modelo', (pedido) => escreverModelo({ ...pedido, novoModelo: false }));

/** O que a tela precisa para desenhar a folha de modelo. */
canal('opcoes-modelo', () => ({ padrao: ESCOLHAS_PADRAO, campos: CAMPOS_POSSIVEIS }));

/**
 * O editor de modelo (Story 3.3): a arte do modelo com conteúdo de exemplo e a identidade de um
 * cliente, os blocos que se movem, se o modelo aceita edição e quantas peças já o usaram.
 * `interativo`: é a prévia viva do estúdio — é ela que recebe o comando "ancora" do texto.
 */
canal('modelo-para-editor', ({ codigo, slug, posicao } = {}) => {
  const m = modelos.porCodigo(codigo);
  if (!m) throw new Error(`modelo ${codigo} não existe`);
  // Carrossel com layout por posição (28/09/2026): o editor mexe numa posição de cada vez.
  // card a card (15/10/2026): Card 1, Card 2 (o miolo), Card 3…; senão capa, miolo, final
  const nSeq = m.tipo === 'carrossel' ? modelos.cardsEmSequencia(m) : 0;
  const posicoesDoModelo = m.tipo !== 'carrossel' ? []
    : nSeq ? [...Array.from({ length: nSeq }, (_, i) => (i === 1 ? 'miolo' : `card-${i + 1}`)).filter((p) => p === 'miolo' || m.posicoes?.[p]), ...(m.posicoes?.['so-texto'] ? ['so-texto'] : [])]
    : ['capa', 'miolo', 'final', 'so-texto'].filter((p) => p === 'miolo' || m.posicoes?.[p]);
  const pos = posicoesDoModelo.includes(posicao) ? posicao : 'miolo';
  // card a card: a aba "Card N" mostra o card N (15/10/2026 — antes toda aba abria o miolo)
  const nDoCard = /^card-(\d+)$/.exec(pos)?.[1];
  const quadroDaPosicao = m.tipo !== 'carrossel' ? null
    : nSeq && nDoCard ? { atual: Number(nDoCard), total: nSeq, soTexto: false }
    : nSeq && pos === 'miolo' ? { atual: 2, total: nSeq, soTexto: false }
    : { atual: pos === 'capa' ? 1 : pos === 'final' ? 3 : 2, total: 3, soTexto: pos === 'so-texto' };
  const doLayout = modelos.layoutDoQuadro(m, quadroDaPosicao || { atual: 1, total: 1 });
  const cli = (slug && base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug))
    || base.consultarUm('SELECT id FROM cliente WHERE ativo = 1 ORDER BY id LIMIT 1');
  if (!cli) throw new Error('cadastre um cliente para ver o modelo com uma identidade');
  const origem = fotos.resolverOrigem(cli.id, 'auto');
  const preparada = fotos.versaoParaRender(origem.caminho);
  const { html } = render.montarHtml({
    clienteId: cli.id,
    criadoPara: m.criado_para, // o dono do modelo do Figma vê igual ao Figma (15/10/2026)
    templateHtml: fs.readFileSync(m.html_path, 'utf8'),
    largura: m.largura,
    altura: m.altura,
    fotoPath: preparada.caminho,
    valores: { ...miniaturas.EXEMPLO, texto: 'O texto do quadro, do jeito que vai sair na arte', assinatura: 'Dr. Fulano de Tal' },
    escolhas: m.escolhas,
    layout: m.layout,
    elementos: doLayout.elementos,
    estilos: doLayout.estilos,
    quadro: quadroDaPosicao,
    interativo: true,
  });
  const json = JSON.parse(fs.readFileSync(path.join(path.dirname(m.html_path), `${codigo}.json`), 'utf8'));
  const usos = base.consultarUm('SELECT COUNT(*) AS n, COUNT(DISTINCT cliente_id) AS c FROM peca WHERE template_id = ?', m.id);
  return {
    html,
    codigo: m.codigo,
    nome: m.nome,
    tipo: m.tipo,
    largura: m.largura,
    altura: m.altura,
    layout: m.layout || {},
    elementos: modelos.elementos(codigo),
    // Epic 004: o que o editor já adicionou, as cores da marca para as amostras, e de quem é a
    // identidade na arte (o redesenho ao vivo da logo e do card usa o mesmo cliente).
    adicionados: doLayout.elementos || [],
    estilos: doLayout.estilos || {},
    // as posições que o editor oferece (Capa | Miolo | Final) e a que está aberta
    posicoes: posicoesDoModelo,
    posicao: pos,
    slug: base.consultarUm('SELECT slug FROM cliente WHERE id = ?', cli.id)?.slug,
    cores: Object.fromEntries(
      base.consultar("SELECT chave, valor FROM marca_token WHERE cliente_id = ? AND grupo = 'cores' ORDER BY chave", cli.id)
        .map((r) => [r.chave, r.valor]),
    ),
    // Todo modelo se edita desde 29/09/2026 ("editar os modelos já prontos sem duplicar"); o
    // original fica guardado e o editor oferece "voltar ao original" enquanto houver edição.
    editavel: true,
    temOriginal: modelos.temOriginal(codigo),
    usos: { pecas: usos.n, clientes: usos.c },
  };
});

/** O CSS do layout, para o editor mostrar a mudança sem remontar a arte (a foto é pesada). */
canal('css-do-layout', (layout) => render.cssDoLayout(layout));

/** Grava o layout e refaz a miniatura: a grade tem que mostrar o modelo como ficou. */
canal('salvar-layout', ({ codigo, layout } = {}) => {
  const m = modelos.salvarLayout(codigo, layout);
  miniaturas.limpar(codigo);
  return { codigo: m.codigo, layout: m.layout };
});

/** Epic 004: o HTML dos elementos adicionados, para o editor redesenhar sem remontar a arte. */
// O contexto (logo e foto em base64) só quando há logo ou card, e guardado por cliente por 1 min:
// o editor redesenha a cada passo do arrasto, e reler e mandar megabytes de imagem a cada passo
// atrasava a medida da arte (achado no teste de alinhar, 26/09/2026).
const contextosGuardados = new Map();
canal('html-dos-elementos', ({ lista, slug, codigo } = {}) => {
  // o dono do modelo do Figma vê as cores e fontes do Figma também no editor (render.fielAoFigma)
  const dono = codigo && slug ? modelos.porCodigo(codigo)?.criado_para : null;
  const doCliente = dono && slug ? base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug) : null;
  if (dono && doCliente && Number(dono) === Number(doCliente.id)) lista = render.fielAoFigma(lista);
  const precisa = (lista || []).some((e) => e?.tipo === 'logo' || e?.tipo === 'card');
  const cli = precisa && slug && base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  let ctx = {};
  if (cli) {
    const g = contextosGuardados.get(cli.id);
    if (g && Date.now() - g.quando < 60 * 1000) ctx = g.ctx;
    else { ctx = render.contextoDosElementos(cli.id); contextosGuardados.set(cli.id, { ctx, quando: Date.now() }); }
  }
  return render.htmlDosElementos(lista, ctx);
});

/** Texto em cima de forma vai para o meio dela (29/09/2026): a mesma regra do salvar. */
canal('prender-textos', ({ lista, largura, altura } = {}) => require('../core/texto-na-forma.js').prender(lista, { largura, altura }));

/** Imagem para o editor (pacote "formas e imagens"): copia para dados/elementos e diz o tamanho. */
canal('guardar-imagem-elemento', (caminho) => {
  const arquivo = require('../core/imagens-de-elemento.js').guardar(caminho);
  const m = fotos.medidas(caminho) || {};
  return { arquivo, largura: m.largura || null, altura: m.altura || null };
});

canal('plataforma', () => process.platform);
canal('este-computador', () => require('../core/lotes.js').computador());
// a fila do lote (Story 9.2a) — sem botão nesta story; o painel (9.2b) chama estes canais
canal('lote-iniciar', (pedido) => loteNoApp.iniciar(pedido || {}));
canal('lote-estado', () => loteNoApp.estado());
canal('lote-cancelar', () => loteNoApp.cancelar());
canal('lote-continuar', (id) => loteNoApp.continuar(id));
canal('lote-descartar', (id) => loteNoApp.descartar(id));
canal('lote-ele-abriu', (tarefa) => loteNoApp.eleAbriu(tarefa));
// o envio das aprovadas (Story 9.4b): no filho, como a fila; a tela sempre avisa a copy (depois da
// conferência final). `lote-enviar-falhas` com `so: [tarefa]` é o "avisar a copy" de uma demanda
canal('lote-enviar', ({ id } = {}) => loteNoApp.enviar({ id }));
canal('lote-enviar-falhas', ({ id, so = null } = {}) => loteNoApp.enviarFalhas({ id, so }));
canal('lote-descartar-envio', (id) => loteNoApp.descartarEnvio(id));

// ── a revisão peça a peça (Story 9.3b): a tela só desenha; aprovar, recusar e gravar é do núcleo
// (`src/core/revisao.js`, o mesmo da CLI). As recusas voltam como DADO ({ recusado, motivo }): a tela diz a frase.
const clientePorSlug = (slug) => require('../core/store/base.js').consultarUm('SELECT nome FROM cliente WHERE slug = ?', slug) || null;
/** O lote para a revisão: a conferência e a decisão (do núcleo), mais o que só o disco sabe. */
function revisaoDoLote(id) {
  const revisao = require('../core/revisao.js');
  const rascunhos = require('../core/rascunhos.js');
  const loteId = id || loteNoApp.estado().lote?.id;
  if (!loteId) throw new Error('nenhum lote para revisar');
  const r = revisao.lista(loteId);
  if (r.recusado) throw new Error(r.motivo);
  const { demandas: _todas, ...lote } = r.lote;
  return {
    lote,
    travado: r.travado,
    demandas: r.demandas.map((d) => {
      const comPeca = revisao.REVISAVEIS.has(d.situacao) || d.situacao === 'precisa';
      const rascunho = comPeca ? rascunhos.ler({ tarefa: d.tarefa }) : null;
      const modelo = d.modelo?.codigo ? modelos.porCodigo(d.modelo.codigo) : null;
      return {
        ...d,
        // a conferência final do envio (9.4b): de quem é e a pasta do dia (o dia vem do nome da tarefa,
        // como no envio — `clickup.dataDoNome`; sem data no nome, o envio usa hoje)
        cliente: rascunho?.slug ? clientePorSlug(rascunho.slug)?.nome || null : null,
        dia: (/^ad:/.test(d.tarefa) ? d.dataPostagem : clickup.dataDoNome(d.nome || '')) || tempo.hoje(),
        // o "a copy mudou" compara com isto (gravado pela preparação no bloco `lote` do rascunho)
        atualizadaEm: rascunho?.origem === 'lote' ? rascunho.lote?.atualizadaEm || null : null,
        slug: rascunho?.slug || null,
        medidas: modelo ? { largura: modelo.largura, altura: modelo.altura, tipo: modelo.tipo || 'capa', nome: modelo.nome } : null,
        // `versao` vai no endereço da imagem: o Refazer regrava o MESMO nome e o navegador mostraria a velha
        pngs: (d.arquivos || []).map((caminho) => {
          const existe = fs.existsSync(caminho);
          return { caminho, existe, versao: existe ? Math.round(fs.statSync(caminho).mtimeMs) : 0 };
        }),
        // o antes × agora (09/11/2026): a versão de antes do último Refazer, a que ainda está no disco
        anterior: (() => {
          const v = (d.revisao?.versoes || []).at(-1);
          if (!v) return null;
          return { em: v.em, modelo: v.modelo, motivo: v.motivo, pngs: v.arquivos.map((caminho) => ({ caminho, existe: fs.existsSync(caminho) })) };
        })(),
      };
    }),
  };
}
canal('lote-revisao', (id) => revisaoDoLote(id));
canal('lote-aprovar', ({ id, tarefa, assimMesmo = false, todasSemErro = false } = {}) => {
  const revisao = require('../core/revisao.js');
  return todasSemErro ? revisao.aprovarTodasSemErro(id) : revisao.aprovar(id, tarefa, { assimMesmo: !!assimMesmo });
});
// o motivo (opcional) fica no histórico do lote (09/11/2026)
canal('lote-desaprovar', ({ id, tarefa, motivo } = {}) => require('../core/revisao.js').desaprovar(id, tarefa, { motivo }));
canal('lote-pular', ({ id, tarefa, motivo } = {}) => require('../core/revisao.js').pular(id, tarefa, { motivo }));
// o Refazer roda no filho, com o motor do Electron (o PNG igual ao do lote) — lote-no-app.js
canal('lote-refazer', (pedido) => loteNoApp.refazer(pedido || {}));
// Ajustar e voltar (AC 8): o estúdio já gerou; aqui só se registra a geração na demanda
canal('lote-ajustado', ({ id, tarefa, pecaId, arquivos, conferencia } = {}) => require('../core/revisao.js').ajustado(id, tarefa, { pecaId, arquivos, conferencia }));
/**
 * "a copy mudou — refazer?" (AC 3): UMA leitura por demanda revisável, uma vez ao abrir a revisão, nunca
 * em laço. Sem rede ou com 429 para na hora e a revisão segue sem o selo (`semRede`). Só lê o ClickUp.
 */
canal('lote-conferir-copy', async ({ id } = {}) => {
  const revisao = require('../core/revisao.js');
  const rascunhos = require('../core/rascunhos.js');
  const r = revisao.lista(id);
  if (r.recusado) throw new Error(r.motivo);
  const mudou = {};
  for (const d of r.demandas) {
    if (!revisao.REVISAVEIS.has(d.situacao)) continue;
    const rascunho = rascunhos.ler({ tarefa: d.tarefa });
    const antes = rascunho?.origem === 'lote' ? rascunho.lote?.atualizadaEm : null;
    if (!antes) continue;
    try {
      const t = await clickup.lerDemanda(d.tarefa, { comentarios: false });
      if (t.atualizadaEm && t.atualizadaEm !== antes) mudou[d.tarefa] = t.atualizadaEm;
    } catch {
      return { mudou, semRede: true };
    }
  }
  return { mudou, semRede: false };
});
// o "hoje" dos filtros prontos do painel (9.2b): o do núcleo (fuso America/Bahia, respeita GERADOR_HOJE),
// nunca o relógio da tela
canal('hoje', () => tempo.hoje());
canal('sincronia-estado', () => sincronia.configuracao());
canal('sincronia-agora', async () => {
  const r = await cicloSync();
  if (r?.erro) throw new Error(r.erro);
  return { ...sincronia.configuracao(), ...r };
});
/** Liga a sincronia neste computador com a chave copiada do outro. */
canal('sincronia-chave', async (chave) => {
  sincronia.configurar({ chave });
  const r = await cicloSync();
  if (r?.erro) throw new Error(r.erro);
  return sincronia.configuracao();
});
canal('sincronia-mostrar-chave', () => sincronia.chaveAtual());
// Google POR ESPAÇO (26/10/2026): sem espaço, o espaço principal (os Ajustes); com espaço, a conta dele (Editar espaços)
canal('google-estado', (espaco) => google.estado(espaco || 'principal'));
/** O login do Google Drive: abre o navegador do sistema e espera a autorização. */
canal('google-entrar', (espaco) => google.entrar({ conta: espaco || 'principal', abrirNavegador: (url) => shell.openExternal(url) }));
canal('google-sair', (espaco) => { google.desconectar(espaco || 'principal'); return google.estado(espaco || 'principal'); });
/** O cliente OAuth pessoal (o dos espaços pessoais): o JSON colado ou o arquivo escolhido. */
canal('google-cliente-pessoal', ({ texto = null, arquivo = null, espaco = null } = {}) => {
  google.definirClientePessoal(arquivo || texto);
  setTimeout(() => void cicloSync(), 500); // vai para o outro computador, como as chaves
  return google.estado(espaco || 'pessoal');
});
/** As chaves das APIs (27/09/2026): a tela só sabe SE existem e de onde vêm — a chave não volta para ela. */
canal('chaves-estado', () => require('../core/ajustes.js').estadoDasChaves());
canal('chave-gravar', ({ id, valor } = {}) => {
  const ajustes = require('../core/ajustes.js');
  ajustes.gravarChave(id, valor);
  setTimeout(() => void cicloSync(), 500); // vai para o outro computador já
  return ajustes.estadoDasChaves();
});

/** Pacote "texto completo": o CSS dos estilos, para o editor mostrar sem remontar a arte. */
canal('css-dos-estilos', (estilos) => {
  const vars = Object.entries(estilos || {}).filter(([slot, e]) => /^[a-z0-9_]+$/.test(slot) && Number(e?.corpo) > 0)
    .map(([slot, e]) => `--corpo-${slot}: ${Math.round(Number(e.corpo))}px;`).join(' ');
  return `${vars ? `:root { ${vars} }\n` : ''}${render.cssDosEstilos(estilos)}`;
});

/** Modelo do zero (pacote "área de trabalho"): tela em branco no formato escolhido. */
// Modelo a partir do Figma (28/09/2026): ler mostra as camadas com o papel sugerido; criar recebe
// os papéis que ele confirmou na tela.
canal('figma-ler', ({ url } = {}) => require('../core/figma-modelo.js').ler(url));
// a trava de fidelidade (24/10/2026): acima do limite o modelo não fica pronto, e a tela mostra o destaque
canal('figma-criar', async ({ url, tipo, nome, papeis, fontes, trocas, cores, estrutura } = {}) => {
  const navegador = require('./motor-electron.js').navegador();
  let r;
  try {
    r = await require('../core/trava-figma.js').importar(url, { tipo, nome, papeis, fontes, trocas, cores, estrutura }, { navegador });
  } finally {
    await navegador.close();
  }
  const d = r.conferencia?.destaque;
  const imagem = d && fs.existsSync(d) ? `data:image/png;base64,${fs.readFileSync(d).toString('base64')}` : null;
  return { ...r, conferencia: { ...r.conferencia, frase: require('../core/trava-figma.js').frase(r.conferencia), imagem } };
});
canal('figma-liberar', (codigo) => require('../core/trava-figma.js').liberar(codigo));
/** As famílias de fonte que o app já tem (para escolher a fonte fixa). */
canal('familias-de-fonte', () => base.consultar('SELECT DISTINCT familia FROM fonte ORDER BY familia').map((f) => f.familia));
/** O @font-face das famílias fixas, para o editor mostrar a fonte escolhida sem reabrir. */
canal('css-das-familias', (familias) => render.fontesEmbutidas(0, { fixas: (familias || []).filter(Boolean) }).css);
/** Baixa uma família do Google Fonts (a fonte fixa escolhida no editor). */
canal('baixar-familia', async (familia) => require('../core/fontes.js').baixarPesos(String(familia || '').trim()));
/** Em que posição do carrossel um quadro cai (capa, miolo, final) — a mesma regra do PNG. */
canal('posicao-do-quadro', ({ codigo, atual, total, soTexto } = {}) => modelos.layoutDoQuadro(modelos.porCodigo(codigo), { atual, total, soTexto }).posicao);
canal('voltar-ao-original', ({ codigo } = {}) => {
  const m = modelos.voltarAoOriginal(codigo);
  miniaturas.limpar(codigo);
  return { codigo: m.codigo, nome: m.nome };
});
// o alcance do modelo (Story 10.3): `todos` ou um espaço — deixa de ser de um cliente só
canal('definir-espaco-modelo', ({ codigo, espaco } = {}) => {
  const m = modelos.definirEspaco(codigo, espaco);
  return { codigo: m.codigo, espaco: m.espaco || null };
});
canal('definir-dono-modelo', ({ codigo, slug } = {}) => {
  const m = modelos.definirDono(codigo, slug || null);
  return { codigo: m.codigo, dono: m.dono || null };
});
canal('renomear-modelo', ({ codigo, nome } = {}) => {
  const m = modelos.renomear(codigo, nome);
  return { codigo: m.codigo, nome: m.nome };
});
canal('criar-do-zero', ({ tipo, nome } = {}) => {
  const m = modelos.criarEmBranco(tipo, nome);
  return { codigo: m.codigo, nome: m.nome };
});

/** Grava o estilo dos textos e refaz a miniatura. */
canal('salvar-estilos', ({ codigo, estilos, posicao } = {}) => {
  const m = modelos.salvarEstilos(codigo, estilos, { posicao });
  miniaturas.limpar(codigo);
  // devolve os da posição salva: com os do miolo, o editor da capa trocava a tela pelos do miolo
  const daPosicao = posicao && posicao !== 'miolo' ? m.posicoes?.[posicao]?.estilos : m.estilos;
  return { codigo: m.codigo, estilos: daPosicao || {} };
});

/** Grava os elementos adicionados (retângulo, degradê…) e refaz a miniatura. */
canal('salvar-elementos', ({ codigo, elementos, posicao } = {}) => {
  const m = modelos.salvarElementos(codigo, elementos, { posicao });
  miniaturas.limpar(codigo);
  const daPosicao = posicao && posicao !== 'miolo' ? m.posicoes?.[posicao]?.elementos : m.elementos;
  return { codigo: m.codigo, elementos: daPosicao || [] };
});

/** Duplica qualquer modelo, inclusive os calibrados (Story 3.2). O painel já pedia este canal. */
canal('duplicar-modelo', ({ codigo, nome, tipo, posicao } = {}) => {
  const copia = modelos.duplicar(codigo, { nome, tipo, posicao });
  return { codigo: copia.codigo, nome: copia.nome, tipo: copia.tipo, avisos: copia.avisos || null };
});

/** Para que tipos a cópia pode ir, e os cards do carrossel (Story 8.31, 19/10/2026 — a CLI tem `modelos --tipos`). */
canal('tipos-para-duplicar', (codigo) => {
  const conv = require('../core/converter-modelo.js');
  const m = modelos.lerDaPasta().find((x) => x.codigo === codigo);
  if (!m) throw new Error(`o modelo ${codigo} não existe`);
  return {
    tipos: conv.tiposPermitidos(m).map((t) => ({ tipo: t, nome: conv.FORMATOS[t]?.nome || t })),
    cards: m.tipo === 'carrossel' ? conv.cardsDoCarrossel(m) : [],
    motivo: conv.motivoSoMesmoTipo(m),
  };
});

/**
 * Um modelo feito pela tela pode ser editado; os dois calibrados no Figma, não.
 * Mexer neles é mexer no desenho de um cliente e existem testes de medida em cima
 * deles — a tela não deve oferecer isso como se fosse um ajuste qualquer.
 */
canal('modelo-editavel', (codigo) => {
  const arquivo = path.join(modelos.PASTA, 'capa', `${codigo}.json`);
  if (!fs.existsSync(arquivo)) return null;
  const meta = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  if (meta.base !== 'tpl-capa-base') return null;
  return {
    codigo: meta.codigo,
    nome: meta.nome,
    escolhas: { ...ESCOLHAS_PADRAO, ...(meta.escolhas || {}) },
    campos: meta.slots.filter((x) => x.tipo === 'texto' && !x.slot.startsWith('autor_')).map((x) => x.slot),
    limites: Object.fromEntries(
      meta.slots.filter((x) => x.tipo === 'texto').map((x) => [x.slot, x.max_caracteres]),
    ),
  };
});

canal('remover-cliente', (slug) => {
  // Desativa em vez de apagar: as peças geradas apontam para ele, e perder o
  // histórico para "limpar a lista" é troca ruim.
  base.executar("UPDATE cliente SET ativo = 0 WHERE slug = ?", slug);
  return true;
});

// GERADOR_LINKS_ABERTOS: os testes de tela anotam o link num arquivo em vez de abrir o navegador dele (9.3b)
canal('abrir-link', (url) => {
  if (process.env.GERADOR_LINKS_ABERTOS) return fs.appendFileSync(process.env.GERADOR_LINKS_ABERTOS, `${url}\n`);
  return shell.openExternal(url);
});
// GERADOR_SEM_FINDER: os testes de tela geram arquivos e não podem abrir janelas do Finder no Mac dele
canal('abrir-arquivo', (arquivo) => (process.env.GERADOR_SEM_FINDER ? null : shell.showItemInFolder(arquivo)));

/**
 * Referências do cliente (15/10/2026, Story 8.12 — o Reference View do LightCraft): as últimas peças
 * dele que existem NESTE computador (o PNG), as que foram para o Drive primeiro, para pôr ao lado
 * da peça de agora e igualar luz, cor e enquadramento. Só PNG que existe.
 */
canal('referencias-do-cliente', ({ slug, excetoTarefa } = {}) => {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) return [];
  const linhas = base.consultar(
    `SELECT id, arquivo_path AS arquivo, gerado_em AS quando, tipo, drive_url IS NOT NULL AS enviada, clickup_task_id AS tarefa
       FROM peca WHERE cliente_id = ? AND (grupo IS NULL OR quadro = 1) ORDER BY drive_url IS NULL, id DESC LIMIT 40`, c.id);
  return linhas.filter((p) => p.arquivo && (!excetoTarefa || p.tarefa !== excetoTarefa) && fs.existsSync(p.arquivo)).slice(0, 12);
});

/**
 * Nitidez e assinatura das fotos de uma pasta (15/10/2026, Story 8.11 — o culling do LightCraft):
 * pela MINIATURA do Drive (~40 KB, link assinado), decodificada pelo nativeImage, em 128 px. Guarda
 * na memória por id: abrir a pasta de novo não baixa de novo.
 */
const analiseDasFotos = new Map();
canal('analisar-fotos', async ({ itens } = {}) => {
  const { nativeImage } = require('electron');
  const culling = require('../core/culling.js');
  // https do Drive; http://127.0.0.1 só quando o teste liga o material falso
  const lista = (itens || []).filter((x) => x?.id && (/^https:\/\//.test(x.miniatura || '') || (process.env.GERADOR_MATERIAL_FALSO && /^http:\/\/127\.0\.0\.1:/.test(x.miniatura || ''))));
  const saida = {};
  let i = 0;
  const um = async () => {
    while (i < lista.length) {
      const x = lista[i++];
      if (analiseDasFotos.has(x.id)) { saida[x.id] = analiseDasFotos.get(x.id); continue; }
      try {
        const r = await fetch(x.miniatura.replace(/=s\d+$/, '=s160'));
        if (!r.ok) continue;
        const img = nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer()));
        if (img.isEmpty()) continue;
        const peq = img.resize({ width: 128 });
        const { width, height } = peq.getSize();
        const a = culling.analisar(peq.toBitmap(), width, height);
        analiseDasFotos.set(x.id, a);
        saida[x.id] = a;
      } catch { /* sem miniatura: a foto fica fora dos grupos */ }
    }
  };
  await Promise.all([um(), um(), um(), um()]);
  return saida;
});

/**
 * PDF para aprovação (15/10/2026, Story 8.10 — o contact sheet do LightCraft): os PNGs que acabaram
 * de ser gerados, um por página, no tamanho da arte, num PDF só ao lado deles — para mandar ao
 * cliente ou ao líder aprovar o carrossel inteiro de uma vez. Só lê PNG da pasta de saída.
 */
canal('pdf-aprovacao', async ({ arquivos, largura, altura, nome }) => {
  const lista = (arquivos || []).filter((a) => typeof a === 'string' && /\.png$/i.test(a) && fs.existsSync(a));
  if (!lista.length) throw new Error('não há PNG gerado para montar o PDF');
  const L = Math.max(100, Number(largura) || 1080);
  const A = Math.max(100, Number(altura) || 1350);
  const paginas = lista.map((a) => `<div class="p"><img src="data:image/png;base64,${fs.readFileSync(a).toString('base64')}"></div>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${L}px ${A}px; margin: 0 } html, body { margin: 0; padding: 0; background: #fff } .p { width: ${L}px; height: ${A}px; page-break-after: always; overflow: hidden } .p:last-child { page-break-after: auto } img { width: 100%; height: 100%; display: block; object-fit: cover }</style></head><body>${paginas}</body></html>`;
  const tmp = path.join(require('node:os').tmpdir(), `aprovacao-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html);
  const w = new BrowserWindow({ show: false, width: 800, height: 1000, webPreferences: { offscreen: true } });
  try {
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { marginType: 'none' } });
    const limpo = String(nome || 'aprovacao').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'aprovacao';
    const saida = path.join(path.dirname(lista[0]), `${limpo} - para aprovar.pdf`);
    fs.writeFileSync(saida, pdf);
    return { arquivo: saida, paginas: lista.length, bytes: pdf.length };
  } finally {
    w.destroy();
    fs.rmSync(tmp, { force: true });
  }
});
// Abrir é diferente de revelar na pasta: para ver a capa gerada, o que se quer é
// a imagem na tela, não a pasta dela.
canal('abrir-no-sistema', (arquivo) => shell.openPath(arquivo));
