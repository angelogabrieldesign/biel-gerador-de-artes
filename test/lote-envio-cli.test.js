'use strict';

/**
 * `lote enviar` pela CLI (Story 9.4a, AC 9, 20/10/2026), no processo REAL (`node src/cli/index.js lote
 * enviar …`) com o Drive e o ClickUp de mentira (`testes-navegador/_envio-falso.js`): nada sai desta
 * máquina, a chave do ClickUp é a de mentira, e o registro do falso conta cada pedido. O lote é preparado
 * e aprovado dentro do teste (render falso), como no `lote-revisao-cli.test.js`. O app não está aberto.
 *
 * O 429 espera de verdade (`setTimeout` de 1 s por tique); ENVIO_FALSO_SEGUNDO_MS encurta o segundo.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn, execFileSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-envio-cli-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const n of ['tpl-capa-02', 'tpl-capa-03']) for (const ext of ['json', 'html']) fs.writeFileSync(path.join(TMP, 'templates', 'capa', `${n}.${ext}`), execFileSync('git', ['show', `HEAD:templates/capa/${n}.${ext}`], { cwd: path.join(__dirname, '..') }));

const base = require('../src/core/store/base.js');
const lotes = require('../src/core/lotes.js');
const revisao = require('../src/core/revisao.js');
const { prepararLote } = require('../src/core/preparar-demanda.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('ecli-ana', 'Dra. Ana Ecli', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'ecli-ana'");
for (let n = 1; n <= 6; n++) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/c${n}.jpg`);

const capa = (id) => ({ id, nome: `21/10 Capa Reels ${id} | Dra. Ana Ecli`, status: 'a fazer', cliente: 'Dra. Ana Ecli', tipo: 'capa', titulo: `Título da ${id}` });
const prep = (demandas) => ({
  lerDemanda: async (t) => structuredClone(demandas[t]),
  alvoDoRosto: () => null,
  enquadrar: () => ({ ok: false, motivo: 'sem rosto' }),
  versaoParaRender: (c) => ({ caminho: c }),
  medidas: () => ({ largura: 3000, altura: 4000 }),
  renderizarModelo: async ({ modelo, telas, destino, nomeArquivo }) => {
    fs.mkdirSync(destino, { recursive: true });
    const arquivos = telas.map((_, i) => { const a = path.join(destino, nomeArquivo(i)); fs.writeFileSync(a, `png ${modelo.codigo} ${destino}`); return a; });
    return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [] } };
  },
  abrirNavegador: async () => ({ close: async () => {} }),
  plataforma: 'darwin',
});

/** Um lote preparado e aprovado (menos as de `semAprovar`), e a configuração do falso. */
async function loteDe(ids, { semAprovar = [] } = {}) {
  const demandas = Object.fromEntries(ids.map((t) => [t, capa(t)]));
  const r = await prepararLote({ tarefas: ids }, prep(demandas));
  for (const t of ids) if (!semAprovar.includes(t)) assert.equal(revisao.aprovar(r.lote.id, t).ok, true);
  return { id: r.lote.id, demandas };
}

const CONFIG = path.join(TMP, 'envio-falso.json');
const REGISTRO = path.join(TMP, 'envio-registro.jsonl');
function configurar(demandas, extra = {}) {
  const tarefas = Object.fromEntries(Object.entries(demandas).map(([t, d]) => [t, { name: d.nome, custom_fields: [{ id: '00000000-0000-4000-8000-000000000001', value: [{ id: 77, username: 'Copy Exemplo' }] }], creator: { id: 5 }, assignees: [{ id: 1 }] }]));
  const atual = fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {};
  fs.writeFileSync(CONFIG, JSON.stringify({ ...atual, ...extra, tarefas: { ...(atual.tarefas || {}), ...tarefas } }));
}
const ENV = { ...process.env, ENVIO_FALSO: CONFIG, ENVIO_FALSO_REGISTRO: REGISTRO, ENVIO_FALSO_SEGUNDO_MS: '2', NODE_OPTIONS: `--require ${path.join(__dirname, '../testes-navegador/_envio-falso.js')}` };
const ARGS = [path.join(__dirname, '../src/cli/index.js'), 'lote', 'enviar'];
const registro = () => (fs.existsSync(REGISTRO) ? fs.readFileSync(REGISTRO, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
function cli(...args) {
  const antes = registro().length;
  const r = spawnSync(process.execPath, [...ARGS, ...args], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  return { saida: `${r.stdout}${r.stderr}`, codigo: r.status, eventos: registro().slice(antes) };
}
const pedidos = (eventos, t, passo) => eventos.filter((e) => e.tipo === 'clickup' && e.caminho.startsWith(`/task/${t}`) && (!passo || e.passo === passo));
const escritas = (eventos) => eventos.filter((e) => e.tipo === 'clickup' && e.metodo !== 'GET');

test('`lote enviar --avisar` (processo real): 5 demandas — uma sem aprovação, uma que cai no Drive, 429 duas vezes, 429 que esgota e uma normal', async () => {
  const ids = ['nrm1', 'sem1', 'drv1', 'qd21', 'qes1'];
  const { id, demandas } = await loteDe(ids, { semAprovar: ['sem1'] });
  configurar(demandas, { clickup429: { qd21: { comentario: 2 }, qes1: { status: 4 } }, drive: { falharArquivo: { drv1: 'o upload caiu no meio' } } });
  const r = cli(id, '--avisar');
  assert.equal(r.codigo, 1, r.saida); // uma falhou: o código diz
  assert.match(r.saida, /enviando as aprovadas do lote \S+, uma por vez — avisando a copy de cada uma/);
  assert.match(r.saida, /relatório do envio · lote \S+ · concluido/);
  assert.match(r.saida, /✓ nrm1 · 21\/10 Capa Reels nrm1 \| Dra\. Ana Ecli\n\s+enviada \(nova\) · copy avisada: Copy Exemplo\n\s+📁 https:\/\/drive\.google\.com\/drive\/folders\/pasta-dra-ana-ecli-2026-10-21/);
  assert.match(r.saida, /– sem1 [^\n]*\n\s+não enviada: não foi aprovada \(a rever\)/);
  assert.match(r.saida, /✗ drv1 [^\n]*\n\s+falhou na etapa "Drive": o upload caiu no meio/);
  assert.match(r.saida, /✓ qd21 [^\n]*\n\s+enviada \(nova\) · copy avisada: Copy Exemplo/);
  assert.match(r.saida, /⚠ qes1 [^\n]*\n\s+enviada, sem aviso à copy — ClickUp: status: o ClickUp seguiu limitando os pedidos \(429\) depois de 3 esperas/);
  assert.match(r.saida, /5 demanda\(s\): 3 enviada\(s\) \(2 com a copy avisada, 1 sem aviso\), 1 falharam, 1 não enviada\(s\)/);
  assert.match(r.saida, new RegExp(`tentar de novo \\(da etapa em que parou\\): lote enviar ${id} --falhas --avisar`));
  // o registro do falso: comentário da qd21 pedido 3× (2 × 429), escrito uma vez; nada da sem1; drv1 sem escrita
  assert.deepEqual(pedidos(r.eventos, 'qd21', 'comentario').map((e) => e.resposta), [429, 429, 200]);
  assert.deepEqual(pedidos(r.eventos, 'qes1', 'status').map((e) => e.resposta), [429, 429, 429, 429]);
  assert.equal(pedidos(r.eventos, 'sem1').length, 0);
  assert.equal(escritas(pedidos(r.eventos, 'drv1')).length, 0, 'Drive caiu: nada escrito no ClickUp');
  assert.equal(r.eventos.filter((e) => e.op === 'resolverDestino').length, 1, 'a pasta resolvida uma vez (mesmo cliente, mesmo dia)');
  const l = lotes.ler(id);
  assert.equal(l.envio.estado, 'concluido');
  assert.equal(l.demandas.find((d) => d.tarefa === 'qes1').envio.ciclo.comentario, 'feito');

  // `lote estado` mostra o envio
  const e = spawnSync(process.execPath, [path.join(__dirname, '../src/cli/index.js'), 'lote', 'estado', id], { env: ENV, encoding: 'utf8' });
  assert.match(`${e.stdout}`, /envio · concluido · avisando a copy\n[\s\S]*✗ drv1[\s\S]*tentar de novo/);

  // --falhas: sobe a do Drive e completa o ClickUp da esgotada — sem comentário duplicado
  configurar(demandas, { drive: {} });
  const f = cli(id, '--falhas', '--avisar');
  assert.equal(f.codigo, 0, f.saida);
  assert.deepEqual(f.eventos.filter((x) => x.op === 'enviarArquivo').map((x) => x.nome), ['21 - 21-10-2026 Capa Reels drv1 - Dra. Ana Ecli.png']);
  assert.deepEqual(pedidos(f.eventos, 'qes1').map((x) => x.passo), ['status', 'responsavel']);
  assert.equal(pedidos(f.eventos, 'nrm1').length + pedidos(f.eventos, 'qd21').length, 0, 'as enviadas não são tocadas');
  assert.match(f.saida, /5 demanda\(s\): 4 enviada\(s\) \(4 com a copy avisada, 0 sem aviso\), 0 falharam, 1 não enviada\(s\)/);
  const todos = registro();
  for (const t of ['nrm1', 'drv1', 'qd21', 'qes1']) assert.equal(pedidos(todos, t, 'comentario').filter((x) => x.resposta === 200).length, 1, `um comentário só na ${t}`);
});

test('sem `--avisar` (processo real): sobe, e o registro do ClickUp não tem escrita nenhuma', async () => {
  const { id, demandas } = await loteDe(['sav1', 'sav2']);
  configurar(demandas);
  const r = cli(id);
  assert.equal(r.codigo, 0, r.saida);
  assert.match(r.saida, /sem avisar a copy \(--avisar avisa\)/);
  assert.match(r.saida, /⚠ sav1 [^\n]*\n\s+enviada, sem aviso à copy — sem aviso à copy \(rode com --avisar\)/);
  assert.deepEqual(escritas(r.eventos), []);
  assert.equal(r.eventos.filter((e) => e.op === 'enviarArquivo').length, 2);
  // depois, `--falhas --avisar` faz só o ClickUp delas
  const f = cli(id, '--avisar', '--falhas');
  assert.equal(f.eventos.filter((e) => e.op === 'enviarArquivo').length, 0, 'não sobe de novo');
  assert.deepEqual(escritas(f.eventos).map((e) => `${e.passo} ${e.caminho}`), ['comentario /task/sav1/comment', 'status /task/sav1', 'responsavel /task/sav1', 'comentario /task/sav2/comment', 'status /task/sav2', 'responsavel /task/sav2']);
});

test('recusas pela CLI: sem id, sem aprovada, envio vivo — código 1', async () => {
  assert.match(cli().saida, /diga o lote: lote enviar <id>/);
  const { id, demandas } = await loteDe(['rec1'], { semAprovar: ['rec1'] });
  configurar(demandas);
  const r = cli(id, '--avisar');
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /erro: nenhuma demanda aprovada — revise primeiro/);
  assert.deepEqual(r.eventos, []);
});

test('Ctrl+C no meio (processo real): para depois da em curso, código 130, envio `interrompido`; `lote enviar` termina', async () => {
  const { id, demandas } = await loteDe(['ctl1', 'ctl2', 'ctl3']);
  // a ctl2 espera o ClickUp (429 no comentário): o Ctrl+C chega no meio da espera e corta na hora
  configurar(demandas, { clickup429: { ctl2: { comentario: 2 } } });
  const filho = spawn(process.execPath, [...ARGS, id, '--avisar'], { env: { ...ENV, ENVIO_FALSO_SEGUNDO_MS: '40' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let saida = '';
  let mandou = false;
  filho.stdout.on('data', (b) => { saida += b; if (!mandou && /✓ ctl1/.test(saida)) { mandou = true; setTimeout(() => filho.kill('SIGINT'), 150); } });
  filho.stderr.on('data', (b) => { saida += b; });
  const codigo = await new Promise((r) => filho.on('exit', r));
  assert.equal(codigo, 130, saida);
  assert.match(saida, new RegExp(`envio do lote ${id} interrompido — retome com: lote enviar ${id} --avisar`));
  const l = lotes.ler(id);
  assert.equal(l.envio.estado, 'interrompido');
  assert.deepEqual(l.demandas.map((d) => d.envio.situacao), ['enviada', 'enviada', 'na fila']);
  assert.equal(l.demandas[1].envio.ciclo.comentario, 'pendente', 'a espera foi cortada antes do comentário');
  const r = cli(id, '--avisar');
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(r.eventos.filter((e) => e.op === 'enviarArquivo').length, 1, 'só a ctl3 sobe');
  assert.equal(pedidos(r.eventos, 'ctl2').length, 0, 'a enviada sem aviso é do --falhas');
  const f = cli(id, '--falhas', '--avisar');
  // o 429 que sobrou da 1ª rodada ainda responde uma vez: o que conta é o comentário ESCRITO (200), um só
  assert.deepEqual(escritas(f.eventos).filter((e) => e.resposta === 200).map((e) => e.passo), ['comentario', 'status', 'responsavel']);
  assert.equal(pedidos(registro(), 'ctl2', 'comentario').filter((x) => x.resposta === 200).length, 1);
});

test('nada saiu desta máquina e nada foi ao Drive de verdade', () => {
  assert.deepEqual(registro().filter((e) => e.tipo === 'rede' || e.op === 'RECUSADO'), []);
});
