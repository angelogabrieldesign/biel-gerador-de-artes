'use strict';

/**
 * O processo à parte do recorte (ver birefnet.js: dentro do Electron o motor nativo derruba o
 * app). Roda no Node baixado, lê o pedido — o motor, o modelo e os pares de arquivos — e para cada
 * foto grava a máscara. Carrega o modelo UMA vez para o lote todo.
 *
 *   node birefnet-trabalhador.js pedido.json
 */

const fs = require('node:fs');
const { tensorDosPixels, mascaraDaSaida, LADO } = require('./birefnet.js');

(async () => {
  const { ort: caminhoOrt, modelo, pares } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const ort = require(caminhoOrt);
  const s = await ort.InferenceSession.create(modelo, { logSeverityLevel: 3 });
  for (const { entrada, saida } of pares) {
    const rgba = new Uint8ClampedArray(fs.readFileSync(entrada));
    const t = new ort.Tensor('float32', tensorDosPixels(rgba), [1, 3, LADO, LADO]);
    const r = await s.run({ [s.inputNames[0]]: t });
    fs.writeFileSync(saida, mascaraDaSaida(r[s.outputNames[0]].data));
  }
})().catch((e) => {
  process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
