#!/usr/bin/env node
'use strict';

/**
 * O Biel — Gerador de Artes como aplicativo de verdade (26/09/2026).
 *
 *   npm run empacotar        → ~/Applications/Biel.app
 *
 * Pedido dele: "renomear a aba dele quando abre o app para Biel — ele fica Electron". Aberto
 * pela pasta, o macOS mostra o nome do binário (Electron) no Dock, no menu e no Cmd+Tab; com o
 * pacote, é "Biel", com o ícone dele (o do app de design com as cores opostas).
 *
 * Copiado do empacotador do app de design (que já pagou as armadilhas do iCloud, dos atributos
 * e da assinatura), com UMA diferença de propósito: o pacote é FINO. Dentro dele vai o Electron e
 * um boot.js que carrega o código DA PASTA DO PROJETO. O gerador guarda dados, modelos e artes
 * dentro da pasta (dados/, templates/, saida/) — copiado para dentro do .app, cada caminho
 * apontaria para o pacote. Assim tudo continua onde está, e cada melhoria no código vale na
 * próxima abertura, sem reempacotar. Reempacotar só quando o Electron mudar de versão.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const pacote = require(path.join(RAIZ, 'package.json'));

const NOME = 'Biel';
const BINARIO = 'Biel';
const ID = 'app.biel.gerador';

if (process.platform !== 'darwin') {
  console.error('  este empacotador é do macOS.');
  process.exit(2);
}
const origem = path.join(RAIZ, 'node_modules', 'electron', 'dist', 'Electron.app');
if (!fs.existsSync(origem)) {
  console.error('  não achei o Electron em node_modules. Rode `npm install` antes.');
  process.exit(3);
}

// Montado fora de qualquer pasta sincronizada: ver o empacotador do app de design.
const oficina = fs.mkdtempSync(path.join(os.tmpdir(), 'biel-pacote-'));
const alvo = path.join(oficina, `${NOME}.app`);
const destinoFinal = path.join(os.homedir(), 'Applications', `${NOME}.app`);

// Aberto, ele continuaria com o pacote antigo: fecha antes e reabre no fim (cada ação grava na hora).
const estavaAberto = (() => {
  try {
    return execFileSync('pgrep', ['-f', `MacOS/${BINARIO}`], { encoding: 'utf8' }).trim().length > 0;
  } catch {
    return false;
  }
})();
if (estavaAberto) {
  try {
    execFileSync('osascript', ['-e', `tell application "${NOME}" to quit`], { stdio: 'ignore' });
  } catch { /* já fechou */ }
}

const copiar = (de, para) => execFileSync('ditto', ['--noextattr', '--noacl', de, para]);
copiar(origem, alvo);

const conteudo = path.join(alvo, 'Contents');
const recursos = path.join(conteudo, 'Resources');

// ── o código: só o boot, que carrega o da pasta do projeto ─────────────────────────────

const destinoApp = path.join(recursos, 'app');
fs.rmSync(path.join(recursos, 'default_app.asar'), { force: true });
fs.mkdirSync(destinoApp, { recursive: true });
fs.writeFileSync(path.join(destinoApp, 'package.json'), `${JSON.stringify({
  name: pacote.name,
  productName: NOME,
  version: pacote.version,
  main: 'boot.js',
  // Onde mora o gerador. GERADOR_RAIZ troca (teste, ou a pasta mudar de lugar sem reempacotar).
  raizProjeto: RAIZ,
}, null, 2)}\n`);
fs.writeFileSync(path.join(destinoApp, 'boot.js'), `'use strict';
// Gerado por scripts/empacotar.js: o Biel roda o código da pasta do projeto (dados, modelos e
// artes moram lá). Se a pasta sumiu, diz onde procurou em vez de abrir uma janela cinza.
const fs = require('node:fs');
const path = require('node:path');
const raiz = process.env.GERADOR_RAIZ || require('./package.json').raizProjeto;
const main = path.join(raiz, 'src', 'ui', 'main.js');
if (!fs.existsSync(main)) {
  const { app, dialog } = require('electron');
  app.whenReady().then(() => {
    dialog.showErrorBox('Biel', 'Não achei o gerador em ' + raiz + '. Se a pasta mudou de lugar, rode npm run empacotar de novo na pasta nova.');
    app.quit();
  });
} else {
  process.chdir(raiz);
  require(main);
}
`);

// ── ícone ──────────────────────────────────────────────────────────────────────────────

const icone = path.join(RAIZ, 'assets', 'icone.icns');
if (fs.existsSync(icone)) {
  fs.copyFileSync(icone, path.join(recursos, 'icone.icns'));
  fs.rmSync(path.join(recursos, 'electron.icns'), { force: true });
} else {
  console.log('  (sem assets/icone.icns — rode `npm run icone` para o app ter ícone próprio)');
}

// ── Info.plist ─────────────────────────────────────────────────────────────────────────

/**
 * O `defaults` do próprio macOS edita o plist.
 *
 * Reescrever XML na unha funcionaria, e quebraria na primeira chave que o Electron mudar de
 * formato. `defaults` é a ferramenta que o sistema usa para isso, e já está na máquina.
 */
const plist = path.join(conteudo, 'Info.plist');
const definir = (chave, valor) =>
  execFileSync('defaults', ['write', plist, chave, '-string', valor], { stdio: 'ignore' });

definir('CFBundleName', NOME);
definir('CFBundleDisplayName', NOME);
definir('CFBundleExecutable', BINARIO);
definir('CFBundleIdentifier', ID);
definir('CFBundleShortVersionString', pacote.version);
definir('CFBundleVersion', pacote.version);
if (fs.existsSync(icone)) definir('CFBundleIconFile', 'icone');

// `defaults` grava o plist em binário; o bundle aceita, mas o texto é o que se lê num diff.
execFileSync('plutil', ['-convert', 'xml1', plist]);

// ── o binário ──────────────────────────────────────────────────────────────────────────

// Sem isto o app aparece como "Electron" no Monitor de Atividade e no Force Quit.
const macos = path.join(conteudo, 'MacOS');
fs.renameSync(path.join(macos, 'Electron'), path.join(macos, BINARIO));

// ── assinatura ─────────────────────────────────────────────────────────────────────────

/**
 * Assinatura ad-hoc: sem certificado, só para o macOS abrir sem reclamar.
 *
 * Um app copiado de outro e modificado fica com a assinatura da Apple quebrada, e aí o
 * sistema recusa abrir. `--sign -` assina com a identidade nula, que vale na própria
 * máquina. Distribuir para outra pessoa exigiria certificado de desenvolvedor pago — e não
 * é o caso: este app é dele, roda na máquina dele.
 */
try {
  /**
   * De dentro para fora, e sem `--deep`.
   *
   * `--deep` parece resolver tudo de uma vez e não resolve: ele assina o pacote de fora
   * enquanto os helpers dentro de Frameworks ainda carregam a assinatura da Apple, que
   * deixou de valer quando o Info.plist mudou. O resultado passa no `codesign` e falha no
   * `--verify` com "code has no resources but signature indicates they must be present".
   *
   * A ordem certa é a de baixo: cada helper e cada framework primeiro, o pacote por último.
   */
  const frameworks = path.join(conteudo, 'Frameworks');
  if (fs.existsSync(frameworks)) {
    for (const nome of fs.readdirSync(frameworks)) {
      if (!nome.endsWith('.app') && !nome.endsWith('.framework')) continue;
      const dentroDe = path.join(frameworks, nome);
      try {
        execFileSync('xattr', ['-c', dentroDe], { stdio: 'ignore' });
      } catch {
        // atributo que o sistema recusa apagar não impede a assinatura do helper
      }
      execFileSync('codesign', ['--force', '--sign', '-', dentroDe], { stdio: 'pipe' });
    }
  }

  execFileSync('xattr', ['-cr', alvo], { stdio: 'ignore' });
  execFileSync('codesign', ['--force', '--sign', '-', alvo], { stdio: 'pipe' });
  execFileSync('codesign', ['--verify', '--strict', alvo], { stdio: 'pipe' });
  console.log('  ✓ assinado e verificado');
} catch (erro) {
  const motivo = String(erro.stderr || erro.message)
    .split('\n')
    .filter((l) => l.trim() && !l.includes('replacing existing signature'))
    .pop();
  console.log(`  ⚠ não assinou: ${(motivo || '').trim()}`);
  console.log('    o app abre assim mesmo; se o macOS reclamar, botão direito → Abrir');
  console.log('    na primeira abertura, clique com o botão direito → Abrir');
}

// ── instalar ───────────────────────────────────────────────────────────────────────────

fs.mkdirSync(path.dirname(destinoFinal), { recursive: true });
fs.rmSync(destinoFinal, { recursive: true, force: true });
copiar(alvo, destinoFinal);
fs.rmSync(oficina, { recursive: true, force: true });

const tamanho = execFileSync('du', ['-sh', destinoFinal], { encoding: 'utf8' }).split('\t')[0];
console.log(`\n  ✓ ${destinoFinal.replace(os.homedir(), '~')} · ${tamanho}`);

if (estavaAberto) {
  try {
    execFileSync('open', ['-a', destinoFinal]);
    console.log('    ✓ reaberto já com as mudanças (ele estava aberto na versão anterior)');
  } catch {
    console.log('    ⚠ não consegui reabrir: abra pelo Launchpad');
  }
}
console.log('    abra pelo Launchpad ou pelo Spotlight — procure "Biel"\n');
