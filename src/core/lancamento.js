'use strict';

/**
 * A versão do PC no GitHub Releases (29/10/2026, pedido dele: "começar a ter a versão nova no github usando
 * o releases — com a versão para atualizar no pc, só atualizar a pasta do app"). Cada release é o zip
 * completo do Windows; no PC, trocar a pasta do app pela nova traz as novidades — os dados moram no AppData,
 * fora da pasta. O script que monta e publica a release não vem nesta versão; aqui, a tag e as notas.
 */

// os tipos dos commits que mudam alguma coisa que ele vê; test, docs, chore ficam fora das notas
const GRUPOS = [
  ['feat', 'Novidades'],
  ['fix', 'Correções'],
  ['perf', 'Mais rápido'],
];

const COMO_ATUALIZAR = [
  '## Como atualizar o PC',
  '1. Feche o Biel.',
  '2. Baixe o zip abaixo e substitua a pasta do app pela de dentro dele (os dados ficam no AppData, nada se perde).',
  '3. Abra o Biel.exe.',
].join('\n');

/** `commits`: [{ hash, assunto }] desde a release anterior, do mais novo ao mais velho. */
function notas(commits) {
  const partes = [];
  for (const [tipo, titulo] of GRUPOS) {
    const itens = commits
      .map((c) => ({ c, m: new RegExp(`^${tipo}(?:\\([^)]*\\))?!?:\\s*(.+)$`).exec(c.assunto) }))
      .filter((x) => x.m)
      .map(({ c, m }) => `- ${m[1]} (${c.hash})`);
    if (itens.length) partes.push(`## ${titulo}\n${itens.join('\n')}`);
  }
  if (!partes.length) partes.push('Ajustes internos, sem mudança que apareça na tela.');
  return `${partes.join('\n\n')}\n\n${COMO_ATUALIZAR}\n`;
}

/**
 * O nome da release (29/10/2026, pedido dele: "preciso que venha um nome melhor no release: Exemplo: Biel
 * versão 1.1"). `titulos`: os das releases que já existem. O número sobe 0.1 a partir do maior que houver
 * (1.9 → 1.10, como no resto do mundo); sem nenhum com número, é a 1.0. `pedido` (ex.: '2.0') é o salto à mão.
 */
const lerNumero = (t) => { const m = /(\d+)\.(\d+)\s*$/.exec(String(t)); return m ? [Number(m[1]), Number(m[2])] : null; };
const maior = (a, b) => a[0] - b[0] || a[1] - b[1];
function proximoNumero(titulos = [], pedido = null) {
  const ultimo = titulos.filter((t) => /versão/.test(t)).map(lerNumero).filter(Boolean).sort(maior).pop() || null;
  if (pedido) {
    const n = /^\d+\.\d+$/.test(pedido) ? lerNumero(pedido) : null;
    if (!n) throw new Error(`"${pedido}" não é um número de versão (ex.: 2.0)`);
    if (ultimo && maior(n, ultimo) <= 0) throw new Error(`a versão ${pedido} tem que ser maior que a última (${ultimo.join('.')})`);
    return pedido;
  }
  return ultimo ? `${ultimo[0]}.${ultimo[1] + 1}` : '1.0';
}
// o package.json fala semver (1.1.0); a release e a tela, o número curto (1.1) — 29/10/2026, "pode alinhar com a 1.0"
const versaoDoPacote = (numero) => `${numero}.0`;
const numeroDoPacote = (versao) => String(versao).split('.').slice(0, 2).join('.');
const titulo = (numero) => `Biel versão ${numero}`;
const tagDoNumero = (numero) => `v${numero}`;

module.exports = { notas, proximoNumero, versaoDoPacote, numeroDoPacote, titulo, tagDoNumero };
