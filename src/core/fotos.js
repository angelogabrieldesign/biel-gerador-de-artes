'use strict';

/**
 * O acervo de fotos do cliente.
 *
 * As fotos vivem no Drive — é lá que o time as coloca e é lá que elas continuam sendo
 * a verdade. O sistema mantém uma CÓPIA local porque o render precisa do arquivo para
 * embutir em base64, e baixar a cada peça tornaria a geração lenta e dependente de
 * rede. O `drive_id` fica gravado: a origem é sempre rastreável, e uma foto trocada no
 * Drive pode ser rebaixada com um comando.
 *
 * Decisão do autor (13/09/2026): cadastrar no sistema em vez de ler do Drive a cada
 * uso, justamente porque ele só tem as fotos no Drive e quer gerar arte sem depender
 * de estar online.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const base = require('./store/base.js');

const GWS = path.join(os.homedir(), '.cargo/bin/gws');

/** Onde as cópias locais moram — fora do git, pelo .gitignore. */
function pastaDoCliente(slug) {
  return require('./pastas.js').dados('fotos', slug);
}

/**
 * Lê a lista `photos:` do brand.yaml.
 *
 * Formato fixo e conhecido (nós geramos esse arquivo), então o parser é específico:
 * cada item começa em `- id:` e as chaves seguintes pertencem a ele até o próximo `-`.
 */
function lerFotosDoBrand(caminhoBrandYaml) {
  const linhas = fs.readFileSync(caminhoBrandYaml, 'utf8').split('\n');
  const fotos = [];
  let atual = null;
  let dentro = false;

  for (const linha of linhas) {
    if (/^photos:\s*$/.test(linha)) {
      dentro = true;
      continue;
    }
    if (!dentro) continue;
    // Voltou à raiz: a lista acabou.
    if (/^\S/.test(linha) && !linha.startsWith('-')) break;

    const item = /^-\s+(\w+):\s*(.*)$/.exec(linha);
    if (item) {
      if (atual) fotos.push(atual);
      atual = { [item[1]]: item[2].trim() };
      continue;
    }
    const par = /^\s+(\w+):\s*(.*)$/.exec(linha);
    if (par && atual) {
      const valor = par[2].trim();
      // Lista curta de tags vem nas linhas seguintes com "- "; ignorada aqui porque
      // o brand.yaml de hoje traz só 'sem_tag' — tag útil vem da classificação, não
      // do arquivo.
      if (valor) atual[par[1]] = valor;
    }
  }
  if (atual) fotos.push(atual);

  return fotos.filter((f) => f.id && f.filename);
}

/** Baixa um arquivo do Drive pelo id. Devolve o caminho local. */
function baixarDoDrive(driveId, destino) {
  // Pelo drive.js (Epic 005): ele escolhe o login do app ou o `gws` — e funciona no PC.
  return require('./drive.js').baixarArquivo(driveId, destino);
}

/**
 * Importa o acervo de um cliente: baixa o que falta e registra no banco.
 *
 * Foto já baixada não é rebaixada — o acervo do Dr. Exemplo tem 30 imagens de 700KB, e
 * repetir o download a cada importação gastaria minutos para nada.
 */
function importarFotos(slug, caminhoBrandYaml, { limite } = {}) {
  const cliente = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!cliente) throw new Error(`cliente "${slug}" não está na base — importe a identidade antes`);

  let lista = lerFotosDoBrand(caminhoBrandYaml);
  if (limite) lista = lista.slice(0, limite);

  const pasta = pastaDoCliente(slug);
  const resultado = { baixadas: 0, jaTinha: 0, falhas: [] };

  for (const f of lista) {
    const destino = path.join(pasta, f.filename);

    try {
      if (fs.existsSync(destino) && fs.statSync(destino).size > 0) {
        resultado.jaTinha++;
      } else {
        baixarDoDrive(f.id, destino);
        resultado.baixadas++;
      }

      base.executar(
        `INSERT INTO foto (cliente_id, drive_id, arquivo_path, tipo, tags, paciente)
         VALUES (?, ?, ?, ?, ?, 0)
         ON CONFLICT DO NOTHING`,
        cliente.id,
        f.id,
        destino,
        f.type || 'geral',
        null,
      );
    } catch (e) {
      resultado.falhas.push(`${f.filename}: ${e.message.split('\n')[0]}`);
    }
  }

  return resultado;
}

/**
 * Escolhe a foto para uma peça: a que está sem uso há mais tempo.
 *
 * Repetir a mesma foto do médico em dois posts seguidos é reclamação de cliente — e é
 * o tipo de erro que um gerador automático comete com facilidade, porque para ele todas
 * as fotos são iguais.
 *
 * Foto marcada como de paciente nunca entra sozinha: a regra de consentimento tem eliminatórios e
 * consentimento não é coisa que o sistema possa presumir.
 */
function escolherFoto(clienteId, { tipo } = {}) {
  const params = [clienteId];
  // `classificada = 1` é o portão. Foto que ninguém olhou não entra em peça —
  // ver o comentário da coluna no schema: o acervo vem do Drive sem saber o que
  // é cada imagem, e "geral" no brand.yaml não quer dizer "pode publicar".
  let filtro = 'cliente_id = ? AND paciente = 0 AND classificada = 1';
  if (tipo) {
    filtro += ' AND tipo = ?';
    params.push(tipo);
  }
  return base.consultarUm(
    `SELECT * FROM foto WHERE ${filtro}
      ORDER BY COALESCE(ultimo_uso, '0000-00-00') ASC, vezes_usada ASC, id ASC
      LIMIT 1`,
    ...params,
  );
}

/**
 * `n` fotos DISTINTAS do acervo para os cards de uma peça (Story 9.1a, 20/10/2026). A `escolherFoto`
 * devolve uma só e não aceita exclusão; o lote precisa de uma foto diferente por card e de pular as
 * que já pôs em outra demanda do MESMO lote (a prévia não registra uso, então o rodízio não anda).
 * O portão é o mesmo, e não se relaxa por motivo nenhum: só classificada, nunca paciente. A ordem
 * também: a sem uso há mais tempo primeiro. Pode voltar menos que `n` — quem chama decide o aviso.
 */
function escolherFotos(clienteId, n, { evitar = [] } = {}) {
  if (!(n > 0)) return [];
  const fora = new Set(evitar.map(Number));
  return base
    .consultar(
      `SELECT * FROM foto WHERE cliente_id = ? AND paciente = 0 AND classificada = 1
        ORDER BY COALESCE(ultimo_uso, '0000-00-00') ASC, vezes_usada ASC, id ASC`,
      clienteId,
    )
    .filter((f) => !fora.has(Number(f.id)))
    .slice(0, n);
}

/**
 * As fotos do Drive que as peças deste cliente JÁ usaram → { idDoDrive: { tarefa, quando, demanda } }
 * (Story 9.1a). É a consulta do canal `fotos-ja-usadas` (src/ui/main.js), trazida para o núcleo com
 * o mesmo resultado; o canal passa a chamar esta na 9.1b. `excetoTarefa`: a demanda de agora não
 * conta contra ela mesma.
 */
function jaUsadas(slug, excetoTarefa) {
  const c = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', slug);
  if (!c) return {};
  const saida = {};
  for (const p of base.consultar("SELECT clickup_task_id AS tarefa, gerado_em AS quando, estado FROM peca WHERE cliente_id = ? AND estado LIKE '%fotosDoDrive%' ORDER BY gerado_em", c.id)) {
    if (excetoTarefa && p.tarefa === excetoTarefa) continue;
    let e = null;
    try { e = JSON.parse(p.estado); } catch { continue; }
    for (const id of e?.fotosDoDrive || []) saida[id] = { tarefa: p.tarefa, quando: p.quando, demanda: e.nomeDemanda || null };
  }
  return saida;
}

/**
 * Versão da foto que cabe dentro do CSS.
 *
 * 🔴 O Chromium DESCARTA EM SILÊNCIO um valor de CSS acima de ~2 MB dentro de um
 * bloco <style>: a regra continua na folha e o valor some, então a arte sai sem
 * a foto e sem erro nenhum. Medido em 15/09/2026 — 2000 KB passa, 2500 KB não.
 *
 * Um print de tela Retina tem 3,5 MB em PNG, que viram 4,8 MB em base64. Era por
 * isso que "Print da Mesa" e "Escolher arquivo" pareciam não pegar: o caminho
 * inteiro funcionava e a imagem morria na última etapa.
 *
 * A saída é JPEG: a mesma imagem que ocupa 3,5 MB em PNG cabe em algumas centenas
 * de KB com qualidade de sobra para uma capa. Reduz o lado maior, converte, e se
 * ainda não couber baixa a qualidade — devolvendo aviso se nem assim couber, em
 * vez de deixar a foto sumir calada.
 *
 * No app, pelo nativeImage do Electron (igual no Windows); na CLI do Mac, pelo `sips`
 * (ver imagens.js). Sem ferramenta, o arquivo entra como está e o aviso aparece.
 */
const LIMITE_CSS = 1_500_000; // folga sob o teto de ~2 MB medido

/**
 * JPEG, PNG, GIF, WebP, AVIF ou SVG pelos primeiros bytes — o que o Chromium desenha sem conversão.
 * AVIF e SVG (QA da 9.1a, 20/10/2026): antes da regra pelos bytes, os pequenos passavam como estão;
 * sem eles aqui, iam para o JPEG e perdiam a transparência (e o SVG, no app, nem convertia).
 */
function navegadorDesenha(arquivo) {
  let b;
  try {
    const fd = fs.openSync(arquivo, 'r');
    b = Buffer.alloc(256);
    const lidos = fs.readSync(fd, b, 0, 256, 0);
    fs.closeSync(fd);
    b = b.subarray(0, lidos);
  } catch {
    return true; // sem ler, fica como sempre foi
  }
  if (b[0] === 0xff && b[1] === 0xd8) return true; // JPEG
  if (b.subarray(0, 4).toString('hex') === '89504e47') return true; // PNG
  if (b.subarray(0, 3).toString('latin1') === 'GIF') return true;
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return true;
  if (/^ftypavi[fs]$/.test(b.subarray(4, 12).toString('latin1'))) return true; // AVIF (HEIC é ftypheic: converte)
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(b.toString('utf8').replace(/^\uFEFF/, ''))) return true; // SVG
  return false;
}

/**
 * A miniatura da foto para a TELA (29/10/2026, "na cliente Gama está muito lento… se adicionar foto vai
 * virar causa de lag"): o acervo, o "gerenciar fotos" e as amostras do acabamento mostravam o ORIGINAL — 9
 * fotos de câmera de 25 MP eram ~900 MB decodificados para quadrinhos de 90 px. A arte não usa isto.
 * Mesma chave do cache da versaoParaRender (caminho + tamanho + data). Sem conseguir reduzir, o original.
 */
const MINIATURA_ATE = 300_000; // abaixo disto o arquivo já é leve: passa como está
function miniaturaDaFoto(original, { maior = 480 } = {}) {
  if (!original || !fs.existsSync(original)) return original;
  const st = fs.statSync(original);
  if (st.size <= MINIATURA_ATE && navegadorDesenha(original)) return original;
  const cache = require('./pastas.js').dados('cache');
  fs.mkdirSync(cache, { recursive: true });
  const marca = require('node:crypto').createHash('sha1').update(`${path.resolve(original)}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 10);
  const destino = path.join(cache, `mini${maior}-${path.basename(original).replace(/\.[^.]+$/, '')}-${marca}.jpg`);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 0) return destino;
  try {
    require('./imagens.js').reduzirParaJpeg(original, destino, { maior, qualidade: 75 });
    return destino;
  } catch {
    return original;
  }
}

function versaoParaRender(original, { maior = 2160 } = {}) {
  if (!original || !fs.existsSync(original)) return { caminho: original, aviso: null };

  // base64 cresce ~4/3: o arquivo precisa caber em ~3/4 do limite.
  const tetoDeArquivo = Math.floor(LIMITE_CSS * 0.74);
  // 🔴 Pequena mas num formato que o navegador NÃO desenha (20/10/2026, prova real da Story 9.1a): a
  // foto da copy do Dr. Exemplo Cinco era um HEIC de iPhone de 1 MB, salvo com nome .jpg — passava
  // "como está" e o card saía preto, sem aviso. Quem decide é o conteúdo, não a extensão.
  if (fs.statSync(original).size <= tetoDeArquivo && navegadorDesenha(original)) return { caminho: original, aviso: null };

  const cache = require('./pastas.js').dados('cache');
  fs.mkdirSync(cache, { recursive: true });
  // 🔴 A chave é a FOTO, não o nome (08/10/2026, revisão de QA): com só o nome, o "IMG_0012.jpg" de
  // um cliente servia o JPEG reduzido de outro "IMG_0012.jpg" — a arte saía com a foto errada.
  // Caminho + tamanho + data: trocar o arquivo (mesmo nome) gera outra chave.
  const st = fs.statSync(original);
  const marca = require('node:crypto').createHash('sha1').update(`${path.resolve(original)}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 10);
  const base64Nome = `${path.basename(original).replace(/\.[^.]+$/, '')}-${marca}`;

  for (const qualidade of [80, 60, 45]) {
    const destino = path.join(cache, `${maior}-q${qualidade}-${base64Nome}.jpg`);

    if (!fs.existsSync(destino) || fs.statSync(destino).size === 0) {
      try {
        // sips no Mac pela CLI; nativeImage do Electron no app (e no Windows) — ver imagens.js.
        require('./imagens.js').reduzirParaJpeg(original, destino, { maior, qualidade });
      } catch {
        return {
          caminho: original,
          aviso: `não consegui converter ${path.basename(original)} — a foto pode não aparecer`,
        };
      }
    }

    if (fs.statSync(destino).size <= tetoDeArquivo) return { caminho: destino, aviso: null };
  }

  const mb = (fs.statSync(original).size / 1024 / 1024).toFixed(1);
  return {
    caminho: original,
    aviso: `${path.basename(original)} tem ${mb} MB e não coube nem comprimida — a foto NÃO vai aparecer`,
  };
}

/**
 * Onde os prints de tela caem (22/10/2026, "o botão print da mesa não funciona direito… ainda mais no pc").
 * Não só `~/Desktop`:
 * - **Mesa de verdade do sistema:** no Windows com OneDrive ela é `OneDrive\Desktop`, e o Electron sabe
 *   (`app.getPath('desktop')`).
 * - **Windows:** o Win+PrtScn e a Ferramenta de Captura salvam em `Imagens\Screenshots`.
 * - **Mac:** a pasta escolhida nas opções da captura (`com.apple.screencapture location`).
 * Sem repetidas, só as que existem.
 */
function pastasDePrint({ mesa = null, imagens = null, plataforma = process.platform, localDoMac = null, casa = os.homedir() } = {}) {
  const lista = [mesa, path.join(casa, 'Desktop')];
  if (plataforma === 'win32') {
    if (imagens) lista.push(path.join(imagens, 'Screenshots'));
    lista.push(path.join(casa, 'OneDrive', 'Desktop'), path.join(casa, 'OneDrive', 'Pictures', 'Screenshots'), path.join(casa, 'Pictures', 'Screenshots'));
  }
  if (plataforma === 'darwin' && localDoMac) lista.push(String(localDoMac).replace(/^~(?=\/|$)/, casa));
  const vistas = new Set();
  return lista.filter((p) => {
    if (!p) return false;
    const k = path.resolve(p);
    if (vistas.has(k) || !fs.existsSync(k)) return false;
    vistas.add(k);
    return true;
  });
}

/** O print mais recente entre várias pastas (o mais novo de todas, dentro da janela `desde`). */
function printMaisRecente(pastasDeBusca, { desde } = {}) {
  let melhor = null;
  for (const pasta of pastasDeBusca) {
    const p = maisRecente(pasta, { desde });
    if (!p) continue;
    const quando = fs.statSync(p).mtimeMs;
    if (!melhor || quando > melhor.quando) melhor = { caminho: p, quando };
  }
  return melhor?.caminho || null;
}

/** O arquivo de imagem mais recente de uma pasta. */
function maisRecente(pasta, { desde } = {}) {
  if (!fs.existsSync(pasta)) return null;
  const imagens = fs
    .readdirSync(pasta)
    .filter((n) => /\.(png|jpe?g|heic|webp)$/i.test(n))
    .map((n) => {
      const caminho = path.join(pasta, n);
      return { caminho, quando: fs.statSync(caminho).mtimeMs };
    })
    .sort((a, b) => b.quando - a.quando);

  const achado = imagens[0];
  if (!achado) return null;
  // Pegar um print de três dias atrás por engano é pior que não achar nada: a
  // pessoa não confere o que já foi escolhido "sozinho".
  if (desde && Date.now() - achado.quando > desde) return null;
  return achado.caminho;
}

/**
 * Resolve de onde vem a foto da peça.
 *
 *   'auto'            o acervo decide (a menos usada, já classificada)
 *   'print'           a captura de tela mais recente da Mesa
 *   'download'        o último arquivo baixado
 *   <id> | <caminho>  uma foto do acervo, ou um arquivo qualquer
 *
 * Foto apontada à mão não passa pelo portão da classificação: quem escolheu foi
 * uma pessoa olhando a imagem, que é exatamente o que o portão exige.
 */
function resolverOrigem(clienteId, valor) {
  if (!valor || valor === 'auto' || valor === true) {
    const f = escolherFoto(clienteId);
    return f
      ? { caminho: f.arquivo_path, fotoId: f.id, origem: 'acervo' }
      : { caminho: null, fotoId: null, origem: 'nenhuma' };
  }

  if (valor === 'print') {
    const p = maisRecente(path.join(os.homedir(), 'Desktop'), { desde: 24 * 60 * 60 * 1000 });
    if (!p) throw new Error('não achei captura de tela recente na Mesa');
    return { caminho: p, fotoId: null, origem: 'print' };
  }

  if (valor === 'download') {
    const p = maisRecente(path.join(os.homedir(), 'Downloads'), { desde: 24 * 60 * 60 * 1000 });
    if (!p) throw new Error('não achei imagem baixada nas últimas 24h');
    return { caminho: p, fotoId: null, origem: 'download' };
  }

  if (/^\d+$/.test(String(valor))) {
    const f = base.consultarUm(
      'SELECT * FROM foto WHERE id = ? AND cliente_id = ?',
      Number(valor),
      clienteId,
    );
    if (!f) throw new Error(`foto ${valor} não é deste cliente`);
    return { caminho: f.arquivo_path, fotoId: f.id, origem: 'acervo' };
  }

  const caminho = String(valor).replace(/^~/, os.homedir());
  if (!fs.existsSync(caminho)) throw new Error(`não achei o arquivo ${valor}`);
  return { caminho, fotoId: null, origem: 'arquivo' };
}

/**
 * Guarda no acervo uma imagem que veio de fora (print, download, arquivo solto).
 * Entra classificada, porque foi uma pessoa que escolheu — e com o tipo que ela disse.
 */
const resumoDoArquivo = (p) => require('node:crypto').createHash('sha1').update(fs.readFileSync(p)).digest('hex');

/**
 * Onde a cópia entra no acervo (30/09/2026, lote de fotos): a MESMA foto já guardada volta como
 * `repetida` (não entra de novo); outra foto com o mesmo nome — duas "IMG_0001.jpg" de pastas
 * diferentes — ganha "-2", "-3", em vez de sobrescrever a que já estava.
 */
function destinoNoAcervo(slug, origem) {
  const pasta = pastaDoCliente(slug);
  const ext = path.extname(origem);
  const nome = path.basename(origem, ext);
  const meu = resumoDoArquivo(origem);
  for (let n = 1; ; n++) {
    const destino = path.join(pasta, n === 1 ? `${nome}${ext}` : `${nome}-${n}${ext}`);
    if (!fs.existsSync(destino)) return { destino, repetida: false };
    if (resumoDoArquivo(destino) === meu) return { destino, repetida: true };
  }
}

function adicionarAoAcervo(slug, clienteId, arquivo, { tipo = 'avulsa' } = {}) {
  const origem = String(arquivo).replace(/^~/, os.homedir());
  if (!fs.existsSync(origem)) throw new Error(`não achei o arquivo ${arquivo}`);

  const { destino, repetida } = destinoNoAcervo(slug, origem);
  if (repetida) {
    const ja = base.consultarUm('SELECT id FROM foto WHERE cliente_id = ? AND arquivo_path = ?', clienteId, destino);
    if (ja) return { id: ja.id, caminho: destino, repetida: true };
  }
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  if (!repetida) fs.copyFileSync(origem, destino);

  const r = base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada)
     VALUES (?, ?, ?, ?, 1)`,
    clienteId,
    destino,
    tipo,
    tipo === 'paciente' ? 1 : 0,
  );
  return { id: Number(r.lastInsertRowid), caminho: destino };
}

/**
 * Várias fotos de uma vez (30/09/2026, pedido dele: "seria legal poder upar as fotos em lote para
 * deixar já salvo … hoje faço 1 por 1"). Cada uma como a de sempre; a que falha não para as outras.
 * Só imagem entra (o seletor já filtra; soltar arquivos na tela, não).
 */
const EXTENSOES_DE_FOTO = /\.(jpe?g|png|webp|heic|heif|tiff?)$/i;
function adicionarVariasAoAcervo(slug, clienteId, arquivos, { tipo = 'avulsa' } = {}) {
  const r = { guardadas: [], repetidas: [], puladas: [] };
  for (const a of arquivos || []) {
    if (!EXTENSOES_DE_FOTO.test(String(a))) { r.puladas.push({ arquivo: a, motivo: 'não é foto' }); continue; }
    try {
      const f = adicionarAoAcervo(slug, clienteId, a, { tipo });
      (f.repetida ? r.repetidas : r.guardadas).push(f);
    } catch (e) {
      r.puladas.push({ arquivo: a, motivo: e.message });
    }
  }
  return r;
}

/**
 * Apagar a foto do acervo do cliente (16/10/2026, pedido dele: "uma opção que apague fotos cadastradas de
 * arquivos do PC do cliente"). Sai da base — e a sincronia leva a exclusão para o outro computador — e o
 * ARQUIVO sai da pasta de fotos do app. Arquivo fora da pasta de dados (o original no Mac dele) nunca é
 * apagado: o acervo guarda uma cópia, e é a cópia que vai embora.
 */
function apagarDoAcervo(fotoId) {
  const f = base.consultarUm('SELECT id, cliente_id, arquivo_path FROM foto WHERE id = ?', Number(fotoId));
  if (!f) throw new Error('essa foto não está mais no acervo');
  base.executar('DELETE FROM foto WHERE id = ?', f.id);
  const raiz = path.resolve(require('./pastas.js').dados('fotos'));
  const arq = f.arquivo_path ? path.resolve(f.arquivo_path) : null;
  let arquivoApagado = false;
  if (arq && arq.startsWith(raiz + path.sep) && fs.existsSync(arq)) {
    fs.rmSync(arq, { force: true });
    arquivoApagado = true;
  }
  return { id: f.id, arquivoApagado };
}

/** Marca a foto como usada — é o que faz a próxima peça pegar outra. */
function registrarUso(fotoId, quando) {
  base.executar(
    'UPDATE foto SET ultimo_uso = ?, vezes_usada = vezes_usada + 1 WHERE id = ?',
    quando,
    fotoId,
  );
}

/**
 * Quantos pixels a foto tem de verdade.
 *
 * Serve para avisar até onde o zoom aguenta: a capa tem 1080px de largura, então
 * uma foto de 260px já entra esticada 4x em zoom 100%, e em 220% ela virou o
 * borrão que apareceu no teste de 15/09/2026. O aviso é melhor que impedir — às
 * vezes a foto ruim é a única que existe, e quem decide é quem está olhando.
 *
 * `sips` é nativo do macOS. Em outro sistema devolve null e ninguém é avisado,
 * o que é melhor que travar.
 */
// Guardadas por caminho + data de modificação + tamanho (25/09/2026): a mesma foto é medida a
// cada troca de quadro do carrossel e a cada abertura do material, e o `sips` bloqueia o
// processo principal enquanto roda — a tela inteira espera. Foto trocada no mesmo caminho muda
// a data e é medida de novo.
const medidasGuardadas = new Map();

function medidas(arquivo) {
  let chave;
  try {
    const st = fs.statSync(arquivo);
    chave = `${arquivo}|${st.mtimeMs}|${st.size}`;
    if (medidasGuardadas.has(chave)) return medidasGuardadas.get(chave);
  } catch {
    return null;
  }
  const m = medirComSips(arquivo);
  if (medidasGuardadas.size > 500) medidasGuardadas.clear();
  medidasGuardadas.set(chave, m);
  return m;
}

function medirComSips(arquivo) {
  // O nome ficou; quem mede agora é imagens.js (sips na CLI do Mac, nativeImage no app).
  return require('./imagens.js').medir(arquivo);
}

/**
 * A foto que a copy escolheu, baixada do Drive.
 *
 * 🔴 Achado com a demanda do Dr. Exemplo Cinco de 25/09: a copy já aponta a imagem
 * da capa, como link de ARQUIVO do Drive numa seção "Foto escolhida". Quando isso
 * acontece, a capa pode nascer com a foto dentro — é o que o autor pediu:
 * "quando for assim é bom já vir a capa junto na demanda para gerar".
 *
 * Fica numa pasta por tarefa: a mesma demanda reaberta não baixa de novo (há
 * foto de câmera com vários MB), e uma tarefa não mistura foto com outra.
 */
function daDemanda(tarefaId, fileId, nome) {
  const drive = require('./drive.js');
  const pasta = require('./pastas.js').dados('demandas', require('./pastas.js').nomeDaTarefa(tarefaId));
  // 🔴 O id do Drive entra no nome (08/10/2026, QA): dois "antes.jpg" de subpastas diferentes, ou o
  // "IMG_0001.jpg" de dois clientes na pasta "sem-tarefa", eram o MESMO arquivo aqui — o segundo
  // pedido recebia a foto do primeiro.
  const limpo = `${String(fileId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 44)}-${nome || 'foto.jpg'}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9.\-_]/g, '-')
    .replace(/-+/g, '-');
  const destino = path.join(pasta, limpo);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 0) return destino;
  return drive.baixarArquivo(fileId, destino);
}

module.exports = { pastasDePrint, printMaisRecente,
  adicionarVariasAoAcervo,
  medidas,
  daDemanda,
  pastaDoCliente,
  lerFotosDoBrand,
  baixarDoDrive,
  importarFotos,
  versaoParaRender,
  miniaturaDaFoto,
  navegadorDesenha,
  maisRecente,
  resolverOrigem,
  adicionarAoAcervo,
  escolherFoto,
  escolherFotos,
  jaUsadas,
  registrarUso,
  apagarDoAcervo,
};
