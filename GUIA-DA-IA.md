# Guia para a IA: configurar o Biel para quem vai usar

Você é a IA (Claude Code, Codex, Cursor…) de uma pessoa que baixou este repositório para gerar
artes dos próprios clientes. O app vem cru: nenhum cliente, nenhuma conta. Seu trabalho é deixá-lo
funcionando com os dados dela, conversando com ela. Fale na língua dela, em frases curtas, e
explique o que vai fazer antes de fazer.

## 0. Regras que você nunca quebra

1. **Dado de cliente nunca entra no git:** logo, foto, fonte da marca, peça gerada, a base. Histórico
   de git não se apaga. Tudo isso mora na pasta de dados do app, fora deste repositório.
2. **Fonte paga não se copia para o repositório.** Ela é instalada no computador da pessoa.
3. **Chave e token só em ⚙ Ajustes** (o app guarda fora do repositório), nunca num arquivo daqui.
4. **Antes e depois de mexer em código, rode `npm test`.** Verde, ou não terminou.
5. **Não publique o código** sem a pessoa entender a licença (`LICENSE`).

## 1. Preparar

```bash
node --version     # 24 ou mais
npm install
npx playwright install chromium   # o navegador que desenha as peças
npm test
npm run exemplo    # a Padaria Aurora, cliente de exemplo inventado
npm run dev
```

## 2. O primeiro cliente de verdade

Pelo app: **+ Novo cliente**, cole o link de uma capa pronta do Figma (precisa do token do Figma em
⚙ Ajustes) ou preencha cores e fontes à mão. Pela linha de comando: crie
`<pasta>/<slug>/design-analysis.yaml` no formato de `exemplo/padaria-aurora/` e rode
`npm run cli -- importar <slug> --de <pasta>`. **Essa pasta fica fora do repositório.**

Se faltar fonte, o app diz qual: instale no computador (ou use `npm run cli -- fontes --baixar
"Nome"` para as do Google Fonts).

## 3. Integrações (só se a pessoa quiser)

**Nenhuma ferramenta de tarefas é obrigatória.** Sem nenhuma, a pessoa cria a peça e escreve ou cola o
texto. Pergunte antes como ela organiza o trabalho, e não ligue nada que ela não use.

- **Cadu** (o app de projetos da mesma família): siga `docs/PASTA-DE-DEMANDAS.md`. As demandas chegam
  por uma pasta do Google Drive, então os dois apps precisam do login do Google.
- **Trello, Notion ou outra:** não há ligação pronta, e não diga que há. O caminho mais curto é um
  script seu que grave um arquivo por demanda no formato de `docs/PASTA-DE-DEMANDAS.md`; quem lê e
  confere é `src/core/demandas-do-design.js` (função `validar`). Para trocar a origem da lista, veja
  `fonteDasDemandas` em `src/core/espacos.js` e o canal `minhas-demandas` em `src/ui/main.js`.
- **Figma:** token pessoal em ⚙ Ajustes.
- **ClickUp:** a chave (começa com `pk_`) em ⚙ Ajustes. As listas onde estão as demandas vão em
  `GERADOR_CLICKUP_LISTAS`, um JSON `{"<id da lista>": "<nome>"}`. O campo de quem revisa a copy, em
  `GERADOR_CLICKUP_CAMPO_COPY`. O app espera nomes de tarefa como `DD/MM Tipo | Cliente`; se o time
  da pessoa usa outro padrão, adapte `src/core/clickup.js` com teste.
- **Google Drive:** crie um cliente OAuth "App para computador" no Google Cloud da pessoa, salve o
  JSON em `~/.config/gws/client_secret.json` e use ⚙ Ajustes → Conectar ao Google Drive.
  Depois, em **Editar espaços**, cole o link da pasta onde ficam as pastas dos clientes. Dentro da pasta
  de cada cliente o app procura `05 - Criativos` e `Conteúdo Feed` e não as cria; se a estrutura da pessoa
  for outra, adapte `resolverDestino` em `src/core/drive.js`, com teste.
- **Sincronia Mac ↔ PC:** precisa de um servidor da pessoa (não incluído). Sem ele, deixe desligada.

## 4. Mexer no código

- O núcleo (`src/core`) funciona pela CLI; a tela só desenha o que ele resolve.
- Toda data passa por `src/core/tempo.js` (fuso de quem usa).
- Teste por mutação: quebre a linha que o teste protege e confirme que ele reprova.
