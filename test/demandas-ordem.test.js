'use strict';

/**
 * Story 1.5, AC4 (27/09/2026, pendência do QA): as demandas saem pela DATA DE POSTAGEM, juntando as
 * listas — a de amanhã antes da de semana que vem, venha de que lista vier — e a sem data no fim.
 * ClickUp falso; a data sai do nome da tarefa, como na Agenda de Postagem.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.CLICKUP_API_KEY = 'falso';
process.env.GERADOR_CLICKUP_LISTAS = JSON.stringify({ 'lista-teste-a': 'Lista A', 'lista-teste-b': 'Lista B' });
const clickup = require('../src/core/clickup.js');

// duas listas em que a data vem do NOME (a de Planos de Ação usa o prazo — fica de fora aqui)
const [A, B] = Object.keys(clickup.LISTAS_DO_DESIGNER);
const TAREFAS = {
  [A]: ['15/10 (Qua) Estático | Dr. Quinze', 'Estático sem data | Dr. Sem Data', '03/10 (Sex) Estático | Dr. Tres'],
  [B]: ['07/10 (Ter) Carrossel | Dr. Sete', '01/10 (Qua) Estático | Dr. Um'],
};

test('juntando as listas, sai pela data de postagem, e a sem data vai para o fim', async () => {
  global.fetch = async (url) => {
    let corpo = {};
    if (/\/user$/.test(url)) corpo = { user: { id: 1, username: 'eu' } };
    const lista = /\/list\/([^/]+)\/task/.exec(url)?.[1];
    if (lista) corpo = { tasks: (TAREFAS[lista] || []).map((name, i) => ({ id: `${lista}-${i}`, name, status: { status: 'a fazer' }, url: 'x', description: '' })) };
    return { ok: true, status: 200, text: async () => JSON.stringify(corpo) };
  };
  const { demandas } = await clickup.minhasDemandas({ listas: [A, B], forcar: true });
  const clientes = demandas.map((d) => d.nome.split('| ')[1]);
  assert.deepEqual(clientes, ['Dr. Um', 'Dr. Tres', 'Dr. Sete', 'Dr. Quinze', 'Dr. Sem Data']);
});
