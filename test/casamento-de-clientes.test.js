'use strict';

/**
 * "É o mesmo cliente?" respondido igual no Biel e no Worker do plugin do Figma (29/09/2026,
 * item 5 do plano lado a lado). A tabela é uma só (fixtures/casamento-de-clientes.json): caso novo
 * entra nela e vale para os dois. O Worker é lido do repositório do plugin quando ele está na
 * máquina — é a MESMA função, sem cópia, para as duas não se afastarem em silêncio.
 *
 * O plugin (plugin/src/clientes.ts) fica de fora de propósito: ele casa o NOME DO ARQUIVO do Figma
 * ("Dra Exemplo - Carrossel 07/10") com o cliente, por pontuação — outra pergunta.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.GERADOR_BASE = path.join(os.tmpdir(), `casamento-${process.pid}.db`);
const drive = require('../src/core/drive.js');
const material = require('../src/core/material.js');
const { casos } = require('./fixtures/casamento-de-clientes.json');

test('Biel: cada caso da tabela', () => {
  for (const c of casos) assert.equal(drive.mesmaPessoa(c.a, c.b), c.mesma, `${c.a} × ${c.b}`);
});


test('dois clientes casando: o de nome igual; sem desempate, nenhum (nunca o primeiro da lista)', () => {
  const lista = [{ slug: 'drexemplo', nome: 'Dr Exemplo' }, { slug: 'drexemplofilho', nome: 'Dr Exemplo Filho' }];
  assert.equal(material.escolherCliente(lista, 'Dr. Exemplo').slug, 'drexemplo');
  assert.equal(material.escolherCliente(lista, 'Exemplo Filho').slug, 'drexemplofilho');
  // "Exemplo" casa com os dois e não é igual a nenhum: não escolhe
  assert.equal(material.escolherCliente([{ slug: 'a', nome: 'Dr Exemplo Filho' }, { slug: 'b', nome: 'Dr Exemplo Neto' }], 'Exemplo'), null);
  assert.equal(material.escolherCliente([{ slug: 'x', nome: 'Dra Terceira' }], 'Dra. Terceira').slug, 'x');
});
