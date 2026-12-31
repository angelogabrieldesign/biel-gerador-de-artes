'use strict';

/**
 * Preparar demandas sem a tela (Story 9.1a, 20/10/2026). Base, dados, modelos e saída em pasta
 * temporária; ClickUp, Drive e navegador FALSOS por `deps` — nenhum teste fala com o ClickUp ou
 * com o Drive de verdade, e nada é enviado.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'preparar-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

// só os modelos que o teste usa, copiados (a pasta templates/ do repo nunca é tocada)
const REPO = path.join(__dirname, '../templates');
for (const [tipo, arquivos] of Object.entries({ capa: ['tpl-capa-02.json', 'tpl-capa-02.html'], carrossel: ['tpl-carrossel-02.json', 'tpl-carrossel-branco.html'] })) {
  fs.mkdirSync(path.join(TMP, 'templates', tipo), { recursive: true });
  for (const a of arquivos) fs.copyFileSync(path.join(a === 'tpl-carrossel-02.json' ? path.join(__dirname, 'fixtures/modelos') : REPO, tipo, a), path.join(TMP, 'templates', tipo, a));
}

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const fotos = require('../src/core/fotos.js');
const rascunhos = require('../src/core/rascunhos.js');
const lotes = require('../src/core/lotes.js');
const { preparar, prepararLote } = require('../src/core/preparar-demanda.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('prep-ana', 'Dra. Ana Prepara', 1)");
const ana = base.consultarUm("SELECT id, slug, nome FROM cliente WHERE slug = 'prep-ana'");
for (const n of [1, 2, 3, 4, 5, 6]) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/f${n}.jpg`);
base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, '/acervo/paciente.jpg', 'paciente', 1, 1)", ana.id);
modelos.sincronizar();

const CARROSSEL = {
  id: 'tcar1', nome: '21/10 (Terça) Carrossel 3 cards | Dra. Ana Prepara', status: 'a fazer', cliente: 'Dra. Ana Prepara',
  tipo: 'carrossel', titulo: 'Card um', quadros: ['O que muda no terceiro mês', 'A pão que faltava', 'Agende sua avaliação'],
  quadrosSoTexto: [false, false, true], atualizadaEm: '2026-10-20T10:00:00.000Z',
};
const CAPA = { id: 'tcapa1', nome: '22/10 (Quarta) Capa Reels | Dra. Ana Prepara', status: 'em andamento', cliente: 'Dra. Ana Prepara', tipo: 'capa', titulo: 'A massa que descansava virou o pão que faltava' };

const MEDIDA_BOA = { slots: [], fontes: [], ajustes: [] };

/** Tudo o que sai do processo, falso e contado. */
function falsos({ demandas = {}, medidas = () => MEDIDA_BOA, renderFalha = null, plataforma = 'darwin', enquadrar } = {}) {
  const conta = { lidas: [], renders: 0, navegadores: new Set(), telas: [] };
  const deps = {
    lerDemanda: async (t) => {
      conta.lidas.push(t);
      const d = demandas[t];
      if (d instanceof Error) throw d;
      if (!d) throw new Error(`ClickUp respondeu 404: tarefa ${t}`);
      return structuredClone(d);
    },
    baixarFoto: (tarefa, id, nome) => `/demandas/${tarefa}/${id}-${nome}`,
    metadados: () => ({ mimeType: 'image/jpeg', size: 10, name: 'x.jpg' }),
    listarArquivos: () => { throw new Error('a pasta do Drive não deveria ser lida aqui'); },
    jaUsadas: () => ({}),
    alvoDoRosto: () => ({ temAlvo: true }),
    enquadrar: enquadrar || ((foto) => ({ ok: true, zoom: 1.25, x: 48.4, y: 22.6 })),
    versaoParaRender: (c) => ({ caminho: c }),
    renderizarModelo: async ({ telas, destino, navegador, nomeArquivo }) => {
      if (renderFalha) throw new Error(renderFalha);
      conta.renders++;
      conta.navegadores.add(navegador);
      conta.telas.push(telas);
      return { arquivos: telas.map((_, i) => path.join(destino, nomeArquivo(i))), avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [], ...medidas() } };
    },
    plataforma,
    esperar: async () => {},
  };
  return { conta, deps };
}
const loteFalso = () => ({ id: 'lote-teste', computador: 'darwin · teste', acervo: new Set(), drive: new Set(), navegador: { falso: true } });

test('carrossel completo vira "pronta": modelo com porquê, texto por card, foto do acervo com selo, corte pelo rosto, rascunho do lote', async () => {
  rascunhos.apagar({ tarefa: 'tcar1' });
  const { deps, conta } = falsos({ demandas: { tcar1: CARROSSEL } });
  const r = await preparar({ tarefa: 'tcar1', lote: loteFalso() }, deps);
  assert.equal(r.situacao, 'pronta', JSON.stringify(r.avisos));
  assert.equal(r.modelo.codigo, 'tpl-carrossel-02');
  assert.equal(r.modelo.porque, 'primeiro do catálogo');
  assert.deepEqual(conta.lidas, ['tcar1'], 'um pedido só ao ClickUp');
  const salvo = rascunhos.ler({ tarefa: 'tcar1' });
  assert.equal(salvo.origem, 'lote');
  assert.equal(salvo.lote.id, 'lote-teste');
  assert.equal(salvo.lote.atualizadaEm, '2026-10-20T10:00:00.000Z');
  assert.equal(salvo.quadros.length, 3);
  assert.equal(salvo.quadros[0].valores.titulo_1, 'O que muda no terceiro mês');
  assert.equal(salvo.quadros[2].foto, null, 'card só texto sem foto');
  assert.equal(salvo.quadros[2].soTexto, true);
  assert.deepEqual(salvo.quadros[0].enquadramento, { zoom: 125, x: 48, y: 23, dx: 0, dy: 0 });
  assert.notEqual(salvo.quadros[0].foto, salvo.quadros[1].foto, 'uma foto diferente por card');
  assert.equal(r.fotos[0].selo, 'foto escolhida pelo app');
  assert.equal(r.fotos[0].de, 'acervo do cliente');
  assert.deepEqual(Object.keys(r.tempos).sort(), ['corte', 'fotos', 'puxar', 'render', 'total']);
  assert.equal(r.arquivos.length, 3);
  // o render recebe o corte em fração (o motor usa 1 = 100%) e o card só texto sem foto
  assert.equal(conta.telas[0][0].extra.enquadramento.zoom, 1.25);
  assert.equal(conta.telas[0][2].extra.semFoto, true);
});

test('o rascunho tem as MESMAS chaves do `fotografarRascunho` da tela (é o que `aplicarRascunho` lê)', async () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../src/ui/render/app.js'), 'utf8');
  const corpo = /function fotografarRascunho\(\) \{[\s\S]*?return \{([\s\S]*?)\n  \};/.exec(fonte)[1];
  const chaves = [...corpo.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]);
  assert.ok(chaves.length > 20, 'achou as chaves do retrato da tela');
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const { deps } = falsos({ demandas: { tcapa1: CAPA } });
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  for (const c of chaves) assert.ok(c in r.estado, `falta "${c}" no rascunho do lote`);
  assert.equal(r.estado.modelo, 'tpl-capa-02');
  assert.ok(r.estado.valores.headline || r.estado.valores.destaque, 'a frase dividida pelos campos');
  assert.match(String(r.estado.foto), /^\d+$/, 'foto do acervo pelo id, como a tela grava');
  assert.equal(r.estado.enquadramento.zoom, 125);
});

const motivos = [
  ['sem texto da arte (capa)', { ...CAPA, id: 'm1', titulo: null }, /não marcou o texto da arte/],
  ['carrossel sem cards', { ...CARROSSEL, id: 'm2', quadros: null }, /texto dos cards/],
  ['cliente não cadastrado', { ...CAPA, id: 'm3', cliente: 'Dr. Ninguém Daqui', nome: 'x | Dr. Ninguém Daqui' }, /"Dr\. Ninguém Daqui" não está cadastrado/],
  ['story', { ...CAPA, id: 'm4', tipo: 'story' }, /tipo "story" não tem modelo/],
  ['reels', { ...CAPA, id: 'm5', tipo: 'reels' }, /tipo "reels" não tem modelo/],
  ['status bloqueado', { ...CAPA, id: 'm6', status: 'aguardando material' }, /status "aguardando material"/],
  ['estático sem modelo que sirva', { ...CAPA, id: 'm7', tipo: 'estatico' }, /nenhum modelo do tipo serve ao cliente/],
];
for (const [nome, demanda, motivo] of motivos) {
  test(`"precisa de você", com o motivo exato: ${nome}`, async () => {
    const { deps, conta } = falsos({ demandas: { [demanda.id]: demanda } });
    const r = await preparar({ tarefa: demanda.id, lote: loteFalso() }, deps);
    assert.equal(r.situacao, 'precisa');
    assert.match(r.motivo, motivo);
    assert.equal(conta.renders, 0, 'não monta');
    assert.equal(rascunhos.ler({ tarefa: demanda.id }), null, 'não grava rascunho');
  });
}

test('rascunho DELE: "precisa de você" e o arquivo fica intocado; o do lote pode ser refeito', async () => {
  rascunhos.salvar({ tarefa: 'tcapa1', slug: 'prep-ana', modelo: 'tpl-capa-02', valores: { headline: 'meu texto' } });
  const antes = fs.readFileSync(path.join(TMP, 'dados', 'rascunhos', 'tarefa-tcapa1.json'), 'utf8');
  const { deps, conta } = falsos({ demandas: { tcapa1: CAPA } });
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.equal(r.situacao, 'precisa');
  assert.equal(r.motivo, 'já tem um rascunho seu');
  assert.equal(conta.renders, 0);
  assert.equal(fs.readFileSync(path.join(TMP, 'dados', 'rascunhos', 'tarefa-tcapa1.json'), 'utf8'), antes);
  rascunhos.apagar({ tarefa: 'tcapa1' });
  await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  const r2 = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.notEqual(r2.situacao, 'precisa', 'o rascunho do próprio lote é refeito');
});

test('no PC (sem Vision): corte padrão, dito no aviso — nunca erro', async () => {
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const { deps } = falsos({ demandas: { tcapa1: CAPA }, plataforma: 'win32', enquadrar: () => { throw new Error('não deveria chamar'); } });
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.equal(r.situacao, 'aviso');
  assert.ok(r.avisos.includes('sem rosto no PC: corte padrão'));
  assert.equal(r.estado.enquadramento, null);
});

test('rosto que falha no Mac também não é erro: corte padrão, com o porquê', async () => {
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const { deps } = falsos({ demandas: { tcapa1: CAPA }, enquadrar: () => { throw new Error('swift quebrou'); } });
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.notEqual(r.situacao, 'precisa');
  assert.match(r.escolhas['corte 1'], /corte padrão do modelo \(swift quebrou\)/);
});

test('os números do render viram avisos (não coube, fonte trocada)', async () => {
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const { deps } = falsos({ demandas: { tcapa1: CAPA }, medidas: () => ({ coube: false, fonteTrocada: true }) });
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.equal(r.situacao, 'aviso');
  assert.ok(r.avisos.some((a) => /não coube/.test(a)));
  assert.ok(r.avisos.some((a) => /fonte trocada/.test(a)));
});

test('falha no render vira ✗ com a etapa, e a do ClickUp também', async () => {
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const a = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, falsos({ demandas: { tcapa1: CAPA }, renderFalha: 'Chromium caiu' }).deps);
  assert.equal(a.situacao, 'precisa');
  assert.equal(a.etapa, 'render');
  assert.match(a.motivo, /renderizar a prévia: Chromium caiu/);
  const b = await preparar({ tarefa: 'sumida', lote: loteFalso() }, falsos().deps);
  assert.equal(b.etapa, 'puxar');
});

test('429 do ClickUp: espera e tenta uma vez de novo', async () => {
  rascunhos.apagar({ tarefa: 'tcapa1' });
  const { deps, conta } = falsos({ demandas: { tcapa1: CAPA } });
  let primeira = true;
  const ler = deps.lerDemanda;
  deps.lerDemanda = async (t) => { if (primeira) { primeira = false; throw new Error('ClickUp respondeu 429: rate limit'); } return ler(t); };
  const r = await preparar({ tarefa: 'tcapa1', lote: loteFalso() }, deps);
  assert.notEqual(r.situacao, 'precisa');
  assert.equal(conta.lidas.length, 1);
});

test('a preparação NÃO é peça: nada em `peca`, nenhum `registrarUso`', async () => {
  const original = fotos.registrarUso;
  let usos = 0;
  fotos.registrarUso = () => { usos++; };
  try {
    rascunhos.apagar({ tarefa: 'tcar1' });
    const { deps } = falsos({ demandas: { tcar1: CARROSSEL } });
    await preparar({ tarefa: 'tcar1', lote: loteFalso() }, deps);
  } finally {
    fotos.registrarUso = original;
  }
  assert.equal(usos, 0);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, 0);
});

test('lote: uma por vez, um navegador para o lote inteiro (fechado no fim), a que falha não para as outras', async () => {
  for (const t of ['tcar1', 'tcapa1']) rascunhos.apagar({ tarefa: t });
  const { deps, conta } = falsos({ demandas: { tcar1: CARROSSEL, tcapa1: CAPA, ruim: new Error('fetch failed') } });
  let abertos = 0;
  let fechados = 0;
  deps.abrirNavegador = async () => { abertos++; return { close: async () => { fechados++; } }; };
  const ordem = [];
  const { lote, caminho, medias } = await prepararLote({ tarefas: ['tcar1', 'ruim', 'tcapa1'] }, deps, { aoTerminar: (d) => ordem.push(d.tarefa) });
  assert.deepEqual(ordem, ['tcar1', 'ruim', 'tcapa1']);
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['pronta', 'precisa', 'pronta']);
  assert.equal(lote.demandas[1].etapa, 'puxar');
  assert.equal(abertos, 1);
  assert.equal(fechados, 1);
  assert.equal(conta.navegadores.size, 1);
  const gravado = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  assert.equal(gravado.limite, 20);
  assert.match(gravado.computador, new RegExp(`^${process.platform} · `));
  assert.ok(Number.isFinite(gravado.demandas[0].tempos.render));
  assert.equal(gravado.demandas[0].estado, undefined, 'o estado vai no rascunho, não no arquivo do lote');
  assert.ok(Number.isFinite(medias.total));
  // as fotos não se repetem entre as demandas do mesmo cliente no lote
  const carro = rascunhos.ler({ tarefa: 'tcar1' });
  const capa = rascunhos.ler({ tarefa: 'tcapa1' });
  assert.ok(!carro.quadros.map((q) => q.foto).includes(capa.foto));
});

test('lote: mais de 20 recusa ANTES de começar, sem ler nada e sem criar arquivo', async () => {
  const { deps, conta } = falsos();
  const pasta = path.join(TMP, 'dados', 'lotes');
  const antes = fs.existsSync(pasta) ? fs.readdirSync(pasta).length : 0;
  await assert.rejects(prepararLote({ tarefas: Array.from({ length: 23 }, (_, i) => `t${i}`) }, deps), /até 20 demandas e você pediu 23 — sobraram 3/);
  assert.equal(conta.lidas.length, 0);
  assert.equal(fs.existsSync(pasta) ? fs.readdirSync(pasta).length : 0, antes);
  assert.equal(lotes.LIMITE, 20);
});

// ── os ganchos da fila do app (Story 9.2a, 20/10/2026)

const CAPA2 = { ...CAPA, id: 'tcapa2', titulo: 'Segunda capa da fila' };
const CAPA3 = { ...CAPA, id: 'tcapa3', titulo: 'Terceira capa da fila' };
const FILA = { tcapa1: CAPA, tcapa2: CAPA2, tcapa3: CAPA3 };
const limparFila = () => { for (const t of Object.keys(FILA)) rascunhos.apagar({ tarefa: t }); };

test('fila: `aoMudar` a cada mudança; o arquivo guarda fila, estado e situação de cada demanda', async () => {
  limparFila();
  const { deps } = falsos({ demandas: FILA });
  const vistas = [];
  const { lote } = await prepararLote({ tarefas: ['tcapa1', 'tcapa2'] }, deps, { aoMudar: (l) => vistas.push(`${l.estado}:${l.demandas.map((d) => d.situacao).join('|')}`) });
  assert.deepEqual(vistas, [
    'preparando:na fila|na fila', 'preparando:preparando|na fila', 'preparando:pronta|na fila',
    'preparando:pronta|preparando', 'preparando:pronta|pronta', 'concluido:pronta|pronta',
  ]);
  const g = lotes.ler(lote.id);
  assert.deepEqual(g.tarefas, ['tcapa1', 'tcapa2']);
  assert.equal(g.estado, 'concluido');
  assert.equal(g.pid, process.pid);
});

test('fila: `deveEsperar` termina a em curso, não começa a próxima e retoma quando ele termina', async () => {
  limparFila();
  const { deps, conta } = falsos({ demandas: FILA });
  let gerando = false;
  const marcas = [];
  const p = prepararLote({ tarefas: ['tcapa1', 'tcapa2'] }, deps, {
    deveEsperar: () => gerando,
    aoMudar: (l) => marcas.push(l.aguardando || null),
    aoTerminar: (d) => { if (d.tarefa === 'tcapa1') gerando = true; },
  });
  try {
    // espera a fila dizer que está esperando, não um tempo fixo: com a máquina carregada, 400 ms não bastavam
    for (let i = 0; i < 200 && !marcas.includes('esperando você terminar de gerar'); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(marcas.includes('esperando você terminar de gerar'));
    await new Promise((r) => setTimeout(r, 300)); // uma volta inteira da espera: a segunda continua parada
    assert.equal(conta.lidas.length, 1, 'a segunda não começou enquanto ele gerava');
  } finally {
    gerando = false; // sem isto, uma falha aqui deixava a fila esperando para sempre e a suíte presa
  }
  const { lote } = await p;
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['pronta', 'pronta']);
  assert.equal(lote.aguardando, undefined);
});

test('fila: `cancelado` para depois da em curso; as demais "não preparada", lote "cancelado"', async () => {
  limparFila();
  const { deps, conta } = falsos({ demandas: FILA });
  let cancelar = false;
  const { lote } = await prepararLote({ tarefas: ['tcapa1', 'tcapa2', 'tcapa3'] }, deps, { cancelado: () => cancelar, aoTerminar: () => { cancelar = true; } });
  assert.equal(lote.estado, 'cancelado');
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['pronta', 'não preparada', 'não preparada']);
  assert.equal(conta.lidas.length, 1);
  assert.equal(rascunhos.ler({ tarefa: 'tcapa1' }).origem, 'lote', 'o que foi feito fica');
});

test('fila: a que ele abriu é pulada com o motivo, sem ler a tarefa', async () => {
  limparFila();
  const { deps, conta } = falsos({ demandas: FILA });
  const { lote } = await prepararLote({ tarefas: ['tcapa1', 'tcapa2'] }, deps, { pulada: (t) => t === 'tcapa2' });
  assert.deepEqual(lote.demandas.map((d) => [d.situacao, d.motivo]), [['pronta', null], ['precisa', 'você abriu esta demanda no estúdio']]);
  assert.deepEqual(conta.lidas, ['tcapa1']);
});

test('fila: rascunho DELE que aparece entre o começo e o fim do preparo não é sobrescrito', async () => {
  limparFila();
  const { deps } = falsos({ demandas: FILA });
  const render = deps.renderizarModelo;
  deps.renderizarModelo = async (...a) => {
    // ele abriu a demanda e mexeu enquanto o lote desenhava a prévia
    rascunhos.salvar({ tarefa: 'tcapa1', slug: 'prep-ana', modelo: 'tpl-capa-02', valores: { headline: 'o meu texto' } });
    return render(...a);
  };
  const { lote } = await prepararLote({ tarefas: ['tcapa1'] }, deps);
  assert.equal(lote.demandas[0].situacao, 'precisa');
  assert.equal(lote.demandas[0].motivo, 'já tem um rascunho seu');
  const salvo = rascunhos.ler({ tarefa: 'tcapa1' });
  assert.equal(salvo.valores.headline, 'o meu texto');
  assert.equal(salvo.origem, undefined);
});

test('fila: continuar um lote prepara só as que faltam, e uma falha não derruba as outras', async () => {
  limparFila();
  const { deps, conta } = falsos({ demandas: { ...FILA, ruim: new Error('fetch failed') } });
  const l = lotes.novo({ tarefas: ['tcapa1', 'ruim', 'tcapa2', 'tcapa3'] });
  l.demandas[0] = { tarefa: 'tcapa1', situacao: 'pronta', tempos: { total: 1 } };
  l.demandas[2].situacao = 'preparando';
  lotes.interromper(l);
  lotes.reservar(l);
  const { lote } = await prepararLote({ lote: lotes.ler(l.id) }, deps);
  assert.deepEqual(conta.lidas, ['ruim', 'tcapa2', 'tcapa3']);
  assert.deepEqual(lote.demandas.map((d) => d.situacao), ['pronta', 'precisa', 'pronta', 'pronta']);
  assert.equal(lote.estado, 'concluido');
  assert.equal(lotes.ler(l.id).estado, 'concluido');
});

test('fila: a prévia segue sem `peca` e sem `registrarUso`, e a redução é esperada (no app ela é assíncrona)', async () => {
  limparFila();
  const original = fotos.registrarUso;
  let usos = 0;
  fotos.registrarUso = () => { usos++; };
  try {
    const { deps, conta } = falsos({ demandas: FILA });
    deps.versaoParaRender = async (c) => { await new Promise((r) => setTimeout(r, 5)); return { caminho: `${c}.reduzida`, aviso: 'foto reduzida' }; };
    const { lote } = await prepararLote({ tarefas: ['tcapa1'] }, deps);
    assert.equal(lote.demandas[0].situacao, 'aviso');
    assert.ok(lote.demandas[0].avisos.includes('foto reduzida'));
    assert.match(conta.telas[0][0].fotoPath, /\.reduzida$/);
  } finally {
    fotos.registrarUso = original;
  }
  assert.equal(usos, 0);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, 0);
});
