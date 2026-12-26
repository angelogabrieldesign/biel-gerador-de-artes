'use strict';

/**
 * Traz a identidade de um cliente do `design-analysis.yaml` do design-squad
 * para dentro da base.
 *
 * Lê SÓ a seção `tokens:` — cores, tipografia, espaçamento. O resto do arquivo
 * (`elementos_comuns`, `padroes`) descreve layout, e layout vira template, não token.
 * Essa separação é o que mantém um template servindo dezenas de clientes: dentro dele só entra
 * `var(--accent)`, nunca `#007593`.
 *
 * O parser cobre o subconjunto que esses arquivos realmente usam dentro de `tokens:`:
 * mapa de dois níveis, valor escalar. Qualquer coisa fora disso ele RECUSA em vez de
 * adivinhar — importar identidade pela metade é pior que não importar, porque o gerador
 * passaria a produzir arte com meia marca achando que tem o DNA inteiro.
 *
 * Não usa biblioteca de YAML por decisão do autor (13/09/2026): dependência externa é
 * exceção neste repositório, e o custo aqui seria uma dependência inteira para ler três
 * seções de um arquivo que nós mesmos geramos.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const base = require('./store/base.js');

/** Tira aspas, comentário de fim de linha e espaço sobrando. */
function limparValor(bruto) {
  let v = bruto.trim();
  // Comentário só conta fora de aspas — '#0D1117' não é comentário.
  if (!/^["']/.test(v)) v = v.split('#')[0].trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  return v;
}

/**
 * Extrai `tokens:` do YAML como { grupo: { chave: valor } }.
 * Lança quando encontra dentro de tokens algo que não sabe ler.
 */
function lerTokens(texto) {
  const linhas = texto.split('\n');
  const tokens = {};

  let dentro = false;
  let grupo = null;

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha.trim() || linha.trim().startsWith('#')) continue;

    const recuo = linha.length - linha.trimStart().length;

    if (recuo === 0) {
      // Voltou à raiz: se estávamos em tokens, a seção acabou.
      if (dentro) break;
      dentro = linha.trim() === 'tokens:';
      continue;
    }
    if (!dentro) continue;

    const conteudo = linha.trim();

    if (conteudo.startsWith('- ')) {
      throw new Error(
        `linha ${i + 1}: lista dentro de tokens não é suportada — ` +
          `token é chave e valor. Ajuste o YAML ou grave este valor à mão.`,
      );
    }

    const sep = conteudo.indexOf(':');
    if (sep === -1) throw new Error(`linha ${i + 1}: esperava "chave: valor", veio "${conteudo}"`);

    const chave = conteudo.slice(0, sep).trim();
    const valor = limparValor(conteudo.slice(sep + 1));

    if (recuo === 2) {
      // Grupo sem valor é cabeçalho ('cores:'); com valor, é token solto e a
      // estrutura não é a esperada.
      if (valor) throw new Error(`linha ${i + 1}: "${chave}" tem valor no nível de grupo`);
      grupo = chave;
      tokens[grupo] = {};
      continue;
    }

    if (recuo === 4) {
      if (!grupo) throw new Error(`linha ${i + 1}: "${chave}" fora de um grupo`);
      if (!valor) {
        // Chave sem valor abre alguma coisa abaixo. Olhar a próxima linha com
        // conteúdo é o que separa "lista" de "mapa aninhado" — e a mensagem certa
        // é o que faz quem lê o erro saber o que corrigir.
        const proxima = linhas.slice(i + 1).find((l) => l.trim() && !l.trim().startsWith('#'));
        if (proxima && proxima.trim().startsWith('- ')) {
          throw new Error(
            `linha ${i + 1}: lista dentro de tokens não é suportada ("${chave}") — ` +
              `token é chave e valor. Ajuste o YAML ou grave este valor à mão.`,
          );
        }
        throw new Error(
          `linha ${i + 1}: "${chave}" abre outro nível dentro de ${grupo} — ` +
            `este parser lê dois níveis. Reveja o YAML.`,
        );
      }
      tokens[grupo][chave] = valor;
      continue;
    }

    throw new Error(`linha ${i + 1}: recuo de ${recuo} espaços não esperado em tokens`);
  }

  if (!dentro && !Object.keys(tokens).length) {
    throw new Error('não achei a seção `tokens:` no arquivo');
  }
  return tokens;
}

/** Pega `chave: valor` da raiz do YAML sem parsear o arquivo todo. */
function campoRaiz(texto, chave) {
  const m = new RegExp(`^${chave}:\\s*(.+)$`, 'm').exec(texto);
  return m ? limparValor(m[1]) : null;
}

/**
 * Procura o arquivo da fonte instalada no Mac.
 *
 * Isto existe por causa do defeito mais caro deste projeto: quando a fonte falta, o
 * navegador troca por outra EM SILÊNCIO e a arte sai com a tipografia errada sem
 * ninguém ser avisado. Saber, na importação, que a fonte não está na máquina é o que
 * permite bloquear o cliente antes de gerar em vez de descobrir pelo cliente.
 */
function localizarFonte(familia, peso, estilo = 'normal') {
  const pastas = [
    // A pasta do projeto vem primeiro: fonte baixada para um cliente não precisa
    // ser instalada no sistema, e ficar aqui deixa claro de onde ela veio.
    require('./pastas.js').dados('fontes'),
    path.join(os.homedir(), 'Library', 'Fonts'),
    '/Library/Fonts',
    '/System/Library/Fonts',
  ];
  const alvo = familia.toLowerCase().replace(/\s+/g, '');
  // 400 costuma aparecer como Regular/Book; 700 como Bold.
  const nomesPeso =
    peso >= 700
      ? ['bold', '700']
      : peso >= 600
        ? ['semibold', 'demibold', '600']
        : ['regular', 'book', '400'];

  for (const pasta of pastas) {
    if (!fs.existsSync(pasta)) continue;
    for (const arquivo of fs.readdirSync(pasta)) {
      const n = arquivo.toLowerCase().replace(/\s+/g, '');
      if (!n.includes(alvo)) continue;
      if (!/\.(ttf|otf|ttc)$/.test(n)) continue;
      // O itálico é um ARQUIVO próprio, não uma inclinação calculada: pedir a
      // romana e deixar o navegador inclinar dá um desenho que não existe na
      // fonte. Por isso o estilo entra na busca.
      const ehItalico = /italic|oblique/.test(n);
      if (estilo === 'italic' && !ehItalico) continue;
      if (estilo !== 'italic' && ehItalico) continue;

      const temPeso = nomesPeso.some((p) => n.includes(p));

      // O nome do arquivo manda quando traz o peso. O plano B — "nome sem marca
      // de peso serve para o peso normal" — vale SÓ para 400: sem essa restrição
      // o pedido de Figtree 600 casava com Figtree-400.ttf, porque o 400 não tem
      // marca de peso "errada" no nome. Fonte de peso trocado passa despercebida
      // até alguém comparar com o Figma.
      const marcaDePeso = /(light|thin|black|medium|semibold|demibold|bold|[1-9]00)/.test(n);
      if (temPeso || (peso === 400 && !marcaDePeso)) {
        return path.join(pasta, arquivo);
      }
    }
  }
  return null;
}

/** Grava (ou atualiza) uma fonte e devolve o id. */
function garantirFonte(familia, peso, estilo = 'normal') {
  const achada = base.consultarUm(
    'SELECT id FROM fonte WHERE familia = ? AND peso = ? AND estilo = ?',
    familia,
    peso,
    estilo,
  );
  if (achada) return achada.id;

  const arquivo = localizarFonte(familia, peso, estilo);
  // Fontes que o Google serve: dispensam arquivo local. A lista cresce conforme
  // os clientes trazem as suas — errar aqui marca a fonte como ausente e bloqueia
  // o cliente sem motivo.
  const googleFonts = [
    'Inter', 'Roboto', 'Montserrat', 'Poppins', 'Lato', 'Open Sans',
    'Instrument Serif', 'Playfair Display', 'Cormorant Garamond', 'DM Serif Display',
    'Libre Baskerville', 'Raleway', 'Oswald', 'Nunito', 'Work Sans', 'Manrope',
  ];
  const ehGoogle = googleFonts.some((g) => g.toLowerCase() === familia.toLowerCase());

  const entrega = arquivo ? 'sistema' : ehGoogle ? 'google' : 'ausente';
  const licenca = ehGoogle ? 'google_fonts' : 'desconhecida';

  const r = base.executar(
    `INSERT INTO fonte (familia, peso, estilo, arquivo_path, entrega, licenca)
     VALUES (?, ?, ?, ?, ?, ?)`,
    familia,
    peso,
    estilo,
    arquivo,
    entrega,
    licenca,
  );
  return Number(r.lastInsertRowid);
}

/**
 * Importa um cliente inteiro. Tudo numa transação: ou o cliente entra com a
 * identidade completa, ou não entra.
 */
function importarBrand(slug, pastaBrands) {
  const pasta = path.join(pastaBrands, slug);
  const arqAnalise = path.join(pasta, 'design-analysis.yaml');
  const arqBrand = path.join(pasta, 'brand.yaml');

  if (!fs.existsSync(arqAnalise)) {
    throw new Error(`não achei ${arqAnalise}`);
  }

  const texto = fs.readFileSync(arqAnalise, 'utf8');
  const tokens = lerTokens(texto);
  const nome = campoRaiz(texto, 'cliente') || slug;
  const figmaKey =
    campoRaiz(texto, 'figma_file') ||
    (fs.existsSync(arqBrand) ? campoRaiz(fs.readFileSync(arqBrand, 'utf8'), 'figma_file_key') : null);

  return base.emTransacao(() => {
    base.executar(
      `INSERT INTO cliente (slug, nome, nome_clickup, figma_file_key, maturidade)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(slug) DO UPDATE SET
         nome = excluded.nome,
         figma_file_key = excluded.figma_file_key,
         atualizado_em = datetime('now','localtime')`,
      slug,
      nome,
      nome,
      figmaKey,
    );

    const { id: clienteId } = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);

    let gravados = 0;
    for (const [grupo, pares] of Object.entries(tokens)) {
      for (const [chave, valor] of Object.entries(pares)) {
        // Unidade sai do próprio valor: é o que permite a UI mostrar um seletor
        // de cor para hex e um campo numérico para px, sem tabela de tipos à parte.
        const unidade = /^#[0-9a-f]{3,8}$/i.test(valor)
          ? 'hex'
          : /px$/.test(valor)
            ? 'px'
            : /^[\d.]+$/.test(valor)
              ? 'numero'
              : null;

        base.executar(
          `INSERT INTO marca_token (cliente_id, grupo, chave, valor, unidade, origem, confianca)
           VALUES (?, ?, ?, ?, ?, 'figma', 1.0)
           ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET
             valor = excluded.valor,
             unidade = excluded.unidade,
             atualizado_em = datetime('now','localtime')`,
          clienteId,
          grupo,
          chave,
          valor,
          unidade,
        );
        gravados++;
      }
    }

    // Amarra as fontes pelos papéis que o design-analysis nomeia.
    const tipo = tokens.tipografia || {};
    const amarracoes = [];
    if (tipo.headline_font) {
      amarracoes.push(['headline', tipo.headline_font, Number(tipo.headline_weight_bold) || 700]);
    }
    if (tipo.body_font) {
      amarracoes.push(['body', tipo.body_font, Number(tipo.body_weight_regular) || 400]);
    }

    const fontesFaltando = [];
    for (const [papel, familia, peso] of amarracoes) {
      const fonteId = garantirFonte(familia, peso);
      base.executar(
        `INSERT INTO cliente_fonte (cliente_id, papel, fonte_id) VALUES (?, ?, ?)
         ON CONFLICT(cliente_id, papel) DO UPDATE SET fonte_id = excluded.fonte_id`,
        clienteId,
        papel,
        fonteId,
      );
      const f = base.consultarUm('SELECT entrega, familia, peso FROM fonte WHERE id = ?', fonteId);
      if (f.entrega === 'ausente') fontesFaltando.push(`${f.familia} ${f.peso}`);
    }

    return { clienteId, nome, tokens: gravados, fontesFaltando };
  });
}

module.exports = { lerTokens, campoRaiz, localizarFonte, garantirFonte, importarBrand };
