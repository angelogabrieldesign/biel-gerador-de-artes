'use strict';

/**
 * As opções: o mesmo material em todos os modelos que servem para ele (Story 1.2, Epic 001,
 * 23/09/2026).
 *
 * É o objetivo que ele deu ao app — "ter modelos pré-prontos e gerar com o material
 * disponível": a demanda chega, e em vez de escolher o modelo às cegas e reajustar tudo a
 * cada troca, ele vê a peça pronta em cada um e escolhe olhando.
 *
 * Opção NÃO é peça. Não entra na tabela `peca`, não gasta foto do rodízio e sobrescreve a
 * rodada anterior: quem vira peça é a que ele abrir no estúdio e gerar. Se a opção
 * registrasse, cinco prévias de uma demanda virariam cinco "peças geradas" no painel.
 *
 * Cada opção mostra o modelo COMO ELE É — sem enquadramento, corpo ou cor escolhidos à mão.
 * O ajuste fino continua sendo trabalho do estúdio.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const modelos = require('./modelos.js');
const render = require('./render.js');
const base = require('./store/base.js');
const fotos = require('./fotos.js');
const material = require('./material.js');

const PASTA = require('./pastas.js').saida('opcoes');

/**
 * Os modelos que servem para este cliente: ativos, do tipo pedido, universais ou nascidos
 * para ele. Modelo `brand_bound` de outro cliente tem a cara do outro — nunca entra.
 */
function servePara(modelo, clienteId) {
  // o dono é o slug (13/10/2026); o id conferido é o deste computador
  const slug = base.consultarUm('SELECT slug FROM cliente WHERE id = ?', clienteId)?.slug;
  if (!modelo.dono) {
    // o espaço do cliente (Epic 010): o modelo de outro espaço não entra
    const espacos = require('./espacos.js');
    if (slug && !espacos.serve(modelo, espacos.doCliente(slug))) return false;
    return modelo.amarracao !== 'brand_bound' || modelo.criado_para === clienteId;
  }
  return slug === modelo.dono;
}

function compativeis(clienteId, tipo = 'capa') {
  modelos.sincronizar();
  return modelos
    .listar({ tipo })
    .filter((m) => servePara(m, clienteId))
    .map((m) => modelos.porCodigo(m.codigo))
    .filter(Boolean);
}

/** A pasta desta rodada: a tarefa, ou o cliente + um resumo da frase e da foto. */
function chaveDa(m) {
  if (m.tarefa?.id) return require('./pastas.js').nomeDaTarefa(m.tarefa.id);
  const resumo = crypto
    .createHash('sha1')
    .update(`${m.frase || ''}|${m.foto?.caminho || ''}`)
    .digest('hex')
    .slice(0, 8);
  return `${m.cliente.slug}-${resumo}`;
}

/** O que a medição do render diz sobre a opção. */
function avaliar(medidas) {
  const ajustes = medidas?.ajustes || [];
  const slots = medidas?.slots || [];
  const coube = !ajustes.some((a) => a.coube === false) && !slots.some((s) => s.transbordou || s.forae);
  // Fonte trocada em silêncio é o defeito que o gerador inteiro existe para evitar.
  const fonteTrocada = (medidas?.fontes || []).some((f) => f.disponivel === false);
  const ajustado = ajustes.some((a) => a.para < a.de);
  return { coube, fonteTrocada, ajustado, ajustes };
}

/**
 * O render de UM modelo (Story 9.1a, 20/10/2026): extraído de `gerarOpcoes` para a opção e o lote
 * usarem o mesmo laço. `telas` = uma por PNG (um por card no carrossel), cada uma com `valores`,
 * `fotoPath` e, se quem chama quiser, mais campos do `montarHtml` em `extra` (o lote passa o corte
 * e o "só texto"; a opção não passa nada — mostra o modelo COMO ELE É). O navegador vem de fora:
 * um para a rodada inteira, nunca um por modelo ou por demanda.
 * → { arquivos, avisos (os do 1º card), nota: { coube, fonteTrocada, ajustado, ajustes } }
 */
async function renderizarModelo({ modelo, clienteId, telas, carrossel = false, destino, navegador, nomeArquivo }, deps = {}) {
  const d = {
    renderizar: render.renderizar,
    montarHtml: render.montarHtml,
    lerTemplate: (arquivo) => fs.readFileSync(arquivo, 'utf8'),
    ...deps,
  };
  const templateHtml = d.lerTemplate(modelo.html_path);
  const arquivos = [];
  const avisos = [];
  const medidas = [];
  for (const [i, tela] of telas.entries()) {
    const ultimo = i === telas.length - 1;
    const { html, avisos: doHtml } = d.montarHtml({
      clienteId,
      templateHtml,
      largura: modelo.largura,
      altura: modelo.altura,
      fotoPath: tela.fotoPath,
      valores: tela.valores,
      // A seta de arrastar some no último quadro — mesma regra do gerar-carrossel.
      classes: carrossel && ultimo ? 'sem-seta' : '',
      escolhas: modelo.escolhas,
      layout: modelo.layout,
      elementos: modelo.elementos,
      posicoes: modelo.posicoes,
      estilos: modelo.estilos,
      quadro: carrossel ? { atual: i + 1, total: telas.length } : null,
      ...(tela.extra || {}),
    });
    if (i === 0) avisos.push(...(doHtml || []));
    const nome = nomeArquivo ? nomeArquivo(i) : carrossel ? `${modelo.codigo}-${String(i + 1).padStart(2, '0')}.png` : `${modelo.codigo}.png`;
    const r = await d.renderizar({
      html,
      largura: modelo.largura,
      altura: modelo.altura,
      saida: path.join(destino, nome),
      navegador,
    });
    arquivos.push(r.arquivo);
    medidas.push(r.medidas);
  }
  // A peça só "coube" se TODOS os quadros couberem; fonte trocada em um já reprova.
  const notas = medidas.map(avaliar);
  return {
    arquivos,
    avisos,
    nota: {
      coube: notas.every((n) => n.coube),
      fonteTrocada: notas.some((n) => n.fonteTrocada),
      ajustado: notas.some((n) => n.ajustado),
      ajustes: notas.flatMap((n) => n.ajustes),
    },
  };
}

/**
 * Renderiza o material em cada modelo compatível, com UM navegador para todos.
 * `deps` existe para o teste contar navegadores e simular medições.
 */
async function gerarOpcoes(m, { tipo = 'capa', pasta } = {}, deps = {}) {
  const d = {
    // No app o PNG sai pela janela do Electron (render.temMotor): nenhum navegador a abrir.
    abrirNavegador: async () => (render.temMotor() ? null : require('playwright').chromium.launch()),
    renderizar: render.renderizar,
    montarHtml: render.montarHtml,
    versaoParaRender: fotos.versaoParaRender,
    lerTemplate: (arquivo) => fs.readFileSync(arquivo, 'utf8'),
    compativeis,
    ultimoModelo: (clienteId, t) => require('./pecas.js').ultimoModelo(clienteId, t),
    ...deps,
  };

  const lista = d.compativeis(m.cliente.id, tipo);
  // Carrossel com os cards da copy: a opção é o carrossel INTEIRO em cada modelo (Story 1.6).
  const quadros = tipo === 'carrossel' && m.quadros?.length ? m.quadros : null;
  const destino = pasta || path.join(PASTA, chaveDa(m));

  const entradas = lista.map((modelo) => {
    if (!quadros) {
      return {
        modelo: { codigo: modelo.codigo, nome: modelo.nome, largura: modelo.largura, altura: modelo.altura },
        fonte: modelo,
        ...material.preencher(modelo, m),
        arquivo: null,
        arquivos: [],
        coube: false,
        fonteTrocada: false,
        ajustado: false,
        ajustes: [],
      };
    }
    // Quadro vazio (card só de instrução) sai sem texto — o quadro existe na sequência; o
    // "obrigatório" do texto não pode derrubar o carrossel inteiro por causa dele.
    const porQuadro = quadros.map((q) => material.preencher(modelo, { ...m, frase: q || null }));
    const problemas = porQuadro.every((p) => p.problemas.length) ? porQuadro[0].problemas : [];
    return {
      modelo: { codigo: modelo.codigo, nome: modelo.nome, largura: modelo.largura, altura: modelo.altura },
      fonte: modelo,
      valores: porQuadro[0].valores,
      quadros: porQuadro.map((p) => p.valores),
      problemas,
      avisos: porQuadro.flatMap((p, i) => p.avisos.map((a) => `quadro ${i + 1}: ${a}`)),
      arquivo: null,
      arquivos: [],
      coube: false,
      fonteTrocada: false,
      ajustado: false,
      ajustes: [],
    };
  });
  const renderizaveis = entradas.filter((e) => !e.problemas.length);
  if (renderizaveis.length) {
    // A foto é a mesma em todas: reduzir uma vez só (é um `sips` por chamada).
    const preparada = m.foto?.caminho ? d.versaoParaRender(m.foto.caminho) : { caminho: null };
    if (preparada.aviso) for (const e of renderizaveis) e.avisos.push(preparada.aviso);

    // A foto de cada card (Story 1.6), reduzida uma vez por arquivo e não uma por modelo.
    const reduzidas = new Map();
    const fotoDoQuadro = (i) => {
      const propria = m.fotosQuadros?.[i];
      if (!propria) return preparada.caminho;
      if (!reduzidas.has(propria)) reduzidas.set(propria, d.versaoParaRender(propria).caminho);
      return reduzidas.get(propria);
    };

    const navegador = await d.abrirNavegador();
    try {
      for (const e of renderizaveis) {
        // Um PNG por quadro no carrossel; um só nas outras peças.
        const telas = (e.quadros || [e.valores]).map((valores, i) => ({ valores, fotoPath: e.quadros ? fotoDoQuadro(i) : preparada.caminho }));
        const r = await renderizarModelo({ modelo: e.fonte, clienteId: m.cliente.id, telas, carrossel: !!e.quadros, destino, navegador }, d);
        e.avisos.push(...r.avisos);
        e.arquivos.push(...r.arquivos);
        e.arquivo = e.arquivos[0];
        Object.assign(e, r.nota);
      }
    } finally {
      await navegador?.close();
    }
  }

  // O layout da última peça deste cliente vai para o fim da grade, marcado (Story 1.7): o feed
  // não pode ter cara de template. Entre as outras, a ordem do catálogo continua.
  const ultimo = d.ultimoModelo(m.cliente.id, tipo);
  for (const e of entradas) e.repetida = e.modelo.codigo === ultimo;
  const ordenadas = [...entradas.filter((e) => !e.repetida), ...entradas.filter((e) => e.repetida)];
  return ordenadas.map(({ fonte, ...resto }) => resto);
}

module.exports = { PASTA, servePara, compativeis, gerarOpcoes, renderizarModelo, avaliar };
