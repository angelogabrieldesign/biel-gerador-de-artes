'use strict';

/**
 * O Drive sem o `gws` (Epic 005): o mesmo pedaço do `gws` que o gerador usa, falando com a API do
 * Google direto, com o login do próprio app (core/google.js).
 *
 *   drive files list   --params '{…}'
 *   drive files create --params '{…}' --json '{…}' [--upload <arquivo>]
 *   drive files update --params '{…}' [--upload <arquivo>]
 *   drive files get    --params '{…}' [-o <arquivo> | --output <arquivo>]
 *
 * Roda como processo à parte e o drive.js espera por ele — igual fazia com o `gws`. É isso que
 * deixa todo o drive.js como estava (síncrono). No app, quem roda é o próprio Electron em modo
 * Node (ELECTRON_RUN_AS_NODE) — no PC não há Node instalado. Imprime o JSON da resposta.
 */

const fs = require('node:fs');
const path = require('node:path');

const google = require('../google.js');

const API = () => process.env.GERADOR_GOOGLE_API || 'https://www.googleapis.com';
const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', pdf: 'application/pdf' };

function argumentos(lista) {
  const o = { cmd: [] };
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (a === '--params') o.params = JSON.parse(lista[++i]);
    else if (a === '--json') o.json = JSON.parse(lista[++i]);
    else if (a === '--upload') o.upload = lista[++i];
    else if (a === '-o' || a === '--output') o.saida = lista[++i];
    else o.cmd.push(a);
  }
  return o;
}

async function principal() {
  const o = argumentos(process.argv.slice(2));
  const [servico, recurso, metodo] = o.cmd;
  if (servico !== 'drive' || recurso !== 'files') throw new Error(`não sei fazer ${o.cmd.join(' ')}`);
  // a conta do espaço (26/10/2026): o drive.js diz qual, por GERADOR_GOOGLE_CONTA
  const token = await google.tokenDeAcesso(process.env.GERADOR_GOOGLE_CONTA || 'principal');
  const auth = { authorization: `Bearer ${token}` };
  const params = { ...(o.params || {}) };
  const fileId = params.fileId;
  delete params.fileId;
  const qs = (p) => new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)])).toString();
  const falhou = async (r) => { throw new Error(`Drive respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`); };

  if (metodo === 'list') {
    const r = await fetch(`${API()}/drive/v3/files?${qs(params)}`, { headers: auth });
    if (!r.ok) await falhou(r);
    return process.stdout.write(await r.text());
  }
  if (metodo === 'get') {
    const r = await fetch(`${API()}/drive/v3/files/${encodeURIComponent(fileId)}?${qs(params)}`, { headers: auth });
    if (!r.ok) await falhou(r);
    if (params.alt === 'media') {
      // `-o` relativo vale a partir da pasta de onde chamaram (como no gws)
      const destino = path.resolve(o.saida);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
      return process.stdout.write(JSON.stringify({ ok: true, arquivo: destino }));
    }
    return process.stdout.write(await r.text());
  }
  if (metodo === 'create' || metodo === 'update') {
    const url = metodo === 'create' ? '/drive/v3/files' : `/drive/v3/files/${encodeURIComponent(fileId)}`;
    const verbo = metodo === 'create' ? 'POST' : 'PATCH';
    if (!o.upload) {
      const r = await fetch(`${API()}${url}?${qs(params)}`, { method: verbo, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(o.json || {}) });
      if (!r.ok) await falhou(r);
      return process.stdout.write(await r.text());
    }
    // upload multipart: metadados + conteúdo numa chamada só
    const conteudo = fs.readFileSync(o.upload);
    const mime = MIMES[path.extname(o.upload).slice(1).toLowerCase()] || 'application/octet-stream';
    const fronteira = `biel${Date.now()}`;
    const corpo = Buffer.concat([
      Buffer.from(`--${fronteira}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(o.json || {})}\r\n--${fronteira}\r\ncontent-type: ${mime}\r\n\r\n`),
      conteudo,
      Buffer.from(`\r\n--${fronteira}--`),
    ]);
    const r = await fetch(`${API()}/upload${url}?${qs({ ...params, uploadType: 'multipart' })}`, {
      method: verbo, headers: { ...auth, 'content-type': `multipart/related; boundary=${fronteira}` }, body: corpo,
    });
    if (!r.ok) await falhou(r);
    return process.stdout.write(await r.text());
  }
  throw new Error(`método ${metodo} não existe aqui`);
}

principal().catch((e) => {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
});
