'use strict';

/**
 * O envio das aprovadas no app (Story 9.4b, AC 1): o processo filho DE VERDADE (`lote-trabalhador.js`),
 * subido por `lote-no-app.js` em Node puro. Um filho por vez (enviar com o lote preparando, ou preparar
 * com o envio em curso, recusa com a frase da trava), a recusa do núcleo que volta como frase, o cede a
 * vez, o cancelar, o aviso do sistema do fim, o app fechado no meio (interrompido, do DISCO) e o
 * descartar.
 *
 * SEGURANÇA: o filho carrega `testes-navegador/_envio-falso.js` por NODE_OPTIONS — Drive e ClickUp de
 * mentira, `gws`/`drive-api.js` recusados, qualquer host de fora bloqueado, chave do ClickUp falsa. O
 * registro do falso é conferido no fim: nada saiu desta máquina. Este processo (o "principal") nunca
 * chama o Drive nem o ClickUp: o `fetch` e o `gws` também são recusados aqui.
 */

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-envio-app-'));
const CONFIG = path.join(TMP, 'envio-falso.json');
const REGISTRO = path.join(TMP, 'envio-registro.jsonl');
const DADOS_FALSOS = path.join(TMP, 'lote-falso.json');
Object.assign(process.env, {
  GERADOR_BASE: path.join(TMP, 'base.db'),
  GERADOR_RAIZ_DADOS: TMP,
  GERADOR_SAIDA: path.join(TMP, 'saida'),
  GERADOR_TEMPLATES: path.join(TMP, 'templates'),
  GERADOR_LOTE_FALSO: path.join(__dirname, 'fixtures', 'lote-falso.js'),
  LOTE_FALSO_DADOS: DADOS_FALSOS,
  // só o FILHO lê isto ao nascer (o NODE_OPTIONS deste processo já foi lido): o falso entra lá
  NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require ${JSON.stringify(path.join(__dirname, '..', 'testes-navegador', '_envio-falso.js'))}`.trim(),
  ENVIO_FALSO: CONFIG,
  ENVIO_FALSO_REGISTRO: REGISTRO,
  ENVIO_FALSO_SEGUNDO_MS: '40',
});
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
// este processo também não fala com ninguém de fora
globalThis.fetch = async (alvo) => { throw new Error(`rede bloqueada no teste: ${alvo}`); };
{
  const cp = require('node:child_process');
  for (const fn of ['execFileSync', 'execFile', 'spawnSync']) {
    const original = cp[fn];
    cp[fn] = function (cmd, args, ...resto) {
      if (/\bgws\b|drive-api\.js/.test([cmd, ...(Array.isArray(args) ? args : [])].map(String).join(' '))) throw new Error('Drive de verdade bloqueado no teste');
      return original.call(this, cmd, args, ...resto);
    };
  }
}
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const ext of ['json', 'html']) fs.writeFileSync(path.join(TMP, 'templates', 'capa', `tpl-capa-02.${ext}`), execFileSync('git', ['show', `HEAD:templates/capa/tpl-capa-02.${ext}`], { cwd: path.join(__dirname, '..') }));

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const lotes = require('../src/core/lotes.js');
const revisao = require('../src/core/revisao.js');
const { prepararLote } = require('../src/core/preparar-demanda.js');
const { criar } = require('../src/ui/lote-no-app.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('app-ana', 'Dra. Ana App', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'app-ana'");
for (let n = 1; n <= 12; n++) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/a${n}.jpg`);
modelos.sincronizar();

const CAMPO_COPY = '00000000-0000-4000-8000-000000000001';
const capa = (id) => ({ id, nome: `24/10 Capa ${id} | Dra. Ana App`, status: 'a fazer', cliente: 'Dra. Ana App', tipo: 'capa', titulo: `Título da ${id}` });
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

const prep = {
  baixarFoto: () => { throw new Error('sem Drive no teste'); },
  metadados: () => ({ mimeType: 'image/jpeg', size: 10 }),
  listarArquivos: () => { throw new Error('sem pasta no teste'); },
  jaUsadas: () => ({}),
  alvoDoRosto: () => null,
  enquadrar: () => ({ ok: false, motivo: 'sem rosto' }),
  versaoParaRender: (c) => ({ caminho: c }),
  medidas: () => ({ largura: 3000, altura: 4000 }),
  renderizarModelo: async ({ modelo, telas, destino, nomeArquivo }) => {
    fs.mkdirSync(destino, { recursive: true });
    const arquivos = telas.map((t, i) => { const a = path.join(destino, nomeArquivo(i)); fs.writeFileSync(a, `png ${modelo.codigo} ${destino} ${i}`); return a; });
    return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [] } };
  },
  abrirNavegador: async () => ({ close: async () => {} }),
  plataforma: 'darwin',
  esperar: async () => {},
};

let seq = 0;
/** Um lote preparado de verdade (render falso) e aprovado; o ClickUp do falso conhece as tarefas. */
async function loteAprovado(decisoes, config = {}) {
  const pre = `n${++seq}`;
  const tarefas = decisoes.map((_, i) => `${pre}x${i}`);
  const demandas = Object.fromEntries(tarefas.map((t) => [t, capa(t)]));
  const r = await prepararLote({ tarefas }, { ...prep, lerDemanda: async (t) => structuredClone(demandas[t]) });
  decisoes.forEach((d, i) => { if (d === 'aprovada') assert.equal(revisao.aprovar(r.lote.id, tarefas[i]).ok, true); });
  fs.writeFileSync(CONFIG, JSON.stringify({
    tarefas: Object.fromEntries(tarefas.map((t) => [t, { name: demandas[t].nome, custom_fields: [{ id: CAMPO_COPY, value: [{ id: 77, username: 'Copy Exemplo' }] }], creator: { id: 5 }, assignees: [{ id: 1 }] }])),
    ...config,
  }));
  return { id: r.lote.id, tarefas, demandas };
}

function principal() {
  const conta = { eventos: [], avisos: [] };
  const fila = criar({
    avisar: (e) => conta.eventos.push(structuredClone(e)),
    fotografar: async () => ({ png: Buffer.from('PNG'), ajustes: [], medidas: null }),
    reduzir: async (c) => ({ caminho: c, aviso: null }),
    conferirClickUp: async () => {},
    notificar: (a) => conta.avisos.push(a),
  });
  return { fila, conta };
}
const abertos = [];
after(() => { for (const f of abertos) f.encerrar(); });

async function esperarFim(fila, limite = 30000) {
  const t0 = Date.now();
  while (fila.estado().rodando) {
    if (Date.now() - t0 > limite) throw new Error('o envio não terminou');
    await dorme(30);
  }
  return fila.estado().lote;
}
const registro = () => (fs.existsSync(REGISTRO) ? fs.readFileSync(REGISTRO, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const comentarios = (t) => registro().filter((e) => e.tipo === 'clickup' && e.passo === 'comentario' && e.resposta === 200 && e.caminho.includes(t)).length;

test('o filho envia: avisa a copy (a tela sempre avisa), um filho por vez com a frase da trava, e UM aviso do sistema no fim', async () => {
  // o 429 na leitura da 1ª tarefa segura o envio uns instantes: dá tempo de pedir as outras coisas
  const pre = `n${seq + 1}x0`;
  const { id, tarefas: [a, b, p] } = await loteAprovado(['aprovada', 'aprovada', 'pulada'], { clickup429: { [pre]: { tarefa: 1 } } });
  const { fila, conta } = principal();
  abertos.push(fila);
  const e = await fila.enviar({ id });
  assert.equal(e.rodando, true);
  assert.equal(e.modo, 'enviar');
  // um filho por vez: preparar, continuar, refazer e enviar de novo recusam com a frase da trava
  const trava = /o lote está sendo enviado agora — espere terminar ou cancele/;
  await assert.rejects(fila.iniciar({ tarefas: ['zz'] }), trava);
  await assert.rejects(fila.continuar(id), trava);
  await assert.rejects(fila.refazer({ id, tarefa: a }), trava);
  await assert.rejects(fila.enviar({ id }), trava);
  // o 429 aparece na tela enquanto espera
  for (let i = 0; i < 200 && !conta.eventos.some((x) => /esperando o ClickUp liberar \(retoma em \d+ s\)/.test(x.lote?.envio?.aguardando || '')); i++) await dorme(20);
  assert.ok(conta.eventos.some((x) => /esperando o ClickUp liberar/.test(x.lote?.envio?.aguardando || '')), 'a espera do 429 foi publicada');
  const lote = await esperarFim(fila);
  assert.equal(lote.envio.estado, 'concluido');
  assert.equal(lote.envio.avisar, true, 'na tela a copy é sempre avisada');
  assert.deepEqual(lote.demandas.map((d) => d.envio.situacao), ['enviada', 'enviada', 'nao-enviada']);
  assert.equal(comentarios(a), 1);
  assert.equal(comentarios(b), 1);
  assert.equal(comentarios(p), 0);
  assert.deepEqual(conta.avisos.map((x) => x.corpo), ['Envio concluído: 2 enviadas']);
  assert.equal(conta.eventos.at(-1).rodando, false);
  assert.equal(conta.eventos.at(-1).modo, null);
  // do disco: o estado parado mostra o envio gravado
  assert.equal(fila.estado().lote.envio.estado, 'concluido');
});

test('as recusas do núcleo voltam como frase e nada é gravado: nenhuma aprovada; nada a enviar; lote pela metade', async () => {
  const { id } = await loteAprovado(['pulada', null]);
  const antes = fs.readFileSync(lotes.arquivo(id), 'utf8');
  const { fila } = principal();
  abertos.push(fila);
  await assert.rejects(fila.enviar({ id }), /nenhuma demanda aprovada — revise primeiro/);
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), antes);
  assert.equal(fila.estado().rodando, false);
  const b = await loteAprovado(['aprovada']);
  await fila.enviar({ id: b.id });
  await esperarFim(fila);
  await assert.rejects(fila.enviar({ id: b.id }), /nada a enviar: as aprovadas já foram/);
  const l = lotes.ler(b.id);
  lotes.gravar({ ...l, estado: 'preparando', pid: 999999, computador: lotes.computador() });
  await assert.rejects(fila.enviar({ id: b.id }), /ficou pela metade/);
  lotes.gravar(l);
});

test('enviar com um lote preparando recusa ("já tem um lote preparando")', async () => {
  const { id } = await loteAprovado(['aprovada']);
  fs.writeFileSync(DADOS_FALSOS, JSON.stringify({ demandas: { q1: capa('q1') }, demorarMs: 600 }));
  const { fila } = principal();
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['q1'] });
  await assert.rejects(fila.enviar({ id }), /já tem um lote preparando — espere ou cancele/);
  await esperarFim(fila);
});

test('cede a vez: com ele gerando, a próxima demanda não começa; Cancelar para e as que faltam ficam "não enviada"', async () => {
  const { id } = await loteAprovado(['aprovada', 'aprovada', 'aprovada']);
  const { fila, conta } = principal();
  abertos.push(fila);
  fila.ocupar(); // ele apertou "Gerar" antes
  await fila.enviar({ id });
  for (let i = 0; i < 200 && !conta.eventos.some((x) => x.lote?.envio?.aguardando === 'esperando você terminar de gerar ou enviar'); i++) await dorme(20);
  const agora = fila.estado().lote;
  assert.equal(agora.envio.aguardando, 'esperando você terminar de gerar ou enviar');
  assert.deepEqual(agora.demandas.map((d) => d.envio.situacao), ['na fila', 'na fila', 'na fila'], 'nenhuma começou');
  fila.cancelar();
  const lote = await esperarFim(fila);
  fila.liberar();
  assert.equal(lote.envio.estado, 'cancelado');
  assert.deepEqual(lote.demandas.map((d) => d.envio.situacao), ['nao-enviada', 'nao-enviada', 'nao-enviada']);
  assert.match(conta.avisos.at(-1).corpo, /^Envio cancelado: 0 enviadas/);
});

test('fechar o app no meio: o envio fica `interrompido` (do disco), o que subiu fica; "descartar" marca as que faltavam e não toca nas enviadas', async () => {
  // a 2ª demanda espera o ClickUp (429 três vezes no comentário): o app fecha durante a espera
  const pre = `n${seq + 1}`;
  const { id, tarefas: [a, b, c] } = await loteAprovado(['aprovada', 'aprovada', 'aprovada'], { clickup429: { [`${pre}x1`]: { comentario: 3 } } });
  process.env.ENVIO_FALSO_SEGUNDO_MS = '200';
  const { fila, conta } = principal();
  abertos.push(fila);
  try {
    await fila.enviar({ id });
    for (let i = 0; i < 400 && !/retoma em/.test(fila.estado().lote?.envio?.aguardando || ''); i++) await dorme(20);
  } finally {
    process.env.ENVIO_FALSO_SEGUNDO_MS = '40';
  }
  const pid = fila.pid();
  fila.encerrar();
  for (let i = 0; i < 100 && lotes.pidVivo(pid); i++) await dorme(20);
  assert.equal(lotes.pidVivo(pid), false, 'nenhum filho órfão');
  await dorme(100);
  let l = lotes.ler(id);
  assert.equal(l.envio.estado, 'interrompido');
  const sit = Object.fromEntries(l.demandas.map((d) => [d.tarefa, d.envio.situacao]));
  assert.deepEqual(sit, { [a]: 'enviada', [b]: 'enviada', [c]: 'na fila' }, 'a do meio subiu ao Drive: enviada, sem aviso — nunca volta à fila');
  assert.equal(l.demandas[1].envio.drive, true);
  assert.equal(conta.avisos.length, 0, 'interrompido não avisa');
  // descartar
  const { fila: depois } = principal();
  abertos.push(depois);
  const enviadaAntes = JSON.stringify(l.demandas[0].envio);
  depois.descartarEnvio(id);
  l = lotes.ler(id);
  assert.equal(l.envio.estado, 'cancelado');
  assert.equal(JSON.stringify(l.demandas[0].envio), enviadaAntes, 'a enviada não muda');
  assert.equal(l.demandas[2].envio.situacao, 'nao-enviada');
  assert.throws(() => depois.descartarEnvio(id), /não parou no meio/);
  // depois do descarte, "avisar a copy" da do meio: só o ClickUp dela, sem comentário duplicado
  await depois.enviarFalhas({ id, so: [b] });
  const fim = await esperarFim(depois);
  assert.equal(fim.demandas[1].envio.situacao, 'enviada');
  assert.equal(comentarios(b), 1, 'um comentário só');
  assert.equal(registro().filter((e) => e.tipo === 'drive' && e.op === 'enviarArquivo' && e.nome.includes(b)).length, 1, 'não subiu de novo');
});

test('nada saiu desta máquina: nenhum pedido de rede fora, nenhum gws/drive-api', () => {
  const ev = registro();
  assert.ok(ev.length > 0, 'o falso registrou o envio');
  assert.deepEqual(ev.filter((e) => e.tipo === 'rede'), []);
  assert.deepEqual(ev.filter((e) => e.op === 'RECUSADO'), []);
});
