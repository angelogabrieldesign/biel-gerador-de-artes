'use strict';

/**
 * O catálogo de modelos de capa.
 *
 * Um modelo é um par: o HTML (layout, sem nenhum valor de marca dentro) e um JSON ao
 * lado com o que ele espera receber. O JSON existe para a escolha do modelo não
 * depender de abrir o HTML e adivinhar: a tela e a CLI listam nome, formato e slots
 * lendo o catálogo, não o código.
 *
 * `sincronizar()` lê a pasta e grava no banco. A pasta continua sendo a fonte — o
 * banco é o índice, e por isso pode ser reconstruído a qualquer momento sem perda.
 */

const fs = require('node:fs');
const path = require('node:path');
const base = require('./store/base.js');

// `GERADOR_TEMPLATES` existe para o teste duplicar numa pasta de mentira (Story 3.2), como a base
// tem `GERADOR_BASE`: teste que grava modelo nunca pode tocar os de verdade.
// A pasta dos modelos, calculada na hora (Epic 005): o teste da sincronia troca de "computador"
// no mesmo processo, e uma constante presa na primeira pasta escreveria modelo no lugar errado.
const pastaDosModelos = () => require('./pastas.js').templates();

/** Todos os modelos da pasta, lidos dos .json que acompanham cada .html. */
/**
 * Modelos que ficaram de fora na última leitura, com o motivo (28/09/2026). Antes, UM modelo com
 * problema — HTML-base que não veio, JSON pela metade — lançava erro e derrubava a abertura do app
 * inteiro; no PC isso deixava o Biel vivo sem janela ("só aparece a mensagem de abrindo o
 * gerador e nada mais"). Agora ele é pulado, e a tela pode dizer qual e por quê.
 */
let problemasDaLeitura = [];
const problemas = () => problemasDaLeitura.slice();

function lerDaPasta() {
  const achados = [];
  problemasDaLeitura = [];
  // pasta que ainda não existe (primeira abertura, antes de instalar) é catálogo vazio, não erro
  if (!fs.existsSync(pastaDosModelos())) return achados;

  for (const tipo of fs.readdirSync(pastaDosModelos())) {
    const pastaTipo = path.join(pastaDosModelos(), tipo);
    // `_lixeira` (e qualquer pasta com _) não é tipo de modelo: é onde o apagado espera.
    if (tipo.startsWith('_') || !fs.statSync(pastaTipo).isDirectory()) continue;

    for (const arquivo of fs.readdirSync(pastaTipo)) {
      if (!arquivo.endsWith('.json')) continue;

      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(path.join(pastaTipo, arquivo), 'utf8'));
      } catch (erro) {
        problemasDaLeitura.push({ arquivo: `${tipo}/${arquivo}`, motivo: `o arquivo não abre: ${erro.message}` });
        continue;
      }
      // `base` aponta para um HTML COMPARTILHADO (tpl-capa-base): o modelo é o
      // nome mais o conjunto de escolhas, e o layout continua mantido num lugar
      // só. Sem isso, "criar modelo" era copiar HTML — e o modelo novo nascia
      // idêntico ao antigo, que foi exatamente o que o autor encontrou.
      const fonte = meta.base || meta.codigo;
      const html = path.join(pastaTipo, `${fonte}.html`);
      if (!fs.existsSync(html)) {
        problemasDaLeitura.push({ arquivo: `${tipo}/${arquivo}`, motivo: `aponta para ${fonte}.html, que não existe` });
        continue;
      }
      // Texto adicionado pelo editor (Story 4.2) é um campo da copy como os do modelo: entra na
      // lista de campos, e o estúdio o mostra sem saber que ele veio do editor.
      // Textos da capa e do final (carrossel com layout por posição) também são campos da copy — o
      // mesmo nome de campo nas posições (titulo_1 da capa e do miolo) é um campo só no estúdio.
      const todosElementos = [...(meta.elementos || []), ...Object.values(meta.posicoes || {}).flatMap((p) => p?.elementos || [])];
      // Texto FIXO (29/09/2026, "deixar elementos fixos travados, como textos fixos"): sai sempre
      // igual, então não é campo da copy — o estúdio não o mostra e a copy não cai nele.
      const textos = todosElementos.filter((e) => e.tipo === 'texto' && e.slot && !e.fixo).filter((e, i, a) => a.findIndex((x) => x.slot === e.slot) === i);
      const slots = [
        ...(meta.slots || []).filter((sl) => !textos.some((t) => t.slot === sl.slot)),
        ...textos.map((t) => ({
          slot: t.slot,
          tipo: 'texto',
          obrigatorio: false,
          // a altura do texto na arte: a copy se divide pelos campos na ordem de LEITURA (frase.js)
          y: Number(t.y) || 0,
          descricao: t.slot.startsWith('titulo_') ? 'título adicionado no editor' : 'texto de apoio adicionado no editor',
        })),
      ];
      achados.push({ ...meta, slots, html_path: html });
    }
  }
  return achados;
}

/** Grava o catálogo no banco. Roda toda vez que a CLI abre — é barato e evita índice velho. */
function sincronizar() {
  const modelos = lerDaPasta();

  return base.emTransacao(() => {
    // 🔴 Modelo apagado da pasta sai da lista.
    //
    // Sem isto, remover o .json deixava a linha no banco com html_path apontando
    // para arquivo que não existe: a grade mostrava o modelo, a miniatura falhava
    // em silêncio e gerar com ele explodia. Desativa em vez de apagar, porque as
    // peças já geradas apontam para ele e perder o histórico para "limpar a
    // lista" é troca ruim.
    const vivos = modelos.map((m) => m.codigo);
    const marcadores = vivos.map(() => '?').join(',') || "''";
    base.executar(
      `UPDATE template SET ativo = 0 WHERE ativo = 1 AND codigo NOT IN (${marcadores})`,
      ...vivos,
    );

    for (const m of modelos) {
      base.executar(
        `INSERT INTO template (codigo, versao, nome, tipo, subtipo, largura, altura,
                               html_path, amarracao, escolhas, layout, elementos, estilos, posicoes, dono, criado_para, espaco, ativo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM cliente WHERE slug = ?), ?, 1)
         ON CONFLICT(codigo, versao) DO UPDATE SET
           nome = excluded.nome,
           subtipo = excluded.subtipo,
           largura = excluded.largura,
           altura = excluded.altura,
           html_path = excluded.html_path,
           amarracao = excluded.amarracao,
           escolhas = excluded.escolhas,
           layout = excluded.layout,
           elementos = excluded.elementos,
           estilos = excluded.estilos,
           posicoes = excluded.posicoes,
           dono = excluded.dono,
           criado_para = excluded.criado_para,
           espaco = excluded.espaco,
           -- Voltou para a pasta (restaurado da lixeira): volta a valer. Sem isto o modelo
           -- restaurado continuava desativado e invisível (achado pelo teste em 25/09/2026).
           ativo = 1`,
        m.codigo,
        m.versao || 1,
        m.nome,
        m.tipo,
        m.subtipo || null,
        m.largura,
        m.altura,
        m.html_path,
        // modelo de um cliente só (13/10/2026): o campo `cliente` do JSON manda
        m.cliente ? 'brand_bound' : 'universal',
        m.escolhas ? JSON.stringify(m.escolhas) : null,
        m.layout && Object.keys(m.layout).length ? JSON.stringify(m.layout) : null,
        Array.isArray(m.elementos) && m.elementos.length ? JSON.stringify(m.elementos) : null,
        m.estilos && Object.keys(m.estilos).length ? JSON.stringify(m.estilos) : null,
        m.posicoes && Object.keys(m.posicoes).length ? JSON.stringify(m.posicoes) : null,
        m.cliente || null,
        // feito PARA um cliente (do Figma, 15/10/2026): continua para todos; o dono vê igual ao Figma
        m.cliente || m.criado_para || null,
        // o alcance (Epic 010): `todos`, um espaço, ou vazio (= Principal)
        typeof m.espaco === 'string' && /^[a-z0-9]+$/.test(m.espaco) ? m.espaco : null,
      );

      const { id } = base.consultarUm(
        'SELECT id FROM template WHERE codigo = ? AND versao = ?',
        m.codigo,
        m.versao || 1,
      );

      // Campo que saiu do modelo sai da base (o texto adicionado que o editor apagou): sem isto o
      // estúdio continuaria mostrando o campo. Achado em 25/09/2026, ao fazer a Story 4.2.
      const vivosSlots = (m.slots || []).map((sl) => sl.slot);
      base.executar(
        `DELETE FROM template_slot WHERE template_id = ? AND slot NOT IN (${vivosSlots.map(() => '?').join(',') || "''"})`,
        id,
        ...vivosSlots,
      );

      // O índice no JSON é a ordem: é assim que o painel mostra os campos na
      // sequência em que aparecem na arte, e não em ordem alfabética.
      m.slots?.forEach((s, i) => {
        base.executar(
          `INSERT INTO template_slot (template_id, slot, tipo, obrigatorio, max_caracteres, descricao, posicao, uma_linha)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(template_id, slot) DO UPDATE SET
             tipo = excluded.tipo,
             obrigatorio = excluded.obrigatorio,
             max_caracteres = excluded.max_caracteres,
             descricao = excluded.descricao,
             posicao = excluded.posicao,
             uma_linha = excluded.uma_linha`,
          id,
          s.slot,
          s.tipo,
          s.obrigatorio === false ? 0 : 1,
          s.max_caracteres || null,
          s.descricao || null,
          i,
          s.uma_linha ? 1 : 0,
        );
      });
    }
    return modelos.length;
  });
}

/** Modelos do catálogo, com quanto cada um já foi usado e como se saiu. */
function listar({ tipo } = {}) {
  const filtro = tipo ? 'WHERE t.tipo = ? AND t.ativo = 1' : 'WHERE t.ativo = 1';
  const params = tipo ? [tipo] : [];

  return base.consultar(
    `SELECT t.id, t.codigo, t.nome, t.tipo, t.subtipo, t.largura, t.altura, t.amarracao,
            t.html_path, t.escolhas, t.layout, t.elementos, t.estilos, t.criado_para, t.dono, t.espaco,
            (SELECT nome FROM cliente WHERE slug = t.dono) AS dono_nome,
            COUNT(p.id) AS usos,
            SUM(CASE WHEN p.status IN ('aprovada','publicada') THEN 1 ELSE 0 END) AS aprovadas
       FROM template t
       LEFT JOIN peca p ON p.template_id = t.id
       ${filtro}
      GROUP BY t.id
      ORDER BY usos DESC, t.codigo`,
    ...params,
  ).map((t) => {
    try {
      return { ...t, escolhas: t.escolhas ? JSON.parse(t.escolhas) : null, layout: t.layout ? JSON.parse(t.layout) : null, elementos: t.elementos ? JSON.parse(t.elementos) : [], estilos: t.estilos ? JSON.parse(t.estilos) : null, posicoes: t.posicoes ? JSON.parse(t.posicoes) : null };
    } catch {
      return { ...t, escolhas: null, layout: null, elementos: [], estilos: null, posicoes: null };
    }
  });
}

/** Um modelo pelo código, com os slots. */
function porCodigo(codigo) {
  const t = base.consultarUm(
    'SELECT * FROM template WHERE codigo = ? AND ativo = 1 ORDER BY versao DESC',
    codigo,
  );
  if (!t) return null;
  t.slots = base.consultar(
    'SELECT * FROM template_slot WHERE template_id = ? ORDER BY posicao, id',
    t.id,
  );
  // Já parseado: quem renderiza recebe objeto, não texto JSON — foi assim que a
  // foto virou string em outro lugar do projeto.
  try {
    t.escolhas = t.escolhas ? JSON.parse(t.escolhas) : null;
  } catch {
    t.escolhas = null;
  }
  // O layout do editor (Epic 003): posição e tamanho de cada bloco, ou null = o do HTML.
  try {
    t.layout = t.layout ? JSON.parse(t.layout) : null;
  } catch {
    t.layout = null;
  }
  // Os elementos que o editor adicionou (Epic 004): lista, vazia quando não há.
  try {
    t.elementos = t.elementos ? JSON.parse(t.elementos) : [];
  } catch {
    t.elementos = [];
  }
  try {
    t.estilos = t.estilos ? JSON.parse(t.estilos) : null;
  } catch {
    t.estilos = null;
  }
  // Carrossel com layout por posição (28/09/2026): { capa: {elementos, estilos}, final: {…} }.
  try {
    t.posicoes = t.posicoes ? JSON.parse(t.posicoes) : null;
  } catch {
    t.posicoes = null;
  }
  return t;
}

/**
 * Confere o conteúdo contra os slots antes de renderizar.
 *
 * Texto que não cabe é o erro nº1 da geração automática, e o `max_caracteres` do
 * catálogo é o que permite avisar ANTES de gastar um render — a medição no navegador
 * continua valendo depois, porque caractere não é pixel.
 */
function conferirValores(modelo, valores) {
  const problemas = [];

  for (const s of modelo.slots) {
    const v = valores[s.slot];
    // Campo VAZIO não reprova mais (29/09/2026, decisão dele: "se eu não coloquei é porque não vai
    // ter, não quero ser impedido de fazer o carrossel por conta disso" — o quadro 2 sem o texto
    // do bloco travava o carrossel inteiro). Vira aviso: ver camposVazios.
    if (v === undefined || v === '') continue;
    // Slot de uma linha: quebra não é opção ali. Isto não é limite de tamanho, é
    // o desenho do slot — a faixa do Modelo 01 tem uma linha e ponto.
    if (v && s.uma_linha && String(v).includes('\n')) {
      problemas.push(`"${s.slot}" não aceita quebra de linha`);
      continue;
    }

    /**
     * 🔴 O limite de CARACTERES não reprova mais nada.
     *
     * Pedido do autor em 15/09/2026: "remova o limitador de caracteres, como
     * pode diminuir agora o texto, não faz sentido ter ele agora". Ele está
     * certo, e o motivo é o que mudou embaixo:
     *
     * contar caractere era um jeito INDIRETO de perguntar "isso cabe?", de quando
     * o corpo era fixo. Agora o corpo é escolhido à mão e o auto-ajuste encolhe
     * até caber, então a pergunta certa é medida em PIXEL — e ela já é feita: a
     * largura do texto contra o alvo do slot, com aviso na barra da prévia quando
     * encolheu e em vermelho quando não cabe nem no menor corpo.
     *
     * `max_caracteres` continua no modelo, mas como REFERÊNCIA para a divisão
     * automática da frase da copy (src/core/frase.js) — não como veto.
     */
  }
  return problemas;
}

/** O prefixo do código por tipo: tpl-capa-06, tpl-card-02, tpl-carrossel-02. */
const PREFIXO = { capa: 'tpl-capa-', estatico: 'tpl-card-', carrossel: 'tpl-carrossel-', story: 'tpl-story-' };

/**
 * Duplica qualquer modelo — inclusive os calibrados no Figma (Story 3.2, 24/09/2026).
 *
 * Decisão dele: "Duplicar e editar a cópia". O original fica intacto, com as medidas do Figma e
 * os testes em cima dele. A cópia é SÓ um JSON: aponta para o HTML da origem por `base`, então
 * sai idêntica até ser mexida, e uma correção no HTML vale para as duas. Cópia de cópia aponta
 * para o HTML original, não para a cópia (que não tem HTML).
 */
/**
 * Com `tipo` diferente do da origem, a cópia vira aquele tipo, adaptada (Story 8.31, 19/10/2026 — ver
 * `converter-modelo.js`); `posicao` é o card do carrossel que vira a peça. A cópia convertida leva
 * `avisos` (o que a adaptação trouxe para dentro da tela).
 */
function duplicar(codigoOrigem, { nome, codigo, tipo, posicao } = {}) {
  if (!nome || !String(nome).trim()) throw new Error('a cópia precisa de um nome');
  const todos = lerDaPasta();
  const origem = todos.find((m) => m.codigo === codigoOrigem);
  if (!origem) throw new Error(`o modelo ${codigoOrigem} não existe`);

  const conversao = tipo && tipo !== origem.tipo ? require('./converter-modelo.js').converter(origem, { tipo, posicao }) : null;
  const tipoDaCopia = conversao ? conversao.campos.tipo : origem.tipo;
  const pastaTipo = conversao ? path.join(pastaDosModelos(), tipoDaCopia) : path.dirname(origem.html_path);
  let novo = codigo && String(codigo).trim();
  if (novo) {
    if (!/^[a-z0-9-]+$/.test(novo)) throw new Error('o código só aceita minúsculas, números e hífen (ex.: tpl-capa-06)');
    if (todos.some((m) => m.codigo === novo)) throw new Error(`já existe um modelo ${novo}`);
    if (codigosUsados().has(novo)) throw new Error(`o código ${novo} já foi usado por um modelo apagado ou desativado`);
  } else {
    // O próximo número livre do tipo, olhando o catálogo INTEIRO: a pasta, a lixeira e a base
    // (desativados inclusive). O comentário dizia isso e o código só olhava a pasta — com o
    // 05 apagado, a cópia nasceria tpl-capa-04, que está desativado na base com peças antigas,
    // e o histórico passaria a apontar para outro modelo (achado em 25/09/2026).
    const prefixo = PREFIXO[tipoDaCopia] || `tpl-${tipoDaCopia}-`;
    const usados = [...codigosUsados()]
      .filter((c) => c.startsWith(prefixo))
      .map((c) => Number(c.slice(prefixo.length)))
      .filter(Number.isFinite);
    novo = `${prefixo}${String(Math.max(0, ...usados) + 1).padStart(2, '0')}`;
  }

  const { html_path: _html, ...meta } = origem;
  const copia = {
    ...meta,
    codigo: novo,
    versao: 1,
    nome: String(nome).trim(),
    base: origem.base || origem.codigo,
    duplicado_de: origem.codigo,
    ...(conversao ? conversao.campos : {}),
  };
  for (const chave of conversao?.sem || []) delete copia[chave];
  fs.writeFileSync(path.join(pastaTipo, `${novo}.json`), JSON.stringify(copia, null, 2) + '\n');
  sincronizar();
  return conversao ? { ...porCodigo(novo), avisos: conversao.avisos } : porCodigo(novo);
}

// --------------------------------------------------------------------- lixeira

/**
 * Apagar modelo (25/09/2026, pedido dele: "uma opção de apagar modelos, mesmo os antigos e os
 * novos").
 *
 * Apagar MOVE o JSON para `templates/_lixeira/<tipo>/` — de onde ele volta com um clique — e a
 * sincronização desativa a linha na base (sem apagar: as peças já feitas apontam para ela). O
 * HTML fica onde está: as cópias de um calibrado usam o HTML dele (`base`), e HTML sem JSON não
 * aparece em lugar nenhum. A lixeira fica fora do git.
 */
const lixeiraDosModelos = () => path.join(pastaDosModelos(), '_lixeira');

/** Os modelos na lixeira, do mais recente para o mais antigo. */
function lixeira() {
  if (!fs.existsSync(lixeiraDosModelos())) return [];
  const r = [];
  for (const tipo of fs.readdirSync(lixeiraDosModelos())) {
    const pasta = path.join(lixeiraDosModelos(), tipo);
    if (!fs.statSync(pasta).isDirectory()) continue;
    for (const arquivo of fs.readdirSync(pasta).filter((a) => a.endsWith('.json'))) {
      const caminho = path.join(pasta, arquivo);
      const meta = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      r.push({ codigo: meta.codigo, nome: meta.nome, tipo: meta.tipo, pasta: tipo, apagado_em: fs.statSync(caminho).mtime.toISOString() });
    }
  }
  return r.sort((a, b) => b.apagado_em.localeCompare(a.apagado_em));
}

/** Todo código que já existiu: pasta, lixeira e base (desativados inclusive). */
function codigosUsados() {
  return new Set([
    ...lerDaPasta().map((m) => m.codigo),
    ...lixeira().map((m) => m.codigo),
    ...base.consultar('SELECT DISTINCT codigo FROM template').map((r) => r.codigo),
  ]);
}

/** Quantas peças já saíram com o modelo — é o que a tela mostra antes de apagar. */
function pecasDoModelo(codigo) {
  return base.consultarUm(
    'SELECT COUNT(*) AS n FROM peca WHERE template_id IN (SELECT id FROM template WHERE codigo = ?)',
    codigo,
  ).n;
}

function apagar(codigo) {
  const { m, arquivo } = arquivoDoModelo(codigo);
  const destino = path.join(lixeiraDosModelos(), path.basename(path.dirname(arquivo)));
  fs.mkdirSync(destino, { recursive: true });
  const alvo = path.join(destino, `${codigo}.json`);
  if (fs.existsSync(alvo)) throw new Error(`já há um ${codigo} na lixeira — restaure ou esvazie antes`);
  fs.renameSync(arquivo, alvo);
  // Data de apagado = agora (o rename preserva a do arquivo, e a lixeira ordena por ela).
  const agora = new Date();
  fs.utimesSync(alvo, agora, agora);
  sincronizar();
  return { codigo, nome: m.nome, pecas: pecasDoModelo(codigo) };
}

function restaurar(codigo) {
  const achado = lixeira().find((m) => m.codigo === codigo);
  if (!achado) throw new Error(`o ${codigo} não está na lixeira`);
  if (lerDaPasta().some((m) => m.codigo === codigo)) throw new Error(`já existe um modelo ${codigo} ativo`);
  const origem = path.join(lixeiraDosModelos(), achado.pasta, `${codigo}.json`);
  const meta = JSON.parse(fs.readFileSync(origem, 'utf8'));
  const pastaTipo = path.join(pastaDosModelos(), achado.pasta);
  const html = path.join(pastaTipo, `${meta.base || meta.codigo}.html`);
  if (!fs.existsSync(html)) throw new Error(`o ${codigo} usa ${path.basename(html)}, que não existe mais`);
  fs.renameSync(origem, path.join(pastaTipo, `${codigo}.json`));
  sincronizar();
  return porCodigo(codigo);
}

/** O JSON do modelo na pasta, e onde ele mora. */
function arquivoDoModelo(codigo) {
  const m = lerDaPasta().find((x) => x.codigo === codigo);
  if (!m) throw new Error(`o modelo ${codigo} não existe`);
  const arquivo = path.join(path.dirname(m.html_path), `${codigo}.json`);
  return { m, arquivo, json: JSON.parse(fs.readFileSync(arquivo, 'utf8')) };
}

/** De onde o modelo veio do Figma ({ url, frame }), ou null — o que `marcarOrigemFigma` gravou. */
function origemFigma(codigo) {
  try { return arquivoDoModelo(codigo).json.figma || null; } catch { return null; }
}

/** Os blocos que o editor pode mover: os `data-elemento` do HTML do modelo (Story 3.1). */
function elementos(codigo) {
  const { m } = arquivoDoModelo(codigo);
  const html = fs.readFileSync(m.html_path, 'utf8');
  return [...new Set([...html.matchAll(/data-elemento="([a-z-]+)"/g)].map((x) => x[1]))];
}

/** Os blocos do HTML mais os que o editor adicionou (os ids `el-…`). */
function todosOsBlocos(codigo) {
  const { json } = arquivoDoModelo(codigo);
  return [...elementos(codigo), ...(json.elementos || []).map((e) => e.id)];
}

/**
 * Editar o modelo pronto SEM duplicar (29/09/2026). Pedido dele: "quero poder editar os modelos
 * já prontos antes sem duplicar". Até aqui o calibrado no Figma só se editava pela cópia
 * (decisão de 24/09, para o desenho do cliente não mudar sem querer). Agora edita direto, e a
 * proteção vira outra: antes da PRIMEIRA gravação o modelo como estava é guardado em
 * `_originais/` (pasta com _: o catálogo e o instalador não a leem), e "voltar ao original"
 * desfaz tudo de uma vez.
 */
const pastaDosOriginais = () => path.join(pastaDosModelos(), '_originais');
const arquivoOriginal = (m) => path.join(pastaDosOriginais(), m.tipo, `${m.codigo}.json`);
function guardarOriginal(m, json) {
  const alvo = arquivoOriginal(m);
  if (fs.existsSync(alvo)) return; // o original é o de ANTES da primeira edição, não o da última
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, JSON.stringify(json, null, 2) + '\n');
}
function temOriginal(codigo) {
  const { m } = arquivoDoModelo(codigo);
  return fs.existsSync(arquivoOriginal(m));
}
function voltarAoOriginal(codigo) {
  const { m, arquivo, json } = arquivoDoModelo(codigo);
  const alvo = arquivoOriginal(m);
  if (!fs.existsSync(alvo)) throw new Error(`${m.nome} não foi editado — já está como veio`);
  const original = JSON.parse(fs.readFileSync(alvo, 'utf8'));
  // o nome é do cadastro, não do desenho: renomear depois de editar não volta junto
  original.nome = json.nome;
  fs.writeFileSync(arquivo, JSON.stringify(original, null, 2) + '\n');
  fs.rmSync(alvo);
  sincronizar();
  return porCodigo(codigo);
}

/**
 * Grava o layout que o editor montou (Story 3.3, 24/09/2026).
 *
 * Vale para todo modelo, inclusive o calibrado no Figma desde 29/09/2026 (o original fica em
 * `_originais/`, ver `guardarOriginal`). Entradas vazias saem; layout vazio apaga a chave e o
 * modelo volta ao desenho do HTML.
 */
const CAMPOS_DO_LAYOUT = ['x', 'y', 'largura', 'altura'];
function salvarLayout(codigo, layout) {
  const { m, arquivo, json } = arquivoDoModelo(codigo);
  guardarOriginal(m, json);
  const blocos = elementos(codigo);
  const limpo = {};
  for (const [elemento, l] of Object.entries(layout || {})) {
    if (!blocos.includes(elemento)) throw new Error(`o modelo não tem o bloco "${elemento}"`);
    const entrada = {};
    for (const campo of CAMPOS_DO_LAYOUT) {
      if (l?.[campo] === undefined || l[campo] === null || l[campo] === '') continue;
      const n = Number(l[campo]);
      if (!Number.isFinite(n)) throw new Error(`"${elemento}.${campo}" precisa ser um número`);
      const lado = campo === 'x' || campo === 'largura' ? m.largura : m.altura;
      // Uma margem de meia arte para fora deixa sangrar; mais que isso é engano de digitação.
      if (n < -lado / 2 || n > lado * 1.5) throw new Error(`"${elemento}.${campo}" = ${n} está fora da arte`);
      entrada[campo] = Math.round(n);
    }
    if (l?.visivel === false) entrada.visivel = false;
    if (Object.keys(entrada).length) limpo[elemento] = entrada;
  }
  if (Object.keys(limpo).length) json.layout = limpo;
  else delete json.layout;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * Grava os elementos adicionados pelo editor (Epic 004, Story 4.1, 25/09/2026): por enquanto o
 * retângulo, com cor ou degradê. Mesma regra do layout (todo modelo, com o original guardado).
 * Tudo é conferido aqui — a tela manda o que quiser, o núcleo decide o que
 * vira CSS.
 */
// A ordem da lista é a ordem de pintura (camadas, Story 4.4): o último fica por cima.
const TIPOS_DE_ELEMENTO = ['retangulo', 'texto', 'logo', 'card', 'linha', 'imagem', 'foto', 'arroba'];
const COR_VALIDA = /^(#[0-9a-f]{3,8}|transparente|[a-z][a-z0-9_-]*(\|#[0-9a-f]{3,8})?)$/i;
function conferirCor(cor, onde) {
  if (!COR_VALIDA.test(String(cor || ''))) throw new Error(`${onde}: cor "${cor}" não é um token da marca nem um hexadecimal`);
  return String(cor);
}
function faixa(v, min, max, onde) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${onde} precisa estar entre ${min} e ${max}`);
  return Math.round(n);
}

/**
 * As posições do carrossel que têm layout próprio; o miolo é o layout do modelo (elementos/estilos).
 * "so-texto" (01/10/2026, carrossel da Dra. Quarta): o desenho do card SEM foto — fundo e texto
 * próprios —, usado em todo card marcado "só texto", em qualquer posição.
 */
const POSICOES = ['capa', 'final', 'so-texto'];
function conferirPosicao(posicao, json, m) {
  if (!posicao || posicao === 'miolo') return null;
  // carrossel "card a card" (15/10/2026): card-1, card-3… — o card 2 é o layout do modelo (miolo)
  if (/^card-([1-9]|1[0-9]|20)$/.test(posicao)) {
    if (json.tipo !== 'carrossel') throw new Error(`${m.nome} não é carrossel — só carrossel tem um layout por card`);
    return posicao;
  }
  if (!POSICOES.includes(posicao)) throw new Error(`posição "${posicao}" não existe (capa, miolo, final, so-texto)`);
  if (json.tipo !== 'carrossel') throw new Error(`${m.nome} não é carrossel — só carrossel tem capa e final próprios`);
  return posicao;
}

function salvarElementos(codigo, lista, { posicao } = {}) {
  const { m, arquivo, json } = arquivoDoModelo(codigo);
  const pos = conferirPosicao(posicao, json, m);
  if (!Array.isArray(lista)) throw new Error('os elementos precisam vir numa lista');
  const vistos = new Set();
  const slotsDoModelo = new Set((json.slots || []).map((sl) => sl.slot));
  const slotsVistos = new Set();
  const limpos = lista.map((e, i) => {
    const onde = `elemento ${i + 1}`;
    if (!TIPOS_DE_ELEMENTO.includes(e?.tipo)) throw new Error(`${onde}: tipo "${e?.tipo}" não existe (${TIPOS_DE_ELEMENTO.join(', ')})`);
    if (!/^el-[a-z0-9]+$/.test(e.id || '') || vistos.has(e.id)) throw new Error(`${onde}: id "${e.id}" inválido ou repetido`);
    vistos.add(e.id);
    // Meia arte para fora deixa sangrar (faixa que passa da borda); mais que isso é engano.
    const comum = {
      id: e.id,
      tipo: e.tipo,
      // o texto que atravessa dois cards do carrossel (15/10/2026)
      // começa no card de antes: x até -1,5 card (antes era -0,5 e o texto era empurrado para dentro)
      x: faixa(e.x, -m.largura * 1.5, m.largura * 2, `${onde}: x`),
      y: faixa(e.y, -m.altura / 2, m.altura * 1.5, `${onde}: y`),
    };
    const fim = {
      opacidade: faixa(e.opacidade ?? 100, 0, 100, `${onde}: a opacidade`),
      camada: e.camada === 'frente' ? 'frente' : 'atras',
      ...(e.visivel === false ? { visivel: false } : {}),
      // Pacote "organizar" (26/09/2026): grupo move junto; travado não se arrasta sem querer.
      ...(/^g-[a-z0-9]+$/.test(e.grupo || '') ? { grupo: e.grupo } : {}),
      ...(e.travado === true ? { travado: true } : {}),
      // Mesclagem (Story 8.20): só os modos que o CSS desenha igual na prévia e no PNG.
      ...(e.mesclagem && e.mesclagem !== 'normal' && require('./render.js').MODOS_DE_MESCLAGEM.includes(e.mesclagem) ? { mesclagem: e.mesclagem } : {}),
      // Pacote "formas e imagens" (26/09/2026): girar e sombra valem para todo elemento.
      ...(Number(e.rotacao) ? { rotacao: faixa(e.rotacao, -180, 180, `${onde}: o giro`) } : {}),
      ...(e.sombra ? {
        sombra: {
          desfoque: faixa(e.sombra.desfoque ?? 20, 0, 200, `${onde}: o desfoque da sombra`),
          alfa: faixa(e.sombra.alfa ?? 35, 0, 100, `${onde}: a força da sombra`),
          dist: faixa(e.sombra.dist ?? 6, 0, 200, `${onde}: a distância da sombra`),
        },
      } : {}),
    };

    if (e.tipo === 'texto') {
      // Story 4.2: o campo novo da copy. titulo_N / apoio_N, e nunca o nome de um campo do modelo.
      if (!/^(titulo|apoio)_[0-9]+$/.test(e.slot || '') || slotsVistos.has(e.slot) || slotsDoModelo.has(e.slot)) {
        throw new Error(`${onde}: o campo "${e.slot}" precisa ser titulo_N ou apoio_N, sem repetir`);
      }
      slotsVistos.add(e.slot);
      const peso = faixa(e.peso ?? 400, 100, 900, `${onde}: o peso`);
      if (peso % 100) throw new Error(`${onde}: o peso vai de 100 em 100`);
      return {
        ...comum,
        slot: e.slot,
        largura: faixa(e.largura, 20, m.largura * 2, `${onde}: a largura`),
        fonte: ['headline', 'body', 'destaque'].includes(e.fonte) ? e.fonte : 'headline',
        peso,
        // uma casa decimal: o 21,6 do Figma arredondado para 22 já quebrava a linha (15/10/2026)
        corpo: Math.round(faixa(e.corpo ?? 48, 8, 400, `${onde}: o tamanho`) === 0 ? 0 : Number(e.corpo ?? 48) * 10) / 10,
        cor: conferirCor(e.cor || 'text_primary', onde),
        alinhamento: ['esquerda', 'centro', 'direita'].includes(e.alinhamento) ? e.alinhamento : 'centro',
        caixaAlta: e.caixaAlta === true,
        // 400: a marca de cor/sublinhado por trecho ocupa letras (15/10/2026)
        exemplo: String(e.exemplo ?? '').slice(0, 400),
        ...(e.umaLinha === true ? { umaLinha: true } : {}),
        // a altura da caixa (modelo do Figma): o texto encolhe até caber nela (render, AJUSTAR)
        ...(e.altura ? { altura: faixa(e.altura, 8, m.altura * 2, `${onde}: a altura`) } : {}),
        ...(e.fixo === true ? { fixo: true } : {}),
        // fonte fixa (do Figma, 29/09/2026): o nome da família; sem ela, a fonte do papel do cliente
        ...(/^[\p{L}\p{N} ._&'-]{1,60}$/u.test(e.familia || '') ? { familia: e.familia } : {}),
        ...(/^[\p{L}\p{N} ._&'-]{1,60}$/u.test(e.familiaFigma || '') ? { familiaFigma: e.familiaFigma } : {}),
        // preso a uma forma (texto-na-forma.js): quem decide é o `prender` logo abaixo
        ...(/^el-[a-z0-9]+$/.test(e.sobre || '') ? { sobre: e.sobre } : {}),
        ...fim,
      };
    }
    if (e.tipo === 'logo') {
      return { ...comum, altura: faixa(e.altura, 10, m.altura, `${onde}: a altura`), ...fim };
    }
    if (e.tipo === 'linha') {
      return {
        ...comum,
        largura: faixa(e.largura, 4, m.largura * 2, `${onde}: o comprimento`),
        espessura: faixa(e.espessura ?? 4, 1, 60, `${onde}: a espessura`),
        cor: conferirCor(e.cor || 'text_primary', onde),
        seta: ['nenhuma', 'fim', 'inicio', 'ambas'].includes(e.seta) ? e.seta : 'nenhuma',
        ...fim,
      };
    }
    if (e.tipo === 'imagem') {
      const imagens = require('./imagens-de-elemento.js');
      if (!imagens.existe(e.arquivo)) throw new Error(`${onde}: a imagem "${e.arquivo}" não está guardada`);
      return {
        ...comum,
        arquivo: e.arquivo,
        largura: faixa(e.largura, 4, m.largura * 2, `${onde}: a largura`),
        altura: faixa(e.altura, 4, m.altura * 2, `${onde}: a altura`),
        forma: e.forma === 'circulo' ? 'circulo' : 'retangulo',
        raio: faixa(e.raio ?? 0, 0, 2000, `${onde}: o canto`),
        ajuste: e.ajuste === 'conter' ? 'conter' : 'cobrir',
        ...fim,
      };
    }
    if (e.tipo === 'card') {
      return { ...comum, altura: faixa(e.altura, 20, 400, `${onde}: a altura`), cor: conferirCor(e.cor || 'text_primary', onde), ...fim };
    }
    if (e.tipo === 'arroba') {
      // o @ do cliente, do cadastro (28/09/2026, carrossel do Figma)
      const peso = faixa(e.peso ?? 400, 100, 900, `${onde}: o peso`);
      if (peso % 100) throw new Error(`${onde}: o peso vai de 100 em 100`);
      return {
        ...comum,
        largura: faixa(e.largura, 20, m.largura * 2, `${onde}: a largura`),
        corpo: faixa(e.corpo ?? 26, 8, 200, `${onde}: o tamanho`),
        peso,
        fonte: ['headline', 'body', 'destaque'].includes(e.fonte) ? e.fonte : 'body',
        cor: conferirCor(e.cor || 'text_primary', onde),
        alinhamento: ['esquerda', 'centro', 'direita'].includes(e.alinhamento) ? e.alinhamento : 'centro',
        caixaAlta: e.caixaAlta === true,
        ...(e.letra ? { letra: faixa(e.letra, -20, 100, `${onde}: o espaço entre letras`) } : {}),
        ...fim,
      };
    }
    if (e.tipo === 'foto') {
      // a foto do cliente num recorte (28/09/2026, modelo do Figma)
      return {
        ...comum,
        largura: faixa(e.largura, 4, m.largura * 2, `${onde}: a largura`),
        altura: faixa(e.altura, 4, m.altura * 2, `${onde}: a altura`),
        forma: e.forma === 'circulo' ? 'circulo' : 'retangulo',
        raio: faixa(e.raio ?? 0, 0, 2000, `${onde}: o canto`),
        ...fim,
      };
    }

    const f = e.fundo || {};
    let fundo;
    if (f.tipo === 'degrade') {
      const paradas = f.paradas || [];
      if (paradas.length < 2 || paradas.length > 4) throw new Error(`${onde}: o degradê tem de 2 a 4 cores`);
      fundo = {
        tipo: 'degrade',
        angulo: faixa(f.angulo ?? 180, 0, 360, `${onde}: o ângulo`),
        paradas: paradas.map((p, j) => ({
          cor: conferirCor(p.cor, `${onde}, cor ${j + 1}`),
          alfa: faixa(p.alfa ?? 100, 0, 100, `${onde}, cor ${j + 1}: a opacidade`),
          pos: faixa(p.pos ?? (j * 100) / (paradas.length - 1), 0, 100, `${onde}, cor ${j + 1}: a posição`),
        })),
      };
    } else {
      fundo = { tipo: 'cor', cor: conferirCor(f.cor, onde), alfa: faixa(f.alfa ?? 100, 0, 100, `${onde}: a opacidade da cor`) };
    }
    return {
      ...comum,
      largura: faixa(e.largura, 1, m.largura * 2, `${onde}: a largura`),
      altura: faixa(e.altura, 1, m.altura * 2, `${onde}: a altura`),
      fundo,
      raio: faixa(e.raio ?? 0, 0, 2000, `${onde}: o canto`),
      // cada canto com o seu raio (29/09/2026, "separar quando eu mexo nos cantos"): ↖ ↗ ↘ ↙
      ...(Array.isArray(e.raios) && e.raios.length === 4 ? { raios: e.raios.map((v, i) => faixa(v ?? 0, 0, 2000, `${onde}: o canto ${i + 1}`)) } : {}),
      // desfoque (29/09/2026, do Figma): o do fundo atrás da forma (vidro) ou da própria forma
      ...(e.desfoque?.raio ? { desfoque: { tipo: e.desfoque.tipo === 'camada' ? 'camada' : 'fundo', raio: faixa(e.desfoque.raio, 1, 200, `${onde}: o desfoque`) } } : {}),
      forma: e.forma === 'elipse' ? 'elipse' : 'retangulo',
      ...(e.contorno?.espessura ? {
        contorno: { cor: conferirCor(e.contorno.cor || 'text_primary', `${onde}: o contorno`), espessura: faixa(e.contorno.espessura, 0, 100, `${onde}: o contorno`) },
      } : {}),
      ...fim,
    };
  });
  // Texto em cima de forma fica no meio dela, sempre (29/09/2026) — decidido aqui, no núcleo,
  // para a tela, a CLI e a importação do Figma gravarem a mesma coisa.
  const presos = require('./texto-na-forma.js').prender(limpos, { largura: m.largura, altura: m.altura });
  guardarOriginal(m, json);
  if (pos) {
    json.posicoes = json.posicoes || {};
    json.posicoes[pos] = { ...(json.posicoes[pos] || {}), elementos: presos };
  } else if (presos.length) json.elementos = presos;
  else delete json.elementos;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * Grava o estilo dos textos (pacote "texto completo", 26/09/2026): cor, fonte, peso, tamanho,
 * alinhamento, caixa alta, letras, linhas, sombra, contorno e cor do realce. Só campos que o
 * modelo tem; em todo modelo, com o original guardado.
 */
function salvarEstilos(codigo, estilos, { posicao } = {}) {
  const { m, arquivo, json } = arquivoDoModelo(codigo);
  const pos = conferirPosicao(posicao, json, m);
  guardarOriginal(m, json);
  const elementosDaPosicao = pos ? json.posicoes?.[pos]?.elementos || [] : json.elementos || [];
  const campos = new Set([...(json.slots || []), ...elementosDaPosicao.filter((e) => e.tipo === 'texto').map((e) => ({ slot: e.slot }))].map((sl) => sl.slot));
  const limpo = {};
  for (const [slot, e] of Object.entries(estilos || {})) {
    if (!campos.has(slot)) throw new Error(`o modelo não tem o campo "${slot}"`);
    const onde = `texto "${slot}"`;
    const x = {};
    if (e.cor) x.cor = conferirCor(e.cor, onde);
    if (['headline', 'body', 'destaque'].includes(e.fonte)) x.fonte = e.fonte;
    if (e.peso) { x.peso = faixa(e.peso, 100, 900, `${onde}: o peso`); if (x.peso % 100) throw new Error(`${onde}: o peso vai de 100 em 100`); }
    if (e.corpo) x.corpo = faixa(e.corpo, 8, 400, `${onde}: o tamanho`);
    if (['esquerda', 'centro', 'direita'].includes(e.alinhamento)) x.alinhamento = e.alinhamento;
    if (typeof e.caixaAlta === 'boolean') x.caixaAlta = e.caixaAlta;
    if (e.letra !== undefined && e.letra !== null && e.letra !== '') x.letra = faixa(e.letra, -20, 100, `${onde}: o espaço entre letras`);
    if (e.linha) x.linha = faixa(e.linha, 60, 300, `${onde}: o espaço entre linhas`);
    if (e.sombra) x.sombra = { desfoque: faixa(e.sombra.desfoque ?? 12, 0, 100, `${onde}: a sombra`), alfa: faixa(e.sombra.alfa ?? 40, 0, 100, `${onde}: a sombra`), dist: faixa(e.sombra.dist ?? 3, 0, 60, `${onde}: a sombra`) };
    if (e.contorno?.espessura) x.contorno = { cor: conferirCor(e.contorno.cor || '#000000', `${onde}: o contorno`), espessura: faixa(e.contorno.espessura, 1, 20, `${onde}: o contorno`) };
    if (e.corRealce) x.corRealce = conferirCor(e.corRealce, `${onde}: o realce`);
    if (Object.keys(x).length) limpo[slot] = x;
  }
  if (pos) {
    json.posicoes = json.posicoes || {};
    json.posicoes[pos] = { ...(json.posicoes[pos] || {}), estilos: limpo };
  } else if (Object.keys(limpo).length) json.estilos = limpo;
  else delete json.estilos;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * Modelo do ZERO (pacote "área de trabalho", 26/09/2026). Pedido dele: "criar um modelo do zero".
 * Nasce sobre a tela em branco do formato (tpl-*-branco.html: fundo da marca e a foto) e com
 * `base`, então é editável na hora; os campos da copy vêm dos textos que ele adicionar.
 */
const FORMATOS = {
  capa: { base: 'tpl-capa-branco', largura: 1080, altura: 1920 },
  estatico: { base: 'tpl-card-branco', largura: 1080, altura: 1350 },
  carrossel: { base: 'tpl-carrossel-branco', largura: 1080, altura: 1350 },
};
function criarEmBranco(tipo, nome) {
  const f = FORMATOS[tipo];
  if (!f) throw new Error(`formato "${tipo}" não existe (capa, estatico, carrossel)`);
  if (!nome || !String(nome).trim()) throw new Error('o modelo precisa de um nome');
  const pastaTipo = path.join(pastaDosModelos(), tipo);
  if (!fs.existsSync(path.join(pastaTipo, `${f.base}.html`))) throw new Error(`falta a tela em branco ${f.base}.html`);
  const prefixo = PREFIXO[tipo];
  const usados = [...codigosUsados()].filter((c) => c.startsWith(prefixo)).map((c) => Number(c.slice(prefixo.length))).filter(Number.isFinite);
  const codigo = `${prefixo}${String(Math.max(0, ...usados) + 1).padStart(2, '0')}`;
  const json = { codigo, versao: 1, nome: String(nome).trim(), tipo, subtipo: 'do zero', largura: f.largura, altura: f.altura, amarracao: 'universal', base: f.base, slots: [] };
  fs.writeFileSync(path.join(pastaTipo, `${codigo}.json`), JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * O layout do quadro `atual` de `total` (28/09/2026, carrossel do Figma): o 1º usa a capa, o último
 * usa o final, os do meio usam o do modelo. Posição sem layout próprio cai no do modelo.
 */
/**
 * Carrossel CARD A CARD (15/10/2026, pedido dele: "modelos de carrossel que têm diferentes escopos e
 * estruturas no corpo … quando eu enviar o link do Figma eu conseguir replicar o mesmo layout"): cada
 * card do Figma tem o layout dele (card-1, card-2 = o miolo do modelo, card-3…). O carrossel gerado
 * usa o do mesmo número; o ÚLTIMO card usa o último layout; com mais cards que o Figma, os do meio se
 * repetem em ordem (2, 3, …, N−1, 2, 3…).
 */
function cardsEmSequencia(m) {
  const p = m?.posicoes || {};
  const ns = Object.keys(p).map((k) => /^card-(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number);
  return ns.length ? Math.max(2, ...ns) : 0;
}
function posicaoNaSequencia(m, atual, total) {
  const n = cardsEmSequencia(m);
  let k;
  if (total <= 1) k = 1;
  else if (atual === total) k = n;
  else if (atual < n) k = atual;
  else k = n > 3 ? 2 + ((atual - 2) % (n - 2)) : 2;
  const chave = `card-${k}`;
  return m.posicoes?.[chave] ? chave : 'miolo';
}
function layoutDoQuadro(m, quadro) {
  // o layout que ESTE card recebeu de um modelo de card (Epic 011, 22/10/2026): uma cópia dentro do
  // card, que vence a posição do modelo — em qualquer card, inclusive o só texto
  const proprio = quadro?.layout;
  if (proprio && Array.isArray(proprio.elementos) && proprio.elementos.length) {
    return { posicao: 'proprio', elementos: proprio.elementos, estilos: proprio.estilos || null };
  }
  const p = m?.posicoes || {};
  const total = Number(quadro?.total) || 1;
  const atual = Number(quadro?.atual) || 1;
  if (cardsEmSequencia(m) && !(quadro?.soTexto && p['so-texto'])) {
    const pos = posicaoNaSequencia(m, atual, total);
    if (pos === 'miolo') return { posicao: pos, elementos: m?.elementos || [], estilos: m?.estilos || null };
    return { posicao: pos, elementos: p[pos].elementos || [], estilos: p[pos].estilos || null };
  }
  // card só texto usa o layout "so-texto" quando o modelo tem um — em qualquer posição (01/10/2026)
  const pos = quadro?.soTexto && p['so-texto'] ? 'so-texto'
    : total > 1 && atual === 1 && p.capa ? 'capa' : total > 1 && atual === total && p.final ? 'final' : 'miolo';
  if (pos === 'miolo') return { posicao: pos, elementos: m?.elementos || [], estilos: m?.estilos || null };
  return { posicao: pos, elementos: p[pos].elementos || [], estilos: p[pos].estilos || null };
}

/** Os campos de texto de um quadro: os do layout daquela posição (o estúdio divide o card por eles). */
function slotsDoQuadro(m, quadro) {
  const { elementos } = layoutDoQuadro(m, quadro);
  // a altura de cada campo NESTA posição — é por ela que a copy se divide (ordem de leitura); a
  // tabela de campos da base não a guarda, e o mesmo campo fica em alturas diferentes na capa e no miolo
  const yDe = new Map(elementos.filter((e) => e.tipo === 'texto' && e.slot).map((e) => [e.slot, Number(e.y) || 0]));
  // os campos do layout do card que o modelo não tem (Epic 011): a definição veio junto na cópia
  const doModelo = new Set((m?.slots || []).map((s) => s.slot));
  const extras = (quadro?.layout?.slots || []).filter((s) => s?.slot && !doModelo.has(s.slot));
  return [...(m?.slots || []), ...extras]
    .filter((sl) => !/^(titulo|apoio)_\d+$/.test(sl.slot) || yDe.has(sl.slot))
    .map((sl) => (yDe.has(sl.slot) ? { ...sl, y: yDe.get(sl.slot) } : sl));
}

/**
 * Troca o nome de um modelo (28/09/2026, pedido dele: "editar o nome dos modelos já prontos").
 * Vale para qualquer um — inclusive os calibrados no Figma: o nome não é o desenho. Nome vazio ou
 * repetido em outro modelo do mesmo formato é recusado (na grade, dois iguais não se distinguem).
 */
function renomear(codigo, nome) {
  const novo = String(nome || '').replace(/\s+/g, ' ').trim();
  if (!novo) throw new Error('o modelo precisa de um nome');
  if (novo.length > 80) throw new Error('nome longo demais (até 80 letras)');
  const { m, arquivo, json } = arquivoDoModelo(codigo);
  const igual = listar({ tipo: m.tipo }).find((x) => x.codigo !== codigo && x.nome.toLowerCase() === novo.toLowerCase());
  if (igual) throw new Error(`já existe um modelo "${igual.nome}" neste formato — escolha outro nome`);
  json.nome = novo;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * De quem é o modelo (13/10/2026, pedido dele: "cada cliente tem seus layouts únicos, gostaria de
 * ter como editar e colocar quais são gerais e quais são do cliente específico"). `slug` vazio =
 * GERAL, serve a todos; com slug, o modelo só aparece para aquele cliente — no estúdio, nas
 * opções e na sugestão da demanda. Fica no JSON (viaja para o outro computador pela sincronia).
 */
function definirDono(codigo, slug) {
  const { arquivo, json } = arquivoDoModelo(codigo);
  const limpo = String(slug || '').trim();
  if (limpo) {
    if (!/^[a-z0-9-]+$/.test(limpo)) throw new Error(`cliente "${limpo}" inválido`);
    if (!base.consultarUm('SELECT id FROM cliente WHERE slug = ?', limpo)) throw new Error(`o cliente "${limpo}" não está cadastrado`);
    json.cliente = limpo;
    json.amarracao = 'brand_bound';
  } else {
    delete json.cliente;
    json.amarracao = 'universal';
  }
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/**
 * O modelo serve a este cliente? O de um cliente, só a ele. O geral, aos clientes do espaço dele (Epic 010):
 * `todos` a qualquer espaço, o de um espaço só aos clientes de lá, e o antigo (sem alcance) aos do espaço principal.
 * Sem cliente, vale só o "não é de cliente nenhum".
 */
const servePara = (m, slug) => {
  if (m?.dono) return m.dono === slug;
  if (!m || !slug) return !!m;
  const espacos = require('./espacos.js');
  return espacos.serve(m, espacos.doCliente(slug));
};

/**
 * O modelo aparece no painel deste espaço (Story 10.2)? O de um cliente, no espaço do cliente; o geral,
 * pelo alcance dele (`todos`, o espaço, ou vazio = Principal).
 */
const noEspaco = (m, espaco) => {
  if (!m) return false;
  const espacos = require('./espacos.js');
  return m.dono ? espacos.doCliente(m.dono) === (espaco || espacos.PADRAO) : espacos.serve(m, espaco);
};

/**
 * O alcance do modelo (Epic 010): `todos` (geral), o slug de um espaço, ou vazio (Principal). O modelo de um
 * cliente (dono) vira geral do espaço escolhido — é a escolha "geral × espaço × cliente" dele.
 */
function definirEspaco(codigo, alcance) {
  const espacos = require('./espacos.js');
  const valor = espacos.exigirAlcance(alcance);
  const { arquivo, json } = arquivoDoModelo(codigo);
  json.espaco = valor;
  delete json.cliente;
  json.amarracao = 'universal';
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
  return porCodigo(codigo);
}

/** De onde o modelo veio (28/09/2026): o link do frame do Figma, para achar o original depois. */
function marcarOrigemFigma(codigo, { url, frame, criadoPara = null, identidadeFixa = null }) {
  const { arquivo, json } = arquivoDoModelo(codigo);
  json.subtipo = 'do figma';
  json.figma = { url: String(url).slice(0, 500), frame: String(frame || '').slice(0, 120) };
  // "Fixas do Figma" / "Fontes: Fixas": o verificador de identidade aceita, com o motivo (10/11/2026)
  if (identidadeFixa) json.identidadeFixa = { motivo: String(identidadeFixa).slice(0, 200), em: require('./tempo.js').hoje() };
  // o cliente para quem o modelo foi feito (o apelido): ele vê igual ao Figma (render.fielAoFigma)
  if (/^[a-z0-9]+$/.test(String(criadoPara || ''))) json.criado_para = criadoPara;
  fs.writeFileSync(arquivo, JSON.stringify(json, null, 2) + '\n');
  sincronizar();
}

/**
 * No PC, os modelos que vêm DENTRO do app vão para a pasta de dados (Epic 005, 26/09/2026).
 *
 * O HTML é código: vai sempre (uma correção no desenho chega com a atualização do app). O JSON é
 * o modelo — pode ter sido editado ou apagado no próprio PC (ou chegado pela sincronia): só entra
 * se não existir nem na grade nem na lixeira. No Mac a origem é a própria pasta: nada a fazer.
 */
function instalarModelosDoApp(origem) {
  const destino = pastaDosModelos();
  if (!origem || !fs.existsSync(origem) || path.resolve(origem) === path.resolve(destino)) return 0;
  let n = 0;
  for (const tipo of fs.readdirSync(origem)) {
    const deTipo = path.join(origem, tipo);
    if (tipo.startsWith('_') || tipo.startsWith('.') || !fs.statSync(deTipo).isDirectory()) continue;
    for (const nome of fs.readdirSync(deTipo)) {
      const alvo = path.join(destino, tipo, nome);
      const naLixeira = path.join(destino, '_lixeira', tipo, nome);
      const html = nome.endsWith('.html');
      if (!html && !nome.endsWith('.json')) continue;
      if (!html && (fs.existsSync(alvo) || fs.existsSync(naLixeira))) continue;
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      fs.copyFileSync(path.join(deTipo, nome), alvo);
      n++;
    }
  }
  return n;
}

/** Os campos "obrigatórios" do modelo que ficaram vazios — só para AVISAR, nunca para barrar. */
function camposVazios(modelo, valores) {
  return (modelo?.slots || [])
    .filter((s) => s.obrigatorio && s.tipo === 'texto' && (valores?.[s.slot] === undefined || valores[s.slot] === ''))
    .map((s) => (s.descricao ? `${s.slot} (${s.descricao})` : s.slot));
}

module.exports = { origemFigma, cardsEmSequencia, posicaoNaSequencia, definirDono, definirEspaco, servePara, noEspaco, camposVazios, voltarAoOriginal, temOriginal, renomear, POSICOES, layoutDoQuadro, slotsDoQuadro, problemas, marcarOrigemFigma, instalarModelosDoApp, get PASTA() { return pastaDosModelos(); }, lerDaPasta, sincronizar, listar, porCodigo, conferirValores, duplicar, elementos, salvarLayout, lixeira, apagar, restaurar, pecasDoModelo, salvarElementos, todosOsBlocos, salvarEstilos, criarEmBranco };
