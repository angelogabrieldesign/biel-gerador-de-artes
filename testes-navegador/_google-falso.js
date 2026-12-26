'use strict';
// O Google de mentira do test/drive-api.test.js (fora de test/: o node --test rodaria este servidor
// como teste e nunca terminaria), em PROCESSO À PARTE: o drive.js espera o drive-api de
// forma síncrona (como esperava o gws) e congelaria um servidor que morasse no processo do teste.
const http = require('node:http');
const fs = require('node:fs');
const ESTADO = process.argv[2];
const arquivos = new Map([['f1', { id: 'f1', name: 'logo.png', mimeType: 'image/png', parents: ['pasta1'], conteudo: Buffer.from('conteudo-da-logo') }]]);
const vistos = [];
let renovou = 0;
// o cliente OAuth de cada renovação (24/10/2026, Google por espaço): o espaço principal e a conta pessoal são dois
const clientes = [];
const guardar = () => fs.writeFileSync(ESTADO, JSON.stringify({ renovou, clientes, vistos, arquivos: Object.fromEntries([...arquivos].map(([k, v]) => [k, { ...v, conteudo: v.conteudo.toString() }])) }));
const servidor = http.createServer(async (req, res) => {
    // Grava o que viu ANTES de responder: o teste lê logo depois da resposta.
    const responder = res.end.bind(res);
    res.end = (...x) => { guardar(); return responder(...x); };
    const corpo = await new Promise((r) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => r(Buffer.concat(b))); });
    const u = new URL(req.url, 'http://x');
    vistos.push({ metodo: req.method, rota: u.pathname, auth: req.headers.authorization });
    const json = (d) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (u.pathname === '/token') {
      renovou++;
      const cliente = new URLSearchParams(corpo.toString()).get('client_id');
      clientes.push(cliente);
      return json({ access_token: cliente === 'id-pessoal' ? 'acesso-pessoal-novo' : 'acesso-novo', expires_in: 3600 });
    }
    if (!['Bearer acesso-novo', 'Bearer acesso-valido', 'Bearer acesso-pessoal', 'Bearer acesso-pessoal-novo'].includes(req.headers.authorization)) { res.writeHead(401); return res.end('{}'); }
    if (req.method === 'GET' && u.pathname === '/drive/v3/files') {
      const pai = /'([^']+)' in parents/.exec(u.searchParams.get('q'))?.[1];
      return json({ files: [...arquivos.values()].filter((f) => f.parents.includes(pai)).map(({ id, name, mimeType }) => ({ id, name, mimeType })) });
    }
    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (req.method === 'GET' && m) {
      const f = arquivos.get(decodeURIComponent(m[1]));
      if (u.searchParams.get('alt') === 'media') { res.writeHead(200); return res.end(f.conteudo); }
      return json({ id: f.id, name: f.name, mimeType: f.mimeType, size: String(f.conteudo.length) });
    }
    if (req.method === 'POST' && u.pathname === '/drive/v3/files') {
      const meta = JSON.parse(corpo.toString());
      const id = `f${arquivos.size + 1}`;
      arquivos.set(id, { id, ...meta, conteudo: Buffer.alloc(0) });
      return json({ id, name: meta.name });
    }
    const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(u.pathname);
    if (up) {
      // multipart: metadados JSON na primeira parte, conteúdo na segunda
      const fronteira = /boundary=(.+)$/.exec(req.headers['content-type'])[1];
      const partes = corpo.toString('latin1').split(`--${fronteira}`);
      const meta = JSON.parse(partes[1].split('\r\n\r\n')[1]);
      const conteudo = Buffer.from(partes[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1');
      const id = up[1] ? decodeURIComponent(up[1]) : `f${arquivos.size + 1}`;
      const antes = arquivos.get(id) || {};
      arquivos.set(id, { ...antes, id, ...meta, conteudo });
      return json({ id, name: arquivos.get(id).name, webViewLink: `https://drive.teste/${id}` });
    }
    res.writeHead(404);
    res.end('{}');
  });
servidor.listen(0, '127.0.0.1', () => { process.stdout.write(String(servidor.address().port) + '\n'); });
