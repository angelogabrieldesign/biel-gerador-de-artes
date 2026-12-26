'use strict';

/**
 * A tela não tem cópia da regra do modelo (Story 9.1b, AC 8, 20/10/2026).
 *
 * Ressalva do @qa na 9.1a: "duas cópias da regra do modelo — mexer em `app.js` sem mexer no teste não
 * reprova nada". Desde a 9.1b o canal `demanda` (main.js) chama `escolherModelo` (núcleo) e
 * `puxarDemandaDeFato` (app.js) só aplica o que ele devolveu. Este teste lê as duas fontes e reprova
 * se a escolha voltar a ser escrita à mão nelas: mexer na regra é mexer SÓ no núcleo.
 *
 * Não reprova a ordem da LISTA do estúdio (`desenharSeletorDeModelos` põe os do cliente primeiro por
 * `dono === estado.slug`): aquilo desenha o seletor, não escolhe o modelo da demanda.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FONTES = {
  'src/ui/main.js': fs.readFileSync(path.join(__dirname, '../src/ui/main.js'), 'utf8'),
  'src/ui/render/app.js': fs.readFileSync(path.join(__dirname, '../src/ui/render/app.js'), 'utf8'),
};

// o que é a regra escrita à mão (o que estava em main.js 1002–1031 e app.js 4942–4969 até a 9.1b)
const COPIAS = [
  ['o "mais aprovado" decidido na tela (preferencias.modelo / preferencias.ultimo)', /preferencias\??\.(?:modelo|ultimo)\b/],
  ['o próprio do cliente primeiro por `sort` (dono === slugDaDemanda)', /dono\s*===\s*slugDaDemanda/],
  ['os campos de antes do canal (modeloSugerido / modeloDoCliente)', /\bmodelo(?:Sugerido|DoCliente)\b/],
];

const semComentario = (fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1');

test('main.js e app.js não escolhem o modelo à mão', () => {
  for (const [arquivo, fonte] of Object.entries(FONTES)) {
    const codigo = semComentario(fonte);
    for (const [nome, re] of COPIAS) {
      const achado = re.exec(codigo);
      assert.ok(!achado, `${arquivo}: ${nome} — "${achado?.[0]}". A regra mora em src/core/escolher-modelo.js`);
    }
  }
});

test('o canal `demanda` escolhe pelo núcleo e a tela aplica o que ele devolve', () => {
  const canal = /canal\('demanda',[\s\S]*?\n\}\);/.exec(FONTES['src/ui/main.js'])?.[0] || '';
  assert.ok(/escolherModelo\(/.test(canal), 'o canal chama escolherModelo');
  assert.ok(/modeloEscolhido/.test(canal), 'o canal devolve o modelo escolhido');
  assert.ok(/porqueDoModelo/.test(canal), 'e o porquê');
  const puxar = /async function puxarDemandaDeFato\([\s\S]*?\n\}\n/.exec(FONTES['src/ui/render/app.js'])?.[0] || '';
  assert.ok(/d\.modeloEscolhido/.test(puxar), 'puxarDemandaDeFato aplica d.modeloEscolhido');
  assert.ok(!/gerador\.aprendizado\(/.test(puxar), 'puxarDemandaDeFato não pede mais o aprendizado');
});

// Gate da 9.1b (@qa, 20/10/2026): os padrões acima são LITERAIS — a regra reescrita com outro nome
// (`dono === casado?.slug`, `x.modelo !== ...`) passava. Dentro do canal e de `puxarDemandaDeFato`
// não cabe NENHUM ingrediente da escolha: dono, servePara/serveAoCliente, sort, listar por tipo.
test('o canal `demanda` e `puxarDemandaDeFato` não têm ingrediente da escolha do modelo', () => {
  const canal = semComentario(/canal\('demanda',[\s\S]*?\n\}\);/.exec(FONTES['src/ui/main.js'])?.[0] || '');
  const puxar = semComentario(/async function puxarDemandaDeFato\([\s\S]*?\n\}\n/.exec(FONTES['src/ui/render/app.js'])?.[0] || '');
  assert.ok(canal && puxar, 'achou os dois trechos');
  const proibidos = [/\.dono\b/, /\bservePara\b/, /\bserveAoCliente\b/, /\.sort\(/, /modelos\.listar\(\s*\{/];
  for (const [nome, trecho] of [['canal demanda', canal], ['puxarDemandaDeFato', puxar]]) {
    for (const re of proibidos) assert.ok(!re.test(trecho), `${nome}: "${re.exec(trecho)?.[0]}" — a regra mora em src/core/escolher-modelo.js`);
  }
  assert.ok(!/preferencias|aprendizado/.test(puxar), 'puxarDemandaDeFato: preferências/aprendizado são do núcleo');
});
