'use strict';

/**
 * O material da peça (Story 1.1, Epic 001 — opções da demanda, 23/09/2026).
 *
 * A demanda e as funções de IO entram prontas: nada aqui fala com ClickUp nem com Drive.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Base isolada: teste nunca toca a base de trabalho.
const BASE_TESTE = path.join(os.tmpdir(), `gerador-material-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const base = require('../src/core/store/base.js');
const material = require('../src/core/material.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
});

const MODELO = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../templates/capa/tpl-capa-02.json'), 'utf8'),
);

function novoCliente(slug, nome) {
  base.executar('INSERT INTO cliente (slug, nome, ativo) VALUES (?, ?, 1)', slug, nome);
  return base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug);
}

function fotoNoAcervo(clienteId, arquivo) {
  base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada)
     VALUES (?, ?, 'retrato', 0, 1)`,
    clienteId,
    arquivo,
  );
  return base.consultarUm('SELECT * FROM foto WHERE cliente_id = ? AND arquivo_path = ?', clienteId, arquivo);
}

const semRede = (extra = {}) => ({
  medidas: () => ({ largura: 1080, altura: 1920 }),
  baixarFoto: () => {
    throw new Error('não era para baixar nada neste teste');
  },
  ...extra,
});

const DEMANDA = {
  id: 'abc123',
  url: 'https://app.clickup.com/t/abc123',
  cliente: 'Dr. Exemplo',
  dataPostagem: '2026-09-25',
  titulo: 'A massa que descansava virou o pão que faltava',
  foto: null,
};

const raniere = novoCliente('mat-exemplo', 'Dr. Exemplo');
const gama = novoCliente('mat-gama', 'Dra. Segunda');
const semAcervo = novoCliente('mat-vazio', 'Dr. Sem Acervo');
const doAcervo = fotoNoAcervo(raniere.id, '/tmp/acervo-exemplo.jpg');

// --------------------------------------------------------------------- frase

test('frase à mão vence a da demanda', () => {
  const m = material.montarMaterial({ cliente: raniere, demanda: DEMANDA, frase: 'Outra frase' }, semRede());
  assert.equal(m.frase, 'Outra frase');
  assert.equal(m.fraseDe, 'manual');
});

test('demanda sem título não inventa frase, avisa', () => {
  const m = material.montarMaterial({ cliente: raniere, demanda: { ...DEMANDA, titulo: null } }, semRede());
  assert.equal(m.frase, null);
  assert.equal(m.fraseDe, null);
  assert.ok(m.avisos.some((a) => /TÍTULO DA CAPA/.test(a)));
});

// ---------------------------------------------------------------------- foto

test('a foto que a copy escolheu vem antes do acervo', () => {
  const pedidos = [];
  const m = material.montarMaterial(
    { cliente: raniere, demanda: { ...DEMANDA, foto: { fileId: 'drive-1', de: 'foto escolhida' } } },
    semRede({ baixarFoto: (tarefa, fileId) => { pedidos.push([tarefa, fileId]); return '/tmp/da-copy.jpg'; } }),
  );
  assert.equal(m.foto.origem, 'copy');
  assert.equal(m.foto.caminho, '/tmp/da-copy.jpg');
  assert.equal(m.foto.de, 'foto escolhida');
  assert.deepEqual(pedidos, [['abc123', 'drive-1']]);
});

test('foto da copy que não baixa cai no acervo e diz o erro', () => {
  const m = material.montarMaterial(
    { cliente: raniere, demanda: { ...DEMANDA, foto: { fileId: 'drive-1', de: 'foto' } } },
    semRede({ baixarFoto: () => { throw new Error('sem permissão no Drive'); } }),
  );
  assert.equal(m.foto.origem, 'acervo');
  assert.equal(m.foto.caminho, '/tmp/acervo-exemplo.jpg');
  assert.ok(m.avisos.some((a) => /sem permissão no Drive/.test(a)));
});

test('sem foto na demanda nem no acervo: peça sem foto, avisada', () => {
  const m = material.montarMaterial({ cliente: semAcervo, demanda: DEMANDA }, semRede());
  assert.equal(m.foto, null);
  assert.ok(m.avisos.some((a) => /sem foto/.test(a)));
});

test('montar o material NÃO gasta a foto do rodízio', () => {
  const antes = base.consultarUm('SELECT ultimo_uso, vezes_usada FROM foto WHERE id = ?', doAcervo.id);
  const m = material.montarMaterial({ cliente: raniere, demanda: DEMANDA }, semRede());
  assert.equal(m.foto.fotoId, doAcervo.id);
  const depois = base.consultarUm('SELECT ultimo_uso, vezes_usada FROM foto WHERE id = ?', doAcervo.id);
  assert.deepEqual(depois, antes);
});

// --------------------------------------------------------------------- autor

test('autor: sem token é o nome do cliente; com token, o token', () => {
  const sem = material.montarMaterial({ cliente: semAcervo, frase: 'x' }, semRede());
  assert.deepEqual(sem.autor, { nome: 'Dr. Sem Acervo', handle: '' });

  const gravar = (chave, valor) =>
    base.executar(
      `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
       VALUES (?, 'textos', ?, ?, 'manual', 1.0)`,
      semAcervo.id, chave, valor,
    );
  gravar('autor_nome', 'Dr. Fulano');
  gravar('autor_handle', '@dr.fulano');
  const com = material.montarMaterial({ cliente: semAcervo, frase: 'x' }, semRede());
  assert.deepEqual(com.autor, { nome: 'Dr. Fulano', handle: '@dr.fulano' });
});

// ----------------------------------------------------------------- preencher

test('preencher divide a frase no modelo e põe o autor', () => {
  const m = material.montarMaterial({ cliente: raniere, demanda: DEMANDA }, semRede());
  const p = material.preencher(MODELO, m);
  // A dobradiça fica na primeira linha, como nas capas de exemplo (ver frase.js).
  assert.equal(p.valores.headline, 'A massa que descansava virou');
  assert.equal(p.valores.destaque, 'o pão que faltava');
  assert.equal(p.valores.autor_nome, 'Dr. Exemplo');
  assert.deepEqual(p.problemas, []);
});

test('texto acima do limite é AVISO, nunca problema (decisão de 15/09/2026)', () => {
  // O dividir já quebra em linhas que cabem; o que sobra do limite é palavra maior que ele.
  const estreito = { slots: [{ slot: 'headline', tipo: 'texto', obrigatorio: true, max_caracteres: 10 }] };
  const p = material.preencher(estreito, { frase: 'Fermentação de verdade', autor: {} });
  assert.deepEqual(p.problemas, []);
  assert.equal(p.avisos.length, 1);
  assert.match(p.avisos[0], /"headline" tem 11 caracteres/);
});

test('sem frase, o problema é o obrigatório que falta', () => {
  const p = material.preencher(MODELO, { frase: null, autor: { nome: 'Dr. X' } });
  assert.ok(p.problemas.some((x) => /headline/.test(x)));
});

test('o itálico da copy passa intacto', () => {
  const p = material.preencher(MODELO, { frase: 'Ela não gostava de pão integral. Depois disso *amou*', autor: {} });
  assert.ok(Object.values(p.valores).some((v) => v.includes('*amou*')));
});

// ------------------------------------------------------------------- cliente

test('cliente da demanda exige o prenome', () => {
  assert.equal(material.clienteDaDemanda({ cliente: 'Dr. Exemplo' }).id, raniere.id);
  assert.equal(material.clienteDaDemanda({ cliente: 'Dra. Segunda' }).id, gama.id);
  assert.equal(material.clienteDaDemanda({ cliente: 'Dr. Ninguém' }), null);
});

// ------------------------------------------------------------ lerMaterial

test('tarefa de outro cliente com o slug de um cliente é erro, mesmo fora da base', async () => {
  // Achado rodando de verdade (23/09/2026): `material drexemplo --tarefa <capa do Dr. Fi
  // Qui>` montava a capa do Exemplo com a foto do Fi, porque o Fi não está na base.
  const doFi = async () => ({ ...DEMANDA, cliente: 'Dr. Pessoa Exemplo Seis', foto: null });
  await assert.rejects(
    material.lerMaterial({ slug: 'mat-exemplo', tarefa: 'x' }, { lerDemanda: doFi, ...semRede() }),
    /a demanda é de Dr. Pessoa Exemplo Seis, não de Dr. Exemplo/,
  );
  const daGama = async () => ({ ...DEMANDA, cliente: 'Dra. Segunda', foto: null });
  await assert.rejects(
    material.lerMaterial({ slug: 'mat-exemplo', tarefa: 'x' }, { lerDemanda: daGama, ...semRede() }),
    /a demanda é de Dra. Segunda, não de Dr. Exemplo/,
  );
});

test('tarefa do próprio cliente monta o material dele', async () => {
  const doExemplo = async () => ({ ...DEMANDA });
  const { material: m } = await material.lerMaterial({ tarefa: 'x' }, { lerDemanda: doExemplo, ...semRede() });
  assert.equal(m.cliente.id, raniere.id);
  assert.equal(m.fraseDe, 'demanda');
});

test('carrossel: foto de cada card só se for IMAGEM; vídeo fica de fora, avisado', () => {
  const baixados = [];
  const m = material.montarMaterial(
    { cliente: raniere, demanda: { ...DEMANDA, tipo: 'carrossel', quadros: ['a', 'b', 'c'], fotosDosQuadros: ['img1', 'vid2', null] } },
    semRede({
      metadados: (id) => (id === 'vid2' ? { mimeType: 'video/mp4', size: '900000000' } : { mimeType: 'image/jpeg', size: '2000000', name: `${id}.jpg` }),
      baixarFoto: (tarefa, id) => { baixados.push(id); return `/tmp/${id}.jpg`; },
    }),
  );
  assert.deepEqual(m.fotosQuadros, ['/tmp/img1.jpg', null, null]);
  assert.deepEqual(baixados, ['img1'], 'o vídeo NÃO pode ser baixado');
  assert.ok(m.avisos.some((a) => /quadro 2: .*video\/mp4/.test(a)));
});
