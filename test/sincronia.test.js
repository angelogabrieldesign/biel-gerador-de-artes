'use strict';

/**
 * A sincronia Mac ↔ PC (Epic 005, 26/09/2026), com DOIS computadores de mentira — cada um com a
 * sua base e a sua pasta de dados — e um servidor de mentira que fala o mesmo
 * protocolo. O que importa: o que um faz aparece no outro, com o caminho DAQUELA máquina;
 * o id numérico nunca atravessa; editar coisas diferentes nos dois mantém as duas; no mesmo
 * registro vence o mais recente; e o servidor nunca vê nada legível.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sincronia-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

// Dois computadores: a base e a raiz de dados de cada um.
const MAQ = {
  mac: { base: path.join(TMP, 'mac', 'base.db'), raiz: path.join(TMP, 'mac', 'projeto') },
  pc: { base: path.join(TMP, 'pc', 'base.db'), raiz: path.join(TMP, 'pc', 'Biel') },
};
for (const m of Object.values(MAQ)) fs.mkdirSync(m.raiz, { recursive: true });

// Os modelos que vêm com o app (HTML) existem nos dois — só os JSON viajam.
for (const m of Object.values(MAQ)) {
  require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(path.join(m.raiz, 'templates'));
}

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const sincronia = require('../src/core/sincronia.js');

/** Troca de computador: fecha a base de um, aponta tudo para o outro. */
function em(nome) {
  base.fechar();
  process.env.GERADOR_BASE = MAQ[nome].base;
  process.env.GERADOR_RAIZ_DADOS = MAQ[nome].raiz;
  delete process.env.GERADOR_TEMPLATES;
  delete process.env.GERADOR_SAIDA;
  fs.mkdirSync(path.dirname(MAQ[nome].base), { recursive: true });
  base.abrir();
}

// ── o servidor de mentira: o protocolo do Worker, em memória ─────────────────────────────
const servidor = { registros: new Map(), rev: 0, arquivos: new Map(), vistos: [] };
global.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const rota = u.pathname.replace(/^\/api\/sync\/?/, '');
  const metodo = init.method || 'GET';
  const json = (d, status = 200) => ({ ok: status < 400, status, json: async () => d, arrayBuffer: async () => Buffer.from(JSON.stringify(d)) });
  if (rota === 'mudancas') {
    const desde = Number(u.searchParams.get('desde')) || 0;
    const lista = [...servidor.registros.values()].filter((r) => r.rev > desde).sort((a, b) => a.rev - b.rev);
    return json({ rev: lista.length ? lista.at(-1).rev : desde, mais: false, registros: lista });
  }
  if (rota === 'enviar') {
    for (const r of JSON.parse(init.body).registros) {
      servidor.vistos.push(r.chave, r.dados);
      const atual = servidor.registros.get(r.chave);
      if (atual && !(r.em > atual.em)) continue; // vence o mais recente
      servidor.registros.set(r.chave, { ...r, rev: ++servidor.rev });
    }
    return json({ ok: true });
  }
  if (rota === 'arquivos') return json({ arquivos: [...servidor.arquivos.keys()].map((nome) => ({ nome })) });
  const m = /^arquivo\/(.+)$/.exec(rota);
  if (m && metodo === 'PUT') { servidor.arquivos.set(m[1], Buffer.from(init.body)); return json({ ok: true }); }
  if (m) {
    const b = servidor.arquivos.get(m[1]);
    return b ? { ok: true, status: 200, arrayBuffer: async () => b } : json({ erro: 'não existe' }, 404);
  }
  return json({ erro: 'rota?' }, 404);
};

const CHAVE = 'k'.repeat(43);
// nenhuma chave de verdade entra no teste
delete process.env.MAGNIFIC_API_KEY;

before(() => {
  // No Mac: um cliente com logo, uma fonte, uma foto, um modelo duplicado e uma peça gerada.
  em('mac');
  modelos.sincronizar();
  base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('dra', 'Dra. Teste', 1)");
  const cid = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra'").id;
  const logo = path.join(MAQ.mac.raiz, 'dados', 'assets', 'dra', 'logo.png');
  fs.mkdirSync(path.dirname(logo), { recursive: true });
  fs.writeFileSync(logo, 'logo-do-mac');
  base.executar("INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, 'assets', 'logo_topo', ?)", cid, logo);
  base.executar("INSERT INTO marca_token (cliente_id, grupo, chave, valor) VALUES (?, 'cores', 'accent', '#ff0000')", cid);
  const copia = modelos.duplicar('tpl-capa-02', { nome: 'Da Dra.' });
  const arte = path.join(MAQ.mac.raiz, 'saida', 'dra-capa.png');
  fs.mkdirSync(path.dirname(arte), { recursive: true });
  fs.writeFileSync(arte, 'png-da-arte');
  require('../src/core/pecas.js').registrar({ clienteId: cid, templateId: copia.id, tipo: 'capa', arquivo: arte, valores: { headline: 'Olá do Mac' } });
  require('../src/core/ajustes.js').gravar('magnific_api_key', 'chave-magnific-do-mac');
  require('../src/core/ajustes.js').gravarChave('clickup', 'pk_clickup_do_mac_789');
  sincronia.configurar({ chave: CHAVE, servidor: 'https://servidor.teste' });
});

test('o Mac sobe tudo, e o servidor não vê nada legível', async () => {
  em('mac');
  const r = await sincronia.sincronizar();
  assert.ok(r.subiram > 5, `subiram ${r.subiram}`);
  assert.ok(r.enviados >= 2, 'a logo e a arte subiram');
  const tudo = servidor.vistos.join(' ') + [...servidor.arquivos.values()].map((b) => b.toString('latin1')).join(' ');
  // 'dra' sozinho aparecia por ACASO no texto cifrado (base64 aleatório), ~1 rodada em 13 — o
  // teste falhava sem vazamento nenhum (28/09/2026). O nome do registro inteiro não sai por acaso.
  for (const legivel of ['chave-magnific-do-mac', 'pk_clickup_do_mac', 'cliente/dra', 'Dra. Teste', 'Olá do Mac', 'logo-do-mac', 'png-da-arte', '#ff0000', 'tpl-capa']) {
    assert.ok(!tudo.includes(legivel), `o servidor viu "${legivel}"`);
  }
});

test('o PC recebe tudo, com os caminhos DELE e ids dele', async () => {
  em('pc');
  sincronia.configurar({ chave: CHAVE, servidor: 'https://servidor.teste' });
  const r = await sincronia.sincronizar();
  assert.ok(r.desceram > 5 && r.baixados >= 2, JSON.stringify(r));
  const c = base.consultarUm("SELECT id, nome FROM cliente WHERE slug = 'dra'");
  assert.equal(c.nome, 'Dra. Teste');
  const logo = base.consultarUm("SELECT valor FROM marca_token WHERE cliente_id = ? AND chave = 'logo_topo'", c.id).valor;
  assert.equal(logo, path.join(MAQ.pc.raiz, 'dados', 'assets', 'dra', 'logo.png'), 'caminho do PC, não do Mac');
  assert.equal(fs.readFileSync(logo, 'utf8'), 'logo-do-mac');
  // o modelo duplicado chegou como arquivo e entrou no catálogo
  const copia = modelos.listar().find((m) => m.nome === 'Da Dra.');
  assert.ok(copia, 'o modelo do Mac está na grade do PC');
  // a peça: ligada ao cliente e ao modelo DAQUI, com os textos e a arte
  const p = base.consultarUm('SELECT * FROM peca WHERE cliente_id = ?', c.id);
  assert.equal(p.template_id, copia.id);
  assert.equal(base.consultarUm('SELECT valor FROM peca_valor WHERE peca_id = ?', p.id).valor, 'Olá do Mac');
  assert.equal(fs.readFileSync(p.arquivo_path, 'utf8'), 'png-da-arte');
  assert.ok(p.arquivo_path.startsWith(MAQ.pc.raiz));
  // a chave da Magnific chegou pela sincronia
  assert.equal(require('../src/core/magnific.js').chaveSeHouver(), 'chave-magnific-do-mac');
  assert.equal(require('../src/core/clickup.js').token(), 'pk_clickup_do_mac_789', 'a do ClickUp também chegou');
});

test('editar coisas diferentes nos dois mantém as duas; o mesmo registro fica com o mais recente', async () => {
  // PC muda a cor; Mac muda o nome — registros diferentes.
  em('pc');
  const cidPc = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra'").id;
  base.executar("UPDATE marca_token SET valor = '#00ff00' WHERE cliente_id = ? AND chave = 'accent'", cidPc);
  await sincronia.sincronizar({ agora: () => 2e12 });
  em('mac');
  base.executar("UPDATE cliente SET nome = 'Dra. Teste Nova' WHERE slug = 'dra'");
  await sincronia.sincronizar({ agora: () => 2e12 + 1 });
  const cidMac = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra'").id;
  assert.equal(base.consultarUm("SELECT valor FROM marca_token WHERE cliente_id = ? AND chave = 'accent'", cidMac).valor, '#00ff00', 'a cor do PC chegou');
  em('pc');
  await sincronia.sincronizar({ agora: () => 2e12 + 2 });
  assert.equal(base.consultarUm("SELECT nome FROM cliente WHERE slug = 'dra'").nome, 'Dra. Teste Nova', 'o nome do Mac chegou');

  // Os dois mudam a MESMA cor: vence o mais recente (o PC, depois).
  em('mac');
  base.executar("UPDATE marca_token SET valor = '#111111' WHERE chave = 'accent'");
  await sincronia.sincronizar({ agora: () => 3e12 });
  em('pc');
  base.executar("UPDATE marca_token SET valor = '#222222' WHERE chave = 'accent'");
  await sincronia.sincronizar({ agora: () => 3e12 + 5 });
  em('mac');
  await sincronia.sincronizar({ agora: () => 3e12 + 6 });
  assert.equal(base.consultarUm("SELECT valor FROM marca_token WHERE chave = 'accent'").valor, '#222222');
});

test('arte refeita com o MESMO nome atualiza no outro; peça apagada some no outro', async () => {
  em('mac');
  const arte = path.join(MAQ.mac.raiz, 'saida', 'dra-capa.png');
  fs.writeFileSync(arte, 'png-refeito');
  await sincronia.sincronizar({ agora: () => 4e12 });
  em('pc');
  await sincronia.sincronizar({ agora: () => 4e12 + 1 });
  assert.equal(fs.readFileSync(path.join(MAQ.pc.raiz, 'saida', 'dra-capa.png'), 'utf8'), 'png-refeito');

  em('mac');
  const p = base.consultarUm('SELECT id FROM peca LIMIT 1');
  base.executar('DELETE FROM peca_valor WHERE peca_id = ?', p.id);
  base.executar('DELETE FROM uso_template WHERE peca_id = ?', p.id);
  base.executar('DELETE FROM peca WHERE id = ?', p.id);
  await sincronia.sincronizar({ agora: () => 5e12 });
  em('pc');
  const r = await sincronia.sincronizar({ agora: () => 5e12 + 1 });
  assert.equal(base.consultarUm('SELECT COUNT(*) AS n FROM peca').n, 0);
  assert.equal(r.subiram, 0, 'a remoção que veio do Mac não volta como remoção do PC');
});

test('modelo apagado (lixeira) no PC vai para a lixeira do Mac', async () => {
  em('pc');
  const copia = modelos.listar().find((m) => m.nome === 'Da Dra.');
  modelos.apagar(copia.codigo);
  await sincronia.sincronizar({ agora: () => 6e12 });
  em('mac');
  await sincronia.sincronizar({ agora: () => 6e12 + 1 });
  assert.ok(!modelos.listar().some((m) => m.codigo === copia.codigo));
  assert.ok(modelos.lixeira().some((m) => m.codigo === copia.codigo));
});

test('app que ignorou a chave do ClickUp (protocolo antigo) recebe ela ao se atualizar', async () => {
  // o PC do jeito que o app antigo deixou: o registro já passou pela descida, sem a chave aplicada
  em('pc');
  await sincronia.sincronizar({ agora: () => 8e12 });
  require('../src/core/ajustes.js').gravar('clickup_api_key', undefined);
  const estado = JSON.parse(fs.readFileSync(sincronia.caminhoEstado(), 'utf8'));
  delete estado.hashes['ajuste/clickup_api_key'];
  fs.writeFileSync(sincronia.caminhoEstado(), JSON.stringify({ ...estado, protocolo: 1 }));
  await sincronia.sincronizar({ agora: () => 8e12 + 1 });
  assert.equal(require('../src/core/clickup.js').token(), 'pk_clickup_do_mac_789');
});

// ── 08/10/2026, revisão de QA ─────────────────────────────────────────────────────────────
const H = 3600e3;
const T0 = 9e12; // depois de todos os relógios de mentira dos testes acima
const quando = (ms) => { const d = new Date(ms); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };

test('o que muda DURANTE um ciclo (enquanto os downloads correm) sobe no próximo, não some', async () => {
  em('pc');
  base.executar("UPDATE marca_token SET valor = '#333333' WHERE chave = 'accent'");
  await sincronia.sincronizar({ agora: () => T0 });
  em('mac');
  // no meio do ciclo do Mac (depois de aplicar o que veio do PC), ele mexe em OUTRA coisa
  await sincronia.sincronizar({
    agora: () => T0 + 1,
    aoAplicar: () => base.executar("UPDATE cliente SET nome = 'Nome mudado no meio' WHERE slug = 'dra'"),
  });
  await sincronia.sincronizar({ agora: () => T0 + 2 }); // o ciclo seguinte (o "deNovo" do app)
  em('pc');
  await sincronia.sincronizar({ agora: () => T0 + 3 });
  assert.equal(base.consultarUm("SELECT nome FROM cliente WHERE slug = 'dra'").nome, 'Nome mudado no meio');
});

test('mesma peça editada nos dois: vence a EDIÇÃO mais recente, não quem sincronizou por último', async () => {
  em('mac');
  const cid = base.consultarUm("SELECT id FROM cliente WHERE slug = 'dra'").id;
  const tpl = base.consultarUm("SELECT id FROM template WHERE codigo = 'tpl-capa-02'").id;
  require('../src/core/pecas.js').registrar({ clienteId: cid, templateId: tpl, tipo: 'capa', arquivo: null, valores: { headline: 'peça do conflito' } });
  await sincronia.sincronizar({ agora: () => T0 + 10 });
  em('pc');
  await sincronia.sincronizar({ agora: () => T0 + 11 });
  const uid = base.consultarUm("SELECT p.uid FROM peca p JOIN peca_valor v ON v.peca_id = p.id WHERE v.valor = 'peca do conflito' OR v.valor = 'peça do conflito'").uid;
  // o PC edita ONTEM e fica desligado; o Mac edita HOJE e sincroniza; o PC sincroniza depois
  base.executar('UPDATE peca SET drive_url = ?, atualizado_em = ? WHERE uid = ?', 'do-pc-ontem', quando(T0 + 1 * H), uid);
  em('mac');
  base.executar('UPDATE peca SET drive_url = ?, atualizado_em = ? WHERE uid = ?', 'do-mac-hoje', quando(T0 + 5 * H), uid);
  await sincronia.sincronizar({ agora: () => T0 + 5 * H });
  em('pc');
  await sincronia.sincronizar({ agora: () => T0 + 8 * H });
  assert.equal(base.consultarUm('SELECT drive_url FROM peca WHERE uid = ?', uid).drive_url, 'do-mac-hoje', 'o PC aplicou a edição mais nova');
  em('mac');
  await sincronia.sincronizar({ agora: () => T0 + 9 * H });
  assert.equal(base.consultarUm('SELECT drive_url FROM peca WHERE uid = ?', uid).drive_url, 'do-mac-hoje', 'e a de ontem não voltou por cima no Mac');
});

test('o estado da peça e os rascunhos vão para o outro computador, com os caminhos DELE', async () => {
  em('mac');
  const fotoMac = path.join(MAQ.mac.raiz, 'dados', 'fotos', 'dra', 'retrato.jpg');
  const p = base.consultarUm("SELECT p.id, p.uid FROM peca p JOIN peca_valor v ON v.peca_id = p.id WHERE v.valor = 'peça do conflito'");
  base.executar('UPDATE peca SET estado = ? WHERE id = ?', JSON.stringify({ quadros: [{ foto: fotoMac }], fotosDoDrive: ['id-1'] }), p.id);
  require('../src/core/rascunhos.js').salvar({ tarefa: 'tarefa123', slug: 'dra', modelo: 'tpl-capa-02', foto: fotoMac, valores: { headline: 'rascunho do Mac' } });
  await sincronia.sincronizar({ agora: () => T0 + 10 * H });
  em('pc');
  await sincronia.sincronizar({ agora: () => T0 + 11 * H });
  const fotoPc = path.join(MAQ.pc.raiz, 'dados', 'fotos', 'dra', 'retrato.jpg');
  const estado = JSON.parse(base.consultarUm('SELECT estado FROM peca WHERE uid = ?', p.uid).estado);
  assert.equal(estado.quadros[0].foto, fotoPc, 'o caminho da foto é o do PC');
  assert.deepEqual(estado.fotosDoDrive, ['id-1']);
  const r = require('../src/core/rascunhos.js').ler({ tarefa: 'tarefa123' });
  assert.equal(r?.valores?.headline, 'rascunho do Mac');
  assert.equal(r.foto, fotoPc);
});

// Story 8.32 (20/10/2026): a biblioteca da marca vai e volta — a do cliente como token, a geral como
// arquivo de dados/biblioteca, e a imagem do selo como arquivo de dados/elementos.
test('biblioteca da marca: o item do cliente (com imagem) e o geral vão ao PC; apagar no PC apaga no Mac', async () => {
  const bib = require('../src/core/biblioteca-da-marca.js');
  const IMG = `${'b'.repeat(20)}.png`;
  em('mac');
  fs.mkdirSync(path.join(MAQ.mac.raiz, 'dados', 'elementos'), { recursive: true });
  fs.writeFileSync(path.join(MAQ.mac.raiz, 'dados', 'elementos', IMG), 'selo-do-mac');
  const selo = { id: 'el-1', tipo: 'imagem', arquivo: IMG, x: 10, y: 10, largura: 120, altura: 120 };
  const botao = { id: 'el-2', tipo: 'retangulo', x: 0, y: 200, largura: 300, altura: 80, fundo: { tipo: 'cor', cor: 'accent' } };
  bib.guardar({ cliente: 'dra' }, 'Selo da Dra', [selo]);
  bib.guardar({ geral: true }, 'Botão de todos', [botao]);
  await sincronia.sincronizar({ agora: () => T0 + 12 * H });
  em('pc');
  await sincronia.sincronizar({ agora: () => T0 + 13 * H });
  const doCliente = bib.listar({ cliente: 'dra' });
  assert.deepEqual(doCliente.map((i) => i.nome), ['Selo da Dra']);
  assert.equal(doCliente[0].elementos[0].arquivo, IMG, 'só o nome do arquivo, igual nos dois computadores');
  assert.equal(fs.readFileSync(path.join(MAQ.pc.raiz, 'dados', 'elementos', IMG), 'utf8'), 'selo-do-mac', 'a imagem do selo chegou');
  assert.deepEqual(bib.listar({ geral: true }).map((i) => i.nome), ['Botão de todos']);

  bib.remover({ cliente: 'dra' }, 'Selo da Dra');
  bib.remover({ geral: true }, 'Botão de todos');
  await sincronia.sincronizar({ agora: () => T0 + 14 * H });
  em('mac');
  await sincronia.sincronizar({ agora: () => T0 + 15 * H });
  assert.deepEqual(bib.listar({ cliente: 'dra' }), [], 'o item do cliente saiu do Mac também');
  assert.deepEqual(bib.listar({ geral: true }), [], 'e o geral');
});

// QA (Quinn, 20/10/2026, Story 9.1a): as prévias do `lote preparar` (saida/lote/<id>/<tarefa>/) ficam
// no computador onde rodaram, como as opções — o arquivo do lote não viaja. A arte de verdade viaja.
test('prévias do lote (saida/lote) não sobem; a arte da saída sobe', async () => {
  em('mac');
  const previa = path.join(MAQ.mac.raiz, 'saida', 'lote', '20261020-101010', 'tarefa1', 'card-01.png');
  fs.mkdirSync(path.dirname(previa), { recursive: true });
  fs.writeFileSync(previa, 'previa-do-lote');
  const arte = path.join(MAQ.mac.raiz, 'saida', 'arte-do-dia.png');
  fs.writeFileSync(arte, 'arte-do-dia');
  await sincronia.sincronizar();
  em('pc');
  await sincronia.sincronizar();
  assert.equal(fs.existsSync(path.join(MAQ.pc.raiz, 'saida', 'arte-do-dia.png')), true, 'controle: a arte viajou');
  assert.equal(fs.existsSync(path.join(MAQ.pc.raiz, 'saida', 'lote')), false, 'a prévia do lote ficou no Mac');
});
