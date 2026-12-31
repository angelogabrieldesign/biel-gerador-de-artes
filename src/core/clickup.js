'use strict';

/**
 * Lê a demanda no ClickUp e devolve o que a capa precisa.
 *
 * A tarefa de capa da Agenda de Postagem tem descrição estruturada, escrita pela
 * copy. Interessa uma seção só:
 *
 *     # TÍTULO DA CAPA E FRASE DO VÍDEO
 *     MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO
 *
 * O resto — legenda, hashtags, CRM, aviso do CFM — é para o post, não para a
 * arte. Puxar tudo e deixar o designer apagar seria pior que não puxar nada: o
 * erro mais caro aqui é texto do Instagram vazando para dentro da capa.
 *
 * Só leitura. Escrever no ClickUp (comentar, mudar status) é passo do envio, e
 * mora em outro lugar.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'https://api.clickup.com/api/v2';

/**
 * O token é colado em ⚙ Ajustes (ou vem do outro computador). A ordem mora em ajustes.js.
 */
/** Há chave do ClickUp? Sem ela o app nem tenta: a integração é opcional. */
const ligado = () => !!require('./ajustes.js').chave('clickup');

function token() {
  // ambiente de teste → colada em ⚙ Ajustes (ou vinda do outro computador)
  const t = require('./ajustes.js').chave('clickup');
  if (!t) throw new Error('falta a chave do ClickUp — cole em ⚙ Ajustes → Chaves');
  return t;
}

// O campo personalizado de quem revisa a copy. O id do repositório é inventado: ponha o da sua
// conta em GERADOR_CLICKUP_CAMPO_COPY (veja o GUIA-DA-IA.md).
const CAMPO_COPY = process.env.GERADOR_CLICKUP_CAMPO_COPY || '00000000-0000-4000-8000-000000000001';

/** Para onde a tarefa vai quando a arte sobe: quem revisa é a copy. */
const STATUS_APOS_ENVIO = 'em revisão';

/** Aceita o id cru ou a URL inteira, que é o que se copia do navegador. */
function idDaTarefa(entrada) {
  const t = String(entrada).trim();
  const url = /clickup\.com\/t\/(?:\d+\/)?([a-z0-9]+)/i.exec(t);
  return url ? url[1] : t;
}

async function pedir(caminho, init) {
  // Escreveu no ClickUp (status, responsável, comentário)? A lista de demandas guardada ficou
  // velha — a tarefa enviada ainda apareceria como aberta.
  if (init?.method && init.method !== 'GET') esquecerDemandas();
  const r = await fetch(`${BASE}${caminho}`, {
    ...init,
    headers: { Authorization: token(), 'Content-Type': 'application/json' },
  });
  if (!r.ok) {
    const corpo = await r.text();
    throw new Error(
      r.status === 401
        ? 'o token do ClickUp foi recusado'
        : `ClickUp respondeu ${r.status}: ${corpo.slice(0, 160)}`,
    );
  }
  // PUT de tarefa às vezes volta sem corpo.
  const texto = await r.text();
  return texto ? JSON.parse(texto) : {};
}

/**
 * Quem revisa a arte.
 *
 * Primeiro o campo "Copy Alocado". Vazio, cai em quem CRIOU a tarefa: na Agenda
 * de Postagem é sempre a copy que abre a demanda, então campo em branco não
 * significa que não há copy.
 *
 * O ClickBot fica de fora — tarefa criada por automação tem creator id negativo,
 * e atribuir revisão a um robô não avisa ninguém.
 */
function lerCopy(t) {
  const campo = (t.custom_fields || []).find((c) => c.id === CAMPO_COPY);
  const v = campo?.value;
  if (Array.isArray(v) && v.length && v[0]?.id) {
    return { id: v[0].id, nome: v[0].username || 'copy', origem: 'campo' };
  }
  const c = t.creator;
  if (c?.id && c.id > 0) {
    return { id: c.id, nome: c.username || 'quem abriu a tarefa', origem: 'criador' };
  }
  return null;
}

/**
 * Comenta na tarefa. `assignee` é o que NOTIFICA alguém — escrever "@Fulano" no
 * texto não atribui nada e a pessoa não fica sabendo.
 */
async function comentar(idTarefa, texto, assignee) {
  await pedir(`/task/${idTarefa}/comment`, {
    method: 'POST',
    body: JSON.stringify({
      comment_text: texto,
      notify_all: false,
      ...(assignee ? { assignee } : {}),
    }),
  });
}

/**
 * Passa a tarefa para outra pessoa: entra o novo, saem os atuais.
 *
 * A API espera add/rem — mandar só `add` deixaria os dois responsáveis, e a
 * tarefa continuaria aparecendo na lista do designer como se fosse dele.
 */
async function trocarResponsavel(idTarefa, novo, atuais) {
  await pedir(`/task/${idTarefa}`, {
    method: 'PUT',
    body: JSON.stringify({
      assignees: { add: [novo], rem: (atuais || []).filter((id) => id !== novo) },
    }),
  });
}

async function mudarStatus(idTarefa, status) {
  await pedir(`/task/${idTarefa}`, { method: 'PUT', body: JSON.stringify({ status }) });
}

/**
 * Fecha o ciclo da demanda depois que a arte subiu no Drive: comentário com o
 * link, status para revisão e a tarefa passando para a copy.
 *
 * Cada etapa é tentada e o resultado volta separado. Se o comentário entrou e o
 * status falhou, quem está olhando precisa saber disso — e não repetir o
 * comentário ao tentar de novo. É a mesma ordem do plugin do Figma.
 */
/**
 * O comentário do envio. Com alguns cards só (08/10/2026), diz QUAIS foram trocados — quem revisa
 * não precisa abrir os outros de novo.
 */
function textoDoCiclo({ pasta, arquivos = 1, cards = null, copy = null } = {}) {
  const quais = Array.isArray(cards) && cards.length
    ? cards.length === 1 ? `card ${cards[0]}` : `cards ${cards.slice(0, -1).join(', ')} e ${cards[cards.length - 1]}`
    : null;
  return [
    quais ? `🎨 Alteração no Drive — ${quais} ${cards.length === 1 ? 'substituído' : 'substituídos'}` : `🎨 Arte no Drive — ${arquivos} arquivo(s)`,
    `📁 ${pasta}`,
    copy ? `${copy.nome}, pode revisar!` : '⚠️ Sem copy alocada e sem criador humano — ninguém foi avisado.',
  ].join('\n');
}

async function fecharCiclo(idTarefa, { pasta, arquivos = 1, cards = null, status = STATUS_APOS_ENVIO } = {}) {
  const t = await pedir(`/task/${idTarefa}`);
  const copy = lerCopy(t);
  const atuais = (t.assignees || []).map((a) => a.id).filter(Boolean);

  const feito = { comentario: null, status: null, responsavel: null, copy };

  const texto = textoDoCiclo({ pasta, arquivos, cards, copy });

  try {
    await comentar(idTarefa, texto, copy?.id);
    feito.comentario = copy ? `avisada: ${copy.nome}` : 'comentado (ninguém para avisar)';
  } catch (e) {
    feito.comentario = `falhou: ${e.message}`;
  }

  try {
    await mudarStatus(idTarefa, status);
    feito.status = status;
  } catch (e) {
    feito.status = `falhou: ${e.message}`;
  }

  if (copy) {
    try {
      await trocarResponsavel(idTarefa, copy.id, atuais);
      feito.responsavel = copy.nome;
    } catch (e) {
      feito.responsavel = `falhou: ${e.message}`;
    }
  }

  return feito;
}

/**
 * Extrai a frase da capa da descrição.
 *
 * Pega o que vem depois do cabeçalho e antes do próximo — a copy escreve o
 * título em CAIXA ALTA e às vezes em mais de uma linha. Devolve null quando a
 * seção não existe: chutar a primeira linha da descrição poria "DIRECIONAMENTO"
 * na arte.
 */
function tituloDaCapa(descricao) {
  if (!descricao) return null;

  const linhas = descricao.split(/\r?\n/);
  // "TÍTULO DA CAPA", "TÍTULO DE CAPA", "HEADLINE", "FRASE DA CAPA"… — o vocabulário comum.
  const cabecalho = new RegExp(`^[#\\s*_]*(?:[^\\p{L}\\p{N}\\s]+\\s*)?(?:${alternativas(ROTULOS_DE_CAPA)})\\s*[*_]*\\s*:?\\s*[*_]*\\s*$`, 'iu');
  const inicio = linhas.findIndex((l) => /t[íi]tulo\s+da\s+capa/i.test(l) || cabecalho.test(l.trim()));
  if (inicio === -1) return null;

  const juntadas = [];
  for (const linha of linhas.slice(inicio + 1)) {
    const texto = linha.trim();
    // Cabeçalho novo (# ou **Legenda:**) encerra a seção.
    if (/^#/.test(texto) || /^\*\*[^*]+:\*\*/.test(texto) || /^\w+:$/.test(texto)) break;
    if (!texto) {
      if (juntadas.length) break; // linha em branco depois do título: acabou
      continue;
    }
    // sem ** e sem a linha de instrução ("Usar frame de AxD") — 29/09/2026
    const limpa = semLinksNemInstrucao(semMarcacao(texto));
    if (limpa && !RE_VERBO_DE_INSTRUCAO.test(limpa)) juntadas.push(limpa);
  }

  // Aspas em volta de TODA a frase são a copy delimitando ("a frase é esta"),
  // não parte da arte — as capas de exemplo do Dr. Exemplo não têm aspas. Só saem
  // quando cercam a frase inteira; aspas no meio (uma citação dentro) ficam.
  const titulo = juntadas
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“'']+\s*/, '')
    .replace(/\s*["”'']+$/, '')
    .trim();
  return titulo || null;
}

/**
 * A FOTO que a copy já escolheu para a capa.
 *
 * 🔴 Achado em 15/09/2026 com a demanda do Dr. Exemplo Cinco de 25/09: algumas
 * copies já entregam a imagem da capa, e não como anexo — como link de ARQUIVO do
 * Drive numa seção própria:
 *
 *     **Foto escolhida:** reaproveitar do carrossel de 23/09, Card 3 (fundo) —
 *     Dr. Iota em cirurgia:
 *     https://drive.google.com/file/d/1Exemplo…/view?usp=drive_link
 *
 * `linksDoBriefing` não pegava isso: ele procura MATERIAL e REFERÊNCIA, que são
 * PASTAS. Aqui o que interessa é o link de /file/d/, que é um arquivo só — e
 * quando a copy já escolheu, a capa pode nascer com a foto dentro.
 *
 * A ordem importa: primeiro a seção rotulada (a copy disse qual é A foto), depois
 * qualquer link de arquivo na descrição. Link de PASTA nunca entra aqui, senão a
 * capa nasceria com uma imagem aleatória do material.
 */
const ROTULOS_DE_FOTO = [
  'foto escolhida',
  'imagem da capa',
  'foto da capa',
  'imagem escolhida',
  'foto',
  'imagem',
];

function fotoDoBriefing(descricao) {
  // O ClickUp escapa "_" como "\_" no Markdown; sem desfazer, o id parava no "\" e saía cortado
  // (achado em 24/09/2026 — valia para toda capa com foto de id com "_").
  const texto = semEscapeDeLink(descricao);
  const arquivo = /drive\.google\.com\/file\/d\/([-\w]{20,})/;

  // 1. Dentro de uma seção rotulada: é a foto que a copy apontou.
  for (const rotulo of ROTULOS_DE_FOTO) {
    const re = new RegExp(`\\*{0,2}${rotulo}\\s*:?\\*{0,2}([\\s\\S]{0,600})`, 'i');
    const m = re.exec(texto);
    if (!m) continue;
    // Para no próximo cabeçalho, senão a busca atravessa a descrição inteira e
    // acha o link de outra seção.
    const trecho = m[1].split(/\n\s*\n|\n#{1,3}\s|\n\*\*[^*]+:\*\*/)[0];
    const l = arquivo.exec(trecho);
    if (l) return { fileId: l[1], url: `https://drive.google.com/file/d/${l[1]}/view`, de: rotulo };
  }

  // 2. Qualquer link de arquivo na descrição, como último recurso.
  const l = arquivo.exec(texto);
  return l
    ? { fileId: l[1], url: `https://drive.google.com/file/d/${l[1]}/view`, de: 'link de arquivo no briefing' }
    : null;
}

/**
 * O texto que vai NA ARTE, por tipo de peça (Story 1.6, 24/09/2026).
 *
 * Formatos levantados nas 12 demandas abertas dele em 24/09: o carrossel vem em `CARD 1:` …
 * `CARD N:`, e dentro de cada card a copy mistura o texto da arte com instrução para o designer
 * — linha inteira em negrito ("**Usar esse vídeo**", "**0:32 - 0:42**"), link do Drive,
 * observação entre parênteses. O estático traz `TEXTO:` ou `TEXTO IMAGEM:`.
 *
 * 🔴 A LEGENDA nunca entra na arte, nem o que vem depois dela — texto de post vazando para
 * dentro da peça é o erro mais caro aqui (mesma regra do canal `demanda`).
 */
/**
 * O vocabulário da copy é o MESMO do plugin do Figma (29/09/2026, item 3 do plano lado a lado):
 * `vocabulario-copy.json` é cópia de `plugin/src/vocabulario.json`, e o teste
 * `vocabulario-igual-ao-plugin` reprova quando os dois se afastam. Um rótulo novo que a copy
 * inventar entra nos dois de uma vez — antes a mesma descrição era lida por duas regras, e a capa
 * com "TÍTULO DE CAPA" (em vez de "DA") abria vazia aqui e cheia no plugin.
 */
const VOCAB = require('./vocabulario-copy.json');
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const alternativas = (lista) => [...lista].sort((a, b) => b.length - a.length).map(escRe).join('|');
const semAcentoVocab = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const PALAVRAS_DE_CARD = alternativas([...new Set([...VOCAB.bloco.palavras, ...VOCAB.bloco.palavras.map(semAcentoVocab)])]);
const ORDINAIS_DE_CARD = alternativas([...new Set([...VOCAB.bloco.ordinais, ...VOCAB.bloco.ordinais.map(semAcentoVocab)])]);
// Instrução entre parênteses no meio do texto: "(não mostrar o rosto)", "(colocar a foto 2)".
const INSTRUCAO_ENTRE_PARENTESES = new RegExp(`\\((?:\\s*n[ãa]o\\s+)?(?:${alternativas(VOCAB.instrucaoAoDesigner.verbos)})\\b[^)]{0,120}\\)`, 'gi');
// Os rótulos da capa (e do estático) que a copy usa: os de "capa", "headline" e "frase" do vocabulário.
const ROTULOS_DE_CAPA = VOCAB.pecaUnica.palavras.filter((p) => /capa|headline|frase/i.test(p));

// Rótulo de briefing no início ("Referência:", "Objetivo:", "direção:", "ref" sozinho): instrução.
// Só COM dois-pontos, como no plugin (SEP_ESTRITO): o vocabulário tem "link", "cta", "crm" e
// "rqe", e sem o ":" a regra comia "Link na bio." e a assinatura "CRM 00000 • RQE …" do card
// final, que são arte. "ref" sozinho na linha é a exceção (a copy escreve "ref [link]").
const RE_ROTULO_DE_BRIEFING = new RegExp(`^(?:(?:${alternativas([...VOCAB.briefing.palavras, 'direção', 'direcao', 'ref'])})\\b[^:\\n]{0,30}:|ref\\s*$)`, 'i');
// Infinitivo de instrução abrindo a linha. Lista CURTA de propósito: "Lembrar", "Fazer", "Seguir"
// abrem frase de copy de verdade; estes, na prática, só abrem pedido ao designer.
const RE_VERBO_DE_INSTRUCAO = /^(?:usar|colocar|inserir|incluir|aplicar|trocar|adicionar|remover|apagar|borrar|desfocar|recortar|tampar|sobrepor|substituir)\s/i;

/** Tira do texto da arte os links (markdown ou soltos) e a instrução entre parênteses. */
function semLinksNemInstrucao(texto) {
  return String(texto || '')
    .replace(/\[([^\]]*)\]\((https?:[^)]*)\)/g, '')          // [foto.JPG](https://drive…) — nome de arquivo, não arte
    .replace(/https?:\/\/[^\s<>"')\]]+/g, '')
    .replace(INSTRUCAO_ENTRE_PARENTESES, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Desfaz o "\_" que o Markdown do ClickUp põe dentro dos links — sem isso o id do Drive sai cortado. */
function semEscapeDeLink(texto) {
  return String(texto || '').replace(/\\_/g, '_');
}

/**
 * As duas fotos do "lado a lado" (29/09/2026). Pedido dele com uma demanda de exemplo
 * (86exmp004): "aqui diz que tem metade esquerda e metade direita com links de fotos!
 * preciso que quando você perceba algo assim, já coloque as imagens lado a lado no post". A copy:
 *
 *     Imagem: tela dividida ao meio, metade do rosto de cada lado — foto de exemplo (…)
 *     *   Metade esquerda (antes): https://drive.google.com/file/d/1Exemplo…/view
 *     *   Metade direita (depois): https://drive.google.com/file/d/1Exemplo…/view
 *
 * Só vale com um link de ARQUIVO na linha da esquerda E na da direita — uma sozinha não é lado a
 * lado. `modo`: "rosto" quando a copy fala em metade do rosto / tela dividida (as duas metades
 * formam um rosto só); senão "lado", as duas fotos inteiras, cada uma na sua metade.
 */
/**
 * "Usar as fotos dessa pasta → link" (30/09/2026, demanda da Dra. Exemplo 86exmp002). A copy manda
 * usar uma PASTA do Drive como fonte das fotos da peça; a tela sorteia uma por card
 * (sorteio-fotos.js). Aceita o link de pasta (/folders/ID) e o "open?id=ID" que o Drive copia —
 * se o id é de pasta mesmo, quem confere é o arquivosDoLink, pelo tipo do arquivo.
 */
function pastaDeFotosDaCopy(descricao) {
  const texto = semEscapeDeLink(descricao);
  const link = /https?:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/([-\w]{20,})|open\?id=([-\w]{20,}))[^\s)\]]*/;
  for (const linha of texto.split('\n')) {
    if (!/\b(usar|use|utilizar|pegar|escolher)\b[^\n]*\bfotos?\b[^\n]*\bpasta\b|\bfotos?\s+(d[ae]ss?a|dest?a|da)\s+pasta\b/i.test(linha)) continue;
    const m = link.exec(linha);
    if (m) return { id: m[1] || m[2], url: m[0], linha: semMarcacao(linha).slice(0, 120) };
  }
  return null;
}

function fotosLadoALado(descricao) {
  const texto = semEscapeDeLink(descricao);
  const arquivo = /drive\.google\.com\/file\/d\/([-\w]{20,})/;
  const achar = (lado) => {
    for (const linha of texto.split('\n')) {
      if (!new RegExp(`\\b(metade|lado|parte|foto|imagem)?\\s*(à\\s+|da\\s+|do\\s+)?${lado}`, 'i').test(linha)) continue;
      const l = arquivo.exec(linha);
      if (l) return { fileId: l[1], url: `https://drive.google.com/file/d/${l[1]}/view`, linha: semMarcacao(linha).slice(0, 120) };
    }
    return null;
  };
  const esquerda = achar('esquerd[ao]');
  const direita = achar('direit[ao]');
  if (!esquerda || !direita || esquerda.fileId === direita.fileId) return null;
  const modo = /metade\s+do\s+rosto|rosto\s+dividido|tela\s+dividida|dividid[ao]\s+ao\s+meio/i.test(texto) ? 'rosto' : 'lado';
  return { esquerda, direita, modo };
}

/** Tira a marcação do Markdown do ClickUp: negrito, itálico, escapes (`\-`, `\_`) e espaços. */
function semMarcacao(linha) {
  return String(linha)
    .replace(/\*\*/g, '')
    .replace(/\\([-_*.()[\]#!])/g, '$1')
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A linha sem `#`, marcação e emoji do começo ("### ✍️ LEGENDA" → "LEGENDA"). */
function nucleoDaLinha(linha) {
  return semMarcacao(linha).replace(/^[#\s]*/, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** O rótulo quando a linha é SÓ um cabeçalho ("**LEGENDA:**", "### 📷 IMAGEM", "Legenda:"). */
function rotuloDaLinha(linha) {
  const m = /^([\p{L}\p{N} ]{2,40}?)\s*:?$/u.exec(nucleoDaLinha(linha));
  return m ? semAcento(m[1].trim()) : null;
}

// Seções que nunca são arte. 🔴 A LEGENDA encerra tudo: depois dela nada é arte.
// "antes" e "depois" só como o rótulo INTEIRO ("ANTES", "Antes e depois:"): "ANTES DE OPERAR" é
// texto do card, e era lido como seção (08/10/2026, QA).
const FORA_DA_ARTE = /^(?:(?:legenda|ref|referencia|orientacoes|imagens?|briefing visual|template carrossel|assinatura do medico|carrossel)\b|(?:antes|depois|antes e depois)$)/;

/**
 * 🔴 A linha tem MARCA de cabeçalho (08/10/2026, revisão de QA): "#", negrito na linha inteira,
 * ":" no fim, ou tudo em maiúsculas. Antes, qualquer linha curta sem pontuação contava como
 * cabeçalho de seção — "Antes de operar" esvaziava o card, e "Legenda perfeita" no meio do card 2
 * encerrava a leitura e os cards 3 em diante sumiam. Texto corrido nunca fecha um card.
 */
function eCabecalho(linha) {
  const l = String(linha).trim();
  if (/^#{1,6}\s/.test(l)) return true;
  if (/^\*\*[^*]+\*\*\s*:?$/.test(l)) return true;
  const n = nucleoDaLinha(l);
  if (/:$/.test(n)) return true;
  return /\p{L}/u.test(n) && n === n.toUpperCase();
}

/** O rótulo da linha, só quando ela é mesmo um cabeçalho. */
const rotuloDeSecao = (linha) => (eCabecalho(linha) ? rotuloDaLinha(linha) : null);

/**
 * Daqui em diante NADA é arte: a legenda e as hashtags. Vale o cabeçalho ("LEGENDA", "### ✍️
 * Legenda", "**Texto da legenda:**") e também o rótulo com o texto na MESMA linha ("**Legenda:**
 * Você já pensou…"), que antes não encerrava — a legenda, as hashtags e o CRM entravam no último
 * card. Uma linha só de hashtags encerra do mesmo jeito.
 */
function encerraArte(linha) {
  const l = String(linha).trim();
  if (/^(?:#[\p{L}\p{N}_]+\s*){2,}$/u.test(l)) return 'hashtags';
  const n = semAcento(nucleoDaLinha(l));
  // O rótulo é a linha INTEIRA ("Legenda", "LEGENDA", "### ✍️ Legenda") ou vem com ":" e o texto
  // junto. "Legenda perfeita", texto corrido, não casa: depois do rótulo só pode vir ":" ou o fim.
  // (exemplos: "📝 Legenda completa", "LEGENDA (opcional):", "Legenda;")
  const m = /^((?:texto d[ae] |copy d[ae] |sugestao de )?legenda(?: d[oa] (?:post|instagram|feed|publicacao)| final| sugerida| completa| opcional)?|hashtags?)\s*(?:\([^)]*\))?\s*(?:[:;]|$)/.exec(n);
  if (!m) return false;
  return /^hashtag/.test(m[1]) ? 'hashtags' : 'legenda';
}

/** "Card 3 - Honestidade: texto", "**CARD 3:**", "### 🖼️ Card 3" → { n, inline }. */
// "Card 3", "Slide 3", "Tela 3", "Quadro 3"… e "Card Final (CTA)" — as palavras do vocabulário comum.
// "Imagem" sozinha (sem número) continua sendo instrução ("Imagem: foto da paciente"), não card.
const RE_CARD = new RegExp(`^(?:${PALAVRAS_DE_CARD})\\s*(?:0?(\\d{1,2})\\b|(${ORDINAIS_DE_CARD})\\b)([^:]*)(?::\\s*(.*))?$`, 'i');
function linhaDeCard(linha) {
  // O link sai ANTES: o ":" do "https:" era lido como o separador do rótulo, e o resto do link
  // virava texto ("**Card 2** — [referência](https://pin.it/…)").
  const m = RE_CARD.exec(nucleoDaLinha(semLinksNemInstrucao(semEscapeDeLink(linha))));
  if (!m) return null;
  return { n: m[1] ? Number(m[1]) : null, ordinal: m[2] || null, inline: (m[4] || '').trim() };
}

/** O conteúdo de "Texto da imagem: "…"" — sem aspas, sem itálico, sem o comentário entre parênteses. */
function textoDaImagem(linha) {
  const m = /texto da imagem\s*:\s*(.*)$/i.exec(semMarcacao(linha));
  if (!m) return null;
  return m[1]
    .replace(/\s*\([^)]*\)\s*$/, '')           // "(pergunta em caixa de pergunta, estilo Instagram)"
    .replace(/^["“'_\s]+|["”'_\s]+$/g, '')
    .trim();
}

/** Linha que é instrução para o designer, não texto da arte. */
function eInstrucao(linha) {
  const l = linha.trim();
  if (!l) return true;
  if (/^\*\*[^*]+\*\*:?$/.test(l)) return true;                  // linha inteira em negrito
  if (/https?:\/\/|drive\.google|1drv\.ms/i.test(l)) return true; // link
  const t = semMarcacao(l);
  if (/^\(.*\)$/.test(t)) return true;                             // observação entre parênteses
  if (/^\d{1,2}:\d{2}(\s*[-–]\s*\d{1,2}:\d{2})?$/.test(t)) return true; // minutagem
  if (/^(imagem|foto|v[ií]deo|orienta[çc][ãa]o|aviso|obs)\b[^:]{0,30}:/i.test(t)) return true; // "Imagem: …", "Orientação ao designer: …"
  if (/^[⚠🔴]/u.test(t)) return true;                             // aviso da copy
  // 29/09/2026: o que sobra de uma linha de instrução depois de
  // tirar o link — "— direção: apagar a tatuagem…", "ref", "Referência: …" — e a linha que começa
  // com o verbo da instrução ("Usar frame de AxD", "Colocar uma imagem do ultrassom").
  const semTraco = t.replace(/^[—–\-\s]+/, '');
  if (RE_ROTULO_DE_BRIEFING.test(semTraco)) return true;
  if (RE_VERBO_DE_INSTRUCAO.test(semTraco)) return true;
  if (!/[\p{L}\p{N}]/u.test(t)) return true;                       // só pontuação (":_")
  return false;
}

/** As linhas da seção cujo rótulo casa `re`, até o próximo cabeçalho de seção. */
function secao(descricao, re) {
  const linhas = String(descricao || '').split(/\r?\n/);
  const inicio = linhas.findIndex((l) => {
    const r = rotuloDaLinha(l);
    return r && re.test(r);
  });
  if (inicio === -1) return null;
  const corpo = [];
  for (const l of linhas.slice(inicio + 1)) {
    if (encerraArte(l)) break;
    const r = rotuloDeSecao(l);
    // Só cabeçalho de SEÇÃO encerra: uma pergunta em negrito do estático ("**Uma paixão?**")
    // é texto, não cabeçalho.
    if (r && (FORA_DA_ARTE.test(r) || /^texto/.test(r))) break;
    if (linhaDeCard(l)) break;
    corpo.push(l);
  }
  return corpo;
}

/**
 * O texto de uma peça única pelos rótulos do vocabulário comum (29/09/2026): "COPY:", "Headline
 * da arte:", "Texto para a arte", "Título", "Capa"… — com o texto na mesma linha ou nas de baixo,
 * até o próximo cabeçalho. Vem DEPOIS das regras que já existiam (TÍTULO DA CAPA, TEXTO): só pega
 * o que elas não pegavam. O rótulo precisa ser a linha inteira ou vir com ":" — "Texto da
 * legenda" não é "Texto".
 */
function textoDoRotulo(descricao, palavras) {
  const re = new RegExp(`^(?:${alternativas(palavras)})\\s*(?:\\([^)]*\\))?\\s*(?::\\s*(.*)|$)`, 'i');
  const linhas = String(descricao || '').split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    if (encerraArte(linhas[i])) return null; // depois da legenda nada é arte
    const m = re.exec(nucleoDaLinha(linhas[i]));
    if (!m) continue;
    const corpo = m[1] ? [m[1]] : [];
    for (const l of linhas.slice(i + 1)) {
      const t = l.trim();
      if (!t) { if (corpo.length) break; continue; }
      // Aqui a linha curta sem pontuação continua encerrando (rotuloDaLinha, a regra antiga):
      // é onde a copy deixa a instrução solta — "livre para criar", "Deixar bem orgânico".
      if (/^#/.test(t) || /^\*\*[^*]+:\*\*/.test(t) || rotuloDaLinha(t) || encerraArte(t) || linhaDeCard(t)) break;
      corpo.push(t);
    }
    const texto = corpo
      .filter((l) => !eInstrucao(l))
      .map((l) => semLinksNemInstrucao(semMarcacao(l)))
      .filter((l) => /[\p{L}\p{N}]/u.test(l))
      .join('\n')
      .replace(/^["“]+|["”]+$/g, '')
      .trim();
    if (texto) return texto;
  }
  return null;
}

/** Os "Texto da imagem:" antes da legenda — o marcador que várias copies usam. */
function textosDaImagem(linhas) {
  const achados = [];
  for (const l of linhas) {
    if (encerraArte(l)) break;
    const t = textoDaImagem(l);
    if (t) achados.push(t);
  }
  return achados;
}

/**
 * `{ texto, quadros }` da arte (Story 1.6, 24/09/2026). Cada copy escreve de um jeito — os
 * formatos abaixo são os das 12 demandas abertas dele naquele dia:
 *
 *  - carrossel com `**CARD N:**`, `### 🖼️ Card N` ou `Card N - Rótulo: texto`;
 *  - `Texto da imagem: "…"` marcando o que vai na peça (quando existe, SÓ ele entra);
 *  - estático com `TEXTO:` / `TEXTO IMAGEM:` (a pergunta em negrito ali É texto);
 *  - capa com `TÍTULO DA CAPA`.
 *
 * Tudo o mais — instrução em negrito, link, minutagem, "Imagem: …", "Orientação ao designer" —
 * é para o designer. Card só de instrução vira "" (o quadro existe; o texto não).
 */
/**
 * "Só texto" no card (01/10/2026, demanda da Dra. Quarta 86exmp005: "**CARD 2:** / **Só texto**").
 * A copy avisa que aquele card não leva foto; a tela monta o card sem imagem (e deixa trocar).
 */
const RE_SO_TEXTO = /^\(?\s*(s[óo]|somente|apenas)\s+(o\s+)?texto\b|\bsem\s+(foto|imagem)\b|\bcard\s+(s[óo]|somente|apenas)\s+(de\s+)?texto\b/i;
const pedeSoTexto = (linha) => RE_SO_TEXTO.test(semMarcacao(String(linha || '')).trim());

/**
 * A foto que a copy pede em cada card (21/10/2026, pedido dele: "Imagem de IA de pessoa X — deixa a
 * foto vaga para eu adicionar; já outra pede a foto da doutora/doutor — puxa da pasta do cliente").
 * É a linha de instrução logo abaixo do "CARD N:" (demandas da Dra. Quarta 17twexemp08 e 17twexemp09:
 * "**Foto da Dra. Quarta**", "**Imagem de IA de pessoa sorrindo**", "**Foto da Pessoa Exemplo Sete**").
 * O vermelho do ClickUp NÃO chega pela API (o markdown não leva cor) — vale a frase.
 *   - `cliente`: foto do(a) médico(a) → o app escolhe do acervo do cliente;
 *   - `fora`: IA, banco de imagem, outra pessoa → o card fica com a imagem-espaço "FOTO A DEFINIR".
 */
const RE_FOTO_DO_CLIENTE = /^(foto|imagem)\s+(d[ao]s?\s+)?(dra?\.?|doutora?|m[ée]dic[ao])(\s|\.|$)/i;
const RE_FOTO_DE_FORA = /^(imagem|foto|ilustra[çc][ãa]o)\b.*\b(de|por|com)\s+ia\b|^(imagem|foto)\s+(gerada|de\s+banco|do\s+banco)\b|\bbanco\s+de\s+imagens?\b|^(foto|imagem)\s+(d[ao]s?|de)\s+\S/i;
function pedidoDeFoto(linha) {
  const l = semMarcacao(String(linha || '')).replace(/[:.]\s*$/, '').trim();
  if (!l || l.length > 120) return null;
  if (RE_FOTO_DO_CLIENTE.test(l)) return { tipo: 'cliente', texto: l };
  if (RE_FOTO_DE_FORA.test(l)) return { tipo: 'fora', texto: l };
  return null;
}

function textoDaArte(descricao, tipo) {
  // O padrão universal de briefing (06/12/2026): com "BRIEFING BIEL v1" na 1ª linha, lê pelos
  // rótulos e não adivinha nada; sem ele, as heurísticas de sempre (as copies antigas).
  const padrao = require('./briefing-padrao.js');
  if (padrao.ehPadrao(descricao)) return padrao.paraArte(descricao, tipo);
  const linhas = String(descricao || '').split(/\r?\n/);

  if (tipo === 'carrossel') {
    const quadros = [];
    let atual = null;
    for (const l of linhas) {
      const card = linhaDeCard(l);
      if (card) {
        // O texto na MESMA linha do rótulo passa pelo mesmo filtro das outras linhas: antes entrava
        // cru, e "**Card 1:** [foto.JPG](https://drive…)" ou "**Card 3:** (apenas texto)" iam para
        // a arte (29/09/2026).
        atual = { linhas: [], imagem: [], foto: null, anterior: '', soTexto: !!(card.inline && pedeSoTexto(card.inline)), fotoPedida: card.inline ? pedidoDeFoto(card.inline) : null };
        quadros.push(atual);
        // A foto do card na PRÓPRIA linha do rótulo ("**Card 1:** [IMG_0001.JPG](drive…)"), lida da
        // linha crua — o rótulo já vem sem o link. Vídeo (pela palavra ou pela extensão) não é foto.
        const naLinha = /drive\.google\.com\/file\/d\/([-\w]{20,})/.exec(semEscapeDeLink(l));
        if (naLinha && !/v[íi]deo|\.(mp4|mov|m4v|avi)\b/i.test(l)) atual.foto = naLinha[1];
        if (card.inline) {
          // o texto do rótulo conta como a linha anterior: "Card 3: o vídeo do resultado" + o link embaixo = vídeo
          atual.anterior = semMarcacao(card.inline);
          const t = textoDaImagem(card.inline);
          const limpo = semLinksNemInstrucao(semMarcacao(card.inline));
          if (t) atual.imagem.push(t);
          else if (limpo && !eInstrucao(limpo)) atual.linhas.push(limpo);
        }
        continue;
      }
      // A legenda encerra tudo. As hashtags só fecham o card: há copy com a lista de slides DEPOIS
      // delas (coberto por teste).
      const fim = encerraArte(l);
      if (fim === 'legenda') break;
      const r = rotuloDeSecao(l);
      if (fim === 'hashtags' || (r && FORA_DA_ARTE.test(r))) {
        atual = null;
        continue;
      }
      if (!atual) continue;
      // A foto do card: link de ARQUIVO do Drive rotulado como imagem/foto (na própria linha ou
      // na anterior). Link junto de "vídeo" nunca é foto — é material para tirar quadro.
      const arquivo = /drive\.google\.com\/file\/d\/([-\w]{20,})/.exec(semEscapeDeLink(l));
      if (arquivo && !atual.foto) {
        const contexto = `${atual.anterior} ${l.replace(/\(https?:[^)]*\)|\[https?:[^\]]*\]/g, '')}`;
        // 22/10/2026 (tarefa 17twexempra, Dr. Iota Lambda — "só veio a primeira foto… está acontecendo
        // com frequência"): o link SOZINHO na linha, logo abaixo do "Card N: texto", também é a foto do card.
        // Antes só valia com "foto"/"imagem" escrito perto, e os 5 links viravam nada (só o 1º, como foto geral).
        const sozinho = !semLinksNemInstrucao(semMarcacao(l)).replace(/[\s:.\-–—•*_()[\]]+/g, '');
        if ((sozinho || /imagem|foto/i.test(contexto)) && !/v[íi]deo|\.(mp4|mov|m4v|avi)\b/i.test(contexto)) atual.foto = arquivo[1];
      }
      if (l.trim()) atual.anterior = semMarcacao(l);
      if (!atual.fotoPedida && l.trim()) atual.fotoPedida = pedidoDeFoto(l);
      if (pedeSoTexto(l)) { atual.soTexto = true; continue; }
      const t = textoDaImagem(l);
      if (t) atual.imagem.push(t);
      else if (!eInstrucao(l)) {
        const limpo = semLinksNemInstrucao(semMarcacao(l));
        if (limpo && /[\p{L}\p{N}]/u.test(limpo)) atual.linhas.push(limpo);
      }
    }
    const textos = quadros.map((q) => (q.imagem.length ? q.imagem : q.linhas).filter(Boolean).join('\n'));
    return {
      texto: textos.find(Boolean) || null,
      quadros: textos.length ? textos : null,
      fotos: textos.length ? quadros.map((q) => q.foto) : null,
      soTexto: textos.length ? quadros.map((q) => q.soTexto) : null,
      fotoPedida: textos.length ? quadros.map((q) => q.fotoPedida || null) : null,
    };
  }

  if (tipo === 'estatico') {
    const corpo = secao(descricao, /^texto( da)?( imagem)?$/);
    if (corpo) {
      const texto = corpo
        // "Imagem: foto da doutora" e afins são para o designer (a pergunta em negrito continua texto)
        .filter((l) => l.trim() && !/https?:\/\/|drive\.google/i.test(l) && !/^\(.*\)$/.test(semMarcacao(l)) && !/^(imagem|foto|v[ií]deo|orienta[çc][ãa]o|aviso|obs)\b[^:]{0,30}:/i.test(semMarcacao(l)))
        .map(semMarcacao)
        .join('\n');
      if (texto) return { texto, quadros: null };
    }
  }

  // "Imagem" fica de fora: aqui ela é instrução ("Imagem: foto da paciente"), não o texto.
  const PECA_UNICA = VOCAB.pecaUnica.palavras.filter((p) => !/^imagem$/i.test(p));
  const texto = (tipo === 'capa' || !tipo ? tituloDaCapa(descricao) : null)
    || textosDaImagem(linhas).join('\n')
    || tituloDaCapa(descricao)
    || textoDoRotulo(descricao, tipo === 'capa' ? ['capa', ...PECA_UNICA] : [...PECA_UNICA, 'copy da imagem', 'texto do post']);
  return { texto: texto || null, quadros: null };
}

/** Links de material e referência, que a copy põe no direcionamento. */
function linksDoBriefing(descricao) {
  const achar = (rotulo) => {
    const re = new RegExp(`${rotulo}:?\\*{0,2}\\s*\\[?([^\\]\\s)]+)`, 'i');
    const m = re.exec(descricao || '');
    if (!m) return null;
    const url = m[1].replace(/\\/g, '');
    return /^https?:/.test(url) ? url : null;
  };
  return { material: achar('MATERIAL'), referencia: achar('REFER[ÊE]NCIA') };
}

/**
 * TODOS os links da descrição, com rótulo pela origem (29/09/2026). Pedido dele: "quando tem o
 * link do material na descrição é para estar acessível para visualizar". Até aqui só MATERIAL e
 * REFERÊNCIA saíam, e o material aparecia num recado que o próximo aviso apagava. A regra de
 * achar URL e de nomear pela origem é a do plugin do Figma (parser.ts RE_URL, ui.ts nomearLink),
 * para os dois mostrarem o mesmo botão para o mesmo link.
 *
 * O markdown do ClickUp repete o link ([url](url)) e escapa o _ (drive\_link): sai um só, limpo.
 * `papel` diz se a linha era a do MATERIAL ou da REFERÊNCIA.
 */
const RE_URL = /\bhttps?:\/\/[^\s<>"')\]]+/gi;
function tipoDoLink(url) {
  if (/drive\.google\.com\/drive\/(u\/\d+\/)?folders\//.test(url)) return { tipo: 'pasta', rotulo: '📁 Pasta do Drive' };
  if (/drive\.google\.com\/(file\/d|open\?id=)/.test(url)) return { tipo: 'arquivo', rotulo: '🖼 Arquivo do Drive' };
  if (/docs\.google\.com\//.test(url)) return { tipo: 'documento', rotulo: '📄 Documento do Google' };
  if (/figma\.com\//.test(url)) return { tipo: 'figma', rotulo: '🎨 Figma' };
  if (/instagram\.com\//.test(url)) return { tipo: 'instagram', rotulo: '📷 Instagram' };
  let dominio = '';
  try { dominio = new URL(url).hostname.replace(/^www\./, ''); } catch { /* fica sem */ }
  return { tipo: 'outro', rotulo: `🔗 ${dominio || 'link'}` };
}
function linksDaDescricao(descricao) {
  const vistos = new Set();
  const lista = [];
  for (const linha of String(descricao || '').split('\n')) {
    const papel = /MATERIAL/i.test(linha) ? 'material' : /REFER[ÊE]NCIA/i.test(linha) ? 'referencia' : null;
    for (const cru of linha.replace(/\\_/g, '_').match(RE_URL) || []) {
      const url = cru.replace(/[.,;:*]+$/, '');
      if (vistos.has(url)) continue;
      vistos.add(url);
      lista.push({ url, papel, ...tipoDoLink(url) });
    }
  }
  return lista;
}

/**
 * Os comentários da tarefa, do mais recente ao mais antigo (29/09/2026). É onde a copy pede a refação ("troca a foto do card
 * 3") e cola foto nova do cliente — e o Biel não lia. A leitura é a do plugin (clickup.ts
 * `comentarios`): URL solta no texto e, à parte, a dos ANEXOS, que no comment_text vêm só com o
 * nome do arquivo. Cada link com o mesmo rótulo dos links da descrição.
 */
function lerComentarios(resposta) {
  return (resposta?.comments || [])
    .map((c) => {
      const texto = String(c.comment_text || '').trim();
      const vistos = new Set();
      const links = [];
      for (const cru of texto.match(RE_URL) || []) {
        const url = cru.replace(/[.,;:*]+$/, '');
        if (!vistos.has(url)) { vistos.add(url); links.push({ url, ...tipoDoLink(url) }); }
      }
      for (const b of c.comment || []) {
        const url = b.attachment?.url || b.image?.url;
        if (!url || vistos.has(url)) continue;
        vistos.add(url);
        links.push({ url, tipo: 'anexo', rotulo: `📎 ${b.attachment?.title || 'anexo'}` });
      }
      return { id: String(c.id), autor: c.user?.username || 'alguém', quando: Number(c.date) || 0, texto, links, resolvido: !!c.resolved };
    })
    .sort((a, b) => b.quando - a.quando);
}
/** Só o nome da tarefa (o do frame no plugin) — para nomear o PNG no Drive. */
async function nomeDaTarefa(id) {
  return (await pedir(`/task/${idDaTarefa(id)}`)).name || null;
}
/**
 * A tarefa crua, num GET só (Story 9.4a, 20/10/2026): o envio do lote lê dela o nome (o do arquivo no
 * Drive) e a copy (quem avisar). `nomeDaTarefa` e `fecharCiclo` fariam dois GETs da mesma tarefa — e vinte
 * demandas passam do limite de 100 pedidos por minuto. Os dois continuam como estão, para o estúdio.
 */
async function lerTarefa(id) {
  return pedir(`/task/${idDaTarefa(id)}`);
}
async function comentariosDaTarefa(id) {
  return lerComentarios(await pedir(`/task/${idDaTarefa(id)}/comment`));
}

/** A REFERÊNCIA quando vem em texto ("seguir o padrão visual já aprovado…"), não em link. */
function referenciaEmTexto(descricao) {
  const m = /REFER[ÊE]NCIA:?\*{0,2}\s*([^\n]+)/i.exec(descricao || '');
  if (!m) return null;
  const texto = m[1].replace(/\*+/g, '').trim();
  return texto && !/^\[?https?:/i.test(texto) ? texto.slice(0, 300) : null;
}

/** Data de postagem do nome da tarefa: "21/09 (Segunda) Edição de Capa | …". */
function dataDoNome(nome, hoje = new Date()) {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(nome || '');
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  // Sem ano no nome: a distância decide, como em prazo.js do plugin — dezembro
  // olhando para janeiro é o ano que vem.
  let ano = hoje.getFullYear();
  const distancia = mes - (hoje.getMonth() + 1);
  if (distancia < -6) ano += 1;
  else if (distancia > 6) ano -= 1;

  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Cliente do nome da tarefa: o que vem depois da última barra vertical. */
function clienteDoNome(nome) {
  const partes = String(nome || '').split('|');
  return partes.length > 1 ? partes[partes.length - 1].trim() : null;
}

/** A demanda, pronta para virar capa. */
// `comentarios: false` (Story 9.1a, 20/10/2026): o lote lê só a tarefa — 1 pedido por demanda, não 2,
// para 20 demandas caberem folgadas no limite do ClickUp (100 pedidos/min).
async function lerDemanda(entrada, { comentarios = true } = {}) {
  // a demanda do app-design (Story 10.5): `ad:<espaço>:<id>` é lida da pasta do espaço, não do ClickUp
  const design = require('./demandas-do-design.js');
  if (design.ehDoDesign(entrada)) return design.lerDemanda(entrada);
  const id = idDaTarefa(entrada);
  const t = await pedir(`/task/${id}?include_markdown_description=true`);
  const descricao = t.markdown_description || t.description || '';

  const arte = textoDaArte(descricao, tipoDoNome(t.name));
  // no padrão de briefing, o TIPO: do briefing vale mais que o adivinhado pelo nome da tarefa
  const tipo = arte.briefing ? arte.tipo : tipoDoNome(t.name);
  return {
    id: t.id,
    nome: t.name,
    url: t.url,
    status: t.status?.status || '',
    cliente: clienteDoNome(t.name),
    dataPostagem: dataDoNome(t.name),
    tipo,
    // O texto da arte do TIPO da peça (Story 1.6): capa pelo TÍTULO DA CAPA, estático por TEXTO,
    // carrossel pelo primeiro CARD — e os quadros inteiros em `quadros`.
    titulo: arte.marcado || arte.texto,
    quadros: arte.quadros,
    fotosDosQuadros: arte.fotos || null,
    // os cards em que a copy pede "só texto" (01/10/2026)
    quadrosSoTexto: arte.soTexto || null,
    // o que cada card pede de foto (21/10/2026): `{ tipo: 'cliente'|'fora', texto }` ou null
    quadrosFotoPedida: arte.fotoPedida || null,
    copy: lerCopy(t),
    links: linksDoBriefing(descricao),
    // todos os links, com rótulo, e a referência em texto — a tela mostra fixo, não em recado
    todosOsLinks: linksDaDescricao(descricao),
    // os comentários (refação, foto nova): sem eles a tarefa abre mesmo assim
    comentarios: comentarios ? await comentariosDaTarefa(t.id).catch(() => null) : null,
    // quando a tarefa mudou pela última vez (só leitura): a 9.3 usa para "a copy mudou — refazer?"
    atualizadaEm: t.date_updated ? new Date(Number(t.date_updated)).toISOString() : null,
    referencia: referenciaEmTexto(descricao),
    // A foto que a copy já escolheu: link de arquivo do Drive no briefing, ou um
    // anexo de imagem na tarefa. Anexo é o caso raro; o comum é o link.
    // as duas fotos, quando a copy pede metade esquerda e metade direita (29/09/2026)
    ladoALado: fotosLadoALado(descricao),
    // "usar as fotos dessa pasta" (30/09/2026): a tela sorteia uma por card
    fotosDaPasta: arte.briefing ? (arte.pasta ? { ...arte.pasta, linha: 'FOTO: pasta (briefing)' } : null) : pastaDeFotosDaCopy(descricao),
    foto:
      (arte.briefing
        ? (arte.fotoDaCapa ? { fileId: arte.fotoDaCapa, url: `https://drive.google.com/file/d/${arte.fotoDaCapa}/view`, de: 'FOTO: do briefing' } : null)
        : fotoDoBriefing(descricao)) ||
      (() => {
        const img = (t.attachments || []).find((a) =>
          /^(png|jpe?g|webp|heic)$/i.test(a.extension || ''),
        );
        return img ? { anexo: img.url, nome: img.title, de: 'anexo da tarefa' } : null;
      })(),
    responsaveis: (t.assignees || []).map((a) => a.username),
  };
}

/** Quem sou eu no ClickUp — o id que o filtro de "minhas tarefas" precisa. */
let euCache = null;
async function euMesmo() {
  if (euCache) return euCache;
  const r = await pedir('/user');
  euCache = { id: String(r.user.id), nome: r.user.username };
  return euCache;
}

/**
 * Demandas de CAPA abertas.
 *
 * `minhas` filtra pelas atribuídas a mim, que é o padrão do plugin do Figma:
 * na Agenda de Postagem inteira há centenas de tarefas, e a pergunta do dia é
 * "o que é MEU", não "o que existe".
 *
 * O filtro de capa é pelo nome, porque é como o time marca esse tipo de peça —
 * "Capa Reels", "Edição de Capa", "Reels + Capa".
 */
async function capasAbertas({ lista = '900000000002', minhas = true, statuses } = {}) {
  const p = new URLSearchParams({ subtasks: 'true', include_closed: 'false' });
  for (const s of statuses || ['a fazer', 'em andamento']) p.append('statuses[]', s);

  let eu = null;
  if (minhas) {
    eu = await euMesmo();
    p.append('assignees[]', eu.id);
  }

  const r = await pedir(`/list/${lista}/task?${p}`);
  const capas = (r.tasks || [])
    .filter((t) => /capa/i.test(t.name))
    .map((t) => ({
      id: t.id,
      nome: t.name,
      status: t.status?.status || '',
      cliente: clienteDoNome(t.name),
      dataPostagem: dataDoNome(t.name),
      // O título já vem: assim a tela mostra a frase antes de abrir a demanda.
      titulo: tituloDaCapa(t.markdown_description || t.description || ''),
      responsaveis: (t.assignees || []).map((a) => a.username),
      url: t.url,
    }))
    .sort((a, b) => String(a.dataPostagem || '9').localeCompare(String(b.dataPostagem || '9')));

  return { capas, eu, minhas };
}

/**
 * Todas as demandas dele, não só as capas (Story 1.5, pedido dele em 24/09/2026: "pode colocar
 * todas as minhas").
 */
// As listas do ClickUp pertencem a quem usa o app. Sem configuração explícita, a integração
// permanece inativa (veja o GUIA-DA-IA.md).
const LISTAS_DO_DESIGNER = process.env.GERADOR_CLICKUP_LISTAS ? JSON.parse(process.env.GERADOR_CLICKUP_LISTAS) : {};
// Planos de Ação não segue o padrão "DD/MM (Dia) Tipo | Cliente": a data é o due_date.
const LISTA_DATA_NO_PRAZO = process.env.GERADOR_CLICKUP_LISTA_PRAZO || '900000000005';
// 🔴 `include_closed:false` não basta: "edição concluída", "enviado"… não são `closed` no ClickUp.
const STATUS_ABERTOS = ['a ser feito', 'a fazer', 'em andamento', 'alteração', 'edição'];
// Abertos, mas esperando outra pessoa: aparecem, marcados, e não entram como trabalho dele.
const STATUS_BLOQUEADOS = ['aguardando material', 'revisão', 'testar'];

/**
 * O tipo da peça pelo nome da tarefa. "Estático - Caixinha de Pergunta" é estático;
 * "Carrossel 4 cards — Fornada" é carrossel; "Reels + Capa" é capa (é a capa que o
 * designer faz — o vídeo é do editor).
 */
function tipoDoNome(nome) {
  const antes = String(nome || '').split('|')[0].toLowerCase();
  if (/carross/.test(antes)) return 'carrossel';
  if (/capa/.test(antes)) return 'capa';
  if (/est[áa]tico/.test(antes)) return 'estatico';
  if (/stor(y|ies)/.test(antes)) return 'story';
  if (/reels?/.test(antes)) return 'reels';
  return 'outro';
}

/** Uma tarefa do ClickUp como demanda do painel. `null` quando o status não é trabalho aberto. */
function demandaDaTarefa(t, listaId) {
  const status = String(t.status?.status || '').toLowerCase();
  const bloqueada = STATUS_BLOQUEADOS.includes(status);
  if (!bloqueada && !STATUS_ABERTOS.includes(status)) return null;
  const tempo = require('./tempo.js');
  return {
    id: t.id,
    nome: t.name,
    status,
    bloqueada,
    lista: LISTAS_DO_DESIGNER[listaId] || listaId,
    tipo: tipoDoNome(t.name),
    cliente: clienteDoNome(t.name),
    dataPostagem: listaId === LISTA_DATA_NO_PRAZO ? tempo.diaDoInstante(t.due_date) : dataDoNome(t.name),
    titulo: textoDaArte(t.markdown_description || t.description || '', tipoDoNome(t.name)).texto,
    url: t.url,
  };
}

/**
 * Cache das demandas (25/09/2026). Ele reclamou que "sempre quando eu aperto em alguma coisa, ele
 * demora": o painel recarrega depois de duplicar, salvar, trocar de cliente — e cada recarga
 * buscava as 5 listas de novo, uma depois da outra (5,3 s medidos pelo cronômetro). Agora as
 * listas vão juntas, pedidos simultâneos dividem a mesma busca, e o resultado vale 3 minutos;
 * o botão "atualizar" do painel passa `forcar`, e qualquer escrita no ClickUp limpa o cache.
 */
const DEMANDAS_VALEM_MS = 3 * 60 * 1000;
let demandasGuardadas = null;
function esquecerDemandas() {
  demandasGuardadas = null;
}

async function minhasDemandas({ listas = Object.keys(LISTAS_DO_DESIGNER), forcar = false } = {}) {
  const chave = listas.join(',');
  const g = demandasGuardadas;
  if (!forcar && g && g.chave === chave && Date.now() - g.quando < DEMANDAS_VALEM_MS) return g.promessa;
  const promessa = buscarMinhasDemandas(listas);
  demandasGuardadas = { chave, quando: Date.now(), promessa };
  // Falhou (sem rede, token recusado)? Não guarda o erro: o próximo clique tenta de novo.
  promessa.catch(() => {
    if (demandasGuardadas?.promessa === promessa) demandasGuardadas = null;
  });
  return promessa;
}

async function buscarMinhasDemandas(listas) {
  if (!listas.length) return { demandas: [], eu: null };
  const eu = await euMesmo();
  const porLista = await Promise.all(listas.map(async (lista) => {
    const daLista = [];
    for (let pagina = 0; pagina < 10; pagina++) {
      const p = new URLSearchParams({
        subtasks: 'true',
        include_closed: 'false',
        include_markdown_description: 'true',
        page: String(pagina),
      });
      p.append('assignees[]', eu.id);
      const r = await pedir(`/list/${lista}/task?${p}`);
      for (const t of r.tasks || []) {
        const d = demandaDaTarefa(t, lista);
        if (d) daLista.push(d);
      }
      if ((r.tasks || []).length < 100) break;
    }
    return daLista;
  }));
  const todas = porLista.flat();
  // Por data de postagem; sem data, no fim.
  todas.sort((a, b) => String(a.dataPostagem || '9').localeCompare(String(b.dataPostagem || '9')));
  return { demandas: todas, eu };
}

/**
 * Sem rede ou token recusado: uma frase, não o erro cru do fetch (Story 9.1a, na CLI). Mora no núcleo
 * desde a 9.2a: o canal `lote-iniciar` recusa com a MESMA frase que `demandas` e `lote preparar`.
 */
function fraseDaFalhaDoClickUp(e) {
  if (/recusado|401/.test(e.message)) return 'o ClickUp recusou o token — confira a chave em ⚙ Ajustes';
  if (/falta a chave/.test(e.message)) return e.message;
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network/i.test(e.message)) return 'sem conexão com o ClickUp — confira a internet e tente de novo';
  return `não consegui ler as demandas no ClickUp (${e.message})`;
}

module.exports = { token,
  pedidoDeFoto,
  fraseDaFalhaDoClickUp,
  STATUS_BLOQUEADOS,
  LISTAS_DO_DESIGNER,
  tipoDoNome,
  textoDaArte,
  demandaDaTarefa,
  minhasDemandas,
  ligado,
  esquecerDemandas,
  STATUS_APOS_ENVIO,
  euMesmo,
  lerCopy,
  comentar,
  mudarStatus,
  trocarResponsavel,
  fecharCiclo,
  textoDoCiclo,
  idDaTarefa,
  tituloDaCapa,
  linksDoBriefing,
  linksDaDescricao,
  lerComentarios,
  nomeDaTarefa,
  lerTarefa,
  comentariosDaTarefa,
  referenciaEmTexto,
  fotoDoBriefing,
  fotosLadoALado,
  pastaDeFotosDaCopy,
  dataDoNome,
  clienteDoNome,
  lerDemanda,
  capasAbertas,
  tipoDoLink,
};
