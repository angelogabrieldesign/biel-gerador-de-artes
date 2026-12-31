'use strict';

/**
 * Nenhuma ferramenta de tarefas é obrigatória (26/12/2026): sem chave e sem pasta, o app não busca nada; a
 * pasta do Cadu vale também no espaço principal; e a demanda do Cadu nunca encosta no ClickUp.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ferramenta-opcional-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = path.join(TMP, 'raiz');
delete process.env.CLICKUP_API_KEY;

require('../src/core/store/base.js').abrir();
const espacos = require('../src/core/espacos.js');
const dd = require('../src/core/demandas-do-design.js');
const { enviarPeca, origemDoPost } = require('../src/core/enviar-peca.js');
const PASTA = 'PASTAdoCADU1234567890abc';

test('a origem das demandas: nenhuma, ClickUp com a chave, e a pasta do Cadu na frente', () => {
  assert.equal(espacos.fonteDasDemandas('principal'), null);
  process.env.CLICKUP_API_KEY = 'pk_falso_para_teste';
  try {
    assert.equal(espacos.fonteDasDemandas('principal'), 'clickup');
    assert.equal(espacos.fonteDasDemandas(null), 'clickup', 'sem espaço dito, é o principal');
    espacos.criar('Loja');
    assert.equal(espacos.fonteDasDemandas('loja'), null, 'o ClickUp é só do espaço principal');
    espacos.configurar('principal', { demandas: PASTA });
    assert.equal(espacos.fonteDasDemandas('principal'), 'cadu');
    espacos.configurar('principal', { demandas: '' });
    assert.equal(espacos.fonteDasDemandas('principal'), 'clickup', 'tirar a pasta volta ao ClickUp');
  } finally { delete process.env.CLICKUP_API_KEY; }
});

test('o contrato que o Cadu grava é aceito, e o que ele lê é o que o Biel devolve', () => {
  const v = dd.validar({ contrato: 'angeloia-demanda', versao: 1, id: 'design-p1-d1', tipo: 'capa', texto: 'Pão às 6h', cliente: 'aurora' });
  assert.equal(v.id, 'design-p1-d1');
  assert.throws(() => dd.validar({ contrato: 'outro', versao: 1, id: 'a', tipo: 'capa' }), /contrato "outro"/);
  const o = origemDoPost({ peca: { slug: 'aurora', cliente_nome: 'Aurora', tipo: 'capa' }, espaco: 'loja', demanda: 'ad:loja:design-p1-d1', data: '2026-08-18', titulo: 'Pão' });
  assert.deepEqual([o.contrato, o.versao, o.demanda.id], ['angeloia-origem', 1, 'design-p1-d1']);
});

test('enviar no espaço principal uma demanda do Cadu: nem lê o nome da tarefa, nem avisa o ClickUp', async () => {
  const nuncaClickUp = async () => { throw new Error('não devia falar com o ClickUp'); };
  const peca = { id: 1, slug: 'aurora', tipo: 'capa', cliente_nome: 'Aurora', arquivo_path: 'a.png', clickup_task_id: 'ad:principal:design-p1-d1' };
  const r = await enviarPeca({ pecaId: 1, data: '2026-08-18', avisarClickUp: true }, {
    porId: () => peca, paraEnviar: () => [peca], marcarEnviada: () => {},
    espacoDoCliente: () => ({ slug: 'principal', clickup: true }),
    resolverDestino: () => ({ caminho: 'Aurora/18', pasta: { id: 'P' } }),
    enviarArquivo: () => ({ substituiu: false }), linkDaPasta: () => 'link', listarPasta: () => [],
    nomeNoDrive: () => 'a.png', nomeDaTarefa: nuncaClickUp, fecharCiclo: nuncaClickUp,
  });
  assert.deepEqual([r.arquivos, r.ciclo, r.tarefa], [1, null, null]);
});

test('a pasta da demanda do Cadu tem nome que o Windows aceita, e a do ClickUp não muda', () => {
  const { nomeDaTarefa } = require('../src/core/pastas.js');
  assert.equal(nomeDaTarefa('ad:loja:design-p1-d1'), 'ad-loja-design-p1-d1');
  assert.equal(nomeDaTarefa('86exmp001'), '86exmp001');
});

test('os modelos de fábrica servem a todo espaço: um espaço novo não nasce vazio', () => {
  const modelos = require('../src/core/modelos.js');
  modelos.sincronizar();
  const lista = modelos.listar();
  assert.ok(lista.length >= 5);
  assert.deepEqual(lista.filter((m) => !espacos.serve(m, 'loja')).map((m) => m.codigo), []);
});

test('o exemplo de arquivo do documento é aceito', () => {
  const doc = fs.readFileSync(path.join(__dirname, '../docs/PASTA-DE-DEMANDAS.md'), 'utf8');
  assert.equal(dd.validar(JSON.parse(/```json\n([\s\S]*?)```/.exec(doc)[1])).id, 'bolo-18-08');
});
