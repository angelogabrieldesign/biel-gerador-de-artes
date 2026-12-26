'use strict';

/**
 * O VERIFICADOR DE IDENTIDADE (10/11/2026, pedido dele via central, tirado do post "Design Engineering: Build a
 * Motion Studio Around Opus 5.5": "identidade é dado, não código"). Nos modelos, a cor e a fonte vêm da
 * identidade do cliente no banco (`var(--token)` no HTML, `token|#hex` nos elementos). Cor hex ou fonte
 * escritas no lugar disso fazem todo cliente sair igual — o verificador recusa.
 *
 * Exceções, sempre com o motivo:
 *  - no HTML, `identidade-ok: <motivo>` num comentário na MESMA linha (o selo de verificado é azul em todo
 *    cliente; o preto de uma máscara não aparece na arte);
 *  - no modelo inteiro, `identidadeFixa: { motivo }` no JSON — o "Fixas do Figma" / "Fontes: Fixas" da
 *    importação (decisão dele, 10/11/2026: "aceite o recomendado" — o modelo fixo de propósito fica, marcado).
 *    A importação grava a marca sozinha (figma-modelo.criar).
 *
 * Só lê. `npm run lint-identidade` (scripts/lint-identidade.js) lista os achados e sai com 1 se houver.
 */

const fs = require('node:fs');
const path = require('node:path');

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
// o motivo tem de ter palavra: `identidade-ok: */` sozinho não é motivo
const EXCECAO = /identidade-ok:\s*[\p{L}\d]/u;

/** O HTML de um modelo: hex fora de `var(...)` e `font-family` que não começa por `var(`. */
function achadosDoHtml(texto, arquivo = 'modelo.html') {
  const achados = [];
  // comentário de várias linhas: o que está dentro não é estilo nem marcação
  let emComentario = false;
  texto.split('\n').forEach((linha, i) => {
    let util = '';
    let resto = linha;
    while (resto) {
      if (emComentario) {
        const fim = resto.search(/\*\/|-->/);
        if (fim < 0) { resto = ''; break; }
        resto = resto.slice(fim + (resto[fim] === '*' ? 2 : 3));
        emComentario = false;
      } else {
        const ini = resto.search(/\/\*|<!--/);
        if (ini < 0) { util += resto; break; }
        util += resto.slice(0, ini);
        resto = resto.slice(ini + (resto[ini] === '/' ? 2 : 4));
        emComentario = true;
      }
    }
    if (EXCECAO.test(linha)) return;
    const semVar = util.replace(/var\([^)]*\)/g, '');
    for (const h of semVar.match(HEX) || []) achados.push({ arquivo, linha: i + 1, tipo: 'cor', valor: h });
    const fonte = /font-family\s*:\s*([^;}]*)/i.exec(util);
    if (fonte && !/^var\(/.test(fonte[1].trim())) achados.push({ arquivo, linha: i + 1, tipo: 'fonte', valor: fonte[1].trim().slice(0, 40) });
  });
  return achados;
}

/**
 * O JSON de um modelo: cor hex PURA em qualquer campo (a que vem do Figma com token, `token|#hex`, é a da marca
 * com reserva — passa) e `familia` fixa num elemento. Modelo com `identidadeFixa.motivo` passa inteiro.
 */
function achadosDoJson(json, arquivo = 'modelo.json') {
  if (String(json?.identidadeFixa?.motivo || '').trim()) return [];
  const achados = [];
  const ver = (o, onde) => {
    if (Array.isArray(o)) return o.forEach((x, i) => ver(x, `${onde}[${i}]`));
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'figma' || k === 'identidadeFixa') continue;
      if (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v)) achados.push({ arquivo, onde: `${onde}.${k}`, tipo: 'cor', valor: v });
      else if (k === 'familia' && typeof v === 'string' && v.trim()) achados.push({ arquivo, onde: `${onde}.${k}`, tipo: 'fonte', valor: v });
      else ver(v, `${onde}.${k}`);
    }
  };
  ver(json, '');
  return achados;
}

/** A pasta de modelos inteira (capa, carrossel, estatico; fora _lixeira, _originais e backups). */
function verificarPasta(pasta, { arquivos = null } = {}) {
  const achados = [];
  for (const tipo of ['capa', 'carrossel', 'estatico']) {
    const p = path.join(pasta, tipo);
    if (!fs.existsSync(p)) continue;
    for (const f of fs.readdirSync(p).sort()) {
      const rel = `${tipo}/${f}`;
      if (arquivos && !arquivos.has(rel)) continue;
      const a = path.join(p, f);
      if (f.endsWith('.html')) achados.push(...achadosDoHtml(fs.readFileSync(a, 'utf8'), rel));
      else if (f.endsWith('.json')) achados.push(...achadosDoJson(JSON.parse(fs.readFileSync(a, 'utf8')), rel));
    }
  }
  return achados;
}

/** O motivo que a importação grava quando ele escolhe cores ou fontes fixas. */
function motivoDaImportacao({ cores, fontes }) {
  const quais = [cores === 'fixas' ? 'cores' : null, fontes === 'fixas' ? 'fontes' : null].filter(Boolean);
  return quais.length ? `importado com ${quais.join(' e ')} fixas do Figma: todo cliente sai igual ao arquivo` : null;
}

module.exports = { achadosDoHtml, achadosDoJson, verificarPasta, motivoDaImportacao };
