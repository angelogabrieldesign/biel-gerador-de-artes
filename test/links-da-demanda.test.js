'use strict';

/**
 * Os links da descrição da tarefa (29/09/2026, pedido dele: "quando tem o link do material na
 * descrição é para estar acessível para visualizar"). A descrição é a do antes e depois da Dra.
 * Exemplo (07/10) com os ids trocados: a pasta real é de fotos de paciente e o id não entra no git.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.GERADOR_BASE = require('node:path').join(require('node:os').tmpdir(), `links-${process.pid}.db`);
const clickup = require('../src/core/clickup.js');
const material = require('../src/core/material.js');

const PASTA = 'PASTAdeTESTE0000000000000000000';
const DESCRICAO = [
  '# DIRECIONAMENTO',
  '**REFERÊNCIA:** seguir o padrão visual já aprovado para os resultados da Dra. Teste',
  `**MATERIAL:** [https://drive.google.com/drive/folders/${PASTA}?usp=drive\\_link](https://drive.google.com/drive/folders/${PASTA}?usp=drive_link)`,
  'Modelo no Figma: https://www.figma.com/design/ABC/Arquivo?node-id=1-2.',
  'Foto: https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000000/view',
].join('\n');

test('todos os links, um só por URL (o markdown repete), limpos e com o rótulo da origem', () => {
  const links = clickup.linksDaDescricao(DESCRICAO);
  assert.deepEqual(links.map((l) => [l.tipo, l.papel]), [['pasta', 'material'], ['figma', null], ['arquivo', null]]);
  assert.equal(links[0].url, `https://drive.google.com/drive/folders/${PASTA}?usp=drive_link`, 'sem a barra do drive\\_link');
  assert.equal(links[1].url, 'https://www.figma.com/design/ABC/Arquivo?node-id=1-2', 'o ponto final da frase fica de fora');
  assert.match(links[0].rotulo, /Pasta do Drive/);
});

test('a referência em texto aparece; em link, fica para a lista de links', () => {
  assert.equal(clickup.referenciaEmTexto(DESCRICAO), 'seguir o padrão visual já aprovado para os resultados da Dra. Teste');
  assert.equal(clickup.referenciaEmTexto('**REFERÊNCIA:** [https://x.com/a](https://x.com/a)'), null);
});

test('o material: os arquivos da pasta e das subpastas, fotos primeiro, sem baixar nada', () => {
  const pastas = {
    [PASTA]: [
      { id: 'v1', name: 'take.mp4', mimeType: 'video/mp4', videoMediaMetadata: { width: 720, height: 1280 } },
      { id: 'sub', name: 'Comparativos', mimeType: 'application/vnd.google-apps.folder' },
      { id: 'f2', name: 'foto 10.jpg', mimeType: 'image/jpeg', imageMediaMetadata: { width: 1920, height: 1920 } },
      { id: 'f1', name: 'foto 2.jpg', mimeType: 'image/jpeg' },
    ],
    sub: [{ id: 'f3', name: 'depois.jpg', mimeType: 'image/jpeg' }],
  };
  const lista = material.arquivosDoLink(`https://drive.google.com/drive/folders/${PASTA}?usp=drive_link`, { listarPasta: (id) => pastas[id] || [] });
  assert.deepEqual(lista.map((a) => [a.tipo, a.onde, a.nome]), [
    ['imagem', '', 'foto 2.jpg'], ['imagem', '', 'foto 10.jpg'], ['imagem', 'Comparativos', 'depois.jpg'], ['video', '', 'take.mp4'],
  ]);
  assert.deepEqual([lista[1].largura, lista[1].altura], [1920, 1920]);
  assert.match(lista[0].link, /drive\.google\.com\/file\/d\/f1/);
});

test('link de arquivo: ele mesmo; link que não é do Drive: diz para abrir no navegador', () => {
  const um = material.arquivosDoLink('https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000000/view', { metadados: () => ({ name: 'a.jpg', mimeType: 'image/jpeg' }) });
  assert.deepEqual(um.map((a) => [a.id, a.tipo]), [['ARQUIVOdeTESTE000000000000000', 'imagem']]);
  assert.throws(() => material.arquivosDoLink('https://www.figma.com/x'), /abra no navegador/);
});

// ── os comentários (item 1 do plano lado a lado, 29/09/2026) ────────────────────────────────
test('comentários: do mais recente, links do texto E dos anexos (que no texto vêm só pelo nome)', () => {
  const r = clickup.lerComentarios({ comments: [
    { id: 1, date: '1000', user: { username: 'Copy' }, comment_text: 'Troca a foto do card 3: https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000000/view.',
      comment: [{ text: 'Troca a foto…' }] },
    { id: 2, date: '3000', user: { username: 'Cliente' }, comment_text: 'nova.jpg', resolved: false,
      comment: [{ text: 'nova.jpg' }, { attachment: { url: 'https://t.clickup-attachments.com/nova.jpg', title: 'nova.jpg' } }] },
    { id: 3, date: '2000', comment_text: 'ok', resolved: true },
  ] });
  assert.deepEqual(r.map((c) => c.id), ['2', '3', '1']);
  assert.deepEqual(r[0].links.map((l) => [l.tipo, l.rotulo]), [['anexo', '📎 nova.jpg']]);
  assert.deepEqual(r[2].links.map((l) => [l.tipo, l.url]), [['arquivo', 'https://drive.google.com/file/d/ARQUIVOdeTESTE000000000000000/view']]);
  assert.equal(r[1].resolvido, true);
  assert.equal(r[1].autor, 'alguém');
});

// ── Fotos-Cliente-Clínica (item 4 do plano lado a lado, 29/09/2026) ─────────────────────────
const drive = require('../src/core/drive.js');
const PASTA_DE = (id, name) => ({ id, name, mimeType: 'application/vnd.google-apps.folder' });
test('fotos do cliente: pelo caminho 02 - Material Apoio › Fotos-Cliente-Clínica, com qualquer grafia', () => {
  const arvore = {
    raiz: [PASTA_DE('a', '01 - Contratos'), PASTA_DE('apoio', '02 - Material Apoio Audiovisual — Dra Teste')],
    apoio: [PASTA_DE('x', 'Identidade-Visual'), PASTA_DE('fotos', 'FOTOS CLIENTE - CLÍNICA')],
  };
  const p = drive.pastaDeFotosDoCliente('Dra. Teste', { acharPastaCliente: () => ({ id: 'raiz', name: 'Dra Teste' }), listarPasta: (id) => arvore[id] || [] });
  assert.deepEqual([p.id, p.nome], ['fotos', 'Dra Teste']);
  assert.match(p.url, /folders\/fotos$/);
  assert.throws(() => drive.pastaDeFotosDoCliente('Dra. Teste', { acharPastaCliente: () => ({ id: 'raiz', name: 'Dra Teste' }), listarPasta: (id) => (id === 'raiz' ? arvore.raiz : []) }), /Fotos-Cliente-Clínica/);
});

test('a grade usa a miniatura do Drive em 400px (a foto inteira só quando ele escolhe)', () => {
  const [f] = material.arquivosDoLink(`https://drive.google.com/drive/folders/${PASTA}`, { listarPasta: () => [{ id: 'f', name: 'a.jpg', mimeType: 'image/jpeg', thumbnailLink: 'https://lh3.googleusercontent.com/x=s220' }] });
  assert.equal(f.miniatura, 'https://lh3.googleusercontent.com/x=s400');
});
