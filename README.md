# Biel — gerador de artes

Gerador de artes para redes sociais que roda **no seu computador**. Você cadastra a identidade de
cada cliente (cores, fontes, logo, fotos) uma vez, escolhe um modelo e escreve o texto: a peça sai
pronta, fiel à marca, em PNG. Capa, card de feed, carrossel e story.

Não tem servidor, conta nem assinatura. Os dados dos seus clientes ficam na sua máquina.

> **Configure com a sua IA.** Este repositório foi feito para ser adaptado por uma inteligência
> artificial (Claude Code, Codex, Cursor…). Abra a pasta nela e diga: **"leia o GUIA-DA-IA.md e
> me ajude a configurar o app"**.

---

## O que o app faz

- **A identidade como dado:** cada cliente tem cores, fontes, logo e fotos cadastradas. O mesmo
  modelo serve a todos; quem dá a cara é o cliente.
- **Lê a marca do Figma (opcional):** cole o link de uma capa pronta e o app tira as cores e as
  fontes dela. Precisa do seu token do Figma.
- **Estúdio:** texto por card, fotos com corte pelo rosto, cor e logo, camadas, guias e área segura,
  desfazer e prévia ao vivo.
- **Editor de modelos:** monte o seu modelo do zero ou a partir de um frame do Figma.
- **Opções com uma frase:** escreva uma frase e veja a peça pronta em cada modelo.
- **Conferência antes de enviar:** texto que não coube, fonte trocada, foto cortada.
- **Lote:** prepara até 20 demandas de uma vez, você revisa uma por uma.
- **Sem ferramenta obrigatória:** crie a peça e escreva ou cole o texto. Se quiser ver as suas demandas
  dentro do app, ligue o [Cadu](https://github.com/angelogabrieldesign/cadu-local-first) ou o ClickUp.
- **Envio ao Google Drive (opcional):** você liga a sua conta.

## Requisitos

- [Node.js](https://nodejs.org) 24 ou mais novo
- macOS ou Windows (o pacote para Windows é gerado num Mac)

## Começar

```bash
npm install          # instala as dependências (o Electron baixa na primeira vez que abre)
npx playwright install chromium   # o navegador que desenha as peças
npm test             # confere que está tudo funcionando
npm run exemplo      # cadastra a Padaria Aurora, um cliente de EXEMPLO inventado
npm run dev          # abre o app
```

## Onde ficam os seus dados

| Sistema | Pasta |
|---|---|
| macOS | `~/Library/Application Support/Biel/` |
| Windows | `%APPDATA%\Biel\` |

Lá ficam a base, os logos, as fotos, as fontes da marca, as peças geradas e os seus modelos. Os
modelos que vêm com o app (`templates/`) são copiados para lá na primeira vez que você abre o app ou
a CLI.

**Os dados nunca ficam nesta pasta do código e nunca vão para o git.** O `.gitignore` e o teste
`test/protecao-dados.test.js` garantem isso, e o `npm test` roda numa pasta temporária, sem encostar
nos seus dados. Para mudar a pasta: `GERADOR_RAIZ_DADOS`.

## Integrações (todas desligadas)

| Integração | Para quê | Como ligar |
|---|---|---|
| Figma | ler a marca e os modelos de um frame | cole o seu token em ⚙ Ajustes |
| Cadu | trazer as demandas do seu calendário | a pasta do Drive que o Cadu cria, em **Editar espaços**; o passo a passo está em [docs/PASTA-DE-DEMANDAS.md](docs/PASTA-DE-DEMANDAS.md) |
| ClickUp | trazer as demandas | a sua chave em ⚙ Ajustes; as listas em `GERADOR_CLICKUP_LISTAS` (veja o guia) |
| Google Drive | enviar a peça para a pasta do cliente | ⚙ Ajustes → Conectar ao Google Drive, com o seu cliente OAuth; em **Editar espaços**, a pasta onde ficam os seus clientes |
| Geradores de imagem | melhorar e gerar imagem | a sua chave em ⚙ Ajustes |
| Sincronia entre computadores | Mac e PC com a mesma base | precisa de um servidor seu (não vem neste repositório), em `GERADOR_SYNC_SERVIDOR` |

## Instalar como aplicativo

```bash
node scripts/empacotar.js            # macOS: gera o Biel.app
npm run empacotar:windows            # gera o zip para Windows (rode num Mac)
```

**Não repasse o zip do Windows para outra pessoa:** se você tiver um cliente OAuth do Google em
`~/.config/gws/client_secret.json`, ele vai dentro do zip.

## Limites

- **Remover o fundo da foto, na própria tela,** usa uma biblioteca AGPL-3.0 que não vem junto.
  Quem quiser roda `npm install @imgly/background-removal && npm run vendor:remover-fundo` e aceita
  a licença dela. O recorte pelo BiRefNet (baixado na primeira vez) continua funcionando.
- **Trello, Notion e outras ferramentas não têm ligação pronta.** Cole o texto na peça ou peça à sua IA
  para adaptar: qualquer programa que grave os arquivos descritos em
  [docs/PASTA-DE-DEMANDAS.md](docs/PASTA-DE-DEMANDAS.md) aparece na lista.
- O fluxo do ClickUp segue um jeito de trabalhar: nomes de tarefa como `DD/MM Tipo | Cliente`. Para
  outro jeito, peça à sua IA para adaptar `src/core/clickup.js`.
- As fontes pagas dos seus clientes não vêm junto: o app avisa qual falta e você instala.

## Estrutura

```
src/
  core/     o núcleo: identidade, modelos, render, lote (sem interface)
  cli/      os comandos de terminal (npm run cli -- ajuda)
  ui/       a janela (Electron)
templates/  os modelos que vêm de fábrica
exemplo/    o cliente de exemplo, inventado
test/       os testes (dados inventados)
```

## Licença

**Código disponível, não open source:** você pode ler, usar e adaptar para o seu próprio trabalho,
nas condições do [LICENSE](LICENSE). Material de terceiros em [TERCEIROS.md](TERCEIROS.md).

---

Desenvolvido por [Ângelo Gabriel Designer](https://instagram.com/angelogabrieldesigner)
