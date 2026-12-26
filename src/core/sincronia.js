'use strict';

/**
 * A sincronia do Biel entre o Mac e o PC (Epic 005, pedido dele em 26/09/2026: "crie o app
 * para Windows para eu usar no PC e deixe sincronizado! confira como foi feito nos outros apps").
 *
 * COPIADA do loja (`src/core/sincronia.js`), onde nasceu e foi testada — regra dele: o que
 * existe pronto num app se reusa nos outros. O ciclo, o protocolo e a criptografia são os de lá
 * (ver os comentários lá). Os dados continuam separados: servidor, banco e chave próprios
 * (configurado por quem usa o app).
 *
 * ## O que é diferente do 3D
 *
 * - **A base é SQLite, não um JSON.** `decompor` lê as tabelas e devolve registros com chave
 *   NATURAL (o cliente pelo apelido, o token por cliente+grupo+chave, a fonte por família+peso+
 *   estilo); as referências entre tabelas viajam pela chave natural, nunca pelo id numérico — o
 *   "cliente 4" do Mac pode ser outro no PC. A peça, que não tem nome natural, ganhou `uid`.
 * - **Caminhos portáveis.** A base guarda caminho absoluto do Mac. Na saída ele vira `@/dados/…`
 *   (relativo à pasta de dados) e, na entrada, o caminho desta máquina. A base local não muda.
 * - **Os modelos** (templates/<tipo>/<código>.json, inclusive a lixeira) viajam como registro.
 * - **Arquivos por índice.** Cada arquivo sincronizado é um registro `arquivo/<caminho>` com o
 *   hash do conteúdo — vence a versão mais recente, então um arquivo trocado com o mesmo nome
 *   (a arte refeita no mesmo dia) atualiza no outro computador. O conteúdo vai para o R2 pelo
 *   hash, selado: a mesma imagem nunca sobe duas vezes.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const base = require('./store/base.js');
const pastas = require('./pastas.js');

// Sem servidor padrão: a sincronia entre dois computadores precisa de um servidor SEU (não vem neste
// repositório). Defina GERADOR_SYNC_SERVIDOR ou passe `servidor` ao ligar.
const SERVIDOR = process.env.GERADOR_SYNC_SERVIDOR || '';
// 2 (27/09/2026): as chaves do ClickUp e do Figma passaram a viajar. O app antigo recebia o registro
// delas, ignorava e dava como visto — a descida recomeça do zero uma vez, e agora elas se aplicam.
const PROTOCOLO = 2;

/**
 * O que sincroniza de arquivo (decisão dele: as artes vão junto). Fica de fora o que é cache e se
 * refaz sozinho — `cache`, `miniaturas`, `tmp` — e o que vem do Drive e o PC baixa de novo quando
 * precisar: `demandas` (413 MB de fotos baixadas por demanda) e `videos` (originais).
 */
// `biblioteca` (20/10/2026, Story 8.32): a biblioteca GERAL da marca, um JSON por item — o único lugar
// global que já sincroniza (o item do cliente vai como token). Apagar lá vira `rm` aqui.
const PASTAS_DE_DADOS = ['assets', 'fontes', 'fotos', 'melhoradas', 'referencias', 'takes', 'elementos', 'biblioteca', 'modelos-de-card', 'espacos'];
// as opções são prévias descartáveis; as prévias do lote também (QA da 9.1a, 20/10/2026): o arquivo
// do lote (dados/lotes) não viaja, então no outro computador ninguém as lê — e um lote de 20
// carrosséis passa de 100 MB a cada `lote preparar`, numa pasta nova por lote
const FORA_DA_SAIDA = new Set(['opcoes', 'lote']);

// ── criptografia (a do 3D; só o sal muda: a chave de um app não abre o outro) ────────────

function derivar(chave, uso) {
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(chave, 'utf8'), Buffer.from('biel-sync'), Buffer.from(uso), 32));
}
function chavesDe(chave) {
  return { acesso: derivar(chave, 'acesso').toString('base64url'), cripto: derivar(chave, 'cripto'), nomes: derivar(chave, 'nomes') };
}
/** O token que o servidor conhece — o `SYNC_TOKEN` do Worker é ESTE, não a chave. */
const tokenDeAcesso = (chave) => chavesDe(chave).acesso;

function selarBytes(k, dados) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k.cripto, iv);
  const corpo = Buffer.concat([c.update(dados), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]);
}
function abrirBytes(k, selado) {
  const d = crypto.createDecipheriv('aes-256-gcm', k.cripto, selado.subarray(0, 12));
  d.setAuthTag(selado.subarray(12, 28));
  try {
    return Buffer.concat([d.update(selado.subarray(28)), d.final()]);
  } catch {
    throw new Error('um dado do servidor não abre com esta chave — a chave deste computador é outra?');
  }
}
const selar = (k, obj) => selarBytes(k, Buffer.from(JSON.stringify(obj))).toString('base64');
const abrir = (k, texto) => JSON.parse(abrirBytes(k, Buffer.from(String(texto), 'base64')).toString());
const impressao = (k, nome) => crypto.createHmac('sha256', k.nomes).update(nome).digest('hex').slice(0, 40);

// ── estado (ao lado da base) ────────────────────────────────────────────────────────────

const caminhoEstado = () => path.join(path.dirname(base.caminhoBase()), 'sincronia.json');
function lerEstado() {
  try {
    return JSON.parse(fs.readFileSync(caminhoEstado(), 'utf8'));
  } catch {
    return {};
  }
}
function gravarEstado(e) {
  fs.mkdirSync(path.dirname(caminhoEstado()), { recursive: true });
  const tmp = `${caminhoEstado()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(e, null, 2));
  fs.renameSync(tmp, caminhoEstado());
}

/** JSON com as chaves em ordem: o mesmo objeto dá o mesmo hash nas duas máquinas. */
function estavel(v) {
  if (Array.isArray(v)) return `[${v.map(estavel).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${estavel(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v === undefined ? null : v);
}
const hash = (v) => crypto.createHash('sha1').update(estavel(v)).digest('hex');

// ── caminhos portáveis ──────────────────────────────────────────────────────────────────

/** Caminho desta máquina → portável: `@/dados/fotos/x.jpg` (dentro da raiz) ou `~/…` (casa). */
function portavel(p) {
  if (!p) return p;
  const raiz = pastas.raiz();
  const casa = os.homedir();
  const rel = (de) => path.relative(de, p).split(path.sep).join('/');
  if (p.startsWith(raiz + path.sep)) return `@/${rel(raiz)}`;
  if (p.startsWith(casa + path.sep)) return `~/${rel(casa)}`;
  return p;
}
/** Portável → caminho desta máquina. */
function local(p) {
  if (!p || typeof p !== 'string') return p;
  if (p.startsWith('@/')) return path.join(pastas.raiz(), ...p.slice(2).split('/'));
  if (p.startsWith('~/')) return path.join(os.homedir(), ...p.slice(2).split('/'));
  return p;
}
const eCaminho = (v) => typeof v === 'string' && (v.startsWith('/') || /^[A-Za-z]:[\\/]/.test(v));
/** Todos os caminhos dentro de um objeto (o estado da peça, um rascunho), para lá e para cá. */
const mapear = (v, f) => (Array.isArray(v) ? v.map((x) => mapear(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [f(k), mapear(x, f)])) : f(v));
const objetoPortavel = (v) => mapear(v, (x) => (eCaminho(x) ? portavel(x) : x));
const objetoLocal = (v) => mapear(v, (x) => (typeof x === 'string' && /^[@~]\//.test(x) ? local(x) : x));

// ── a base em registros ─────────────────────────────────────────────────────────────────

const chaveDaFonte = (f) => `${f.familia}|${f.peso}|${f.estilo || 'normal'}`;

/** Os arquivos sincronizados: caminho relativo à raiz, com '/' (igual no Mac e no Windows). */
function arquivosSincronizados() {
  const lista = [];
  const varrer = (dir, rel, pular = new Set()) => {
    let nomes;
    try {
      nomes = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const n of nomes) {
      if (n.startsWith('.') || pular.has(n)) continue;
      const p = path.join(dir, n);
      const st = fs.statSync(p);
      if (st.isDirectory()) varrer(p, `${rel}/${n}`);
      else lista.push({ rel: `${rel}/${n}`, caminho: p, st });
    }
  };
  for (const pasta of PASTAS_DE_DADOS) varrer(pastas.dados(pasta), `dados/${pasta}`);
  varrer(pastas.saida(), 'saida', FORA_DA_SAIDA);
  return lista;
}

/** sha1 do arquivo, guardado por caminho+data+tamanho: 45 MB não se relê a cada minuto. */
const cacheDeHash = new Map();
function hashDoArquivo(a) {
  const k = `${a.caminho}|${a.st.mtimeMs}|${a.st.size}`;
  if (!cacheDeHash.has(k)) cacheDeHash.set(k, crypto.createHash('sha1').update(fs.readFileSync(a.caminho)).digest('hex'));
  return cacheDeHash.get(k);
}

function estadoPortavel(texto) {
  try { return JSON.stringify(objetoPortavel(JSON.parse(texto))); } catch { return null; }
}
function estadoLocal(texto) {
  try { return JSON.stringify(objetoLocal(JSON.parse(texto))); } catch { return null; }
}

function decompor() {
  const regs = {};
  const clientes = base.consultar('SELECT * FROM cliente');
  const slugDe = Object.fromEntries(clientes.map((c) => [c.id, c.slug]));
  for (const c of clientes) {
    regs[`cliente/${c.slug}`] = { nome: c.nome, nome_clickup: c.nome_clickup, figma_file_key: c.figma_file_key, drive_folder_id: c.drive_folder_id, clickup_id: c.clickup_id, squad: c.squad, ativo: c.ativo, maturidade: c.maturidade, espaco: c.espaco || 'principal' };
  }
  for (const t of base.consultar('SELECT * FROM marca_token')) {
    if (!slugDe[t.cliente_id]) continue;
    regs[`token/${slugDe[t.cliente_id]}/${t.grupo}/${t.chave}`] = { valor: eCaminho(t.valor) ? portavel(t.valor) : t.valor, unidade: t.unidade, origem: t.origem, confianca: t.confianca, observacao: t.observacao };
  }
  const fontes = base.consultar('SELECT * FROM fonte');
  const fonteDe = Object.fromEntries(fontes.map((f) => [f.id, chaveDaFonte(f)]));
  for (const f of fontes) regs[`fonte/${chaveDaFonte(f)}`] = { arquivo: portavel(f.arquivo_path), entrega: f.entrega, licenca: f.licenca, licenca_nota: f.licenca_nota };
  for (const cf of base.consultar('SELECT * FROM cliente_fonte')) {
    if (slugDe[cf.cliente_id] && fonteDe[cf.fonte_id]) regs[`papel/${slugDe[cf.cliente_id]}/${cf.papel}`] = { fonte: fonteDe[cf.fonte_id] };
  }
  for (const f of base.consultar('SELECT * FROM foto')) {
    if (!slugDe[f.cliente_id]) continue;
    const id = f.arquivo_path ? portavel(f.arquivo_path) : `drive:${f.drive_id}`;
    regs[`foto/${slugDe[f.cliente_id]}/${id}`] = { drive_id: f.drive_id, arquivo: portavel(f.arquivo_path), tipo: f.tipo, tags: f.tags, paciente: f.paciente, ultimo_uso: f.ultimo_uso, vezes_usada: f.vezes_usada, classificada: f.classificada };
  }
  const codigoDe = Object.fromEntries(base.consultar('SELECT id, codigo FROM template').map((t) => [t.id, t.codigo]));
  const valores = {};
  for (const v of base.consultar('SELECT * FROM peca_valor')) (valores[v.peca_id] ||= {})[v.slot] = v.valor;
  for (const p of base.consultar('SELECT * FROM peca')) {
    if (!p.uid || !slugDe[p.cliente_id]) continue;
    regs[`peca/${p.uid}`] = {
      cliente: slugDe[p.cliente_id], modelo: codigoDe[p.template_id] || null, tipo: p.tipo, data_postagem: p.data_postagem, clickup_task_id: p.clickup_task_id,
      arquivo: portavel(p.arquivo_path), drive_url: p.drive_url, status: p.status, tentativas: p.tentativas, gerado_em: p.gerado_em,
      enquadramento: p.enquadramento, corpos: p.corpos, grupo: p.grupo, quadro: p.quadro, valores: valores[p.id] || {},
      // O carrossel inteiro, para o "Ajustar (alteração)" e o "foto já usada" valerem no outro
      // computador (08/10/2026, QA) — com os caminhos portáveis, como o resto.
      ...(p.estado ? { estado: estadoPortavel(p.estado) } : {}),
    };
  }
  // Os rascunhos (08/10/2026, QA): o comentário de rascunhos.js sempre disse que iam para o outro
  // computador, e não iam. Viajam como registro, com os caminhos portáveis.
  for (const r of require('./rascunhos.js').listar()) {
    try { regs[`rascunho/${require('./rascunhos.js').chave(r)}`] = objetoPortavel(r); } catch { /* sem chave: não é rascunho válido */ }
  }
  // Os modelos: o JSON de cada um, na grade e na lixeira.
  for (const [onde, raiz] of [['grade', pastas.templates()], ['lixeira', pastas.templates('_lixeira')]]) {
    let tipos = [];
    try {
      tipos = fs.readdirSync(raiz).filter((t) => !t.startsWith('_') && !t.startsWith('.') && fs.statSync(path.join(raiz, t)).isDirectory());
    } catch { /* sem lixeira */ }
    for (const tipo of tipos) {
      for (const n of fs.readdirSync(path.join(raiz, tipo)).filter((x) => x.endsWith('.json'))) {
        const codigo = n.slice(0, -5);
        // Um modelo não fica nos dois lugares: a lixeira é "apagado com volta".
        regs[`modelo/${tipo}/${codigo}`] = { json: JSON.parse(fs.readFileSync(path.join(raiz, tipo, n), 'utf8')), lixeira: onde === 'lixeira' };
      }
    }
  }
  // As chaves das APIs (ClickUp, Figma, Magnific), cifradas como tudo.
  const ajustes = require('./ajustes.js');
  for (const [id, c] of Object.entries(ajustes.CHAVES)) {
    const v = ajustes.chave(id);
    if (v) regs[`ajuste/${c.nome}`] = { valor: v };
  }
  for (const a of arquivosSincronizados()) regs[`arquivo/${a.rel}`] = { sha1: hashDoArquivo(a), tamanho: a.st.size };
  return regs;
}

// ── aplicar o que veio do outro computador ──────────────────────────────────────────────

// Na ordem das dependências: cliente e fonte antes do que aponta para eles; o modelo antes da peça.
const ORDEM = ['ajuste', 'cliente', 'fonte', 'token', 'papel', 'modelo', 'foto', 'peca', 'rascunho', 'arquivo'];
const tipoDa = (chave) => chave.slice(0, chave.indexOf('/'));

function idDoCliente(slug) {
  return base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug)?.id;
}

/** Aplica os registros na base e nos modelos. Devolve os arquivos a baixar. */
function aplicarRegistros(vindos) {
  const baixar = [];
  let mexeuNosModelos = false;
  const ordenados = [...vindos].sort((a, b) => ORDEM.indexOf(tipoDa(a.chave)) - ORDEM.indexOf(tipoDa(b.chave)));
  // Os modelos primeiro, e o catálogo relido já: a peça que chega no mesmo lote aponta para o
  // modelo pelo código, e sem ele no catálogo ela era pulada (achado pelo teste em 26/09/2026).
  const modelosVindos = ordenados.filter((r) => tipoDa(r.chave) === 'modelo');
  for (const { chave, dados: v, apagado } of modelosVindos) {
    const [, tipoModelo, codigo] = chave.split('/');
    if (!/^[a-z]+$/.test(tipoModelo) || !/^[a-z0-9-]+$/.test(codigo)) continue;
    const naGrade = pastas.templates(tipoModelo, `${codigo}.json`);
    const naLixeira = pastas.templates('_lixeira', tipoModelo, `${codigo}.json`);
    fs.rmSync(naGrade, { force: true });
    fs.rmSync(naLixeira, { force: true });
    if (!apagado) {
      const destino = v.lixeira ? naLixeira : naGrade;
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, JSON.stringify(v.json, null, 2) + '\n');
    }
    mexeuNosModelos = true;
  }
  if (mexeuNosModelos) require('./modelos.js').sincronizar();
  base.emTransacao(() => {
    for (const { chave, dados: v, apagado } of ordenados.filter((r) => tipoDa(r.chave) !== 'modelo')) {
      const partes = chave.split('/');
      const tipo = partes[0];
      if (tipo === 'ajuste') {
        // chave que some do outro lado não apaga a daqui: sem ela o "melhorar foto" para
        const conhecida = Object.values(require('./ajustes.js').CHAVES).some((c) => c.nome === partes[1]);
        if (!apagado && conhecida && v?.valor) require('./ajustes.js').gravar(partes[1], v.valor);
        continue;
      }
      if (tipo === 'cliente') {
        const slug = partes[1];
        if (apagado) { base.executar('UPDATE cliente SET ativo = 0 WHERE slug = ?', slug); continue; }
        base.executar(
          `INSERT INTO cliente (slug, nome, nome_clickup, figma_file_key, drive_folder_id, clickup_id, squad, ativo, maturidade)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(slug) DO UPDATE SET nome = excluded.nome, nome_clickup = excluded.nome_clickup, figma_file_key = excluded.figma_file_key,
             drive_folder_id = excluded.drive_folder_id, clickup_id = excluded.clickup_id, squad = excluded.squad, ativo = excluded.ativo,
             maturidade = excluded.maturidade, atualizado_em = datetime('now','localtime')`,
          slug, v.nome, v.nome_clickup ?? null, v.figma_file_key ?? null, v.drive_folder_id ?? null, v.clickup_id ?? null, v.squad ?? null, v.ativo ?? 1, v.maturidade ?? 0,
        );
        // o espaço (Epic 010) só muda quando vem: o registro de um app antigo, sem o campo, não devolve
        // ao espaço principal o cliente que mudou de espaço
        if (typeof v.espaco === 'string' && /^[a-z0-9]+$/.test(v.espaco)) base.executar('UPDATE cliente SET espaco = ? WHERE slug = ?', v.espaco, slug);
      } else if (tipo === 'fonte') {
        const [familia, peso, estilo] = partes.slice(1).join('/').split('|');
        if (apagado) { base.executar("UPDATE fonte SET entrega = 'ausente' WHERE familia = ? AND peso = ? AND estilo = ?", familia, Number(peso), estilo); continue; }
        base.executar(
          `INSERT INTO fonte (familia, peso, estilo, arquivo_path, entrega, licenca, licenca_nota) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(familia, peso, estilo) DO UPDATE SET arquivo_path = excluded.arquivo_path, entrega = excluded.entrega,
             licenca = excluded.licenca, licenca_nota = excluded.licenca_nota`,
          familia, Number(peso), estilo, local(v.arquivo) ?? null, v.entrega, v.licenca, v.licenca_nota ?? null,
        );
      } else if (tipo === 'token') {
        const [slug, grupo, ...resto] = partes.slice(1);
        const cid = idDoCliente(slug);
        if (!cid) continue;
        const ch = resto.join('/');
        if (apagado) { base.executar('DELETE FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?', cid, grupo, ch); continue; }
        base.executar(
          `INSERT INTO marca_token (cliente_id, grupo, chave, valor, unidade, origem, confianca, observacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET valor = excluded.valor, unidade = excluded.unidade, origem = excluded.origem,
             confianca = excluded.confianca, observacao = excluded.observacao, atualizado_em = datetime('now','localtime')`,
          cid, grupo, ch, typeof v.valor === 'string' && /^[@~]\//.test(v.valor) ? local(v.valor) : v.valor, v.unidade ?? null, v.origem || 'manual', v.confianca ?? 1, v.observacao ?? null,
        );
      } else if (tipo === 'papel') {
        const [slug, papel] = partes.slice(1);
        const cid = idDoCliente(slug);
        if (!cid) continue;
        if (apagado) { base.executar('DELETE FROM cliente_fonte WHERE cliente_id = ? AND papel = ?', cid, papel); continue; }
        const [familia, peso, estilo] = v.fonte.split('|');
        const f = base.consultarUm('SELECT id FROM fonte WHERE familia = ? AND peso = ? AND estilo = ?', familia, Number(peso), estilo);
        if (!f) continue;
        base.executar('INSERT INTO cliente_fonte (cliente_id, papel, fonte_id) VALUES (?, ?, ?) ON CONFLICT(cliente_id, papel) DO UPDATE SET fonte_id = excluded.fonte_id', cid, papel, f.id);
      } else if (tipo === 'foto') {
        const slug = partes[1];
        const cid = idDoCliente(slug);
        if (!cid) continue;
        const arquivo = local(v?.arquivo);
        const existente = arquivo
          ? base.consultarUm('SELECT id FROM foto WHERE cliente_id = ? AND arquivo_path = ?', cid, arquivo)
          : base.consultarUm('SELECT id FROM foto WHERE cliente_id = ? AND drive_id = ?', cid, v?.drive_id);
        if (apagado) { if (existente) base.executar('DELETE FROM foto WHERE id = ?', existente.id); continue; }
        if (existente) {
          base.executar('UPDATE foto SET drive_id = ?, tipo = ?, tags = ?, paciente = ?, ultimo_uso = ?, vezes_usada = ?, classificada = ? WHERE id = ?',
            v.drive_id ?? null, v.tipo ?? null, v.tags ?? null, v.paciente ?? 0, v.ultimo_uso ?? null, v.vezes_usada ?? 0, v.classificada ?? 0, existente.id);
        } else {
          base.executar('INSERT INTO foto (cliente_id, drive_id, arquivo_path, tipo, tags, paciente, ultimo_uso, vezes_usada, classificada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            cid, v.drive_id ?? null, arquivo ?? null, v.tipo ?? null, v.tags ?? null, v.paciente ?? 0, v.ultimo_uso ?? null, v.vezes_usada ?? 0, v.classificada ?? 0);
        }
      } else if (tipo === 'peca') {
        const uid = partes[1];
        const existente = base.consultarUm('SELECT id FROM peca WHERE uid = ?', uid);
        if (apagado) {
          if (existente) {
            base.executar('DELETE FROM peca_valor WHERE peca_id = ?', existente.id);
            base.executar('DELETE FROM uso_template WHERE peca_id = ?', existente.id);
            base.executar('DELETE FROM peca WHERE id = ?', existente.id);
          }
          continue;
        }
        const cid = idDoCliente(v.cliente);
        // A peça aponta para o modelo pelo código; um modelo apagado (desativado) ainda vale.
        const t = v.modelo && base.consultarUm('SELECT id FROM template WHERE codigo = ? ORDER BY ativo DESC, versao DESC', v.modelo);
        if (!cid || !t) continue;
        const campos = [cid, t.id, v.tipo, v.data_postagem ?? null, v.clickup_task_id ?? null, local(v.arquivo) ?? null, v.drive_url ?? null, v.status || 'gerada',
          v.tentativas ?? 1, v.enquadramento ?? null, v.corpos ?? null, v.grupo ?? null, v.quadro ?? 1];
        let pid;
        if (existente) {
          pid = existente.id;
          base.executar(`UPDATE peca SET cliente_id = ?, template_id = ?, tipo = ?, data_postagem = ?, clickup_task_id = ?, arquivo_path = ?, drive_url = ?,
            status = ?, tentativas = ?, enquadramento = ?, corpos = ?, grupo = ?, quadro = ?, atualizado_em = datetime('now','localtime') WHERE id = ?`, ...campos, pid);
        } else {
          pid = Number(base.executar(`INSERT INTO peca (cliente_id, template_id, tipo, data_postagem, clickup_task_id, arquivo_path, drive_url, status, tentativas,
            enquadramento, corpos, grupo, quadro, gerado_em, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...campos, v.gerado_em || new Date().toISOString(), uid).lastInsertRowid);
          base.executar('INSERT INTO uso_template (template_id, cliente_id, peca_id) VALUES (?, ?, ?)', t.id, cid, pid);
        }
        base.executar('DELETE FROM peca_valor WHERE peca_id = ?', pid);
        for (const [slot, valor] of Object.entries(v.valores || {})) base.executar('INSERT INTO peca_valor (peca_id, slot, valor) VALUES (?, ?, ?)', pid, slot, String(valor));
        if (v.estado) base.executar('UPDATE peca SET estado = ? WHERE id = ?', estadoLocal(v.estado), pid);
      } else if (tipo === 'rascunho') {
        const rasc = require('./rascunhos.js');
        const nome = partes.slice(1).join('/');
        if (!/^[A-Za-z0-9-]+$/.test(nome)) continue;
        if (apagado) { fs.rmSync(path.join(pastas.dados('rascunhos'), `${nome}.json`), { force: true }); continue; }
        const r = objetoLocal(v);
        if (rasc.chave(r) !== nome) continue; // o nome do arquivo tem que ser o do conteúdo
        const { salvoEm, ...resto } = r;
        rasc.salvar(resto, { agora: salvoEm ? new Date(salvoEm) : new Date() });
      } else if (tipo === 'arquivo') {
        const rel = partes.slice(1).join('/');
        // Só dentro das pastas sincronizadas — nada de o outro lado apontar para fora delas.
        if (rel.split('/').some((x) => x === '..' || x.startsWith('.')) || !(rel.startsWith('dados/') || rel.startsWith('saida/'))) continue;
        const destino = path.join(pastas.raiz(), ...rel.split('/'));
        if (rel.startsWith('saida/')) {
          const noSaida = path.join(pastas.saida(), ...rel.split('/').slice(1));
          if (apagado) fs.rmSync(noSaida, { force: true });
          else baixar.push({ rel, destino: noSaida, sha1: v.sha1 });
          continue;
        }
        if (apagado) fs.rmSync(destino, { force: true });
        else baixar.push({ rel, destino, sha1: v.sha1 });
      }
    }
  });
  return baixar;
}

// ── servidor ────────────────────────────────────────────────────────────────────────────

function configuracao() {
  const e = lerEstado();
  return { ligada: !!e.chave, servidor: e.servidor || SERVIDOR, ultima: e.ultima || null, erro: e.erro || null };
}
/** Liga a sincronia com a chave dos dois computadores. Na primeira vez, o servidor vence. */
function configurar({ chave, servidor } = {}) {
  const c = String(chave || '').trim();
  if (c.length < 32) throw new Error('chave de sincronia inválida — copie a chave inteira do outro computador');
  const e = lerEstado();
  if (!(servidor || e.servidor || SERVIDOR)) throw new Error('a sincronia precisa do endereço do seu servidor (GERADOR_SYNC_SERVIDOR) — veja o README');
  gravarEstado({ ...e, chave: c, servidor: servidor || e.servidor || SERVIDOR, rev: 0, hashes: null, protocolo: PROTOCOLO });
  return configuracao();
}
const chaveAtual = () => lerEstado().chave || null;
/** Uma chave nova: 32 bytes aleatórios. Só o Mac gera, uma vez; o PC recebe colando. */
const novaChave = () => crypto.randomBytes(32).toString('base64url');
function desligar() {
  const e = lerEstado();
  delete e.chave;
  gravarEstado(e);
}

async function pedir(e, metodo, rota, corpo, tipo = 'json', area = 'sync', cabecalhos = {}) {
  const r = await fetch(`${e.servidor || SERVIDOR}/api/${area}/${rota}`, {
    method: metodo,
    headers: { authorization: `Bearer ${tokenDeAcesso(e.chave)}`, ...(tipo === 'json' && corpo ? { 'content-type': 'application/json' } : {}), ...cabecalhos },
    body: corpo === undefined ? undefined : tipo === 'json' ? JSON.stringify(corpo) : corpo,
  });
  if (r.status === 401) throw new Error('a chave de sincronia não confere com a do servidor');
  if (!r.ok) throw new Error(`servidor respondeu ${r.status} em ${rota}`);
  return tipo === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
}
/** Outras áreas da mesma porta (as versões do app), com a mesma chave. */
async function pedirApi(metodo, area, rota, corpo, tipo = 'json', cabecalhos = {}) {
  const e = lerEstado();
  if (!e.chave) throw new Error('sincronia desligada neste computador');
  return pedir(e, metodo, rota, corpo, tipo, area, cabecalhos);
}

// ── o ciclo ─────────────────────────────────────────────────────────────────────────────

/**
 * QUANDO o registro mudou aqui, de verdade (08/10/2026, revisão de QA). O `em` subia com a hora do
 * CICLO: o PC que ficou desligado desde ontem e sincroniza hoje "vencia" a versão que o Mac refez
 * hoje cedo — a arte de ontem por cima da de hoje. Agora vai a hora da alteração, onde ela existe:
 * o arquivo (data de modificação), a peça (atualizado_em), o modelo (data do JSON), o rascunho
 * (salvoEm). O resto, sem relógio próprio, fica com a hora do ciclo, como antes.
 */
function quandoMudou(c, v) {
  const [tipo, ...resto] = c.split('/');
  try {
    if (tipo === 'arquivo') {
      const rel = resto.join('/');
      const p = rel.startsWith('saida/') ? path.join(pastas.saida(), ...rel.split('/').slice(1)) : path.join(pastas.raiz(), ...rel.split('/'));
      return fs.statSync(p).mtimeMs;
    }
    if (tipo === 'peca') {
      const r = base.consultarUm('SELECT atualizado_em, gerado_em FROM peca WHERE uid = ?', resto[0]);
      const q = r?.atualizado_em || r?.gerado_em;
      return q ? new Date(String(q).replace(' ', 'T')).getTime() || null : null;
    }
    if (tipo === 'modelo') {
      const [t, codigo] = resto;
      for (const raiz of [pastas.templates(), pastas.templates('_lixeira')]) {
        const f = path.join(raiz, t, `${codigo}.json`);
        if (fs.existsSync(f)) return fs.statSync(f).mtimeMs;
      }
    }
    if (tipo === 'rascunho' && v?.salvoEm) return new Date(v.salvoEm).getTime() || null;
  } catch { /* sem a data: fica a do ciclo */ }
  return null;
}

/**
 * Um ciclo completo (a ordem do 3D, com os downloads ANTES de recalcular o que mudou aqui: um
 * arquivo que acabou de chegar não pode parecer "mudado aqui" e voltar para o servidor).
 */
async function sincronizar({ agora = Date.now, aoAplicar } = {}) {
  const e = lerEstado();
  if (!e.chave) return { ligada: false };
  // Antes do primeiro ciclo com a regra nova de conflitos (08/10/2026): uma cópia da base e do
  // estado da sincronia, uma vez por computador — é com ela que se volta atrás se algo der errado.
  if (!e.copiaAntesDaRegraNova && !process.env.GERADOR_SEM_COPIA_SYNC) {
    try {
      const b = base.caminhoBase();
      try { base.executar('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* a cópia sai do jeito que der */ }
      if (fs.existsSync(b)) fs.copyFileSync(b, b.replace(/\.db$/, '') + '.antes-da-sincronia-nova.db');
      fs.copyFileSync(caminhoEstado(), caminhoEstado().replace(/\.json$/, '') + '.antes-da-sincronia-nova.json');
      gravarEstado({ ...lerEstado(), copiaAntesDaRegraNova: new Date().toISOString() });
    } catch { /* sem a cópia, a sincronia segue: ela já existia antes deste passo */ }
  }
  if (e.protocolo !== PROTOCOLO) e.rev = 0;
  const k = chavesDe(e.chave);
  try {
    // Fonte instalada fora da pasta de dados (~/Library/Fonts) não viajaria: traz para dentro antes.
    require('./fontes.js').trazerParaDados();
    // 1. o que mudou lá
    const vindos = [];
    let rev = e.rev || 0;
    for (;;) {
      const r = await pedir(e, 'GET', `mudancas?desde=${rev}`);
      for (const x of r.registros) {
        const { c, v } = abrir(k, x.dados);
        vindos.push({ chave: c, dados: v, apagado: x.apagado, em: Number(x.em) || 0 });
      }
      rev = r.rev;
      if (!r.mais) break;
    }

    // 2. aplicar — menos o que também mudou aqui (sobe no passo 4, o servidor escolhe)
    const locais = decompor();
    const antes = e.hashes; // null na primeira vez: o servidor vence em tudo que ele tem
    const mudouAqui = (c) => antes && (c in locais ? hash(locais[c]) !== antes[c] : c in antes);
    const aplicar = [];
    const doServidor = new Set();
    // o `em` que esta máquina mandaria: a hora real da mudança, e nunca abaixo do último ciclo
    // (senão a nova versão perderia para o envio anterior DESTA máquina, que foi com a hora do ciclo)
    const ultimo = e.ultima ? new Date(e.ultima).getTime() : 0;
    const emDaqui = (c, v) => Math.max(quandoMudou(c, v) ?? agora(), ultimo + 1);
    for (const r of vindos) {
      doServidor.add(r.chave);
      // Mudou dos DOIS lados: vence a alteração mais recente. A daqui sobe no passo 4; a de lá,
      // se for mais nova, é aplicada aqui — antes ela era pulada e nunca mais voltava.
      if (mudouAqui(r.chave) && !(r.em && r.chave in locais && r.em > emDaqui(r.chave, locais[r.chave]))) continue;
      const igual = r.apagado ? !(r.chave in locais) : r.chave in locais && hash(locais[r.chave]) === hash(r.dados);
      if (!igual) aplicar.push(r);
    }
    const baixar = aplicar.length ? aplicarRegistros(aplicar) : [];
    const desceram = aplicar.length;
    if (desceram) aoAplicar?.(desceram);

    // 3. baixar os arquivos que chegaram (pelo hash: o conteúdo mora no R2 selado)
    let baixados = 0;
    for (const b of baixar) {
      try {
        if (fs.existsSync(b.destino) && crypto.createHash('sha1').update(fs.readFileSync(b.destino)).digest('hex') === b.sha1) continue;
        const conteudo = abrirBytes(k, await pedir(e, 'GET', `arquivo/blobs/${impressao(k, `blob/${b.sha1}`)}`, undefined, 'bruto'));
        fs.mkdirSync(path.dirname(b.destino), { recursive: true });
        // temporário e renomeia: um download interrompido nunca vira arquivo "pronto"
        const tmp = path.join(path.dirname(b.destino), `.${path.basename(b.destino)}.baixando`);
        fs.writeFileSync(tmp, conteudo);
        fs.renameSync(tmp, b.destino);
        baixados++;
      } catch (erro) {
        // arquivo que ainda não subiu do outro lado (ele sobe no fim do ciclo de lá): próximo ciclo
        if (!/404/.test(erro.message)) throw erro;
      }
    }

    // 4. o que mudou aqui
    const depois = decompor();
    const envio = [];
    const t = agora();
    if (antes) {
      const vieram = new Set(aplicar.map((r) => r.chave));
      // 🔴 Tudo o que difere do último ciclo e NÃO acabou de chegar (08/10/2026, QA). Antes valia só
      // o que já tinha mudado no começo do ciclo: o que era gerado DURANTE os downloads (minutos)
      // nunca subia, e o hash dele era gravado como enviado — sumia do outro computador em silêncio.
      for (const [c, v] of Object.entries(depois)) if (hash(v) !== antes[c] && !vieram.has(c)) envio.push({ chave: c, dados: v, em: emDaqui(c, v) });
      // O que acabou de ser apagado POR CAUSA do outro computador não volta como remoção daqui (o
      // 3D devolvia esse eco; inofensivo, mas é tráfego à toa — visto no teste real em 26/09/2026).
      for (const c of Object.keys(antes)) if (!(c in depois) && !vieram.has(c)) envio.push({ chave: c, dados: null, em: t, apagado: true });
    } else {
      for (const [c, v] of Object.entries(depois)) if (!doServidor.has(c)) envio.push({ chave: c, dados: v, em: emDaqui(c, v) });
    }

    // 5. o conteúdo dos arquivos novos daqui sobe ANTES do índice: quem ler o índice acha o arquivo
    const noServidor = new Set((await pedir(e, 'GET', 'arquivos')).arquivos.map((a) => a.nome));
    let enviados = 0;
    const porRel = new Map(arquivosSincronizados().map((a) => [a.rel, a]));
    for (const r of envio) {
      if (r.apagado || !r.chave.startsWith('arquivo/')) continue;
      const nome = `blobs/${impressao(k, `blob/${r.dados.sha1}`)}`;
      if (noServidor.has(nome)) continue;
      const a = porRel.get(r.chave.slice('arquivo/'.length));
      if (!a) continue;
      await pedir(e, 'PUT', `arquivo/${nome}`, selarBytes(k, fs.readFileSync(a.caminho)), 'bruto');
      noServidor.add(nome);
      enviados++;
    }
    const selados = envio.map((r) => ({ chave: impressao(k, r.chave), dados: selar(k, { c: r.chave, v: r.dados }), em: r.em, apagado: !!r.apagado }));
    for (let i = 0; i < selados.length; i += 200) await pedir(e, 'POST', 'enviar', { registros: selados.slice(i, i + 200) });

    gravarEstado({ ...lerEstado(), protocolo: PROTOCOLO, rev, hashes: Object.fromEntries(Object.entries(depois).map(([c, v]) => [c, hash(v)])), ultima: new Date(t).toISOString(), erro: null });
    return { ligada: true, desceram, subiram: envio.length, enviados, baixados };
  } catch (erro) {
    gravarEstado({ ...lerEstado(), erro: erro.message });
    throw erro;
  }
}

module.exports = {
  PROTOCOLO, SERVIDOR, tokenDeAcesso, pedirApi, chaveAtual, novaChave, configurar, configuracao, desligar, sincronizar,
  decompor, aplicarRegistros, portavel, local, hash, caminhoEstado,
};
