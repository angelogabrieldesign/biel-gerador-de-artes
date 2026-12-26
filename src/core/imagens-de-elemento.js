'use strict';

/**
 * Imagens que o editor põe no modelo — selo, ícone, textura, foto recortada (pacote "formas e
 * imagens", 26/09/2026).
 *
 * O arquivo é COPIADO para `dados/elementos/` com o nome pelo conteúdo (sha1): o modelo guarda só
 * o nome, a mesma imagem posta duas vezes não duplica, e apagar o original do Downloads não
 * quebra o modelo. `dados/` fica fora do git — como toda imagem que passa por aqui.
 * `GERADOR_ELEMENTOS` troca a pasta (testes isolados).
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PASTA = process.env.GERADOR_ELEMENTOS || require('./pastas.js').dados('elementos');
const NOME_OK = /^[a-f0-9]{20}\.(png|jpg|jpeg|webp)$/;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

function guardar(caminho) {
  const ext = path.extname(String(caminho || '')).slice(1).toLowerCase();
  if (!MIME[ext]) throw new Error('a imagem precisa ser PNG, JPG ou WEBP');
  if (!fs.existsSync(caminho)) throw new Error('não achei o arquivo da imagem');
  const bytes = fs.readFileSync(caminho);
  const nome = `${crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 20)}.${ext}`;
  fs.mkdirSync(PASTA, { recursive: true });
  const destino = path.join(PASTA, nome);
  if (!fs.existsSync(destino)) fs.writeFileSync(destino, bytes);
  return nome;
}

function existe(nome) {
  return NOME_OK.test(String(nome || '')) && fs.existsSync(path.join(PASTA, nome));
}

/** data: URI da imagem guardada, ou '' (nome inválido ou arquivo sumiu — o elemento não sai). */
function dados(nome) {
  if (!existe(nome)) return '';
  const ext = nome.split('.').pop();
  return `data:${MIME[ext]};base64,${fs.readFileSync(path.join(PASTA, nome)).toString('base64')}`;
}

module.exports = { PASTA, NOME_OK, guardar, existe, dados };
