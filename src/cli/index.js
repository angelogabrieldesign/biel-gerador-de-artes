#!/usr/bin/env node
'use strict';

/**
 * A CLI é o sistema. A tela (Electron, quando vier) desenha o que daqui sai e não
 * decide nada que estes comandos não decidam — convenção dos apps do autor, e é o que
 * garante que o gerador continue funcionando quando a interface quebrar.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const base = require('../core/store/base.js');
const importar = require('../core/importar.js');
const render = require('../core/render.js');
const fotosAcervo = require('../core/fotos.js');
const modelos = require('../core/modelos.js');
// os modelos de fábrica vão para a pasta de dados do usuário (o HTML sempre; o JSON só se faltar), como no app
// (com GERADOR_TEMPLATES, quem chamou escolheu a pasta dos modelos: os testes; aí não se copia nada)
if (!process.env.GERADOR_TEMPLATES) {
  try { modelos.instalarModelosDoApp(require('../core/pastas.js').modelosDeFabrica()); } catch { /* a pasta de dados ainda não existe: o comando cria */ }
}
const pecas = require('../core/pecas.js');
const drive = require('../core/drive.js');
const clickup = require('../core/clickup.js');
const tempo = require('../core/tempo.js');
const material = require('../core/material.js');
const previa = require('../core/previa.js');

// sem --de, a pasta exemplo/ do repositório (onde mora a Padaria Aurora, o cliente de exemplo)
const BRANDS_PADRAO = path.join(__dirname, '..', '..', 'exemplo');

/**
 * A biblioteca da marca (20/10/2026, Story 8.32): selos, CTAs e assinaturas guardados para levar a
 * qualquer card. CLI primeiro (Constitution, Art. I): o mesmo núcleo e as mesmas frases da tela.
 *   biblioteca <cliente>|--geral --listar [--json]
 *   biblioteca <cliente>|--geral --adicionar "<nome>" --de <modelo> --elementos el-a,el-b
 *   biblioteca <cliente>|--geral --adicionar "<nome>" --imagem <arquivo>
 *   biblioteca <cliente>|--geral --renomear "<nome>" --para "<novo>"
 *   biblioteca <cliente>|--geral --remover "<nome>"
 */
function cmdBiblioteca(alvo, o) {
  const bib = require('../core/biblioteca-da-marca.js');
  const texto = (v) => (v === true || v === undefined ? '' : String(v));
  if (!o.geral && !alvo) throw new Error('use: biblioteca <cliente>|--geral --listar|--adicionar|--renomear|--remover … (ver ajuda)');
  const onde = o.geral ? { geral: true } : { cliente: alvo };
  const parte = o.geral ? 'geral' : alvo;
  if (o.adicionar) {
    let elementos;
    if (o.imagem) elementos = [bib.elementoDaImagem(path.resolve(texto(o.imagem)))];
    else if (o.de) elementos = bib.elementosDoModelo(texto(o.de), texto(o.elementos));
    else throw new Error('diga de onde vem: --de <modelo> --elementos el-a,el-b  ou  --imagem <arquivo>');
    const r = bib.guardar(onde, texto(o.adicionar), elementos);
    for (const a of r.avisos) console.log(`  ! ${a}`);
    return console.log(`  ✓ "${r.item.nome}" guardado na biblioteca ${o.geral ? 'geral' : `de ${parte}`} (${r.item.elementos.length} camada(s), ${r.item.largura}×${r.item.altura} px)`);
  }
  if (o.renomear) {
    const r = bib.renomear(onde, texto(o.renomear), texto(o.para));
    return console.log(`  ✓ agora se chama "${r.nome}"`);
  }
  if (o.remover) {
    const r = bib.remover(onde, texto(o.remover));
    return console.log(`  ✓ "${r.nome}" saiu da biblioteca (os cards que já receberam o item ficam como estão)`);
  }
  const itens = bib.listar(onde);
  if (o.json) return console.log(JSON.stringify(itens, null, 2));
  if (!itens.length) return console.log(`\n  A biblioteca ${o.geral ? 'geral' : `de ${parte}`} está vazia. Guarde o primeiro com --adicionar.\n`);
  console.log(`\n  Biblioteca ${o.geral ? 'geral' : `de ${parte}`}:`);
  for (const i of itens) console.log(`    ${i.nome.padEnd(28)} ${String(i.elementos.length).padStart(2)} camada(s)  ${i.largura}×${i.altura} px`);
  console.log('');
}

/**
 * Os modelos de card (Epic 011, 22/10/2026): o layout de UM card de um carrossel do Figma, guardado para
 * trocar o layout de qualquer card no estúdio. Geral ou do cliente (como a biblioteca da marca).
 *   cards <cliente>|--geral --listar [--json]
 *   cards <cliente>|--geral --posicoes <modelo>                 (as posições que dá para guardar)
 *   cards <cliente>|--geral --guardar "<nome>" --de <modelo> --posicao <miolo|capa|final|so-texto|card-N> [--papel corpo|cta|capa|so-texto]
 *   cards <cliente>|--geral --renomear "<nome>" --para "<novo>"
 *   cards <cliente>|--geral --remover "<nome>"
 */
function cmdCards(alvo, o) {
  const mc = require('../core/modelos-de-card.js');
  const texto = (v) => (v === true || v === undefined ? '' : String(v));
  if (o.posicoes) {
    const m = require('../core/modelos.js').porCodigo(texto(o.posicoes));
    if (!m) throw new Error(`modelo ${texto(o.posicoes)} não existe`);
    return console.log(`  ${m.codigo} — ${m.nome}: ${mc.posicoesDoModelo(m).join(', ')}`);
  }
  if (!o.geral && !alvo) throw new Error('use: cards <cliente>|--geral --listar|--guardar|--renomear|--remover … (ver ajuda)');
  const onde = o.geral ? { geral: true } : { cliente: alvo };
  const parte = o.geral ? 'gerais' : `de ${alvo}`;
  if (o.guardar) {
    if (!o.de) throw new Error('diga de onde vem: --de <modelo> --posicao <posição>');
    const r = mc.guardar(onde, texto(o.guardar), { codigo: texto(o.de), posicao: texto(o.posicao) || 'miolo', papel: texto(o.papel) || null });
    return console.log(`  ✓ "${r.nome}" guardado nos modelos de card ${parte} (${r.papel}, ${r.elementos.length} camada(s), campos: ${r.slots.map((x) => x.slot).join(', ') || 'nenhum'}${r.temFoto ? ', com foto' : ', sem foto'})`);
  }
  if (o.renomear) {
    const r = mc.renomear(onde, texto(o.renomear), texto(o.para));
    return console.log(`  ✓ agora se chama "${r.nome}"`);
  }
  if (o.remover) {
    mc.remover(onde, texto(o.remover));
    return console.log(`  ✓ "${texto(o.remover)}" saiu dos modelos de card (os cards que já usam ficam como estão)`);
  }
  const itens = mc.listar(onde);
  if (o.json) return console.log(JSON.stringify(itens, null, 2));
  if (!itens.length) return console.log(`\n  Nenhum modelo de card ${parte}. Guarde o primeiro com --guardar.\n`);
  console.log(`\n  Modelos de card ${parte}:`);
  for (const i of itens) console.log(`    ${i.nome.padEnd(28)} ${i.papel.padEnd(9)} ${String(i.elementos.length).padStart(2)} camada(s)  ${i.temFoto ? 'com foto' : 'sem foto'}  ${i.origem ? `(de ${i.origem.modelo} · ${i.origem.posicao})` : ''}`);
  console.log('');
}

/**
 * Os espaços (Epic 010, Story 10.1):
 *   espacos [--listar] [--json]
 *   espacos --criar "<nome>" [--cor #RRGGBB]
 *   espacos --renomear <espaço> --para "<nome>" [--cor #RRGGBB]
 *   espacos --remover <espaço>                                  (só vazio; o espaço principal não sai)
 *   espacos --cliente <slug> --para <espaço>                    (muda o cliente de espaço)
 *   espacos --modelo <código> --para <espaço|todos>             (o alcance de um modelo)
 *   espacos --biblioteca "<nome>" --para <espaço|todos>         (um item GERAL da biblioteca)
 *   espacos --card "<nome>" --para <espaço|todos>               (um modelo de card GERAL)
 *   espacos --configurar <espaço> [--drive <link>]  (10.4: a pasta do Drive)
 */
function cmdEspacos(o) {
  const espacos = require('../core/espacos.js');
  const texto = (v) => (v === true || v === undefined ? '' : String(v));
  const para = texto(o.para);
  const cor = texto(o.cor) || null;
  if (o.criar) {
    const e = espacos.criar(texto(o.criar), { cor });
    return console.log(`  ✓ espaço "${e.nome}" criado (${e.slug})`);
  }
  if (o.renomear) {
    const e = espacos.renomear(texto(o.renomear), para || null, { cor });
    return console.log(`  ✓ ${e.slug}: "${e.nome}" ${e.cor}`);
  }
  if (o.remover) {
    espacos.remover(texto(o.remover));
    return console.log(`  ✓ espaço "${texto(o.remover)}" apagado`);
  }
  if (o.configurar) {
    const e = espacos.configurar(texto(o.configurar), { drive: o.drive === undefined ? undefined : texto(o.drive) });
    return console.log(`  ✓ ${e.nome}: Drive ${e.drive?.pasta || 'falta configurar'} · ClickUp ${e.clickup && clickup.ligado() ? 'sim' : 'não'}`);
  }
  if (o.cliente) {
    const r = espacos.moverCliente(texto(o.cliente), para);
    return console.log(`  ✓ ${r.cliente} agora é do espaço ${r.espaco}`);
  }
  if (o.modelo) {
    const m = require('../core/modelos.js').definirEspaco(texto(o.modelo), para);
    return console.log(`  ✓ ${m.codigo} — ${m.nome}: ${espacos.rotuloDoAlcance(m.espaco)}`);
  }
  if (o.biblioteca) {
    const i = require('../core/biblioteca-da-marca.js').definirAlcance(texto(o.biblioteca), para);
    return console.log(`  ✓ "${i.nome}" (biblioteca geral): ${espacos.rotuloDoAlcance(i.espaco)}`);
  }
  if (o.card) {
    const i = require('../core/modelos-de-card.js').definirAlcance(texto(o.card), para);
    return console.log(`  ✓ "${i.nome}" (modelo de card geral): ${espacos.rotuloDoAlcance(i.espaco)}`);
  }
  const lista = espacos.listar();
  const modelos = require('../core/modelos.js').listar();
  const comAlcance = lista.map((e) => ({ ...e, modelos: modelos.filter((m) => !m.dono && espacos.alcanceDe(m) === e.slug).length, clientesDoEspaco: espacos.clientesDo(e.slug) }));
  const gerais = modelos.filter((m) => !m.dono && espacos.alcanceDe(m) === espacos.TODOS).length;
  if (o.json) return console.log(JSON.stringify({ espacos: comAlcance, modelosDeTodos: gerais }, null, 2));
  console.log('\n  Espaços:');
  for (const e of comAlcance) console.log(`    ${e.nome.padEnd(26)} ${e.slug.padEnd(18)} ${String(e.clientes).padStart(3)} cliente(s)  ${String(e.modelos).padStart(3)} modelo(s) só dele  · ClickUp ${e.clickup && clickup.ligado() ? 'sim' : 'não'} · Drive ${e.drive?.pasta ? (e.clickup ? 'pasta de cada cliente' : 'pasta do espaço') : 'falta configurar'}`);
  console.log(`\n  Modelos de todos os espaços: ${gerais}\n`);
}

function ajuda() {
  console.log(`
Biel

  clientes                        lista com a prontidão de cada um
  importar <slug> [--de <pasta>]  traz a identidade do design-analysis.yaml
  tokens <slug>                   mostra o DNA visual do cliente
  fontes [--redetectar] [--baixar <família>]
                                  as fontes da marca e de onde cada uma vem;
                                  --baixar traz do Google Fonts os pesos que faltam
  sync [estado | chave [<chave>]] sincroniza com o outro computador (Mac ↔ PC)
  google [entrar | estado | sair] [--espaco <slug>]
                                  o login do Google Drive deste computador, por espaço (sem
                                  --espaco: o espaço principal; o pessoal usa o cliente e a conta pessoais)
  google cliente-pessoal <client_secret.json>
                                  guarda o cliente OAuth pessoal (o do seu Google Cloud)
  modelos [--tipo capa]           os modelos prontos e o que cada um pede
  modelos --layout <codigo>       a posição dos blocos que o editor gravou no modelo
  modelos --salvar-layout <codigo> --json '{"autor":{"x":120}}'
  modelos --limpar-layout <codigo> volta o modelo ao desenho do HTML
  modelos --duplicar <codigo> --nome "..." [--tipo estatico|capa] [--card capa|miolo|final|so-texto|card-N]
                                  uma cópia do modelo para editar (o original fica intacto); com
                                  --tipo, a cópia vira outro tipo, adaptada (do carrossel: --card)
  modelos --tipos <codigo>        para que tipos o modelo pode ser duplicado, e os cards do carrossel
  modelos --do-figma <link> [--ler] [--nome "..."] [--estrutura card-a-card|capa-corpo-final]
          [--cores cliente|fixas] [--fontes cliente|fixas] [--para <slug>]
          [--troca "Fonte do Figma=Fonte instalada"] [--papel <camada>=<papel>] [--assim-mesmo]
                                  modelo a partir do frame do Figma; --para = o dono (vê igual ao Figma).
                                  Confere com o Figma: acima de 6% não fica pronto (--assim-mesmo passa)
  previa <slug> --modelo <codigo> [--card N] [--figma <link>] [--saida <pasta>] [--json]
                                  desenha a peça sem registrar nem enviar: tamanho da letra,
                                  contraste e, com --figma, quanto difere do Figma
  imagem gerar <cliente> "<descrição>" [--modelo <codigo>] [--sim]
                                  gera a foto da peça por IA (Freepik), com a chave do espaço do
                                  cliente; sem --sim só mostra o custo
  modelo conferir <codigo> [<link do Figma>] [--cliente <slug>] [--card N] [--limite N] [--saida <pasta>] [--json]
                                  a trava de fidelidade: o % que o app difere do Figma por card, as
                                  áreas que diferem e a imagem de destaque (sem link: o do modelo)
  pecas                           as últimas peças e se já foram para o Drive
  enviar <peça> [--data AAAA-MM-DD] [--avisar] [--tarefa <id>] [--cards 3,5]
                                  sobe para o Drive; --avisar fecha o ciclo no ClickUp;
                                  --cards sobe só aqueles cards do carrossel
  fotos <slug>                    acervo do cliente e o que falta classificar
  fotos:importar <slug>           baixa as fotos do Drive para o sistema
  classificar <id> --tipo <t>     retrato|equipe|clinica|procedimento|paciente
  gerar <slug> --headline "..." [--modelo tpl-capa-01] [--selo "..."]
               [--foto auto|print|download|<id>|<arquivo>] [--enviar]
               [--zoom 100..300] [--foto-x 0..100] [--foto-y 0..100]
               [--corpo-headline 64] [--corpo-destaque 164] [--corpo-apoio 64]
               [--logo-x 700] [--logo-y 80] [--logo-altura 60] [--sem-seta]
               [--peso-texto 300] [--peso-apoio 700]   (peso da fonte de cada texto)
                                  renderiza a capa no modelo escolhido;
                                  zoom e posição enquadram a foto na capa

  material [<slug>] [--tarefa <id|link>] [--frase "..."] [--foto auto|<id>|<arquivo>]
           [--modelo <codigo>]
                                  o que a peça vai receber (frase, foto, autor) e,
                                  com --modelo, como fica encaixado nele
  opcoes [<slug>] [--tarefa <id|link>] [--frase "..."] [--foto ...] [--tipo capa]
                                  a peça pronta em CADA modelo compatível, de uma vez

  biblioteca <slug>|--geral --listar [--json]
                                  os selos, CTAs e assinaturas guardados (do cliente ou gerais)
  biblioteca <slug>|--geral --adicionar "<nome>" --de <modelo> --elementos el-a,el-b
  biblioteca <slug>|--geral --adicionar "<nome>" --imagem <arquivo>
  biblioteca <slug>|--geral --renomear "<nome>" --para "<novo>"
  biblioteca <slug>|--geral --remover "<nome>"
  espacos [--listar] [--json]                     os espaços (Epic 010) e o que é de cada um
  espacos --criar "<nome>" [--cor #hex]  |  --renomear <espaço> --para "<nome>"  |  --remover <espaço>
  espacos --cliente <slug> --para <espaço>        muda o cliente de espaço
  espacos --modelo <código>|--biblioteca "<nome>"|--card "<nome>" --para <espaço|todos>
  espacos --configurar <espaço> [--drive <link da pasta>]   a pasta do Drive do espaço
                                  o alcance: geral (todos) ou só de um espaço
  cards <slug>|--geral --listar [--json]          modelos de card (Epic 011): o layout de um card
  cards --posicoes <modelo>                       as posições de um carrossel do Figma
  cards <slug>|--geral --guardar "<nome>" --de <modelo> --posicao <posição> [--papel corpo|cta|capa|so-texto]
  cards <slug>|--geral --renomear "<nome>" --para "<novo>"
  cards <slug>|--geral --remover "<nome>"

  demandas [--cliente <slug>] [--ate AAAA-MM-DD] [--tipo carrossel] [--json]
                                  as suas demandas abertas (as 5 listas do painel), com o cliente
                                  casado e se o gerador tem modelo do tipo
  lote preparar <tarefa…>         prepara várias demandas, uma por vez: modelo, texto, fotos, corte
  lote preparar --cliente <slug> --ate AAAA-MM-DD [--tipo …]
                                  e prévia — o estúdio reabre cada uma com "Continuar". Até 20 por
                                  lote; nada vai ao Drive nem ao ClickUp. Ctrl+C: lote interrompido
  lote estado <id>                a fila do lote: situação, motivo, avisos e tempo de cada demanda
  lote continuar <id>             prepara só as que faltam de um lote interrompido ou cancelado
  lote revisar <id>               por demanda: modelo e porquê, avisos, conferência (✕ e ⚠ por card),
                                  selo de foto e a decisão (aprovada, pulada, a rever)
  lote aprovar <id> <tarefa…> [--assim-mesmo]
  lote aprovar <id> --todas-sem-erro
                                  aprova (não envia; volta atrás até o envio). Com erro na
                                  conferência, só com --assim-mesmo, e por tarefa nomeada
  lote desaprovar <id> <tarefa…>  volta a "a rever"
  lote pular <id> <tarefa…>       "não vai neste lote"
  lote refazer <id> <tarefa> [--sim] [--mesmo-modelo] [--motivo "…"]
                                  refaz só aquela com o próximo modelo da regra (as fotos ficam);
                                  --mesmo-modelo relê a copy e mantém modelo e fotos;
                                  --motivo "…" (também em desaprovar e pular) fica no histórico
                                  do lote, e o PNG de antes fica em versoes/
  lote enviar <id> [--avisar] [--falhas]
                                  sobe ao Drive SÓ as aprovadas, uma por vez, e o relatório. Com
                                  --avisar, avisa a copy de cada uma no ClickUp (sem ele, nada é
                                  escrito lá). --falhas tenta de novo as que falharam e as sem
                                  aviso, da etapa em que pararam. Ctrl+C: envio interrompido

Exemplo:
  npm run cli -- gerar drexemplo --headline "O que muda no 3º mês"
`);
}

/** Argumentos no formato --chave valor. */
function opcoes(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) continue;
    const chave = args[i].slice(2);
    const valor = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    // A MESMA opção repetida vira lista: é assim que o carrossel recebe --quadro várias
    // vezes, um por tela (17/09/2026).
    if (chave in o) o[chave] = [].concat(o[chave], valor);
    else o[chave] = valor;
  }
  return o;
}

/** Os quadros de um carrossel: "texto|apoio|foto". Sem --quadro, é uma peça de um quadro só. */
function lerQuadros(o, modelo) {
  const crus = [].concat(o.quadro ?? []).filter((x) => x !== true);
  if (!crus.length) return null;
  const textuais = modelo.slots.filter((x) => x.tipo === 'texto' && x.slot !== 'assinatura').map((x) => x.slot);
  return crus.map((linha, i) => {
    const partes = String(linha).split('|').map((x) => x.trim());
    const valores = {};
    textuais.forEach((slot, k) => { if (partes[k]) valores[slot] = partes[k]; });
    const foto = partes[textuais.length] || null;
    return { numero: i + 1, valores, foto };
  });
}

function cmdClientes() {
  const linhas = base.consultar('SELECT * FROM v_prontidao_cliente ORDER BY nome');
  if (!linhas.length) {
    console.log('Nenhum cliente ainda. Comece com o cliente de exemplo:  npm run exemplo');
    return;
  }
  for (const c of linhas) {
    // O bloqueio vem primeiro porque é o que impede de gerar: fonte sem arquivo
    // faz o navegador trocar a tipografia em silêncio.
    const estado = c.fontes_faltando > 0 ? '○ bloqueado' : c.tokens_cor > 0 ? '● pronto' : '◐ sem DNA';
    console.log(
      `${estado.padEnd(13)} ${c.nome.padEnd(24)} cores ${String(c.tokens_cor).padStart(2)} · ` +
        `tipo ${String(c.tokens_tipo).padStart(2)} · fontes ${c.fontes_amarradas}` +
        (c.fontes_faltando ? `  ⚠ ${c.fontes_faltando} fonte(s) faltando` : ''),
    );
  }
}

function cmdImportar(slug, o) {
  const pasta = o.de || BRANDS_PADRAO;
  const r = importar.importarBrand(slug, pasta);
  console.log(`${r.nome}: ${r.tokens} tokens importados.`);
  if (r.fontesFaltando.length) {
    console.log(`⚠ fonte não encontrada na máquina: ${r.fontesFaltando.join(', ')}`);
    console.log('  Sem o arquivo, a arte sai com a tipografia trocada. Instale antes de gerar.');
  }
}

/**
 * Lista o acervo com a classificação. Foto sem classificação aparece primeiro
 * porque é ela que impede o cliente de gerar com imagem.
 */
/**
 * Lista as fontes da marca e, com --redetectar, procura de novo o arquivo de cada
 * uma na máquina.
 *
 * Existe porque a fonte muda de estado com o tempo: a Instrument Serif do
 * Dr. Exemplo entrou como "google" (servida pela rede) e passa a "sistema" no
 * momento em que o arquivo é instalado — e arquivo local é melhor, porque não
 * depende de rede e é exatamente o mesmo desenho toda vez.
 */
async function cmdFontes(o) {
  // `fontes --baixar "Unbounded"`: os pesos que faltam, do Google Fonts (25/09/2026).
  if (o.baixar) {
    const familia = o.baixar === true ? '' : o.baixar;
    const novos = await require('../core/fontes.js').baixarPesos(familia);
    console.log(novos.length ? `  ✓ ${familia}: ${novos.join(', ')} baixados` : `  ${familia}: nenhum peso novo — já estavam todos`);
    console.log();
  }
  if (o.redetectar) {
    const todas = base.consultar('SELECT id, familia, peso, entrega FROM fonte');
    let trocadas = 0;
    for (const f of todas) {
      const arquivo = importar.localizarFonte(f.familia, f.peso);
      if (arquivo) {
        base.executar(
          "UPDATE fonte SET arquivo_path = ?, entrega = 'sistema' WHERE id = ?",
          arquivo,
          f.id,
        );
        if (f.entrega !== 'sistema') {
          trocadas++;
          console.log(`  ${f.familia} ${f.peso}: agora usa o arquivo da máquina`);
        }
      }
    }
    if (!trocadas) console.log('  nenhuma fonte mudou de estado');
    console.log();
  }

  const linhas = base.consultar(
    `SELECT f.familia, f.peso, f.entrega, f.licenca,
            GROUP_CONCAT(cf.papel) AS papeis
       FROM fonte f
       LEFT JOIN cliente_fonte cf ON cf.fonte_id = f.id
      GROUP BY f.id ORDER BY f.familia, f.peso`,
  );
  for (const f of linhas) {
    const marca =
      f.entrega === 'ausente' ? '⛔ sem arquivo' : f.entrega === 'google' ? '☁ Google' : '✓ na máquina';
    console.log(
      `  ${(f.familia + ' ' + f.peso).padEnd(26)} ${marca.padEnd(16)} ${(f.papeis || '—').padEnd(20)} ${f.licenca}`,
    );
  }
}

function cmdModelos(o) {
  modelos.sincronizar();
  // `modelos --renomear <codigo> --nome "…"` (28/09/2026): troca só o nome do modelo.
  // `modelos --voltar-original <codigo>` (29/09/2026): desfaz as edições do modelo pronto.
  if (o['voltar-original']) {
    const m = modelos.voltarAoOriginal(o['voltar-original']);
    return console.log(`  ✓ ${m.codigo} (${m.nome}) voltou a ser como veio`);
  }
  if (o.renomear) {
    const m = modelos.renomear(o.renomear, o.nome === true ? '' : o.nome);
    return console.log(`  ✓ ${m.codigo} agora se chama "${m.nome}"`);
  }
  // `modelos --do-figma <link do frame> [--ler] [--tipo capa|estatico|carrossel] [--nome "…"]
  //  [--papel <camada>=<papel> …]` (28/09/2026): modelo a partir de um frame do Figma. --ler mostra as
  // camadas com o papel sugerido (foto, logo, titulo, apoio, forma, arte, ignorar) sem gravar nada.
  if (o['do-figma']) {
    const figmaModelo = require('../core/figma-modelo.js');
    return (async () => {
      if (o.ler) {
        const r = await figmaModelo.ler(o['do-figma']);
        console.log(`\n  ${r.nome} · ${r.largura}×${r.altura} · vira ${r.tipo}\n`);
        for (const c of r.camadas) console.log(`  ${c.id.padEnd(14)} ${c.papel.padEnd(8)} ${c.tipo.padEnd(7)} ${c.nome}${c.texto ? ` — "${c.texto.slice(0, 40)}"` : ''}`);
        return console.log('\n  troque um papel com --papel <camada>=<papel>\n');
      }
      const papeis = Object.fromEntries([].concat(o.papel || []).filter((x) => typeof x === 'string' && x.includes('=')).map((x) => x.split('=')));
      // 16/10/2026: as mesmas escolhas da tela do app —
      // --estrutura card-a-card|capa-corpo-final, --cores cliente|fixas, --fontes cliente|fixas,
      // --para <slug> (o dono: vê igual ao Figma) e --troca "Fonte do Figma=Fonte instalada" (repetível)
      const valor = (k) => (o[k] === true || o[k] === undefined ? undefined : String(o[k]));
      const estrutura = { 'card-a-card': 'sequencia', sequencia: 'sequencia', 'capa-corpo-final': 'posicoes', posicoes: 'posicoes' }[valor('estrutura') || 'card-a-card'];
      if (!estrutura) return console.error('--estrutura é card-a-card ou capa-corpo-final');
      const trocas = Object.fromEntries([].concat(o.troca || []).filter((x) => typeof x === 'string' && x.includes('=')).map((x) => x.split('=').map((y) => y.trim())));
      const para = valor('para');
      if (para && !base.consultarUm('SELECT id FROM cliente WHERE slug = ?', para)) return console.error(`não achei o cliente "${para}" — veja: clientes`);
      // a trava de fidelidade (24/10/2026): acima do limite o modelo não fica pronto; --assim-mesmo passa
      const trava = require('../core/trava-figma.js');
      const r = await trava.importar(o['do-figma'], { tipo: valor('tipo'), nome: valor('nome'), papeis, estrutura, cores: valor('cores') || 'cliente', fontes: valor('fontes') || 'cliente', trocas, criadoPara: para || null }, { assimMesmo: !!o['assim-mesmo'] });
      for (const a of r.avisos || []) console.log(`  ⚠ ${a}`);
      const c = r.conferencia;
      if (r.barrado) {
        console.log(`  ✗ ${r.codigo} NÃO ficou pronto: ${trava.frase(c)}.`);
        c.regioes.forEach((g, i) => console.log(`    área ${i + 1}: x ${g.caixa[0]}–${g.caixa[2]}, y ${g.caixa[1]}–${g.caixa[3]} · ${String(g.diferenca).replace('.', ',')}% dos pixels`));
        console.log(`    destaque: ${c.destaque}`);
        console.log(`  Ele está na lixeira. Para salvar assim mesmo: npm run -s cli -- modelos --restaurar ${r.codigo}`);
        process.exitCode = 2;
        return;
      }
      console.log(`  ✓ ${r.codigo} (${r.tipo}) — ${r.elementos} elementos, ${r.artes} imagem(ns) exportada(s) do Figma${r.posicoes ? ` · ${r.posicoes.length} layouts` : ''}${para ? ` · feito para ${para}` : ''}.`);
      console.log(`  ${c.erro ? '⚠ ' : ''}${trava.frase(c)}${c.destaque ? ` → ${c.destaque}` : ''}`);
    })();
  }
  // `modelos --do-zero capa|estatico|carrossel --nome "…"` (pacote "área de trabalho"): tela em branco.
  if (o['do-zero']) {
    const m = modelos.criarEmBranco(o['do-zero'] === true ? '' : o['do-zero'], o.nome === true ? '' : o.nome);
    return console.log(`  ✓ ${m.nome} → ${m.codigo} (${m.largura}×${m.altura}, do zero — monte no editor)`);
  }
  // `modelos --salvar-elementos <codigo> --json '[{"id":"el-1","tipo":"retangulo",…}]'` (Epic 004):
  // o que o editor adiciona — retângulo com cor ou degradê. Lista vazia tira todos.
  if (o['salvar-elementos']) {
    const m = modelos.salvarElementos(o['salvar-elementos'], JSON.parse(o.json === true || !o.json ? '[]' : o.json));
    return console.log(`  ✓ ${m.codigo}: ${m.elementos.length} elemento(s) adicionado(s)`);
  }
  // `modelos --apagar <codigo>`, `--restaurar <codigo>`, `--lixeira` (25/09/2026).
  if (o.apagar) {
    const r = modelos.apagar(o.apagar === true ? '' : o.apagar);
    return console.log(`  ✓ ${r.nome} (${r.codigo}) foi para a lixeira · ${r.pecas} peça(s) feitas com ele continuam no histórico`);
  }
  if (o.restaurar) {
    const m = modelos.restaurar(o.restaurar === true ? '' : o.restaurar);
    return console.log(`  ✓ ${m.nome} (${m.codigo}) voltou`);
  }
  if (o.lixeira) {
    const l = modelos.lixeira();
    if (!l.length) return console.log('  lixeira vazia');
    for (const m of l) console.log(`  ${m.codigo.padEnd(18)} ${m.nome.padEnd(40)} apagado em ${m.apagado_em.slice(0, 10)}`);
    return;
  }
  // `modelos --duplicar <codigo> --nome "…" [--codigo tpl-…]` (Story 3.2).
  if (o.duplicar) {
    const copia = modelos.duplicar(o.duplicar === true ? '' : o.duplicar, {
      nome: o.nome === true ? '' : o.nome,
      codigo: o.codigo === true ? null : o.codigo,
      // Story 8.31 (19/10/2026): duplicar trocando o tipo, adaptado
      tipo: o.tipo === true ? null : o.tipo || null,
      posicao: o.card === true ? null : o.card || null,
    });
    if (copia.avisos) {
      console.log(`  ✓ ${copia.nome} → ${copia.codigo} (${o.duplicar} adaptado para ${copia.tipo}, ${copia.largura}×${copia.altura})`);
      for (const a of copia.avisos) console.log(`    ⚠ ${a}`);
      return;
    }
    return console.log(`  ✓ ${copia.nome} → ${copia.codigo} (mesmo desenho de ${o.duplicar})`);
  }
  // `modelos --tipos <codigo>` (Story 8.31): os tipos que a cópia pode ter, e os cards do carrossel
  if (o.tipos) {
    const conv = require('../core/converter-modelo.js');
    const m = modelos.lerDaPasta().find((x) => x.codigo === o.tipos);
    if (!m) throw new Error(`o modelo ${o.tipos} não existe`);
    console.log(`  ${m.codigo} (${m.tipo}) pode virar: ${conv.tiposPermitidos(m).join(', ')}`);
    const motivo = conv.motivoSoMesmoTipo(m);
    if (motivo) console.log(`    só o mesmo tipo: ${motivo}`);
    if (m.tipo === 'carrossel' && !motivo) for (const c of conv.cardsDoCarrossel(m)) console.log(`    --card ${c.posicao.padEnd(10)} ${c.rotulo}`);
    return;
  }
  // `modelos --salvar-layout <codigo> --json '{…}'` e `--limpar-layout <codigo>` (Story 3.3):
  // o editor da tela grava por aqui também — CLI antes da tela.
  if (o['salvar-layout'] || o['limpar-layout']) {
    const codigo = o['salvar-layout'] || o['limpar-layout'];
    const layout = o['limpar-layout'] ? {} : JSON.parse(o.json === true || !o.json ? '{}' : o.json);
    const m = modelos.salvarLayout(codigo, layout);
    return console.log(m.layout ? `  ✓ layout de ${m.codigo} gravado: ${Object.keys(m.layout).join(', ')}` : `  ✓ ${m.codigo} voltou ao desenho do modelo`);
  }
  // `modelos --layout <codigo>`: o que o editor gravou (Epic 003, Story 3.1).
  if (o.layout) {
    const m = modelos.porCodigo(o.layout === true ? '' : o.layout);
    if (!m) return console.error(`não achei o modelo "${o.layout}"`);
    if (!m.layout || !Object.keys(m.layout).length) return console.log(`  ${m.codigo}: sem layout — as posições são as do modelo`);
    console.log(`  ${m.codigo} · ${m.nome}`);
    for (const [elemento, l] of Object.entries(m.layout)) {
      const partes = l.visivel === false ? ['oculto'] : ['x', 'y', 'largura', 'altura'].filter((k) => l[k] !== undefined).map((k) => `${k} ${l[k]}`);
      console.log(`    ${elemento.padEnd(10)} ${partes.join(' · ')}`);
    }
    return;
  }
  const lista = modelos.listar({ tipo: o.tipo });
  if (!lista.length) return console.log('nenhum modelo em templates/');

  for (const t of lista) {
    const mod = modelos.porCodigo(t.codigo);
    const campos = mod.slots
      .filter((s) => s.obrigatorio)
      .map((s) => s.slot)
      .join(', ');
    console.log(
      `  ${t.codigo.padEnd(14)} ${t.nome.padEnd(30)} ${String(t.largura + 'x' + t.altura).padEnd(10)} ` +
        `${t.usos} uso(s)${t.amarracao === 'brand_bound' ? ' · só do cliente de origem' : ''}`,
    );
    console.log(`  ${''.padEnd(14)} precisa de: ${campos}`);
  }
}

function cmdFotos(slug) {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!cli) return console.error(`não achei o cliente "${slug}"`);

  const linhas = base.consultar(
    `SELECT id, tipo, paciente, classificada, vezes_usada, arquivo_path
       FROM foto WHERE cliente_id = ? ORDER BY classificada ASC, id ASC`,
    cli.id,
  );
  if (!linhas.length) return console.log('acervo vazio — rode: fotos:importar ' + slug);

  for (const f of linhas) {
    const marca = !f.classificada ? '? não classificada' : f.paciente ? '⛔ paciente' : `✓ ${f.tipo}`;
    console.log(
      `  ${String(f.id).padStart(3)}  ${marca.padEnd(20)} ${path.basename(f.arquivo_path).slice(0, 44)}`,
    );
  }
  const pendentes = linhas.filter((f) => !f.classificada).length;
  console.log(`\n  ${linhas.length} fotos · ${pendentes} sem classificação (não entram em peça)`);
}

function cmdClassificar(id, o) {
  if (!o.tipo) {
    return console.error('faltou --tipo retrato|equipe|clinica|procedimento|paciente');
  }
  // "paciente" é um tipo como os outros na hora de digitar, mas vira uma trava no
  // banco: peça automática nunca pega foto de paciente, com ou sem consentimento —
  // consentimento é decisão de quem conhece o caso, não do gerador.
  const ehPaciente = o.tipo === 'paciente' ? 1 : 0;
  const r = base.executar(
    'UPDATE foto SET tipo = ?, paciente = ?, classificada = 1 WHERE id = ?',
    o.tipo,
    ehPaciente,
    Number(id),
  );
  if (!r.changes) return console.error(`não achei a foto ${id}`);
  console.log(`foto ${id} → ${o.tipo}${ehPaciente ? ' (bloqueada para peça automática)' : ''}`);
}

function cmdImportarFotos(slug, o) {
  const brandYaml = path.join(o.de || BRANDS_PADRAO, slug, 'brand.yaml');
  const r = fotosAcervo.importarFotos(slug, brandYaml, { limite: o.limite ? Number(o.limite) : undefined });
  console.log(`${r.baixadas} baixadas, ${r.jaTinha} já estavam aqui.`);
  if (r.falhas.length) console.log(`⚠ ${r.falhas.length} falha(s): ${r.falhas.join(' · ')}`);
  console.log('Nenhuma entra em peça antes de ser classificada:  fotos ' + slug);
}

function cmdTokens(slug) {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!cli) return console.error(`não achei o cliente "${slug}"`);

  const tokens = render.tokensDoCliente(cli.id);
  console.log(`\n${cli.nome}\n`);
  for (const [grupo, pares] of Object.entries(tokens)) {
    console.log(`  ${grupo.toUpperCase()}`);
    for (const [k, v] of Object.entries(pares)) console.log(`    ${k.padEnd(28)} ${v}`);
    console.log();
  }
}

/**
 * `previa <slug> --modelo <codigo> [--card N] [--figma <link>] [--saida <pasta>] [--json]` (16/10/2026): desenha
 * a peça como o Gerar, numa pasta à parte — não registra nem envia. Mostra os números da revisão (tamanho da
 * letra, contraste, se passou da arte) e, com --figma, a sobreposição e o quanto difere do Figma.
 */
async function cmdPrevia(slug, o) {
  if (!slug || !o.modelo || o.modelo === true) return console.error('uso: previa <cliente> --modelo <codigo> [--card N] [--figma <link>] [--saida <pasta>] [--json]');
  const r = await require('../core/previa.js').previa({ slug, codigo: String(o.modelo), card: o.card === true ? null : o.card, figma: o.figma === true ? null : o.figma || null, saida: o.saida === true ? null : o.saida || null });
  if (o.json) return console.log(JSON.stringify(r, null, 2));
  console.log(`\n  ${r.modelo.nome} (${r.modelo.codigo})${r.modelo.dono ? ` · feito para ${r.modelo.dono}` : ''} · para ${slug}\n  pasta: ${r.pasta}\n`);
  for (const c of r.cards) {
    console.log(`  Card ${c.card}  ${c.arquivo}${c.figma ? `\n    Figma × app: ${[c.figma.foraDaFoto !== null ? `${c.figma.foraDaFoto}% diferente fora da foto` : '', c.figma.nosTextos !== null ? `${c.figma.nosTextos}% nos textos` : '', `${c.figma.diferenca}% no card inteiro${c.figma.temFoto ? ' (a foto é a do cliente)' : ''}`].filter(Boolean).join(' · ')} → ${c.figma.sobreposicao}` : ''}`);
    for (const t of c.textos) {
      const alertas = [t.tamanho < 28 ? `letra ${t.tamanho} px (mín. 28–32)` : '', t.contraste !== null && t.contraste < 4.5 ? `contraste ${t.contraste}:1 < 4,5` : '', t.fora ? 'passou da arte' : '', t.encolheu ? `encolheu ${t.encolheu}` : ''].filter(Boolean);
      console.log(`    ${t.slot.padEnd(12)} ${String(t.tamanho).padStart(5)} px  contraste ${t.contraste === null ? '—' : `${t.contraste}:1`}  "${t.texto}"${alertas.length ? `  ⚠ ${alertas.join(' · ')}` : ''}`);
    }
  }
  console.log('');
}

/**
 * `modelo conferir <codigo> [<link>] [--cliente <slug>] [--card N] [--limite N] [--saida <pasta>] [--json]`
 * (24/10/2026): a trava de fidelidade ao Figma. Acima do limite, sai com código 2.
 */
async function cmdModelo([sub, codigo, ...resto] = [], o = {}) {
  if (sub !== 'conferir' || !codigo || codigo.startsWith('--')) return console.error('uso: modelo conferir <codigo> [<link do Figma>] [--cliente <slug>] [--card N] [--limite N] [--saida <pasta>] [--json]');
  const valor = (k) => (o[k] === true || o[k] === undefined ? null : String(o[k]));
  const link = resto.find((a) => /figma\.com/.test(a)) || null;
  const limite = valor('limite') === null ? previa.LIMITE : Number(valor('limite').replace(',', '.'));
  if (limite !== null && !(Number.isFinite(limite) && limite >= 0 && limite <= 100)) return console.error('--limite é um número de 0 a 100 (%)');
  const r = await previa.conferir({ codigo, figma: link, slug: valor('cliente'), card: valor('card'), saida: valor('saida'), limite });
  if (o.json) console.log(JSON.stringify(r, null, 2));
  else console.log(textoDaConferencia(r));
  if (r.passou === false) process.exitCode = 2;
}

/** A conferência em texto: o veredito primeiro, depois card a card com as áreas. */
function textoDaConferencia(r) {
  const pct = (v) => `${String(v).replace('.', ',')}%`;
  const linhas = [`\n  ${r.modelo.nome} (${r.modelo.codigo}) × Figma · desenhado para ${r.cliente}`,
    r.passou === false ? `  ⚠ DIFERE DO FIGMA: ${pct(r.pior)} no card ${r.card} (limite ${pct(r.limite)})`
      : r.passou ? `  ✓ fiel ao Figma: o pior card difere ${pct(r.pior)} (limite ${pct(r.limite)})`
        : `  o pior card (o ${r.card}) difere ${pct(r.pior)} do Figma — sem limite, só a medida`,
    `  pasta: ${r.pasta}`];
  for (const c of r.cards.filter((x) => x.figma)) {
    const f = c.figma;
    linhas.push(`\n  Card ${c.card}: ${pct(previa.medidaDoCard(f))} ${f.temFoto ? 'fora da foto' : 'no card'}${f.nosTextos !== null ? ` · ${pct(f.nosTextos)} nos textos` : ''} → ${f.destaque}`);
    f.regioes.forEach((g, i) => linhas.push(`    área ${i + 1}: x ${g.caixa[0]}–${g.caixa[2]}, y ${g.caixa[1]}–${g.caixa[3]} · ${pct(g.diferenca)} dos pixels`));
  }
  return `${linhas.join('\n')}\n`;
}

/**
 * `imagem gerar <cliente> "<descrição>" [--modelo <codigo>] [--sim]` (26/10/2026): gera a foto da peça pela
 * API da Freepik, com a chave do ESPAÇO do cliente (o espaço principal com a dela; o pessoal com a pessoal). Sem
 * --sim, só mostra o custo — gastar crédito é sempre uma segunda decisão. Depois: gerar <cliente> --foto <arquivo>.
 */
async function cmdImagem([sub, slug, ...resto] = [], o = {}) {
  const magnific = require('../core/magnific.js');
  const prompt = resto.filter((a) => !a.startsWith('--') && a !== o.modelo).join(' ').trim();
  if (sub !== 'gerar' || !slug || !prompt) return console.error('uso: imagem gerar <cliente> "<descrição da imagem>" [--modelo <codigo>] [--sim]');
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!cli) return console.error(`não achei o cliente "${slug}" — veja: clientes`);
  const espaco = require('../core/espacos.js').doCliente(slug);
  const m = typeof o.modelo === 'string' ? modelos.porCodigo(o.modelo) : null;
  if (o.modelo && !m) return console.error(`não achei o modelo "${o.modelo}"`);
  const [largura, altura] = m ? [m.largura, m.altura] : [1080, 1920];
  const orcamento = magnific.orcamentoDeGerar({ espaco });
  magnific.chaveDoEspaco(espaco); // sem a chave do espaço, para aqui — antes de prometer o custo
  console.log(`\n  ${cli.nome} · espaço ${espaco} · ${magnific.proporcaoDoFormato(largura, altura)} · ${orcamento.modelo} ${orcamento.resolucao}`);
  console.log(`  ${magnific.fraseDoOrcamento(orcamento)}`);
  if (!o.sim) return console.log('  Para gerar (e gastar), rode de novo com --sim.\n');
  const r = await magnific.gerar(prompt, { espaco, largura, altura, aoAndar: (t) => console.log(`  ${t}`) });
  console.log(`  ✓ ${r.arquivo}\n  use: npm run -s cli -- gerar ${slug} --foto "${r.arquivo}"${m ? ` --modelo ${m.codigo}` : ''} …\n`);
}

async function cmdGerar(slug, o) {
  const cli = base.consultarUm('SELECT id, nome FROM cliente WHERE slug = ?', slug);
  if (!cli) return console.error(`não achei o cliente "${slug}"`);
  // Quem diz o que é obrigatório é o MODELO (conferirValores, mais abaixo), não esta linha:
  // exigir --headline aqui recusava o carrossel, cujo campo obrigatório se chama "texto".

  modelos.sincronizar();
  const modelo = modelos.porCodigo(o.modelo || 'tpl-capa-01');
  if (!modelo) return console.error(`não achei o modelo "${o.modelo}" — veja: modelos`);

  // Os campos vêm dos slots do modelo, não de uma lista fixa aqui: modelo novo
  // com campo novo passa a funcionar sem tocar na CLI. Antes disso, --destaque
  // era simplesmente ignorado porque o código só conhecia selo e headline.
  const valores = {};
  for (const s of modelo.slots) {
    if (s.tipo === 'imagem' || s.tipo === 'logo') continue;
    if (s.slot === 'autor_nome') valores[s.slot] = o.autor || cli.nome;
    else if (s.slot === 'autor_handle') valores[s.slot] = o.handle || '';
    else valores[s.slot] = o[s.slot] !== undefined ? String(o[s.slot]) : '';
  }

  // A posição dos textos é a ORDEM na pilha. --apoio-em cima põe a linha de
  // apoio antes da headline; o padrão é depois do destaque.
  const ordem =
    (o['apoio-em'] || 'baixo') === 'cima'
      ? ['apoio', 'headline', 'destaque']
      : ['headline', 'destaque', 'apoio'];

  // Conferência contra o catálogo antes de gastar um render. No carrossel, o texto vem de
  // cada --quadro, então a conferência é por quadro, mais abaixo: aqui ela recusaria a peça
  // inteira por um campo que só existe dentro do quadro.
  if (!o.quadro) {
    const problemas = modelos.conferirValores(modelo, valores);
    if (problemas.length) {
      for (const p of problemas) console.error(`⛔ ${p}`);
      return;
    }
  }

  const templateHtml = fs.readFileSync(modelo.html_path, 'utf8');

  // De onde vem a foto: acervo, print da Mesa, último download ou arquivo.
  const foto = fotosAcervo.resolverOrigem(cli.id, o.foto);
  if (foto.origem === 'nenhuma') {
    console.log('⚠ sem foto classificada no acervo — a capa sai só com o fundo da marca');
  }
  const fotoPath = foto.caminho;
  const escolhida = foto.fotoId ? { id: foto.fotoId, arquivo_path: foto.caminho } : null;

  // Print e download são de fora: guardar no acervo evita perder a imagem quando
  // a Mesa for limpa, e faz a peça poder ser regerada igual mais tarde.
  if ((foto.origem === 'print' || foto.origem === 'download') && o.guardar !== false) {
    const g = fotosAcervo.adicionarAoAcervo(slug, cli.id, foto.caminho, { tipo: o.tipo || 'avulsa' });
    console.log(`  guardei no acervo como foto ${g.id}`);
  }

  // Foto de câmera não entra inteira: 18MB viram 24MB de HTML e o Chromium
  // deixa de pintar o fundo sem avisar.
  const preparada = fotosAcervo.versaoParaRender(fotoPath);
  if (preparada.aviso) console.log(`⚠ ${preparada.aviso}`);

  // Enquadramento pela linha de comando: --zoom 140 --foto-y 12. A tela não pode
  // oferecer nada que a CLI não faça, senão o núcleo deixa de ser o núcleo e a
  // tela passa a decidir.
  const enquadramento =
    o.zoom || o['foto-x'] || o['foto-y']
      ? {
          zoom: o.zoom ? Number(o.zoom) / 100 : 1,
          x: o['foto-x'] ? Number(o['foto-x']) : undefined,
          y: o['foto-y'] ? Number(o['foto-y']) : undefined,
        }
      : null;

  /**
   * Cores desta peça: --cor-bloco accent, --cor-texto "#fff", --cor-bloco2 background_secondary.
   * O valor é o nome de um token de cor do cliente ou um hexadecimal.
   */
  const CORES = {
    'cor-bloco': 'bloco-fundo',
    'cor-texto': 'bloco-texto',
    'cor-realce': 'bloco-realce',
    'cor-bloco2': 'bloco2-fundo',
    'cor-texto2': 'bloco2-texto',
    'cor-rodape': 'rodape-texto',
    'cor-fundo': 'carrossel_fundo',
  };
  const cores = {};
  for (const [opcao, variavel] of Object.entries(CORES)) {
    if (o[opcao] && o[opcao] !== true) cores[variavel] = o[opcao];
  }

  /**
   * Logo e seta soltas, como na tela (25/09/2026): --logo-x 700 --logo-y 80 --logo-altura 60
   * move e redimensiona a logo; --sem-seta tira a seta de todos os quadros.
   */
  const soltos = {};
  const logo = {};
  for (const [opcao, chave] of [['logo-x', 'x'], ['logo-y', 'y'], ['logo-altura', 'altura']]) {
    if (o[opcao] && o[opcao] !== true) logo[chave] = Number(o[opcao]);
  }
  if (Object.keys(logo).length) soltos.logo = logo;
  if (o['sem-seta']) soltos.seta = { visivel: false };

  // Peso da fonte por texto, como na tela (25/09/2026): --peso-texto 300 --peso-apoio 700.
  const pesos = {};
  for (const [opcao, valor] of Object.entries(o)) {
    if (opcao.startsWith('peso-') && valor !== true) pesos[opcao.slice(5)] = Number(valor);
  }

  // Tamanho de fonte pela linha de comando, como na tela.
  const corpos = {};
  for (const slot of ['headline', 'destaque', 'apoio']) {
    if (o[`corpo-${slot}`]) corpos[slot] = Number(o[`corpo-${slot}`]);
  }

  /**
   * Um quadro: monta, renderiza, confere e registra. O carrossel chama isto N vezes.
   *
   * `grupo` amarra os quadros do mesmo carrossel; `numero` é a ordem. A seta do rodapé
   * sai no ÚLTIMO quadro — não há para onde arrastar (regra do social-carousel, trazida em
   * referencias/open-design).
   */
  async function gerarQuadro({ valores: valoresDoQuadro, fotoDoQuadro, numero, total, grupo }) {
    const ultimo = numero === total;
    const classes = [o.efeitos ? 'com-efeitos' : '', total > 1 && ultimo ? 'sem-seta' : '']
      .filter(Boolean)
      .join(' ');

    const { html, avisos } = render.montarHtml({
      clienteId: cli.id,
      templateHtml,
      largura: modelo.largura,
      altura: modelo.altura,
      fotoPath: fotoDoQuadro,
      valores: valoresDoQuadro,
      classes,
      escolhas: modelo.escolhas,
      layout: render.layoutDaPeca(modelo.layout, soltos),
      elementos: modelo.elementos,
      posicoes: modelo.posicoes,
      estilos: modelo.estilos,
      enquadramento,
      corpos,
      cores,
      pesos,
      ordem,
    });

    for (const a of avisos) console.log(`⚠ ${a}`);

    const sufixo = total > 1 ? `-${String(numero).padStart(2, '0')}` : '';
    const saida = path.join(
      // A pasta de saída do pastas.js (Epic 005): no PC ela não fica onde a CLI foi chamada.
      require('../core/pastas.js').saida(),
      // O nome leva a data de POSTAGEM, não a de hoje: a arte de sexta feita na
      // quarta é "sexta" para todo mundo que a procura depois.
      `${slug}-${modelo.codigo}-${o.data || tempo.hoje()}${o.efeitos ? '-com-efeitos' : ''}${sufixo}.png`,
    );
    const r = await render.renderizar({ html, largura: modelo.largura, altura: modelo.altura, saida });

    console.log(`\n${r.arquivo}`);

    // O relatório sai sempre, não só quando dá errado: é ele que responde "a arte
    // está com a fonte certa?" sem precisar abrir o PNG e confiar no olho.
    for (const ft of r.medidas.fontes) {
      if (!ft.disponivel) console.log(`  ⛔ ${ft.slot}: fonte ${ft.pedida} NÃO foi aplicada`);
    }
    for (const sl of r.medidas.slots) {
      if (sl.transbordou || sl.forae) console.log(`  ⛔ ${sl.slot}: texto não coube`);
    }
    for (const a of r.medidas.ajustes || []) {
      if (a.problema) console.log(`  ⛔ ${a.problema}`);
      else if (a.para < a.de) console.log(`  ajustei "${a.slot}": ${a.de}px → ${a.para}px para caber`);
    }
    const h = r.medidas.slots.find((sl) => sl.slot === 'headline');
    if (h) {
      console.log(
        `  headline ${h.tamanho} em ${h.familia.split(',')[0].replace(/"/g, '')} · ` +
          `ocupa ${(h.alturaRelativa * 100).toFixed(1)}% da capa`,
      );
    }

    const pecaId = pecas.registrar({
      clienteId: cli.id,
      templateId: modelo.id,
      tipo: modelo.tipo,
      dataPostagem: o.data || null,
      arquivo: r.arquivo,
      valores: valoresDoQuadro,
      clickupTaskId: o.tarefa || null,
      enquadramento,
      corpos,
      grupo,
      quadro: numero,
    });
    console.log(`  peça ${pecaId}${total > 1 ? ` · quadro ${numero} de ${total}` : ''}`);
    return pecaId;
  }

  const quadros = lerQuadros(o, modelo);

  if (!quadros) {
    if (escolhida) fotosAcervo.registrarUso(escolhida.id, tempo.hoje());
    const pecaId = await gerarQuadro({ valores, fotoDoQuadro: preparada.caminho, numero: 1, total: 1, grupo: null });
    if (escolhida) console.log(`  foto: ${path.basename(escolhida.arquivo_path)}`);
    if (o.enviar) await enviarPeca(pecaId, o);
    return;
  }

  // Carrossel: um PNG por quadro, numerados, amarrados pelo mesmo grupo.
  const grupo = `${slug}-${modelo.codigo}-${o.data || tempo.hoje()}`;
  console.log(`\ncarrossel com ${quadros.length} quadro(s):`);
  const ids = [];
  for (const q of quadros) {
    const problemas = modelos.conferirValores(modelo, { ...valores, ...q.valores });
    if (problemas.length) {
      for (const p of problemas) console.error(`⛔ quadro ${q.numero}: ${p}`);
      return;
    }
    // Foto por quadro (terceiro campo do --quadro); sem ela, a do comando — e sem
    // nenhuma, o quadro sai no fundo da marca, como o card 2 do original.
    const caminhoDaFoto = q.foto
      ? fotosAcervo.versaoParaRender(fotosAcervo.resolverOrigem(cli.id, q.foto).caminho).caminho
      : preparada.caminho;
    ids.push(
      await gerarQuadro({
        valores: { ...valores, ...q.valores },
        fotoDoQuadro: caminhoDaFoto,
        numero: q.numero,
        total: quadros.length,
        grupo,
      }),
    );
  }
  console.log(`\n✓ ${ids.length} quadros em saida/ (grupo ${grupo})\n`);
  if (o.enviar) for (const id of ids) await enviarPeca(id, o);
}

/**
 * Sobe a peça para a pasta do dia no Drive do cliente. O miolo é o do estúdio (src/core/enviar-peca.js,
 * Story 9.4a); aqui ficam só o que é da linha de comando: conferir o arquivo antes, imprimir e avisar o
 * ClickUp só com `--avisar`.
 *
 * O que mudou de propósito na 9.4a (o retrato de antes está em test/enviar-peca-cli.test.js): sem o nome
 * da tarefa a capa NÃO sobe mais com outro nome (a regra de 08/10 do estúdio — antes a CLI engolia o
 * erro e subia um duplicado ao lado da anterior); `--cards 3,5` sobe só aqueles cards; e o carrossel
 * inteiro avisa os "Card N" que sobraram de uma versão anterior, como o estúdio.
 */
async function enviarPeca(pecaId, o = {}) {
  const p = pecas.porId(pecaId);
  if (!p) return console.error(`não achei a peça ${pecaId}`);
  if (!fs.existsSync(p.arquivo_path)) {
    return console.error(`o arquivo da peça sumiu: ${p.arquivo_path}`);
  }

  console.log('  procurando a pasta no Drive…');
  const cards = o.cards && o.cards !== true ? String(o.cards).split(',').map((n) => Number(n.trim())).filter((n) => Number.isInteger(n) && n > 0) : null;
  // O ClickUp só é avisado com --avisar: na linha de comando não há tela para
  // conferir antes, e comentar numa tarefa avisa gente de verdade.
  const r = await require('../core/enviar-peca.js').enviarPeca(
    { pecaId, data: o.data && o.data !== true ? o.data : null, tarefa: o.tarefa && o.tarefa !== true ? o.tarefa : null, avisarClickUp: !!o.avisar, cards },
    {},
    {
      aoDestino: (destino) => console.log(`  ${destino.caminho}`),
      aoEnviar: (_q, enviado) => console.log(`  ${enviado.substituiu ? 'substituído' : 'enviado'}: ${enviado.name}`),
    },
  );
  console.log(`  📁 ${r.link}`);
  for (const s of r.sobrando) console.log(`  ⚠ sobrou de uma versão anterior, na pasta: ${s} (não apago arquivo do Drive — tire à mão)`);
  if (r.ciclo) {
    console.log(`  comentário: ${r.ciclo.comentario}`);
    console.log(`  status: ${r.ciclo.status}`);
    if (r.ciclo.responsavel) console.log(`  responsável: ${r.ciclo.responsavel}`);
  } else if (o.avisar) {
    console.log('  ⚠ sem tarefa vinculada: o ClickUp não foi avisado');
  }
}

function cmdPecas() {
  const linhas = pecas.ultimas(12);
  if (!linhas.length) return console.log('nenhuma peça gerada ainda');
  for (const p of linhas) {
    console.log(
      `  ${String(p.id).padStart(3)}  ${p.cliente.padEnd(22)} ${p.modelo.padEnd(14)} ` +
        `${p.status.padEnd(10)} ${p.entrega}`,
    );
  }
}

/**
 * O material da peça (Story 1.1, 23/09/2026): frase, foto e autor montados uma vez, e o
 * encaixe num modelo. O slug é opcional com --tarefa — o cliente sai do nome da tarefa.
 */
async function cmdMaterial(resto, o) {
  // Só o PRIMEIRO argumento solto é o slug: `material --tarefa X` não pode ler X como cliente.
  const slug = resto[0] && !resto[0].startsWith('--') ? resto[0] : null;
  const { material: m } = await material.lerMaterial({
    slug,
    tarefa: o.tarefa === true ? null : o.tarefa,
    frase: o.frase === true ? null : o.frase,
    foto: o.foto === true ? null : o.foto,
  });

  const origemFrase = { demanda: 'da demanda', manual: 'escrita à mão' }[m.fraseDe] || '';
  console.log(`\n  ${m.cliente.nome}${m.tarefa ? ` · tarefa ${m.tarefa.id}${m.tarefa.dataPostagem ? ` · posta ${m.tarefa.dataPostagem}` : ''}` : ''}`);
  console.log(`  frase   ${m.frase ? `"${m.frase}" (${origemFrase})` : '—'}`);
  if (m.foto) {
    const px = m.foto.medidas ? ` · ${m.foto.medidas.largura}x${m.foto.medidas.altura}` : '';
    console.log(`  foto    ${path.basename(m.foto.caminho)} · ${m.foto.de}${px}`);
  } else {
    console.log('  foto    —');
  }
  console.log(`  autor   ${m.autor.nome}${m.autor.handle ? ` · ${m.autor.handle}` : ''}`);

  let problemas = [];
  let avisos = [...m.avisos];
  if (o.modelo && o.modelo !== true) {
    modelos.sincronizar();
    const modelo = modelos.porCodigo(o.modelo);
    if (!modelo) throw new Error(`modelo ${o.modelo} não existe — veja: modelos`);
    const p = material.preencher(modelo, m);
    console.log(`\n  ${modelo.nome}`);
    for (const s of modelo.slots.filter((x) => x.tipo === 'texto')) {
      const v = p.valores[s.slot];
      console.log(`    ${s.slot.padEnd(13)} ${v ? String(v).replace(/\n/g, ' ⏎ ') : '—'}`);
    }
    problemas = p.problemas;
    avisos = [...avisos, ...p.avisos];
  }

  for (const a of avisos) console.log(`  ⚠ ${a}`);
  for (const x of problemas) console.log(`  ✗ ${x}`);
  console.log('');
  if (problemas.length) process.exitCode = 1;
}

/**
 * As opções (Story 1.2, 23/09/2026): o material em todos os modelos compatíveis. Opção não é
 * peça — nada vai para a base; os PNGs ficam em saida/opcoes/ e a rodada seguinte sobrescreve.
 */
async function cmdOpcoes(resto, o) {
  const slug = resto[0] && !resto[0].startsWith('--') ? resto[0] : null;
  const inicio = Date.now();
  const { material: m } = await material.lerMaterial({
    slug,
    tarefa: o.tarefa === true ? null : o.tarefa,
    frase: o.frase === true ? null : o.frase,
    foto: o.foto === true ? null : o.foto,
  });
  const tipo = o.tipo && o.tipo !== true ? o.tipo : m.tipo || 'capa';
  const lista = await require('../core/opcoes.js').gerarOpcoes(m, { tipo });

  console.log(`\n  ${m.cliente.nome} · "${m.frase || '—'}" · foto: ${m.foto ? m.foto.de : 'nenhuma'}`);
  for (const a of m.avisos) console.log(`  ⚠ ${a}`);
  for (const e of lista) {
    const selo = e.problemas.length ? '✗' : e.fonteTrocada || !e.coube ? '✗' : e.ajustado ? '⚠' : '✓';
    const motivo = e.problemas.length
      ? e.problemas.join(' · ')
      : e.fonteTrocada ? 'fonte trocada pelo navegador'
        : !e.coube ? 'não coube' : e.ajustado ? 'texto encolhido para caber' : 'coube';
    console.log(`  ${selo} ${e.modelo.codigo.padEnd(16)} ${motivo}${e.quadros ? ` · ${e.quadros.length} quadros` : ''}`);
    for (const a of e.arquivos || []) console.log(`    ${a}`);
  }
  console.log(`\n  ${lista.length} opção(ões) em ${((Date.now() - inicio) / 1000).toFixed(1)} s\n`);
}

// ── criação em lote (Epic 009, Story 9.1a, 20/10/2026) ───────────────────────────────────

/** Os argumentos soltos (não opção nem valor de opção): `lote preparar t1 t2 --tipo capa` → [t1, t2]. */
function soltos(args) {
  const saida = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      if (args[i + 1] && !args[i + 1].startsWith('--')) i++;
      continue;
    }
    saida.push(args[i]);
  }
  return saida;
}

const valorDe = (v) => (v && v !== true ? String(v) : null);

// a frase mora no núcleo desde a 9.2a: o canal `lote-iniciar` do app diz a mesma
const { fraseDaFalhaDoClickUp } = clickup;

function filtrosDaLista(o) {
  const ate = valorDe(o.ate);
  if (ate) tempo.exigirData(ate);
  return { cliente: valorDe(o.cliente), ate, tipo: valorDe(o.tipo) };
}

/** As demandas do espaço principal, de onde ele as lê: a pasta do Cadu, se houver, ou o ClickUp. */
async function demandasDaFonte(filtros, deps = {}) {
  const cadu = !deps.minhasDemandas && require('../core/espacos.js').fonteDasDemandas('principal') === 'cadu';
  try {
    return await require('../core/demandas.js').demandasAbertas({ forcar: true, ...filtros },
      cadu ? { ...deps, minhasDemandas: () => require('../core/demandas-do-design.js').listar('principal') } : deps);
  } catch (e) {
    throw cadu ? e : new Error(fraseDaFalhaDoClickUp(e));
  }
}

/**
 * `demandas [--cliente <slug>] [--ate AAAA-MM-DD] [--tipo carrossel] [--json]` — as demandas abertas
 * dele (as 5 listas do painel), com o cliente casado e se o gerador tem modelo do tipo.
 */
async function cmdDemandas(o, deps = {}) {
  const filtros = filtrosDaLista(o);
  let r;
  try {
    r = await demandasDaFonte(filtros, deps);
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  if (o.json) return console.log(JSON.stringify(r.demandas, null, 2));
  if (!r.demandas.length && !deps.minhasDemandas && !require('../core/espacos.js').fonteDasDemandas('principal')) return console.log('\n  Nenhuma ferramenta de tarefas ligada (é opcional). Para criar uma peça:  gerar <cliente> --headline "..."\n');
  console.log(`\n  ${r.demandas.length} demanda(s) aberta(s)${filtros.cliente ? ` · ${filtros.cliente}` : ''}${filtros.ate ? ` · até ${filtros.ate}` : ''}${filtros.tipo ? ` · ${filtros.tipo}` : ''}`);
  for (const x of r.demandas) {
    const marcas = [x.bloqueada ? `⏸ ${x.status}` : x.status, x.slug ? null : '⚠ cliente não cadastrado', x.temModelo ? null : 'sem modelo'].filter(Boolean).join(' · ');
    console.log(`  ${x.id.padEnd(12)} ${String(x.dataPostagem || '—').padEnd(10)} ${String(x.tipo).padEnd(9)} ${String(x.slug || x.cliente || '?').padEnd(18)} ${marcas}`);
  }
  console.log('');
}

const segundos = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '—');

const SELO = { pronta: '✓ pronta', aviso: '⚠ pronta com aviso', precisa: '✗ precisa de você', 'na fila': '· na fila', preparando: '… preparando', 'não preparada': '– não preparada' };

/**
 * As linhas de uma demanda — as mesmas no fim de cada preparo e no `lote estado`. Com a revisão (9.3a),
 * `lote estado` e `lote revisar` dizem também a decisão.
 */
function imprimirDemanda(d, { decisao = null } = {}) {
  console.log(`  ${SELO[d.situacao] || d.situacao} · ${d.tarefa}${d.nome ? ` · ${d.nome}` : ''}${Number.isFinite(d.tempos?.total) ? ` · ${segundos(d.tempos.total)}` : ''}${decisao ? ` · ${decisao}` : ''}`);
  if (d.motivo) console.log(`      ${d.motivo}${d.etapa ? ` (etapa: ${d.etapa})` : ''}`);
  if (d.modelo) console.log(`      modelo ${d.modelo.codigo} — ${d.modelo.porque}`);
  for (const f of d.fotos || []) if (f.escolhidaPeloApp) console.log(`      card ${f.card}: ${f.nome} · ${f.de} (foto escolhida pelo app)`);
  for (const a of d.avisos || []) console.log(`      ⚠ ${a}`);
  for (const a of d.arquivos || []) console.log(`      ${a}`);
}

/**
 * Roda a fila (nova ou a continuação) imprimindo cada demanda. Ctrl+C no meio (Story 9.2a): o lote
 * fica `interrompido` no arquivo, com a que estava no meio de volta à fila — `lote continuar <id>`
 * termina. Sem isso, o arquivo ficava `preparando` com um pid morto até o app abrir.
 */
async function rodarFila(pedido, deps) {
  const lotes = require('../core/lotes.js');
  let atual = null;
  const aoInterromper = () => {
    if (atual && atual.estado === 'preparando') {
      lotes.gravar(lotes.interromper(atual));
      console.error(`\n  lote ${atual.id} interrompido — continue com: lote continuar ${atual.id}`);
    }
    process.exit(130);
  };
  process.once('SIGINT', aoInterromper);
  try {
    return await require('../core/preparar-demanda.js').prepararLote(pedido, deps.preparar || {}, {
      aoMudar: (lote) => { atual = lote; },
      aoTerminar: imprimirDemanda,
    });
  } finally {
    process.removeListener('SIGINT', aoInterromper);
  }
}

function resumoDoLote(lote, caminho, medias) {
  const lotes = require('../core/lotes.js');
  const conta = (s) => lote.demandas.filter((d) => d.situacao === s).length;
  const naoPreparadas = conta('não preparada');
  console.log(`\n  ${lote.demandas.length} demanda(s): ${conta('pronta')} pronta(s), ${conta('aviso')} com aviso, ${conta('precisa')} precisam de você${naoPreparadas ? `, ${naoPreparadas} não preparada(s)` : ''}`);
  console.log(`  média por etapa: ${lotes.ETAPAS.map((e) => `${e} ${segundos(medias[e])}`).join(' · ')}`);
  console.log(`  lote ${lote.id}: ${caminho}\n`);
  if (conta('precisa') === lote.demandas.length) process.exitCode = 1;
}

/**
 * `lote preparar <tarefa…>` ou `lote preparar --cliente <slug> --ate <data> [--tipo …]`. Prepara uma
 * demanda por vez e deixa o rascunho que o estúdio reabre com "Continuar". Nada vai ao Drive nem ao
 * ClickUp. A lógica mora no núcleo (preparar-demanda.js); aqui só se formata a saída.
 * `lote estado <id>` e `lote continuar <id>` (Story 9.2a): a ponta de terminal do que o painel mostra.
 */
async function cmdLote(resto, o, deps = {}) {
  const [sub, ...args] = soltos(resto);
  // `enviar` antes do `soltos`: `--avisar` e `--falhas` são de ligar, e `lote enviar --avisar <id>` não pode
  // comer o id como valor da opção (a armadilha que a 9.3a achou)
  if (resto[0] === 'enviar') return cmdLoteEnviar(resto, deps);
  if (sub === 'estado') return cmdLoteEstado(args[0]);
  if (sub === 'continuar') return cmdLoteContinuar(args[0], deps);
  if (REVISAO.has(sub)) return cmdLoteRevisao(sub, resto, deps);
  if (sub !== 'preparar') {
    console.log('\n  uso: lote preparar <tarefa…>  |  lote preparar --cliente <slug> --ate AAAA-MM-DD [--tipo carrossel]\n       lote estado <id>  |  lote continuar <id>  |  lote revisar <id>\n       lote aprovar|desaprovar|pular <id> <tarefa…>  |  lote refazer <id> <tarefa>\n       lote enviar <id> [--avisar] [--falhas]\n');
    process.exitCode = 1;
    return;
  }
  let tarefas = args;
  if (!tarefas.length) {
    const filtros = filtrosDaLista(o);
    if (!filtros.cliente && !filtros.ate && !filtros.tipo) {
      console.error('erro: diga as tarefas, ou filtre por --cliente, --ate e --tipo');
      process.exitCode = 1;
      return;
    }
    try {
      const r = await demandasDaFonte(filtros, deps.lista || {});
      tarefas = r.demandas.map((x) => x.id);
    } catch (e) {
      console.error(`erro: ${e.message}`);
      process.exitCode = 1;
      return;
    }
    if (!tarefas.length) return console.log('\n  nenhuma demanda aberta com esse filtro\n');
  }
  const lotes = require('../core/lotes.js');
  try {
    lotes.conferirLimite(new Set(tarefas.map((t) => clickup.idDaTarefa(t))).size);
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n  preparando ${tarefas.length} demanda(s), uma por vez…\n`);
  const { lote, caminho, medias } = await rodarFila({ tarefas }, deps);
  resumoDoLote(lote, caminho, medias);
}

/** `lote estado <id>`: o arquivo do lote, como o painel vai mostrar (lido de `lotes.ler`). */
function cmdLoteEstado(id) {
  const lotes = require('../core/lotes.js');
  if (!id) {
    const recentes = lotes.listar().slice(0, 10);
    if (!recentes.length) return console.log('\n  nenhum lote gravado\n');
    console.log('\n  lotes mais recentes (lote estado <id>):');
    for (const l of recentes) console.log(`  ${l.id.padEnd(20)} ${String(l.estado || 'concluido').padEnd(12)} ${(l.demandas || []).length} demanda(s)`);
    return console.log('');
  }
  const lote = lotes.ler(id);
  if (!lote) {
    console.error(`erro: não achei o lote ${id}`);
    process.exitCode = 1;
    return;
  }
  // lote da 9.1a (sem `estado`): só tinha as demandas já preparadas, então terminou
  const estado = lote.estado || 'concluido';
  const vivo = estado === 'preparando' && lote.computador === lotes.computador() && lotes.pidVivo(lote.pid);
  console.log(`\n  lote ${lote.id} · ${estado}${vivo ? ` agora (pid ${lote.pid})` : ''}${lote.aguardando ? ` · ${lote.aguardando}` : ''} · ${lote.computador}\n`);
  const { rotuloDaDecisao } = require('../core/revisao.js');
  for (const d of lote.demandas || []) imprimirDemanda(d, { decisao: rotuloDaDecisao(d) });
  const faltam = lotes.retomar(lote).length;
  const medias = lotes.mediaDosTempos(lote);
  console.log(`\n  média por etapa: ${lotes.ETAPAS.map((e) => `${e} ${segundos(medias[e])}`).join(' · ')}`);
  if (faltam && estado !== 'preparando') console.log(`  faltam ${faltam}: lote continuar ${lote.id}`);
  if (lote.envio) imprimirEstadoDoEnvio(lote);
  console.log('');
}

// ── o envio do lote (Story 9.4a, 20/10/2026) ─────────────────────────────────────────────

const SELO_ENVIO = { enviada: '✓', 'sem-aviso': '⚠', falhou: '✗', 'nao-enviada': '–' };

/** Uma demanda do relatório do envio: o selo, a frase, o link e as sobras. */
function imprimirLinhaDoEnvio(l) {
  console.log(`  ${SELO_ENVIO[l.tipo] || '·'} ${l.tarefa}${l.nome ? ` · ${l.nome}` : ''}`);
  console.log(`      ${l.texto}`);
  if (l.link && (l.tipo === 'enviada' || l.tipo === 'sem-aviso')) console.log(`      📁 ${l.link}`);
  for (const s of l.sobrando || []) console.log(`      ⚠ sobrou de uma versão anterior, na pasta: ${s} (não apago arquivo do Drive — tire à mão)`);
}

/** Os totais, o tempo e o que fazer a seguir — no fim do `lote enviar` e no `lote estado`. */
function imprimirTotaisDoEnvio(lote, r) {
  const t = r.totais;
  console.log(`\n  ${r.linhas.length} demanda(s): ${t.enviadas} enviada(s) (${t.avisadas} com a copy avisada, ${t.semAviso} sem aviso), ${t.falharam} falharam, ${t.naoEnviadas} não enviada(s)${Number.isFinite(r.tempoMs) ? ` · ${segundos(r.tempoMs)}` : ''}`);
  const lotes = require('../core/lotes.js');
  const faltam = lotes.retomarEnvio(lote).length;
  if (faltam && lote.envio?.estado !== 'enviando') console.log(`  faltam ${faltam}: lote enviar ${lote.id}${lote.envio?.avisar ? ' --avisar' : ''}`);
  if (t.falharam || t.semAviso) console.log(`  tentar de novo (da etapa em que parou): lote enviar ${lote.id} --falhas${t.semAviso ? ' --avisar' : lote.envio?.avisar ? ' --avisar' : ''}`);
}

function imprimirEstadoDoEnvio(lote) {
  const lotes = require('../core/lotes.js');
  const { relatorio } = require('../core/lote-envio.js');
  const e = lote.envio;
  const vivo = e.estado === 'enviando' && (e.computador || lote.computador) === lotes.computador() && lotes.pidVivo(e.pid);
  console.log(`\n  envio · ${e.estado}${vivo ? ` agora (pid ${e.pid})` : ''}${e.aguardando ? ` · ${e.aguardando}` : ''}${e.parouPor ? ` · parou: ${e.parouPor}` : ''}${e.avisar ? ' · avisando a copy' : ' · sem avisar a copy'}`);
  const r = relatorio(lote);
  for (const l of r.linhas) imprimirLinhaDoEnvio(l);
  imprimirTotaisDoEnvio(lote, r);
}

/**
 * `lote enviar <id> [--avisar] [--falhas]`. Sobe ao Drive as APROVADAS, uma por vez; com `--avisar`, avisa
 * a copy de cada uma (comentário, status, responsável) — sem ele, como o `enviar` de sempre, nada é escrito
 * no ClickUp. `--falhas` tenta de novo só as que falharam e as enviadas sem aviso, da etapa em que pararam.
 * Ctrl+C para depois da demanda em curso (código 130, envio `interrompido`; `lote enviar <id>` termina).
 * Quem decide é src/core/lote-envio.js; aqui só se imprime.
 */
async function cmdLoteEnviar(resto, deps = {}) {
  const lotes = require('../core/lotes.js');
  const { enviarLote, relatorio } = require('../core/lote-envio.js');
  const liga = (f) => resto.includes(`--${f}`);
  const [, id] = resto.filter((a) => !a.startsWith('--'));
  const recusar = (frase) => { console.error(`erro: ${frase}`); process.exitCode = 1; };
  if (!id) return recusar('diga o lote: lote enviar <id> [--avisar] [--falhas] (os ids: lote estado)');
  // envio (ou preparo) que caiu no meio, deste computador: `interrompido` antes de decidir (AC 7)
  try { lotes.marcarInterrompidos(); } catch (e) { console.error(`  ⚠ ${e.message}`); }
  const avisar = liga('avisar');
  const falhas = liga('falhas');
  let parar = null;
  const aoInterromper = () => {
    if (parar) {
      // o segundo Ctrl+C sai já: o arquivo do lote já está gravado até o último passo
      const l = lotes.ler(id);
      if (l?.envio?.estado === 'enviando') lotes.gravar(lotes.interromperEnvio(l));
      console.error(`\n  envio do lote ${id} interrompido — retome com: lote enviar ${id}`);
      process.exit(130);
    }
    parar = 'interrompido';
    console.error('\n  parando depois da demanda em curso… (Ctrl+C de novo sai já)');
  };
  process.on('SIGINT', aoInterromper);
  let r;
  try {
    console.log(`\n  enviando as aprovadas do lote ${id}${falhas ? ' (só as que falharam e as sem aviso)' : ''}, uma por vez — ${avisar ? 'avisando a copy de cada uma' : 'sem avisar a copy (--avisar avisa)'}\n`);
    r = await enviarLote({ loteId: id, avisar, falhas }, deps.envio || {}, {
      parar: () => parar,
      esperar: deps.esperar,
      aoTerminar: (dem) => imprimirLinhaDoEnvio(relatorio({ demandas: [dem] }).linhas[0]),
    });
  } finally {
    process.removeListener('SIGINT', aoInterromper);
  }
  if (r.recusado) return recusar(r.motivo);
  console.log(`\n  relatório do envio · lote ${r.lote.id} · ${r.lote.envio.estado}${r.parada ? ` (${r.parada.motivo})` : ''}`);
  for (const l of r.relatorio.linhas) imprimirLinhaDoEnvio(l);
  for (const a of r.avisos) console.log(`  ⚠ ${a}`);
  imprimirTotaisDoEnvio(r.lote, r.relatorio);
  console.log('');
  if (parar) {
    console.error(`  envio do lote ${id} interrompido — retome com: lote enviar ${id}${avisar ? ' --avisar' : ''}`);
    process.exitCode = 130;
  } else if (r.parada || r.relatorio.totais.falharam) process.exitCode = 1;
}

/** `lote continuar <id>`: só as que faltam de um lote interrompido ou cancelado. */
async function cmdLoteContinuar(id, deps = {}) {
  const lotes = require('../core/lotes.js');
  const lote = id ? lotes.ler(id) : null;
  const recusar = (frase) => { console.error(`erro: ${frase}`); process.exitCode = 1; };
  if (!id) return recusar('diga o lote: lote continuar <id> (os ids: lote estado)');
  if (!lote) return recusar(`não achei o lote ${id}`);
  if (lote.estado === 'preparando' && (lote.computador !== lotes.computador() || lotes.pidVivo(lote.pid))) {
    return recusar(`o lote ${id} está preparando agora (pid ${lote.pid}) — espere ou cancele`);
  }
  // @qa 9.4a: o envio vivo é o único escritor do arquivo (o núcleo também recusa)
  if (lote.envio?.estado === 'enviando' && ((lote.envio.computador || lote.computador) !== lotes.computador() || lotes.pidVivo(lote.envio.pid))) {
    return recusar(`o lote ${id} está sendo enviado agora (pid ${lote.envio.pid}) — espere terminar`);
  }
  const faltam = lotes.retomar(lote);
  if (!faltam.length) return console.log(`\n  o lote ${id} não tem nada a preparar\n`);
  console.log(`\n  continuando o lote ${id}: ${faltam.length} demanda(s), uma por vez…\n`);
  const r = await rodarFila({ lote }, deps);
  resumoDoLote(r.lote, r.caminho, r.medias);
}

// ── a revisão do lote (Story 9.3a, 20/10/2026) ───────────────────────────────────────────

const REVISAO = new Set(['revisar', 'aprovar', 'desaprovar', 'pular', 'refazer']);

/** "sim" no terminal; sem terminal (script), `null` — e aí a CLI nunca assume o sim. */
async function perguntarNoTerminal(pergunta) {
  if (!process.stdin.isTTY) return null;
  const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^s(im)?$/i.test((await rl.question(`  ${pergunta} (s/N) `)).trim());
  } finally {
    rl.close();
  }
}

function imprimirRevisao(d) {
  imprimirDemanda({ ...d, avisos: [] }, { decisao: d.decisao });
  for (const a of d.avisos || []) console.log(`      ⚠ ${a}`);
  for (const c of d.conferencia || []) console.log(`      ${c.gravidade === 'erro' ? '✕' : '⚠'} conferência${c.card ? ` · card ${c.card}` : ''}: ${c.texto}`);
  if (d.revisao?.assimMesmoComErro) console.log(`      aprovada com ${d.revisao.erros.length} erro(s), assim mesmo`);
}

/**
 * `lote revisar | aprovar | desaprovar | pular | refazer`. As opções aqui são todas de ligar
 * (`--assim-mesmo`, `--todas-sem-erro`, `--sim`, `--mesmo-modelo`): lidas à parte, para
 * `--assim-mesmo t1` não comer a tarefa como valor. Quem decide é src/core/revisao.js.
 */
async function cmdLoteRevisao(sub, resto, deps = {}) {
  const revisao = require('../core/revisao.js');
  const d = { preparar: deps.preparar || {}, ...(deps.revisao || {}) };
  const liga = (f) => resto.includes(`--${f}`);
  // --motivo "…" (09/11/2026): o único com valor — sai antes, para o texto não virar tarefa
  const iMotivo = resto.indexOf('--motivo');
  const motivo = iMotivo >= 0 ? resto[iMotivo + 1] || '' : '';
  if (iMotivo >= 0) resto = resto.filter((_, i) => i !== iMotivo && i !== iMotivo + 1);
  const [, id, ...tarefas] = resto.filter((a) => !a.startsWith('--'));
  const recusar = (frase) => { console.error(`erro: ${frase}`); process.exitCode = 1; };
  if (!id) return recusar(`diga o lote: lote ${sub} <id>${sub === 'revisar' ? '' : ' <tarefa…>'} (os ids: lote estado)`);

  if (sub === 'revisar') {
    const r = revisao.lista(id, d);
    if (r.recusado) return recusar(r.motivo);
    const revisadas = r.demandas.filter((x) => x.revisao?.decisao).length;
    const aprovadas = r.demandas.filter((x) => x.revisao?.decisao === 'aprovada').length;
    console.log(`\n  lote ${r.lote.id} · ${r.lote.estado || 'concluido'} · ${revisadas} de ${r.demandas.length} revisada(s) · ${aprovadas} aprovada(s)${r.travado ? ` · ${r.travado}` : ''}\n`);
    for (const x of r.demandas) imprimirRevisao(x);
    return console.log('');
  }

  if (sub === 'aprovar' && liga('todas-sem-erro')) {
    // o "assim mesmo" é uma decisão sobre UM erro que ele viu — nunca no atacado
    if (liga('assim-mesmo')) return recusar('--assim-mesmo só vale com tarefas nomeadas, nunca com --todas-sem-erro');
    if (tarefas.length) return recusar('ou --todas-sem-erro, ou as tarefas — não os dois');
    const r = revisao.aprovarTodasSemErro(id, d);
    if (r.recusado) return recusar(r.motivo);
    console.log(`\n  ${r.aprovadas.length} aprovada(s)${r.aprovadas.length ? `: ${r.aprovadas.join(', ')}` : ''}`);
    console.log(`  ${r.deFora.length} ficaram de fora${r.deFora.length ? ':' : ''}`);
    for (const x of r.deFora) console.log(`    ${x.tarefa} — ${x.porque}`);
    return console.log('');
  }

  if (!tarefas.length) return recusar(`diga as tarefas: lote ${sub} ${id} <tarefa…>`);

  if (sub === 'refazer') {
    if (tarefas.length > 1) return recusar('refazer é uma demanda por vez: lote refazer <id> <tarefa>');
    const opcoesDoRefazer = { sim: liga('sim'), mesmoModelo: liga('mesmo-modelo'), motivo };
    let r = await revisao.refazer(id, tarefas[0], opcoesDoRefazer, d);
    if (r.recusado && r.pedeSim) {
      const sim = await (deps.perguntar || perguntarNoTerminal)(r.motivo);
      if (sim === null) return recusar(`${r.motivo} — sem terminal, rode de novo com --sim`);
      if (!sim) return console.log('\n  nada mudou\n');
      r = await revisao.refazer(id, tarefas[0], { ...opcoesDoRefazer, sim: true }, d);
    }
    if (r.recusado) return recusar(r.motivo);
    console.log(`\n  refeita: ${r.tarefa}${r.antes && r.modelo !== r.antes ? ` · ${r.antes} → ${r.modelo}` : ''} · a aprovação, se havia, foi desfeita\n`);
    const l = revisao.lista(id, d);
    const x = l.demandas?.find((y) => y.tarefa === r.tarefa);
    if (x) imprimirRevisao(x);
    return console.log('');
  }

  const acao = {
    aprovar: (t) => revisao.aprovar(id, t, { assimMesmo: liga('assim-mesmo') }, d),
    desaprovar: (t) => revisao.desaprovar(id, t, { motivo }, d),
    pular: (t) => revisao.pular(id, t, { motivo }, d),
  }[sub];
  const feito = { aprovar: 'aprovada', desaprovar: 'a rever', pular: 'pulada' }[sub];
  console.log('');
  for (const t of tarefas) {
    const r = acao(t);
    if (r.recusado) {
      console.error(`  ✗ ${t}: ${r.motivo}`);
      process.exitCode = 1;
    } else {
      console.log(`  ${r.tarefa}: ${sub === 'aprovar' && r.revisao.assimMesmoComErro ? 'aprovada assim mesmo' : feito}`);
    }
  }
  console.log('');
}

// ── sincronia Mac ↔ PC e Google Drive (Epic 005, 26/09/2026) ─────────────────────────────

/**
 * A sincronia entre os dois computadores, como no 3D:
 *   sync                 sincroniza agora
 *   sync estado          ligada? última? último erro
 *   sync chave           mostra a chave (para colar no outro computador)
 *   sync chave <chave>   liga a sincronia neste computador com a chave do outro
 */
async function cmdSync(args) {
  const sincronia = require('../core/sincronia.js');
  const [sub, valor] = args;
  if (sub === 'chave') {
    if (valor) {
      sincronia.configurar({ chave: valor });
      return console.log('✓ sincronia ligada — rode `sync` para trazer os dados');
    }
    const c = sincronia.chaveAtual();
    return console.log(c ? `\n  ${c}\n\n  cole no outro computador: sync chave <a chave acima>\n` : '\n  sincronia desligada neste computador\n');
  }
  if (sub === 'estado') {
    const c = sincronia.configuracao();
    return console.log(`\n  ${c.ligada ? 'ligada' : 'desligada'} · última: ${c.ultima || 'nunca'}${c.erro ? ` · ⚠ ${c.erro}` : ''}\n`);
  }
  const r = await sincronia.sincronizar();
  if (!r.ligada) return console.log('\n  sincronia desligada — `sync chave <chave>` para ligar\n');
  console.log(`✓ sincronizado · ${r.subiram} registro(s) enviados, ${r.desceram} recebidos · ${r.enviados} arquivo(s) enviados, ${r.baixados} baixados`);
}

/**
 * O login do Google Drive deste computador (o app fala com o Drive sem o gws):
 *   google entrar   abre o navegador para autorizar
 *   google estado   conectado? com qual conta?
 *   google sair     esquece o login deste computador
 */
/**
 * `google [entrar | estado | sair] [--espaco <slug>]` e `google cliente-pessoal <client_secret.json>`.
 * Google POR ESPAÇO (26/10/2026): sem --espaco, o espaço principal; com um espaço pessoal, o cliente OAuth pessoal
 * e a conta pessoal, num token só dele. `estado` sem espaço lista todos.
 */
async function cmdGoogle(args, o = {}) {
  const google = require('../core/google.js');
  const [sub, alvo] = args.filter((a) => !a.startsWith('--') && a !== o.espaco);
  const espaco = typeof o.espaco === 'string' ? o.espaco : 'principal';
  if (sub === 'cliente-pessoal') {
    if (!alvo) return console.error('uso: google cliente-pessoal <arquivo client_secret_….json>  (o do seu Google Cloud)');
    const c = google.definirClientePessoal(alvo);
    return console.log(`✓ cliente OAuth pessoal guardado (${c.id.slice(0, 12)}…). Agora: google entrar --espaco <espaço pessoal>`);
  }
  const rotulo = (e) => (e.espaco === 'principal' ? 'Principal' : e.espaco);
  if (sub === 'entrar') {
    const abrir = (url) => require('node:child_process').execFileSync(process.platform === 'win32' ? 'explorer' : 'open', [url]);
    console.log(`  abrindo o navegador para autorizar o Google Drive (${espaco === 'principal' ? 'Principal' : `espaço ${espaco}, conta pessoal`})…`);
    const e = await google.entrar({ abrirNavegador: abrir, conta: espaco });
    return console.log(`✓ ${rotulo(e)} conectado${e.conta ? ` como ${e.conta}` : ''}`);
  }
  if (sub === 'sair') {
    google.desconectar(espaco);
    return console.log(`✓ login do Google ${espaco === 'principal' ? 'do espaço principal' : `do espaço ${espaco}`} esquecido neste computador`);
  }
  const espacos = typeof o.espaco === 'string' ? [espaco] : require('../core/espacos.js').listar().map((e) => e.slug);
  console.log('');
  for (const slug of espacos) {
    const e = google.estado(slug);
    const falta = !e.temCliente ? `falta o cliente OAuth ${e.cliente === 'pessoal' ? 'pessoal — `google cliente-pessoal <arquivo>`' : ''}` : `não conectado — \`google entrar${slug === 'principal' ? '' : ` --espaco ${slug}`}\``;
    console.log(`  ${rotulo(e).padEnd(24)} ${e.conectado ? `conectado${e.conta ? ` (${e.conta})` : ''}` : falta}`);
  }
  console.log('');
}

/**
 * `briefing conferir <arquivo>` (ou `-` para ler do terminal): a conferência do padrão de briefing.
 * Diz se o briefing está pronto para o Biel ou o que falta, card por card. Só lê; não grava nada.
 */
function cmdBriefing(resto) {
  const [sub, arquivo] = resto.filter((a) => !a.startsWith('--'));
  if (sub !== 'conferir' || !arquivo) throw new Error('uso: briefing conferir <arquivo.txt | ->');
  const texto = fs.readFileSync(arquivo === '-' ? 0 : arquivo, 'utf8');
  const padrao = require('../core/briefing-padrao.js');
  if (!padrao.ehPadrao(texto)) throw new Error('a 1ª linha não é "BRIEFING BIEL v1" — este texto não está no padrão (veja docs/PADRAO-BRIEFING-BIEL.md)');
  const r = padrao.ler(texto);
  const c = r.cabecalho;
  console.log(`\n  ${c.peca || '(sem PEÇA)'} · ${c.cliente || '(sem CLIENTE)'} · ${c.tipo || '(sem TIPO)'}${c.data ? ` · ${c.data}` : ''} · ${r.cards.length} card(s)`);
  for (const k of r.cards) {
    const foto = k.soTexto ? 'só texto' : !k.foto ? 'sem FOTO' : k.foto.tipo === 'drive' ? 'foto do Drive' : k.foto.tipo === 'acervo' ? 'do acervo' : k.foto.tipo === 'ia' ? 'IA' : 'pasta';
    console.log(`  card ${k.numero}: ${(k.titulo || '—').split('\n')[0].slice(0, 60)}${k.destaque ? ' · destaque' : ''}${k.textos.length ? ` · ${k.textos.length} texto(s)` : ''}${k.cta ? ' · CTA' : ''} · ${foto}`);
  }
  if (!r.avisos.length) return console.log('\n  ✓ pronto para o Biel\n');
  console.log(`\n  ✗ ${r.avisos.length} coisa(s) a acertar:`);
  for (const a of r.avisos) console.log(`  · ${a.card ? `card ${a.card}` : 'cabeçalho'} · ${a.rotulo} · ${a.problema} · ${a.fazer}`);
  console.log('');
  process.exitCode = 1;
}

async function principal() {
  const [, , comando, ...resto] = process.argv;
  const o = opcoes(resto);
  const alvo = resto.find((a) => !a.startsWith('--'));

  try {
    switch (comando) {
      case 'clientes': return cmdClientes();
      case 'importar': return cmdImportar(alvo, o);
      case 'tokens': return cmdTokens(alvo);
      case 'fontes': return await cmdFontes(o);
      case 'modelos': return cmdModelos(o);
      case 'pecas': return cmdPecas();
      case 'enviar': return await enviarPeca(Number(alvo), o);
      case 'fotos': return cmdFotos(alvo);
      case 'fotos:importar': return cmdImportarFotos(alvo, o);
      case 'classificar': return cmdClassificar(alvo, o);
      case 'gerar': return await cmdGerar(alvo, o);
      case 'previa': return await cmdPrevia(alvo, o);
      case 'modelo': return await cmdModelo(resto, o);
      case 'imagem': return await cmdImagem(resto, o);
      case 'material': return await cmdMaterial(resto, o);
      case 'opcoes': return await cmdOpcoes(resto, o);
      case 'sync': return await cmdSync(resto);
      case 'google': return await cmdGoogle(resto, o);
      case 'briefing': return cmdBriefing(resto);
      case 'biblioteca': return cmdBiblioteca(o.geral ? null : alvo, o);
      case 'cards': return cmdCards(o.geral ? null : alvo, o);
      case 'espacos': return cmdEspacos(o);
      case 'demandas': return await cmdDemandas(o);
      case 'lote': return await cmdLote(resto, o);
      default: return ajuda();
    }
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
  } finally {
    base.backup();
    base.fechar();
  }
}

// Rodado como comando, executa; carregado pelo teste (Story 9.1a), só entrega os comandos para
// serem chamados com ClickUp, Drive e navegador falsos.
if (require.main === module) principal();

module.exports = { cmdDemandas, cmdLote, soltos };
