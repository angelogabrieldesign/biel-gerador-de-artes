'use strict';

/**
 * O registro das peças geradas.
 *
 * Existe para três coisas que não dá para fazer só com o PNG na pasta: reenviar uma
 * arte sem regerar, saber quantas precisaram de designer (o critério do piloto), e
 * regerar a peça idêntica depois — template + tokens + os valores gravados aqui
 * produzem o mesmo arquivo.
 */

const base = require('./store/base.js');

function registrar({ clienteId, templateId, tipo, dataPostagem, arquivo, valores, clickupTaskId, enquadramento, corpos, grupo, quadro, estado }) {
  const r = base.executar(
    `INSERT INTO peca (cliente_id, template_id, tipo, data_postagem, arquivo_path,
                       clickup_task_id, enquadramento, corpos, grupo, quadro, status, uid)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'gerada', ?)`,
    clienteId,
    templateId,
    tipo,
    dataPostagem || null,
    arquivo,
    clickupTaskId || null,
    // O enquadramento fica gravado na peça: é o que permite, depois, aprender o
    // corte que deu certo em vez de reler a imagem toda vez. O alvo do rosto hoje
    // é medido na imagem final (mais confiável, porque é o resultado), mas ter o
    // parâmetro guardado é o que vai permitir dizer "esta capa saiu com 137%".
    enquadramento ? JSON.stringify(enquadramento) : null,
    corpos && Object.keys(corpos).length ? JSON.stringify(corpos) : null,
    grupo || null,
    quadro || 1,
    // A identidade da peça no Mac e no PC (Epic 005): o id numérico é de cada computador.
    require('node:crypto').randomUUID(),
  );
  const id = Number(r.lastInsertRowid);
  if (estado) base.executar('UPDATE peca SET estado = ? WHERE id = ?', JSON.stringify(estado).slice(0, 2_000_000), id);

  for (const [slot, valor] of Object.entries(valores || {})) {
    if (valor === undefined || valor === '') continue;
    base.executar('INSERT INTO peca_valor (peca_id, slot, valor) VALUES (?, ?, ?)', id, slot, String(valor));
  }

  base.executar(
    'INSERT INTO uso_template (template_id, cliente_id, peca_id) VALUES (?, ?, ?)',
    templateId,
    clienteId,
    id,
  );

  return id;
}

/**
 * O modelo da peça mais recente deste cliente, daquele tipo (Story 1.7, 24/09/2026). É o que
 * as opções usam para não oferecer primeiro o layout que acabou de sair — "vinte capas com o
 * mesmo layout dão à grade cara de template" (regra do gerador-de-capas, trazida por ele).
 */
function ultimoModelo(clienteId, tipo) {
  const r = base.consultarUm(
    `SELECT t.codigo FROM peca p JOIN template t ON t.id = p.template_id
      WHERE p.cliente_id = ? AND p.tipo = ? ORDER BY p.id DESC LIMIT 1`,
    clienteId,
    tipo,
  );
  return r?.codigo || null;
}

function porId(id) {
  const p = base.consultarUm(
    `SELECT p.*, c.nome AS cliente_nome, c.slug
       FROM peca p JOIN cliente c ON c.id = p.cliente_id
      WHERE p.id = ?`,
    id,
  );
  if (!p) return null;
  p.valores = base.consultar('SELECT slot, valor FROM peca_valor WHERE peca_id = ?', id);
  return p;
}

function marcarEnviada(id, drivePasta) {
  base.executar(
    `UPDATE peca SET drive_url = ?, status = 'em_qa', atualizado_em = datetime('now','localtime')
      WHERE id = ?`,
    drivePasta,
    id,
  );
}

function ultimas(limite = 10, { espaco = null } = {}) {
  // Os LINKS vão junto. Sem eles a lista do painel era só leitura: clicar não
  // levava a lugar nenhum, e achar a peça no Drive ou a tarefa no ClickUp
  // significava sair do app e procurar à mão. Relatado pelo autor em 15/09/2026.
  return base.consultar(
    `SELECT p.id, c.nome AS cliente, c.slug, t.codigo AS modelo, t.nome AS modelo_nome,
            p.status, p.gerado_em, p.arquivo_path, p.drive_url, p.clickup_task_id,
            CASE WHEN p.drive_url IS NULL THEN '' ELSE 'no Drive' END AS entrega,
            p.tipo, p.grupo, p.estado IS NOT NULL AS tem_estado,
            (SELECT COUNT(*) FROM peca q WHERE q.grupo = p.grupo) AS quadros
       FROM peca p
       JOIN cliente c ON c.id = p.cliente_id
       JOIN template t ON t.id = p.template_id
      -- o carrossel aparece uma vez (o 1º quadro), não um por quadro (29/09/2026)
      WHERE (p.grupo IS NULL OR p.quadro = 1)
        -- só as do espaço aberto (Story 10.2); sem espaço, todas
        AND (? IS NULL OR COALESCE(c.espaco, 'principal') = ?)
      ORDER BY p.id DESC LIMIT ?`,
    espaco, espaco, limite,
  );
}

/** Como a peça estava ao gerar, para reabrir e ajustar (alteração, 29/09/2026). */
function estadoDaPeca(id) {
  const p = base.consultarUm(`SELECT p.estado, p.clickup_task_id, p.gerado_em, c.slug, t.codigo AS modelo FROM peca p JOIN cliente c ON c.id = p.cliente_id JOIN template t ON t.id = p.template_id WHERE p.id = ?`, id);
  if (!p) throw new Error(`peça ${id} não existe`);
  let estado = null;
  try { estado = p.estado ? JSON.parse(p.estado) : null; } catch { estado = null; }
  return { estado, slug: p.slug, modelo: p.modelo, tarefa: p.clickup_task_id || null, geradoEm: p.gerado_em };
}

/**
 * O que sobe junto quando se envia uma peça (29/09/2026, relato dele: "enviei para o drive o
 * carrossel, e só foi enviado o último card — quando é carrossel, é para enviar todos"). Peça
 * única: ela. Quadro de carrossel: o carrossel inteiro, na ordem, com a versão MAIS RECENTE de cada
 * quadro — o mesmo carrossel gerado de novo no dia tem o mesmo grupo, e mandar os dois duplicaria.
 */
function paraEnviar(id, cards = null) {
  const p = porId(id);
  if (!p) return [];
  if (!p.grupo) return [p];
  // Só alguns cards (08/10/2026): a alteração do 3 e do 5 sobe o 3 e o 5; os outros ficam no
  // Drive como estavam. Lista vazia ou nula = o carrossel inteiro.
  const pedidos = Array.isArray(cards) && cards.length ? new Set(cards.map(Number)) : null;
  // 🔴 Só a ÚLTIMA geração do grupo (08/10/2026). Antes vinha o mais novo de CADA número em todo o
  // grupo: gerou 7, tirou 2, gerou de novo — os cards 6 e 7 da geração velha subiam junto, e o
  // ClickUp dizia "7 arquivos". Cada geração registra do card 1 em diante, então ela começa no
  // card 1 mais novo.
  const inicio = base.consultarUm('SELECT MAX(id) AS id FROM peca WHERE grupo = ? AND quadro = 1', p.grupo)?.id || 0;
  const ids = base.consultar(
    `SELECT MAX(id) AS id FROM peca WHERE grupo = ? AND id >= ? GROUP BY quadro ORDER BY quadro`,
    p.grupo,
    inicio,
  ).map((r) => r.id);
  return ids.map(porId).filter((q) => q && (!pedidos || pedidos.has(Number(q.quadro))));
}

module.exports = { registrar, ultimoModelo, porId, marcarEnviada, ultimas, estadoDaPeca, paraEnviar };
