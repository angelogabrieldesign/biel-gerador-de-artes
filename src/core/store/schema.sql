-- =============================================================================
-- Biel — schema
-- SQLite 3.40+ (roda local, arquivo único, sem servidor)
--
-- Princípio: a identidade visual do cliente é DADO, não código. Nenhum valor
-- de marca vive dentro de template ou de prompt — tudo sai daqui. É isso que
-- torna a arte replicável: trocar o cliente é trocar a linha da consulta.
--
-- Por que SQLite e não Postgres: um operador (o autor), uma máquina, e o
-- banco precisa ser copiável e versionável. Se o time entrar depois, o mesmo
-- schema migra para Postgres sem mudar as consultas.
--
-- Convenções:
--   - texto em pt-BR
--   - datas em ISO 8601 ('2026-09-10' / '2026-09-10T14:32:00-03:00')
--   - toda tabela que o operador edita à mão tem `atualizado_em`
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. CLIENTE — a carteira. Espelha a lista Clientes do ClickUp, não a substitui.
-- -----------------------------------------------------------------------------
CREATE TABLE cliente (
  id                INTEGER PRIMARY KEY,
  slug              TEXT    NOT NULL UNIQUE,        -- 'drexemplo'
  nome              TEXT    NOT NULL,               -- 'Dr. Exemplo'
  -- Nome como aparece no NOME DA TAREFA do ClickUp. Guardado separado porque
  -- é por ele que o casamento acontece, e ele difere do nome de exibição.
  nome_clickup      TEXT,
  figma_file_key    TEXT,                           -- 'EXEMPLOee8ebba50000000'
  drive_folder_id   TEXT,
  clickup_id        TEXT,
  squad             TEXT,                           -- squad AV responsável
  ativo             INTEGER NOT NULL DEFAULT 1,
  -- 0 = sem identidade mapeada, 1 = tokens extraídos, 2 = piloto validado.
  -- Existe para responder "de quantos clientes eu consigo gerar hoje?" sem
  -- inferir isso de contagem de tokens.
  maturidade        INTEGER NOT NULL DEFAULT 0,
  criado_em         TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  atualizado_em     TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- -----------------------------------------------------------------------------
-- 2. MARCA — o DNA visual, em chave-valor.
--
-- Chave-valor e não colunas fixas: o design-analysis.yaml do Dr. Exemplo tem
-- 40+ medidas (line-height 0.96, letter-spacing 2.6px, border 3px, gap 20px),
-- e cada cliente traz medidas que os outros não têm. Coluna fixa obrigaria a
-- migrar o schema a cada cliente novo — e o autor precisa poder acrescentar
-- uma regra de um cliente sem mexer em estrutura.
--
-- `origem` e `confianca` existem porque token extraído automaticamente do
-- Figma não vale o mesmo que token conferido por humano: o gerador precisa
-- saber quando está pisando em terreno incerto.
-- -----------------------------------------------------------------------------
CREATE TABLE marca_token (
  id            INTEGER PRIMARY KEY,
  cliente_id    INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  grupo         TEXT    NOT NULL,   -- 'cores' | 'tipografia' | 'espacamento' | 'assets' | 'voz'
  chave         TEXT    NOT NULL,   -- 'background_primary', 'headline_line_height'
  valor         TEXT    NOT NULL,   -- '#0D1117', '0.96', 'Aeonik'
  unidade       TEXT,               -- 'px', 'hex', 'ratio', null
  origem        TEXT    NOT NULL DEFAULT 'manual'
                CHECK (origem IN ('figma', 'manual', 'inferido', 'drive')),
  confianca     REAL    NOT NULL DEFAULT 1.0 CHECK (confianca BETWEEN 0 AND 1),
  observacao    TEXT,
  atualizado_em TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (cliente_id, grupo, chave)
);

CREATE INDEX idx_marca_cliente ON marca_token (cliente_id, grupo);

-- -----------------------------------------------------------------------------
-- 3. FONTE — o gargalo real da replicação fiel.
--
-- Fonte é a parte da identidade que não se aproxima: cor errada em 2% ninguém
-- vê, fonte errada qualquer designer vê. Precisa do ARQUIVO, e o arquivo tem
-- licença. Por isso a licença é campo obrigatório de decisão, não nota de pé
-- de página: gerar arte comercial com fonte sem licença é risco do negócio,
-- não detalhe técnico.
-- -----------------------------------------------------------------------------
CREATE TABLE fonte (
  id            INTEGER PRIMARY KEY,
  familia       TEXT    NOT NULL,          -- 'Aeonik'
  peso          INTEGER NOT NULL,          -- 400, 700
  estilo        TEXT    NOT NULL DEFAULT 'normal' CHECK (estilo IN ('normal','italic')),
  arquivo_path  TEXT,                      -- '~/Library/Fonts/Aeonik-Regular.ttf'
  -- Como o render enxerga a fonte: instalada no sistema (Playwright acha pelo
  -- nome), embutida em base64 no HTML, ou Google Fonts por link.
  entrega       TEXT    NOT NULL DEFAULT 'sistema'
                CHECK (entrega IN ('sistema', 'base64', 'google', 'ausente')),
  licenca       TEXT    NOT NULL DEFAULT 'desconhecida'
                CHECK (licenca IN ('comprada', 'gratuita_comercial', 'google_fonts',
                                   'desconhecida', 'irregular')),
  licenca_nota  TEXT,                      -- onde foi comprada, nº do pedido
  atualizado_em TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (familia, peso, estilo)
);

-- Qual fonte cumpre qual papel na marca do cliente.
CREATE TABLE cliente_fonte (
  cliente_id INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  papel      TEXT    NOT NULL CHECK (papel IN ('headline','body','destaque','numero')),
  fonte_id   INTEGER NOT NULL REFERENCES fonte(id),
  PRIMARY KEY (cliente_id, papel)
);

-- -----------------------------------------------------------------------------
-- 4. TEMPLATE — o layout como código, sem nenhum valor de marca dentro.
--
-- O HTML referencia var(--accent), nunca '#007593'. É o que permite o mesmo
-- template servir dezenas de clientes — e é o que o tpl-001.yaml já ensaiava com
-- `created_for` + `used_by`.
-- -----------------------------------------------------------------------------
CREATE TABLE template (
  id            INTEGER PRIMARY KEY,
  codigo        TEXT    NOT NULL,          -- 'tpl-001'
  versao        INTEGER NOT NULL DEFAULT 1,
  nome          TEXT    NOT NULL,          -- 'Texto Bottom — Fundo Gradiente'
  tipo          TEXT    NOT NULL CHECK (tipo IN ('capa','estatico','carrossel','story')),
  subtipo       TEXT,                      -- 'dica', 'depoimento', 'institucional'
  largura       INTEGER NOT NULL,          -- 1080
  altura        INTEGER NOT NULL,          -- 1920 (capa) | 1350 (feed)
  html_path     TEXT    NOT NULL,
  criado_para   INTEGER REFERENCES cliente(id),  -- de qual cliente ele nasceu
  -- 'universal' serve qualquer cliente só com troca de token; 'brand_bound'
  -- depende de asset ou regra de um cliente e não deve ser oferecido a outro.
  amarracao     TEXT    NOT NULL DEFAULT 'universal'
                CHECK (amarracao IN ('universal','brand_bound')),
  -- Escolhas visuais do modelo (faixa, alinhamento, posição, corpos), em JSON.
  -- Um modelo criado pela tela é um NOME + estas escolhas em cima de um HTML
  -- compartilhado: é o que o distingue do modelo de onde ele saiu.
  escolhas      TEXT,
  ativo         INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (codigo, versao)
);

-- Os buracos que o template espera receber. `max_caracteres` é o que evita o
-- erro mais comum da geração automática: texto que estoura a caixa.
CREATE TABLE template_slot (
  id             INTEGER PRIMARY KEY,
  template_id    INTEGER NOT NULL REFERENCES template(id) ON DELETE CASCADE,
  slot           TEXT    NOT NULL,         -- 'headline', 'badge', 'foto_principal'
  tipo           TEXT    NOT NULL CHECK (tipo IN ('texto','imagem','cor','logo')),
  obrigatorio    INTEGER NOT NULL DEFAULT 1,
  max_caracteres INTEGER,
  descricao      TEXT,
  -- A ordem em que o slot aparece no JSON do modelo. Sem ela o SQLite devolve
  -- pela ordem do índice UNIQUE, que é alfabética: o painel mostrava
  -- "apoio, autor_handle, autor_nome, destaque…" em vez da ordem da arte.
  posicao        INTEGER NOT NULL DEFAULT 0,
  -- 1 quando o slot não aceita quebra de linha. O destaque do Modelo 01 é
  -- `nowrap` no CSS: dividir a frase supondo que ele aceita duas linhas gerava
  -- sugestão que estoura a faixa.
  uma_linha      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (template_id, slot)
);

-- -----------------------------------------------------------------------------
-- 5. PEÇA — cada arte gerada, com o que entrou nela.
-- -----------------------------------------------------------------------------
CREATE TABLE peca (
  id              INTEGER PRIMARY KEY,
  cliente_id      INTEGER NOT NULL REFERENCES cliente(id),
  template_id     INTEGER NOT NULL REFERENCES template(id),
  tipo            TEXT    NOT NULL,
  data_postagem   TEXT,                    -- '2026-09-14'
  clickup_task_id TEXT,                    -- amarra no fluxo que já existe
  arquivo_path    TEXT,                    -- PNG gerado
  drive_url       TEXT,
  -- Trilha do que aconteceu com a peça. 'reprovada' e 'publicada' são os dois
  -- estados que alimentam o aprendizado; o resto é passagem.
  status          TEXT    NOT NULL DEFAULT 'gerada'
                  CHECK (status IN ('gerada','em_qa','aprovada','reprovada',
                                    'editada_por_designer','publicada')),
  -- Quantas vezes o gerador tentou antes de passar no QA automático. Métrica
  -- de qualidade do sistema: se cai com o tempo, o gerador está aprendendo.
  tentativas      INTEGER NOT NULL DEFAULT 1,
  gerado_em       TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  atualizado_em   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX idx_peca_cliente_data ON peca (cliente_id, data_postagem);
CREATE INDEX idx_peca_status ON peca (status);

-- O conteúdo aplicado em cada slot. Guardado para poder REGERAR a peça
-- idêntica mais tarde: template + tokens + estes valores = mesmo PNG.
CREATE TABLE peca_valor (
  peca_id INTEGER NOT NULL REFERENCES peca(id) ON DELETE CASCADE,
  slot    TEXT    NOT NULL,
  valor   TEXT    NOT NULL,
  PRIMARY KEY (peca_id, slot)
);

-- -----------------------------------------------------------------------------
-- 6 e 7. (CORTADAS em 24/10/2026) REGRA, CORRECAO, CHECAGEM e REFERENCIA — o
-- aprendizado de regras dentro do app. Base nova nasce sem elas; a
-- base antiga continua com as tabelas vazias e abre igual.
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 8. FOTO — o acervo do cliente, com controle de repetição.
--
-- `usada_em` já existia no brand.yaml e resolve um problema real: repetir a
-- mesma foto do médico em dois posts seguidos é reclamação de cliente.
-- -----------------------------------------------------------------------------
CREATE TABLE foto (
  id           INTEGER PRIMARY KEY,
  cliente_id   INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  drive_id     TEXT,
  arquivo_path TEXT,
  tipo         TEXT,               -- 'retrato','equipe','clinica','procedimento'
  tags         TEXT,               -- JSON array
  -- Foto de paciente tem regra própria (consentimento, regra de consentimento). Marcar
  -- aqui é mais seguro que confiar no nome do arquivo.
  paciente     INTEGER NOT NULL DEFAULT 0,
  -- 🔴 Sem classificação humana, a foto NÃO é elegível para peça automática.
  -- Em 13/09/2026 o acervo do Dr. Exemplo entrou inteiro como `type: geral` —
  -- era o que o brand.yaml dizia — e o gerador montou uma capa de padaria
  -- com uma foto que não era para capa. O acervo não sabe o que
  -- é cada foto, então o padrão passou a ser "não sei, não uso".
  classificada INTEGER NOT NULL DEFAULT 0,
  ultimo_uso   TEXT,
  vezes_usada  INTEGER NOT NULL DEFAULT 0
);

-- -----------------------------------------------------------------------------
-- 9. USO DE TEMPLATE — o ranking que substitui "achismo de qual layout usar".
-- -----------------------------------------------------------------------------
CREATE TABLE uso_template (
  id          INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES template(id) ON DELETE CASCADE,
  cliente_id  INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  peca_id     INTEGER REFERENCES peca(id) ON DELETE SET NULL,
  em          TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- =============================================================================
-- VIEWS — as perguntas que o sistema precisa responder toda semana
-- =============================================================================

-- Quantos clientes dão para gerar hoje, e o que falta em cada um.
CREATE VIEW v_prontidao_cliente AS
SELECT
  c.slug,
  c.nome,
  c.maturidade,
  (SELECT COUNT(*) FROM marca_token m WHERE m.cliente_id = c.id AND m.grupo = 'cores')      AS tokens_cor,
  (SELECT COUNT(*) FROM marca_token m WHERE m.cliente_id = c.id AND m.grupo = 'tipografia') AS tokens_tipo,
  (SELECT COUNT(*) FROM cliente_fonte f WHERE f.cliente_id = c.id)                          AS fontes_amarradas,
  -- Fonte sem arquivo é o bloqueio silencioso: o render cai em fallback e a
  -- arte sai com a tipografia errada sem ninguém ser avisado.
  (SELECT COUNT(*) FROM cliente_fonte cf
     JOIN fonte f ON f.id = cf.fonte_id
    WHERE cf.cliente_id = c.id AND f.entrega = 'ausente')                                    AS fontes_faltando
FROM cliente c
WHERE c.ativo = 1;

-- O gerador está aprendendo? Taxa de aprovação e retrabalho por template.
CREATE VIEW v_desempenho_template AS
SELECT
  t.codigo,
  t.versao,
  t.nome,
  COUNT(p.id)                                                             AS pecas,
  SUM(CASE WHEN p.status IN ('aprovada','publicada') THEN 1 ELSE 0 END)   AS aprovadas,
  SUM(CASE WHEN p.status = 'reprovada' THEN 1 ELSE 0 END)                 AS reprovadas,
  SUM(CASE WHEN p.status = 'editada_por_designer' THEN 1 ELSE 0 END)      AS precisou_designer,
  ROUND(AVG(p.tentativas), 2)                                             AS tentativas_media
FROM template t
LEFT JOIN peca p ON p.template_id = t.id
GROUP BY t.id;

