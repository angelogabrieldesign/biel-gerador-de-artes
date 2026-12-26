'use strict';

/**
 * Remover o fundo da foto, dentro do app e de graça (29/09/2026). Pedido dele: "conseguimos
 * colocar um botão para remover o fundo?"; escolheu "no próprio app, grátis" em vez da Magnific
 * (que cobra crédito e só aceita link — a rota recusou arquivo local em multipart, base64 e form).
 *
 * Quem recorta é a @imgly/background-removal (modelo ISNet, AGPL-3.0), rodando na própria tela
 * (src/ui/render/vendor/remover-fundo.js). Ela NÃO vem nesta versão: quem quiser instala e gera
 * (`npm install @imgly/background-removal && npm run vendor:remover-fundo`) e aceita a licença dela. O MODELO: são ~123 MB que a atualização do PC não carrega. Ele é baixado
 * UMA vez, aqui, para a pasta de dados, com cada parte conferida pelo sha256 que o próprio
 * resources.json publica — parte corrompida é apagada e baixada de novo, nunca usada.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSAO = '1.7.0'; // a MESMA do pacote @imgly/background-removal do package.json
const CDN = `https://staticimgly.com/@imgly/background-removal-data/${VERSAO}/dist/`;
const MODELO = 'isnet_fp16'; // o "médio": 88 MB; o de 44 MB recorta pior o cabelo
// O que a biblioteca pede com o modelo acima: o modelo e o motor (com e sem WebGPU).
const NECESSARIOS = [
  `/models/${MODELO}`,
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
];

const pasta = () => require('./pastas.js').dados('remover-fundo', VERSAO);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** As partes de cada arquivo necessário, segundo o resources.json. */
function partes(recursos) {
  const lista = [];
  for (const chave of NECESSARIOS) {
    const r = recursos[chave];
    if (!r) throw new Error(`o resources.json ${VERSAO} não tem ${chave}`);
    for (const c of r.chunks || []) lista.push({ nome: c.name, hash: c.hash, tamanho: (c.offsets?.[1] ?? 0) - (c.offsets?.[0] ?? 0) });
  }
  return lista;
}

/** Já dá para recortar sem internet? E quanto falta baixar. */
function estado() {
  const dir = pasta();
  const arquivoRecursos = path.join(dir, 'resources.json');
  if (!fs.existsSync(arquivoRecursos)) return { pronto: false, faltam: null, pasta: dir };
  const lista = partes(JSON.parse(fs.readFileSync(arquivoRecursos, 'utf8')));
  const faltam = lista.filter((p) => !fs.existsSync(path.join(dir, p.nome))).length;
  return { pronto: faltam === 0, faltam, total: lista.length, pasta: dir };
}

/**
 * Baixa o que falta, conferindo cada parte. `aoAndar({ feitas, total })` a cada parte.
 * `deps.fetch` existe para o teste; o padrão é o fetch do Node.
 */
async function baixar({ aoAndar, fetch: buscar = globalThis.fetch } = {}) {
  const dir = pasta();
  fs.mkdirSync(dir, { recursive: true });
  const pedir = async (nome) => {
    const r = await buscar(CDN + nome);
    if (!r.ok) throw new Error(`o servidor do modelo respondeu ${r.status} para ${nome}`);
    return Buffer.from(await r.arrayBuffer());
  };
  const recursosBuf = await pedir('resources.json');
  const recursos = JSON.parse(recursosBuf.toString('utf8'));
  const lista = partes(recursos);
  let feitas = 0;
  for (const p of lista) {
    const alvo = path.join(dir, p.nome);
    if (!fs.existsSync(alvo)) {
      const dados = await pedir(p.nome);
      if (sha256(dados) !== p.hash) throw new Error(`a parte ${p.nome.slice(0, 12)}… chegou corrompida — tente de novo`);
      // grava num temporário e renomeia: parte pela metade nunca fica com o nome de pronta
      fs.writeFileSync(`${alvo}.baixando`, dados);
      fs.renameSync(`${alvo}.baixando`, alvo);
    }
    feitas++;
    if (aoAndar) aoAndar({ feitas, total: lista.length });
  }
  // o resources.json por último: é ele que diz "pronto" para o estado()
  fs.writeFileSync(path.join(dir, 'resources.json'), recursosBuf);
  return estado();
}

/** Grava o PNG recortado (vem da tela) e devolve o caminho. Mesmo conteúdo, mesmo arquivo. */
function guardarRecorte(png, nomeOriginal = 'foto') {
  const buf = Buffer.isBuffer(png) ? png : Buffer.from(png);
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('o recorte não é um PNG');
  const dir = require('./pastas.js').dados('sem-fundo');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(String(nomeOriginal), path.extname(String(nomeOriginal))).replace(/[^\w.-]+/g, '-').slice(0, 60) || 'foto';
  const arquivo = path.join(dir, `${base}-sem-fundo-${sha256(buf).slice(0, 10)}.png`);
  if (!fs.existsSync(arquivo)) fs.writeFileSync(arquivo, buf);
  return arquivo;
}

module.exports = { VERSAO, CDN, MODELO, NECESSARIOS, estado, baixar, guardarRecorte, partes };
