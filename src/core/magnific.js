'use strict';

/**
 * Melhorar a qualidade da foto com IA (Magnific / Freepik).
 *
 * 🔴 Por que isto entrou: os vídeos da Dra. Exemplo são 720x1280 e a capa é
 * 1080x1920. Todo quadro tirado dali sobe esticado 1,5x, e o app já avisava isso
 * em vermelho — mas avisar não resolve. O autor perguntou se dava para usar o
 * Magnific, e dá.
 *
 * Onde está a API (descoberto em 15/09/2026, porque não era onde a anotação dizia):
 *
 *   ❌ api.magnific.com/v1/*       404 em tudo, inclusive /account
 *   ❌ api.magnific.ai/v1/upscaler 404
 *   ✅ api.freepik.com/v1/ai/image-upscaler   com a MESMA chave, no header
 *                                             x-freepik-api-key
 *
 * A Magnific foi comprada pela Freepik e o upscaler vive na API dela.
 *
 * 🔴 CUSTA CRÉDITO REAL. Medido: uma imagem de 360x640 em 2x custou 90
 * créditos. Por isso nada aqui roda sozinho: só quando pedido, e
 * a tela diz que vai gastar antes.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

// O host (26/10/2026): a documentação nova fala em api.magnific.com (x-magnific-api-key); o upscaler
// provado em 15/09 é este, com a chave no x-freepik-api-key. Fica o provado, trocável (e o teste usa um
// local, de mentira — nada gasta crédito).
const BASE = () => process.env.GERADOR_FREEPIK_API || 'https://api.freepik.com';
const API = 'https://api.freepik.com/v1/ai/image-upscaler';
const PASTA = require('./pastas.js').dados('melhoradas');
const PASTA_GERADAS = require('./pastas.js').dados('geradas');

/**
 * A chave do espaço principal, ou null: o ambiente de teste ou a que chegou pela sincronia
 * (ver ajustes.js).
 */
function chaveSeHouver() {
  return require('./ajustes.js').chave('magnific');
}

/**
 * A chave POR ESPAÇO (26/10/2026, aprovado por ele): o espaço principal com a do espaço principal; os espaços pessoais com a da
 * conta pessoal NOVA, colada em ⚙ Ajustes → "Magnific (conta pessoal)". 🔴 O pessoal nunca cai na da
 * Principal: o crédito gasto num post pessoal sairia da conta errada.
 */
const ehPrincipal = (espaco) => !espaco || espaco === 'principal';
function chaveDoEspaco(espaco) {
  if (ehPrincipal(espaco)) {
    const k = chaveSeHouver();
    if (!k) throw new Error('falta a chave da Magnific do espaço principal — cole em ⚙ Ajustes → Chaves → Magnific (Principal)');
    return k;
  }
  const k = require('./ajustes.js').chave('magnificPessoal');
  if (!k) throw new Error('falta a chave da Magnific da sua conta pessoal — cole em ⚙ Ajustes → Chaves → Magnific (conta pessoal). A do espaço principal não vale nos espaços pessoais.');
  return k;
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Sobe a resolução da imagem e devolve o arquivo novo.
 *
 * O resultado fica em cache por conteúdo + escala: a mesma foto não é enviada
 * duas vezes, porque a segunda vez custaria os mesmos créditos pelo mesmo
 * resultado.
 */
async function melhorar(arquivo, { escala = '2x', otimizadoPara = 'standard', aoAndar, espaco = 'principal' } = {}) {
  if (!fs.existsSync(arquivo)) throw new Error(`não achei o arquivo: ${arquivo}`);

  const dados = fs.readFileSync(arquivo);
  const id = crypto.createHash('md5').update(dados).digest('hex').slice(0, 10);
  const destino = path.join(PASTA, `${id}-${escala}.jpg`);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 0) {
    return { arquivo: destino, doCache: true };
  }

  const aviso = (texto) => { if (aoAndar) aoAndar(texto); };

  aviso('enviando a foto…');
  const chave = chaveDoEspaco(espaco);
  const url = `${BASE()}/v1/ai/image-upscaler`;
  const criar = await fetch(url, {
    method: 'POST',
    headers: { 'x-freepik-api-key': chave, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: dados.toString('base64'),
      scale_factor: escala,
      optimized_for: otimizadoPara,
    }),
  });
  if (!criar.ok) {
    throw new Error(`o Magnific recusou o envio (${criar.status}): ${(await criar.text()).slice(0, 160)}`);
  }
  const tarefa = (await criar.json()).data;
  if (!tarefa?.task_id) throw new Error('o Magnific não devolveu id de tarefa');

  // A espera é ativa porque não há webhook aqui: 2s de intervalo, até 3 minutos.
  // Medido: uma imagem pequena volta pronta na PRIMEIRA consulta.
  for (let volta = 0; volta < 90; volta++) {
    const r = await fetch(`${url}/${tarefa.task_id}`, { headers: { 'x-freepik-api-key': chave } });
    const j = await r.json();
    const estado = j.data?.status;
    if (estado === 'COMPLETED') {
      const link = (j.data.generated || [])[0];
      if (!link) throw new Error('o Magnific terminou sem devolver imagem');
      aviso('baixando a imagem melhorada…');
      const img = await fetch(link);
      if (!img.ok) throw new Error('não consegui baixar a imagem melhorada');
      fs.mkdirSync(PASTA, { recursive: true });
      fs.writeFileSync(destino, Buffer.from(await img.arrayBuffer()));
      return { arquivo: destino, doCache: false, tarefa: tarefa.task_id };
    }
    if (estado === 'FAILED') {
      throw new Error(`o Magnific falhou: ${j.data?.error || 'sem motivo informado'}`);
    }
    aviso(`processando… (${volta * 2}s)`);
    await dormir(2000);
  }
  throw new Error('o Magnific passou de 3 minutos — tente de novo mais tarde');
}

/**
 * Vale a pena melhorar esta foto?
 *
 * Só quando ela é MENOR que a capa: mandar para a IA uma foto que já tem pixel
 * sobrando gasta crédito e não muda nada na arte. O número é o da capa, 1080 de
 * largura.
 */
function precisa(medidas, { largura = 1080, altura = 1920 } = {}) {
  if (!medidas?.largura || !medidas?.altura) return null;
  // A capa recorta por cobertura, então o que falta é medido no lado que estica
  // mais — largura ou altura, o que estiver mais curto em proporção.
  const fator = Math.max(largura / medidas.largura, altura / medidas.altura);
  if (fator <= 1.05) return null;
  return {
    fator: Math.round(fator * 100) / 100,
    // 2x resolve até o dobro; acima disso, 4x. Não oferecemos mais que isso
    // porque o ganho vira invenção de detalhe, não nitidez.
    escala: fator > 2 ? '4x' : '2x',
  };
}

// ------------------------------------------------------------------ gerar imagem (26/10/2026)

/**
 * O CUSTO de gerar uma imagem, em créditos — ESTIMATIVA. A API não tem consulta de saldo e a tabela
 * oficial não abriu (403); fontes de terceiros dão 45 a 80 créditos por imagem no Mystic. Fica o teto,
 * 80, até ser medido numa geração, como foi com os 90 do Melhorar.
 */
const CUSTO_DE_GERAR = 80;
/** O modelo e a resolução (os padrões da proposta de 26/10/2026; ele confirma). */
const MODELO_DE_GERAR = 'realism';
const RESOLUCAO_DE_GERAR = '2k';

/** As proporções que o Mystic aceita, e a mais próxima do formato do modelo. */
const PROPORCOES = { square_1_1: 1, classic_4_3: 4 / 3, traditional_3_4: 3 / 4, widescreen_16_9: 16 / 9, social_story_9_16: 9 / 16, standard_3_2: 3 / 2, portrait_2_3: 2 / 3, social_5_4: 5 / 4, social_post_4_5: 4 / 5 };
function proporcaoDoFormato(largura = 1080, altura = 1080) {
  const alvo = largura / altura;
  return Object.entries(PROPORCOES).sort((a, b) => Math.abs(Math.log(a[1] / alvo)) - Math.abs(Math.log(b[1] / alvo)))[0][0];
}

/** O que a tela e a CLI mostram ANTES de gerar: quantos créditos e de qual conta. */
function orcamentoDeGerar({ espaco = 'principal' } = {}) {
  return { creditos: CUSTO_DE_GERAR, estimativa: true, conta: ehPrincipal(espaco) ? 'principal' : 'pessoal', modelo: MODELO_DE_GERAR, resolucao: RESOLUCAO_DE_GERAR };
}
const fraseDoOrcamento = (o) => `Gerar imagem gasta ~${o.creditos} créditos da ${o.conta === 'principal' ? 'conta do espaço principal' : 'conta pessoal'} (estimativa).`;

/**
 * Gera a imagem pela API da Freepik (Mystic), com a chave do espaço, na proporção do modelo, e devolve o
 * arquivo — que entra como a foto da peça. 🔴 CUSTA CRÉDITO: só quando pedido, e o custo vem antes. Sem
 * cache de propósito: pedir de novo o mesmo texto é querer outra imagem.
 */
async function gerar(prompt, { espaco = 'principal', largura = 1080, altura = 1920, aoAndar } = {}) {
  const texto = String(prompt || '').trim();
  if (!texto) throw new Error('descreva a imagem que você quer gerar');
  const chave = chaveDoEspaco(espaco);
  const aviso = (t) => { if (aoAndar) aoAndar(t); };
  const url = `${BASE()}/v1/ai/mystic`;
  aviso('pedindo a imagem…');
  const criar = await fetch(url, {
    method: 'POST',
    headers: { 'x-freepik-api-key': chave, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: texto.slice(0, 2000), resolution: RESOLUCAO_DE_GERAR, aspect_ratio: proporcaoDoFormato(largura, altura), model: MODELO_DE_GERAR }),
  });
  if (!criar.ok) throw new Error(`a Freepik recusou o pedido (${criar.status}): ${(await criar.text()).slice(0, 160)}`);
  const tarefa = (await criar.json()).data;
  if (!tarefa?.task_id) throw new Error('a Freepik não devolveu id de tarefa');
  // como no Melhorar: espera ativa (sem webhook num app local), 2 s, até 3 minutos
  for (let volta = 0; volta < 90; volta++) {
    const r = await fetch(`${url}/${tarefa.task_id}`, { headers: { 'x-freepik-api-key': chave } });
    const j = await r.json().catch(() => ({}));
    const estado = j.data?.status;
    if (estado === 'COMPLETED') {
      const link = (j.data.generated || [])[0];
      if (!link) throw new Error('a Freepik terminou sem devolver imagem');
      aviso('baixando a imagem…');
      const img = await fetch(link);
      if (!img.ok) throw new Error('não consegui baixar a imagem gerada');
      const dados = Buffer.from(await img.arrayBuffer());
      const ext = dados[0] === 0xff ? 'jpg' : 'png';
      fs.mkdirSync(PASTA_GERADAS, { recursive: true });
      const destino = path.join(PASTA_GERADAS, `${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}-${tarefa.task_id.slice(0, 8)}.${ext}`);
      fs.writeFileSync(destino, dados);
      return { arquivo: destino, tarefa: tarefa.task_id, creditos: CUSTO_DE_GERAR };
    }
    if (estado === 'FAILED') throw new Error(`a Freepik não conseguiu gerar: ${j.data?.error || 'sem motivo informado'}`);
    aviso(`gerando… (${volta * 2}s)`);
    await dormir(2000);
  }
  throw new Error('a geração passou de 3 minutos — tente de novo mais tarde');
}

module.exports = { melhorar, precisa, API, chaveSeHouver, chaveDoEspaco, gerar, orcamentoDeGerar, fraseDoOrcamento, proporcaoDoFormato, CUSTO_DE_GERAR };
