'use strict';

/**
 * A fila do lote em segundo plano (Story 9.2a, 20/10/2026): o processo filho DE VERDADE
 * (`lote-trabalhador.js`), subido por `lote-no-app.js` em Node puro, com deps falsas por
 * GERADOR_LOTE_FALSO. Base, dados, modelos e saída em pasta temporária; sem ClickUp, Drive e
 * navegador reais. O "principal" aqui é o processo do teste.
 *
 * O primeiro teste é a medida que decidiu a story: 2 s de espera SÍNCRONA (o `sips`, o
 * `execFileSync` do Drive) no principal atrasam tudo em 2 s; no filho, o principal segue respondendo.
 */

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-filho-'));
const DADOS_FALSOS = path.join(TMP, 'lote-falso.json');
Object.assign(process.env, {
  GERADOR_BASE: path.join(TMP, 'base.db'),
  GERADOR_RAIZ_DADOS: TMP,
  GERADOR_SAIDA: path.join(TMP, 'saida'),
  GERADOR_TEMPLATES: path.join(TMP, 'templates'),
  GERADOR_LOTE_FALSO: path.join(__dirname, 'fixtures', 'lote-falso.js'),
  LOTE_FALSO_DADOS: DADOS_FALSOS,
});
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const REPO = path.join(__dirname, '../templates');
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const a of ['tpl-capa-02.json', 'tpl-capa-02.html']) fs.copyFileSync(path.join(REPO, 'capa', a), path.join(TMP, 'templates', 'capa', a));

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const lotes = require('../src/core/lotes.js');
const rascunhos = require('../src/core/rascunhos.js');
const { criar } = require('../src/ui/lote-no-app.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('fila-ana', 'Dra. Ana Fila', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'fila-ana'");
fs.mkdirSync(path.join(TMP, 'acervo'), { recursive: true });
for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
  const f = path.join(TMP, 'acervo', `f${n}.png`);
  fs.copyFileSync(path.join(__dirname, '../assets/icone.png'), f);
  base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, f);
}
modelos.sincronizar();

const capa = (id) => ({ id, nome: `24/10 (Sexta) Capa | Dra. Ana Fila`, status: 'a fazer', cliente: 'Dra. Ana Fila', tipo: 'capa', titulo: `O que muda no terceiro mês ${id}` });
const DEMANDAS = Object.fromEntries(['a1', 'a2', 'a3', 'a4', 'a5'].map((t) => [t, capa(t)]));
const roteiro = (extra = {}) => fs.writeFileSync(DADOS_FALSOS, JSON.stringify({ demandas: DEMANDAS, ...extra }));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

/** O lado do principal, com o motor e a redução falsos e contados. */
function principal(opcoes = {}) {
  const conta = { eventos: [], motor: [], reduzir: [], clickup: 0, avisos: [] };
  const fila = criar({
    avisar: (e) => conta.eventos.push(structuredClone(e)),
    fotografar: async (p) => { conta.motor.push(p); return { png: Buffer.from('PNG do principal'), ajustes: [], medidas: null }; },
    reduzir: async (c) => { conta.reduzir.push(c); return { caminho: c, aviso: null }; },
    conferirClickUp: async () => { conta.clickup++; if (opcoes.semRede) throw new Error('fetch failed'); },
    retomarEm: opcoes.retomarEm ?? 2000,
    notificar: (a) => { conta.avisos.push({ ...a, rodandoAinda: conta.eventos.at(-1)?.rodando }); if (opcoes.notificarFalha) throw new Error('o sistema não deixou'); },
  });
  return { fila, conta };
}
const abertos = [];
after(() => { for (const f of abertos) f.encerrar(); });

async function esperarFim(fila, limite = 30000) {
  const t0 = Date.now();
  while (fila.estado().rodando) {
    if (Date.now() - t0 > limite) throw new Error('o lote não terminou');
    await dorme(30);
  }
  return fila.estado().lote;
}

/** O maior atraso do relógio do processo enquanto `fn` roda (o "canal de ping" do principal). */
async function maiorAtraso(fn) {
  let maior = 0;
  let ultimo = performance.now();
  let vivo = true;
  const tique = () => {
    const agora = performance.now();
    maior = Math.max(maior, agora - ultimo - 20);
    ultimo = agora;
    if (vivo) setTimeout(tique, 20);
  };
  setTimeout(tique, 20);
  await fn();
  await dorme(60);
  vivo = false;
  return Math.round(maior);
}

const limpar = (...ts) => { for (const t of ts) rascunhos.apagar({ tarefa: t }); };

test('a medida da story: 2 s de bloqueio síncrono atrasam o principal em >2 s se rodam nele, e <500 ms no filho', async () => {
  roteiro({ bloquearMs: 2000 });
  limpar('a1');
  // no principal: a mesma chamada, com as mesmas deps
  const { prepararLote } = require('../src/core/preparar-demanda.js');
  const deps = require('./fixtures/lote-falso.js')();
  let noPrincipal = null;
  const atrasoPrincipal = await maiorAtraso(async () => {
    noPrincipal = await prepararLote({ tarefas: ['a1'] }, { ...deps, versaoParaRender: (c) => ({ caminho: c }), abrirNavegador: async () => null });
  });
  assert.equal(noPrincipal.lote.demandas[0].situacao, 'pronta', JSON.stringify(noPrincipal.lote.demandas[0]));
  // no filho
  limpar('a1');
  const { fila } = principal();
  abertos.push(fila);
  const atrasoFilho = await maiorAtraso(async () => {
    await fila.iniciar({ tarefas: ['a1'] });
    await esperarFim(fila);
  });
  const lote = fila.estado().lote;
  assert.equal(lote.demandas[0].situacao, 'pronta', JSON.stringify(lote.demandas[0]));
  assert.ok(lote.demandas[0].tempos.fotos >= 1900, `a etapa de fotos bloqueou mesmo no filho (${lote.demandas[0].tempos.fotos} ms)`);
  console.log(`# atraso do principal: ${atrasoPrincipal} ms rodando nele · ${atrasoFilho} ms com o lote no filho`);
  assert.ok(atrasoPrincipal > 2000, `no principal: ${atrasoPrincipal} ms`);
  assert.ok(atrasoFilho < 500, `no filho: ${atrasoFilho} ms`);
});

test('o filho manda o lote a cada mudança, na ordem; o PNG e a redução vão ao principal e voltam', async () => {
  roteiro({ motor: true });
  limpar('a1', 'a2');
  const { fila, conta } = principal();
  abertos.push(fila);
  const r = await fila.iniciar({ tarefas: ['a1', 'a2', 'a1'] });
  assert.equal(r.rodando, true);
  assert.match(r.lote.id, /^\d{8}-\d{6}(-\d+)?$/);
  const lote = await esperarFim(fila);
  // a sequência de situações que a tela viu
  const vistas = conta.eventos.map((e) => e.lote.demandas.map((d) => d.situacao).join('|'));
  const unicas = vistas.filter((v, i) => v !== vistas[i - 1]);
  assert.deepEqual(unicas, ['na fila|na fila', 'preparando|na fila', 'pronta|na fila', 'pronta|preparando', 'pronta|pronta']);
  assert.equal(conta.eventos.at(-1).rodando, false, 'o último evento já diz que parou');
  assert.equal(lote.estado, 'concluido');
  assert.equal(conta.motor.length, 2, 'um PNG por demanda, desenhado no principal');
  assert.ok(conta.motor.every((p) => p.html && p.largura === 20 && !('scripts' in p)), 'o filho manda só a página; os scripts são do principal');
  assert.equal(conta.reduzir.length, 2, 'a foto reduzida pelo principal (nativeImage)');
  const arquivo = lote.demandas[0].arquivos[0];
  assert.equal(fs.readFileSync(arquivo, 'utf8'), 'PNG do principal', 'o PNG voltou como Buffer e foi gravado pelo filho');
  const gravado = lotes.ler(lote.id);
  assert.equal(gravado.estado, 'concluido');
  assert.deepEqual(gravado.tarefas, ['a1', 'a2']);
  assert.ok(Number.isInteger(gravado.pid) && gravado.pid !== process.pid, 'o pid é o do filho');
  assert.equal(gravado.computador, lotes.computador());
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, 0, 'a prévia não é peça');
});

test('recusas antes de qualquer arquivo: um lote por vez, acima de 20, sem rede', async () => {
  const antes = fs.readdirSync(path.join(TMP, 'dados', 'lotes')).length;
  const { fila: semRede } = principal({ semRede: true });
  await assert.rejects(semRede.iniciar({ tarefas: ['a1'] }), /^Error: sem conexão com o ClickUp — confira a internet/);
  const { fila, conta } = principal();
  abertos.push(fila);
  await assert.rejects(fila.iniciar({ tarefas: Array.from({ length: 21 }, (_, i) => `t${i}`) }), /até 20 demandas e você pediu 21/);
  assert.equal(conta.clickup, 0, 'acima de 20 nem pergunta ao ClickUp');
  assert.equal(fs.readdirSync(path.join(TMP, 'dados', 'lotes')).length, antes, 'nenhuma recusa criou arquivo');
  roteiro({ demorarMs: 300 });
  limpar('a1');
  await fila.iniciar({ tarefas: ['a1'] });
  await assert.rejects(fila.iniciar({ tarefas: ['a2'] }), /já tem um lote preparando — espere ou cancele/);
  await esperarFim(fila);
});

test('cede a vez: durante um "gerar" a próxima não começa; retoma 2 s depois que ele terminou', async () => {
  roteiro({ demorarMs: 400 });
  limpar('a1', 'a2');
  const { fila, conta } = principal({ retomarEm: 2000 });
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a1', 'a2'] });
  fila.ocupar(); // ele apertou "Gerar" com a a1 em curso
  for (let i = 0; i < 100 && !conta.eventos.some((e) => e.lote.aguardando); i++) await dorme(30);
  const agora = fila.estado().lote;
  assert.equal(agora.demandas[0].situacao, 'pronta', 'a em curso terminou');
  assert.equal(agora.demandas[1].situacao, 'na fila', 'a próxima não começou');
  assert.equal(agora.aguardando, 'esperando você terminar de gerar');
  await dorme(600);
  assert.equal(fila.estado().lote.demandas[1].situacao, 'na fila', 'segue esperando enquanto ele gera');
  const liberado = Date.now();
  fila.liberar();
  for (let i = 0; i < 200 && fila.estado().lote.demandas[1].situacao === 'na fila'; i++) await dorme(25);
  const esperou = Date.now() - liberado;
  assert.ok(esperou >= 1900 && esperou < 3200, `retomou ${esperou} ms depois de ele terminar`);
  const lote = await esperarFim(fila);
  assert.equal(lote.demandas[1].situacao, 'pronta');
  assert.equal(lote.aguardando, undefined);
});

test('ele abriu a demanda antes de a fila chegar: pulada com o motivo; aberta durante o preparo, o rascunho dele fica', async () => {
  roteiro({ demorarMs: 500 });
  limpar('a1', 'a2', 'a3');
  const { fila } = principal();
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a1', 'a2', 'a3'] });
  assert.equal(fila.eleAbriu('https://app.clickup.com/t/a3'), true, 'link ou id, tanto faz');
  assert.equal(fila.eleAbriu('fora-do-lote'), false);
  // a1 está preparando: ele abre e o estúdio grava o rascunho DELE antes de o lote gravar
  for (let i = 0; i < 100 && fila.estado().lote?.demandas[0].situacao !== 'preparando'; i++) await dorme(20);
  assert.equal(fila.eleAbriu('a1'), false, 'a que está preparando não é pulada');
  rascunhos.salvar({ tarefa: 'a1', slug: 'fila-ana', modelo: 'tpl-capa-02', valores: { headline: 'o texto dele' } });
  const lote = await esperarFim(fila);
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['precisa', 'pronta', 'precisa']);
  assert.equal(lote.demandas[0].motivo, 'já tem um rascunho seu');
  assert.equal(lote.demandas[2].motivo, 'você abriu esta demanda no estúdio');
  assert.equal(rascunhos.ler({ tarefa: 'a1' }).valores.headline, 'o texto dele', 'nunca escreve por cima do trabalho dele');
  assert.equal(rascunhos.ler({ tarefa: 'a3' }), null, 'a pulada não ganhou rascunho do lote');
});

test('cancelar para depois da em curso; o que faltava fica "não preparada" e o feito fica', async () => {
  roteiro({ demorarMs: 300 });
  limpar('a1', 'a2', 'a3');
  const { fila } = principal();
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a1', 'a2', 'a3'] });
  for (let i = 0; i < 100 && fila.estado().lote?.demandas[0].situacao !== 'preparando'; i++) await dorme(20);
  fila.cancelar();
  const lote = await esperarFim(fila);
  assert.equal(lote.estado, 'cancelado');
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['pronta', 'não preparada', 'não preparada']);
  assert.equal(rascunhos.ler({ tarefa: 'a1' })?.origem, 'lote', 'o rascunho da que terminou ficou');
  assert.throws(() => fila.cancelar(), /nenhum lote preparando agora/);
});

test('fechar o app no meio: o filho morre junto (sem órfão), o lote fica interrompido e "continuar" prepara só as que faltam', async () => {
  roteiro({ demorarMs: 400 });
  limpar('a1', 'a2', 'a3');
  const { fila } = principal();
  abertos.push(fila);
  const { lote: { id } } = await fila.iniciar({ tarefas: ['a1', 'a2', 'a3'] });
  for (let i = 0; i < 200 && fila.estado().lote.demandas[1].situacao !== 'preparando'; i++) await dorme(20);
  const pid = fila.pid();
  assert.ok(lotes.pidVivo(pid));
  fila.encerrar();
  for (let i = 0; i < 100 && lotes.pidVivo(pid); i++) await dorme(20);
  assert.equal(lotes.pidVivo(pid), false, 'nenhum processo filho órfão');
  await dorme(100);
  let gravado = lotes.ler(id);
  assert.equal(gravado.estado, 'interrompido');
  assert.deepEqual(gravado.demandas.map((d) => d.situacao), ['pronta', 'na fila', 'na fila']);
  // o descartar e o continuar do painel (a CLI tem `lote continuar <id>`)
  const lidas = [];
  roteiro({});
  const { fila: depois, conta } = principal();
  abertos.push(depois);
  await depois.continuar(id);
  gravado = await esperarFim(depois);
  lidas.push(...conta.motor);
  assert.equal(gravado.estado, 'concluido');
  assert.deepEqual(gravado.demandas.map((d) => d.situacao), ['pronta', 'pronta', 'pronta']);
  assert.equal(conta.reduzir.length, 2, 'só as duas que faltavam foram preparadas');
  await assert.rejects(depois.continuar(id), /não tem nada a preparar/);
});

test('descartar fecha como cancelado sem apagar o que foi feito', () => {
  const l = lotes.novo({ tarefas: ['a1', 'a2'] });
  l.demandas[0] = { tarefa: 'a1', situacao: 'pronta', tempos: { total: 10 } };
  lotes.interromper(l);
  lotes.gravar(l);
  const { fila, conta } = principal();
  fila.descartar(l.id);
  const g = lotes.ler(l.id);
  assert.equal(g.estado, 'cancelado');
  assert.deepEqual(g.demandas.map((d) => d.situacao), ['pronta', 'não preparada']);
  assert.equal(conta.eventos.at(-1).lote.id, l.id, 'a tela fica sabendo');
  assert.throws(() => fila.descartar('nao-existe'), /não achei o lote nao-existe/);
});

test('9.2b: o fim do lote pede UM aviso do sistema, com a contagem, depois que a tela já sabe que parou', async () => {
  roteiro({ demandas: { ...DEMANDAS, z9: { ...capa('z9'), cliente: 'Dr. Ninguém Cadastrado', nome: '24/10 Capa | Dr. Ninguém Cadastrado' } } });
  limpar('a1', 'a2', 'z9');
  const { fila, conta } = principal();
  abertos.push(fila);
  const { lote: { id } } = await fila.iniciar({ tarefas: ['a1', 'a2', 'z9'] });
  await esperarFim(fila);
  await dorme(50);
  assert.equal(conta.avisos.length, 1, 'um aviso só');
  assert.equal(conta.avisos[0].corpo, 'Lote pronto: 2 prontas, 1 precisa de você');
  assert.equal(conta.avisos[0].lote, id);
  assert.equal(conta.avisos[0].rodandoAinda, false, 'o evento com rodando: false chega antes do aviso');
});

test('9.2b: cancelado também avisa; interrompido (app fechado) não; aviso recusado pelo sistema não derruba nada', async () => {
  roteiro({ demorarMs: 300 });
  limpar('a1', 'a2', 'a3');
  const { fila, conta } = principal({ notificarFalha: true });
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a1', 'a2', 'a3'] });
  for (let i = 0; i < 100 && fila.estado().lote?.demandas[0].situacao !== 'preparando'; i++) await dorme(20);
  fila.cancelar();
  const lote = await esperarFim(fila);
  await dorme(50);
  assert.equal(lote.estado, 'cancelado');
  assert.deepEqual(conta.avisos.map((a) => a.corpo), ['Lote cancelado: 1 pronta, 2 não preparadas']);

  limpar('a1', 'a2', 'a3');
  const { fila: outra, conta: c2 } = principal();
  abertos.push(outra);
  await outra.iniciar({ tarefas: ['a1', 'a2', 'a3'] });
  for (let i = 0; i < 100 && outra.estado().lote?.demandas[0].situacao !== 'preparando'; i++) await dorme(20);
  outra.encerrar();
  await dorme(400);
  assert.equal(c2.avisos.length, 0, 'fechou o app: sem aviso de fim');
});

test('9.2b: descartar um lote parado com OUTRO rodando não troca o que a tela mostra (ressalva do @qa na 9.2a)', async () => {
  const parado = lotes.novo({ tarefas: ['a4'] });
  lotes.interromper(parado);
  lotes.gravar(parado);
  roteiro({ demorarMs: 300 });
  limpar('a1', 'a2');
  const { fila, conta } = principal();
  abertos.push(fila);
  const { lote: { id } } = await fila.iniciar({ tarefas: ['a1', 'a2'] });
  const r = fila.descartar(parado.id);
  assert.equal(r.lote.id, parado.id, 'quem descartou recebe o descartado');
  assert.equal(conta.eventos.at(-1).lote.id, id, 'a tela segue com o lote que roda');
  assert.equal(fila.estado().lote.id, id);
  assert.equal(lotes.ler(parado.id).estado, 'cancelado');
  await esperarFim(fila);
});

test('busy_timeout: a escrita do filho espera a do app em vez de SQLITE_BUSY', async () => {
  roteiro({ escreverNaBase: true });
  limpar('a4');
  // o "app" segura a escrita da base por 800 ms (uma transação aberta, sem travar este processo)
  const outra = new DatabaseSync(process.env.GERADOR_BASE);
  outra.exec('BEGIN IMMEDIATE');
  outra.exec("UPDATE cliente SET nome = nome WHERE slug = 'fila-ana'");
  const solta = setTimeout(() => outra.exec('COMMIT'), 800);
  const { fila } = principal();
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a4'] });
  const lote = await esperarFim(fila);
  clearTimeout(solta);
  try { outra.exec('COMMIT'); } catch { /* já soltou */ }
  outra.close();
  assert.equal(lote.demandas[0].situacao, 'pronta', `${lote.demandas[0].motivo}`);
  assert.ok(lote.demandas[0].tempos.puxar >= 500, `esperou a base (${lote.demandas[0].tempos.puxar} ms)`);
});

test('9.3b: Refazer de UMA demanda no filho — o resultado do núcleo volta inteiro, o lote volta ao estado e nada de aviso do sistema', async () => {
  roteiro();
  const { fila, conta } = principal();
  abertos.push(fila);
  await fila.iniciar({ tarefas: ['a1', 'a2'] });
  const lote = await esperarFim(fila);
  assert.equal(lote.estado, 'concluido');
  const avisosAntes = conta.avisos.length;
  const outra = JSON.stringify(lotes.ler(lote.id).demandas[1]);
  // mesmo modelo: prepara só a a1, no filho
  const eventos = conta.eventos.length;
  const r = await fila.refazer({ id: lote.id, tarefa: 'a1', mesmoModelo: true });
  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.situacao === 'pronta' || r.situacao === 'aviso', true, `${r.situacao} ${r.motivo}`);
  assert.equal(fila.estado().rodando, false);
  const depois = lotes.ler(lote.id);
  assert.equal(depois.estado, 'concluido', 'o estado do lote volta ao que era');
  assert.equal(JSON.stringify(depois.demandas[1]), outra, 'a outra demanda não foi tocada');
  assert.equal(depois.demandas[0].revisao.historico.at(-1).acao, 'refazer com o mesmo modelo');
  assert.ok(conta.eventos.length > eventos, 'cada passo foi à tela');
  assert.ok(conta.eventos.slice(eventos).some((e) => e.lote.demandas[0].situacao === 'preparando'), 'a tela viu "preparando"');
  assert.equal(conta.avisos.length, avisosAntes, 'refazer uma demanda não é "Lote pronto"');
  // o próximo modelo: só há um modelo de capa aqui — a recusa do núcleo chega como resultado, sem lançar
  const fim = await fila.refazer({ id: lote.id, tarefa: 'a1' });
  assert.equal(fim.recusado, true);
  assert.equal(fim.motivo, 'não há outro modelo do tipo que sirva a este cliente');
  // rascunho DELE sem o sim: a pergunta volta à tela, nada muda
  rascunhos.salvar({ tarefa: 'a2', slug: 'fila-ana', modelo: 'tpl-capa-02', valores: { headline: 'dele' } });
  const pede = await fila.refazer({ id: lote.id, tarefa: 'a2', mesmoModelo: true });
  assert.equal(pede.pedeSim, true);
  assert.equal(rascunhos.deQuem({ tarefa: 'a2' }), 'dele');
  // sem rede: recusa ANTES de desfazer qualquer coisa
  const semRede = principal({ semRede: true });
  abertos.push(semRede.fila);
  const arquivo = fs.readFileSync(lotes.arquivo(lote.id), 'utf8');
  await assert.rejects(semRede.fila.refazer({ id: lote.id, tarefa: 'a1', mesmoModelo: true }));
  assert.equal(fs.readFileSync(lotes.arquivo(lote.id), 'utf8'), arquivo);
});
