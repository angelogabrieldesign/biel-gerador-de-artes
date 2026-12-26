'use strict';

/**
 * As fotos de uma demanda preparada pelo lote (Story 9.1a, Epic 009, 20/10/2026), sem a tela.
 *
 * A ordem é a do ESTÚDIO (`puxarDemandaDeFato`), não a do épico — o épico lista a pasta antes do
 * lado a lado; o código faz o lado a lado primeiro nas peças que não são carrossel. Vale o código:
 * o objetivo é uma regra só para estúdio e lote (Dev Notes da 9.1a).
 *
 *   1. a foto que a copy apontou: a de cada card, e a geral para os cards sem a sua;
 *   2. o lado a lado da copy (peça que não é carrossel) — vence a foto geral, como na tela;
 *   3. "usar as fotos dessa pasta" — só quando a copy PEDE (e não apontou foto): sorteio sem
 *      repetir, evitando as já usadas por outras peças do cliente e as já postas NESTE lote;
 *   4. o acervo classificado do cliente, NUNCA paciente (`fotos.escolherFotos`), uma por card.
 *
 * 🔴 Pasta de material genérica da tarefa (o link de pasta sem o "usar as fotos dessa pasta") NÃO
 * entra: costuma trazer o antes e depois, e o Drive não diz se a foto é de paciente. Decisão
 * provisória do orquestrador em 20/10/2026, registrada pelo @po — caminho seguro até ele decidir.
 *
 * Foto que o APP escolheu (3 e 4) sai com `escolhidaPeloApp: true`, a origem e o nome: é o selo
 * "foto escolhida pelo app" que a 9.3 mostra. A da copy não leva selo. Card "só texto" não recebe.
 *
 * IO por `deps` (baixar, listar a pasta, metadados, já usadas, acervo): o teste não fala com o Drive.
 */

const material = require('./material.js');
const fotos = require('./fotos.js');
const sorteio = require('./sorteio-fotos.js');
const fotoVaga = require('./foto-vaga.js');

/**
 * @param {object} e
 * @param {object} e.demanda   o de `clickup.lerDemanda`
 * @param {{id:number, slug:string}} e.cliente
 * @param {boolean} e.carrossel
 * @param {boolean[]} e.soTexto   um por card (no carrossel); peça única = [false]
 * @param {({tipo:'cliente'|'fora', texto:string}|null)[]} [e.fotoPedida]  o que a copy pede de foto, um por card
 *   (21/10/2026): `fora` → a imagem-espaço "FOTO A DEFINIR", nunca foto do cliente
 * @param {{acervo:Set, drive:Set}} [e.lote]  o que este lote já escolheu (acumula aqui)
 * @returns {{ cards: (object|null)[], ladoALado: object|null, avisos: string[], mapaDoDrive: object }}
 */
function escolherFotosDaDemanda({ demanda, cliente, carrossel, soTexto, fotoPedida = [], lote = { acervo: new Set(), drive: new Set() } }, deps = {}) {
  const d = {
    baixarFoto: fotos.daDemanda,
    metadados: (id) => require('./drive.js').metadados(id),
    listarArquivos: (url) => material.arquivosDoLink(url),
    jaUsadas: fotos.jaUsadas,
    escolherFotos: fotos.escolherFotos,
    aleatorio: Math.random,
    ...deps,
  };
  const n = soTexto.length;
  const cards = new Array(n).fill(null);
  const avisos = [];
  const mapaDoDrive = {};
  const precisa = () => cards.map((c, i) => (!c && !soTexto[i] ? i : -1)).filter((i) => i >= 0);

  // 0 — o card que pede imagem de FORA (IA, banco, outra pessoa): a imagem-espaço, antes de tudo, para
  // nenhuma regra abaixo pôr ali a foto do cliente (21/10/2026)
  for (const [i, p] of (fotoPedida || []).entries()) {
    if (i >= n || soTexto[i] || p?.tipo !== 'fora') continue;
    cards[i] = { valor: fotoVaga.CAMINHO, caminho: fotoVaga.CAMINHO, de: 'espaço para a foto', escolhidaPeloApp: false, nome: 'foto-vaga.png', vaga: p.texto, porque: `a copy pede "${p.texto}" — o espaço fica para você pôr a foto` };
    avisos.push(`card ${i + 1}: a copy pede "${p.texto}" — deixei o espaço "FOTO A DEFINIR" para você pôr a foto`);
  }

  // 1 — a da copy, card a card (só imagem, até 30 MB — a mesma regra do canal `demanda`)
  const porCard = carrossel ? material.fotosDosCards(demanda, d, avisos) : null;
  let algumaDoCard = false;
  for (const [i, caminho] of (porCard || []).entries()) {
    if (!caminho || i >= n || soTexto[i]) continue;
    algumaDoCard = true;
    const id = demanda.fotosDosQuadros[i];
    mapaDoDrive[caminho] = id;
    cards[i] = { valor: caminho, caminho, de: 'copy (foto do card)', escolhidaPeloApp: false, nome: nomeDe(caminho), porque: 'a copy apontou esta foto para o card' };
  }
  // 🔴 Antes de baixar, o Drive diz o que o arquivo é (20/10/2026, prova real da 9.1a): a "foto" da
  // copy de uma capa do Dr. Rô era um vídeo de 62 MB, baixado e passado ao render como foto.
  // Mesma regra da foto do card: só IMAGEM de até 30 MB entra sozinha; o resto fica para o estúdio.
  const naoEFoto = (fileId, rotulo) => {
    try {
      const meta = d.metadados(fileId);
      if (!/^image\//.test(meta.mimeType || '')) return `${rotulo} é ${meta.mimeType || 'de tipo desconhecido'}, não foto`;
      if (Number(meta.size) > material.MAIOR_FOTO_DE_CARD) return `${rotulo} tem ${Math.round(meta.size / 1048576)} MB — não baixei`;
      return null;
    } catch (e) {
      return `não consegui conferir ${rotulo} no Drive (${e.message})`;
    }
  };
  const recusaGeral = demanda?.foto?.fileId ? naoEFoto(demanda.foto.fileId, 'o link de foto da copy') : null;
  if (recusaGeral) avisos.push(`${recusaGeral} — fui adiante na ordem das fotos`);
  const geral = recusaGeral ? null : material.fotoDaCopy(demanda, { baixarFoto: d.baixarFoto, medidas: () => null });
  if (geral?.erro) avisos.push(`a foto que a copy escolheu não baixou (${geral.erro})`);
  else if (!geral && demanda?.foto?.anexo) avisos.push(`a copy anexou "${demanda.foto.nome || 'uma imagem'}" na tarefa — anexo ainda não entra sozinho`);
  if (geral?.caminho) {
    if (demanda.foto.fileId) mapaDoDrive[geral.caminho] = demanda.foto.fileId;
    for (const i of precisa()) {
      cards[i] = { valor: geral.caminho, caminho: geral.caminho, de: 'copy', escolhidaPeloApp: false, nome: nomeDe(geral.caminho), porque: `a copy apontou esta foto (${geral.de})` };
    }
  }

  // 2 — o lado a lado (só peça única)
  let ladoALado = null;
  const recusaLado = !carrossel && demanda?.ladoALado
    ? naoEFoto(demanda.ladoALado.esquerda.fileId, 'a foto da esquerda do lado a lado') || naoEFoto(demanda.ladoALado.direita.fileId, 'a foto da direita do lado a lado')
    : null;
  if (recusaLado) avisos.push(`${recusaLado} — sem lado a lado`);
  if (!carrossel && demanda?.ladoALado && !recusaLado) {
    const l = material.fotosLadoALadoDaCopy(demanda, { baixarFoto: d.baixarFoto });
    if (l?.esquerda) {
      ladoALado = { modo: l.modo === 'rosto' ? 'rosto' : 'lado', esquerda: l.esquerda, direita: l.direita };
      mapaDoDrive[l.esquerda] = demanda.ladoALado.esquerda.fileId;
      mapaDoDrive[l.direita] = demanda.ladoALado.direita.fileId;
      cards[0] = { valor: l.esquerda, caminho: l.esquerda, de: 'copy (lado a lado)', escolhidaPeloApp: false, nome: nomeDe(l.esquerda), porque: `a copy pediu lado a lado (${ladoALado.modo === 'rosto' ? 'metade do rosto de cada foto' : 'as duas fotos inteiras'})` };
    } else if (l?.erro) {
      avisos.push(`não baixei as fotos do lado a lado: ${l.erro}`);
    }
  }

  // 3 — a pasta que a copy mandou usar (a tela só sorteia quando a copy não apontou foto nenhuma)
  if (demanda?.fotosDaPasta?.url && !ladoALado && !geral?.caminho && !algumaDoCard && precisa().length) {
    try {
      const imagens = d.listarArquivos(demanda.fotosDaPasta.url).filter((a) => a.tipo === 'imagem');
      if (!imagens.length) throw new Error('a pasta da copy não tem foto');
      const usadas = d.jaUsadas(cliente.slug, demanda.id) || {};
      const alvos = precisa();
      const sorteadas = sorteio.sortear(imagens, alvos.length, { usadas, evitar: [...lote.drive], aleatorio: d.aleatorio });
      for (const [j, f] of sorteadas.entries()) {
        const caminho = d.baixarFoto(demanda.id, f.id, f.nome);
        mapaDoDrive[caminho] = f.id;
        lote.drive.add(f.id);
        const ressalva = f.jaUsada ? ` — já usada em outra peça (${String(f.jaUsada.quando || '').slice(0, 10)})` : f.repetidaAqui ? ' — repetida: a pasta tem menos fotos que cards' : '';
        cards[alvos[j]] = { valor: caminho, caminho, de: 'pasta da copy', escolhidaPeloApp: true, nome: f.nome, driveId: f.id, porque: `sorteada da pasta da copy${ressalva}` };
      }
      if (sorteadas.some((f) => f.repetidaAqui)) avisos.push(`a pasta da copy tem ${imagens.length} foto(s) para ${alvos.length} card(s): repeti`);
      const jaUsadasAqui = sorteadas.filter((f) => f.jaUsada);
      if (jaUsadasAqui.length) avisos.push(`${jaUsadasAqui.length} foto(s) da pasta já usada(s) em outra peça: ${jaUsadasAqui.map((f) => f.nome).join(', ')}`);
    } catch (e) {
      avisos.push(`a pasta da copy não serviu (${e.message}) — fui ao acervo do cliente`);
    }
  }

  // 4 — o acervo: classificada, nunca paciente; uma diferente por card, sem repetir o lote
  const faltam = precisa();
  if (faltam.length) {
    let escolhidas = d.escolherFotos(cliente.id, faltam.length, { evitar: [...lote.acervo] });
    if (escolhidas.length < faltam.length) {
      // o lote já usou as livres: repete foto de outra demanda do lote antes de deixar card vazio
      const mais = d.escolherFotos(cliente.id, faltam.length, { evitar: escolhidas.map((f) => f.id) });
      if (mais.length) avisos.push('o acervo do cliente acabou neste lote: repeti foto de outra demanda do lote');
      escolhidas = [...escolhidas, ...mais].slice(0, faltam.length);
    }
    if (!escolhidas.length) {
      avisos.push('sem foto: escolha no Material da tarefa (o acervo do cliente não tem foto classificada)');
    } else {
      if (escolhidas.length < faltam.length) avisos.push(`o acervo do cliente tem ${escolhidas.length} foto(s) para ${faltam.length} card(s): repeti`);
      for (const [j, i] of faltam.entries()) {
        const f = escolhidas[j % escolhidas.length];
        lote.acervo.add(Number(f.id));
        cards[i] = { valor: String(f.id), caminho: f.arquivo_path, fotoId: f.id, de: 'acervo do cliente', escolhidaPeloApp: true, nome: nomeDe(f.arquivo_path), porque: 'acervo do cliente: classificada, não é de paciente, a sem uso há mais tempo' };
      }
    }
  }

  return { cards, ladoALado, avisos, mapaDoDrive };
}

const nomeDe = (p) => String(p || '').split(/[\\/]/).pop();

module.exports = { escolherFotosDaDemanda };
