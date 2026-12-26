'use strict';

/**
 * A revisão do lote (Story 9.3a, 20/10/2026): aprovar, desaprovar, pular e refazer, com a trava de um
 * escritor por vez. Base, dados, modelos e saída em pasta temporária; ClickUp, Drive e render FALSOS
 * por `deps` — nada fala com o ClickUp nem com o Drive, nada é enviado, nenhuma peça nasce.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'revisao-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

// dois modelos de capa (o Refazer precisa de um "próximo"), copiados; templates/ do repo nunca é tocada
const REPO = path.join(__dirname, '../templates');
fs.mkdirSync(path.join(TMP, 'templates', 'capa'), { recursive: true });
for (const a of ['tpl-capa-02.json', 'tpl-capa-02.html', 'tpl-capa-03.json', 'tpl-capa-03.html']) fs.copyFileSync(path.join(REPO, 'capa', a), path.join(TMP, 'templates', 'capa', a));
// um carrossel (9.3b: o aviso de foto repetida no Refazer), na versão do git — o do disco ele edita no app
fs.mkdirSync(path.join(TMP, 'templates', 'carrossel'), { recursive: true });
for (const a of ['tpl-carrossel-01.json', 'tpl-carrossel-01.html']) {
  fs.writeFileSync(path.join(TMP, 'templates', 'carrossel', a), require('node:child_process').execFileSync('git', ['show', `HEAD:templates/carrossel/${a}`], { cwd: path.join(__dirname, '..') }));
}

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const lotes = require('../src/core/lotes.js');
const rascunhos = require('../src/core/rascunhos.js');
const revisao = require('../src/core/revisao.js');
const { prepararLote, preparar } = require('../src/core/preparar-demanda.js');

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('rev-ana', 'Dra. Ana Revisa', 1)");
const ana = base.consultarUm("SELECT id FROM cliente WHERE slug = 'rev-ana'");
for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", ana.id, `/acervo/r${n}.jpg`);
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('rev-bia', 'Dra. Bia Uma Foto', 1)");
base.executar("INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada) VALUES (?, ?, 'retrato', 0, 1)", base.consultarUm("SELECT id FROM cliente WHERE slug = 'rev-bia'").id, '/acervo/bia.jpg');
modelos.sincronizar();

const capa = (id, titulo = `Título da ${id}`) => ({ id, nome: `21/10 Capa Reels ${id} | Dra. Ana Revisa`, status: 'a fazer', cliente: 'Dra. Ana Revisa', tipo: 'capa', titulo });

/** ClickUp, rosto e render falsos; o render escreve um PNG de verdade (o sha1 precisa de arquivo). */
function falsos({ demandas = {}, nota = {}, medidas = () => ({ largura: 2000, altura: 3000 }) } = {}) {
  const conta = { lidas: [], telas: [], cortes: [] };
  const deps = {
    lerDemanda: async (t) => {
      conta.lidas.push(t);
      if (!demandas[t]) throw new Error(`ClickUp respondeu 404: tarefa ${t}`);
      return structuredClone(demandas[t]);
    },
    baixarFoto: () => { throw new Error('sem Drive no teste'); },
    metadados: () => ({ mimeType: 'image/jpeg', size: 10 }),
    listarArquivos: () => { throw new Error('sem pasta no teste'); },
    jaUsadas: () => ({}),
    alvoDoRosto: () => ({ temAlvo: true }),
    enquadrar: (foto, alvo, medidasDoModelo) => { conta.cortes.push(medidasDoModelo); return { ok: true, zoom: 1, x: 50, y: 30 }; },
    versaoParaRender: (c) => ({ caminho: c }),
    medidas,
    renderizarModelo: async ({ modelo, telas, destino, nomeArquivo }) => {
      conta.telas.push({ modelo: modelo.codigo, telas });
      fs.mkdirSync(destino, { recursive: true });
      const arquivos = telas.map((t, i) => {
        const a = path.join(destino, nomeArquivo(i));
        fs.writeFileSync(a, `png ${modelo.codigo} ${JSON.stringify(t.valores)} ${t.fotoPath}`);
        return a;
      });
      return { arquivos, avisos: [], nota: { coube: true, fonteTrocada: false, ajustado: false, ajustes: [], ...nota } };
    },
    abrirNavegador: async () => ({ close: async () => {} }),
    plataforma: 'darwin',
    esperar: async () => {},
  };
  return { conta, deps };
}

let seq = 0;
/** Um lote preparado de verdade (pelo núcleo, com os falsos), já gravado. */
async function loteCom(ids, opcoes = {}) {
  const pre = `t${++seq}`;
  const tarefas = ids.map((x) => `${pre}${x}`);
  const demandas = Object.fromEntries(tarefas.map((t) => [t, capa(t)]));
  Object.assign(demandas, opcoes.demandas?.(pre) || {});
  const f = falsos({ ...opcoes, demandas });
  const r = await prepararLote({ tarefas }, f.deps);
  return { id: r.lote.id, tarefas, f, demandas };
}
const ler = (id) => lotes.ler(id);
const dem = (id, t) => ler(id).demandas.find((x) => x.tarefa === t);

// um pid que com certeza já morreu: o de um processo que terminou
/** O Refazer não sorteia: se a escolha de fotos rodar, a demanda vira ✗ e o teste vê. */
const semSorteio = (deps) => ({ ...deps, escolherFotos: () => { throw new Error('sorteou a foto de novo'); } });

const PID_MORTO = require('node:child_process').spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString() * 1;

test('a preparação grava a conferência; aprovar só "pronta" e "aviso", com o sha1 de cada PNG — e não cria peça', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  const d0 = dem(id, a);
  // ressalva 3 do QA da 9.3a: contar linhas só pega INSERT. Uma peça JÁ EXISTENTE desta tarefa (gerada
  // antes, no estúdio) não pode ganhar `status = 'aprovada'` por UPDATE: a tabela inteira é comparada
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-capa-02'").id;
  base.executar("INSERT INTO peca (cliente_id, template_id, tipo, clickup_task_id, arquivo_path, status) VALUES (?, ?, 'capa', ?, '/saida/x.png', 'gerada')", ana.id, tpl, a);
  const pecasAntes = JSON.stringify(base.consultar('SELECT * FROM peca ORDER BY id'));
  assert.deepEqual(d0.conferencia, []);
  assert.equal(d0.situacao, 'pronta');
  const r = revisao.aprovar(id, a);
  assert.equal(r.ok, true, r.motivo);
  const rev = dem(id, a).revisao;
  assert.equal(rev.decisao, 'aprovada');
  assert.ok(rev.em);
  assert.deepEqual(rev.arquivos, d0.arquivos.map((c) => ({ caminho: c, sha1: crypto.createHash('sha1').update(fs.readFileSync(c)).digest('hex') })));
  assert.deepEqual(rev.modelosTentados, [d0.modelo.codigo]);
  assert.deepEqual(rev.historico.map((h) => [h.acao, h.de, h.para]), [['aprovar', null, 'aprovada']]);
  assert.equal(JSON.stringify(base.consultar('SELECT * FROM peca ORDER BY id')), pecasAntes, 'aprovar não é peça: nada novo em `peca`, nenhum status mudado');
  base.executar('DELETE FROM peca WHERE clickup_task_id = ?', a);
  // aprovar de novo é inofensivo: recalcula o sha1, sem nova linha no histórico
  fs.writeFileSync(d0.arquivos[0], 'png mudou');
  assert.equal(revisao.aprovar(id, a).ok, true);
  assert.equal(dem(id, a).revisao.arquivos[0].sha1, crypto.createHash('sha1').update('png mudou').digest('hex'));
  assert.equal(dem(id, a).revisao.historico.length, 1);
});

test('"precisa" e "não preparada" recusam com o motivo; demanda e lote inexistentes também', async () => {
  const { id, tarefas: [, z] } = await loteCom(['a', 'zz'], { demandas: (p) => ({ [`${p}zz`]: { ...capa(`${p}zz`), tipo: 'reels' } }) });
  assert.match(revisao.aprovar(id, z).motivo, /^precisa de você: tipo "reels"/);
  const l = ler(id);
  l.demandas.push({ tarefa: 'nova', situacao: 'não preparada' });
  lotes.gravar(l);
  assert.match(revisao.aprovar(id, 'nova').motivo, /ainda não foi preparada \(não preparada\) — lote continuar/);
  assert.match(revisao.pular(id, 'nova').motivo, /ainda não foi preparada/);
  assert.match(revisao.aprovar(id, 'nao-tem').motivo, /não está no lote/);
  assert.match(revisao.aprovar('nao-existe', z).motivo, /não achei o lote/);
});

test('PNG ausente recusa "a prévia sumiu — refaça a demanda" e não grava nada', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  fs.rmSync(dem(id, a).arquivos[0]);
  const antes = fs.readFileSync(lotes.arquivo(id), 'utf8');
  assert.equal(revisao.aprovar(id, a).motivo, 'a prévia sumiu — refaça a demanda');
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), antes);
});

test('erro na conferência: recusa com a lista; "assim mesmo" aprova e grava os erros; aviso não impede', async () => {
  const { id, tarefas: [a] } = await loteCom(['a'], { nota: { coube: false } });
  assert.equal(dem(id, a).situacao, 'aviso', 'o não coube já era aviso da 9.1a — e continua');
  assert.deepEqual(dem(id, a).conferencia, [{ gravidade: 'erro', card: null, texto: 'o texto passou da caixa ou da arte' }]);
  const r = revisao.aprovar(id, a);
  assert.equal(r.recusado, true);
  assert.match(r.motivo, /tem 1 erro\(s\) na conferência[\s\S]*✕ o texto passou da caixa ou da arte/);
  assert.equal(dem(id, a).revisao, undefined, 'a recusa não gravou nada');
  assert.equal(revisao.aprovar(id, a, { assimMesmo: true }).ok, true);
  const rev = dem(id, a).revisao;
  assert.equal(rev.assimMesmoComErro, true);
  assert.deepEqual(rev.erros.map((x) => x.texto), ['o texto passou da caixa ou da arte']);
  assert.equal(revisao.rotuloDaDecisao(dem(id, a)), 'aprovada assim mesmo');
  // só aviso (foto ampliada 1,2×): aprova direto
  const b = await loteCom(['b'], { medidas: () => ({ largura: 900, altura: 1600 }) });
  assert.equal(dem(b.id, b.tarefas[0]).conferencia[0].gravidade, 'aviso');
  assert.equal(revisao.aprovar(b.id, b.tarefas[0]).ok, true);
  assert.equal(dem(b.id, b.tarefas[0]).revisao.assimMesmoComErro, false);
});

test('desaprovar volta a null, pular é "pulada", e cada mudança entra no histórico', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  revisao.aprovar(id, a);
  revisao.desaprovar(id, a);
  assert.equal(dem(id, a).revisao.decisao, null);
  assert.deepEqual(dem(id, a).revisao.arquivos, []);
  assert.equal(revisao.rotuloDaDecisao(dem(id, a)), 'a rever');
  revisao.desaprovar(id, a); // já a rever: nada muda, nada no histórico
  revisao.pular(id, a);
  assert.equal(dem(id, a).revisao.decisao, 'pulada');
  revisao.aprovar(id, a);
  assert.deepEqual(dem(id, a).revisao.historico.map((h) => `${h.acao}:${h.de}→${h.para}`), [
    'aprovar:null→aprovada', 'desaprovar:aprovada→null', 'pular:null→pulada', 'aprovar:pulada→aprovada',
  ]);
});

test('enviada (9.4a) não desaprova, não pula nem refaz: "já foi para o Drive"', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  revisao.aprovar(id, a);
  const l = ler(id);
  l.demandas[0].envio = { situacao: 'enviada' };
  lotes.gravar(l);
  assert.equal(revisao.desaprovar(id, a).motivo, 'já foi para o Drive');
  assert.equal(revisao.pular(id, a).motivo, 'já foi para o Drive');
  assert.equal((await revisao.refazer(id, a, {}, { preparar: f.deps })).motivo, 'já foi para o Drive');
  assert.equal(dem(id, a).revisao.decisao, 'aprovada');
});

test('trava: preparando com pid vivo, ou enviando, recusa TODAS as ações; pid morto libera', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  const marcar = (mexer) => { const l = ler(id); mexer(l); lotes.gravar(l); };
  marcar((l) => Object.assign(l, { estado: 'preparando', pid: process.pid }));
  const preparando = 'o lote está sendo preparado agora — espere terminar ou cancele';
  assert.equal(revisao.aprovar(id, a).motivo, preparando);
  assert.equal(revisao.desaprovar(id, a).motivo, preparando);
  assert.equal(revisao.pular(id, a).motivo, preparando);
  assert.equal(revisao.aprovarTodasSemErro(id).motivo, preparando);
  assert.equal((await revisao.refazer(id, a, {}, { preparar: f.deps })).motivo, preparando);
  assert.equal(f.conta.lidas.length, 1, 'o refazer travado não leu a tarefa');
  marcar((l) => Object.assign(l, { pid: PID_MORTO }));
  assert.equal(revisao.aprovar(id, a).ok, true, 'pid morto: o lote caiu, ninguém mais escreve');
  marcar((l) => Object.assign(l, { estado: 'concluido', envio: { estado: 'enviando' } }));
  assert.equal(revisao.desaprovar(id, a).motivo, 'o lote está sendo enviado agora — espere terminar ou cancele');
  marcar((l) => Object.assign(l, { envio: { estado: 'enviando', pid: PID_MORTO } }));
  assert.equal(revisao.desaprovar(id, a).ok, true);
});

test('cada ação relê o disco: o que outra ação gravou entre duas não se perde', async () => {
  const { id, tarefas: [a, b] } = await loteCom(['a', 'b']);
  revisao.aprovar(id, a);
  // "o outro processo" (a tela) grava no arquivo entre duas ações da CLI
  const deFora = ler(id);
  deFora.demandas[1].revisao = { decisao: 'pulada', em: 'x', historico: [{ acao: 'pular' }], modelosTentados: [] };
  lotes.gravar(deFora);
  revisao.aprovar(id, a);
  assert.equal(dem(id, b).revisao.decisao, 'pulada');
  assert.equal(dem(id, a).revisao.decisao, 'aprovada');
});

test('--todas-sem-erro: aprova as sem erro; deixa de fora a com erro, a pulada e a que precisa, dizendo por quê', async () => {
  const { id, tarefas } = await loteCom(['a', 'b', 'c', 'd'], { demandas: (p) => ({ [`${p}d`]: { ...capa(`${p}d`), tipo: 'reels' } }) });
  const [a, b, c, d] = tarefas;
  const l = ler(id);
  l.demandas[1].conferencia = [{ gravidade: 'erro', card: 1, texto: 'A peça: a foto tem 500×800 e está ampliada 3.8× — vai sair borrada' }];
  lotes.gravar(l);
  revisao.pular(id, c);
  const r = revisao.aprovarTodasSemErro(id);
  assert.deepEqual(r.aprovadas, [a]);
  assert.deepEqual(r.deFora.map((x) => x.tarefa), [b, c, d]);
  assert.match(r.deFora[0].porque, /tem erro na conferência \(A peça: a foto/);
  assert.equal(r.deFora[1].porque, 'você pulou');
  assert.match(r.deFora[2].porque, /precisa de você/);
  assert.equal(dem(id, b).revisao, undefined);
});

test('lote da 9.1a/9.2 (sem `conferencia`): a revisão calcula na hora do rascunho, com a mesma função', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  const l = ler(id);
  delete l.demandas[0].conferencia;
  l.demandas[0].avisos = ['o texto não coube em algum card — confira na prévia'];
  lotes.gravar(l);
  const medidas = () => ({ largura: 500, altura: 800 });
  const x = revisao.lista(id, { medidas }).demandas[0];
  assert.deepEqual(x.conferencia.map((c) => c.gravidade), ['erro', 'erro']);
  assert.match(x.conferencia[1].texto, /^A peça: a foto tem 500×800 e está ampliada \d\.\d× — vai sair borrada$/);
  assert.equal(revisao.aprovar(id, a, {}, { medidas }).recusado, true);
  rascunhos.apagar({ tarefa: a });
  assert.match(revisao.lista(id).demandas[0].conferencia[0].texto, /não deu para conferir: o rascunho da demanda sumiu/);
});

test('a conferência que falha vira aviso e a demanda MANTÉM a situação (nunca ✗)', async () => {
  const f = falsos({ demandas: { cf1: capa('cf1') } });
  const r = await preparar({ tarefa: 'cf1', lote: { id: 'x', acervo: new Set(), drive: new Set() } }, { ...f.deps, paleta: () => { throw new Error('base fechada'); } });
  assert.equal(r.situacao, 'pronta');
  assert.equal(r.conferencia, null);
  assert.deepEqual(r.avisos, ['não deu para conferir: base fechada']);
});

test('refazer: o próximo modelo pela regra, as MESMAS fotos, só aquela demanda; desfaz a aprovação e preserva a revisão', async () => {
  const { id, tarefas: [a, b], f, demandas } = await loteCom(['a', 'b']);
  const antes = dem(id, a);
  const fotoAntes = rascunhos.ler({ tarefa: a }).foto;
  revisao.aprovar(id, a);
  // o lote estava cancelado, com uma que nunca rodou: nenhuma das duas coisas muda
  const l = ler(id);
  l.estado = 'cancelado';
  l.demandas.push({ tarefa: 'nunca', situacao: 'não preparada' });
  lotes.gravar(l);
  demandas[a].titulo = 'A copy mudou depois da preparação';
  f.conta.lidas.length = 0;
  f.conta.telas.length = 0;
  f.conta.cortes.length = 0;
  const r = await revisao.refazer(id, a, {}, { preparar: semSorteio(f.deps) });
  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.demanda.situacao, 'pronta', r.demanda.motivo);
  assert.notEqual(r.modelo, antes.modelo.codigo);
  assert.deepEqual(f.conta.lidas, [a], 'só aquela demanda: a `nunca` não andou, a `b` não foi tocada');
  const depois = dem(id, a);
  assert.equal(depois.modelo.porque, `refeito com o próximo modelo: ${r.modelo} (antes: ${antes.modelo.codigo})`);
  assert.equal(depois.revisao.decisao, null, 'a aprovação foi desfeita');
  assert.deepEqual(depois.revisao.modelosTentados, [antes.modelo.codigo, r.modelo]);
  assert.deepEqual(depois.revisao.historico.map((h) => `${h.acao}:${h.de}→${h.para}`), ['aprovar:null→aprovada', 'refazer:aprovada→null']);
  assert.equal(rascunhos.ler({ tarefa: a }).foto, fotoAntes, 'a foto é a mesma — Refazer só troca o modelo');
  assert.deepEqual(depois.fotos, antes.fotos, 'origem e selo da foto ficam');
  assert.match(JSON.stringify(f.conta.telas[0].telas[0].valores), /A copy mudou/, 'a copy é relida');
  assert.equal(f.conta.cortes.length, 1, 'o corte é refeito (depende do modelo)');
  const g = ler(id);
  assert.equal(g.estado, 'cancelado');
  assert.equal(g.demandas.find((x) => x.tarefa === 'nunca').situacao, 'não preparada');
  assert.equal(dem(id, b).revisao, undefined);
  assert.equal(revisao.aprovar(id, a).ok, true, 'a refeita aprova de novo');
  // acabaram os modelos de capa que servem à Ana: recusa sem tocar em nada
  const arquivo = fs.readFileSync(lotes.arquivo(id), 'utf8');
  f.conta.lidas.length = 0;
  const fim = await revisao.refazer(id, a, {}, { preparar: f.deps });
  assert.equal(fim.motivo, 'não há outro modelo do tipo que sirva a este cliente');
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), arquivo);
  assert.deepEqual(f.conta.lidas, []);
});

test('refazer com o mesmo modelo: relê a copy, mantém modelo e fotos', async () => {
  const { id, tarefas: [a], f, demandas } = await loteCom(['a']);
  const antes = dem(id, a);
  demandas[a].titulo = 'Texto novo da copy';
  const r = await revisao.refazer(id, a, { mesmoModelo: true }, { preparar: semSorteio(f.deps) });
  assert.equal(r.demanda.situacao, 'pronta', r.demanda.motivo);
  assert.equal(r.modelo, antes.modelo.codigo);
  assert.equal(dem(id, a).revisao.modelosTentados.length, 1);
  assert.equal(Object.values(rascunhos.ler({ tarefa: a }).valores).join(' '), 'Texto novo da copy');
  assert.deepEqual(dem(id, a).fotos, antes.fotos);
  assert.equal(dem(id, a).revisao.historico.at(-1).acao, 'refazer com o mesmo modelo');
});

test('refazer num rascunho DELE: sem o sim recusa e não toca em nada; com o sim apaga o dele e prepara', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  const dele = { tarefa: a, slug: 'rev-ana', modelo: dem(id, a).modelo.codigo, foto: '3', valores: { headline: 'ajustado por ele' } };
  rascunhos.salvar(dele);
  const caminho = path.join(TMP, 'dados', 'rascunhos', `${rascunhos.chave({ tarefa: a })}.json`);
  const conteudo = fs.readFileSync(caminho, 'utf8');
  const loteAntes = fs.readFileSync(lotes.arquivo(id), 'utf8');
  f.conta.lidas.length = 0;
  const r = await revisao.refazer(id, a, {}, { preparar: f.deps });
  assert.equal(r.motivo, 'isso joga fora os seus ajustes — refazer mesmo?');
  assert.equal(r.pedeSim, true);
  assert.equal(fs.readFileSync(caminho, 'utf8'), conteudo);
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), loteAntes);
  assert.deepEqual(f.conta.lidas, []);
  const ok = await revisao.refazer(id, a, { sim: true }, { preparar: semSorteio(f.deps) });
  assert.equal(ok.ok, true, ok.motivo);
  assert.equal(rascunhos.deQuem({ tarefa: a }), 'lote');
  assert.equal(rascunhos.ler({ tarefa: a }).foto, '3', 'a foto que ELE tinha escolhido fica');
  assert.deepEqual(dem(id, a).fotos.map((x) => [x.nome, x.de, x.selo]), [['r3.jpg', 'rascunho', undefined]], 'foto que ele trocou não leva o selo "escolhida pelo app"');
});

// ── Story 9.3b

test('9.3b ajustado: os PNGs da geração do estúdio, o pecaId e a conferência dele; desfaz a aprovação; refazer limpa o pecaId', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  assert.equal(revisao.aprovar(id, a).ok, true);
  const png = path.join(TMP, 'saida', 'estudio', `${a}.png`);
  fs.mkdirSync(path.dirname(png), { recursive: true });
  fs.writeFileSync(png, 'png do estúdio');
  const conf = [{ gravidade: 'erro', card: 1, texto: 'A peça: o texto passou da caixa ou da arte', i: 0 }];
  const r = revisao.ajustado(id, a, { pecaId: 77, arquivos: [png], conferencia: conf });
  assert.equal(r.ok, true, r.motivo);
  const d = dem(id, a);
  assert.deepEqual(d.arquivos, [png]);
  assert.deepEqual(d.conferencia, [{ gravidade: 'erro', card: 1, texto: 'A peça: o texto passou da caixa ou da arte' }]);
  assert.equal(d.revisao.pecaId, 77);
  assert.equal(d.revisao.decisao, null, 'a aprovação foi desfeita');
  assert.deepEqual(d.revisao.historico.map((h) => `${h.acao}:${h.de}→${h.para}`), ['aprovar:null→aprovada', 'ajustar no estúdio:aprovada→null']);
  // a conferência do estúdio manda: o erro dele pede "assim mesmo", e o sha1 é o do PNG do estúdio
  assert.equal(revisao.aprovar(id, a).recusado, true);
  assert.equal(revisao.aprovar(id, a, { assimMesmo: true }).ok, true);
  assert.equal(dem(id, a).revisao.arquivos[0].caminho, png);
  // PNG que sumiu: recusa e não toca em nada
  const antes = fs.readFileSync(lotes.arquivo(id), 'utf8');
  assert.match(revisao.ajustado(id, a, { pecaId: 78, arquivos: [path.join(TMP, 'nao-existe.png')] }).motivo, /não deixou o PNG/);
  assert.equal(fs.readFileSync(lotes.arquivo(id), 'utf8'), antes);
  // refeita, a demanda volta à prévia do lote: o pecaId do estúdio não pode ir para o envio
  const rf = await revisao.refazer(id, a, { mesmoModelo: true }, { preparar: semSorteio(f.deps) });
  assert.equal(rf.ok, true, rf.motivo);
  assert.equal(dem(id, a).revisao.pecaId, undefined);
});

test('9.3b ajustado: só pronta/aviso; a trava vale também aqui', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  const l = ler(id);
  l.demandas[0].situacao = 'precisa';
  l.demandas[0].motivo = 'já tem um rascunho seu';
  lotes.gravar(l);
  assert.match(revisao.ajustado(id, a, { arquivos: [] }).motivo, /^precisa de você/);
  l.demandas[0].situacao = 'pronta';
  Object.assign(l, { estado: 'preparando', pid: process.pid });
  lotes.gravar(l);
  assert.match(revisao.ajustado(id, a, { arquivos: [] }).motivo, /o lote está sendo preparado agora/);
});

test('ressalva 1 do QA da 9.3a: o Refazer guarda o aviso de foto repetida', () => {
  const { fotosDoRascunho } = require('../src/core/preparar-demanda.js');
  const d = { caminhoDaFoto: (n) => `/acervo/r${n}.jpg` };
  const forma = { carrossel: true, soTexto: [false, false, false] };
  const frase = 'o acervo do cliente tem 1 foto(s) para 3 card(s): repeti';
  const repetida = fotosDoRascunho({ valores: ['5', '5', '5'], fotos: [], avisos: ['outra coisa', frase] }, forma, d);
  assert.deepEqual(repetida.avisos, [frase], 'a frase da preparação volta');
  const nova = fotosDoRascunho({ valores: ['5', '6', '5'], fotos: [], avisos: [] }, forma, d);
  assert.deepEqual(nova.avisos, ['a mesma foto em mais de um card: 2 foto(s) para 3 card(s)'], 'repetição nova ganha frase própria');
  assert.deepEqual(fotosDoRascunho({ valores: ['5', '6', '7'], fotos: [], avisos: [frase] }, forma, d).avisos, [], 'sem repetição, sem aviso (a de antes não vale mais)');
  assert.deepEqual(fotosDoRascunho({ valores: ['5'], fotos: [], avisos: [] }, { carrossel: false, soTexto: [false] }, d).avisos, []);
});

test('ressalva 1 do QA da 9.3a, ponta a ponta: o Refazer de um carrossel com foto repetida continua "aviso"', async () => {
  const t = 'bia-carrossel';
  const demandas = { [t]: { id: t, nome: '21/10 Carrossel | Dra. Bia Uma Foto', status: 'a fazer', cliente: 'Dra. Bia Uma Foto', tipo: 'carrossel', titulo: null, quadros: ['um', 'dois', 'três'] } };
  const f = falsos({ demandas });
  const r = await prepararLote({ tarefas: [t] }, f.deps);
  const antes = r.lote.demandas[0];
  assert.equal(antes.situacao, 'aviso', antes.motivo);
  assert.ok(antes.avisos.some((a) => /1 foto\(s\) para 3 card\(s\): repeti/.test(a)), antes.avisos.join(' | '));
  const rf = await revisao.refazer(r.lote.id, t, { mesmoModelo: true }, { preparar: semSorteio(f.deps) });
  assert.equal(rf.ok, true, rf.motivo);
  const depois = dem(r.lote.id, t);
  assert.equal(depois.situacao, 'aviso', 'a mesma foto nos 3 cards: a ressalva fica');
  assert.ok(depois.avisos.some((a) => /1 foto\(s\) para 3 card\(s\): repeti/.test(a)), depois.avisos.join(' | '));
});

/**
 * O motivo e o antes × agora (09/11/2026, "comparar versões"). O motivo de refazer, desaprovar ou pular fica no histórico do lote; o Refazer guarda os PNGs de antes, porque regrava o mesmo nome.
 */

test('o motivo do Refazer fica no histórico; o PNG de antes fica guardado como versão', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  const antes = dem(id, a);
  const pngAntes = fs.readFileSync(antes.arquivos[0], 'utf8');
  const r = await revisao.refazer(id, a, { motivo: '  título apertado, a foto cobre o rosto  ' }, { preparar: semSorteio(f.deps) });
  assert.equal(r.ok, true, r.motivo);
  const depois = dem(id, a);
  assert.notEqual(fs.readFileSync(depois.arquivos[0], 'utf8'), pngAntes, 'o Refazer regravou o PNG');
  const [v] = depois.revisao.versoes;
  assert.equal(depois.revisao.versoes.length, 1);
  assert.equal(v.modelo, antes.modelo.codigo);
  assert.equal(v.motivo, 'título apertado, a foto cobre o rosto');
  assert.equal(fs.readFileSync(v.arquivos[0], 'utf8'), pngAntes, 'a versão guardada é a de ANTES');
  assert.ok(!depois.arquivos.includes(v.arquivos[0]), 'a cópia não é o arquivo que sobe');
  assert.equal(depois.revisao.historico.at(-1).motivo, 'título apertado, a foto cobre o rosto');
});

test('sem motivo, a versão de antes fica igual; as versões guardadas param em 5', async () => {
  const { id, tarefas: [a], f } = await loteCom(['a']);
  for (let i = 0; i < 6; i++) {
    const r = await revisao.refazer(id, a, { mesmoModelo: true }, { preparar: semSorteio(f.deps) });
    assert.equal(r.ok, true, r.motivo);
  }
  const v = dem(id, a).revisao.versoes;
  assert.equal(v.length, 5, 'só as 5 últimas');
  assert.ok(v.every((x) => x.arquivos.every((c) => fs.existsSync(c))));
  assert.equal(dem(id, a).revisao.historico.at(-1).motivo ?? '', '', 'sem motivo, o histórico não inventa um');
});

test('desaprovar e pular com motivo: fica no histórico; o refazer recusado (pede o sim) não guarda nada', async () => {
  const { id, tarefas: [a, b], f } = await loteCom(['a', 'b']);
  revisao.aprovar(id, a);
  assert.equal(revisao.desaprovar(id, a, { motivo: 'cor do destaque apagada' }).ok, true);
  assert.equal(revisao.pular(id, b, { motivo: 'cliente pediu para segurar' }).ok, true);
  assert.equal(dem(id, a).revisao.historico.at(-1).motivo, 'cor do destaque apagada');
  assert.equal(dem(id, b).revisao.historico.at(-1).motivo, 'cliente pediu para segurar');
  // rascunho DELE: o refazer pede o sim e não pode mexer em nada
  const r = await revisao.refazer(id, a, { motivo: 'não devia guardar' }, { preparar: f.deps, deQuem: () => 'dele' });
  assert.equal(r.pedeSim, true);
  assert.equal(dem(id, a).revisao.historico.at(-1).motivo, 'cor do destaque apagada', 'o pedido de sim não grava motivo');
  assert.equal(dem(id, a).revisao.versoes, undefined);
});

test('motivo longo é cortado em 300 caracteres', async () => {
  const { id, tarefas: [a] } = await loteCom(['a']);
  assert.equal(revisao.pular(id, a, { motivo: 'x'.repeat(900) }).ok, true);
  assert.equal(dem(id, a).revisao.historico.at(-1).motivo.length, 300);
});
