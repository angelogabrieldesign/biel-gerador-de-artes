'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Base isolada: teste nunca toca a base de trabalho.
const BASE_TESTE = path.join(os.tmpdir(), `gerador-teste-${process.pid}.db`);
process.env.GERADOR_BASE = BASE_TESTE;

const importar = require('../src/core/importar.js');
const render = require('../src/core/render.js');
const base = require('../src/core/store/base.js');

process.on('exit', () => {
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(BASE_TESTE + sufixo); } catch { /* já não existe */ }
  }
});

// ----------------------------------------------------------------- parser YAML

test('lê tokens de dois níveis', () => {
  const tokens = importar.lerTokens(`
cliente: "Dr. Teste"
tokens:
  cores:
    accent: "#007593"
    background_primary: '#0D1117'
  tipografia:
    headline_font: "Aeonik"
    headline_line_height: 0.96
elementos_comuns:
  user_card:
    nome: "não deve entrar"
`);
  assert.deepEqual(Object.keys(tokens), ['cores', 'tipografia']);
  assert.equal(tokens.cores.accent, '#007593');
  assert.equal(tokens.tipografia.headline_line_height, '0.96');
});

test('para de ler quando a seção tokens acaba', () => {
  // `elementos_comuns` vem depois e descreve layout, não identidade. Se vazasse
  // para dentro dos tokens, o gerador trataria descrição de componente como
  // variável CSS.
  const tokens = importar.lerTokens(`
tokens:
  cores:
    accent: "#000000"
padroes:
  estatico:
    proporcao: "1080x1350"
`);
  assert.equal(tokens.padroes, undefined);
  assert.deepEqual(Object.keys(tokens), ['cores']);
});

test('recusa lista dentro de tokens em vez de adivinhar', () => {
  assert.throws(
    () => importar.lerTokens(`
tokens:
  cores:
    gradiente:
      - "#192A2F"
      - "#020E11"
`),
    /lista dentro de tokens/,
  );
});

test('hex com # não é confundido com comentário', () => {
  const tokens = importar.lerTokens(`
tokens:
  cores:
    accent: '#C8A864'
`);
  assert.equal(tokens.cores.accent, '#C8A864');
});

// ------------------------------------------------------------- corpo da fonte

test('headline curta usa o tamanho máximo do cliente e longa o mínimo', () => {
  const tokens = { tipografia: { headline_size_min: '62', headline_size_max: '74' } };
  assert.equal(render.corpoHeadline('Curta', tokens), 74);
  assert.equal(
    render.corpoHeadline('x'.repeat(90), tokens),
    62,
    'texto muito longo não pode encolher abaixo do mínimo da marca',
  );
  const meio = render.corpoHeadline('x'.repeat(46), tokens);
  assert.ok(meio > 62 && meio < 74, `esperava tamanho intermediário, veio ${meio}`);
});

test('lê o intervalo no formato "62px–74px" do design-analysis', () => {
  const tokens = { tipografia: { headline_size_range: '62px–74px' } };
  assert.equal(render.corpoHeadline('Curta', tokens), 74);
});

// ------------------------------------------------------------------ variáveis

test('número vira px e hex fica como está', () => {
  const css = render.variaveisCss({
    cores: { accent: '#007593' },
    espacamento: { padding_lateral: '80' },
    tipografia: { headline_line_height: '0.96' },
  });
  assert.match(css, /--accent: #007593;/);
  assert.match(css, /--padding_lateral: 80px;/);
  // 0.96 não é inteiro: vira ratio, não px. Se virasse "0.96px" o line-height
  // colapsaria e a headline sairia com as linhas grudadas.
  assert.match(css, /--headline_line_height: 0\.96;/);
});

// ------------------------------------------------------------ importação real


test('fonte que não existe na máquina é marcada como ausente', () => {
  const id = importar.garantirFonte('FonteQueNaoExiste' + Date.now(), 400);
  const f = base.consultarUm('SELECT entrega, licenca FROM fonte WHERE id = ?', id);
  // Isto é o que permite bloquear o cliente ANTES de gerar. Sem a marca, o
  // navegador trocaria a fonte em silêncio e a arte sairia errada.
  assert.equal(f.entrega, 'ausente');
});

// ------------------------------------------------------------------- acervo

const fotos = require('../src/core/fotos.js');

test('foto não classificada NUNCA entra em peça automática', () => {
  const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', 'drexemplo');
  if (!cli) return; // sem o cliente importado não há o que testar

  base.executar('DELETE FROM foto WHERE cliente_id = ?', cli.id);
  base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada)
     VALUES (?, '/tmp/nao-classificada.jpg', 'geral', 0, 0)`,
    cli.id,
  );

  // Este é o caso de exemplo de 13/09/2026: o acervo do Dr. Exemplo veio do Drive todo
  // como 'geral' e o gerador montou uma capa de padaria com um antes/depois
  // de paciente. "Não sei o que é" tem que significar "não uso".
  assert.equal(fotos.escolherFoto(cli.id), undefined);

  base.executar('UPDATE foto SET classificada = 1, tipo = ? WHERE cliente_id = ?', 'retrato', cli.id);
  assert.ok(fotos.escolherFoto(cli.id), 'depois de classificada deveria ser elegível');
});

test('foto de paciente continua bloqueada mesmo classificada', () => {
  const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', 'drexemplo');
  if (!cli) return;

  base.executar('DELETE FROM foto WHERE cliente_id = ?', cli.id);
  base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada)
     VALUES (?, '/tmp/paciente.jpg', 'paciente', 1, 1)`,
    cli.id,
  );
  // Consentimento é decisão de quem conhece o caso, não do gerador.
  assert.equal(fotos.escolherFoto(cli.id), undefined);
});

test('a menos usada vem primeiro, para não repetir foto em posts seguidos', () => {
  const cli = base.consultarUm('SELECT id FROM cliente WHERE slug = ?', 'drexemplo');
  if (!cli) return;

  base.executar('DELETE FROM foto WHERE cliente_id = ?', cli.id);
  base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada, ultimo_uso, vezes_usada)
     VALUES (?, '/tmp/usada-ontem.jpg', 'retrato', 0, 1, '2026-09-12', 3)`,
    cli.id,
  );
  base.executar(
    `INSERT INTO foto (cliente_id, arquivo_path, tipo, paciente, classificada, ultimo_uso, vezes_usada)
     VALUES (?, '/tmp/nunca-usada.jpg', 'retrato', 0, 1, NULL, 0)`,
    cli.id,
  );

  assert.match(fotos.escolherFoto(cli.id).arquivo_path, /nunca-usada/);
});

// -------------------------------------------------------------------- Drive

const drive = require('../src/core/drive.js');

test('a pasta do Drive é casada exigindo o prenome', () => {
  // Nomes inventados, no formato de duas pastas que podem existir lado a lado no Drive.
  // Mandar a capa do Dr. Exemplo para a pasta da Dra. Gama é o pior erro
  // possível aqui, porque ninguém percebe até o cliente perceber.
  assert.ok(drive.mesmaPessoa('Dr Exemplo', 'Dr. Exemplo'));
  assert.ok(!drive.mesmaPessoa('Dra. Segunda', 'Dr. Exemplo'));
  assert.ok(!drive.mesmaPessoa('Dr Exemplo', 'Dra. Segunda'));

  // O padrão do Drive é "Dr Fulano", sem ponto — e a tarefa do ClickUp escreve
  // "Dr. Fulano". A diferença não pode separar os dois.
  assert.ok(drive.mesmaPessoa('Dr Rô Sigma', 'Dr. Rô Sigma'));
  // Nome curto na pasta, completo na tarefa: continua sendo a mesma pessoa.
  assert.ok(drive.mesmaPessoa('Dr Alfa', 'Dr. Alfa Beta'));
  // Primeiro nome igual, sobrenome diferente: pessoas diferentes.
  assert.ok(!drive.mesmaPessoa('Dr Bravo Echo', 'Dr Bravo Charlie'));
});

// ------------------------------------------------------------------ modelos

const modelos = require('../src/core/modelos.js');

test('os campos saem na ordem do modelo, não em ordem alfabética', () => {
  modelos.sincronizar();
  const m = modelos.porCodigo('tpl-capa-02');
  if (!m) return; // o modelo pode não estar nesta máquina

  const textos = m.slots.filter((s) => s.tipo === 'texto').map((s) => s.slot);
  // O SQLite devolvia pela ordem do índice UNIQUE, que é alfabética: o painel
  // mostrava "apoio" antes de "headline", em desacordo com a arte.
  assert.deepEqual(
    textos.slice(0, 3),
    ['headline', 'destaque', 'apoio'],
    `campos fora de ordem: ${textos.join(' → ')}`,
  );
});

// ------------------------------------------------------------------ ClickUp

const clickup = require('../src/core/clickup.js');

test('lê a frase da capa e para antes da legenda', () => {
  // Descrição inventada, com a estrutura de uma tarefa.
  const d = `# DIRECIONAMENTO
**REFERÊNCIA:** [https://www.instagram.com/p/Ex7ce27d170/](https://www.instagram.com/p/Ex7ce27d170/)
**MATERIAL:** [https://drive.google.com/file/d/1dzB/view](https://drive.google.com/file/d/1dzB/view)

# TÍTULO DA CAPA E FRASE DO VÍDEO
MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO

**Legenda:**
O tempo de uma fornada não é uma meta.

#paodefermentacao #padariadobairro`;

  assert.equal(clickup.tituloDaCapa(d), 'MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO');
  // Legenda, hashtags e CRM NÃO podem vazar: texto de post dentro da arte é o
  // erro mais caro deste vínculo.
  assert.ok(!clickup.tituloDaCapa(d).includes('Legenda'));
  assert.ok(!clickup.tituloDaCapa(d).includes('#'));
  assert.ok(!clickup.tituloDaCapa(d).includes('uma fornada não é uma meta'));

  const links = clickup.linksDoBriefing(d);
  assert.match(links.material, /^https:\/\/drive\.google\.com/);
  assert.match(links.referencia, /^https:\/\/www\.instagram\.com/);
});

test('cabeçalho seguinte encerra o título mesmo sem linha em branco', () => {
  // A copy não é obrigada a deixar linha em branco. Sem a parada no cabeçalho,
  // a legenda inteira entraria na capa — e a linha em branco, que é o outro
  // freio, não existe aqui.
  const grudado = `# TÍTULO DA CAPA E FRASE DO VÍDEO
MAIS TEMPO DE FORNO
**Legenda:**
O tempo de uma fornada não é uma meta.
#liftingfacial`;

  assert.equal(clickup.tituloDaCapa(grudado), 'MAIS TEMPO DE FORNO');

  const comSecao = `# TÍTULO DA CAPA
A FRASE
# OUTRA SEÇÃO
não deve entrar`;
  assert.equal(clickup.tituloDaCapa(comSecao), 'A FRASE');
});

test('sem a seção de título, não inventa frase', () => {
  // Chutar a primeira linha poria "DIRECIONAMENTO" na capa.
  assert.equal(clickup.tituloDaCapa('# DIRECIONAMENTO\nalguma coisa'), null);
  assert.equal(clickup.tituloDaCapa(''), null);
});

test('quem revisa vem do campo, e cai em quem abriu a tarefa', () => {
  const comCampo = {
    custom_fields: [{ id: '00000000-0000-4000-8000-000000000001', value: [{ id: 1001, username: 'Revisora' }] }],
    creator: { id: 1002, username: 'autor' },
  };
  assert.equal(clickup.lerCopy(comCampo).nome, 'Revisora');
  assert.equal(clickup.lerCopy(comCampo).origem, 'campo');

  // Campo vazio não quer dizer "sem copy": na Agenda quem abre a demanda é ela.
  const semCampo = { custom_fields: [], creator: { id: 1002, username: 'autor' } };
  assert.equal(clickup.lerCopy(semCampo).origem, 'criador');

  // ClickBot tem id negativo — atribuir revisão a um robô não avisa ninguém.
  assert.equal(clickup.lerCopy({ creator: { id: -1, username: 'ClickBot' } }), null);
});

test('aceita id cru e URL do navegador', () => {
  assert.equal(clickup.idDaTarefa('86exmp001'), '86exmp001');
  assert.equal(clickup.idDaTarefa('https://app.clickup.com/t/86exmp001'), '86exmp001');
  assert.equal(clickup.idDaTarefa('https://app.clickup.com/t/10000001/86exmp001'), '86exmp001');
});

test('data de postagem sai do nome da tarefa', () => {
  const hoje = new Date(2026, 8, 15);
  assert.equal(clickup.dataDoNome('21/09 (Segunda) Edição de Capa | Dra. Terceira', hoje), '2026-09-21');
  assert.equal(clickup.clienteDoNome('21/09 (Segunda) Edição de Capa | Dra. Terceira'), 'Dra. Terceira');
  // Virada de ano: janeiro visto de dezembro é o ano que vem.
  assert.equal(clickup.dataDoNome('05/01 Capa | X', new Date(2026, 11, 28)), '2027-01-05');
});

// -------------------------------------------------------- divisão da frase

const frase = require('../src/core/frase.js');

test('divide a frase na virada, como nas capas de exemplo', () => {
  const campos = [
    { slot: 'headline', tipo: 'texto', obrigatorio: 1, max_caracteres: 34 },
    { slot: 'destaque', tipo: 'texto', obrigatorio: 1, max_caracteres: 24, uma_linha: 1 },
  ];

  // A capa que existe: "virou" é a dobradiça, e o destaque leva o que ficou.
  const r = frase.dividir('A massa que descansava virou o pão que faltava', campos);
  assert.equal(r.headline, 'A massa que descansava virou');
  assert.equal(r.destaque, 'o pão que faltava');
});

test('o destaque é de UMA linha e nunca estoura', () => {
  const campos = [
    { slot: 'headline', tipo: 'texto', obrigatorio: 1, max_caracteres: 34 },
    { slot: 'destaque', tipo: 'texto', obrigatorio: 1, max_caracteres: 24, uma_linha: 1 },
  ];

  // Frases de exemplo, incluindo a que quebrava a conta antes: testar com
  // quebra dizia que "NÃO SIGNIFICA MELHOR PÃO" cabia em 24, porque partido
  // em duas linhas cabe — e a faixa estourava.
  const frases = [
    'MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO',
    'Fermentação natural: o que muda no terceiro dia',
    'Fez pão em casa? A massa também precisa descansar longe do sol',
    'Pão bom não é gasto',
    'A massa que descansava virou o pão que faltava',
  ];

  for (const f of frases) {
    const r = frase.dividir(f, campos);
    assert.ok(r.destaque, `sem destaque para: ${f}`);
    assert.ok(
      !r.destaque.includes('\n'),
      `destaque com quebra de linha em: ${f} → ${JSON.stringify(r.destaque)}`,
    );
    assert.ok(
      r.destaque.length <= 24,
      `destaque com ${r.destaque.length} caracteres em: ${f} → "${r.destaque}"`,
    );
    assert.ok(
      frase.maiorLinha(r.headline) <= 34,
      `headline com linha de ${frase.maiorLinha(r.headline)} em: ${f}`,
    );
  }
});

test('modelo de um campo recebe a frase inteira, quebrada', () => {
  const campos = [{ slot: 'headline', tipo: 'texto', obrigatorio: 1, max_caracteres: 40 }];
  const r = frase.dividir('MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO', campos);
  assert.equal(r.destaque, undefined);
  assert.ok(frase.maiorLinha(r.headline) <= 40);
  // Nada pode ser perdido no caminho: quebra não é corte.
  assert.equal(r.headline.replace(/\n/g, ' '), 'MAIS TEMPO DE FORNO NÃO SIGNIFICA MELHOR PÃO');
});

test('o título da capa sai sem as aspas que a copy usa para delimitar', () => {
  // Demanda de exemplo do Dr. Exemplo Cinco: a frase vinha com aspas e a tela mostrava
  // ««"Ela não gostava…"»» — aspas dobradas, e a arte receberia as aspas.
  const d = [
    '## Título da capa',
    '"Ela não gostava de pão integral. Depois disso, ela começou a amar."',
    '',
    '## Legenda',
    'não deve entrar',
  ].join('\n');
  assert.equal(
    clickup.tituloDaCapa(d),
    'Ela não gostava de pão integral. Depois disso, ela começou a amar.',
  );

  // Aspas NO MEIO são conteúdo e ficam.
  const meio = '## Título da capa\nO que ela chamou de "milagre" foi técnica';
  assert.equal(clickup.tituloDaCapa(meio), 'O que ela chamou de "milagre" foi técnica');
});

// ------------------------------------------ logo, ícone do card e arquivos

const assets = require('../src/core/assets.js');

test('arquivo de identidade é COPIADO para dentro do app', () => {
  // A base tinha `pfp = ~/Downloads/PFP.png` em dois clientes: no dia em que a
  // pasta de downloads for esvaziada, o ícone desaparece de toda arte nova, sem
  // erro nenhum — background-image de arquivo inexistente não pinta.
  const os = require('node:os');
  const fsx = require('node:fs');
  const px = require('node:path');

  const fora = px.join(os.tmpdir(), 'logo de teste com acento.png');
  fsx.writeFileSync(fora, Buffer.from('89504e470d0a1a0a', 'hex'));

  const dentro = assets.guardar('cliente-de-teste', fora, 'logo_topo');
  assert.ok(dentro.includes('/dados/assets/cliente-de-teste/'), dentro);
  assert.ok(fsx.existsSync(dentro));
  // Nome sem acento nem espaço: caminho com acento já quebrou url() de CSS aqui.
  assert.match(px.basename(dentro), /^[a-z0-9.\-_]+$/);

  // Guardar o que já está dentro não cria cópia da cópia.
  assert.equal(assets.guardar('cliente-de-teste', dentro, 'logo_topo'), dentro);

  // Apagar o original não afeta o que foi guardado.
  fsx.unlinkSync(fora);
  assert.ok(fsx.existsSync(dentro));

  fsx.rmSync(px.dirname(dentro), { recursive: true, force: true });
});

test('o ícone do card segue a ESCOLHA, não uma cópia de caminho', () => {
  // Antes, "usar a logo" copiava o caminho da logo para dentro do token da foto:
  // trocar a logo depois deixava a logo ANTIGA no card. Relatado em 15/09/2026.
  //
  // A base do teste é descartável, então o cliente e os dois arquivos nascem
  // aqui — dois PNG de 1x1 com CORES diferentes, para o tamanho do data URI
  // distinguir um do outro.
  const fsx = require('node:fs');
  const px = require('node:path');

  base.executar(
    "INSERT INTO cliente (slug, nome, ativo) VALUES ('teste-icone', 'Dr. Teste', 1)",
  );
  const cli = base.consultarUm("SELECT id FROM cliente WHERE slug = 'teste-icone'");

  const pasta = fsx.mkdtempSync(px.join(os.tmpdir(), 'icone-'));
  // PNG 1x1: o vermelho e o azul têm bytes diferentes, e é só isso que importa.
  const png = (hex) => Buffer.from(hex, 'base64');
  const arquivoFoto = px.join(pasta, 'foto.png');
  const arquivoLogo = px.join(pasta, 'logo.png');
  fsx.writeFileSync(
    arquivoFoto,
    png('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='),
  );
  // Este tem 2x1 pixels: gera um data URI de tamanho diferente do de cima.
  fsx.writeFileSync(
    arquivoLogo,
    png('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEklEQVR42mNk+M/AwMDAxAAFAA0sAQ8jbP0zAAAAAElFTkSuQmCC'),
  );

  const gravar = (chave, valor) =>
    base.executar(
      `INSERT INTO marca_token (cliente_id, grupo, chave, valor, origem, confianca)
       VALUES (?, 'assets', ?, ?, 'manual', 1.0)
       ON CONFLICT(cliente_id, grupo, chave) DO UPDATE SET valor = excluded.valor`,
      cli.id,
      chave,
      valor,
    );

  gravar('pfp', arquivoFoto);
  gravar('logo_topo', arquivoLogo);

  const iconeDoHtml = () => {
    const { html } = render.montarHtml({
      clienteId: cli.id,
      templateHtml: '<div class="autor"><div class="pfp"></div></div>',
      largura: 1080,
      altura: 1920,
      valores: {},
    });
    const m = /--pfp-url: url\(data:[^)]*\)/.exec(html);
    return m ? m[0].length : 0;
  };

  gravar('icone_card', 'foto');
  const comFoto = iconeDoHtml();
  gravar('icone_card', 'logo');
  const comLogo = iconeDoHtml();

  assert.ok(comFoto > 0, 'a foto não entrou no HTML');
  assert.ok(comLogo > 0, 'a logo não entrou no HTML');
  assert.notEqual(comFoto, comLogo, 'trocar a escolha não trocou o arquivo do card');

  // E a logo QUADRADA, quando existe, vence a do topo no card.
  gravar('logo_icone', arquivoFoto);
  assert.equal(iconeDoHtml(), comFoto, 'a logo quadrada não foi usada no card');

  fsx.rmSync(pasta, { recursive: true, force: true });
});

test('a foto que a copy escolheu sai do briefing', () => {
  // Demanda de exemplo do Dr. Exemplo Cinco, 25/09: a copy aponta a imagem da capa como
  // link de ARQUIVO do Drive, numa seção própria. linksDoBriefing não pegava —
  // ele procura MATERIAL e REFERÊNCIA, que são PASTAS.
  const d = [
    'Definir a capa (thumbnail) do Reels de 25/09.',
    '',
    '**Foto escolhida:** reaproveitar do carrossel de 23/09, Card 3 (fundo):',
    '[https://drive.google.com/file/d/1Exemploaa86f6cf00000000000000000/view?usp=drive_link](https://drive.google.com/file/d/1Exemploaa86f6cf00000000000000000/view?usp=drive_link)',
    '',
    '**Título da capa :**',
    '"Ela não gostava de pão integral."',
  ].join('\n');

  const f = clickup.fotoDoBriefing(d);
  assert.equal(f.fileId, '1Exemploaa86f6cf00000000000000000');
  assert.equal(f.de, 'foto escolhida');

  // Pasta NUNCA vira foto da capa: a capa nasceria com uma imagem qualquer do
  // material, e ninguém entenderia de onde veio.
  assert.equal(
    clickup.fotoDoBriefing('**MATERIAL:** https://drive.google.com/drive/folders/1abcABCdefDEFghiGHIjklJKLmno'),
    null,
  );

  // Sem link de arquivo, não há foto — e não pode inventar.
  assert.equal(clickup.fotoDoBriefing('## Título da capa\nsó texto aqui'), null);
});

test('só oferece melhorar a foto quando ela é menor que a capa', () => {
  const magnific = require('../src/core/magnific.js');

  // O caso de exemplo: quadro de vídeo da Dra. Exemplo, 720x1280 numa capa 1080x1920.
  assert.deepEqual(magnific.precisa({ largura: 720, altura: 1280 }), { fator: 1.5, escala: '2x' });

  // A foto que a copy do Dr. Iota escolheu já tem pixel sobrando: gastar
  // crédito nela não muda nada na arte.
  assert.equal(magnific.precisa({ largura: 3744, altura: 2496 }), null);

  // Muito pequena pede 4x; acima disso o ganho vira invenção de detalhe.
  assert.equal(magnific.precisa({ largura: 400, altura: 600 })?.escala, '4x');

  // Sem medidas não há o que decidir — e não pode chutar que precisa.
  assert.equal(magnific.precisa(null), null);
  assert.equal(magnific.precisa({ largura: 0, altura: 0 }), null);
});

test('modelo apagado da pasta sai da lista', () => {
  // Sem isto, remover o .json deixava a linha no banco apontando para um html que
  // não existe: a grade mostrava o modelo, a miniatura falhava em silêncio e
  // gerar com ele explodia. Aconteceu ao apagar o Modelo 03 em 15/09/2026.
  const px = require('node:path');
  const fsx = require('node:fs');
  const pasta = px.join(__dirname, '../templates/capa');
  const codigo = 'tpl-teste-descartavel';
  const arquivo = px.join(pasta, `${codigo}.json`);

  fsx.writeFileSync(
    arquivo,
    JSON.stringify({
      codigo,
      base: 'tpl-capa-base',
      versao: 1,
      nome: 'Modelo de teste',
      tipo: 'capa',
      largura: 1080,
      altura: 1920,
      escolhas: { faixa: 'nenhuma' },
      slots: [{ slot: 'headline', tipo: 'texto', obrigatorio: true, max_caracteres: 30 }],
    }),
  );

  modelos.sincronizar();
  assert.ok(
    modelos.listar().some((m) => m.codigo === codigo),
    'o modelo novo não entrou na lista',
  );

  fsx.unlinkSync(arquivo);
  modelos.sincronizar();
  assert.ok(
    !modelos.listar().some((m) => m.codigo === codigo),
    'o modelo apagado continuou na lista',
  );
  // Desativa, não apaga: as peças geradas apontam para ele.
  assert.ok(
    base.consultarUm('SELECT ativo FROM template WHERE codigo = ?', codigo),
    'a linha do modelo foi apagada em vez de desativada',
  );
});

test('caractere não reprova mais nada; o que reprova é medida', () => {
  // Pedido do autor em 15/09/2026: "remova o limitador de caracteres, como pode
  // diminuir agora o texto, não faz sentido ter ele agora". Contar caractere era
  // um jeito indireto de perguntar "isso cabe?", de quando o corpo era fixo.
  // Agora o corpo é escolhido e o auto-ajuste encolhe até caber — quem responde é
  // o pixel, medido em testes-navegador/qa-foto.js.
  const m = modelos.porCodigo('tpl-capa-02');
  if (!m) return;

  const bemMaiorQueOLimite =
    'UMA FRASE MUITO MAIS LONGA DO QUE O MODELO COMPORTAVA ANTES, SEM NENHUM PROBLEMA AGORA';
  assert.deepEqual(
    modelos.conferirValores(m, { headline: bemMaiorQueOLimite, destaque: 'idem, bem longo aqui' }),
    [],
    'o limite de caracteres voltou a reprovar',
  );

  // Campo vazio NÃO reprova (29/09/2026, "se eu não coloquei é porque não vai ter"): só avisa.
  assert.deepEqual(modelos.conferirValores(m, { headline: '', destaque: 'x' }), []);
  assert.ok(modelos.camposVazios(m, { headline: '', destaque: 'x' }).some((c) => /^headline/.test(c)), 'o vazio vira aviso');
  // O que CONTINUA reprovando, porque não é tamanho e sim desenho do slot:
  assert.ok(
    modelos
      .conferirValores(m, { headline: 'a', destaque: 'duas\nlinhas' })
      .some((p) => /não aceita quebra/.test(p)),
    'quebra de linha no slot de uma linha tem que reprovar',
  );
});

// ------------------------------------------------ quebra equilibrada (Story 1.4)

test('frase que não cabe numa linha sai em linhas EQUILIBRADAS (decisão de 24/09/2026)', () => {
  // O caso de exemplo: no Modelo 02 (40 caracteres) a quebra gulosa dava "…virou o pão que" +
  // "faltava", a faixa quebrava de novo e "faltava" ficava sozinha embaixo.
  assert.equal(
    frase.quebrarEmLinhas('A massa que descansava virou o pão que faltava', 40),
    'A massa que descansava virou\no pão que faltava',
  );
});

test('equilibrar não aumenta o número de linhas nem perde palavra', () => {
  const texto = 'Fermentação natural: o que muda no terceiro dia depois de alimentar o fermento';
  const r = frase.quebrarEmLinhas(texto, 30);
  const linhas = r.split('\n');
  assert.equal(linhas.length, 3); // a gulosa também usa 3
  assert.ok(linhas.every((l) => l.length <= 30), r);
  assert.equal(r.replace(/\n/g, ' '), texto);
  // equilibrada: a mais curta não fica com menos da metade da mais longa
  const tam = linhas.map((l) => l.length);
  assert.ok(Math.min(...tam) >= Math.max(...tam) / 2, JSON.stringify(tam));
});

test('o que já cabe numa linha continua numa linha', () => {
  assert.equal(frase.quebrarEmLinhas('Pão bom não é gasto', 40), 'Pão bom não é gasto');
});

// --------------------------------------- todas as demandas dele (Story 1.5)

test('o tipo da peça sai do nome da tarefa, nos formatos usados', () => {
  const clickupT = require('../src/core/clickup.js');
  const casos = {
    '21/10 (Quarta) Carrossel | Dra. Fulana': 'carrossel',
    '05/10 (Seg) Carrossel 4 cards — Fornada | Dra. Fulana': 'carrossel',
    '07/10 (Qua) Estático - Caixinha de Pergunta | Dra. Fulana': 'estatico',
    '06/10 (Terça) Capa | Dr. Fulano': 'capa',
    '13/10 (Terça) Reels + Capa | Kilo Lima': 'capa',
    '06/10 (Terça) - Criativo: Capa Reels | Dr. Fulano': 'capa',
    '10/10 (Sexta) Story | Dr. Fulano': 'story',
    '[DESIGNER] Trocar o CTA de 39 peças — Dra. Fulana': 'outro',
  };
  for (const [nome, tipo] of Object.entries(casos)) assert.equal(clickupT.tipoDoNome(nome), tipo, nome);
});

test('só entra trabalho aberto; esperando outra pessoa entra marcada', () => {
  const clickupT = require('../src/core/clickup.js');
  const t = (status) => ({ id: 'x', name: '05/10 (Seg) Capa | Dr. Fulano', status: { status } });
  assert.ok(clickupT.demandaDaTarefa(t('alteração'), '900000000002'), 'alteração é refação: entra');
  assert.equal(clickupT.demandaDaTarefa(t('edição concluída'), '900000000002'), null);
  assert.equal(clickupT.demandaDaTarefa(t('enviado'), '900000000002'), null);
  assert.equal(clickupT.demandaDaTarefa(t('revisão'), '900000000002').bloqueada, true);
});

test('Planos de Ação: a data é o prazo, no fuso de quem usa', () => {
  const clickupT = require('../src/core/clickup.js');
  // 24/09/2026 22:30 em UTC−3 = 25/09 01:30 UTC: sem o fuso, a demanda pularia um dia.
  const due = String(Date.UTC(2026, 8, 25, 1, 30));
  const d = clickupT.demandaDaTarefa(
    { id: 'y', name: '[DESIGNER] Trocar o CTA | Dra. Fulana', status: { status: 'a fazer' }, due_date: due },
    '900000000005',
  );
  assert.equal(d.dataPostagem, '2026-09-24');
  // as listas vêm da configuração de quem usa (GERADOR_CLICKUP_LISTAS); sem ela, a demanda mostra o id da lista
  assert.equal(d.lista, clickupT.LISTAS_DO_DESIGNER['900000000005'] || '900000000005');
});

// --------------------------------------- o texto da arte por tipo (Story 1.6)

test('carrossel: um texto por CARD, sem instrução, link, minutagem nem legenda', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { CARROSSEL } = require('./fixtures/copies-24-09.js');
  const r = textoDaArte(CARROSSEL, 'carrossel');
  assert.deepEqual(r.quadros, [
    'Método Exemplo\nResultado Fornada de teste',
    'Essa massa de teste cresceu demais e ficou com bolhas na casca.',
    '', // card só de instrução para o designer
    'Fale com a equipe pelo WhatsApp (link na bio).',
  ]);
  assert.equal(r.texto, 'Método Exemplo\nResultado Fornada de teste');
  assert.ok(!JSON.stringify(r).includes('legenda'), 'a LEGENDA vazou para a arte');
});

test('estático: o texto sai da seção TEXTO, não da referência nem da legenda', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { ESTATICO_TEXTO } = require('./fixtures/copies-24-09.js');
  assert.equal(
    textoDaArte(ESTATICO_TEXTO, 'estatico').texto,
    'O padeiro de teste acorda cedo e o pão sai antes do sol',
  );
});

test('estático TEXTO IMAGEM: a pergunta em negrito É texto da arte', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { ESTATICO_PERGUNTAS } = require('./fixtures/copies-24-09.js');
  assert.equal(
    textoDaArte(ESTATICO_PERGUNTAS, 'estatico').texto,
    'Qual o melhor pão?\nO de ontem à noite\nE o pior?\nO que ninguém provou',
  );
});

test('carrossel "Card N - Rótulo: texto": o texto é o que vem depois do rótulo', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { CARROSSEL_INLINE } = require('./fixtures/copies-24-09.js');
  assert.deepEqual(textoDaArte(CARROSSEL_INLINE, 'carrossel').quadros, [
    'Frase de gancho do teste. E não é sobre receita.',
    'Encomende o pão de teste.',
  ]);
});

test('"Texto da imagem:" manda no card — a orientação ao designer não entra', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { CARROSSEL_TEXTO_DA_IMAGEM } = require('./fixtures/copies-24-09.js');
  assert.deepEqual(textoDaArte(CARROSSEL_TEXTO_DA_IMAGEM, 'carrossel').quadros, [
    'Nem toda fornada de teste termina em festa.',
    'Segundo quadro do teste',
  ]);
});

test('estático sem TEXTO usa o "Texto da imagem", sem aspas nem parênteses', () => {
  const { textoDaArte } = require('../src/core/clickup.js');
  const { ESTATICO_TEXTO_DA_IMAGEM } = require('./fixtures/copies-24-09.js');
  assert.equal(
    textoDaArte(ESTATICO_TEXTO_DA_IMAGEM, 'estatico').texto,
    'Pergunta de teste muda o formato? Leia a legenda 👇',
  );
});

test('campo de BLOCO (carrossel) mantém os parágrafos da copy e não ganha quebra artificial', () => {
  // Achado em 24/09/2026 num carrossel: o texto de 180 caracteres é um bloco
  // que o CSS quebra; a quebra por caractere (feita para linha de título) cortava a frase no meio do parágrafo.
  const bloco = [{ slot: 'texto', tipo: 'texto', obrigatorio: 1, max_caracteres: 180 }];
  const longo = 'A verdade é simples: a pressa estraga o pão. Fermentação mais curta, mais chance de casca dura e de miolo fechado, sabor mais fraco e um pão que endurece antes do fim da tarde.';
  assert.equal(frase.dividir(longo, bloco).texto, longo);
  assert.equal(frase.dividir('Primeira linha da copy\nSegunda linha da copy', bloco).texto, 'Primeira linha da copy\nSegunda linha da copy');
});

test('link do Drive com "_" escapado pelo ClickUp ("\\_") sai com o id INTEIRO', () => {
  // Achado em 24/09/2026: o Markdown do ClickUp escreve "a\_b" e a busca do id parava no "\".
  // Afetava a foto do card E a foto da capa (fotoDoBriefing), desde que ela existe.
  const { textoDaArte, fotoDoBriefing } = require('../src/core/clickup.js');
  const id = '1Exemploe4f0ad6c00000000000000000';
  const escapado = id.replace('_', '\\_');
  const card = `### Card 1\n**Imagem:** foto do médico\n[https://drive.google.com/file/d/${escapado}/view](https://drive.google.com/file/d/${id}/view)\nTexto do card`;
  assert.deepEqual(textoDaArte(card, 'carrossel').fotos, [id]);
  const capa = `**Foto escolhida:** [https://drive.google.com/file/d/${escapado}/view](https://drive.google.com/file/d/${id}/view)`;
  assert.equal(fotoDoBriefing(capa).fileId, id);
});

// ------------------------------------------- barra de progresso (Story 1.8)

test('barra de progresso: desligada por padrão; ligada, o quadro leva "i/N" para o CSS', () => {
  const html = '<style></style><div class="progresso"></div>';
  const base0 = { clienteId: 0, templateHtml: html, largura: 1080, altura: 1350, valores: {} };
  const semBarra = render.montarHtml({ ...base0, quadro: { atual: 2, total: 3 } }).html;
  assert.ok(!/class="[^"]*com-progresso/.test(semBarra), 'a barra não pode ligar sozinha');
  const comBarra = render.montarHtml({ ...base0, escolhas: { progresso: 'barra' }, quadro: { atual: 2, total: 3 } }).html;
  assert.match(comBarra, /com-progresso/);
  assert.match(comBarra, /--quadro-atual: 2; --quadro-total: 3;/);
});

test('texto longo quebra em linhas sem travar: 150 palavras em menos de meio segundo (08/10/2026, QA)', () => {
  const base = 'O que muda no seu pão depois da fermentação não precisa ficar para sempre, e entender cada etapa do processo ajuda a decidir com calma ';
  const texto = base.repeat(6).trim();
  const t0 = Date.now();
  const r = frase.quebrarEmLinhas(texto, 24);
  assert.ok(Date.now() - t0 < 500, `levou ${Date.now() - t0} ms`);
  assert.equal(r.replace(/\n/g, ' '), texto); // nenhuma palavra perdida nem trocada de lugar
  const tamanhos = r.split('\n').map((l) => l.length);
  assert.ok(Math.max(...tamanhos) <= 24, `linha de ${Math.max(...tamanhos)}`);
  assert.ok(Math.min(...tamanhos) >= 12, `linha órfã de ${Math.min(...tamanhos)}`); // equilibrada
});
