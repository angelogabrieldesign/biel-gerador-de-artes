# Padrão de briefing do Biel (v1)

Um texto que o Biel lê sem adivinhar nada. A primeira linha diz que o texto está no padrão; depois,
cada linha traz um rótulo. O que faltar vira **aviso**, nunca chute.

Confira um briefing antes de usar:

```bash
npm run cli -- briefing conferir briefing.txt
```

## Formato

```
BRIEFING BIEL v1
cliente: padaria-aurora
tipo: carrossel
data: 2026-12-26
peca: Fornada de sábado

CARD 1
titulo: Pão quente
destaque: às seis
texto: A primeira fornada sai antes do sol.
foto: https://drive.google.com/file/d/1ExemploDoArquivo0000000000000000/view

CARD 2
só texto
texto: Fermentação lenta deixa a casca fina.
cta: Encomende até as 18h
```

## Rótulos

| Onde | Rótulo | O que é |
|---|---|---|
| cabeçalho | `cliente` | o slug do cliente cadastrado |
| cabeçalho | `tipo` | `estatico`, `capa` ou `carrossel` |
| cabeçalho | `data` | a data da postagem (AAAA-MM-DD) |
| cabeçalho | `peca` | o nome da peça |
| card | `titulo`, `destaque` | a frase principal e o trecho em destaque |
| card | `texto` | o texto de apoio; pode repetir |
| card | `cta` | a chamada para ação |
| card | `foto` | o link da foto (arquivo ou pasta do Drive) |
| card | `nota` | instrução para quem monta; não vai para a arte |
| card | `só texto` | o card não leva foto |

Rótulos valem sem acento e em qualquer caixa ("Título", "TITULO"). Link nunca vai para a arte: sai do
texto e vira a foto do card, com aviso. Sem o cabeçalho, o Biel usa a leitura antiga (copy solta).
