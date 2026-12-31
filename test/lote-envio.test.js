'use strict';

/**
 * O envio do lote (Story 9.4a, 20/10/2026): só as aprovadas, o sha1 do que ele viu conferido antes do
 * Drive, a prévia que vira peça, uma demanda por vez, o 429 que espera e repete só o passo, o comentário
 * que nunca se repete, o erro que fica na demanda e o `--falhas` que retoma da etapa certa.
 *
 * Base, dados, modelos e saída em pasta temporária; o lote é preparado e aprovado DE VERDADE (núcleo,
 * render falso). Drive e ClickUp são FALSOS por `deps` e a rede do processo está bloqueada: nada é
 * enviado a ninguém, nenhum comentário é escrito em lugar nenhum.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lote-envio-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.env.CLICKUP_API_KEY = 'pk_teste_nunca_vale';
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
// a rede: nada sai deste processo (se algum caminho escapar dos falsos, o teste quebra em vez de enviar)
globalThis.fetch = async (alvo) => { throw new Error(`rede bloqueada no teste: ${alvo}`); };
// @qa: o Drive também. O `gws` pode estar instalado e com login em quem roda o teste: se um dia uma dep
// do envio faltar no falso, o drive.js chamaria o gws. Trocado ANTES de o drive.js carregar (ele guarda o
// execFileSync no require): qualquer gws/drive-api quebra o teste em vez de subir arte.
{
  const cp = require('node:child_process');
  for (const fn of ['execFileSync', 'execFile', 'spawn', 'spawnSync']) {
    const original = cp[fn];
    cp[fn] = function (cmd, args, ...resto) {
      if (/\bgws\b|drive-api\.js/.test([cmd, ...(Array.isArray(args) ? args : [])].map(String).join(' '))) throw new Error('Drive de verdade bloqueado no teste');
      return original.call(this, cmd, args, ...resto);
    };
  }
}

for (const [pasta, nomes] of [['capa', ['tpl-capa-02', 'tpl-capa-03']], ['carrossel', ['tpl-carrossel-01']]]) {
  fs.mkdirSync(path.join(TMP, 'templates', pasta), { recursive: true });
  for (const n of nomes) for (const ext of ['json', 'html']) fs.writeFileSync(path.join(TMP, 'templates', pasta, `${n}.${ext}`), execFileSync('git', ['show', `HEAD:templates/${pasta}/${n}.${ext}`], { cwd: path.join(__dirname, '..') }));
}

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const lotes = require('../src/core/lotes.js');
const rascunhos = require('../src/core/rascunhos.js');
const revisao = require('../src/core/revisao.js');
const pecas = require('../src/core/pecas.js');
const { prepararLote } = require('../src/core/preparar-demanda.js');
const { enviarLote, ESPERAS, MUDOU } = require('../src/core/lote-envio.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('env-cliente', 'Dra. Cliente Envia', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'env-cliente'");
for (let n = 1; n <= 12; n++) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/e${n}.jpg`);
modelos.sincronizar();

const CAMPO_COPY = '00000000-0000-4000-8000-000000000001';
const sha1 = (c) => crypto.createHash('sha1').update(fs.readFileSync(c)).digest('hex');
const PID_MORTO = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString() * 1;

const capa = (id, dia = '21/10') => ({ id, nome: `${dia} Capa Reels ${id} | Dra. Cliente Envia`, status: 'a fazer', cliente: 'Dra. Cliente Envia', tipo: 'capa', titulo: `Título da ${id}` });
const carrossel = (id) => ({ id, nome: `21/10 Carrossel ${id} | Dra. Cliente Envia`, status: 'a fazer', cliente: 'Dra. Cliente Envia', tipo: 'carrossel', titulo: 'um', quadros: ['um', 'dois', 'três'] });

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
    const arquivos = telas.map((t, i) => { const a = path.join(destino, nomeArquivo(i)); fs.writeFileSync(a, `png ${modelo.codigo} ${destino} ${i} ${t.fotoPath}`); return a; });
    return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [] } };
  },
  abrirNavegador: async () => ({ close: async () => {} }),
  plataforma: 'darwin',
  esperar: async () => {},
};

let seq = 0;
/**
 * Um lote preparado de verdade e aprovado como pedido. `specs`: [sufixo, demanda(id), decisão] — decisão
 * 'aprovada' | 'pulada' | null. Devolve o id, as tarefas e as demandas (para o ClickUp falso).
 */
async function loteAprovado(specs) {
  const pre = `e${++seq}`;
  const demandas = {};
  const tarefas = specs.map(([suf, fazer]) => { const t = `${pre}${suf}`; demandas[t] = fazer(t); return t; });
  const r = await prepararLote({ tarefas }, { ...prep, lerDemanda: async (t) => structuredClone(demandas[t]) });
  specs.forEach(([, , decisao], i) => {
    if (decisao === 'aprovada') assert.equal(revisao.aprovar(r.lote.id, tarefas[i]).ok, true, `aprovou ${tarefas[i]}`);
    if (decisao === 'pulada') assert.equal(revisao.pular(r.lote.id, tarefas[i]).ok, true);
  });
  return { id: r.lote.id, tarefas, demandas };
}

/**
 * Drive e ClickUp falsos, com UM registro na ordem (é o que prova "Drive antes do ClickUp"). ClickUp:
 * `r429['t:passo'] = n` responde 429 nas n primeiras; `erros['t:passo'] = status` sempre; `recusado`.
 */
function falsos(demandas, { r429 = {}, erros = {}, recusado = false, driveFalha = {}, semCredencial = false, semPasta = false, copy = { id: 77, username: 'Copy Exemplo' } } = {}) {
  const ev = [];
  const enviados = {};
  const pede = async (passo, t, fn) => {
    ev.push(['clickup', passo, t]);
    if (recusado) throw new Error('o token do ClickUp foi recusado');
    const k = `${t}:${passo}`;
    if (r429[k] > 0) { r429[k]--; throw new Error('ClickUp respondeu 429: {"err":"Rate limit reached"}'); }
    if (erros[k]) throw new Error(`ClickUp respondeu ${erros[k]}: {"err":"de mentira"}`);
    return fn();
  };
  const escritas = [];
  const deps = {
    lerTarefa: (t) => pede('tarefa', t, () => {
      if (!demandas[t]) throw new Error('ClickUp respondeu 404: {"err":"Task not found"}');
      return { id: t, name: demandas[t].nome, custom_fields: copy ? [{ id: CAMPO_COPY, value: [copy] }] : [], creator: { id: -1 }, assignees: [{ id: 1 }] };
    }),
    comentar: (t, texto, assignee) => pede('comentario', t, () => { escritas.push(['comentario', t, texto, assignee]); }),
    mudarStatus: (t, status) => pede('status', t, () => { escritas.push(['status', t, status]); }),
    trocarResponsavel: (t, novo, atuais) => pede('responsavel', t, () => { escritas.push(['responsavel', t, novo, atuais]); }),
    enviar: {
      resolverDestino: (cliente, data) => {
        ev.push(['drive', 'destino', cliente, data]);
        if (semPasta) throw new Error('falta dizer em que pasta do Drive ficam os seus clientes: no alto do painel, clique no espaço → "Editar espaços"');
        if (semCredencial) throw new Error('o Google Drive não está conectado neste computador — Ajustes → Google Drive → Conectar');
        return { pasta: { id: `pasta-${data}` }, caminho: `${cliente} / ${data}` };
      },
      enviarArquivo: (arquivo, pasta, { nome }) => {
        ev.push(['drive', 'arquivo', pasta, nome, sha1(arquivo)]);
        const falha = Object.entries(driveFalha).find(([pedaco]) => nome.includes(pedaco));
        if (falha) throw new Error(falha[1]);
        const substituiu = !!enviados[`${pasta}/${nome}`];
        enviados[`${pasta}/${nome}`] = sha1(arquivo);
        return { name: nome, substituiu };
      },
      listarPasta: (pasta) => { ev.push(['drive', 'listar', pasta]); return []; },
    },
  };
  return { ev, escritas, deps, dosDrive: () => ev.filter((e) => e[1] === 'arquivo'), daTarefa: (t) => ev.filter((e) => e[2] === t || (e[1] === 'arquivo' && e[3].includes(t))) };
}

const ler = (id) => lotes.ler(id);
const dem = (id, t) => ler(id).demandas.find((x) => x.tarefa === t);
const linha = (r, t) => r.relatorio.linhas.find((l) => l.tarefa === t);
const semEspera = { esperar: async () => {} };

test('só as aprovadas sobem: pulada, sem decisão e "precisa" saem como "não enviada" — nada no Drive, no ClickUp nem em `peca`', async () => {
  const { id, tarefas: [a, p, s, r], demandas } = await loteAprovado([
    ['a', capa, 'aprovada'], ['p', capa, 'pulada'], ['s', capa, null], ['r', (t) => ({ ...capa(t), tipo: 'reels' }), null],
  ]);
  const pecasAntes = base.consultarUm('SELECT COUNT(*) AS n FROM peca').n;
  const f = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.equal(out.ok, true);
  // o dano concreto primeiro: só a aprovada chegou ao Drive e ao ClickUp
  assert.deepEqual(f.dosDrive().map((e) => e[3]), [`21 - 21-10-2026 Capa Reels ${a} - Dra. Cliente Envia.png`]);
  assert.deepEqual([...new Set(f.ev.filter((e) => e[0] === 'clickup').map((e) => e[2]))], [a]);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, pecasAntes + 1, 'uma peça nova, a da aprovada');
  assert.equal(linha(out, p).texto, 'não enviada: você pulou');
  assert.equal(linha(out, s).texto, 'não enviada: não foi aprovada (a rever)');
  assert.match(linha(out, r).texto, /^não enviada: precisa de você: tipo "reels"/);
  assert.equal(linha(out, a).tipo, 'enviada');
  assert.deepEqual(out.relatorio.totais, { enviadas: 1, avisadas: 1, semAviso: 0, falharam: 0, naoEnviadas: 3 });
  assert.equal(ler(id).envio.estado, 'concluido');
});

test('lote sem nenhuma aprovada recusa sem tocar em nada; lote preparando ou envio vivo também recusam', async () => {
  const { id, demandas } = await loteAprovado([['a', capa, null], ['b', capa, 'pulada']]);
  const antes = fs.readFileSync(lotes.arquivo(id), 'utf8');
  const f = falsos(demandas);
  assert.equal((await enviarLote({ loteId: id, avisar: true }, f.deps)).motivo, 'nenhuma demanda aprovada — revise primeiro');
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), antes);
  assert.deepEqual(f.ev, []);

  const b = await loteAprovado([['a', capa, 'aprovada']]);
  const marcar = (mexer) => { const l = ler(b.id); mexer(l); lotes.gravar(l); };
  marcar((l) => Object.assign(l, { estado: 'preparando', pid: process.pid }));
  assert.match((await enviarLote({ loteId: b.id }, falsos(b.demandas).deps)).motivo, /está sendo preparado agora/);
  marcar((l) => { l.estado = 'concluido'; l.envio = { estado: 'enviando', pid: process.pid, computador: lotes.computador() }; });
  assert.match((await enviarLote({ loteId: b.id }, falsos(b.demandas).deps)).motivo, /já está sendo enviado agora/);
  assert.match((await enviarLote({ loteId: 'nao-existe' }, falsos({}).deps)).motivo, /não achei o lote/);
});

test('a prévia vira peça: cópia byte a byte na saída com o nome de sempre, `registrar` por card, e o rodízio só das fotos que o app escolheu', async () => {
  const { id, tarefas: [c, k, x], demandas } = await loteAprovado([['c', capa, 'aprovada'], ['k', carrossel, 'aprovada'], ['x', capa, 'aprovada']]);
  // a capa: o rascunho diz 'auto' — o app escolheu, mas não há foto concreta: nada é registrado
  const est = rascunhos.ler({ tarefa: c });
  rascunhos.salvarDoLote({ ...est, foto: 'auto' });
  // a "x": foto do acervo, mas NÃO escolhida pelo app (a copy apontou) — o rodízio não anda por ela
  const lx = lotes.ler(id);
  lx.demandas[2].fotos[0].escolhidaPeloApp = false;
  lotes.gravar(lx);
  assert.match(String(rascunhos.ler({ tarefa: x }).foto), /^\d+$/, 'a foto da "x" é do acervo');
  const usos = () => base.consultar('SELECT id, vezes_usada FROM foto WHERE cliente_id = ? ORDER BY id', ana.id).map((x) => x.vezes_usada);
  const usosAntes = usos();
  const aprovados = { c: dem(id, c).revisao.arquivos, k: dem(id, k).revisao.arquivos };
  const f = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.equal(out.relatorio.totais.enviadas, 3, JSON.stringify(out.relatorio.linhas));

  // o que subiu é o que ele aprovou (sha1 no Drive = sha1 aprovado), na ordem dos cards
  assert.deepEqual(f.dosDrive().map((e) => e[4]).slice(0, 4), [...aprovados.c, ...aprovados.k].map((a) => a.sha1));
  const saida = process.env.GERADOR_SAIDA;
  const g = `env-cliente-${dem(id, k).modelo.codigo}-2026-10-21-${k}`;
  const nomesNaSaida = [1, 2, 3].map((n) => path.join(saida, `${g}-0${n}.png`));
  nomesNaSaida.forEach((a, i) => assert.equal(sha1(a), aprovados.k[i].sha1, `cópia idêntica do card ${i + 1}`));
  assert.equal(sha1(path.join(saida, `env-cliente-${dem(id, c).modelo.codigo}-2026-10-21-${c}.png`)), aprovados.c[0].sha1);

  const doCarrossel = base.consultar('SELECT * FROM peca WHERE clickup_task_id = ? ORDER BY id', k);
  assert.deepEqual(doCarrossel.map((p) => [p.grupo, p.quadro, p.arquivo_path, p.status, p.data_postagem, p.cliente_id]), nomesNaSaida.map((a, i) => [g, i + 1, a, 'em_qa', '2026-10-21', ana.id]));
  assert.equal(doCarrossel[0].template_id, base.consultarUm('SELECT id FROM template WHERE codigo = ? ORDER BY versao DESC', dem(id, k).modelo.codigo).id);
  assert.ok(doCarrossel[0].estado && !doCarrossel[1].estado, 'o estado só no 1º card (é ele que o "Ajustar" reabre)');
  assert.equal(JSON.parse(doCarrossel[0].estado).modelo, dem(id, k).modelo.codigo);
  assert.equal(doCarrossel[0].drive_url, 'https://drive.google.com/drive/folders/pasta-2026-10-21');
  const valoresDoCard2 = base.consultar('SELECT slot, valor FROM peca_valor WHERE peca_id = ?', doCarrossel[1].id);
  assert.ok(valoresDoCard2.some((v) => v.valor === 'dois'), JSON.stringify(valoresDoCard2));
  const daCapa = base.consultar('SELECT * FROM peca WHERE clickup_task_id = ?', c);
  assert.deepEqual(daCapa.map((p) => [p.grupo, p.quadro]), [[null, 1]]);

  // o rodízio: +1 para cada foto do acervo dos 3 cards (escolhidas pelo app), nada para o 'auto' da capa
  const fotosDoCarrossel = rascunhos.ler({ tarefa: k }).quadros.map((q) => Number(q.foto));
  const depois = usos();
  const ids = base.consultar('SELECT id FROM foto WHERE cliente_id = ? ORDER BY id', ana.id).map((x) => x.id);
  ids.forEach((fid, i) => assert.equal(depois[i] - usosAntes[i], fotosDoCarrossel.filter((x) => x === fid).length, `foto ${fid}`));
  assert.equal(depois.reduce((a, b) => a + b, 0) - usosAntes.reduce((a, b) => a + b, 0), 3);
});

test('o que se vê é o que sobe: a prévia mudou depois de aprovar → não sobe, falha em "conferir" e a aprovação é desfeita', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  fs.writeFileSync(dem(id, a).arquivos[0], 'png trocado depois de aprovar');
  const f = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.deepEqual(f.dosDrive().map((e) => e[3].includes(a)), [false], 'a mudada não subiu; a outra sim');
  assert.equal(linha(out, a).texto, `falhou na etapa "conferir": ${MUDOU} (não dá para tentar de novo: reveja)`);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca WHERE clickup_task_id = ?', a).n, 0, 'nem peça nasceu');
  const rev = dem(id, a).revisao;
  assert.equal(rev.decisao, null);
  assert.deepEqual(rev.historico.at(-1).acao, 'o envio desfez: a peça mudou depois de aprovada');
  assert.equal(f.escritas.filter((e) => e[1] === a).length, 0);
  assert.equal(linha(out, b).tipo, 'enviada');
});

test('o sha1 é conferido de novo IMEDIATAMENTE antes do Drive: a cópia na saída trocada no meio (o estúdio gerou) não sobe', async () => {
  const { id, tarefas: [a], demandas } = await loteAprovado([['a', capa, 'aprovada']]);
  const f = falsos(demandas);
  const resolver = f.deps.enviar.resolverDestino;
  // o estúdio regera a MESMA tarefa entre o registro da peça e o upload: escreve por cima do PNG da saída
  f.deps.enviar.resolverDestino = (...x) => {
    fs.writeFileSync(path.join(process.env.GERADOR_SAIDA, `env-cliente-${dem(id, a).modelo.codigo}-2026-10-21-${a}.png`), 'png do estúdio');
    return resolver(...x);
  };
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.deepEqual(f.dosDrive(), []);
  assert.equal(linha(out, a).tipo, 'falhou');
  assert.match(linha(out, a).texto, /"conferir": a peça mudou depois de aprovada — reveja/);
  assert.equal(dem(id, a).revisao.decisao, null);
});

test('ajustada no estúdio (`pecaId`): sobe os arquivos da peça dele, sem registrar outra; gerou de novo depois de aprovar → não sobe', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, null], ['b', capa, null]]);
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-capa-02'").id;
  const gerada = (t, conteudo) => {
    const arq = path.join(process.env.GERADOR_SAIDA, `estudio-${t}.png`);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, conteudo);
    return { arq, pecaId: pecas.registrar({ clienteId: ana.id, templateId: tpl, tipo: 'capa', dataPostagem: '2026-10-21', arquivo: arq, valores: {}, clickupTaskId: t }) };
  };
  const ga = gerada(a, 'png do estúdio a');
  const gb = gerada(b, 'png do estúdio b');
  for (const [t, g] of [[a, ga], [b, gb]]) {
    assert.equal(revisao.ajustado(id, t, { pecaId: g.pecaId, arquivos: [g.arq] }).ok, true);
    assert.equal(revisao.aprovar(id, t).ok, true);
  }
  // b: ele gerou de novo DEPOIS de aprovar (o mesmo arquivo, outro conteúdo)
  fs.writeFileSync(gb.arq, 'png gerado de novo depois');
  const pecasAntes = base.consultarUm('SELECT COUNT(*) AS n FROM peca').n;
  const usosAntes = base.consultarUm('SELECT SUM(vezes_usada) AS n FROM foto').n;
  const f = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.deepEqual(f.dosDrive().map((e) => e[4]), [sha1(ga.arq)]);
  assert.equal(linha(out, a).tipo, 'enviada');
  assert.equal(pecas.porId(ga.pecaId).status, 'em_qa');
  assert.match(linha(out, b).texto, /"conferir": a peça mudou depois de aprovada/);
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, pecasAntes, 'nenhuma peça nova: a do estúdio já existia');
  assert.equal(base.consultarUm('SELECT SUM(vezes_usada) AS n FROM foto').n, usosAntes, 'o estúdio já registrou o uso ao gerar');
});

test('um GET por demanda, a pasta resolvida uma vez por cliente + dia, e o Drive antes do ClickUp', async () => {
  const { id, tarefas: [a, b, c], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada'], ['c', (t) => capa(t, '22/10'), 'aprovada']]);
  const f = falsos(demandas);
  await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  for (const t of [a, b, c]) assert.equal(f.ev.filter((e) => e[1] === 'tarefa' && e[2] === t).length, 1, `um GET de ${t}`);
  assert.deepEqual(f.ev.filter((e) => e[1] === 'destino').map((e) => e[3]), ['2026-10-21', '2026-10-22']);
  // por demanda: GET → Drive → comentário → status → responsável
  assert.deepEqual(f.daTarefa(a).map((e) => e[1]), ['tarefa', 'arquivo', 'comentario', 'status', 'responsavel']);
  assert.deepEqual(f.escritas.filter((e) => e[1] === a), [
    ['comentario', a, '🎨 Arte no Drive — 1 arquivo(s)\n📁 https://drive.google.com/drive/folders/pasta-2026-10-21\nCopy Exemplo, pode revisar!', 77],
    ['status', a, 'em revisão'],
    ['responsavel', a, 77, [1]],
  ]);
});

test('um erro numa peça não trava as outras: conferir, registrar, nome da tarefa, Drive, comentário, status e responsável', async () => {
  const specs = ['ok1', 'conf', 'reg', 'nome', 'drv', 'com', 'sta', 'res', 'ok2'].map((s) => [s, capa, 'aprovada']);
  const { id, tarefas, demandas } = await loteAprovado(specs);
  const T = Object.fromEntries(specs.map(([s], i) => [s, tarefas[i]]));
  fs.writeFileSync(dem(id, T.conf).arquivos[0], 'mudou');
  rascunhos.apagar({ tarefa: T.reg });
  const f = falsos(demandas, {
    erros: { [`${T.nome}:tarefa`]: 404, [`${T.com}:comentario`]: 500, [`${T.sta}:status`]: 500, [`${T.res}:responsavel`]: 500 },
    driveFalha: { [T.drv]: 'o upload caiu no meio' },
  });
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  const t = (s) => linha(out, T[s]).texto;
  assert.equal(linha(out, T.ok1).tipo, 'enviada');
  assert.equal(linha(out, T.ok2).tipo, 'enviada', 'a última da fila também foi');
  assert.match(t('conf'), /^falhou na etapa "conferir"/);
  assert.match(t('reg'), /^falhou na etapa "registrar": o rascunho da demanda sumiu/);
  assert.match(t('nome'), /^falhou na etapa "ClickUp: ler a tarefa": ClickUp respondeu 404/);
  assert.match(t('drv'), /^falhou na etapa "Drive": o upload caiu no meio$/);
  assert.match(t('com'), /^enviada, sem aviso à copy — ClickUp: comentário: ClickUp respondeu 500/);
  assert.match(t('sta'), /^enviada, sem aviso à copy — ClickUp: status: ClickUp respondeu 500/);
  assert.match(t('res'), /^enviada, sem aviso à copy — ClickUp: responsável: ClickUp respondeu 500/);
  // a capa sem o nome da tarefa NÃO sobe (regra de 08/10), e a do Drive caído não escreve no ClickUp
  assert.equal(f.dosDrive().filter((e) => e[3].includes(T.nome)).length, 0);
  assert.equal(f.ev.filter((e) => e[0] === 'clickup' && e[2] === T.drv && e[1] !== 'tarefa').length, 0);
  assert.deepEqual(out.relatorio.totais, { enviadas: 5, avisadas: 2, semAviso: 3, falharam: 4, naoEnviadas: 0 });
  assert.equal(ler(id).envio.estado, 'concluido');
});

test('só credencial e cancelar param o lote: as que não rodaram ficam "não enviada" com o porquê', async () => {
  const um = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const r1 = await enviarLote({ loteId: um.id, avisar: true }, falsos(um.demandas, { recusado: true }).deps, semEspera);
  assert.equal(r1.lote.envio.estado, 'interrompido');
  assert.match(linha(r1, um.tarefas[0]).texto, /falhou na etapa "ClickUp: ler a tarefa": o token do ClickUp foi recusado/);
  assert.equal(linha(r1, um.tarefas[1]).texto, 'não enviada: o lote parou: o token do ClickUp foi recusado — confira a chave em ⚙ Ajustes');

  const dois = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const f2 = falsos(dois.demandas, { semCredencial: true });
  const r2 = await enviarLote({ loteId: dois.id, avisar: true }, f2.deps, semEspera);
  assert.match(linha(r2, dois.tarefas[0]).texto, /"Drive": o Google Drive não está conectado/);
  assert.match(linha(r2, dois.tarefas[1]).texto, /^não enviada: o lote parou: o Google Drive não está conectado/);
  assert.equal(f2.ev.filter((e) => e[1] === 'tarefa').length, 1, 'parou: a segunda nem foi lida');

  // sem a pasta dos clientes nenhuma vai dar certo: para na primeira, em vez de repetir o erro em cada uma
  const pasta = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const fp = falsos(pasta.demandas, { semPasta: true });
  const rp = await enviarLote({ loteId: pasta.id, avisar: true }, fp.deps, semEspera);
  assert.match(linha(rp, pasta.tarefas[1]).texto, /^não enviada: o lote parou: falta dizer em que pasta do Drive/);
  assert.equal(fp.ev.filter((e) => e[1] === 'tarefa').length, 1, 'parou: a segunda nem foi lida');

  const tres = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada'], ['c', capa, 'aprovada']]);
  let feitas = 0;
  const r3 = await enviarLote({ loteId: tres.id, avisar: true }, falsos(tres.demandas).deps, { ...semEspera, parar: () => (feitas >= 1 ? 'cancelado' : null), aoTerminar: () => { feitas++; } });
  assert.equal(r3.lote.envio.estado, 'cancelado');
  assert.deepEqual(r3.relatorio.linhas.map((l) => l.tipo), ['enviada', 'nao-enviada', 'nao-enviada']);
  assert.equal(linha(r3, tres.tarefas[1]).texto, 'não enviada: você cancelou');
});

test('429: espera 15/30/60 s e repete SÓ o passo; o comentário nunca duplica; esgotou → retomável e o lote segue', async () => {
  const { id, tarefas: [a, b, c], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada'], ['c', capa, 'aprovada']]);
  const esperas = [];
  const aguardando = new Set();
  // a: 429 duas vezes no comentário (passa na 3ª); b: 429 quatro vezes no status (esgota as 3 esperas)
  const f = falsos(demandas, { r429: { [`${a}:comentario`]: 2, [`${b}:status`]: 4, [`${c}:tarefa`]: 1 } });
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, {
    esperar: async (ms) => { esperas.push(ms); },
    aoMudar: (l) => { if (l.envio.aguardando) aguardando.add(l.envio.aguardando); },
  });
  // a: comentário pedido 3 vezes (2 × 429 + 1 resposta), escrito UMA; o resto do ciclo uma vez cada
  assert.equal(f.ev.filter((e) => e[1] === 'comentario' && e[2] === a).length, 3);
  assert.equal(f.escritas.filter((e) => e[0] === 'comentario' && e[1] === a).length, 1);
  assert.equal(f.ev.filter((e) => e[1] === 'arquivo' && e[3].includes(a)).length, 1, 'o 429 não reenvia o Drive');
  assert.equal(linha(out, a).tipo, 'enviada');
  // b: comentário feito, status esgotou: enviada sem aviso, retomável; c (429 no GET, uma vez) segue
  assert.equal(linha(out, b).texto, 'enviada, sem aviso à copy — ClickUp: status: o ClickUp seguiu limitando os pedidos (429) depois de 3 esperas — tente de novo daqui a pouco');
  assert.deepEqual(dem(id, b).envio.ciclo, { copia: 'feito', comentario: 'feito', status: 'pendente', responsavel: 'pendente' });
  assert.equal(dem(id, b).envio.retomavel, true);
  assert.equal(dem(id, b).envio.esperas, 3);
  assert.equal(linha(out, c).tipo, 'enviada', 'o lote seguiu');
  // as esperas: a = 15+30, b = 15+30+60, c = 15 — em segundos, um tique por segundo
  assert.equal(esperas.length, 15 + 30 + 15 + 30 + 60 + 15);
  assert.ok(esperas.every((ms) => ms === 1000));
  assert.deepEqual(ESPERAS, [15, 30, 60]);
  assert.ok(aguardando.has('esperando o ClickUp liberar (retoma em 15 s)') && aguardando.has('esperando o ClickUp liberar (retoma em 60 s)') && aguardando.has('esperando o ClickUp liberar (retoma em 1 s)'));
  assert.equal(ler(id).envio.aguardando, undefined, 'a espera acabou: o aviso sai');

  // --falhas --avisar: só a b, só status e responsável — sem GET, sem Drive, sem comentário de novo
  const f2 = falsos(demandas);
  const de2 = await enviarLote({ loteId: id, avisar: true, falhas: true }, f2.deps, semEspera);
  assert.deepEqual(f2.ev.map((e) => [e[1], e[2]]), [['status', b], ['responsavel', b]]);
  assert.equal(linha(de2, b).tipo, 'enviada');
  assert.equal(f.escritas.concat(f2.escritas).filter((e) => e[0] === 'comentario' && e[1] === b).length, 1, 'o comentário da b, uma vez só no total');
});

test('cancelar durante a espera do 429 para na hora', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  let tiques = 0;
  const f = falsos(demandas, { r429: { [`${a}:comentario`]: 9 } });
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, { esperar: async () => { tiques++; }, parar: () => (tiques >= 3 ? 'cancelado' : null) });
  assert.equal(tiques, 3, 'parou no 3º segundo da primeira espera');
  assert.equal(out.lote.envio.estado, 'cancelado');
  assert.match(linha(out, a).texto, /^enviada, sem aviso à copy — ClickUp: comentário: o envio parou antes de avisar a copy: você cancelou/);
  assert.equal(linha(out, b).texto, 'não enviada: você cancelou');
  assert.equal(f.escritas.length, 0);
});

test('sem `avisar`: nada é escrito no ClickUp e fica "enviada, sem aviso"; `--falhas --avisar` faz só o ClickUp, sem subir de novo', async () => {
  const { id, tarefas: [a, k], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['k', carrossel, 'aprovada']]);
  const f = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: false }, f.deps, semEspera);
  assert.deepEqual(f.escritas, []);
  assert.deepEqual(f.ev.filter((e) => e[0] === 'clickup').map((e) => [e[1], e[2]]), [['tarefa', a]], 'só a leitura do nome da capa (o carrossel nem lê)');
  assert.equal(linha(out, a).texto, 'enviada, sem aviso à copy — sem aviso à copy (rode com --avisar)');
  assert.deepEqual(out.relatorio.totais, { enviadas: 2, avisadas: 0, semAviso: 2, falharam: 0, naoEnviadas: 0 });
  // `--falhas` sem `--avisar`: não há o que fazer
  assert.match((await enviarLote({ loteId: id, falhas: true }, falsos(demandas).deps)).motivo, /nada a tentar de novo — 2 enviada\(s\) sem aviso à copy: rode com --avisar/);
  // plain de novo: as aprovadas já foram
  assert.match((await enviarLote({ loteId: id, avisar: true }, falsos(demandas).deps)).motivo, /^nada a enviar: as aprovadas já foram/);
  const f2 = falsos(demandas);
  const de2 = await enviarLote({ loteId: id, avisar: true, falhas: true }, f2.deps, semEspera);
  assert.deepEqual(f2.dosDrive(), [], 'drive: true nunca sobe de novo');
  assert.equal(f2.escritas.filter((e) => e[0] === 'comentario').length, 2);
  assert.match(f2.escritas.find((e) => e[1] === k)[2], /^🎨 Arte no Drive — 3 arquivo\(s\)/);
  assert.deepEqual(de2.relatorio.totais, { enviadas: 2, avisadas: 2, semAviso: 0, falharam: 0, naoEnviadas: 0 });
});

test('`--falhas` retoma da etapa certa: o Drive que falhou sobe; o enviado não sobe de novo', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  await enviarLote({ loteId: id, avisar: true }, falsos(demandas, { driveFalha: { [a]: 'caiu' } }).deps, semEspera);
  assert.equal(dem(id, a).envio.situacao, 'falhou');
  const pecasDeA = base.consultarUm('SELECT COUNT(*) AS n FROM peca WHERE clickup_task_id = ?', a).n;
  const f2 = falsos(demandas);
  const r = await enviarLote({ loteId: id, avisar: true, falhas: true }, f2.deps, semEspera);
  assert.deepEqual(f2.daTarefa(a).map((e) => e[1]), ['tarefa', 'arquivo', 'comentario', 'status', 'responsavel']);
  assert.equal(f2.daTarefa(b).length, 0, 'a enviada não é tocada');
  assert.equal(linha(r, a).tipo, 'enviada');
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca WHERE clickup_task_id = ?', a).n, pecasDeA, 'a peça registrada na 1ª tentativa é a mesma: nada duplicado');
  assert.equal(dem(id, a).envio.tentativas, 2, 'a 1ª rodada e o --falhas');
});

test('caiu no meio: `marcarInterrompidos` marca o envio `interrompido`, não retoma sozinho, e o que já subiu nunca sobe de novo', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  // um envio que morreu com a "a" já no Drive e o comentário feito, e a "b" na fila
  await enviarLote({ loteId: id, avisar: true }, falsos(demandas, { erros: { [`${a}:status`]: 500 } }).deps, { ...semEspera, parar: () => (dem(id, a).envio?.situacao === 'enviada' ? 'interrompido' : null) });
  const l = ler(id);
  Object.assign(l.envio, { estado: 'enviando', pid: PID_MORTO });
  Object.assign(l.demandas[0].envio, { situacao: 'enviando' });
  lotes.gravar(l);
  assert.equal(revisao.desaprovar(id, b).recusado, undefined, 'pid morto não segura a revisão');
  revisao.aprovar(id, b);
  assert.deepEqual(lotes.marcarInterrompidos(), [id]);
  const m = ler(id);
  assert.equal(m.envio.estado, 'interrompido');
  assert.equal(m.demandas[0].envio.situacao, 'enviada', 'subiu ao Drive: enviada (sem aviso), nunca de volta à fila');
  assert.equal(m.demandas[1].envio.situacao, 'na fila');
  assert.equal(revisao.desaprovar(id, a).motivo, 'já foi para o Drive');
  // `lote enviar` termina a que faltava, sem tocar a que já subiu
  const f = falsos(demandas);
  const r = await enviarLote({ loteId: id, avisar: true }, f.deps, semEspera);
  assert.equal(f.daTarefa(a).length, 0);
  assert.equal(linha(r, b).tipo, 'enviada');
  // `--falhas --avisar` completa o ciclo da "a": status e responsável, sem comentário de novo nem Drive
  const f2 = falsos(demandas);
  await enviarLote({ loteId: id, avisar: true, falhas: true }, f2.deps, semEspera);
  assert.deepEqual(f2.ev.map((e) => [e[1], e[2]]), [['status', a], ['responsavel', a]]);
});

test('enquanto envia, o processo é o único escritor: a revisão recusa (trava da 9.3a com o pid deste envio)', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const recusas = [];
  await enviarLote({ loteId: id, avisar: true }, falsos(demandas).deps, { ...semEspera, aoTerminar: () => { recusas.push(revisao.desaprovar(id, b).motivo); } });
  assert.equal(recusas[0], 'o lote está sendo enviado agora — espere terminar ou cancele');
  assert.equal(dem(id, b).revisao.decisao, 'aprovada', 'a aprovação lida no começo é a que vale');
});

test('@qa: continuar o preparo com o envio vivo é recusado — senão o arquivo voltava com a foto velha do envio e o comentário se repetia', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada'], ['c', capa, null]]);
  // a "c" ficou por preparar (o lote foi interrompido no meio): há o que "continuar"
  const l0 = lotes.ler(id);
  l0.estado = 'interrompido';
  l0.demandas[2].situacao = 'na fila';
  lotes.gravar(l0);
  const f = falsos(demandas);
  let recusa = null;
  let preparou = false;
  await enviarLote({ loteId: id, avisar: true }, f.deps, { ...semEspera, aoTerminar: (dm) => {
    if (dm.tarefa !== a || preparou) return;
    preparou = true;
    // ele aperta "continuar" (painel ou `lote continuar`) com o envio rodando: o arquivo lido AGORA
    recusa = prepararLote({ lote: lotes.ler(id) }, { ...prep, lerDemanda: async (t) => structuredClone(demandas[t]) }).then(() => null, (e) => e.message);
  } });
  assert.match(await recusa, /está sendo enviado agora/);
  // o envio terminou; a próxima rodada não tem o que reenviar nem comentar de novo
  const fim = lotes.ler(id);
  assert.deepEqual(fim.demandas.slice(0, 2).map((x) => [x.envio.situacao, x.envio.ciclo.comentario]), [['enviada', 'feito'], ['enviada', 'feito']]);
  Object.assign(fim.envio, { pid: PID_MORTO });
  lotes.gravar(fim);
  lotes.marcarInterrompidos();
  const f2 = falsos(demandas);
  assert.match((await enviarLote({ loteId: id, avisar: true }, f2.deps, semEspera)).motivo, /^nada a enviar/);
  for (const t of [a, b]) assert.equal(f.escritas.concat(f2.escritas).filter((e) => e[0] === 'comentario' && e[1] === t).length, 1, `um comentário só em ${t}`);
});

// ── Story 9.4b: o que a tela pede ao núcleo

test('9.4b: `so` — o "avisar a copy" de UMA demanda faz só o ClickUp dela; as outras sem aviso não andam', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const f = falsos(demandas);
  const sem = await enviarLote({ loteId: id, avisar: false }, f.deps, semEspera);
  assert.equal(sem.relatorio.totais.semAviso, 2);
  const f2 = falsos(demandas);
  const out = await enviarLote({ loteId: id, avisar: true, falhas: true, so: [a] }, f2.deps, semEspera);
  assert.equal(out.ok, true);
  assert.deepEqual(f2.dosDrive(), [], 'nada sobe de novo');
  assert.deepEqual([...new Set(f2.escritas.map((e) => e[1]))], [a], 'só a pedida foi avisada');
  assert.equal(f2.escritas.filter((e) => e[0] === 'comentario').length, 1);
  assert.equal(linha(out, a).tipo, 'enviada');
  assert.equal(linha(out, b).tipo, 'sem-aviso', 'a outra continua sem aviso');
  assert.deepEqual(ler(id).envio.fila, [a], 'a rodada gravada é só a pedida');
  // de novo: ela não está mais entre as que faltam
  assert.match((await enviarLote({ loteId: id, avisar: true, falhas: true, so: [a] }, falsos(demandas).deps, semEspera)).motivo, /nada a fazer nesta demanda/);
});

test('9.4b: a rodada (`envio.fila`) e `enviadaEm` gravados — a barra e o "enviada em DD/MM às HH:MM" da tela', async () => {
  const { id, tarefas: [a, p], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['p', capa, 'pulada']]);
  const agora = new Date('2026-10-21T17:07:00.000Z');
  await enviarLote({ loteId: id, avisar: true }, { ...falsos(demandas).deps, agora: () => agora }, semEspera);
  const l = ler(id);
  assert.deepEqual(l.envio.fila, [a]);
  assert.equal(dem(id, a).envio.enviadaEm, agora.toISOString());
  assert.equal(dem(id, p).envio.enviadaEm, undefined, 'a que não foi não tem hora de envio');
});

test('9.4b: cede a vez — com ele gerando, a demanda em curso termina e a próxima só começa quando ele para', async () => {
  const { id, tarefas: [a, b], demandas } = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  const f = falsos(demandas);
  let ocupado = false;
  let voltas = 0;
  const vistos = [];
  const out = await enviarLote({ loteId: id, avisar: true }, f.deps, {
    esperar: async () => {
      voltas++;
      // ele gera por 3 voltas e libera
      if (voltas >= 3) ocupado = false;
    },
    deveEsperar: () => ocupado,
    aoTerminar: (d) => { vistos.push(d.tarefa); ocupado = d.tarefa === a; },
    aoMudar: (lote) => { if (lote.envio.aguardando) vistos.push(lote.envio.aguardando); },
  });
  assert.equal(out.relatorio.totais.avisadas, 2);
  assert.equal(vistos[0], a);
  assert.equal(vistos[1], 'esperando você terminar de gerar ou enviar', JSON.stringify(vistos));
  assert.equal(vistos.at(-1), b);
  assert.equal(ler(id).envio.aguardando, undefined);
  // cancelar durante a espera do estúdio para na hora
  const c = await loteAprovado([['a', capa, 'aprovada'], ['b', capa, 'aprovada']]);
  let parar = null;
  const r = await enviarLote({ loteId: c.id, avisar: true }, falsos(c.demandas).deps, {
    esperar: async () => { parar = 'cancelado'; },
    deveEsperar: () => true,
    parar: () => parar,
  });
  assert.equal(r.lote.envio.estado, 'cancelado');
  assert.deepEqual(r.relatorio.linhas.map((x) => x.tipo), ['nao-enviada', 'nao-enviada']);
});

test('demanda do Cadu no lote: não toca no ClickUp, vai para o dia dela e uma não escreve por cima da outra', async () => {
  // o ClickUp falso recusa tudo: se algum passo o chamar, o lote para
  const ids = ['ad:principal:post-1', 'ad:principal:post-2'];
  const daPasta = (id) => ({ ...capa(id), nome: 'Dra. Cliente Envia — Promo', dataPostagem: '2026-10-28' });
  const r = await prepararLote({ tarefas: ids }, { ...prep, lerDemanda: async (t) => daPasta(t) });
  for (const t of ids) assert.equal(revisao.aprovar(r.lote.id, t).ok, true);
  const f = falsos({}, { recusado: true });
  const out = await enviarLote({ loteId: r.lote.id, avisar: true }, f.deps, semEspera);
  assert.deepEqual(f.ev.filter((e) => e[0] === 'clickup'), []);
  assert.deepEqual([...new Set(f.ev.filter((e) => e[1] === 'destino').map((e) => e[3]))], ['2026-10-28']);
  assert.equal(new Set(f.dosDrive().map((e) => e[3])).size, 2, 'dois arquivos, dois nomes');
  assert.ok(f.dosDrive().every((e) => !e[3].includes(':')), 'o Windows não aceita ":"');
  assert.deepEqual(out.relatorio.totais, { enviadas: 2, avisadas: 0, semAviso: 0, falharam: 0, naoEnviadas: 0 });
  assert.equal(linha(out, ids[0]).texto, 'enviada (nova)');
});

test('demanda do Cadu: a conta Google do espaço no preparo, a pergunta sem ClickUp e o lote antigo sem data', async () => {
  const drive = require('../src/core/drive.js');
  const painel = require('../src/core/lote-envio-painel.js');
  const id = 'ad:loja:post-9';
  const contas = [];
  const lerDemanda = async (t) => { contas.push(drive.contaAgora()); return { ...capa(t), nome: 'Dra. Cliente Envia — 24/7', dataPostagem: null }; };
  const r = await prepararLote({ tarefas: [id] }, { ...prep, lerDemanda });
  assert.deepEqual([contas, drive.contaAgora()], [['loja'], 'principal'], 'a do espaço durante, a de antes depois');
  assert.equal(revisao.aprovar(r.lote.id, id).ok, true);
  const lote = ler(r.lote.id);
  assert.equal(lote.demandas[0].dataPostagem, null, 'sem data é sem data: o "24/7" do título não vira dia');
  const conf = painel.conferenciaFinal(lote, []);
  assert.deepEqual([conf.pergunta, conf.semClickUp], ['Enviar 1 peça?', true]);
  // lote gravado por versão anterior, sem o campo da data: para, em vez de ir para a pasta de hoje
  delete lote.demandas[0].dataPostagem;
  lotes.gravar(lote);
  const f = falsos({}, { recusado: true });
  const out = await enviarLote({ loteId: lote.id }, f.deps, semEspera);
  assert.match(linha(out, id).texto, /versão anterior.*refaça/);
  assert.equal(f.dosDrive().length, 0);
  // uma falha no Drive não oferece "abrir a tarefa no ClickUp": ela não existe lá
  const falhou = ler(lote.id);
  falhou.demandas[0].envio = { ...falhou.demandas[0].envio, situacao: 'falhou', etapa: 'Drive', motivo: 'sem espaço' };
  assert.deepEqual(painel.relatorioNaTela(falhou).linhas[0].botoes, []);
});

test('cancelamento recebido entre demandas impede iniciar a próxima', async () => {
  let cancelou = false;
  const lidas = [];
  const tarefas = ['cancelar-a', 'cancelar-b'];
  const r = await prepararLote({ tarefas }, {
    ...prep,
    lerDemanda: async (t) => { lidas.push(t); return capa(t); },
  }, {
    cancelado: () => cancelou,
    aoTerminar: () => setImmediate(() => { cancelou = true; }),
  });
  assert.deepEqual(lidas, [tarefas[0]]);
  assert.equal(r.lote.estado, 'cancelado');
  assert.equal(r.lote.demandas[1].situacao, 'não preparada');
});
