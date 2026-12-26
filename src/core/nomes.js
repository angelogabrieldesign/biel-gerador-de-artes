'use strict';

/**
 * O nome do PNG no Drive, no MESMO padrão do plugin do Figma (29/09/2026, item 5 do plano lado a
 * lado). `comAno` e `nomeDoArquivo` são as do plugin (plugin/src/nomes.ts), linha por linha: a
 * pasta do dia fica igual venha a arte do Figma ou do Biel.
 *
 * O porquê do padrão, nas palavras do plugin: o NN sai do número no NOME ("Card 3" → 03), não da
 * posição — é isso que faz a refação de um card SUBSTITUIR o arquivo no Drive em vez de criar um
 * duplicado. Antes daqui o Biel subia com o nome do arquivo local (slug-modelo-hora.png), que
 * mudava a cada geração: toda refação virava um arquivo a mais na pasta.
 */

/** "02/09 (Quarta) Carrossel | Dr. X" → "02/09/2026 (Quarta) Carrossel | Dr. X". */
function comAno(nome, hoje = new Date()) {
  return String(nome).replace(/^(\s*)(\d{2})\/(\d{2})(?!\/|\d)/, (_todo, espaco, dia, mes) => {
    const distancia = parseInt(mes, 10) - (hoje.getMonth() + 1);
    const ano = distancia < -6 ? hoje.getFullYear() + 1 : hoje.getFullYear();
    return `${espaco}${dia}/${mes}/${ano}`;
  });
}

/** `NN - {nome do frame}.png`; sem número no nome, a posição. */
function nomeDoArquivo(nomeDoFrame, posicao, ext = '.png') {
  const limpo = String(nomeDoFrame).replace(/[\\/:*?"<>|]/g, '-').trim();
  const achado = /(?:^|[^0-9])(\d{1,2})(?:[^0-9]|$)/.exec(limpo);
  const numero = achado ? Number(achado[1]) : posicao;
  return `${String(numero).padStart(2, '0')} - ${limpo}${ext}`;
}

/**
 * O nome no Drive de uma peça gerada: o quadro do carrossel é o "Card N" do plugin; a peça única
 * é o frame com o nome da tarefa (com o ano), como o plugin nomeia o frame-mãe. Sem o nome da
 * tarefa (peça feita sem demanda), fica o nome do arquivo local, como antes.
 */
function nomeNoDrive({ tipo, quadro, nomeDaTarefa, arquivo }, hoje = new Date()) {
  // o card em vídeo (Story 8.22) sobe como .mp4 — a extensão é a do arquivo gerado
  const ext = /\.mp4$/i.test(String(arquivo || '')) ? '.mp4' : '.png';
  if (tipo === 'carrossel') return nomeDoArquivo(`Card ${Number(quadro) || 1}`, Number(quadro) || 1, ext);
  if (nomeDaTarefa) return nomeDoArquivo(comAno(nomeDaTarefa, hoje), 1, ext);
  return require('node:path').basename(arquivo);
}

module.exports = { comAno, nomeDoArquivo, nomeNoDrive };
