'use strict';

/**
 * Apagar modelo e lixeira (25/09/2026, pedido dele: "uma opção de apagar modelos, mesmo os
 * antigos e os novos"). Pasta de modelos e base isoladas: o teste nunca toca os reais.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-lixeira-'));
// Só os modelos versionados: o que ele cria e apaga no app não muda o catálogo do teste.
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(PASTA);
process.env.GERADOR_TEMPLATES = PASTA;
const BASE_TESTE = path.join(os.tmpdir(), `gerador-lixeira-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const modelos = require('../src/core/modelos.js');
const base = require('../src/core/store/base.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
  fs.rmSync(PASTA, { recursive: true, force: true });
});

modelos.sincronizar();
const ativos = () => modelos.listar().map((m) => m.codigo);

test('apagar tira da grade, guarda na lixeira e mantém a linha na base (as peças apontam para ela)', () => {
  base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('lx', 'Dr. Lixeira', 1)");
  const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'lx'");
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-capa-03'");
  base.executar("INSERT INTO peca (cliente_id, template_id, tipo, arquivo_path) VALUES (?, ?, 'capa', '/x.png')", cli.id, tpl.id);

  const r = modelos.apagar('tpl-capa-03');
  assert.deepEqual(r, { codigo: 'tpl-capa-03', nome: r.nome, pecas: 1 });
  assert.ok(!ativos().includes('tpl-capa-03'));
  assert.ok(!fs.existsSync(path.join(PASTA, 'capa/tpl-capa-03.json')));
  assert.ok(fs.existsSync(path.join(PASTA, '_lixeira/capa/tpl-capa-03.json')));
  // O HTML fica: cópias de um calibrado usam o HTML dele.
  assert.ok(fs.existsSync(path.join(PASTA, 'capa/tpl-capa-03.html')));
  assert.equal(base.consultarUm("SELECT ativo FROM template WHERE codigo = 'tpl-capa-03'").ativo, 0);
  assert.deepEqual(modelos.lixeira().map((m) => m.codigo), ['tpl-capa-03']);
});

test('restaurar devolve o modelo como estava', () => {
  const m = modelos.restaurar('tpl-capa-03');
  assert.equal(m.codigo, 'tpl-capa-03');
  assert.ok(ativos().includes('tpl-capa-03'));
  assert.deepEqual(modelos.lixeira(), []);
  assert.throws(() => modelos.restaurar('tpl-capa-03'), /não está na lixeira/);
});

test('apagar a cópia não leva o HTML do original junto', () => {
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Cópia para apagar' });
  modelos.apagar(copia.codigo);
  assert.ok(fs.existsSync(path.join(PASTA, 'capa/tpl-capa-02.html')));
  assert.ok(ativos().includes('tpl-capa-02'));
  modelos.restaurar(copia.codigo);
});

test('código de modelo apagado ou desativado nunca é reusado pela próxima cópia', () => {
  // Na base, um tpl-capa-09 desativado (como o 04 real): as peças dele não podem ganhar outro dono.
  base.executar(
    "INSERT INTO template (codigo, nome, tipo, largura, altura, html_path, ativo) VALUES ('tpl-capa-09', 'antigo', 'capa', 1080, 1920, '/x.html', 0)",
  );
  const maior = Math.max(...modelos.lerDaPasta().map((m) => Number(m.codigo.replace('tpl-capa-', ''))).filter(Number.isFinite));
  assert.ok(maior < 9);
  const nova = modelos.duplicar('tpl-capa-02', { nome: 'Depois do 09' });
  assert.equal(nova.codigo, 'tpl-capa-10');

  // E o que está na lixeira também conta — mesmo numa base nova (outra máquina), que não tem a
  // linha desativada: restaurar depois colidiria com a cópia que ganhou o mesmo código.
  modelos.apagar('tpl-capa-10');
  base.executar("DELETE FROM template WHERE codigo = 'tpl-capa-10'");
  assert.equal(modelos.duplicar('tpl-capa-02', { nome: 'Depois da lixeira' }).codigo, 'tpl-capa-11');
  assert.throws(() => modelos.duplicar('tpl-capa-02', { nome: 'x', codigo: 'tpl-capa-10' }), /já foi usado/);
  assert.throws(() => modelos.duplicar('tpl-capa-02', { nome: 'x', codigo: 'tpl-capa-09' }), /já foi usado/);
});

// Pacote "área de trabalho" (26/09/2026): modelo do zero, sobre a tela em branco do formato.
test('criar do zero: próximo código livre, editável, sem campos até ele adicionar', () => {
  const m = modelos.criarEmBranco('carrossel', 'Do zero de teste');
  assert.match(m.codigo, /^tpl-carrossel-\d{2}$/);
  assert.equal(m.largura, 1080);
  assert.equal(m.altura, 1350);
  assert.equal(m.slots.length, 0);
  const json = JSON.parse(fs.readFileSync(path.join(PASTA, `carrossel/${m.codigo}.json`), 'utf8'));
  assert.equal(json.base, 'tpl-carrossel-branco');
  assert.throws(() => modelos.criarEmBranco('video', 'x'), /não existe/);
  assert.throws(() => modelos.criarEmBranco('capa', ' '), /nome/);
  // Editável na hora: aceita elementos.
  assert.equal(modelos.salvarElementos(m.codigo, [{ id: 'el-1', tipo: 'texto', slot: 'titulo_1', x: 0, y: 0, largura: 500 }]).slots.length, 1);
});

// Epic 005 (26/09/2026): no PC, os modelos que vêm com o app vão para a pasta de dados.
test('instalarModelosDoApp: HTML sempre; JSON só se não existir nem na lixeira; no Mac, nada', () => {
  const doApp = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-do-app-'));
  fs.mkdirSync(path.join(doApp, 'capa'));
  fs.writeFileSync(path.join(doApp, 'capa', 'tpl-capa-02.html'), '<b>desenho novo</b>');
  fs.writeFileSync(path.join(doApp, 'capa', 'tpl-capa-02.json'), '{"nome":"do app"}');
  fs.writeFileSync(path.join(doApp, 'capa', 'tpl-capa-77.json'), '{"nome":"novo do app"}');
  fs.writeFileSync(path.join(doApp, 'capa', 'tpl-capa-78.json'), '{"nome":"apagado no PC"}');
  fs.mkdirSync(path.join(PASTA, '_lixeira', 'capa'), { recursive: true });
  fs.writeFileSync(path.join(PASTA, '_lixeira', 'capa', 'tpl-capa-78.json'), '{"nome":"apagado no PC"}');
  const jsonAntes = fs.readFileSync(path.join(PASTA, 'capa', 'tpl-capa-02.json'), 'utf8');

  const n = modelos.instalarModelosDoApp(doApp);
  assert.equal(n, 2, 'o HTML e o modelo novo');
  assert.equal(fs.readFileSync(path.join(PASTA, 'capa', 'tpl-capa-02.html'), 'utf8'), '<b>desenho novo</b>', 'HTML é código: vai sempre');
  assert.equal(fs.readFileSync(path.join(PASTA, 'capa', 'tpl-capa-02.json'), 'utf8'), jsonAntes, 'o modelo que já existe não é pisado');
  assert.ok(fs.existsSync(path.join(PASTA, 'capa', 'tpl-capa-77.json')));
  assert.ok(!fs.existsSync(path.join(PASTA, 'capa', 'tpl-capa-78.json')), 'apagado (lixeira) não volta');
  assert.equal(modelos.instalarModelosDoApp(PASTA), 0, 'no Mac a origem é a própria pasta');
  fs.rmSync(path.join(PASTA, 'capa', 'tpl-capa-77.json'));
  fs.rmSync(path.join(PASTA, '_lixeira', 'capa', 'tpl-capa-78.json'));
  fs.rmSync(doApp, { recursive: true, force: true });
});
