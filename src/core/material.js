'use strict';

/**
 * O material da peça: tudo o que uma arte vai receber, junto num lugar só.
 *
 * Existe por causa do Epic 001 — "opções da demanda" (23/09/2026). Ele quer escolher uma
 * demanda e ver a peça pronta em TODOS os modelos de uma vez. Para isso a frase, a foto e o
 * autor precisam ser montados UMA vez, fora de qualquer modelo, e só depois encaixados em
 * cada um. Até aqui essa montagem morava dentro da tela (canal `demanda`) e só funcionava
 * para um modelo por vez.
 *
 * Duas regras que este módulo protege:
 *
 *  - **Montar não gasta foto.** O rodízio do acervo (`registrarUso`) só anda quando a peça é
 *    GERADA. As opções renderizam a mesma demanda em cinco modelos; se cada prévia marcasse
 *    uso, a foto de hoje sairia do rodízio sem nunca ter sido publicada.
 *  - **Caractere a mais é aviso, não problema.** Decisão dele em 15/09/2026 ("remova o
 *    limitador de caracteres"): o corpo é ajustável e o auto-ajuste encolhe até caber, então
 *    quem diz se coube é a medida em pixel do render. Aqui só se aponta.
 */

const base = require('./store/base.js');
const fotos = require('./fotos.js');
const frase = require('./frase.js');
const modelos = require('./modelos.js');
const drive = require('./drive.js');

function token(clienteId, grupo, chave) {
  return (
    base.consultarUm(
      'SELECT valor FROM marca_token WHERE cliente_id = ? AND grupo = ? AND chave = ?',
      clienteId,
      grupo,
      chave,
    )?.valor || ''
  );
}

/**
 * A foto que a copy escolheu, baixada: `{ caminho, medidas, de }`, `{ erro, de }` quando o
 * download falha, ou `null` quando a copy não apontou arquivo do Drive. É o formato que o
 * estúdio já recebia no canal `demanda` (`fotoLocal`) — a tela e o material usam esta mesma.
 */
function fotoDaCopy(demanda, deps = {}) {
  const baixar = deps.baixarFoto || fotos.daDemanda;
  const medir = deps.medidas || fotos.medidas;
  const f = demanda?.foto;
  if (!f?.fileId) return null;
  try {
    const caminho = baixar(demanda.id, f.fileId, f.nome || `${f.fileId}.jpg`);
    return { caminho, medidas: medir(caminho), de: f.de };
  } catch (e) {
    return { erro: e.message, de: f.de };
  }
}

/**
 * As duas fotos do lado a lado (29/09/2026), já baixadas para a pasta da tarefa. Falha de uma
 * não derruba a demanda: volta o erro e a peça abre com a foto de sempre.
 */
function fotosLadoALadoDaCopy(demanda, deps = {}) {
  const baixar = deps.baixarFoto || fotos.daDemanda;
  const l = demanda?.ladoALado;
  if (!l?.esquerda?.fileId || !l?.direita?.fileId) return null;
  try {
    return {
      modo: l.modo,
      esquerda: baixar(demanda.id, l.esquerda.fileId, `${l.esquerda.fileId}.jpg`),
      direita: baixar(demanda.id, l.direita.fileId, `${l.direita.fileId}.jpg`),
    };
  } catch (e) {
    return { erro: e.message, modo: l.modo };
  }
}

/**
 * A foto, na ordem em que a escolha vale mais:
 *   1. a que ele apontou à mão;
 *   2. a que a copy escolheu na demanda (link de arquivo do Drive);
 *   3. a automática do acervo (só classificada, nunca paciente — regra do `escolherFoto`);
 *   4. nenhuma: a peça sai com o fundo da marca.
 *
 * A foto da copy que não baixa não derruba o material — a capa ainda sai com a do acervo, e o
 * aviso diz por quê. Era o mesmo comportamento do canal `demanda` antes de vir para cá.
 */
function escolherFotoDoMaterial(cliente, demanda, pedida, deps, avisos) {
  const comMedidas = (f) => ({ ...f, medidas: f.caminho ? deps.medidas(f.caminho) : null });

  if (pedida) {
    const r = deps.resolver(cliente.id, pedida);
    if (r.caminho) return comMedidas({ ...r, de: 'escolhida à mão' });
  }

  const daCopy = demanda?.foto;
  const baixada = fotoDaCopy(demanda, deps);
  if (baixada?.caminho) return { ...baixada, origem: 'copy', fotoId: null };
  if (baixada?.erro) {
    avisos.push(`a foto que a copy escolheu não baixou (${baixada.erro}) — usei a do acervo`);
  } else if (daCopy?.anexo) {
    // Anexo da tarefa ainda não se baixa por aqui (só link de arquivo do Drive).
    avisos.push(`a copy anexou "${daCopy.nome || 'uma imagem'}" na tarefa — anexo ainda não entra sozinho`);
  }

  const auto = deps.resolver(cliente.id, 'auto');
  if (auto.caminho) return comMedidas({ ...auto, de: 'escolha automática do acervo' });

  avisos.push('sem foto: a peça sai com o fundo da marca');
  return null;
}

/**
 * Junta frase, foto, autor e tarefa. `demanda` é o objeto de `clickup.lerDemanda` — recebido
 * pronto, e as funções de IO por `deps`, para o teste rodar sem ClickUp e sem Drive.
 */
/** Maior foto de card que se baixa sozinha: acima disso é quase certo que não é foto de post. */
const MAIOR_FOTO_DE_CARD = 30 * 1024 * 1024;

/**
 * A foto de cada card do carrossel, baixada (Story 1.6, 24/09/2026). Antes de baixar, o Drive
 * diz o que o arquivo é: só entra IMAGEM de até 30 MB. O link de um card pode ser o vídeo de onde
 * se tira o quadro — esse fica para o estúdio, e o quadro usa a foto geral da peça.
 */
function fotosDosCards(demanda, d, avisos) {
  const ids = demanda?.fotosDosQuadros;
  if (!ids?.length) return null;
  return ids.map((id, i) => {
    if (!id) return null;
    try {
      const meta = d.metadados(id);
      if (!/^image\//.test(meta.mimeType || '')) {
        avisos.push(`quadro ${i + 1}: o link do card é ${meta.mimeType || 'de tipo desconhecido'}, não foto — usei a foto geral`);
        return null;
      }
      if (Number(meta.size) > MAIOR_FOTO_DE_CARD) {
        avisos.push(`quadro ${i + 1}: a foto do card tem ${Math.round(meta.size / 1048576)} MB — não baixei`);
        return null;
      }
      return d.baixarFoto(demanda.id, id, meta.name || `${id}.jpg`);
    } catch (e) {
      avisos.push(`quadro ${i + 1}: a foto do card não baixou (${e.message}) — usei a foto geral`);
      return null;
    }
  });
}

function montarMaterial({ cliente, demanda = null, frase: fraseManual = null, foto = null }, deps = {}) {
  const d = {
    baixarFoto: fotos.daDemanda,
    resolver: fotos.resolverOrigem,
    medidas: fotos.medidas,
    metadados: (id) => drive.metadados(id),
    ...deps,
  };
  const avisos = [];

  let texto = null;
  let fraseDe = null;
  if (fraseManual && String(fraseManual).trim()) {
    texto = String(fraseManual).trim();
    fraseDe = 'manual';
  } else if (demanda?.titulo) {
    texto = demanda.titulo;
    fraseDe = 'demanda';
  } else if (demanda) {
    // Nunca chutar outra linha da descrição: foi assim que "DIRECIONAMENTO" quase virou capa.
    avisos.push('a copy não marcou o texto da arte (TÍTULO DA CAPA, TEXTO, Texto da imagem ou CARD) — escreva à mão');
  }
  if (demanda?.quadros?.some((q) => !q)) {
    const vazios = demanda.quadros.map((q, i) => (q ? null : i + 1)).filter(Boolean);
    avisos.push(`quadro(s) ${vazios.join(', ')} sem texto na copy — só instrução para o designer`);
  }

  const fotoEscolhida = escolherFotoDoMaterial(cliente, demanda, foto, d, avisos);

  return {
    cliente: { id: cliente.id, slug: cliente.slug, nome: cliente.nome },
    frase: texto,
    fraseDe,
    foto: fotoEscolhida,
    // Mesma regra da tela (app.js): o nome do card é o token, e cai no nome do cliente.
    autor: {
      nome: token(cliente.id, 'textos', 'autor_nome') || cliente.nome,
      handle: token(cliente.id, 'textos', 'autor_handle'),
    },
    tarefa: demanda ? { id: demanda.id, url: demanda.url, dataPostagem: demanda.dataPostagem } : null,
    // O tipo da peça e, no carrossel, um texto por quadro (Story 1.6). Frase escrita à mão
    // vence: aí a peça é o que ele escreveu, não os cards da copy.
    tipo: demanda?.tipo || null,
    quadros: fraseDe === 'manual' ? null : demanda?.quadros || null,
    // Uma foto por quadro, quando a copy apontou (null = o quadro usa a foto geral).
    fotosQuadros: fraseDe === 'manual' ? null : fotosDosCards(demanda, d, avisos),
    avisos,
  };
}

/**
 * Encaixa o material num modelo. `problemas` é o que impede de gerar (vem inteiro de
 * `conferirValores`); `avisos` é o que vale olhar, e nunca bloqueia.
 */
function preencher(modelo, material) {
  const slots = modelo.slots || [];
  const valores = material.frase ? frase.dividir(material.frase, slots) : {};

  const tem = (slot) => slots.some((s) => s.slot === slot);
  if (tem('autor_nome') && material.autor?.nome) valores.autor_nome = material.autor.nome;
  if (tem('autor_handle') && material.autor?.handle) valores.autor_handle = material.autor.handle;

  const avisos = [];
  for (const s of slots) {
    const v = valores[s.slot];
    if (s.tipo !== 'texto' || !v || !s.max_caracteres) continue;
    const maior = s.uma_linha ? String(v).length : frase.maiorLinha(v);
    if (maior > s.max_caracteres) {
      avisos.push(`"${s.slot}" tem ${maior} caracteres (o modelo pensa em ${s.max_caracteres}) — confira na prévia`);
    }
  }

  // As OPÇÕES sem frase nenhuma não renderizam (uma grade de artes vazias não mostra nada); o
  // campo vazio em si não barra mais a peça (29/09/2026), então o "falta" daqui é só das opções.
  const faltando = material.frase ? [] : modelos.camposVazios(modelo, valores).map((c) => `falta "${c.split(' (')[0]}"`);
  return { valores, problemas: [...faltando, ...modelos.conferirValores(modelo, valores)], avisos };
}

/** O cliente da tarefa, exigindo o prenome: "Dr. Exemplo" não é "Dra. Segunda". */
function clienteDaDemanda(demanda) {
  if (!demanda?.cliente) return null;
  const clientes = base.consultar('SELECT id, slug, nome FROM cliente WHERE ativo = 1');
  return escolherCliente(clientes, demanda.cliente);
}

/**
 * Entre os clientes que casam, qual (29/09/2026). Antes era o PRIMEIRO da lista — com dois
 * casando, a ordem do banco decidia de quem era a arte. Agora: um só casa → ele; vários → o de
 * nome igual (sem Dr/acento); sem desempate → nenhum, e a tela diz que não achou, em vez de
 * montar a peça com a marca do médico errado. A mesma recusa que `drive.acharPastaCliente` faz.
 */
function escolherCliente(clientes, nome) {
  const casam = clientes.filter((c) => drive.mesmaPessoa(c.nome, nome));
  if (casam.length <= 1) return casam[0] || null;
  const iguais = casam.filter((c) => drive.soNome(c.nome) === drive.soNome(nome));
  return iguais.length === 1 ? iguais[0] : null;
}

/**
 * A casca com IO: lê a demanda no ClickUp e monta o material. `deps.lerDemanda` existe para o
 * teste; o resto de `deps` segue para `montarMaterial`.
 */
async function lerMaterial({ slug, tarefa, frase: fraseManual, foto } = {}, deps = {}) {
  const { lerDemanda = require('./clickup.js').lerDemanda, ...depsMaterial } = deps;
  const pedido = slug ? base.consultarUm('SELECT id, slug, nome FROM cliente WHERE slug = ?', slug) : null;
  if (slug && !pedido) throw new Error(`cliente ${slug} não existe`);

  let demanda = null;
  let cliente = pedido;
  if (tarefa) {
    demanda = await lerDemanda(tarefa);
    const daTarefa = clienteDaDemanda(demanda);
    // Compara pelo NOME da tarefa, não só pelo cliente casado na base: o dono da tarefa pode
    // nem estar cadastrado (achado em 23/09/2026 — o Exemplo recebia a foto do Fi).
    if (pedido && demanda.cliente && !drive.mesmaPessoa(pedido.nome, demanda.cliente)) {
      throw new Error(`a demanda é de ${daTarefa?.nome || demanda.cliente}, não de ${pedido.nome}`);
    }
    if (!cliente) cliente = daTarefa;
    if (!cliente) throw new Error(`não achei na base o cliente "${demanda.cliente || '?'}" da tarefa`);
  }
  if (!cliente) throw new Error('diga o cliente ou a tarefa');

  return { material: montarMaterial({ cliente, demanda, frase: fraseManual, foto }, depsMaterial), demanda };
}

/**
 * O que tem no link de material da tarefa (29/09/2026, "é para estar acessível para visualizar").
 * Pasta: os arquivos dela e das subpastas de um nível (o material do antes e depois vem solto; o
 * de vídeo vem em "Reels-Sem-Edição/takes"). Arquivo: ele mesmo. Só metadados — nada é baixado
 * aqui; a tela baixa a foto que ele abrir (fotos.daDemanda, uma pasta por tarefa).
 */
// time (o horário da câmera) e createdTime: é por eles que as fotos de uma sequência se juntam (Story 8.11)
const CAMPOS_DO_ARQUIVO = 'files(id,name,mimeType,size,createdTime,imageMediaMetadata(width,height,time),videoMediaMetadata(width,height),webViewLink,thumbnailLink)';
function tipoDoArquivo(mime) {
  if (mime === 'application/vnd.google-apps.folder') return 'pasta';
  if (/^image\//.test(mime)) return 'imagem';
  if (/^video\//.test(mime)) return 'video';
  return 'outro';
}
/** "2026:08:01 08:07:20" (EXIF, como o Drive devolve) → ms; sem horário, null. */
function horarioDaFoto(t) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(String(t || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}
function doDrive(f, onde = '') {
  const m = f.imageMediaMetadata || f.videoMediaMetadata || {};
  return {
    id: f.id, nome: f.name, onde, tipo: tipoDoArquivo(f.mimeType), tamanho: Number(f.size) || null,
    largura: m.width || null, altura: m.height || null,
    quando: horarioDaFoto(f.imageMediaMetadata?.time) ?? (f.createdTime ? Date.parse(f.createdTime) || null : null),
    link: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
    // A miniatura do Drive (link assinado, abre sem login, ~40 KB em 400px): a grade mostra ela e
    // só baixa a foto inteira (3 MB) quando ele escolhe — a pasta de fotos do cliente passa de 100.
    miniatura: f.thumbnailLink ? f.thumbnailLink.replace(/=s\d+$/, '=s400') : null,
  };
}
function arquivosDoLink(url, deps = {}) {
  const d = { listarPasta: drive.listarPasta, metadados: drive.metadados, ...deps };
  const pasta = /\/folders\/([-\w]{20,})/.exec(url || '')?.[1];
  const arquivo = /\/file\/d\/([-\w]{20,})|[?&]id=([-\w]{20,})/.exec(url || '');
  if (pasta) {
    const lista = [];
    for (const f of d.listarPasta(pasta, { campos: CAMPOS_DO_ARQUIVO })) {
      if (tipoDoArquivo(f.mimeType) !== 'pasta') { lista.push(doDrive(f)); continue; }
      for (const g of d.listarPasta(f.id, { campos: CAMPOS_DO_ARQUIVO })) {
        if (tipoDoArquivo(g.mimeType) !== 'pasta') lista.push(doDrive(g, f.name));
      }
    }
    // fotos primeiro (é o que se põe na peça), depois vídeos; dentro, pelo nome
    const ordem = { imagem: 0, video: 1, outro: 2 };
    return lista.sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || a.onde.localeCompare(b.onde) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  }
  if (arquivo) {
    const id = arquivo[1] || arquivo[2];
    const meta = { ...d.metadados(id), id };
    // "open?id=" também vem de PASTA (30/09/2026, "Usar as fotos dessa pasta → drive.google.com/
    // open?id=…"): o tipo do arquivo diz; pasta é listada como pasta.
    if (tipoDoArquivo(meta.mimeType) === 'pasta') return arquivosDoLink(`https://drive.google.com/drive/folders/${id}`, deps);
    return [doDrive(meta)];
  }
  throw new Error('o link do material não é de pasta nem de arquivo do Drive — abra no navegador');
}

module.exports = { escolherCliente, montarMaterial, preencher, clienteDaDemanda, fotoDaCopy, fotosLadoALadoDaCopy, fotosDosCards, lerMaterial, arquivosDoLink, MAIOR_FOTO_DE_CARD };
