'use strict';

/**
 * Duas gravações ao mesmo tempo na base: o processo principal do app e o filho do lote (gate do @qa
 * da Story 9.2a, 20/10/2026).
 *
 * O filho roda `modelos.sincronizar()` a cada demanda (uma transação de escrita). O @dev ligou o
 * `busy_timeout` só no filho; o principal (gerar, rascunho, sincronia Mac ↔ PC) gravava sem espera e
 * levava "database is locked" se escrevesse no instante em que o filho sincronizava — e a transação que
 * lê antes de escrever (`BEGIN` simples, como a da sincronia) levava SQLITE_BUSY mesmo com espera.
 * Medido no QA, base real copiada, 4 s de disputa: 224 mil falhas sem espera; 9,8 mil com espera e
 * `BEGIN`; zero com espera em toda conexão e `BEGIN IMMEDIATE`.
 *
 * O filho aqui é um processo de verdade (`fork`), com a mesma base, como o `lote-trabalhador.js`.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'base-concorrencia-'));
Object.assign(process.env, {
  GERADOR_BASE: path.join(TMP, 'base.db'),
  GERADOR_RAIZ_DADOS: TMP,
  GERADOR_SAIDA: path.join(TMP, 'saida'),
  GERADOR_TEMPLATES: path.join(TMP, 'templates'),
});
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
// os modelos do repositório: é o tamanho da transação do filho que importa
fs.cpSync(path.join(__dirname, '../templates'), path.join(TMP, 'templates'), {
  recursive: true,
  filter: (o) => !path.basename(o).startsWith('_'),
});

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('conc-ana', 'Dra. Ana', 1)");
modelos.sincronizar();
const { id } = base.consultarUm("SELECT id FROM cliente WHERE slug = 'conc-ana'");

const FILHO = `
  const base = require(${JSON.stringify(path.join(__dirname, '../src/core/store/base.js'))});
  const modelos = require(${JSON.stringify(path.join(__dirname, '../src/core/modelos.js'))});
  process.on('message', ({ ms }) => {
    process.send({ comecou: true });
    const fim = Date.now() + ms;
    let n = 0, erros = 0;
    while (Date.now() < fim) { try { modelos.sincronizar(); n++; } catch { erros++; } }
    process.send({ n, erros }, () => process.exit(0));
  });
`;

fs.writeFileSync(path.join(TMP, 'filho.js'), FILHO);

test('principal e filho gravando juntos: nenhum SQLITE_BUSY dos dois lados', async () => {
  const f = fork(path.join(TMP, 'filho.js'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const resultado = new Promise((ok) => f.on('message', (m) => { if (!m.comecou) ok(m); }));
  const comecou = new Promise((ok) => f.once('message', ok));
  f.send({ ms: 1500 });
  await comecou;

  // o "app": gravações curtas como as do gerar e do rascunho, e a transação que LÊ antes de escrever
  // (a da sincronia, `aplicarRegistros`) — esta é a que o busy_timeout sozinho não salva
  const erros = [];
  let gravacoes = 0;
  const fim = Date.now() + 1200;
  while (Date.now() < fim) {
    try {
      if (gravacoes % 2) base.executar('UPDATE cliente SET nome = nome WHERE id = ?', id);
      else base.emTransacao(() => {
        base.consultarUm('SELECT nome FROM cliente WHERE id = ?', id);
        base.executar('UPDATE cliente SET nome = nome WHERE id = ?', id);
      });
      gravacoes++;
    } catch (e) {
      erros.push(e.message);
    }
    // um respiro de event loop: deixa a mensagem do filho chegar sem mudar a disputa
    if (gravacoes % 200 === 0) await new Promise((r) => setImmediate(r));
  }
  const doFilho = await resultado;

  assert.ok(doFilho.n > 5, `o filho sincronizou de verdade (${doFilho.n} vezes)`);
  assert.equal(doFilho.erros, 0, 'o filho não falhou');
  assert.ok(gravacoes > 100, `o principal gravou de verdade (${gravacoes} vezes)`);
  assert.deepEqual([...new Set(erros)], [], `o principal não falhou (${erros.length} falhas)`);
});
