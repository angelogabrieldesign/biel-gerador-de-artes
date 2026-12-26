'use strict';

/**
 * Carregado antes de cada arquivo de teste (`npm test` = `node --require ./test/_isolar.js --test`).
 * Sem isso, um teste que não escolhe a própria base gravaria na pasta de dados de quem usa o app.
 * Aqui a base vai para uma pasta temporária, e os modelos lidos são os de fábrica, do repositório.
 * Cada teste pode trocar os dois (GERADOR_BASE, GERADOR_TEMPLATES) no topo do arquivo.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

if (!process.env.GERADOR_BASE) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'biel-teste-'));
  process.env.GERADOR_BASE = path.join(pasta, 'base.db');
  process.on('exit', () => { try { fs.rmSync(pasta, { recursive: true, force: true }); } catch { /* temporária */ } });
}
if (!process.env.GERADOR_TEMPLATES) process.env.GERADOR_TEMPLATES = path.join(__dirname, '..', 'templates');
