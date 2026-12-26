'use strict';

/**
 * O retrato do `enviar` da CLI (Story 9.4a, AC 1, 20/10/2026) — caracterização em dois tempos.
 *
 * ANTES de o envio sair para src/core/enviar-peca.js, este teste rodou contra o `enviarPeca` velho da CLI
 * e gravou o retrato (`RETRATO_GRAVAR=1`): a saída, o código de saída, a ordem do que foi pedido ao
 * Drive e ao ClickUp falsos (método, caminho, corpo) e o `status`/`drive_url` de cada peça. DEPOIS, o
 * mesmo retrato tem de sair igual — menos as diferenças DE PROPÓSITO, listadas em `DE_PROPOSITO`, cada
 * uma conferindo o antes (gravado) e o agora.
 *
 * Processo REAL da CLI (`node src/cli/index.js enviar …`) com o Drive e o ClickUp de mentira
 * (`testes-navegador/_envio-falso.js`): nada sai desta máquina, e a chave do ClickUp é a de mentira.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'enviar-peca-cli-'));
process.env.GERADOR_BASE = path.join(TMP, 'base.db');
process.env.GERADOR_RAIZ_DADOS = TMP;
process.env.GERADOR_SAIDA = path.join(TMP, 'saida');
process.env.GERADOR_TEMPLATES = path.join(TMP, 'templates');
process.env.GERADOR_HOJE = '2026-10-21';
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
require('../testes-navegador/_modelos-do-git.js').copiarModelosDoGit(process.env.GERADOR_TEMPLATES);

const base = require('../src/core/store/base.js');
const modelos = require('../src/core/modelos.js');
const pecas = require('../src/core/pecas.js');

const RETRATO = path.join(__dirname, 'fixtures', 'retrato-enviar-cli.json');
const CONFIG = path.join(TMP, 'envio-falso.json');
const REGISTRO = path.join(TMP, 'envio-registro.jsonl');
const SAIDA = process.env.GERADOR_SAIDA;
fs.mkdirSync(SAIDA, { recursive: true });

modelos.sincronizar();
base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('env-cliente', 'Dra. Cliente Envio', 1)");
const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'env-cliente'").id;
const tpl = (c) => base.consultarUm('SELECT id FROM template WHERE codigo = ? ORDER BY versao DESC', c).id;
const DATA = '2026-10-25';
const png = (nome, conteudo = `png ${nome}`) => { const a = path.join(SAIDA, nome); fs.writeFileSync(a, conteudo); return a; };
const capa = (arquivo, tarefa) => pecas.registrar({ clienteId: cli, templateId: tpl('tpl-capa-02'), tipo: 'capa', dataPostagem: DATA, arquivo, valores: { headline: 'x' }, clickupTaskId: tarefa });
const GRUPO = `env-cliente-tpl-carrossel-01-${DATA}-tcar`;
const card = (n) => pecas.registrar({ clienteId: cli, templateId: tpl('tpl-carrossel-01'), tipo: 'carrossel', dataPostagem: DATA, arquivo: png(`${GRUPO}-0${n}.png`), valores: {}, clickupTaskId: 'tcar', grupo: GRUPO, quadro: n });

const PECAS = {
  capaComTarefa: capa(png('env-cliente-tpl-capa-02-2026-10-25-tc1.png'), 'tc1'),
  capaSemTarefa: capa(png('env-cliente-tpl-capa-02-2026-10-25.png'), null),
  capaNomeFalha: capa(png('env-cliente-tpl-capa-02-2026-10-25-tfalha.png'), 'tfalha'),
  card1: card(1), card2: card(2), card3: card(3),
  capaSumiu: capa(path.join(SAIDA, 'nao-existe.png'), 'tc1'),
};
const PASTA = `pasta-dra-cliente-envio-${DATA}`;
fs.writeFileSync(CONFIG, JSON.stringify({
  tarefas: {
    tc1: { name: 'Capa Reels Lifting | Dra. Cliente Envio', custom_fields: [{ id: '00000000-0000-4000-8000-000000000001', value: [{ id: 77, username: 'Copy Exemplo' }] }], creator: { id: 5, username: 'Quem Abriu' }, assignees: [{ id: 1 }] },
    tcar: { name: 'Carrossel 3 cards | Dra. Cliente Envio', custom_fields: [], creator: { id: 5, username: 'Quem Abriu' }, assignees: [{ id: 1 }, { id: 5 }] },
  },
  clickupErro: { tfalha: { tarefa: 500 } },
  // um carrossel de 5 que ficou de antes: os Card 4 e 5 sobram
  drive: { existentes: { [PASTA]: ['04 - Card 4.png', '05 - Card 5.png'] } },
}));

const ENV = {
  ...process.env,
  ENVIO_FALSO: CONFIG,
  ENVIO_FALSO_REGISTRO: REGISTRO,
  NODE_OPTIONS: `--require ${path.join(__dirname, '../testes-navegador/_envio-falso.js')}`,
};
const normalizar = (s) => String(s).split(TMP).join('<TMP>');

/** Um envio pela CLI real, e o que ele deixou: saída, código, eventos (na ordem) e as peças. */
function retratar(args, ids) {
  const antes = fs.existsSync(REGISTRO) ? fs.readFileSync(REGISTRO, 'utf8').length : 0;
  const r = spawnSync(process.execPath, [path.join(__dirname, '../src/cli/index.js'), 'enviar', ...args.map(String)], { env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const eventos = (fs.existsSync(REGISTRO) ? fs.readFileSync(REGISTRO, 'utf8').slice(antes) : '').split('\n').filter(Boolean).map((l) => JSON.parse(normalizar(l)));
  return {
    codigo: r.status,
    // o aviso do SQLite experimental leva o pid: fora do retrato
    saida: normalizar(`${r.stdout}${r.stderr}`).split('\n').filter((l) => l && !/ExperimentalWarning|--trace-warnings/.test(l)),
    eventos,
    pecas: ids.map((id) => {
      const p = base.consultarUm('SELECT id, status, drive_url FROM peca WHERE id = ?', id);
      return p ? [p.id, p.status, p.drive_url] : [id, null, null];
    }),
  };
}

// a ORDEM importa: a 2ª capa substitui a 1ª no Drive falso, e é parte do retrato
const CASOS = [
  ['capa com tarefa, sem --avisar', () => retratar([PECAS.capaComTarefa], [PECAS.capaComTarefa])],
  ['capa com tarefa, --avisar (substitui)', () => retratar([PECAS.capaComTarefa, '--avisar'], [PECAS.capaComTarefa])],
  ['capa sem tarefa, --avisar', () => retratar([PECAS.capaSemTarefa, '--avisar'], [PECAS.capaSemTarefa])],
  ['nome da tarefa que falha', () => retratar([PECAS.capaNomeFalha], [PECAS.capaNomeFalha])],
  ['carrossel inteiro, --avisar, com sobras na pasta', () => retratar([PECAS.card2, '--avisar'], [PECAS.card1, PECAS.card2, PECAS.card3])],
  ['carrossel, --cards 1,3 --avisar', () => retratar([PECAS.card1, '--cards', '1,3', '--avisar'], [PECAS.card1, PECAS.card2, PECAS.card3])],
  ['arquivo da peça sumiu', () => retratar([PECAS.capaSumiu, '--avisar'], [PECAS.capaSumiu])],
  ['peça que não existe', () => retratar([999, '--avisar'], [])],
];

/**
 * As diferenças DE PROPÓSITO da CLI (AC 1). Cada uma confere o ANTES (o retrato gravado contra a CLI
 * velha) e o AGORA. Fora daqui, tudo tem de sair igual.
 */
const so = (eventos, op) => eventos.filter((e) => e.op === op || e.metodo === op);
const DE_PROPOSITO = {
  // 1. sem o nome da tarefa, NADA sobe (a regra de 08/10 do estúdio). Antes: subia com o nome do arquivo
  //    local, ao lado da versão anterior — o duplicado em silêncio do QA (B10).
  'nome da tarefa que falha': (antes, agora) => {
    assert.equal(antes.codigo, 0);
    assert.deepEqual(so(antes.eventos, 'enviarArquivo').map((e) => e.nome), ['env-cliente-tpl-capa-02-2026-10-25-tfalha.png'], 'antes: subia com o nome local');
    assert.equal(agora.codigo, 1);
    assert.deepEqual(so(agora.eventos, 'enviarArquivo'), [], 'agora: nada sobe');
    assert.ok(agora.saida.some((l) => /^erro: não li o nome da tarefa no ClickUp \(ClickUp respondeu 500: .*\) — sem ele a arte subiria com outro nome, ao lado da anterior\. Nada foi enviado; tente de novo\.$/.test(l)), agora.saida.join('\n'));
    assert.deepEqual(agora.pecas.map((p) => p[1]), ['gerada'], 'a peça não é marcada como enviada');
    // o resto do caminho é o mesmo: procura a pasta (antes do nome, a ordem do estúdio) e lê a tarefa
    assert.deepEqual(agora.eventos.map((e) => e.op || `${e.metodo} ${e.caminho}`), ['resolverDestino', 'GET /task/tfalha']);
  },
  // 2. o carrossel inteiro avisa os "Card N" que sobraram de uma versão anterior, como o estúdio: uma
  //    listagem a mais no Drive (leitura) e uma linha por sobra. O resto é o retrato de antes.
  'carrossel inteiro, --avisar, com sobras na pasta': (antes, agora) => {
    const semSobras = { ...agora, saida: agora.saida.filter((l) => !/sobrou de uma versão anterior/.test(l)), eventos: agora.eventos.filter((e) => e.op !== 'listarPasta') };
    assert.deepEqual(semSobras, antes);
    assert.deepEqual(agora.saida.filter((l) => /sobrou/.test(l)), [
      '  ⚠ sobrou de uma versão anterior, na pasta: 04 - Card 4.png (não apago arquivo do Drive — tire à mão)',
      '  ⚠ sobrou de uma versão anterior, na pasta: 05 - Card 5.png (não apago arquivo do Drive — tire à mão)',
    ]);
    // a listagem vem depois dos três arquivos e antes do ClickUp, como no canal
    assert.deepEqual(agora.eventos.map((e) => e.op || e.metodo).slice(0, 6), ['resolverDestino', 'enviarArquivo', 'enviarArquivo', 'enviarArquivo', 'listarPasta', 'GET']);
  },
  // 3. `--cards 1,3` sobe só aqueles cards, e o comentário diz quais. Antes: a opção não existia e o
  //    carrossel inteiro subia de novo.
  'carrossel, --cards 1,3 --avisar': (antes, agora) => {
    assert.deepEqual(so(antes.eventos, 'enviarArquivo').map((e) => e.nome), ['01 - Card 1.png', '02 - Card 2.png', '03 - Card 3.png']);
    assert.equal(agora.codigo, 0, agora.saida.join('\n'));
    assert.deepEqual(so(agora.eventos, 'enviarArquivo').map((e) => e.nome), ['01 - Card 1.png', '03 - Card 3.png']);
    assert.match(so(agora.eventos, 'POST')[0].corpo.comment_text, /^🎨 Alteração no Drive — cards 1 e 3 substituídos\n/);
    assert.equal(so(agora.eventos, 'listarPasta').length, 0, 'envio parcial não confere sobras');
    assert.ok(agora.saida.includes('  comentário: avisada: Quem Abriu'), agora.saida.join('\n'));
  },
};
// o que a CLI NÃO mudou: `--avisar` continua obrigatório para escrever no ClickUp, e a conferência do
// arquivo continua antes de tudo (os casos fora de DE_PROPOSITO saem idênticos ao retrato de antes)

const gravar = process.env.RETRATO_GRAVAR === '1';
const gravado = gravar ? { casos: {} } : JSON.parse(fs.readFileSync(RETRATO, 'utf8'));

for (const [nome, rodar] of CASOS) {
  test(`retrato da CLI: ${nome}`, () => {
    const agora = rodar();
    if (gravar) { gravado.casos[nome] = agora; return; }
    const antes = gravado.casos[nome];
    assert.ok(antes, `o retrato de "${nome}" não foi gravado`);
    if (DE_PROPOSITO[nome]) return DE_PROPOSITO[nome](antes, agora);
    assert.deepEqual(agora, antes);
  });
}

test('nada saiu desta máquina e nada foi ao Drive de verdade', () => {
  if (gravar) fs.writeFileSync(RETRATO, `${JSON.stringify(gravado, null, 2)}\n`);
  const eventos = fs.readFileSync(REGISTRO, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(eventos.filter((e) => e.tipo === 'rede' || e.op === 'RECUSADO'), []);
});
