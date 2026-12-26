'use strict';

/**
 * A revisão pela CLI (Story 9.3a, 20/10/2026): `lote revisar | aprovar | desaprovar | pular | refazer`
 * e a decisão no `lote estado`. Parte roda no processo REAL da CLI (`node src/cli/index.js`), com base e
 * GERADOR_* temporários e o ClickUp falso (`testes-navegador/_clickup-falso.js`), que anota qualquer
 * escrita ou rede — o registro tem que sair vazio. O Refazer que prepara de verdade roda dentro do
 * teste, com o render falso (o processo real abriria o Playwright).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-revisao-cli-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const REPO = path.join(__dirname, '../templates');
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const a of ['tpl-capa-02.json', 'tpl-capa-02.html', 'tpl-capa-03.json', 'tpl-capa-03.html']) fs.copyFileSync(path.join(REPO, 'capa', a), path.join(TMP, 'templates', 'capa', a));

const base = require('../src/core/store/base.js');
const lotes = require('../src/core/lotes.js');
const rascunhos = require('../src/core/rascunhos.js');
const { cmdLote } = require('../src/cli/index.js');
const { prepararLote } = require('../src/core/preparar-demanda.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('rcli-ana', 'Dra. Ana Rcli', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'rcli-ana'");
for (const n of [1, 2, 3, 4, 5]) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/c${n}.jpg`);

const capa = (id) => ({ id, nome: `Capa ${id} | Dra. Ana Rcli`, status: 'a fazer', cliente: 'Dra. Ana Rcli', tipo: 'capa', titulo: `Título da ${id}` });
const DEMANDAS = { r1: capa('r1'), r2: capa('r2'), r3: capa('r3'), r4: { ...capa('r4'), tipo: 'reels' } };
const prep = {
  lerDemanda: async (t) => { if (!DEMANDAS[t]) throw new Error('404'); return structuredClone(DEMANDAS[t]); },
  alvoDoRosto: () => null,
  enquadrar: () => ({ ok: false, motivo: 'sem rosto' }),
  versaoParaRender: (c) => ({ caminho: c }),
  medidas: () => ({ largura: 3000, altura: 4000 }),
  renderizarModelo: async ({ modelo, telas, destino, nomeArquivo }) => {
    fs.mkdirSync(destino, { recursive: true });
    const arquivos = telas.map((_, i) => { const a = path.join(destino, nomeArquivo(i)); fs.writeFileSync(a, `png ${modelo.codigo}`); return a; });
    return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [] } };
  },
  abrirNavegador: async () => ({ close: async () => {} }),
  plataforma: 'darwin',
};

async function rodar(fn) {
  const linhas = [];
  const [log, err, codigo] = [console.log, console.error, process.exitCode];
  console.log = (...a) => linhas.push(a.join(' '));
  console.error = (...a) => linhas.push(a.join(' '));
  process.exitCode = undefined;
  try {
    await fn();
    return { saida: linhas.join('\n'), codigo: process.exitCode || 0 };
  } finally {
    console.log = log;
    console.error = err;
    process.exitCode = codigo;
  }
}

// o processo real da CLI, sem terminal (stdin fechado), com o ClickUp falso que anota tudo
const FALSO = path.join(TMP, 'clickup-falso.json');
const REGISTRO = path.join(TMP, 'clickup-registro.jsonl');
fs.writeFileSync(FALSO, JSON.stringify({ demandas: DEMANDAS }));
function cli(...args) {
  const r = spawnSync(process.execPath, [path.join(__dirname, '../src/cli/index.js'), 'lote', ...args], {
    env: { ...process.env, CLICKUP_FALSO: FALSO, CLICKUP_FALSO_REGISTRO: REGISTRO, NODE_OPTIONS: `--require ${path.join(__dirname, '../testes-navegador/_clickup-falso.js')}` },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  return { saida: `${r.stdout}${r.stderr}`, codigo: r.status };
}

let loteId;
test('preparo (dentro do teste) e `lote revisar` no processo real: situação, modelo, conferência, selo e decisão', async () => {
  const r = await prepararLote({ tarefas: ['r1', 'r2', 'r3', 'r4'] }, prep);
  loteId = r.lote.id;
  // a r2 com um erro de conferência gravado (foto pequena demais)
  const l = lotes.ler(loteId);
  l.demandas[1].conferencia = [{ gravidade: 'erro', card: 1, texto: 'A peça: a foto tem 500×700 e está ampliada 3.9× — vai sair borrada' }, { gravidade: 'aviso', card: 1, texto: 'A peça: a cor #ff0000 não é da paleta da marca' }];
  lotes.gravar(l);
  const v = cli('revisar', loteId);
  assert.equal(v.codigo, 0, v.saida);
  assert.match(v.saida, new RegExp(`lote ${loteId} · concluido · 0 de 4 revisada\\(s\\) · 0 aprovada\\(s\\)`));
  assert.match(v.saida, /✓ pronta · r1 · Capa r1 \| Dra\. Ana Rcli · [\d.]+ s · a rever\n\s+modelo tpl-capa-0\d — /);
  assert.match(v.saida, /card 1: c\d\.jpg · acervo do cliente \(foto escolhida pelo app\)/);
  assert.match(v.saida, /r2[^\n]*a rever[\s\S]*✕ conferência · card 1: A peça: a foto tem 500×700[\s\S]*⚠ conferência · card 1: A peça: a cor #ff0000/);
  assert.match(v.saida, /✗ precisa de você · r4[^\n]*a rever\n\s+tipo "reels"/);
});

test('`lote aprovar --todas-sem-erro` (processo real): não aprova a com erro e diz quantas ficaram e por quê', () => {
  const r = cli('aprovar', loteId, '--todas-sem-erro');
  assert.equal(r.codigo, 0, r.saida);
  assert.match(r.saida, /2 aprovada\(s\): r1, r3/);
  assert.match(r.saida, /2 ficaram de fora:\n\s+r2 — tem erro na conferência \(A peça: a foto tem 500×700[^\n]*\n\s+r4 — precisa de você/);
  assert.equal(lotes.ler(loteId).demandas[1].revisao, undefined);
  const misturado = cli('aprovar', loteId, '--todas-sem-erro', '--assim-mesmo');
  assert.equal(misturado.codigo, 1);
  assert.match(misturado.saida, /--assim-mesmo só vale com tarefas nomeadas/);
});

test('`aprovar` com erro recusa; `--assim-mesmo` antes ou depois da tarefa aprova e marca', () => {
  const sem = cli('aprovar', loteId, 'r2');
  assert.equal(sem.codigo, 1);
  assert.match(sem.saida, /✗ r2: tem 1 erro\(s\) na conferência/);
  const com = cli('aprovar', loteId, '--assim-mesmo', 'r2');
  assert.equal(com.codigo, 0, com.saida);
  assert.match(com.saida, /r2: aprovada assim mesmo/);
  assert.equal(lotes.ler(loteId).demandas[1].revisao.assimMesmoComErro, true);
  assert.match(cli('revisar', loteId).saida, /r2[^\n]*aprovada assim mesmo[\s\S]*aprovada com 1 erro\(s\), assim mesmo/);
});

test('`desaprovar` e `pular` (processo real), e `lote estado` mostra a decisão', () => {
  assert.match(cli('desaprovar', loteId, 'r1').saida, /r1: a rever/);
  assert.match(cli('pular', loteId, 'r3', 'r4').saida, /r3: pulada\n\s+r4: pulada/);
  const e = cli('estado', loteId);
  assert.match(e.saida, /✓ pronta · r1 [^\n]*· a rever/);
  assert.match(e.saida, /r2 [^\n]*· aprovada assim mesmo/);
  assert.match(e.saida, /r3 [^\n]*· pulada/);
  const v = cli('revisar', loteId);
  assert.match(v.saida, /3 de 4 revisada\(s\) · 1 aprovada\(s\)/);
  assert.equal(cli('desaprovar', loteId).codigo, 1, 'sem tarefa: diz o uso');
});

// o motivo (09/11/2026): --motivo "…" é o único com valor; o texto não pode virar tarefa
test('`desaprovar --motivo "…"` (processo real): o texto não vira tarefa e fica no histórico do lote', () => {
  const r = cli('desaprovar', loteId, 'r2', '--motivo', 'título sem respiro no topo');
  assert.equal(r.codigo, 0, r.saida);
  assert.match(r.saida, /r2: a rever/);
  assert.doesNotMatch(r.saida, /título sem respiro no topo:/, 'o motivo não foi lido como tarefa');
  assert.equal(lotes.ler(loteId).demandas[1].revisao.historico.at(-1).motivo, 'título sem respiro no topo');
});

test('`refazer` num rascunho dele, sem terminal e sem --sim (processo real): recusa e não toca em nada', () => {
  rascunhos.salvar({ tarefa: 'r1', slug: 'rcli-ana', modelo: 'tpl-capa-02', foto: '2', valores: { headline: 'dele' } });
  const antes = fs.readFileSync(lotes.arquivo(loteId), 'utf8');
  const r = cli('refazer', loteId, 'r1');
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /isso joga fora os seus ajustes — refazer mesmo\? — sem terminal, rode de novo com --sim/);
  assert.equal(rascunhos.ler({ tarefa: 'r1' }).valores.headline, 'dele');
  assert.equal(fs.readFileSync(lotes.arquivo(loteId), 'utf8'), antes);
});

test('`refazer` (dentro do teste): pergunta no terminal; "não" não muda nada, "sim" refaz com o próximo modelo', async () => {
  const nao = await rodar(() => cmdLote(['refazer', loteId, 'r1'], {}, { preparar: prep, perguntar: async () => false }));
  assert.match(nao.saida, /nada mudou/);
  assert.equal(rascunhos.deQuem({ tarefa: 'r1' }), 'dele');
  const antes = lotes.ler(loteId).demandas[0].modelo.codigo;
  const sim = await rodar(() => cmdLote(['refazer', loteId, 'r1'], {}, { preparar: prep, perguntar: async () => true }));
  assert.equal(sim.codigo, 0, sim.saida);
  const depois = lotes.ler(loteId).demandas[0];
  assert.notEqual(depois.modelo.codigo, antes);
  assert.match(sim.saida, new RegExp(`refeita: r1 · ${antes} → ${depois.modelo.codigo}`));
  assert.match(sim.saida, new RegExp(`modelo ${depois.modelo.codigo} — refeito com o próximo modelo: ${depois.modelo.codigo} \\(antes: ${antes}\\)`));
  assert.equal(rascunhos.deQuem({ tarefa: 'r1' }), 'lote');
  // acabaram os modelos de capa: recusa (agora pelo processo real, que não prepara nada)
  const fim = cli('refazer', loteId, 'r1');
  assert.equal(fim.codigo, 1);
  assert.match(fim.saida, /não há outro modelo do tipo que sirva a este cliente/);
  // --mesmo-modelo e --sim são de ligar: não comem a tarefa
  const mesmo = await rodar(() => cmdLote(['refazer', loteId, '--mesmo-modelo', 'r1'], {}, { preparar: prep }));
  assert.equal(mesmo.codigo, 0, mesmo.saida);
  assert.equal(lotes.ler(loteId).demandas[0].modelo.codigo, depois.modelo.codigo);
});

test('a trava vale para a CLI: lote preparando (pid vivo) recusa aprovar e refazer', async () => {
  const l = lotes.ler(loteId);
  Object.assign(l, { estado: 'preparando', pid: process.pid });
  lotes.gravar(l);
  const r = cli('aprovar', loteId, 'r1');
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /o lote está sendo preparado agora — espere terminar ou cancele/);
  assert.match(cli('refazer', loteId, 'r1', '--sim').saida, /o lote está sendo preparado agora/);
  Object.assign(l, { estado: 'concluido' });
  lotes.gravar(l);
});

test('nada foi escrito no ClickUp nem pedido à rede (o registro do falso está vazio), e nenhuma peça nasceu', () => {
  assert.equal(fs.existsSync(REGISTRO) ? fs.readFileSync(REGISTRO, 'utf8') : '', '');
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, 0);
});
