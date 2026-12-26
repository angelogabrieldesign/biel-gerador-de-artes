'use strict';
// O Drive de mentira das DEMANDAS DO APP-DESIGN (Story 10.5, 23/10/2026). Entra por
//   NODE_OPTIONS="--require /caminho/testes-navegador/_design-falso.js"
// com DESIGN_FALSO=<pasta local>. Troca `listarPasta` e `baixarArquivo` do src/core/drive.js: a "pasta do
// Drive" é a pasta local (qualquer id), e o `modifiedTime` é a data do arquivo. Toda OUTRA função do Drive
// que fale com a rede é recusada — nada sai desta máquina. Sem DESIGN_FALSO, não faz nada.
const dir = process.env.DESIGN_FALSO;
if (dir) {
  const fs = require('node:fs');
  const path = require('node:path');
  const Module = require('node:module');
  const carregar = Module._load;
  let trocado = false;
  Module._load = function (pedido, pai, ...resto) {
    const m = carregar.call(this, pedido, pai, ...resto);
    if (!trocado && /core[\\/]drive(\.js)?$/.test(pedido) && m && typeof m.listarPasta === 'function') {
      trocado = true;
      m.listarPasta = () => fs.readdirSync(dir).map((n) => ({ id: `falso-${n}`, name: n, mimeType: 'application/json', modifiedTime: fs.statSync(path.join(dir, n)).mtime.toISOString() }));
      m.baixarArquivo = (id, destino) => { fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.copyFileSync(path.join(dir, id.replace(/^falso-/, '')), destino); return destino; };
      for (const k of ['enviarArquivo', 'criarPasta', 'resolverDestino', 'resolverDestinoDoEspaco', 'metadados']) m[k] = () => { throw new Error(`Drive de mentira: "${k}" recusado no teste`); };
    }
    return m;
  };
}
