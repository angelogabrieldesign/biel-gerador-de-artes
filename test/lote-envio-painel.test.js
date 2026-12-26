'use strict';

/**
 * O envio do lote como a tela o mostra (Story 9.4b, 20/10/2026): o botão "Enviar N aprovadas" por
 * situação, a conferência final (as "assim mesmo" e a copy que mudou em destaque, a pergunta com as
 * contas), a barra e o chip, o relatório com o botão de cada problema, a pergunta do envio que parou no
 * meio, a frase do fim e a revisão trancada na enviada.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const ep = require('../src/core/lote-envio-painel.js');
const lotes = require('../src/core/lotes.js');

const feito = { copia: 'feito', comentario: 'feito', status: 'feito', responsavel: 'feito' };
const aprov = (extra = {}) => ({ decisao: 'aprovada', em: '2026-10-21T12:00:00.000Z', ...extra });
const dem = (tarefa, extra = {}) => ({ tarefa, nome: `24/10 Capa ${tarefa} | Dra. Ana`, situacao: 'pronta', ...extra });

test('as que faltam enviar andam juntas com o núcleo (lotes.FALTAM_ENVIO e retomarEnvio)', () => {
  assert.deepEqual([...ep.FALTAM_ENVIO].sort(), [...lotes.FALTAM_ENVIO].sort());
  for (const situacao of lotes.SITUACOES_DO_ENVIO) {
    const lote = { demandas: [dem('x', { revisao: aprov(), envio: { situacao } })] };
    assert.equal(ep.faltam(lote), lotes.retomarEnvio(lote).length, situacao);
  }
  assert.equal(ep.faltam({ demandas: [dem('x', { revisao: aprov() })] }), 1, 'sem envio: ainda falta');
});

test('o relatório é o mesmo do núcleo (lote-envio.js o importa daqui)', () => {
  assert.equal(require('../src/core/lote-envio.js').relatorio, ep.relatorio);
});

test('o botão: N = as aprovadas que faltam; desligado com o porquê em cada situação', () => {
  const lote = { id: 'L', estado: 'concluido', demandas: [dem('a', { revisao: aprov() }), dem('b', { revisao: aprov() }), dem('c', { revisao: { decisao: 'pulada' } }), dem('d')] };
  assert.deepEqual(ep.botao(lote), { n: 2, rotulo: 'Enviar 2 aprovadas', desligado: false, porque: null });
  const um = { ...lote, demandas: [dem('a', { revisao: aprov() })] };
  assert.equal(ep.botao(um).rotulo, 'Enviar 1 aprovada');
  // 0 aprovadas
  const nenhuma = { ...lote, demandas: [dem('c', { revisao: { decisao: 'pulada' } }), dem('d')] };
  assert.deepEqual(ep.botao(nenhuma), { n: 0, rotulo: 'Enviar 0 aprovadas', desligado: true, porque: 'nenhuma demanda aprovada — revise primeiro' });
  // preparando: no app (o filho) ou no arquivo
  assert.equal(ep.botao(lote, { rodando: true, modo: 'preparar' }).porque, 'espere a fila terminar');
  assert.equal(ep.botao({ ...lote, estado: 'preparando' }).porque, 'espere a fila terminar');
  assert.equal(ep.botao(lote, { rodando: true, modo: 'refazer' }).desligado, true);
  // enviando
  assert.equal(ep.botao(lote, { rodando: true, modo: 'enviar' }).porque, 'o lote está sendo enviado agora');
  assert.equal(ep.botao({ ...lote, envio: { estado: 'enviando' } }).porque, 'o lote está sendo enviado agora');
  // as aprovadas já foram
  const foram = { ...lote, envio: { estado: 'concluido' }, demandas: [dem('a', { revisao: aprov(), envio: { situacao: 'enviada', ciclo: feito } })] };
  assert.equal(ep.botao(foram).porque, 'as aprovadas já foram enviadas');
  // a que falhou na conferência e foi aprovada de novo volta a faltar (a regra do núcleo)
  const deNovo = { ...foram, demandas: [dem('a', { revisao: aprov(), envio: { situacao: 'falhou', etapa: 'conferir' } })] };
  assert.equal(ep.botao(deNovo).n, 1);
  const falhouNoDrive = { ...foram, demandas: [dem('a', { revisao: aprov(), envio: { situacao: 'falhou', etapa: 'Drive' } })] };
  assert.equal(ep.botao(falhouNoDrive).n, 0, 'falhou no Drive é do "tentar de novo", não do Enviar');
});

test('a conferência final: cliente, tipo e a pasta do dia; "assim mesmo" e a copy que mudou em destaque, no topo; uma pergunta com as contas', () => {
  const lote = {
    id: 'L',
    demandas: [
      dem('a', { revisao: aprov() }),
      dem('b', { revisao: aprov({ assimMesmoComErro: true, erros: [{ texto: 'a foto do card 1 sai borrada' }] }) }),
      dem('c', { revisao: aprov() }),
      dem('d', { revisao: { decisao: 'pulada' } }),
      // a que já comentou numa rodada anterior não avisa de novo (o comentário nunca se repete)
      dem('e', { revisao: aprov(), envio: { situacao: 'nao-enviada', ciclo: { comentario: 'feito' } } }),
    ],
  };
  const itens = [
    { tarefa: 'a', cliente: 'Dra. Ana', dia: '2026-10-24', medidas: { tipo: 'capa' } },
    { tarefa: 'b', cliente: 'Dr. Rui', dia: '2026-10-25', medidas: { tipo: 'carrossel' } },
    { tarefa: 'c', cliente: 'Dra. Ana', dia: '2026-10-24', medidas: { tipo: 'estatico' } },
    { tarefa: 'e', cliente: 'Dra. Ana', dia: '2026-10-24', medidas: { tipo: 'capa' } },
  ];
  const c = ep.conferenciaFinal(lote, itens, { copyMudou: { c: '2026-10-21T09:00:00.000Z' } });
  assert.equal(c.n, 4);
  assert.equal(c.m, 3);
  assert.equal(c.pergunta, 'Enviar 4 peças e avisar 3 copies?');
  assert.equal(c.emDestaque, 2);
  assert.deepEqual(c.linhas.map((l) => l.tarefa), ['b', 'c', 'a', 'e'], 'as em destaque no topo, as outras na ordem do lote');
  assert.deepEqual(c.linhas[0].destaques, ['aprovada assim mesmo, com erro: a foto do card 1 sai borrada']);
  assert.deepEqual(c.linhas[1].destaques, ['a copy mudou no ClickUp depois da preparação']);
  assert.equal(c.linhas[0].pasta, 'Drive: Dr. Rui · pasta do dia 25/10');
  assert.equal(c.linhas[0].tipo, 'carrossel');
  assert.equal(c.linhas[1].tipo, 'estático');
  assert.equal(c.linhas[2].cliente, 'Dra. Ana');
  const uma = ep.conferenciaFinal({ demandas: [dem('a', { revisao: aprov() })] }, itens);
  assert.equal(uma.pergunta, 'Enviar 1 peça e avisar 1 copy?');
});

test('a barra e o chip: a rodada de agora (envio.fila), a espera do 429, a do estúdio e a frase do fim', () => {
  const ini = '2026-10-21T12:00:00.000Z';
  const depois = '2026-10-21T12:00:05.000Z';
  const antes = '2026-10-20T12:00:00.000Z';
  const lote = {
    envio: { estado: 'enviando', iniciadoEm: ini, fila: ['a', 'b', 'c', 'd'] },
    demandas: [
      dem('a', { revisao: aprov(), envio: { situacao: 'enviada', ciclo: feito, em: depois } }),
      dem('b', { revisao: aprov(), envio: { situacao: 'enviando', em: depois } }),
      // enviada numa rodada ANTERIOR, sem aviso, na fila desta ("tentar de novo"): ainda não conta
      dem('c', { revisao: aprov(), envio: { situacao: 'enviada', em: antes } }),
      dem('d', { revisao: aprov(), envio: { situacao: 'na fila', em: antes } }),
      dem('x', { revisao: { decisao: 'pulada' }, envio: { situacao: 'nao-enviada', em: ini } }),
    ],
  };
  assert.deepEqual([ep.contagem(lote).feitas, ep.contagem(lote).total], [1, 4]);
  assert.equal(ep.barra(lote, (t) => (t === 'b' ? 'Dra. Ana · “O título”' : null)), '1 de 4 · enviando Dra. Ana · “O título”');
  assert.equal(ep.chip(lote), 'envio 1/4');
  lote.envio.aguardando = 'esperando o ClickUp liberar (retoma em 42 s)';
  assert.equal(ep.barra(lote), '1 de 4 · esperando o ClickUp liberar (retoma em 42 s)');
  assert.equal(ep.chip(lote), 'envio 1/4 · esperando');
  delete lote.envio.aguardando;
  lote.envio.estado = 'concluido';
  assert.equal(ep.barra(lote), ep.fraseDoFim(lote));
  lote.envio.estado = 'interrompido';
  assert.equal(ep.barra(lote), '1 de 4 · o envio parou no meio');
});

test('a frase do fim: "Envio concluído: 9 enviadas, 1 falhou" (a do aviso do sistema)', () => {
  const enviadas = Array.from({ length: 9 }, (_, i) => dem(`e${i}`, { revisao: aprov(), envio: { situacao: 'enviada', ciclo: feito } }));
  const lote = { envio: { estado: 'concluido' }, demandas: [...enviadas, dem('f', { revisao: aprov(), envio: { situacao: 'falhou', etapa: 'Drive', motivo: 'x', retomavel: true } })] };
  assert.equal(ep.fraseDoFim(lote), 'Envio concluído: 9 enviadas, 1 falhou');
  lote.demandas[0].envio.ciclo = { ...feito, comentario: 'pendente' };
  lote.demandas.push(dem('g', { revisao: aprov(), envio: { situacao: 'falhou', etapa: 'Drive', motivo: 'x' } }));
  assert.equal(ep.fraseDoFim(lote), 'Envio concluído: 9 enviadas, 1 sem aviso à copy, 2 falharam');
  lote.envio.estado = 'cancelado';
  assert.match(ep.fraseDoFim(lote), /^Envio cancelado: /);
  assert.equal(ep.fraseDoFim({ envio: { estado: 'concluido' }, demandas: [enviadas[1]] }), 'Envio concluído: 1 enviada');
});

test('o relatório na tela: o botão que leva a cada problema e quantas o "tentar de novo" pega', () => {
  const lote = {
    envio: { estado: 'concluido' },
    demandas: [
      dem('ok', { revisao: aprov(), envio: { situacao: 'enviada', ciclo: feito, link: 'https://drive/pasta', avisada: 'Copy Exemplo' } }),
      dem('sem', { revisao: aprov(), envio: { situacao: 'enviada', ciclo: { ...feito, comentario: 'pendente' }, etapa: 'ClickUp: comentário', motivo: '429', link: 'https://drive/p2', retomavel: true } }),
      dem('drive', { revisao: aprov(), envio: { situacao: 'falhou', etapa: 'Drive', motivo: 'cota', retomavel: true } }),
      dem('mudou', { revisao: { decisao: null }, envio: { situacao: 'falhou', etapa: 'conferir', motivo: 'a peça mudou depois de aprovada — reveja', retomavel: false } }),
      dem('pulou', { revisao: { decisao: 'pulada' }, envio: { situacao: 'nao-enviada', motivo: 'você pulou' } }),
    ],
  };
  const r = ep.relatorioNaTela(lote);
  const acoes = Object.fromEntries(r.linhas.map((l) => [l.tarefa, l.botoes.map((b) => b.acao)]));
  assert.deepEqual(acoes, { ok: ['pasta'], sem: ['avisar', 'pasta'], drive: ['clickup'], mudou: ['revisao'], pulou: [] });
  assert.equal(r.linhas.find((l) => l.tarefa === 'sem').botoes[0].rotulo, 'avisar a copy');
  assert.equal(r.linhas.find((l) => l.tarefa === 'mudou').botoes[0].rotulo, 'voltar à revisão da peça');
  // a que falhou na conferência NÃO é retomável (foi desaprovada): o "tentar de novo" pega 2
  assert.equal(r.tentarDeNovo, 2);
  assert.deepEqual(r.totais, { enviadas: 2, avisadas: 1, semAviso: 1, falharam: 2, naoEnviadas: 1 });
  const sobra = ep.relatorioNaTela({ demandas: [dem('s', { envio: { situacao: 'enviada', ciclo: feito, sobrando: ['04 - Card 4.png'] } })] });
  assert.match(sobra.linhas[0].texto, /ficaram na pasta de versão anterior: 04 - Card 4\.png$/);
});

test('o envio que parou no meio: pergunta só parado, interrompido e com alguma que falta', () => {
  const ini = new Date(2026, 9, 21, 10, 5).toISOString();
  const lote = {
    envio: { estado: 'interrompido', iniciadoEm: ini },
    demandas: [
      dem('a', { revisao: aprov(), envio: { situacao: 'enviada', ciclo: feito } }),
      dem('b', { revisao: aprov(), envio: { situacao: 'na fila' } }),
      dem('c', { revisao: aprov(), envio: { situacao: 'na fila' } }),
    ],
  };
  assert.equal(ep.perguntar(lote), true);
  assert.equal(ep.perguntar(lote, { rodando: true }), false, 'rodando, nunca');
  assert.equal(ep.perguntaDoInterrompido(lote), 'o envio de 21/10 parou no meio — retomar as 2 que faltam?');
  lote.demandas[2].envio.situacao = 'enviada';
  assert.equal(ep.perguntaDoInterrompido(lote), 'o envio de 21/10 parou no meio — retomar a 1 que falta?');
  assert.equal(ep.perguntar({ ...lote, envio: { ...lote.envio, estado: 'concluido' } }), false);
  // descartar (lotes.descartarEnvio): as que faltavam viram "não enviada" e as enviadas ficam; não pergunta mais
  const descartado = lotes.descartarEnvio(structuredClone(lote));
  assert.equal(descartado.envio.estado, 'cancelado');
  assert.deepEqual(descartado.demandas.map((d) => d.envio.situacao), ['enviada', 'nao-enviada', 'enviada']);
  assert.deepEqual(descartado.demandas[0].envio, lote.demandas[0].envio, 'a enviada não muda');
  assert.equal(ep.perguntar(descartado), false);
  // a que estava no meio e já subiu (drive: true) fica ENVIADA, nunca "não enviada"
  const noMeio = lotes.descartarEnvio({ envio: { estado: 'interrompido' }, demandas: [dem('m', { revisao: aprov(), envio: { situacao: 'enviando', drive: true } })] });
  assert.equal(noMeio.demandas[0].envio.situacao, 'enviada');
});

test('a revisão trancada: "enviada em DD/MM às HH:MM" na enviada; durante o envio, todas', () => {
  const quando = new Date(2026, 9, 21, 14, 7).toISOString();
  const enviada = dem('a', { revisao: aprov(), envio: { situacao: 'enviada', enviadaEm: quando, em: new Date(2026, 9, 21, 14, 0).toISOString() } });
  assert.equal(ep.enviadaEm(enviada), 'enviada em 21/10 às 14:07');
  assert.equal(ep.trancada(enviada), 'enviada em 21/10 às 14:07 — não dá mais para desaprovar nem refazer');
  // sem `enviadaEm` (enviada antes da 9.4b): a hora em que a demanda começou
  const velha = dem('v', { envio: { situacao: 'enviada', em: new Date(2026, 9, 20, 9, 30).toISOString() } });
  assert.equal(ep.enviadaEm(velha), 'enviada em 20/10 às 09:30');
  const falhou = dem('f', { revisao: aprov(), envio: { situacao: 'falhou' } });
  assert.equal(ep.trancada(falhou), null);
  assert.equal(ep.trancada(dem('n')), null);
  assert.equal(ep.trancada(dem('n'), { enviando: true }), 'o lote está sendo enviado agora');
  assert.equal(ep.trancada(enviada, { enviando: true }), 'o lote está sendo enviado agora');
});
