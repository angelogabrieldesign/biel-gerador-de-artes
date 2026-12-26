'use strict';

/**
 * A base: SQLite embutido do Node (`node:sqlite`), sem dependência externa.
 *
 * Por que SQLite e não o JSON único dos outros apps do autor: aqui são dezenas de clientes
 * × ~40 medidas de identidade, mais uma peça por post com 3 a 10 checagens de QA cada.
 * Em um ano de operação isso passa de 10 mil registros, e as perguntas que importam
 * ("quais regras mais falham", "quais clientes estão prontos") são uma linha em SQL
 * contra um laço carregando tudo na memória. O arquivo continua único e copiável.
 *
 * Gravação: SQLite já escreve em transação, então não há o dança-do-arquivo-temporário
 * do app-financias. O que se mantém é o backup espaçado — pelo mesmo motivo de lá: a UI
 * salva a cada campo que perde foco, e sem espaçamento as 10 gerações se consumiriam em
 * segundos, apagando justamente o estado bom que se queria guardar.
 */

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// O nome da PASTA da base não acompanha o nome do app (Biel - Gerador de Artes,
// desde 16/09/2026): a base, os backups e todos os caminhos gravados nela vivem aqui,
// e renomear a pasta seria uma migração sem ganho nenhum para quem usa.
const NOME_APP = 'Biel';
const INTERVALO_BACKUP_MS = 10 * 60 * 1000; // 10 minutos
const MAX_BACKUPS = 10;

/** Onde a base mora. GERADOR_BASE redireciona — é o que torna o teste isolado. */
function caminhoBase() {
  if (process.env.GERADOR_BASE) return process.env.GERADOR_BASE;
  // GERADOR_RAIZ_DADOS troca a pasta de dados inteira: a base vai junto (pastas.js põe o resto lá)
  if (process.env.GERADOR_RAIZ_DADOS) return path.join(process.env.GERADOR_RAIZ_DADOS, 'base.db');
  // No Windows (Epic 005), na pasta de dados do usuário — o Library/Application Support é do Mac.
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), NOME_APP, 'base.db');
  }
  return path.join(
    os.homedir(),
    'Library',
    'Application Support',
    NOME_APP,
    'base.db',
  );
}

function caminhoSchema() {
  return path.join(__dirname, 'schema.sql');
}

let conexao = null;
// Quanto uma escrita espera a outra soltar a base antes de desistir com SQLITE_BUSY (Story 9.2a,
// 20/10/2026). O WAL deixa ler junto, mas duas escritas ao mesmo tempo — o processo filho do lote
// (`modelos.sincronizar` a cada demanda), o app (gerar, rascunho, sincronia) e a CLI no terminal —
// sem espera dão "database is locked" na hora. Vale para TODA conexão, inclusive a do processo
// principal (gate do @qa, 20/10/2026: o @dev tinha ligado só no filho, e uma escrita do app no
// instante em que o filho sincroniza os modelos falhava — medido: 224 mil falhas em 4 s de disputa).
// A espera no principal dura no máximo uma transação do filho (`modelos.sincronizar` na cópia da
// base real, 17 modelos: mediana 1,7 ms, maior 7,7 ms); falhar a gravação de uma peça é muito pior
// que segurar a tela por esse tempo.
const ESPERA_PADRAO_MS = 5000;
let esperaDeTrava = ESPERA_PADRAO_MS;

/** Muda a espera (em ms) da conexão aberta e das próximas. */
function esperarTrava(ms) {
  esperaDeTrava = Math.max(0, Math.round(Number(ms) || 0));
  if (conexao) conexao.exec(`PRAGMA busy_timeout = ${esperaDeTrava}`);
}

/**
 * Abre a base, criando o arquivo e o schema na primeira vez.
 *
 * `foreign_keys` precisa ser ligado a cada conexão — não é propriedade do arquivo.
 * Sem isso, apagar um cliente deixaria tokens órfãos apontando para nada.
 */
function abrir() {
  if (conexao) return conexao;

  const arquivo = caminhoBase();
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const novo = !fs.existsSync(arquivo);

  conexao = new DatabaseSync(arquivo);
  conexao.exec('PRAGMA foreign_keys = ON');
  // WAL: a UI lê enquanto a CLI grava sem uma travar a outra.
  conexao.exec('PRAGMA journal_mode = WAL');
  conexao.exec(`PRAGMA busy_timeout = ${esperaDeTrava}`);

  if (novo) conexao.exec(fs.readFileSync(caminhoSchema(), 'utf8'));
  // As migrações rodam SEMPRE, também na base nova. Achado em 24/09/2026 (Story 1.7): o
  // schema.sql não tem as colunas acrescentadas depois (enquadramento, corpos, grupo, quadro),
  // e uma instalação nova quebrava no primeiro "Gerar" — só a base antiga dele funcionava.
  // Cada migração ignora o que já existe, então rodar de novo não muda nada.
  migrar(conexao);

  return conexao;
}

/**
 * Migrações de base já existente.
 *
 * Cada uma é uma coluna acrescentada com valor padrão — o app é de um usuário só e a
 * base dele não pode ser recriada do zero a cada mudança. `ALTER TABLE ADD COLUMN`
 * falha se a coluna já existe, e é por isso que o erro é engolido: a alternativa seria
 * uma tabela de versão para responder a mesma pergunta.
 */
function migrar(db) {
  // Tabelas que nasceram depois do schema original. `IF NOT EXISTS` deixa a base
  // antiga abrir sem migração manual, que é a regra desde o primeiro dia.
  db.exec(`
    CREATE TABLE IF NOT EXISTS rosto_cache (
      chave      TEXT PRIMARY KEY,   -- caminho|tamanho|data, para arquivo trocado contar como novo
      arquivo    TEXT NOT NULL,
      dados      TEXT,               -- o rosto principal em JSON, ou null se não achou
      criado_em  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `);

  const colunas = [
    ['foto', 'classificada', 'INTEGER NOT NULL DEFAULT 0'],
    ['template_slot', 'posicao', 'INTEGER NOT NULL DEFAULT 0'],
    ['template_slot', 'uma_linha', 'INTEGER NOT NULL DEFAULT 0'],
    // Escolhas visuais do modelo (faixa, alinhamento, posição, corpos): é o que
    // faz um modelo criado na tela ser diferente do modelo de onde ele saiu.
    ['template', 'escolhas', 'TEXT'],
    // O enquadramento usado na peça: é o que permite aprender o corte que deu
    // certo em vez de recomeçar do zero em cada capa.
    ['peca', 'enquadramento', 'TEXT'],
    // Os corpos de texto definidos à mão nesta peça. Ficam gravados pelo mesmo
    // motivo do enquadramento: poder repetir depois o que deu certo.
    ['peca', 'corpos', 'TEXT'],
    // Carrossel (17/09/2026): a peça passa a ser UM QUADRO de uma sequência. `grupo`
    // amarra os quadros do mesmo carrossel; `quadro` é a ordem dentro dele. Peça de
    // capa continua sendo grupo nulo e quadro 1 — nada que já existe muda.
    ['peca', 'grupo', 'TEXT'],
    ['peca', 'quadro', 'INTEGER NOT NULL DEFAULT 1'],
    // Posição e tamanho de cada bloco do modelo (Epic 003, 24/09/2026): o que o editor grava.
    ['template', 'layout', 'TEXT'],
    // Elementos que o editor adiciona ao modelo — retângulo, degradê… (Epic 004, 25/09/2026).
    ['template', 'elementos', 'TEXT'],
    // Estilo dos textos do modelo — cor, fonte, espaços, sombra… (pacote "texto completo", 26/09/2026).
    ['template', 'estilos', 'TEXT'],
    // Carrossel com um layout por posição — capa, miolo e final (28/09/2026, carrossel do Figma).
    ['template', 'posicoes', 'TEXT'],
    // Como a peça estava montada ao gerar — textos, quadros, fotos (a de baixo do antes e depois),
    // cortes, cores (29/09/2026): é por ele que "Ajustar (alteração)" reabre a peça igual.
    ['peca', 'estado', 'TEXT'],
    // A identidade da peça entre o Mac e o PC (Epic 005, 26/09/2026): o id numérico de um
    // computador é outra peça no outro. Toda peça ganha um uid, as antigas inclusive.
    ['peca', 'uid', 'TEXT'],
    // De quem é o modelo (13/10/2026): o slug do cliente, ou vazio = geral. É o slug, não o id, que
    // está no JSON do modelo — o id do cliente é outro em cada computador.
    ['template', 'dono', 'TEXT'],
    // Os espaços (Epic 010, 22/10/2026): o cliente é de um espaço (o slug; tudo o que já existia é da
    // Principal), e o modelo tem um alcance — `todos`, o slug de um espaço, ou vazio (= Principal).
    ['cliente', 'espaco', "TEXT NOT NULL DEFAULT 'principal'"],
    ['template', 'espaco', 'TEXT'],
  ];
  for (const [tabela, coluna, tipo] of colunas) {
    try {
      db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    } catch {
      /* já existe */
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS peca_uid ON peca (uid)');
  const semUid = db.prepare('SELECT id FROM peca WHERE uid IS NULL').all();
  if (semUid.length) {
    const dar = db.prepare('UPDATE peca SET uid = ? WHERE id = ?');
    for (const p of semUid) dar.run(require('node:crypto').randomUUID(), p.id);
  }
}

function fechar() {
  if (!conexao) return;
  conexao.close();
  conexao = null;
}

/**
 * Backup do arquivo inteiro, no máximo um a cada 10 minutos.
 *
 * Guarda 10 gerações. Devolve o caminho gravado, ou null quando pulou por ainda
 * estar dentro da janela — quem chama não precisa saber a regra, só o resultado.
 */
function backup() {
  const arquivo = caminhoBase();
  if (!fs.existsSync(arquivo)) return null;

  const pasta = path.join(path.dirname(arquivo), 'backups');
  fs.mkdirSync(pasta, { recursive: true });

  const gerados = fs
    .readdirSync(pasta)
    .filter((n) => n.startsWith('base-') && n.endsWith('.db'))
    .sort();

  const ultimo = gerados[gerados.length - 1];
  if (ultimo) {
    const quando = fs.statSync(path.join(pasta, ultimo)).mtimeMs;
    if (Date.now() - quando < INTERVALO_BACKUP_MS) return null;
  }

  const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
  const destino = path.join(pasta, `base-${carimbo}.db`);
  fs.copyFileSync(arquivo, destino);

  for (const velho of gerados.slice(0, Math.max(0, gerados.length + 1 - MAX_BACKUPS))) {
    fs.unlinkSync(path.join(pasta, velho));
  }

  return destino;
}

/** SELECT que devolve várias linhas. */
function consultar(sql, ...params) {
  return abrir().prepare(sql).all(...params);
}

/** SELECT de uma linha só; undefined quando não achou. */
function consultarUm(sql, ...params) {
  return abrir().prepare(sql).get(...params);
}

/** INSERT/UPDATE/DELETE. Devolve { changes, lastInsertRowid }. */
/**
 * Quem quer saber que a base mudou (Epic 005): a sincronia agenda um ciclo alguns segundos depois
 * de cada gravação, como no 3D (`store.aoSalvar`). Leitura não avisa.
 */
const ouvintes = new Set();
function aoGravar(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function executar(sql, ...params) {
  const r = abrir().prepare(sql).run(...params);
  for (const fn of ouvintes) {
    try {
      fn();
    } catch { /* quem ouve não derruba quem grava */ }
  }
  return r;
}

/**
 * Roda várias escritas como uma coisa só: ou todas valem, ou nenhuma.
 * Importar a identidade de um cliente pela metade é pior que não importar —
 * o gerador acharia que tem o DNA e produziria arte com meia marca.
 */
function emTransacao(fn) {
  const db = abrir();
  // IMMEDIATE (gate do @qa, 9.2a): pega a vez de escrever JÁ no começo. Com `BEGIN` simples, a
  // transação que lê antes de escrever (a sincronia, o importar) virava escritora no meio e, se o
  // filho do lote tivesse gravado nesse intervalo, dava SQLITE_BUSY na hora — sem passar pelo
  // busy_timeout (o SQLite não espera nesse caso: a leitura já ficou velha). Medido: 9,8 mil falhas
  // em 4 s com o busy_timeout ligado e `BEGIN`; zero com `BEGIN IMMEDIATE`.
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn(db);
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = {
  abrir,
  esperarTrava,
  fechar,
  backup,
  consultar,
  consultarUm,
  executar,
  emTransacao,
  caminhoBase,
  aoGravar,
  NOME_APP,
};
