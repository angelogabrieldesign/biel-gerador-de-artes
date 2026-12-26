#!/usr/bin/env node
'use strict';

/**
 * `npm run lint-identidade` — o verificador de identidade (src/core/lint-identidade.js) na pasta de modelos.
 * Lista cada cor ou fonte escrita no lugar da identidade do cliente e sai com 1 se houver alguma.
 *
 *   npm run lint-identidade
 *   npm run lint-identidade -- --marcar tpl-capa-09 tpl-card-02 --motivo "importado com cores fixas do Figma"
 *
 * O `--marcar` grava `identidadeFixa: { motivo, em }` nos modelos nomeados — é a exceção do modelo fixo de
 * propósito (decisão dele, 10/11/2026: "aceite o recomendado"). Só esse campo muda.
 */

const fs = require('node:fs');
const path = require('node:path');
const lint = require('../src/core/lint-identidade.js');
const pasta = require('../src/core/pastas.js').templates();
const args = process.argv.slice(2);

if (args.includes('--marcar')) {
  const iMotivo = args.indexOf('--motivo');
  const motivo = iMotivo >= 0 ? String(args[iMotivo + 1] || '').trim() : '';
  if (!motivo) { console.error('\n  ✗ diga o motivo: --motivo "…"\n'); process.exit(1); }
  const codigos = args.slice(args.indexOf('--marcar') + 1).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--motivo');
  for (const codigo of codigos) {
    const tipo = ['capa', 'carrossel', 'estatico'].find((t) => fs.existsSync(path.join(pasta, t, `${codigo}.json`)));
    if (!tipo) { console.error(`  ✗ ${codigo}: não achei o modelo`); process.exitCode = 1; continue; }
    const arq = path.join(pasta, tipo, `${codigo}.json`);
    const json = JSON.parse(fs.readFileSync(arq, 'utf8'));
    json.identidadeFixa = { motivo, em: require('../src/core/tempo.js').hoje() };
    fs.writeFileSync(arq, `${JSON.stringify(json, null, 2)}\n`);
    console.log(`  ✓ ${codigo}: identidade fixa de propósito — ${motivo}`);
  }
  process.exit();
}

const achados = lint.verificarPasta(pasta);
if (!achados.length) {
  console.log('\n  ✓ identidade: nenhuma cor nem fonte escrita no lugar da identidade do cliente\n');
  process.exit(0);
}
console.log(`\n  ✗ ${achados.length} achado(s): cor ou fonte escrita no modelo, em vez de vir da identidade do cliente\n`);
for (const a of achados) console.log(`    ${a.arquivo}${a.linha ? `:${a.linha}` : ` ${a.onde}`} · ${a.tipo} ${a.valor}`);
console.log('\n  Se for de propósito: no HTML, `identidade-ok: <motivo>` num comentário na linha; no modelo inteiro,');
console.log('  npm run lint-identidade -- --marcar <codigo> --motivo "…"\n');
process.exit(1);
