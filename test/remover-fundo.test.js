'use strict';

/**
 * O modelo do remover fundo (29/09/2026): baixado UMA vez, cada parte conferida pelo sha256 do
 * resources.json. Parte corrompida não fica gravada; o "pronto" só aparece com tudo no lugar.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'remover-fundo-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
const rf = require('../src/core/remover-fundo.js');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function servidor({ corromper = null } = {}) {
  const partes = {};
  const recursos = {};
  for (const chave of rf.NECESSARIOS) {
    const b = Buffer.from(`conteúdo de ${chave}`);
    const nome = sha(b);
    partes[nome] = b;
    recursos[chave] = { chunks: [{ name: nome, hash: nome, offsets: [0, b.length] }] };
  }
  const pedidos = [];
  const fetch = async (url) => {
    const nome = url.slice(rf.CDN.length);
    pedidos.push(nome);
    if (nome === 'resources.json') return { ok: true, arrayBuffer: async () => Buffer.from(JSON.stringify(recursos)) };
    const b = nome === corromper ? Buffer.from('lixo') : partes[nome];
    return b ? { ok: true, arrayBuffer: async () => b } : { ok: false, status: 404 };
  };
  return { fetch, pedidos, partes };
}

test('baixa as partes, confere e fica pronto; na segunda vez não baixa nada', async () => {
  assert.equal(rf.estado().pronto, false);
  const s = servidor();
  const passos = [];
  const e = await rf.baixar({ fetch: s.fetch, aoAndar: (p) => passos.push(p.feitas) });
  assert.equal(e.pronto, true);
  assert.deepEqual(passos, [1, 2, 3, 4, 5]);
  const s2 = servidor();
  await rf.baixar({ fetch: s2.fetch });
  assert.deepEqual(s2.pedidos, ['resources.json'], 'as partes já estavam lá');
});

test('parte corrompida: erro, nada gravado com o nome dela, e não fica "pronto"', async () => {
  fs.rmSync(path.join(TMP, 'dados'), { recursive: true, force: true });
  const s = servidor();
  const alvo = Object.keys(s.partes)[2];
  await assert.rejects(rf.baixar({ fetch: servidor({ corromper: alvo }).fetch }), /corrompida/);
  assert.equal(fs.existsSync(path.join(rf.estado().pasta, alvo)), false);
  assert.equal(rf.estado().pronto, false);
});

test('o recorte é guardado como PNG (e só PNG), com nome estável por conteúdo', () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('resto')]);
  const a = rf.guardarRecorte(png, 'IMG_0001.JPG');
  assert.match(path.basename(a), /^IMG_0001-sem-fundo-[0-9a-f]{10}\.png$/);
  assert.equal(rf.guardarRecorte(png, 'IMG_0001.JPG'), a);
  assert.throws(() => rf.guardarRecorte(Buffer.from('jpeg'), 'x.jpg'), /não é um PNG/);
});
