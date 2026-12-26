'use strict';

/**
 * Copia para `destino` só os modelos VERSIONADOS no git (26/09/2026).
 *
 * Os testes copiavam a pasta real de modelos, e ele usa o app: o Card 02 que ele apagou (lixeira)
 * e o tpl-card-03 que ele criou mudavam o "próximo código livre" que os testes esperam. O
 * catálogo dos testes é o do repositório; o que ele cria e apaga não entra.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

function copiarModelosDoGit(destino) {
  // A pasta de DADOS dos testes também é temporária (29/09/2026): o rascunho da tela grava sozinho,
  // e os testes que abriam o app com os dados reais deixaram rascunhos nos dados dele (o do teste
  // do remover fundo, com o ícone). Quem precisa dos reais pede com QA_DADOS_REAIS=1.
  if (!process.env.QA_DADOS_REAIS && !process.env.GERADOR_RAIZ_DADOS) {
    const dados = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'qa-dados-'));
    process.env.GERADOR_RAIZ_DADOS = dados;
    process.on('exit', () => { try { fs.rmSync(dados, { recursive: true, force: true }); } catch { /* temporária */ } });
  }
  const arquivos = execFileSync('git', ['ls-files', 'templates'], { cwd: RAIZ, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const rel of arquivos) {
    const alvo = path.join(destino, path.relative('templates', rel));
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    // A versão COMMITADA, não a do disco (29/09/2026): no Mac a pasta de modelos do app É a do
    // repositório, e ele editou o Carrossel 01 no app — o arquivo versionado mudou no disco e três
    // testes quebraram com a edição dele. O teste roda sobre o que está no git; o que ele faz no
    // app não entra.
    fs.writeFileSync(alvo, execFileSync('git', ['show', `HEAD:${rel}`], { cwd: RAIZ, maxBuffer: 64 * 1024 * 1024 }));
  }
}

/**
 * Uma pasta temporária com os modelos do git, já apontada em GERADOR_TEMPLATES (29/09/2026). Os
 * testes de tela que abriam o app sobre a pasta REAL passavam por sorte: ele editou o Carrossel 01
 * no app (escondeu a logo do modelo) e o qa-soltos, que arrasta essa logo, quebrou inteiro.
 */
function usarModelosDoGit() {
  const os = require('node:os');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-modelos-'));
  copiarModelosDoGit(pasta);
  process.env.GERADOR_TEMPLATES = pasta;
  // E a pasta de DADOS (29/09/2026): o rascunho da tela grava lá sozinho, e as metades do antes e
  // depois, os downloads e as fontes baixadas também — teste nunca escreve nos dados dele.
  // QA_DADOS_REAIS=1 mantém a real (o teste do remover fundo usa o modelo já baixado nela).
  if (!process.env.QA_DADOS_REAIS && !process.env.GERADOR_RAIZ_DADOS) process.env.GERADOR_RAIZ_DADOS = pasta;
  // A BASE também vai numa cópia (29/09/2026). Estes testes abriam o app na base REAL: com os
  // modelos numa pasta temporária, a sincronia gravou os caminhos dela na base dele, e a pasta
  // some no fim do teste. A cópia protege os modelos e as peças dele de qualquer teste.
  if (!process.env.GERADOR_BASE) {
    const { execSync } = require('node:child_process');
    const real = path.join(os.homedir(), 'Library/Application Support/Biel/base.db');
    const copia = path.join(pasta, 'base.db');
    if (fs.existsSync(real)) {
      try { execSync(`sqlite3 "${real}" "PRAGMA wal_checkpoint(TRUNCATE);"`); } catch { /* copia assim mesmo */ }
      fs.copyFileSync(real, copia);
    }
    process.env.GERADOR_BASE = copia;
  }
  process.on('exit', () => { try { fs.rmSync(pasta, { recursive: true, force: true }); } catch { /* temporária */ } });
  return pasta;
}

module.exports = { copiarModelosDoGit, usarModelosDoGit };
