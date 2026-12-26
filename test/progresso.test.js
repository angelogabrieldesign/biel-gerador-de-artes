'use strict';

/**
 * Story 1.8, AC4 (27/09/2026, pendência do QA): a barra de progresso não invade a área do texto —
 * medida no render de verdade, como os outros blocos. Os textos vão no TAMANHO MÁXIMO que cada
 * campo aceita (o pior caso), em todos os quadros de um carrossel de 3.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_TESTE = path.join(os.tmpdir(), `gerador-progresso-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;
const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');
process.on('exit', () => { for (const s of ['', '-wal', '-shm']) { try { fs.unlinkSync(BASE_TESTE + s); } catch { /* já não existe */ } } });

base.executar("INSERT INTO cliente (slug, nome, ativo) VALUES ('bar', 'Dr. Barra', 1)");
const cliente = base.consultarUm("SELECT id FROM cliente WHERE slug = 'bar'");
const MODELO = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.json'), 'utf8'));
const HTML = fs.readFileSync(path.join(__dirname, '../templates/carrossel/tpl-carrossel-01.html'), 'utf8');

/** Cada campo de texto cheio até o limite dele (max_caracteres do modelo). */
const cheio = (n) => 'Uma frase de teste bem comprida para encher o campo até o limite do modelo, '.repeat(5).slice(0, n).trim();
const VALORES = Object.fromEntries(MODELO.slots.filter((s) => s.tipo === 'texto').map((s) => [s.slot, cheio(s.max_caracteres)]));

let nav;
before(async () => { nav = await require('playwright').chromium.launch(); });
after(async () => { await nav.close(); });

async function medir(quadro, escolhas = { progresso: 'barra' }) {
  const { html } = render.montarHtml({ clienteId: cliente.id, templateHtml: HTML, largura: MODELO.largura, altura: MODELO.altura, valores: VALORES, escolhas, quadro });
  const p = await nav.newPage({ viewport: { width: MODELO.largura, height: MODELO.altura } });
  await p.setContent(html);
  await p.evaluate(`(${render.AJUSTAR})()`);
  await p.evaluate(`(${render.ANCORAR})()`);
  const r = await p.evaluate(`(() => {
    const caixa = (el) => { const b = el.getBoundingClientRect(); return { nome: el.dataset.slot || el.className, x: b.left, y: b.top, r: b.right, b: b.bottom, vis: getComputedStyle(el).display !== 'none' && b.width > 0 && b.height > 0 }; };
    return { barra: caixa(document.querySelector('.progresso')), blocos: [...document.querySelectorAll('.bloco, [data-slot], .assinatura, .seta, .logo')].map(caixa).filter((c) => c.vis) };
  })()`);
  await p.close();
  return r;
}
const cruza = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;

for (const atual of [1, 2, 3]) {
  test(`quadro ${atual}/3 com os textos no máximo: a barra fica dentro da arte e não encosta em nada`, async () => {
    const { barra, blocos } = await medir({ atual, total: 3 });
    assert.ok(barra.vis, 'a barra ligada aparece');
    assert.ok(barra.x >= 0 && barra.y >= 0 && barra.r <= MODELO.largura && barra.b <= MODELO.altura, `fora da arte: ${JSON.stringify(barra)}`);
    const invadidos = blocos.filter((b) => cruza(barra, b)).map((b) => b.nome);
    assert.deepEqual(invadidos, [], `a barra invade: ${invadidos.join(', ')}`);
    assert.ok(blocos.some((b) => b.nome === 'texto'), 'o texto do quadro foi medido');
  });
}

test('desligada (o padrão), a barra não aparece', async () => {
  const { barra } = await medir({ atual: 2, total: 3 }, {});
  assert.equal(barra.vis, false);
});
