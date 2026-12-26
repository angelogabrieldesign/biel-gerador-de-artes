'use strict';

/**
 * Entrega da arte no Drive, na estrutura que o time já usa.
 *
 * O caminho, com um cliente inventado:
 *   Dr Exemplo / 05 - Criativos — Dr Exemplo / Conteúdo Feed / 2026 / 09. Setembro / 2026-09-13
 *
 * Três regras que vêm de erro conhecido, não de preferência:
 *
 * 1. NUNCA criar pasta de cliente, "05 - Criativos" ou "Conteúdo Feed". Se faltarem, a
 *    estrutura daquele cliente é diferente e criar às cegas esconde a arte numa pasta
 *    nova que ninguém abre. Falha alto e diz onde parou.
 *
 * 2. A busca do Drive (`name contains`) NÃO é confiável: em 13/09/2026, procurar por
 *    "Pessoa A" devolveu só "Dra. Segunda" e não "Dr Exemplo", que existe. Por isso
 *    aqui se lista a pasta e o casamento é feito localmente.
 *
 * 3. Cliente é casado exigindo o PRENOME — mesma regra do plugin do Figma. "Dr Exemplo"
 *    e "Dra. Segunda" dividem o sobrenome e são duas pessoas; mandar a arte de
 *    um para a pasta do outro é o pior erro possível aqui, porque é silencioso.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const GWS = path.join(os.homedir(), '.cargo/bin/gws');
/** A pasta (ou o Drive compartilhado) onde ficam as pastas dos clientes: cada pessoa diz a sua em "Editar espaços". */
function raizDosClientes() {
  const pasta = require('./espacos.js').porSlug('principal')?.drive?.pasta;
  if (!pasta) throw new Error('falta dizer em que pasta do Drive ficam os seus clientes: no alto do painel, clique no espaço → "Editar espaços" → cole o link da pasta.');
  return pasta;
}

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

/**
 * Quem fala com o Drive (Epic 005, 26/09/2026): com o login Google do próprio app feito neste
 * computador, o nosso drive-api (igual no Mac e no PC — o PC não tem o `gws`); sem ele, no Mac,
 * o `gws` de sempre. Os dois recebem os mesmos argumentos: o resto deste arquivo não mudou.
 */
/**
 * A conta Google de cada chamada (26/10/2026, Google por espaço): a FIXA de `daConta(espaço)` — o envio e
 * as demandas do Design dizem de qual espaço são —, senão a PADRÃO, o espaço aberto na tela (o main
 * avisa a cada carga do painel; a CLI fica no espaço principal). Todas as funções daqui são síncronas: a conta
 * fixada numa chamada não vaza para outra.
 */
let contaPadrao = 'principal';
let contaFixa = null;
function usarContaPadrao(espaco) {
  contaPadrao = require('./google.js').contaDoEspaco(espaco);
}

function executarDrive(args, opcoes = {}) {
  const google = require('./google.js');
  const conta = contaFixa || contaPadrao;
  if (google.conectado(conta)) {
    // No app, o próprio Electron roda em modo Node; na CLI, o node de quem chamou.
    return execFileSync(process.execPath, [path.join(__dirname, 'nativo', 'drive-api.js'), ...args], {
      ...opcoes, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', GERADOR_GOOGLE_CONTA: conta },
    });
  }
  // 🔴 o gws é a conta do espaço principal: o espaço pessoal sem login para aqui, em vez de usar a conta errada
  if (conta !== 'principal') {
    let nome = conta;
    try { nome = require('./espacos.js').porSlug(conta)?.nome || conta; } catch { /* fica o slug */ }
    throw new Error(`o espaço "${nome}" não está conectado ao Google neste computador — Editar espaços → ${nome} → Conectar o Google`);
  }
  if (process.platform === 'darwin' && fs.existsSync(GWS)) return execFileSync(GWS, args, opcoes);
  throw new Error('o Google Drive não está conectado neste computador — Ajustes → Google Drive → Conectar');
}

function gws(args) {
  // Tempo limite (08/10/2026, QA): com a rede travada a chamada esperava para sempre e o app
  // congelava no meio do envio, sem aviso. Dois minutos cobrem o upload de um carrossel inteiro.
  const saida = executarDrive(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
  // A primeira linha pode ser "Using keyring backend: keyring" — o JSON começa depois.
  const inicio = saida.indexOf('{');
  if (inicio === -1) throw new Error(`resposta sem JSON: ${saida.slice(0, 120)}`);
  return JSON.parse(saida.slice(inicio));
}

function norm(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Tira títulos para comparar só o nome. */
function soNome(s) {
  return norm(s)
    // "Drs." também: sem ele, o título coletivo teria "drs" como prenome e não casaria
    // com o nome da clínica.
    .replace(/\b(dr|dra|drs|doutor|doutora)\b\.?/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Duas grafias são a mesma pessoa? Exige o prenome do nome mais completo.
 * É a regra que separa "Dr Exemplo" de "Dra. Segunda".
 */
function mesmaPessoa(a, b) {
  const ta = soNome(a).split(' ').filter((t) => t.length > 2);
  const tb = soNome(b).split(' ').filter((t) => t.length > 2);
  if (!ta.length || !tb.length) return false;

  const [curto, longo] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const contido = curto.every((t) => longo.some((o) => o === t || o.startsWith(t) || t.startsWith(o)));
  if (!contido) return false;

  const prenome = longo[0];
  return curto.some((t) => t === prenome || t.startsWith(prenome) || prenome.startsWith(t));
}

function listarPasta(pastaId, { campos } = {}) {
  // 🔴 Todas as páginas (08/10/2026, QA): só a primeira (200 itens) era lida. Pasta maior — a raiz
  // dos clientes, a pasta de fotos de um cliente antigo — dava "não achei a pasta", e o arquivo
  // que já existia podia não ser achado, virando um duplicado em vez de ser substituído.
  const todos = [];
  let pagina = null;
  for (let volta = 0; volta < 50; volta++) {
    const r = gws([
      'drive', 'files', 'list',
      '--params', JSON.stringify({
        q: `'${pastaId}' in parents and trashed=false`,
        // O chamador pode pedir mais campos (tamanho, medidas de vídeo): o Drive
        // devolve largura, altura e duração sem baixar o arquivo, e é com isso que
        // se avisa que o vídeo tem menos pixel que a capa antes de baixar 30 MB.
        fields: `nextPageToken,${campos || 'files(id,name,mimeType)'}`,
        pageSize: 200,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        ...(pagina ? { pageToken: pagina } : {}),
      }),
    ]);
    todos.push(...(r.files || []));
    pagina = r.nextPageToken;
    if (!pagina) break;
  }
  return todos;
}

function criarPasta(nome, paiId) {
  const r = gws([
    'drive', 'files', 'create',
    '--json', JSON.stringify({
      name: nome,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [paiId],
    }),
    '--params', JSON.stringify({ supportsAllDrives: true, fields: 'id,name' }),
  ]);
  return r;
}

/** A pasta do cliente, casada pelo nome com a regra do prenome. */
function acharPastaCliente(nomeCliente) {
  const pastas = listarPasta(raizDosClientes()).filter(
    (f) => f.mimeType === 'application/vnd.google-apps.folder',
  );

  const candidatas = pastas.filter((f) => mesmaPessoa(f.name, nomeCliente));

  if (!candidatas.length) {
    throw new Error(
      `não achei a pasta de "${nomeCliente}" no Drive. ` +
        `Confira o nome: as pastas usam "Dr Fulano", sem ponto depois do Dr.`,
    );
  }
  if (candidatas.length > 1) {
    // Escolher no escuro aqui manda a arte para o cliente errado.
    throw new Error(
      `"${nomeCliente}" casa com mais de uma pasta: ${candidatas.map((c) => c.name).join(' · ')}. ` +
        `Use o nome completo.`,
    );
  }
  return candidatas[0];
}

/** Acha uma subpasta por predicado; cria se permitido e não existir. */
function subpasta(paiId, predicado, { criarComo = null, oQueEra } = {}) {
  const filhas = listarPasta(paiId).filter(
    (f) => f.mimeType === 'application/vnd.google-apps.folder',
  );
  const achadas = filhas.filter(predicado);

  if (achadas.length === 1) return achadas[0];

  if (achadas.length > 1) {
    // "04. Abril" e "04. Abril 2" existem na mesma pasta. Preferir o nome mais
    // curto, que é o original — a duplicata sempre ganha sufixo.
    return achadas.sort((a, b) => a.name.length - b.name.length)[0];
  }

  if (!criarComo) {
    throw new Error(
      `não achei "${oQueEra}" dentro da pasta. A estrutura deste cliente é diferente do padrão — ` +
        `criar aqui esconderia a arte numa pasta nova. Confira no Drive.`,
    );
  }
  return criarPasta(criarComo, paiId);
}

/**
 * Caminho completo até a pasta do dia, criando só o que pode ser criado.
 *
 * Ano, mês e dia são criados quando faltam — são pastas de calendário, e o próprio time
 * as cria assim. Cliente, "05 - Criativos" e "Conteúdo Feed" nunca.
 */
function resolverDestino(nomeCliente, dataIso) {
  const [ano, mes, dia] = dataIso.split('-');
  const nomeMes = `${mes}. ${MESES[Number(mes) - 1]}`;

  const cliente = acharPastaCliente(nomeCliente);

  const criativos = subpasta(cliente.id, (f) => /^05\s*[-–—]/.test(f.name.trim()), {
    oQueEra: '05 - Criativos',
  });

  const feed = subpasta(criativos.id, (f) => norm(f.name).includes('conteudo feed'), {
    oQueEra: 'Conteúdo Feed',
  });

  const pastaAno = subpasta(feed.id, (f) => f.name.trim().startsWith(ano), {
    criarComo: ano,
    oQueEra: ano,
  });

  const pastaMes = subpasta(pastaAno.id, (f) => f.name.trim().startsWith(`${mes}.`), {
    criarComo: nomeMes,
    oQueEra: nomeMes,
  });

  const pastaDia = subpasta(pastaMes.id, (f) => f.name.trim() === dataIso, {
    criarComo: dataIso,
    oQueEra: dataIso,
  });

  return {
    pasta: pastaDia,
    caminho: `${cliente.name} / ${criativos.name} / ${feed.name} / ${pastaAno.name} / ${pastaMes.name} / ${pastaDia.name}`,
  };
}

/**
 * O nome da pasta do post nos espaços fora do espaço principal (Story 10.4): "<data> <título>", igual ao
 * `nomeDePasta` do app loja (sem emoji, sem caractere que o Drive/Windows recusa, até 70 letras).
 */
function nomeDaPastaDoPost(dataIso, titulo) {
  const t = String(titulo || '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);
  return `${dataIso} ${t || 'arte'}`.trim();
}

/**
 * O destino num espaço fora do espaço principal (Story 10.4): dentro da pasta configurada no espaço, a subpasta que
 * já tem "posts" no nome (a convenção do loja: "<n>. Posts") — ou a própria pasta, se o link já
 * for o da "Posts". Ali, a pasta do post é achada ou criada. A pasta configurada e a "Posts" nunca são
 * criadas: se faltarem, a arte iria para um lugar que ninguém abre.
 */
/**
 * A pasta "Posts" do espaço (a filha com "posts" no nome; a de nome mais curto). 🔴 Sem ela, AVISA e nada
 * sobe (24/10/2026, plano consolidado dos apps): quem cria é o app de Design, e é nela que o calendário
 * do Design e o do 3D procuram a arte — na raiz, a arte ficava onde ninguém olha.
 */
function pastaDosPosts(filhas, nomeDoEspaco = '') {
  const posts = filhas.filter((f) => f.mimeType === 'application/vnd.google-apps.folder' && /posts/i.test(f.name)).sort((a, b) => a.name.length - b.name.length)[0];
  if (!posts) throw new Error(`o Drive não tem a pasta "Posts" dentro da pasta do espaço${nomeDoEspaco ? ` "${nomeDoEspaco}"` : ''} — quem cria é o app de Design (é nela que o calendário procura a arte). Crie a "Posts" e envie de novo. Nada foi enviado.`);
  return posts;
}

function resolverDestinoDoEspaco(pastaRaiz, dataIso, titulo, nomeDoEspaco = '') {
  const posts = pastaDosPosts(listarPasta(pastaRaiz), nomeDoEspaco);
  const nome = nomeDaPastaDoPost(dataIso, titulo);
  const pasta = subpasta(posts.id, (f) => f.name.trim() === nome, { criarComo: nome, oQueEra: nome });
  return { pasta, caminho: `${posts.name} / ${pasta.name}` };
}

/**
 * Sobe o arquivo. Se já existe um com o mesmo nome na pasta, substitui o conteúdo em
 * vez de criar "arquivo (1)" — reenviar uma arte corrigida tem que manter o link que
 * já foi passado para a copy.
 */
function enviarArquivo(arquivo, pastaId, { nome = path.basename(arquivo) } = {}) {
  if (!fs.existsSync(arquivo)) throw new Error(`não achei ${arquivo}`);

  const existente = listarPasta(pastaId).find((f) => f.name === nome);

  const args = existente
    ? ['drive', 'files', 'update',
       '--params', JSON.stringify({ fileId: existente.id, supportsAllDrives: true, fields: 'id,name,webViewLink' }),
       '--upload', arquivo]
    : ['drive', 'files', 'create',
       '--json', JSON.stringify({ name: nome, parents: [pastaId] }),
       '--params', JSON.stringify({ supportsAllDrives: true, fields: 'id,name,webViewLink' }),
       '--upload', arquivo];

  const r = gws(args);
  return { ...r, substituiu: !!existente };
}

/**
 * As pastas de material do cliente, para a tela poder abrir direto no Drive.
 *
 * O designer precisa escolher a foto olhando as que existem, e elas vivem no
 * Drive — o mesmo caminho que o plugin do Figma abre. Sem isto ele teria que
 * achar a pasta na mão toda vez.
 *
 * Nomes começam com número ("02 - Material Apoio Audiovisual — Dr Fulano"), e a
 * ordem deles é a ordem do trabalho: apoio primeiro, antes/depois depois.
 */
function pastasDeMaterial(nomeCliente) {
  const cliente = acharPastaCliente(nomeCliente);
  const filhas = listarPasta(cliente.id).filter(
    (f) => f.mimeType === 'application/vnd.google-apps.folder',
  );

  const ordem = ['02', '03', '04', '01', '05'];
  return filhas
    .map((f) => ({
      id: f.id,
      nome: f.name,
      // Tira só o "— Dr Fulano" do fim: o nome do cliente se repete em toda
      // pasta e só ocupa espaço na tela. O TRAVESSÃO, não o hífen — o hífen
      // separa o número do nome ("02 - Material Apoio") e cortar por ele deixava
      // as pastas chamadas "01", "02", "03".
      curto: f.name.replace(/\s*[—–]\s*.*$/, '').trim(),
      url: `https://drive.google.com/drive/folders/${f.id}`,
    }))
    .sort((a, b) => {
      const ia = ordem.indexOf(a.nome.slice(0, 2));
      const ib = ordem.indexOf(b.nome.slice(0, 2));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

/**
 * Baixa um arquivo do Drive para o disco.
 *
 * O gws recusa `-o` fora da pasta em que roda ("resolves to … which is outside
 * the current directory"), então ele roda COM a pasta de destino como cwd e
 * recebe só o nome do arquivo.
 */
/**
 * Nome, tipo e tamanho de um arquivo SEM baixar (Story 1.6, 24/09/2026). Existe porque o link de
 * um card pode ser de VÍDEO ("Usar esse vídeo 0:32 - 0:42") — baixar às cegas puxaria centenas
 * de MB para usar como foto.
 */
function metadados(fileId) {
  return gws([
    'drive', 'files', 'get',
    '--params', JSON.stringify({ fileId, fields: 'id,name,mimeType,size', supportsAllDrives: true }),
  ]);
}

function baixarArquivo(fileId, destino) {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  executarDrive(
    [
      'drive', 'files', 'get',
      '--params', JSON.stringify({ fileId, alt: 'media', supportsAllDrives: true }),
      '-o', path.basename(destino),
    ],
    { cwd: path.dirname(destino), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (!fs.existsSync(destino) || !fs.statSync(destino).size) {
    throw new Error('o download não gerou arquivo');
  }
  return destino;
}

/**
 * As logos do cliente, na estrutura que o time de design já usa:
 *
 *   {Cliente} / 02 - Material Apoio… / Identidade-Visual / 10. Claude | {Cliente} / 1-Logo
 *
 * Conferido no Dr. Exemplo em 15/09/2026: "Logo Exemplo.png" tem 447x103 — a
 * mesma altura de 103px que o modelo mede contra o Figma. É por isso que vale
 * puxar do Drive em vez de pedir arquivo: a logo de lá é a certa.
 *
 * A busca é por NOME de pasta e desce no máximo 4 níveis, porque cliente fora do
 * padrão existe (há clientes sem o nível de ano) e varrer o Drive inteiro para
 * achar uma logo custa tempo e cota.
 */
function logosDoCliente(nomeCliente) {
  const raiz = acharPastaCliente(nomeCliente);

  const acharPasta = (id, teste) =>
    listarPasta(id).find((f) => f.mimeType === 'application/vnd.google-apps.folder' && teste(f.name));

  const apoio = acharPasta(raiz.id, (n) => /material\s*apoio/i.test(n));
  const iv = apoio && acharPasta(apoio.id, (n) => /identidade/i.test(n));
  const claude = iv && acharPasta(iv.id, (n) => /claude/i.test(n));
  const logo = claude && acharPasta(claude.id, (n) => /^1[\s.\-]*logo/i.test(n));

  if (!logo) {
    throw new Error(
      `não achei a pasta "1-Logo" de ${nomeCliente} no Drive — ela vive em 02 - Material Apoio › Identidade-Visual › 10. Claude | …`,
    );
  }

  // PNG primeiro: o SVG não entra em @font-face nem em background sem conversão,
  // e o PDF não entra de jeito nenhum. "Logo" antes de "Icon" porque a logo do
  // topo é a assinatura horizontal, e o ícone é o quadrado do card.
  return listarPasta(logo.id)
    .filter((f) => /^image\/(png|jpeg|webp)$/.test(f.mimeType))
    .sort((a, b) => {
      const peso = (n) => (/^logo/i.test(n) ? 0 : /icon/i.test(n) ? 1 : 2);
      return peso(a.name) - peso(b.name) || a.name.localeCompare(b.name);
    })
    .map((f) => ({ id: f.id, nome: f.name, pasta: logo.id }));
}

/**
 * A pasta Fotos-Cliente-Clínica do cliente (29/09/2026, item 4 do plano lado a lado com o plugin do
 * Figma). É onde o time guarda as fotos boas do médico e da clínica:
 *
 *   Clientes / {cliente} / 02 - Material Apoio Audiovisual — {cliente} / Fotos-Cliente-Clínica
 *
 * O plugin acha pelo mapa fixo `fotos-clientes.json` (ele não fala com o Drive). Aqui o app fala com o Drive, então acha pelo CAMINHO — e pelo
 * `acharPastaCliente`, que exige o prenome: a pasta de fotos do médico errado é o pior erro aqui.
 */
function pastaDeFotosDoCliente(nomeCliente, deps = {}) {
  const d = { acharPastaCliente, listarPasta, ...deps };
  const raiz = d.acharPastaCliente(nomeCliente);
  const pasta = (id, teste) => d.listarPasta(id).find((f) => f.mimeType === 'application/vnd.google-apps.folder' && teste(norm(f.name)));
  const apoio = pasta(raiz.id, (n) => /material apoio/.test(n));
  const fotos = apoio && pasta(apoio.id, (n) => /fotos?.*cliente|cliente.*clinica/.test(n));
  if (!fotos) {
    throw new Error(`não achei "Fotos-Cliente-Clínica" de ${raiz.name} no Drive — ela vive em 02 - Material Apoio Audiovisual`);
  }
  return { id: fotos.id, nome: raiz.name, url: linkDaPasta(fotos.id) };
}

/** Link de pasta, que é o que se manda para a copy no ClickUp. */
function linkDaPasta(pastaId) {
  return `https://drive.google.com/drive/folders/${pastaId}`;
}

const exportadas = {
  raizDosClientes,
  pastaDeFotosDoCliente,
  mesmaPessoa,
  soNome,
  listarPasta,
  criarPasta,
  acharPastaCliente,
  resolverDestino,
  pastaDosPosts, resolverDestinoDoEspaco,
  nomeDaPastaDoPost,
  pastasDeMaterial,
  enviarArquivo,
  baixarArquivo,
  metadados,
  logosDoCliente,
  linkDaPasta,
};

/**
 * As mesmas funções, todas pela conta Google do espaço (ver executarDrive). Chama a de `module.exports` NA
 * HORA: o Drive de mentira dos testes de tela (_envio-falso, _design-falso) troca as funções ali, e um
 * embrulho da original passaria por cima dele — e iria ao Drive de verdade.
 */
function daConta(espaco) {
  const conta = require('./google.js').contaDoEspaco(espaco);
  return Object.fromEntries(Object.entries(exportadas).map(([k, v]) => [k, typeof v !== 'function' ? v : (...a) => {
    const antes = contaFixa;
    contaFixa = conta;
    try { return module.exports[k](...a); } finally { contaFixa = antes; }
  }]));
}

/** A conta Google que a chamada de agora usaria (os testes conferem por ela). */
const contaAgora = () => contaFixa || contaPadrao;

module.exports = { ...exportadas, daConta, usarContaPadrao, contaAgora };
