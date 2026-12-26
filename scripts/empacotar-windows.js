#!/usr/bin/env node
'use strict';

/**
 * O Biel para o PC com Windows (Epic 005, 26/09/2026), montado aqui no Mac — o mesmo
 * empacotador do loja, escrito à mão, zero dependência.
 *
 *   npm run empacotar:windows     → ~/Desktop/Biel-Windows.zip  (e publica a versão)
 *   node scripts/empacotar-windows.js --so-publicar → só publica (precisa de um servidor de sincronia seu)
 *
 * O zip só precisa ser refeito se o Electron mudar de versão.
 *
 *  1. baixa o Electron oficial para Windows, na MESMA versão do `node_modules`, e confere o
 *     sha256 contra a lista que o próprio Electron publica na release
 *  2. põe o código em `resources/app` (só o que o git conhece — ver `versoes.rastreados`),
 *     com a porta de entrada que escolhe a versão baixada, e o cliente OAuth do Google (o
 *     de quem empacota: fica no pacote, nunca no git)
 *  3. renomeia `electron.exe` para `Biel.exe`
 *  4. gera o `icone.ico` (os atalhos usam)
 *  5. zipa, com um LEIA-ME de como instalar
 *
 * Sem node_modules: o app usa o motor de PNG do próprio Electron; o Playwright é só da CLI.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const versoes = require(path.join(RAIZ, 'src', 'core', 'versoes'));
const NOME = 'Biel';
const SO_PUBLICAR = process.argv.includes('--so-publicar');
const VERSAO_ELECTRON = require(path.join(RAIZ, 'node_modules', 'electron', 'package.json')).version;
const ARQ = `electron-v${VERSAO_ELECTRON}-win32-x64.zip`;
const RELEASE = `https://github.com/electron/electron/releases/download/v${VERSAO_ELECTRON}`;
const CACHE = path.join(os.homedir(), 'Library', 'Caches', 'Biel');
const SAIDA = path.join(os.homedir(), 'Desktop', `${NOME}-Windows.zip`);

let git = '';
try {
  git = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim();
} catch {
  // sem git, a versão fica só com data e hora
}
const MARCA = versoes.carimbo(git, Number(VERSAO_ELECTRON.split('.')[0]));
// o número da release do GitHub ("Biel versão 1.1"), quando um script de lançamento seu passa o número
if (process.env.GERADOR_NUMERO_VERSAO) MARCA.numero = process.env.GERADOR_NUMERO_VERSAO;

function publicar() {
  return versoes
    .publicar(RAIZ, MARCA)
    .then((m) => console.log(`  ✓ versão ${m.versao} publicada (${Math.round(m.bytes / 1024)} KB) — o PC pega ao abrir\n`))
    .catch((erro) => {
      console.log(`  ⚠ não publiquei a versão: ${erro.message}\n`);
      process.exitCode = 1;
    });
}
if (SO_PUBLICAR) {
  publicar();
  return;
}

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// ── 1. o Electron do Windows ───────────────────────────────────────────────────────────

fs.mkdirSync(CACHE, { recursive: true });
const zipElectron = path.join(CACHE, ARQ);
const somas = path.join(CACHE, `SHASUMS256-${VERSAO_ELECTRON}.txt`);
if (!fs.existsSync(somas)) execFileSync('curl', ['-sSLf', '-o', somas, `${RELEASE}/SHASUMS256.txt`]);
const esperado = (fs.readFileSync(somas, 'utf8').split('\n').find((l) => l.endsWith(` *${ARQ}`) || l.endsWith(` ${ARQ}`)) || '').split(' ')[0];
if (!esperado) throw new Error(`a lista de sha256 da release não tem ${ARQ}`);
if (!fs.existsSync(zipElectron) || sha256(zipElectron) !== esperado) {
  console.log(`  baixando o Electron ${VERSAO_ELECTRON} para Windows (~110 MB, só na primeira vez)…`);
  execFileSync('curl', ['-sSLf', '-o', zipElectron, `${RELEASE}/${ARQ}`], { stdio: 'inherit' });
  if (sha256(zipElectron) !== esperado) {
    fs.rmSync(zipElectron, { force: true });
    throw new Error('o Electron baixado não confere com o sha256 da release — apaguei e parei');
  }
}

const oficina = fs.mkdtempSync(path.join(os.tmpdir(), 'biel-win-'));
const alvo = path.join(oficina, NOME);
execFileSync('ditto', ['-x', '-k', zipElectron, alvo]);

// ── 2. o código ────────────────────────────────────────────────────────────────────────

const recursos = path.join(alvo, 'resources');
fs.rmSync(path.join(recursos, 'default_app.asar'), { force: true });
const destinoApp = path.join(recursos, 'app');
// Os mesmos arquivos da atualização sozinha: sem a lixeira nem modelo que não está no git.
const { gz } = versoes.montarPacote(RAIZ, MARCA);
for (const [rel, b64] of Object.entries(JSON.parse(require('node:zlib').gunzipSync(gz)).arquivos)) {
  const f = path.join(destinoApp, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
}
// O cliente OAuth do Google (tipo "App para computador" — nesse tipo o segredo não é segredo,
// o Google diz isso na documentação): sem ele o botão "Conectar ao Google Drive" fica apagado.
const clienteGoogle = [process.env.GERADOR_GOOGLE_CLIENTE, path.join(os.homedir(), '.config', 'gws', 'client_secret.json')].find((f) => f && fs.existsSync(f));
if (clienteGoogle) fs.copyFileSync(clienteGoogle, path.join(destinoApp, 'google-cliente.json'));
else console.log('  ⚠ sem ~/.config/gws/client_secret.json: o PC não vai conseguir conectar o Google Drive');
const dentro = JSON.parse(fs.readFileSync(path.join(destinoApp, 'package.json'), 'utf8'));
dentro.main = 'src/ui/inicio.js';
delete dentro.devDependencies;
delete dentro.dependencies;
delete dentro.scripts;
fs.writeFileSync(path.join(destinoApp, 'package.json'), `${JSON.stringify(dentro, null, 2)}\n`);

fs.writeFileSync(path.join(destinoApp, 'versao.json'), `${JSON.stringify(MARCA)}\n`);

// ── 3. o executável ────────────────────────────────────────────────────────────────────

fs.renameSync(path.join(alvo, 'electron.exe'), path.join(alvo, `${NOME}.exe`));

// ── 4. o ícone dos atalhos ─────────────────────────────────────────────────────────────

/**
 * ICO com um PNG de 256 px dentro — o formato aceita PNG direto desde o Windows Vista, então
 * não precisa converter para bitmap de ícone. Cabeçalho de 6 bytes, uma entrada de 16, o PNG.
 */
const png256 = path.join(oficina, 'icone-256.png');
execFileSync('sips', ['-z', '256', '256', path.join(RAIZ, 'assets', 'icone.png'), '--out', png256], { stdio: 'ignore' });
const png = fs.readFileSync(png256);
const cab = Buffer.alloc(22);
cab.writeUInt16LE(0, 0);
cab.writeUInt16LE(1, 2); // tipo: ícone
cab.writeUInt16LE(1, 4); // uma imagem
cab.writeUInt8(0, 6); // 0 = 256 px
cab.writeUInt8(0, 7);
cab.writeUInt8(0, 8);
cab.writeUInt8(0, 9);
cab.writeUInt16LE(1, 10);
cab.writeUInt16LE(32, 12);
cab.writeUInt32LE(png.length, 14);
cab.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(destinoApp, 'assets', 'icone.ico'), Buffer.concat([cab, png]));

// ── 5. o zip ───────────────────────────────────────────────────────────────────────────

fs.writeFileSync(
  path.join(alvo, 'LEIA-ME.txt'),
  [
    'Biel - Gerador de Artes, no Windows',
    '',
    '1. Extraia esta pasta para C:\\Users\\<você>\\AppData\\Local\\Programs\\Biel',
    '   (ou qualquer lugar fixo — não rode de dentro do zip).',
    '2. Abra o Biel.exe. Se o Windows avisar "o Windows protegeu o computador",',
    '   clique em "Mais informações" e depois em "Executar assim mesmo" (o app não tem',
    '   certificado pago; é o seu próprio app).',
    '3. Na primeira abertura ele cria os atalhos na Área de Trabalho e no menu Iniciar.',
    '4. ⚙ Ajustes → cole a chave que o Mac copia → Ligar.',
    '   (no Mac: ⚙ Ajustes → "Copiar a chave"). Na primeira vez ele traz clientes, fontes,',
    '   fotos, modelos e artes — pode levar alguns minutos.',
    '5. ⚙ Ajustes → "Conectar ao Google Drive" (uma vez neste computador).',
    '',
    'No PC não há o enquadramento automático pelo rosto (é do Mac).',
    'Daí em diante o app se atualiza sozinho: quando chegar uma versão nova, ele avisa',
    'e ela vale na próxima vez que você abrir.',
    '',
    'Versão nova pelo GitHub (Releases do repositório): feche o app, baixe o zip da release',
    'e substitua esta pasta pela de dentro dele. Os dados ficam no AppData: nada se perde.',
    '',
  ].join('\r\n'),
);

fs.rmSync(SAIDA, { force: true });
execFileSync('zip', ['-r', '-q', '-X', SAIDA, NOME], { cwd: oficina });
fs.rmSync(oficina, { recursive: true, force: true });

const mb = Math.round(fs.statSync(SAIDA).size / 1024 / 1024);
console.log(`\n  ✓ ${SAIDA.replace(os.homedir(), '~')} · ${mb} MB · versão ${MARCA.versao}`);
console.log('    leve para o PC (pen drive, Drive, WhatsApp Web) e siga o LEIA-ME de dentro\n');

// com um servidor de sincronia seu, a mesma versão sobe para ele (o PC não "atualiza" para o que já tem);
// sem servidor, o zip basta e o comando termina sem erro
if (require(path.join(RAIZ, 'src', 'core', 'sincronia.js')).configuracao().ligada) publicar();
else console.log('  (sem servidor de sincronia: nada a publicar — o zip basta)\n');
