'use strict';

/**
 * O recorte de fundo com o BiRefNet (29/09/2026). Relato dele: "alguns estão saindo bons e outros
 * deixam a imagem preta misturada ao fundo" — o ISNet (da @imgly) confunde roupa e cabelo escuros
 * com fundo escuro. Pesquisa do mesmo dia: o BiRefNet é o melhor
 * de licença livre (MIT); o RMBG-2.0 é só para uso não comercial. Conferido nas fotos da Dra.
 * Exemplo (blusa preta sobre fundo preto, fios de cabelo) e do Dr. Exemplo Cinco (o colega de trás
 * fica de fora): a máscara sai limpa onde a do ISNet misturava.
 *
 * Por que no processo principal e não na tela: no navegador ele não coube — o WASM estoura a
 * memória com o modelo de 224 MB e o WebGPU dá erro de validação (o fp16 "corrigido" para WebGPU
 * roda, mas devolve máscara errada). O motor nativo (onnxruntime-node) roda na CPU em ~10 s por
 * foto no M4. O fp16 dá a mesma máscara, mas leva ~18 s na CPU: fica o fp32.
 *
 * O PC não tem node_modules (o pacote é só o código do git), então o motor vem como o modelo: é
 * baixado UMA vez para a pasta de dados, do registro do npm, conferido pelo sha512 que o próprio
 * registro publica, e só as peças da máquina (sistema + processador) saem do pacote.
 *
 * E roda num Node À PARTE, também baixado uma vez (o oficial, conferido pelo sha256 da
 * nodejs.org): dentro do Electron o motor nativo derruba o app (SIGTRAP) — o V8 do Electron
 * proíbe o buffer externo em que ele devolve a saída. Testado no 1.22 e no 1.30, com e sem saída
 * pré-alocada. O processo à parte (birefnet-trabalhador.js) lê os pixels de arquivo e grava a
 * máscara em arquivo.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const VERSAO_ORT = '1.22.0';
// Revisão fixa: o arquivo do modelo não muda por baixo do sha256.
const MODELO = {
  url: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model.onnx',
  sha256: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333',
  tamanho: 224005088,
};
const PACOTES = [
  {
    nome: 'onnxruntime-common',
    url: `https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-${VERSAO_ORT}.tgz`,
    sha512: 'vcuaNWgtF2dGQu/EP5P8UI5rEPEYqXG2sPPe5j9lg2TY/biJF8eWklTMwlDO08iuXq48xJo0awqIpK5mPG+IxA==',
    tamanho: 65121,
  },
  {
    nome: 'onnxruntime-node',
    url: `https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-${VERSAO_ORT}.tgz`,
    sha512: 'QaAqr7PFekrmEsmu1rpw7OxJYyG+iACjNHoNtQIVt9Oh7st8WDPIIUe6KhF9l35HVJTJd9CV1rePoPmKhSV26g==',
    tamanho: 93267589,
  },
];
// O Node que roda o motor, por máquina. O do PC é o node.exe solto; o do Mac vem no .tar.gz.
const VERSAO_NODE = '24.21.0';
const NODES = {
  'win32-x64': { arquivo: 'win-x64/node.exe', sha256: 'ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32', tamanho: 93580104 },
  'win32-arm64': { arquivo: 'win-arm64/node.exe', sha256: 'dff59da18b6ffe1bf1ca99e1d2af4906080c481740619f5b5098c0fca28bd9b7', tamanho: 0 },
  'darwin-arm64': { arquivo: `node-v${VERSAO_NODE}-darwin-arm64.tar.gz`, dentro: `node-v${VERSAO_NODE}-darwin-arm64/bin/node`, sha256: 'bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057', tamanho: 52909993 },
  'darwin-x64': { arquivo: `node-v${VERSAO_NODE}-darwin-x64.tar.gz`, dentro: `node-v${VERSAO_NODE}-darwin-x64/bin/node`, sha256: '1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097', tamanho: 54203979 },
};
const urlDoNode = (n) => `https://nodejs.org/dist/v${VERSAO_NODE}/${n.arquivo}`;
const LADO = 1024; // o BiRefNet foi treinado em 1024×1024
const MEDIA = [0.485, 0.456, 0.406];
const DESVIO = [0.229, 0.224, 0.225];

const pasta = () => require('./pastas.js').dados('remover-fundo', `birefnet-ort-${VERSAO_ORT}`);
const arquivoModelo = () => path.join(pasta(), 'model.onnx');
const arquivoNode = (plataforma = process.platform) => path.join(pasta(), 'node', plataforma === 'win32' ? 'node.exe' : 'node');
const pastaPacote = (nome) => path.join(pasta(), 'node_modules', nome);
// o "pronto" é o último a ser gravado: só existe com o modelo e os dois pacotes inteiros
const marcaPronto = () => path.join(pasta(), 'pronto.json');

function nodeDaMaquina(plataforma = process.platform, arquitetura = process.arch) {
  const n = NODES[`${plataforma}-${arquitetura}`];
  if (!n) throw new Error(`o recorte novo não tem motor para ${plataforma}-${arquitetura}`);
  return n;
}

function estado({ plataforma, arquitetura } = {}) {
  let totalBytes = MODELO.tamanho + PACOTES.reduce((s, p) => s + p.tamanho, 0);
  try { totalBytes += nodeDaMaquina(plataforma, arquitetura).tamanho; } catch { /* máquina sem motor: o baixar avisa */ }
  return { pronto: fs.existsSync(marcaPronto()), pasta: pasta(), totalBytes };
}

/**
 * Do pacote do npm (tar), o que este computador usa: o JS e o binário do SEU sistema. O pacote
 * traz Linux, Mac e Windows (93 MB); gravar só o daqui economiza ~150 MB na pasta de dados.
 */
function entradaServe(nome, { plataforma = process.platform, arquitetura = process.arch } = {}) {
  if (!nome.startsWith('package/')) return false;
  const resto = nome.slice('package/'.length);
  if (resto === 'package.json' || resto.startsWith('dist/')) return true;
  return resto.startsWith(`bin/napi-v6/${plataforma}/${arquitetura}/`);
}

/** Lê um .tgz (tar ustar) e devolve os arquivos que `filtro(nome)` aceita: [{ nome, dados }]. */
function lerTgz(buf, filtro = () => true) {
  const tar = zlib.gunzipSync(buf);
  const saida = [];
  let pos = 0;
  let nomeLongo = null;
  while (pos + 512 <= tar.length) {
    const cab = tar.subarray(pos, pos + 512);
    if (cab.every((b) => b === 0)) break; // fim do arquivo: blocos zerados
    const texto = (a, b) => cab.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    const tamanho = parseInt(texto(124, 136).trim() || '0', 8);
    const tipo = String.fromCharCode(cab[156] || 48);
    const prefixo = texto(345, 500);
    let nome = nomeLongo || (prefixo ? `${prefixo}/${texto(0, 100)}` : texto(0, 100));
    nomeLongo = null;
    const dados = tar.subarray(pos + 512, pos + 512 + tamanho);
    if (tipo === 'L') nomeLongo = dados.toString('utf8').replace(/\0.*$/s, ''); // nome GNU comprido
    else if ((tipo === '0' || tipo === '\0') && filtro(nome)) saida.push({ nome, dados: Buffer.from(dados) });
    pos += 512 + Math.ceil(tamanho / 512) * 512;
  }
  return saida;
}

/** Nome de dentro do tar que tenta sair da pasta ("../") não é gravado. */
function destinoSeguro(raiz, relativo) {
  const alvo = path.resolve(raiz, relativo);
  if (alvo !== raiz && !alvo.startsWith(raiz + path.sep)) throw new Error(`caminho estranho no pacote: ${relativo}`);
  return alvo;
}

/**
 * Baixa para um temporário, conferindo o hash enquanto chega, e só renomeia se bater. `aoAndar`
 * recebe os bytes desta peça, para a tela mostrar o andamento de ~320 MB.
 */
async function baixarConferido({ url, algoritmo, esperado, codificacao = 'hex' }, destino, { buscar, aoAndar }) {
  const r = await buscar(url);
  if (!r.ok) throw new Error(`o servidor respondeu ${r.status} para ${url.split('/').pop()}`);
  const hash = crypto.createHash(algoritmo);
  const tmp = `${destino}.baixando`;
  const f = fs.openSync(tmp, 'w');
  try {
    let bytes = 0;
    for await (const pedaco of r.body) {
      const b = Buffer.from(pedaco);
      hash.update(b);
      fs.writeSync(f, b);
      bytes += b.length;
      if (aoAndar) aoAndar(bytes);
    }
  } finally {
    fs.closeSync(f);
  }
  if (hash.digest(codificacao) !== esperado) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`${path.basename(destino)} chegou corrompido — tente de novo`);
  }
  fs.renameSync(tmp, destino);
}

async function baixar({ aoAndar, fetch: buscar = globalThis.fetch, plataforma, arquitetura } = {}) {
  if (estado().pronto) return estado();
  const dir = pasta();
  fs.mkdirSync(dir, { recursive: true });
  const total = estado({ plataforma, arquitetura }).totalBytes;
  const nodeInfo = nodeDaMaquina(plataforma, arquitetura);
  let feitos = 0;
  const andar = (base) => (b) => aoAndar && aoAndar({ bytes: base + b, total });

  for (const p of PACOTES) {
    const tgz = path.join(dir, `${p.nome}.tgz`);
    await baixarConferido({ url: p.url, algoritmo: 'sha512', esperado: p.sha512, codificacao: 'base64' }, tgz, { buscar, aoAndar: andar(feitos) });
    const raiz = pastaPacote(p.nome);
    fs.rmSync(raiz, { recursive: true, force: true });
    for (const e of lerTgz(fs.readFileSync(tgz), (n) => entradaServe(n, { plataforma, arquitetura }))) {
      const alvo = destinoSeguro(raiz, e.nome.slice('package/'.length));
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      fs.writeFileSync(alvo, e.dados);
    }
    fs.rmSync(tgz, { force: true });
    feitos += p.tamanho;
  }
  const exe = arquivoNode(plataforma);
  if (!fs.existsSync(exe)) {
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    const baixado = nodeInfo.dentro ? path.join(dir, 'node.tar.gz') : exe;
    await baixarConferido({ url: urlDoNode(nodeInfo), algoritmo: 'sha256', esperado: nodeInfo.sha256 }, baixado, { buscar, aoAndar: andar(feitos) });
    if (nodeInfo.dentro) {
      const [bin] = lerTgz(fs.readFileSync(baixado), (n) => n === nodeInfo.dentro);
      if (!bin) throw new Error('o pacote do Node veio sem o executável');
      fs.writeFileSync(exe, bin.dados);
      fs.rmSync(baixado, { force: true });
    }
    fs.chmodSync(exe, 0o755);
  }
  feitos += nodeInfo.tamanho;
  if (!fs.existsSync(arquivoModelo())) {
    await baixarConferido({ url: MODELO.url, algoritmo: 'sha256', esperado: MODELO.sha256 }, arquivoModelo(), { buscar, aoAndar: andar(feitos) });
  }
  fs.writeFileSync(marcaPronto(), JSON.stringify({ ort: VERSAO_ORT, modelo: MODELO.sha256, em: new Date().toISOString() }));
  return estado();
}

/**
 * A entrada do modelo a partir dos pixels RGBA de 1024×1024 (a tela redimensiona — é ela que
 * respeita a rotação do celular): canais separados e normalizados pela média do ImageNet.
 */
function tensorDosPixels(rgba) {
  const n = LADO * LADO;
  if (rgba.length !== n * 4) throw new Error(`a imagem precisa ter ${LADO}×${LADO}`);
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) t[k * n + i] = (rgba[i * 4 + k] / 255 - MEDIA[k]) / DESVIO[k];
  }
  return t;
}

/** A saída do modelo é logit: a máscara (0–255) é a sigmoide dele. */
function mascaraDaSaida(logits) {
  const m = new Uint8ClampedArray(logits.length);
  for (let i = 0; i < logits.length; i++) m[i] = Math.round(255 / (1 + Math.exp(-logits[i])));
  return m;
}

/**
 * Pixels RGBA 1024×1024 de várias fotos → uma máscara 1024×1024 (um byte por pixel) de cada.
 * Um processo só para o lote: o modelo carrega uma vez ("remover de todas").
 * `deps` existe para o teste (um motor de mentira no lugar do onnxruntime).
 */
/**
 * Um recorte por vez (30/09/2026). Ele recebeu o aviso do Mac de que o Biel estava usando
 * 11 GB: cada processo do recorte usa de 3 a 6 GB enquanto roda (medido no M4), e clicar
 * "Remover fundo" e "Remover de todas" sem esperar abria dois ou três ao mesmo tempo. Agora o
 * pedido novo espera o anterior terminar — a memória de um volta antes de o outro começar.
 */
let fila = Promise.resolve();
function recortar(listaRgba, opcoes) {
  const vez = fila.then(() => recortarAgora(listaRgba, opcoes));
  fila = vez.catch(() => {}); // o erro de um não trava a fila dos próximos
  return vez;
}

async function recortarAgora(listaRgba, { executavel = arquivoNode(), ort = pastaPacote('onnxruntime-node'), modelo = arquivoModelo(), exigirPronto = true } = {}) {
  if (exigirPronto && !estado().pronto) throw new Error('o recorte ainda não foi baixado');
  const trabalho = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'biel-recorte-'));
  try {
    const pares = listaRgba.map((rgba, i) => {
      const entrada = path.join(trabalho, `${i}.rgba`);
      if (rgba.length !== LADO * LADO * 4) throw new Error(`a imagem precisa ter ${LADO}×${LADO}`);
      fs.writeFileSync(entrada, Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength));
      return { entrada, saida: path.join(trabalho, `${i}.mascara`) };
    });
    const pedido = path.join(trabalho, 'pedido.json');
    fs.writeFileSync(pedido, JSON.stringify({ ort, modelo, pares }));
    await new Promise((ok, erro) => {
      const filho = require('node:child_process').spawn(executavel, [path.join(__dirname, 'birefnet-trabalhador.js'), pedido], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      let log = '';
      // a 1ª linha é a mensagem; o resto, o caminho do erro
      filho.stderr.on('data', (d) => { log = (log + d).slice(0, 2000); });
      filho.on('error', erro);
      filho.on('exit', (codigo) => (codigo === 0 ? ok() : erro(new Error(`o recorte parou (${codigo}): ${log.trim().split('\n')[0] || 'sem mensagem'}`))));
    });
    return pares.map((p) => new Uint8ClampedArray(fs.readFileSync(p.saida)));
  } finally {
    fs.rmSync(trabalho, { recursive: true, force: true });
  }
}

module.exports = { NODES, VERSAO_NODE, urlDoNode, LADO, MODELO, PACOTES, VERSAO_ORT, estado, baixar, recortar, tensorDosPixels, mascaraDaSaida, lerTgz, entradaServe, destinoSeguro };
