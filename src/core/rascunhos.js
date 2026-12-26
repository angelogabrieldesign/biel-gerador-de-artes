'use strict';

/**
 * Rascunho da peça em andamento (29/09/2026). Pergunta dele: "se eu já tiver gerado alguma
 * capa/estático/carrossel e precisar ir pro menu, salva o conteúdo feito? fica como rascunho? pq
 * se não, é para ficar". Não ficava: voltar ao painel e reabrir a MESMA demanda refazia os quadros
 * pela copy, e fechar o app perdia quadros, fotos, cortes e o antes e depois montado.
 *
 * Um arquivo por demanda (ou por cliente + modelo, sem demanda) em dados/rascunhos — a pasta de
 * dados, que sobrevive a fechar o app e vai para o outro computador pela sincronia. A tela grava
 * sozinha a cada mudança; gerar a peça NÃO apaga (ele pode voltar e gerar de novo); só "Começar do
 * zero" apaga. Gravação atômica: o arquivo antigo ou o novo, nunca metade.
 */

const fs = require('node:fs');
const path = require('node:path');

const pasta = () => require('./pastas.js').dados('rascunhos');

/** A chave do rascunho: a demanda manda; sem ela, cliente + modelo. Só letras, números e -. */
function chave({ tarefa, slug, modelo } = {}) {
  const limpo = (s) => String(s || '').replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 80);
  if (tarefa) return `tarefa-${limpo(tarefa)}`;
  if (slug && modelo) return `${limpo(slug)}-${limpo(modelo)}`;
  throw new Error('rascunho sem demanda precisa de cliente e modelo');
}

const arquivo = (c) => path.join(pasta(), `${c}.json`);

function salvar(dados, { agora = new Date() } = {}) {
  const c = chave(dados);
  fs.mkdirSync(pasta(), { recursive: true });
  const conteudo = JSON.stringify({ ...dados, salvoEm: agora.toISOString() });
  if (conteudo.length > 2_000_000) throw new Error('rascunho grande demais — foto embutida não entra, só o caminho');
  const tmp = `${arquivo(c)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, arquivo(c));
  return { chave: c, salvoEm: agora.toISOString() };
}

function ler(filtro) {
  const a = arquivo(chave(filtro));
  if (!fs.existsSync(a)) return null;
  try {
    return JSON.parse(fs.readFileSync(a, 'utf8'));
  } catch {
    return null; // arquivo estragado não trava a tela: é como se não houvesse rascunho
  }
}

function apagar(filtro) {
  fs.rmSync(arquivo(chave(filtro)), { force: true });
}

/** Os rascunhos guardados, do mais recente — para o painel mostrar o que está em andamento. */
function listar() {
  if (!fs.existsSync(pasta())) return [];
  return fs.readdirSync(pasta())
    .filter((f) => f.endsWith('.json'))
    .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(pasta(), f), 'utf8')); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => String(b.salvoEm).localeCompare(String(a.salvoEm)));
}

/**
 * De quem é o rascunho guardado: `null` (nenhum), `'lote'` ou `'dele'`. Arquivo que existe e não se
 * lê conta como dele — na dúvida, o lote não escreve por cima (Story 9.1a).
 */
function deQuem(filtro) {
  if (!fs.existsSync(arquivo(chave(filtro)))) return null;
  return ler(filtro)?.origem === 'lote' ? 'lote' : 'dele';
}

/**
 * O rascunho que o LOTE monta (Story 9.1a, 20/10/2026). Nunca escreve por cima do trabalho dele: o
 * rascunho do estúdio não tem `origem`, e qualquer um sem `origem: 'lote'` faz a gravação ser
 * RECUSADA, sem tocar no arquivo (Epic 009: nunca apagar trabalho dele). Rascunho que o próprio lote
 * gravou pode ser refeito. Ler e gravar não são atômicos juntos — o estúdio grava pelo mesmo
 * processo do app, e o lote roda pela CLI uma demanda por vez; a janela é de milissegundos.
 */
function salvarDoLote(dados, opcoes = {}) {
  if (deQuem(dados) === 'dele') return { recusado: true, motivo: 'já tem um rascunho seu' };
  return salvar({ ...dados, origem: 'lote' }, opcoes);
}

module.exports = { chave, salvar, salvarDoLote, deQuem, ler, apagar, listar };
