'use strict';

/**
 * O recorte com o BiRefNet (29/09/2026): o motor e o modelo baixados uma vez, conferidos pelo
 * hash, só as peças desta máquina; e a conta da entrada e da saída do modelo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'birefnet-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
const bi = require('../src/core/birefnet.js');

/** Um .tgz ustar mínimo, como o do npm. Nome > 100 caracteres vai no prefixo. */
function tgz(arquivos) {
  const blocos = [];
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const dados = Buffer.from(conteudo);
    const cab = Buffer.alloc(512);
    let base = nome;
    let prefixo = '';
    if (nome.length > 100) {
      const corte = nome.lastIndexOf('/', nome.length - 1 - 0);
      prefixo = nome.slice(0, corte);
      base = nome.slice(corte + 1);
    }
    cab.write(base, 0);
    cab.write('0000644\0', 100);
    cab.write(dados.length.toString(8).padStart(11, '0') + '\0', 124);
    cab.write('0', 156);
    cab.write('ustar\0', 257);
    cab.write(prefixo, 345);
    blocos.push(cab, dados, Buffer.alloc((512 - (dados.length % 512)) % 512));
  }
  blocos.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocos));
}

const LONGO = `package/bin/napi-v6/win32/x64/${'a'.repeat(90)}.dll`;
const pacotes = {
  'onnxruntime-common': tgz({ 'package/package.json': '{"name":"onnxruntime-common"}', 'package/dist/cjs/index.js': 'module.exports = 1;' }),
  'onnxruntime-node': tgz({
    'package/package.json': '{"name":"onnxruntime-node"}',
    'package/dist/index.js': 'module.exports = 2;',
    'package/README.md': 'não precisa',
    'package/bin/napi-v6/darwin/arm64/onnxruntime_binding.node': 'mac',
    'package/bin/napi-v6/win32/x64/onnxruntime_binding.node': 'windows',
    'package/bin/napi-v6/linux/x64/onnxruntime_binding.node': 'linux',
    [LONGO]: 'dll de nome comprido',
  }),
};
const modelo = Buffer.from('um modelo de mentira');
const nodeExe = Buffer.from('MZ node do windows');
const nodeMacTgz = tgz({ [bi.NODES['darwin-arm64'].dentro]: 'node do mac', 'node-v24.21.0-darwin-arm64/README.md': 'x' });

function servidor({ corromperModelo = false } = {}) {
  // os hashes do código são os do npm e do Hugging Face: aqui a conferência é contra os daqui
  const orig = { m: { ...bi.MODELO }, p: bi.PACOTES.map((p) => ({ ...p })) };
  bi.MODELO.sha256 = crypto.createHash('sha256').update(modelo).digest('hex');
  for (const p of bi.PACOTES) p.sha512 = crypto.createHash('sha512').update(pacotes[p.nome]).digest('base64');
  const orn = { w: bi.NODES['win32-x64'].sha256, m: bi.NODES['darwin-arm64'].sha256 };
  bi.NODES['win32-x64'].sha256 = crypto.createHash('sha256').update(nodeExe).digest('hex');
  bi.NODES['darwin-arm64'].sha256 = crypto.createHash('sha256').update(nodeMacTgz).digest('hex');
  const corpo = (b) => ({ ok: true, body: [b.subarray(0, 7), b.subarray(7)] });
  const fetch = async (url) => {
    if (url === bi.MODELO.url) return corpo(corromperModelo ? Buffer.from('lixo') : modelo);
    if (url === bi.urlDoNode(bi.NODES['win32-x64'])) return corpo(nodeExe);
    if (url === bi.urlDoNode(bi.NODES['darwin-arm64'])) return corpo(nodeMacTgz);
    const p = bi.PACOTES.find((x) => x.url === url);
    return p ? corpo(pacotes[p.nome]) : { ok: false, status: 404 };
  };
  const restaurar = () => {
    Object.assign(bi.MODELO, orig.m);
    orig.p.forEach((p, i) => Object.assign(bi.PACOTES[i], p));
    bi.NODES['win32-x64'].sha256 = orn.w;
    bi.NODES['darwin-arm64'].sha256 = orn.m;
  };
  return { fetch, restaurar };
}

test('modelo corrompido: erro, nada com o nome dele e não fica pronto', async () => {
  const s = servidor({ corromperModelo: true });
  try {
    await assert.rejects(bi.baixar({ fetch: s.fetch, plataforma: 'win32', arquitetura: 'x64' }), /corrompido/);
    assert.equal(fs.existsSync(path.join(bi.estado().pasta, 'model.onnx')), false);
    assert.equal(bi.estado().pronto, false);
  } finally {
    s.restaurar();
  }
});

test('baixa, desempacota só o binário desta máquina e fica pronto', async () => {
  const s = servidor();
  const andamento = [];
  try {
    const e = await bi.baixar({ fetch: s.fetch, plataforma: 'win32', arquitetura: 'x64', aoAndar: (a) => andamento.push(a.bytes) });
    assert.equal(e.pronto, true);
    const no = (...p) => path.join(e.pasta, 'node_modules', ...p);
    assert.equal(fs.readFileSync(no('onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64', 'onnxruntime_binding.node'), 'utf8'), 'windows');
    assert.equal(fs.readFileSync(no('onnxruntime-node', LONGO.slice('package/'.length)), 'utf8'), 'dll de nome comprido');
    assert.equal(fs.existsSync(no('onnxruntime-node', 'bin', 'napi-v6', 'darwin')), false, 'o binário do Mac não vai para o PC');
    assert.equal(fs.existsSync(no('onnxruntime-node', 'README.md')), false);
    assert.equal(fs.readFileSync(no('onnxruntime-common', 'dist', 'cjs', 'index.js'), 'utf8'), 'module.exports = 1;');
    assert.ok(fs.readFileSync(path.join(e.pasta, 'model.onnx')).equals(modelo));
    assert.ok(fs.readFileSync(path.join(e.pasta, 'node', 'node.exe')).equals(nodeExe), 'o node.exe do PC');
    assert.ok(andamento.length >= 3 && andamento.at(-1) > andamento[0], 'o andamento avança');
    assert.deepEqual(fs.readdirSync(e.pasta).filter((f) => /\.tgz|baixando/.test(f)), [], 'sem sobra de download');
  } finally {
    s.restaurar();
  }
});

test('nome de arquivo do pacote que sai da pasta é recusado', () => {
  const raiz = path.join(TMP, 'x');
  assert.throws(() => bi.destinoSeguro(raiz, '../../fora.txt'), /estranho/);
  assert.equal(bi.destinoSeguro(raiz, 'dist/a.js'), path.join(raiz, 'dist', 'a.js'));
});

test('entrada do modelo: canais separados, R primeiro, normalizados pelo ImageNet', () => {
  const n = bi.LADO * bi.LADO;
  const px = new Uint8ClampedArray(n * 4);
  px[0] = 255; px[1] = 0; px[2] = 128; // o primeiro pixel
  const t = bi.tensorDosPixels(px);
  assert.equal(t.length, 3 * n);
  assert.ok(Math.abs(t[0] - (1 - 0.485) / 0.229) < 1e-5, 'vermelho no plano 0');
  assert.ok(Math.abs(t[n] - (0 - 0.456) / 0.224) < 1e-5, 'verde no plano 1');
  assert.ok(Math.abs(t[2 * n] - (128 / 255 - 0.406) / 0.225) < 1e-5, 'azul no plano 2');
  assert.throws(() => bi.tensorDosPixels(new Uint8ClampedArray(16)), /1024/);
});

test('saída do modelo é logit: a máscara é a sigmoide', () => {
  assert.deepEqual([...bi.mascaraDaSaida(Float32Array.from([0, 12, -12, 1]))], [128, 255, 0, 186]);
});

test('no Mac, o Node sai de dentro do .tar.gz e fica executável', async () => {
  fs.rmSync(path.join(TMP, 'dados'), { recursive: true, force: true });
  const s = servidor();
  try {
    const e = await bi.baixar({ fetch: s.fetch, plataforma: 'darwin', arquitetura: 'arm64' });
    const exe = path.join(e.pasta, 'node', 'node');
    assert.equal(fs.readFileSync(exe, 'utf8'), 'node do mac');
    assert.ok(fs.statSync(exe).mode & 0o100, 'com permissão de executar');
    assert.equal(fs.existsSync(path.join(e.pasta, 'node.tar.gz')), false);
  } finally {
    s.restaurar();
  }
});

test('o processo à parte recorta o lote todo, uma máscara por foto, na ordem', async () => {
  // um motor de mentira: a "saída" de cada pixel é o vermelho normalizado — foto clara vira pessoa
  const ortFalso = path.join(TMP, 'ort-falso.js');
  fs.writeFileSync(ortFalso, `
    class Tensor { constructor(t, d, dims) { this.type = t; this.data = d; this.dims = dims; } }
    exports.Tensor = Tensor;
    exports.InferenceSession = { create: async () => ({ inputNames: ['input_image'], outputNames: ['output_image'],
      run: async (f) => ({ output_image: { data: f.input_image.data.subarray(0, 1024 * 1024).map((v) => v * 10) } }) }) };`);
  const n = bi.LADO * bi.LADO * 4;
  const clara = new Uint8ClampedArray(n).fill(255);
  const escura = new Uint8ClampedArray(n);
  const [m1, m2] = await bi.recortar([clara, escura], { executavel: process.execPath, ort: ortFalso, modelo: 'nenhum', exigirPronto: false });
  assert.equal(m1.length, bi.LADO * bi.LADO);
  assert.equal(m1[0], 255, 'a clara vem primeiro');
  assert.equal(m2[0], 0);
});

test('o processo à parte falhando vira erro com a mensagem dele', async () => {
  const ortQuebrado = path.join(TMP, 'ort-quebrado.js');
  fs.writeFileSync(ortQuebrado, "throw new Error('motor ausente');");
  await assert.rejects(
    bi.recortar([new Uint8ClampedArray(bi.LADO * bi.LADO * 4)], { executavel: process.execPath, ort: ortQuebrado, modelo: 'x', exigirPronto: false }),
    /parou \(1\): Error: motor ausente/,
  );
});

test('um recorte por vez: o segundo pedido espera o primeiro terminar (os 11 GB de 30/09/2026)', async () => {
  // o motor de mentira anota quando cada processo começa e termina de rodar
  const diario = path.join(TMP, 'diario.txt');
  fs.writeFileSync(diario, '');
  const ortLento = path.join(TMP, 'ort-lento.js');
  fs.writeFileSync(ortLento, `
    const fs = require('fs');
    class Tensor { constructor(t, d) { this.data = d; } }
    exports.Tensor = Tensor;
    exports.InferenceSession = { create: async () => ({ inputNames: ['i'], outputNames: ['o'],
      run: async (f) => { fs.appendFileSync(${JSON.stringify(diario)}, 'começa\\n'); await new Promise((r) => setTimeout(r, 400));
        fs.appendFileSync(${JSON.stringify(diario)}, 'termina\\n'); return { o: { data: f.i.data.subarray(0, 1024 * 1024) } }; } }) };`);
  const px = new Uint8ClampedArray(bi.LADO * bi.LADO * 4);
  const op = { executavel: process.execPath, ort: ortLento, modelo: 'x', exigirPronto: false };
  await Promise.all([bi.recortar([px], op), bi.recortar([px], op)]);
  assert.deepEqual(fs.readFileSync(diario, 'utf8').trim().split('\n'), ['começa', 'termina', 'começa', 'termina']);
});

test('um recorte que falha não trava os seguintes', async () => {
  const quebrado = path.join(TMP, 'ort-quebrado2.js');
  fs.writeFileSync(quebrado, "throw new Error('falhou');");
  const bom = path.join(TMP, 'ort-falso.js'); // o do teste do lote
  const px = new Uint8ClampedArray(bi.LADO * bi.LADO * 4);
  const [a, b] = await Promise.allSettled([
    bi.recortar([px], { executavel: process.execPath, ort: quebrado, modelo: 'x', exigirPronto: false }),
    bi.recortar([px], { executavel: process.execPath, ort: bom, modelo: 'x', exigirPronto: false }),
  ]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'fulfilled');
});
