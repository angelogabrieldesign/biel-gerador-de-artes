'use strict';

/**
 * Miniaturas dos modelos, para escolher vendo em vez de ler nome de código.
 *
 * "tpl-capa-02" não diz nada a ninguém. Uma imagem do modelo com o conteúdo de
 * exemplo diz tudo — e é o que permite decidir qual usar antes de clicar.
 *
 * Cada miniatura é renderizada uma vez e guardada. A chave do cache inclui a
 * data de modificação do HTML e do template JSON: mexer no modelo invalida a
 * miniatura sozinho, sem ninguém lembrar de apagar nada.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const render = require('./render.js');
const base = require('./store/base.js');

const PASTA = require('./pastas.js').dados('miniaturas');
const LARGURA = 300; // o bastante para reconhecer o modelo numa grade

/** Conteúdo de exemplo — genérico de propósito, para a miniatura mostrar o MODELO. */
const EXEMPLO = {
  headline: 'A frase que abre a capa',
  destaque: 'com o *destaque* aqui',
  apoio: 'e a linha de apoio',
  selo: 'PROCEDIMENTO',
  autor_nome: 'Dr. Fulano de Tal',
  autor_handle: '@dr.fulano',
};

function chave(modelo, clienteId) {
  const partes = [modelo.codigo, modelo.versao, clienteId, JSON.stringify(modelo.escolhas || null)];
  for (const arquivo of [modelo.html_path, modelo.html_path.replace(/\.html$/, '.json')]) {
    try {
      partes.push(String(fs.statSync(arquivo).mtimeMs));
    } catch {
      /* o json pode não existir */
    }
  }
  // Tokens do cliente entram na chave: trocar a cor da marca tem que trocar a
  // miniatura, senão a grade mostra a identidade antiga.
  const tokens = base.consultarUm(
    'SELECT COUNT(*) n, MAX(atualizado_em) quando FROM marca_token WHERE cliente_id = ?',
    clienteId,
  );
  partes.push(tokens?.n, tokens?.quando);

  return crypto.createHash('md5').update(partes.join('|')).digest('hex').slice(0, 12);
}

/**
 * Caminho da miniatura do modelo para aquele cliente, gerando se preciso.
 * Devolve null quando não deu — miniatura é conforto, não pode derrubar a tela.
 */
async function para(modelo, clienteId) {
  fs.mkdirSync(PASTA, { recursive: true });
  const destino = path.join(PASTA, `${modelo.codigo}-${chave(modelo, clienteId)}.png`);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 0) return destino;

  try {
    const { html } = render.montarHtml({
      clienteId,
      templateHtml: fs.readFileSync(modelo.html_path, 'utf8'),
      criadoPara: modelo.criado_para,
      largura: modelo.largura,
      altura: modelo.altura,
      // O texto adicionado no editor (Story 4.2) aparece com o exemplo dele — é a miniatura do MODELO.
      valores: { ...EXEMPLO, ...Object.fromEntries((modelo.elementos || []).filter((e) => e.tipo === 'texto').map((e) => [e.slot, e.exemplo || ''])) },
      escolhas: modelo.escolhas,
      layout: modelo.layout,
      elementos: modelo.elementos,
      posicoes: modelo.posicoes,
      estilos: modelo.estilos,
    });

    // Reduz no próprio navegador: sai mais nítido que encolher o PNG depois. No app, pela janela
    // do Electron; na CLI, pelo Playwright (render.fotografar escolhe).
    const { png } = await render.fotografar({ html, largura: modelo.largura, altura: modelo.altura, escala: LARGURA / modelo.largura });
    fs.writeFileSync(destino, png);
    return destino;
  } catch {
    return null;
  }
}

/** Miniaturas de todos os modelos para um cliente, em série. */
async function paraTodos(modelos, clienteId) {
  const fora = {};
  for (const m of modelos) fora[m.codigo] = await para(m, clienteId);
  return fora;
}

/** Apaga as miniaturas — usado ao mexer num modelo pela tela. */
function limpar(codigo) {
  if (!fs.existsSync(PASTA)) return 0;
  let n = 0;
  for (const arquivo of fs.readdirSync(PASTA)) {
    if (codigo && !arquivo.startsWith(codigo + '-')) continue;
    fs.unlinkSync(path.join(PASTA, arquivo));
    n++;
  }
  return n;
}

module.exports = { PASTA, EXEMPLO, para, paraTodos, limpar };
