'use strict';

/**
 * Liga a logo do topo dos clientes do teste e DEVOLVE a escolha dele ao sair.
 *
 * Os testes de tela desenham com a base real e conferem a logo do topo do Dr. Exemplo. Em
 * 23/09/2026 ele deixou o Exemplo com "Sem logo" pela tela — escolha dele, que continua valendo
 * (24/09/2026: "deixe como escolher a logo ou sem"). O teste não pode depender dela nem mudá-la:
 * liga só enquanto roda e devolve o valor que estava, em QUALQUER saída (fim, erro, Ctrl+C).
 *
 * Síncrono de propósito: o `exit` do Node só roda código síncrono, e a base (`node:sqlite`) é.
 */

const base = require('../src/core/store/base.js');

const CHAVE = 'logo_topo_ligada';

function ligarLogoDuranteOTeste(slugs) {
  const guardados = [];
  for (const slug of slugs) {
    const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
    if (!cli) continue;
    const antes = base.consultarUm(
      "SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = 'assets' AND chave = ?",
      cli.id,
      CHAVE,
    );
    guardados.push({ id: cli.id, valor: antes ? antes.valor : null });
    base.executar(
      "DELETE FROM marca_token WHERE cliente_id = ? AND grupo = 'assets' AND chave = ?",
      cli.id,
      CHAVE,
    ); // sem a chave = logo ligada (padrão do render)
  }

  let devolvido = false;
  const devolver = () => {
    if (devolvido) return;
    devolvido = true;
    for (const g of guardados) {
      if (g.valor === null) continue; // não havia escolha: continua sem
      base.executar(
        `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
         VALUES (?, 'assets', ?, ?, 'manual', 1.0)
         ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET valor = excluded.valor`,
        g.id,
        CHAVE,
        g.valor,
      );
    }
  };
  process.on('exit', devolver);
  process.on('SIGINT', () => process.exit(130));
  return devolver;
}

module.exports = { ligarLogoDuranteOTeste };
