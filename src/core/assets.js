'use strict';

/**
 * Logo e foto de perfil do cliente — os arquivos que a arte usa e que NÃO são
 * a peça: a assinatura do topo e o ícone do card do autor.
 *
 * 🔴 Por que copiar para dentro do app.
 *
 * Antes, escolher um arquivo guardava o caminho escolhido. Em 15/09/2026 a base
 * tinha `pfp = ~/Downloads/PFP.png` em dois clientes: no dia em que a pasta de
 * downloads for esvaziada, o ícone desaparece de TODA arte nova — sem erro, sem
 * aviso, porque `background-image` com arquivo inexistente simplesmente não
 * pinta. É a mesma classe de defeito que já custou a foto de 18 MB e a fonte
 * trocada em silêncio.
 *
 * Então o arquivo é copiado para `dados/assets/<slug>/` e é ESSE caminho que vai
 * para a base. O original pode ser apagado.
 */

const fs = require('node:fs');
const path = require('node:path');

const PASTA = require('./pastas.js').dados('assets');

/** Nome de arquivo sem acento nem espaço — caminho de CSS não gosta deles. */
function limparNome(nome) {
  return String(nome)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9.\-_]/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase();
}

/**
 * Copia o arquivo para o acervo de assets do cliente e devolve o caminho novo.
 * Se o arquivo JÁ está lá dentro, devolve como está — escolher duas vezes o
 * mesmo arquivo não deve criar cópia da cópia.
 */
function guardar(slug, arquivo, prefixo = '') {
  if (!arquivo) return '';
  if (!fs.existsSync(arquivo)) throw new Error(`não achei o arquivo: ${arquivo}`);

  const destinoPasta = path.join(PASTA, slug);
  if (path.dirname(path.resolve(arquivo)) === destinoPasta) return arquivo;

  fs.mkdirSync(destinoPasta, { recursive: true });
  const nome = limparNome((prefixo ? prefixo + '-' : '') + path.basename(arquivo));
  const destino = path.join(destinoPasta, nome);
  fs.copyFileSync(arquivo, destino);
  return destino;
}

/** Baixa uma logo do Drive do cliente e guarda no acervo de assets. */
function daNuvem(slug, nomeCliente, fileId, nomeArquivo) {
  const drive = require('./drive.js');
  const destinoPasta = path.join(PASTA, slug);
  const destino = path.join(destinoPasta, limparNome(nomeArquivo));
  drive.baixarArquivo(fileId, destino);
  return destino;
}

/** O que existe hoje para um cliente — usado para avisar o que falta. */
function doCliente(slug) {
  const pasta = path.join(PASTA, slug);
  if (!fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta).map((n) => path.join(pasta, n));
}

module.exports = { PASTA, guardar, daNuvem, doCliente, limparNome };
