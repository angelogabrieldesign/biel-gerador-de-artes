'use strict';

/**
 * Onde está o rosto numa imagem.
 *
 * 🔴 Por que isto existe: o autor mostrou as três capas que fez da Dra. Exemplo e
 * disse "veja como sempre posiciono o rosto dela centralizado". Medindo as três
 * com detecção de rosto, a régua dele apareceu em número:
 *
 *     23/09   ↔ 57,5%   ↕ 42,5%   rosto ocupa 32,5% da capa
 *     28/09   ↔ 50,6%   ↕ 44,0%   rosto ocupa 28,4%
 *     30/09   ↔ 54,3%   ↕ 41,5%   rosto ocupa 31,8%
 *
 * Não é preferência vaga: é um alvo com 3% de dispersão. Sabendo onde o rosto
 * está na foto E onde ele deve ficar na capa, o enquadramento é conta, não ajuste
 * à mão — e é isso que faz a capa nascer quase pronta.
 *
 * O detector é o Vision da Apple, via um script Swift. Duas alternativas foram
 * descartadas: o cv2 5.0 desta máquina não traz mais CascadeClassifier nem os XML
 * do Haar, e o detector novo (YuNet) exigiria baixar um modelo ONNX para dentro
 * do repositório. O Vision não exige nada e é melhor que Haar.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'nativo/rosto.swift');
const base = require('./store/base.js');

/**
 * Detecta em LOTE.
 *
 * O `swift` leva ~1,9s só para subir, e analisar sete capas uma por uma custaria
 * 13s. Num lote, custa os mesmos 1,9s.
 */
function detectarVarios(arquivos) {
  // O detector é o Vision da Apple, pelo swift do Mac. No PC (Epic 005) não há: nenhum rosto, e o
  // enquadramento fica à mão — a tela nem mostra o botão lá.
  if (process.platform !== 'darwin') return {};
  const existentes = arquivos.filter((a) => a && fs.existsSync(a));
  if (!existentes.length) return {};

  let saida;
  try {
    saida = execFileSync('/usr/bin/swift', [SCRIPT, ...existentes], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      // Vídeo grande e lote grande podem passar do minuto; o padrão do execFileSync
      // é infinito, mas aqui um travamento cala a tela inteira.
      timeout: 120_000,
    });
  } catch (e) {
    throw new Error(`não consegui rodar o detector de rosto: ${e.message.split('\n')[0]}`);
  }

  const fora = {};
  for (const linha of saida.split('\n')) {
    if (!linha.trim()) continue;
    try {
      const r = JSON.parse(linha);
      fora[r.arquivo] = r;
    } catch {
      /* linha que não é JSON é ruído do compilador */
    }
  }
  return fora;
}

/**
 * O rosto PRINCIPAL de uma imagem: o maior, que é o do médico.
 * Foto de equipe tem vários; o maior é quem está na frente.
 */
function principal(resultado) {
  const rostos = (resultado?.rostos || []).filter((r) => r.confianca >= 0.5);
  if (!rostos.length) return null;
  return rostos.sort((a, b) => b.altura * b.largura - a.altura * a.largura)[0];
}

/**
 * Com cache no banco: detectar é caro (1,9s) e a resposta nunca muda para o mesmo
 * arquivo. A chave inclui tamanho e data de modificação — arquivo trocado no mesmo
 * caminho é arquivo novo.
 */
function comCache(arquivo) {
  if (!arquivo || !fs.existsSync(arquivo)) return null;
  const s = fs.statSync(arquivo);
  const chave = `${arquivo}|${s.size}|${Math.round(s.mtimeMs)}`;

  const guardado = base.consultarUm('SELECT dados FROM rosto_cache WHERE chave = ?', chave);
  if (guardado) {
    try {
      return JSON.parse(guardado.dados);
    } catch {
      /* cache corrompido: detecta de novo */
    }
  }

  const r = detectarVarios([arquivo])[arquivo] || null;
  const achado = r ? principal(r) : null;
  const registro = achado ? { ...achado, largura_px: r.largura, altura_px: r.altura } : null;

  base.executar(
    `INSERT INTO rosto_cache (chave, arquivo, dados) VALUES (?, ?, ?)
     ON CONFLICT(chave) DO UPDATE SET dados = excluded.dados`,
    chave,
    arquivo,
    JSON.stringify(registro),
  );
  return registro;
}

module.exports = { detectarVarios, principal, comCache };
