'use strict';

/**
 * Sobe a arte e fecha o ciclo da demanda (Story 9.4a, 20/10/2026): o envio de UMA peça, para os três
 * chamadores — o canal `enviar` do estúdio, o `enviar` da CLI e o envio do lote (`lote-envio.js`).
 *
 * Até a 9.4a havia três cópias: o canal (o completo), o `enviarPeca` da CLI (mais velho: engolia o erro
 * do nome da tarefa, não aceitava cards, não avisava sobras) e o que o lote ia precisar. Saiu do canal
 * IGUAL — caracterizado antes de mover (`testes-navegador/qa-enviar.js` e `test/enviar-peca-cli.test.js`
 * gravaram o retrato do código de antes, e o de agora tem de sair idêntico).
 *
 * O Drive vem primeiro de propósito: sem o link não há o que comentar, e um comentário sem arte é pior
 * que nenhum. Se o Drive falhar, nada é escrito no ClickUp; se o ClickUp falhar, a arte já está lá e o
 * resultado diz o que faltou.
 *
 * Toda IO vem por `deps`. O padrão lê a propriedade do módulo NA HORA da chamada
 * (`(...a) => drive.enviarArquivo(...a)`): o Drive e o ClickUp falsos dos testes (`_envio-falso.js`, por
 * NODE_OPTIONS) trocam a propriedade depois de este arquivo carregar.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const drive = require('./drive.js');
const clickup = require('./clickup.js');
const pecas = require('./pecas.js');
const nomes = require('./nomes.js');
const tempo = require('./tempo.js');

function depsPadrao() {
  return {
    porId: (...a) => pecas.porId(...a),
    paraEnviar: (...a) => pecas.paraEnviar(...a),
    marcarEnviada: (...a) => pecas.marcarEnviada(...a),
    resolverDestino: (...a) => drive.resolverDestino(...a),
    resolverDestinoDoEspaco: (...a) => drive.resolverDestinoDoEspaco(...a),
    espacoDoCliente: (slug) => {
      const espacos = require('./espacos.js');
      return espacos.porSlug(espacos.doCliente(slug)) || { slug: espacos.PADRAO, clickup: true };
    },
    enviarArquivo: (...a) => drive.enviarArquivo(...a),
    linkDaPasta: (...a) => drive.linkDaPasta(...a),
    listarPasta: (...a) => drive.listarPasta(...a),
    nomeDaTarefa: (...a) => clickup.nomeDaTarefa(...a),
    fecharCiclo: (...a) => clickup.fecharCiclo(...a),
    nomeNoDrive: (...a) => nomes.nomeNoDrive(...a),
    hoje: () => tempo.hoje(),
    agora: () => new Date(),
    driveDaConta: (slug) => drive.daConta(slug),
  };
}

/**
 * @param {{ pecaId: number, data?: string, tarefa?: string, avisarClickUp?: boolean, cards?: number[]|null }} pedido
 * @param {object} [deps]  troca o Drive, o ClickUp e as peças (o lote passa a pasta já resolvida e o nome já lido)
 * @param {object} [ganchos]
 * @param {(destino) => void} [ganchos.aoDestino]  a pasta achada (a CLI imprime o caminho)
 * @param {(lista) => void|Promise<void>} [ganchos.conferir]  IMEDIATAMENTE antes do primeiro arquivo subir;
 *   lançar aqui = nada sobe (o lote confere o sha1 do aprovado — "o que se vê é o que sobe")
 * @param {(peca, enviado) => void} [ganchos.aoEnviar]  cada arquivo que subiu
 * @returns {Promise<{ caminho, link, arquivos, cards, sobrando, substituiu, tarefa, ciclo }>}
 */
async function enviarPeca({ pecaId, data, tarefa, avisarClickUp = true, cards = null }, deps = {}, ganchos = {}) {
  const d = { ...depsPadrao(), ...deps };
  const p = d.porId(pecaId);
  if (!p) throw new Error(`peça ${pecaId} não existe`);
  // A data da pasta é a de POSTAGEM quando ela existe, não a de hoje: a arte de sexta feita na quarta
  // pertence à pasta de sexta, que é onde a copy vai procurar.
  const quando = data || p.data_postagem || d.hoje();

  // Fora do espaço principal (Story 10.4): sem ClickUp, e a arte vai para a pasta do espaço, em "<data> <título>"
  const espaco = d.espacoDoCliente(p.slug);
  if (espaco && espaco.clickup === false) {
    // o Drive pela conta Google DO ESPAÇO (26/10/2026): a do espaço principal não enxerga a pasta pessoal — e o que
    // o chamador trocou (o lote, os testes) continua valendo por cima
    const dc = d.driveDaConta(espaco.slug);
    const doEspaco = { ...d, resolverDestinoDoEspaco: dc.resolverDestinoDoEspaco, enviarArquivo: dc.enviarArquivo, linkDaPasta: dc.linkDaPasta, listarPasta: dc.listarPasta, ...deps };
    return enviarNoEspaco({ p, espaco, quando, cards, demanda: tarefa || p.clickup_task_id || null }, doEspaco, ganchos);
  }

  const destino = d.resolverDestino(p.cliente_nome, quando);
  if (ganchos.aoDestino) ganchos.aoDestino(destino);
  // O nome no padrão do plugin do Figma (29/09/2026): a refação substitui em vez de duplicar.
  // a demanda do Cadu (`ad:…`) não é tarefa do ClickUp: não se lê o nome dela lá, nem se avisa ninguém
  const pedida = tarefa || p.clickup_task_id;
  const idDaTarefa = require('./demandas-do-design.js').ehDoDesign(pedida) ? null : pedida;
  // 🔴 Sem o nome da tarefa a peça subiria com OUTRO nome, ao lado da versão anterior — um
  // duplicado em silêncio, e a copy abriria a velha (08/10/2026, QA). Melhor parar e dizer.
  let nomeDaTarefa = null;
  if (p.tipo !== 'carrossel' && idDaTarefa) {
    try {
      nomeDaTarefa = await d.nomeDaTarefa(idDaTarefa);
    } catch (e) {
      throw new Error(`não li o nome da tarefa no ClickUp (${e.message}) — sem ele a arte subiria com outro nome, ao lado da anterior. Nada foi enviado; tente de novo.`);
    }
  }
  // Carrossel: TODOS os quadros (29/09/2026 — só o último subia).
  // Só os cards escolhidos (08/10/2026, "alterei o card 3 e 5, aí eu seleciono eles e envia"): os
  // outros nem sobem nem são marcados — ficam no Drive como estavam.
  const parcial = p.tipo === 'carrossel' && Array.isArray(cards) && cards.length > 0;
  const lote = d.paraEnviar(pecaId, parcial ? cards : null);
  if (!lote.length) throw new Error('nenhum dos cards escolhidos foi gerado — gere o carrossel antes de enviar');
  const enviados = parcial ? lote.map((q) => Number(q.quadro)).sort((a, z) => a - z) : null;
  if (ganchos.conferir) await ganchos.conferir(lote);
  let substituiu = false;
  for (const q of lote) {
    const nome = d.nomeNoDrive({ tipo: q.tipo, quadro: q.quadro, nomeDaTarefa, arquivo: q.arquivo_path });
    const enviado = d.enviarArquivo(q.arquivo_path, destino.pasta.id, { nome });
    substituiu = substituiu || enviado.substituiu;
    if (ganchos.aoEnviar) ganchos.aoEnviar(q, enviado);
  }
  const link = d.linkDaPasta(destino.pasta.id);
  for (const q of lote) d.marcarEnviada(q.id, link);
  // Carrossel inteiro que ficou MENOR que o que já estava na pasta (08/10/2026): os "Card N" de
  // número maior são de uma versão anterior. Não apago arquivo do Drive do cliente por conta
  // própria — aviso quais são, para ele tirar.
  let sobrando = [];
  if (p.tipo === 'carrossel' && !parcial) {
    try {
      sobrando = d.listarPasta(destino.pasta.id)
        .map((f) => ({ nome: f.name, n: Number(/^\d+ - Card (\d+)\.(png|mp4)$/i.exec(f.name || '')?.[1]) }))
        .filter((f) => f.n > lote.length)
        .sort((a, z) => a.n - z.n)
        .map((f) => f.nome);
    } catch { /* a listagem é só para o aviso: o envio já foi */ }
  }

  let ciclo = null;
  if (avisarClickUp && idDaTarefa) {
    ciclo = await d.fecharCiclo(idDaTarefa, { pasta: link, arquivos: lote.length, cards: enviados });
  }

  return {
    caminho: destino.caminho,
    link,
    arquivos: lote.length,
    cards: enviados,
    sobrando,
    substituiu,
    tarefa: idDaTarefa || null,
    ciclo,
  };
}

/** O título do post: o primeiro texto da copy do primeiro card (sem o card do autor). */
function tituloDaPeca(valores) {
  const v = (valores || []).find((x) => x?.valor && String(x.valor).trim() && !/^autor_|^foto/.test(x.slot || ''));
  return v ? String(v.valor).replace(/\s+/g, ' ').trim() : '';
}

/**
 * O envio num espaço fora do espaço principal: a mesma conferência e o mesmo "substitui em vez de duplicar", sem
 * ClickUp (nem o nome da tarefa, nem o comentário). Sem pasta no espaço, nada sobe e a mensagem diz onde
 * configurar.
 */
async function enviarNoEspaco({ p, espaco, quando, cards, demanda }, d, ganchos) {
  if (!espaco.drive?.pasta) {
    throw new Error(`o espaço "${espaco.nome || espaco.slug}" ainda não tem pasta do Drive — no alto do painel, clique no espaço → "Editar espaços" → cole o link da pasta. Nada foi enviado.`);
  }
  const parcial = p.tipo === 'carrossel' && Array.isArray(cards) && cards.length > 0;
  const lote = d.paraEnviar(p.id, parcial ? cards : null);
  if (!lote.length) throw new Error('nenhum dos cards escolhidos foi gerado — gere o carrossel antes de enviar');
  const primeiro = lote.length > 1 || parcial ? d.porId(lote[0].id) || p : p;
  const titulo = tituloDaPeca(primeiro.valores) || tituloDaPeca(p.valores) || p.cliente_nome;
  const destino = d.resolverDestinoDoEspaco(espaco.drive.pasta, quando, titulo, espaco.nome || espaco.slug);
  if (ganchos.aoDestino) ganchos.aoDestino(destino);
  if (ganchos.conferir) await ganchos.conferir(lote);
  // a peça única leva o título no nome ("título.png"); o carrossel, "NN - Card N"
  const nomeDe = (q) => (q.tipo === 'carrossel' ? d.nomeNoDrive({ tipo: q.tipo, quadro: q.quadro, nomeDaTarefa: null, arquivo: q.arquivo_path }) : `${titulo.replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 80)}${/\.mp4$/i.test(q.arquivo_path) ? '.mp4' : '.png'}`);
  let substituiu = false;
  for (const q of lote) {
    const enviado = d.enviarArquivo(q.arquivo_path, destino.pasta.id, { nome: nomeDe(q) });
    substituiu = substituiu || enviado.substituiu;
    if (ganchos.aoEnviar) ganchos.aoEnviar(q, enviado);
  }
  // o origem.json, DEPOIS das artes (quem lê a pasta nunca o acha sem a arte): o post inteiro, mesmo
  // quando só alguns cards subiram. Falhar aqui não desfaz o envio: o calendário cai na data + título.
  let origem = true;
  let avisoDaOrigem = null;
  const todos = parcial ? d.paraEnviar(p.id, null) : lote;
  const json = origemDoPost({ peca: p, espaco: espaco.slug, demanda, data: quando, titulo, cards: todos.map((q) => ({ n: Number(q.quadro) || 1, arquivo: nomeDe(q) })), agora: d.agora() });
  const tmp = path.join(os.tmpdir(), `biel-origem-${process.pid}-${Date.now()}.json`);
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(json, null, 2)}\n`);
    d.enviarArquivo(tmp, destino.pasta.id, { nome: 'origem.json' });
  } catch (e) {
    origem = false;
    avisoDaOrigem = `a arte foi, mas o origem.json não subiu (${e.message}) — o calendário vai casar pela data e o título`;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  const link = d.linkDaPasta(destino.pasta.id);
  for (const q of lote) d.marcarEnviada(q.id, link);
  return {
    origem,
    avisoDaOrigem,
    caminho: destino.caminho,
    link,
    arquivos: lote.length,
    cards: parcial ? lote.map((q) => Number(q.quadro)).sort((a, z) => a - z) : null,
    sobrando: [],
    substituiu,
    tarefa: null,
    ciclo: null,
    espaco: espaco.slug,
  };
}

/**
 * O origem.json da pasta do post (contrato `angeloia-origem` v1, o nome que o Cadu lê): o que
 * o calendário do Design e o do 3D precisam para casar a arte com o post certo, sem adivinhar por data e
 * título. `demanda` só quando a peça veio de uma demanda do app de Design (`ad:<espaço>:<id>`).
 */
function origemDoPost({ peca, espaco, demanda = peca.clickup_task_id, data, titulo, arquivos = [], cards = arquivos.map((arquivo, i) => ({ n: i + 1, arquivo })), agora = new Date() }) {
  const doDesign = require('./demandas-do-design.js').lerId(demanda);
  return {
    contrato: 'angeloia-origem',
    versao: 1,
    demanda: doDesign ? { de: 'app-design', id: doDesign.id, noBiel: String(demanda) } : null,
    espaco,
    cliente: { slug: peca.slug, nome: peca.cliente_nome },
    formato: peca.tipo,
    data,
    titulo,
    cards,
    enviadoEm: agora.toISOString(),
  };
}

module.exports = { enviarPeca, tituloDaPeca, origemDoPost };
