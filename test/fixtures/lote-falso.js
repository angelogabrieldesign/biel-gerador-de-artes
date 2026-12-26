'use strict';

/**
 * As deps de mentira do processo filho do lote (Story 9.2a), carregadas por GERADOR_LOTE_FALSO no
 * `lote-trabalhador.js` — no teste de unidade e no de tela. Sem ClickUp, sem Drive, sem rosto de verdade.
 *
 * O roteiro vem do JSON em LOTE_FALSO_DADOS, lido A CADA chamada (o teste muda no meio):
 *   demandas        { <id>: demanda }                    — o "ClickUp"
 *   bloquearMs      espera SÍNCRONA (Atomics.wait) na etapa de fotos (escolha no acervo) — o `sips`/`execFileSync` de verdade
 *   demorarMs       espera assíncrona na leitura da tarefa — dá tempo ao teste de mexer no meio
 *   motor           true: o PNG sai pelo motor do principal (`render.fotografar` → pedido 'motor')
 *   renderDeVerdade true: não troca `renderizarModelo` (o modelo é desenhado de verdade, pelo motor)
 *   escreverNaBase  true: a leitura da tarefa ESCREVE na base (prova o busy_timeout do filho)
 */

const fs = require('node:fs');
const path = require('node:path');

const ler = () => JSON.parse(fs.readFileSync(process.env.LOTE_FALSO_DADOS, 'utf8'));
const bloquear = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = () => {
  const deps = {
    lerDemanda: async (t) => {
      const c = ler();
      if (c.escreverNaBase) require('../../src/core/store/base.js').executar("UPDATE cliente SET nome = nome WHERE slug = 'x-nenhum'");
      if (c.demorarMs) await dorme(c.demorarMs);
      const d = c.demandas?.[t];
      if (!d) throw new Error(`ClickUp respondeu 404: tarefa ${t} (lote falso)`);
      return structuredClone(d);
    },
    baixarFoto: () => { throw new Error('sem Drive no teste'); },
    metadados: () => ({ mimeType: 'image/png', size: 10, name: 'x.png' }),
    listarArquivos: () => { throw new Error('sem pasta do Drive no teste'); },
    jaUsadas: () => ({}),
    // o acervo do cliente é o caminho de toda capa sem foto na copy: é aqui que a espera síncrona entra
    escolherFotos: (...a) => {
      const c = ler();
      if (c.bloquearMs) bloquear(c.bloquearMs);
      return require('../../src/core/fotos.js').escolherFotos(...a);
    },
    alvoDoRosto: () => ({ temAlvo: true }),
    enquadrar: () => ({ ok: true, zoom: 1.2, x: 50, y: 30 }),
    plataforma: 'darwin',
    esperar: async () => {},
  };
  if (!ler().renderDeVerdade) {
    deps.renderizarModelo = async ({ telas, destino, nomeArquivo }) => {
      const motor = ler().motor;
      const arquivos = [];
      for (const [i] of telas.entries()) {
        const r = motor
          ? await require('../../src/core/render.js').fotografar({ html: `<p>card ${i + 1}</p>`, largura: 20, altura: 20 })
          : { png: Buffer.from('png de mentira') };
        const saida = path.join(destino, nomeArquivo(i));
        fs.mkdirSync(destino, { recursive: true });
        fs.writeFileSync(saida, r.png);
        arquivos.push(saida);
        if (motor && !Buffer.isBuffer(r.png)) throw new Error('o PNG do motor não chegou como Buffer');
      }
      return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [], slots: [], fontes: [] } };
    };
  }
  return deps;
};
