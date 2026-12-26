'use strict';

/**
 * A imagem-espaço "FOTO A DEFINIR" (21/10/2026, pedido dele: "Imagem de IA de pessoa X — nisso pode
 * deixar a foto vaga para eu adicionar a foto").
 *
 * Quando a copy pede, num card, uma imagem que não é do cliente (IA, banco de imagem, outra pessoa —
 * `clickup.pedidoDeFoto`), o card não pode herdar a foto da doutora. Ele recebe esta imagem no lugar
 * da foto: a prévia, a miniatura e o "trocar a foto" funcionam como sempre, e a conferência
 * (`conferencia.js`) acusa ERRO enquanto ela estiver no card — nunca sai uma peça com o espaço cinza.
 * O arquivo é `assets/foto-vaga.png` (vai no pacote do PC: está no git).
 */

const path = require('node:path');

const CAMINHO = path.join(__dirname, '..', '..', 'assets', 'foto-vaga.png');

/** É a imagem-espaço? Pelo nome do arquivo: vale no Mac, no PC e na cópia que o render reduz. */
const eFotoVaga = (p) => /(^|[\\/])foto-vaga(\.[\w-]+)?\.png$/i.test(String(p || ''));

module.exports = { CAMINHO, eFotoVaga };
