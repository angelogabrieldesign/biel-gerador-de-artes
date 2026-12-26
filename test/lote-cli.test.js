'use strict';

/**
 * A CLI do lote (Story 9.1a, 20/10/2026): `demandas` e `lote preparar`, com base e pastas isoladas
 * e ClickUp, Drive e navegador falsos. A CLI só formata; quem decide é o núcleo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-cli-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const REPO = path.join(__dirname, '../templates');
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const a of ['tpl-capa-02.json', 'tpl-capa-02.html']) fs.copyFileSync(path.join(REPO, 'capa', a), path.join(TMP, 'templates', 'capa', a));

const base = require('../src/core/store/base.js');
const { cmdDemandas, cmdLote, soltos } = require('../src/cli/index.js');
const { demandasAbertas } = require('../src/core/demandas.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('cli-ana', 'Dra. Ana Cli', 1)");
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('cli-beto', 'Dr. Beto Cli', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'cli-ana'");
base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, '/acervo/a.jpg', 'retrato', 0, 1)", ana.id);

const LISTA = [
  { id: 'd1', nome: '21/10 (Terça) Capa Reels | Dra. Ana Cli', status: 'a fazer', bloqueada: false, tipo: 'capa', cliente: 'Dra. Ana Cli', dataPostagem: '2026-10-21' },
  { id: 'd2', nome: '25/10 (Sábado) Carrossel | Dra. Ana Cli', status: 'em andamento', bloqueada: false, tipo: 'carrossel', cliente: 'Dra. Ana Cli', dataPostagem: '2026-10-25' },
  { id: 'd3', nome: '20/10 (Segunda) Reels | Dr. Beto Cli', status: 'revisão', bloqueada: true, tipo: 'reels', cliente: 'Dr. Beto Cli', dataPostagem: '2026-10-20' },
  { id: 'd4', nome: 'Plano de ação | Dr. Ninguém', status: 'a fazer', bloqueada: false, tipo: 'outro', cliente: 'Dr. Ninguém', dataPostagem: null },
];
const listaFalsa = (erro) => ({
  minhasDemandas: async () => { if (erro) throw new Error(erro); return { demandas: LISTA.map((x) => ({ ...x })), eu: { id: '1' } }; },
  tiposComModelo: () => ['capa', 'carrossel'],
});

/** Roda um comando e devolve o que ele imprimiu e o código de saída. */
async function rodar(fn) {
  const linhas = [];
  const log = console.log;
  const err = console.error;
  const codigo = process.exitCode;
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

test('demandas: cliente casado pelo núcleo, temModelo, bloqueadas entram com o status', async () => {
  const r = await demandasAbertas({}, listaFalsa());
  assert.deepEqual(r.demandas.map((x) => [x.id, x.slug, x.temModelo, x.bloqueada]), [
    ['d1', 'cli-ana', true, false], ['d2', 'cli-ana', true, false], ['d3', 'cli-beto', false, true], ['d4', null, false, false],
  ]);
});

test('demandas --json com --cliente, --ate e --tipo', async () => {
  const j = async (o) => JSON.parse((await rodar(() => cmdDemandas({ json: true, ...o }, listaFalsa()))).saida).map((x) => x.id);
  assert.deepEqual(await j({ cliente: 'cli-ana' }), ['d1', 'd2']);
  assert.deepEqual(await j({ ate: '2026-10-21' }), ['d1', 'd3'], 'sem data fica fora do filtro por data; o dia do --ate entra');
  assert.deepEqual(await j({ tipo: 'carrossel' }), ['d2']);
  assert.deepEqual(await j({ cliente: 'cli-ana', ate: '2026-10-24', tipo: 'capa' }), ['d1']);
});

test('demandas sem rede ou com token recusado: uma frase, código 1', async () => {
  const semRede = await rodar(() => cmdDemandas({}, listaFalsa('fetch failed')));
  assert.equal(semRede.codigo, 1);
  assert.match(semRede.saida, /^erro: sem conexão com o ClickUp/);
  const recusado = await rodar(() => cmdDemandas({}, listaFalsa('o token do ClickUp foi recusado')));
  assert.equal(recusado.codigo, 1);
  assert.match(recusado.saida, /recusou o token/);
});

test('os argumentos soltos não pegam o valor das opções', () => {
  assert.deepEqual(soltos(['preparar', 't1', '--tipo', 'capa', 't2', '--json']), ['preparar', 't1', 't2']);
});

const CAPA = { id: 'd1', nome: '21/10 (Terça) Capa Reels | Dra. Ana Cli', status: 'a fazer', cliente: 'Dra. Ana Cli', tipo: 'capa', titulo: 'O que muda no terceiro mês' };
const prepararFalso = {
  lerDemanda: async (t) => {
    if (t === 'd1') return { ...CAPA };
    if (t === 'd3') return { ...CAPA, id: 'd3', tipo: 'reels', status: 'revisão' };
    throw new Error('ClickUp respondeu 404');
  },
  alvoDoRosto: () => null,
  enquadrar: () => ({ ok: false, motivo: 'não achei rosto nesta foto' }),
  versaoParaRender: (c) => ({ caminho: c }),
  renderizarModelo: async ({ telas, destino, nomeArquivo }) => ({ arquivos: telas.map((_, i) => path.join(destino, nomeArquivo(i))), avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: true, ajustes: [] } }),
  abrirNavegador: async () => ({ close: async () => {} }),
  plataforma: 'darwin',
};

test('lote preparar <tarefas>: ✓/⚠/✗ por demanda, motivo, tempo, total e o arquivo do lote com os tempos', async () => {
  const r = await rodar(() => cmdLote(['preparar', 'd1', 'd3', 'zz'], {}, { preparar: prepararFalso }));
  assert.match(r.saida, /⚠ pronta com aviso · d1 · .* · \d+\.\d s/);
  assert.match(r.saida, /texto encolhido para caber/);
  assert.match(r.saida, /modelo tpl-capa-02 — primeiro do catálogo/);
  assert.match(r.saida, /card 1: a\.jpg · acervo do cliente \(foto escolhida pelo app\)/);
  assert.match(r.saida, /✗ precisa de você · d3[\s\S]*status "revisão"/);
  assert.match(r.saida, /✗ precisa de você · zz[\s\S]*etapa: puxar/);
  assert.match(r.saida, /3 demanda\(s\): 0 pronta\(s\), 1 com aviso, 2 precisam de você/);
  assert.match(r.saida, /média por etapa: puxar .* total/);
  const caminho = /lote \d{8}-\d{6}: (.+\.json)/.exec(r.saida)[1];
  const lote = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['aviso', 'precisa', 'precisa']);
  assert.ok(Number.isFinite(lote.demandas[0].tempos.fotos));
  assert.equal(r.codigo, 0);
});

test('lote preparar --cliente --ate: as demandas vêm da lista do núcleo', async () => {
  const lidas = [];
  const prep = { ...prepararFalso, lerDemanda: async (t) => { lidas.push(t); return { ...CAPA, id: t }; } };
  await rodar(() => cmdLote(['preparar', '--cliente', 'cli-ana', '--ate', '2026-10-24'], { cliente: 'cli-ana', ate: '2026-10-24' }, { lista: listaFalsa(), preparar: prep }));
  assert.deepEqual(lidas, ['d1']);
});

test('lote preparar com mais de 20: recusa antes de começar, dizendo quantas sobraram', async () => {
  let leu = false;
  const prep = { ...prepararFalso, lerDemanda: async () => { leu = true; return CAPA; } };
  const tarefas = Array.from({ length: 25 }, (_, i) => `t${i}`);
  const r = await rodar(() => cmdLote(['preparar', ...tarefas], {}, { preparar: prep }));
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /até 20 demandas e você pediu 25 — sobraram 5/);
  assert.equal(leu, false);
});

test('lote sem subcomando ou sem tarefas: diz o uso, código 1', async () => {
  assert.equal((await rodar(() => cmdLote([], {}))).codigo, 1);
  const r = await rodar(() => cmdLote(['preparar'], {}));
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /diga as tarefas/);
});

test('lerDemanda para o lote: 1 pedido (sem comentários), só GET, e devolve `atualizadaEm`', async () => {
  const clickup = require('../src/core/clickup.js');
  const pedidos = [];
  const fetchOriginal = global.fetch;
  const envOriginal = process.env.CLICKUP_API_KEY;
  process.env.CLICKUP_API_KEY = 'pk_teste_falso_123';
  global.fetch = async (url, init) => {
    pedidos.push([init?.method || 'GET', String(url)]);
    return { ok: true, text: async () => JSON.stringify({ id: 'abc', name: '21/10 Capa | Dra. Ana Cli', status: { status: 'a fazer' }, date_updated: '1760961600000', markdown_description: 'TÍTULO DA CAPA: Oi' }) };
  };
  try {
    const d = await clickup.lerDemanda('abc', { comentarios: false });
    assert.equal(d.atualizadaEm, new Date(1760961600000).toISOString());
    assert.equal(d.comentarios, null);
    assert.deepEqual(pedidos.map(([m]) => m), ['GET']);
    assert.equal(pedidos.length, 1);
    pedidos.length = 0;
    await clickup.lerDemanda('abc');
    assert.equal(pedidos.length, 2, 'o estúdio continua lendo os comentários');
  } finally {
    global.fetch = fetchOriginal;
    if (envOriginal === undefined) delete process.env.CLICKUP_API_KEY; else process.env.CLICKUP_API_KEY = envOriginal;
  }
});

// ── a fila pela CLI (Story 9.2a, 20/10/2026)
const lotes = require('../src/core/lotes.js');
const caminhoDoLote = (saida) => /lote \d{8}-\d{6}(?:-\d+)?: (.+\.json)/.exec(saida)[1];

test('lote preparar grava a fila e o `estado`; dois lotes seguidos (o mesmo segundo), dois arquivos', async () => {
  // um atrás do outro: `rodar` troca o console.log global e não aguenta dois ao mesmo tempo
  const a = await rodar(() => cmdLote(['preparar', 'd1'], {}, { preparar: prepararFalso }));
  const b = await rodar(() => cmdLote(['preparar', 'd1', 'd3'], {}, { preparar: prepararFalso }));
  const [la, lb] = [a, b].map((r) => JSON.parse(fs.readFileSync(caminhoDoLote(r.saida), 'utf8')));
  assert.notEqual(la.id, lb.id);
  assert.deepEqual(lb.tarefas, ['d1', 'd3']);
  assert.equal(lb.estado, 'concluido');
  assert.deepEqual(lb.demandas.map((d) => d.situacao), ['aviso', 'precisa']);
});

test('lote estado <id>: situação, motivo, avisos e tempo; diz quantas faltam e como continuar', async () => {
  const l = lotes.novo({ tarefas: ['d1', 'd3', 'd9'] });
  l.demandas[0] = { tarefa: 'd1', nome: 'Capa da Ana', situacao: 'aviso', motivo: null, avisos: ['texto encolhido para caber'], tempos: { total: 4200, puxar: 300 } };
  l.demandas[1] = { tarefa: 'd3', situacao: 'precisa', motivo: 'você abriu esta demanda no estúdio', avisos: [], tempos: {} };
  lotes.interromper(l);
  lotes.reservar(l);
  const r = await rodar(() => cmdLote(['estado', l.id], {}));
  assert.match(r.saida, new RegExp(`lote ${l.id} · interrompido`));
  assert.match(r.saida, /⚠ pronta com aviso · d1 · Capa da Ana · 4\.2 s/);
  assert.match(r.saida, /⚠ texto encolhido para caber/);
  // desde a 9.3a a linha termina com a decisão da revisão ("a rever" enquanto ele não decide)
  assert.match(r.saida, /⚠ pronta com aviso · d1 · Capa da Ana · 4\.2 s · a rever\n/);
  assert.match(r.saida, /✗ precisa de você · d3 · a rever\n\s+você abriu esta demanda no estúdio/);
  assert.match(r.saida, /· na fila · d9/);
  assert.match(r.saida, new RegExp(`faltam 1: lote continuar ${l.id}`));
  const sem = await rodar(() => cmdLote(['estado', 'nao-existe'], {}));
  assert.equal(sem.codigo, 1);
  const lista = await rodar(() => cmdLote(['estado'], {}));
  assert.match(lista.saida, new RegExp(l.id));
});

test('lote continuar <id>: só as que faltam; lote vivo em outro processo é recusado', async () => {
  const l = lotes.novo({ tarefas: ['d1', 'd3'] });
  l.demandas[0] = { tarefa: 'd1', situacao: 'pronta', tempos: { total: 1 } };
  lotes.interromper(l);
  lotes.reservar(l);
  const lidas = [];
  const prep = { ...prepararFalso, lerDemanda: async (t) => { lidas.push(t); return prepararFalso.lerDemanda(t); } };
  const r = await rodar(() => cmdLote(['continuar', l.id], {}, { preparar: prep }));
  assert.deepEqual(lidas, ['d3']);
  assert.match(r.saida, /continuando o lote .*: 1 demanda/);
  assert.equal(lotes.ler(l.id).estado, 'concluido');
  assert.match((await rodar(() => cmdLote(['continuar', l.id], {}))).saida, /não tem nada a preparar/);
  const vivo = lotes.novo({ tarefas: ['d1'] }); // pid deste processo, que está vivo
  lotes.reservar(vivo);
  const recusa = await rodar(() => cmdLote(['continuar', vivo.id], {}));
  assert.equal(recusa.codigo, 1);
  assert.match(recusa.saida, /está preparando agora \(pid \d+\) — espere ou cancele/);
});

test('Ctrl+C no meio do `lote preparar`: o lote fica interrompido, com a do meio de volta à fila', async () => {
  const { spawn } = require('node:child_process');
  const roteiro = `
    const { cmdLote } = require(${JSON.stringify(path.join(__dirname, '../src/cli/index.js'))});
    const capa = ${JSON.stringify(CAPA)};
    const prep = {
      lerDemanda: async (t) => { if (t === 'd2') { process.stdout.write('NO-MEIO\\n'); await new Promise((r) => setTimeout(r, 60000)); } return { ...capa, id: t }; },
      alvoDoRosto: () => null, enquadrar: () => ({ ok: false }), versaoParaRender: (c) => ({ caminho: c }), plataforma: 'darwin',
      renderizarModelo: async ({ telas }) => ({ arquivos: telas.map(() => 'x.png'), avisos: [], nota: { coube: true } }),
      abrirNavegador: async () => ({ close: async () => {} }),
    };
    cmdLote(['preparar', 'd1', 'd2', 'd3'], {}, { preparar: prep });`;
  const filho = spawn(process.execPath, ['-e', roteiro], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let saida = '';
  filho.stdout.on('data', (b) => { saida += b; if (/NO-MEIO/.test(saida)) filho.kill('SIGINT'); });
  filho.stderr.on('data', (b) => { saida += b; });
  const codigo = await new Promise((r) => filho.on('exit', r));
  assert.equal(codigo, 130, saida);
  const id = /lote (\S+) interrompido — continue com: lote continuar \1/.exec(saida)?.[1];
  assert.ok(id, saida);
  const g = lotes.ler(id);
  assert.equal(g.estado, 'interrompido');
  assert.deepEqual(g.demandas.map((d) => d.situacao), ['pronta', 'na fila', 'na fila']);
});
