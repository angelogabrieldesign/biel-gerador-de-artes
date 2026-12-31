# A pasta de demandas (opcional)

O Biel funciona sem nenhuma ferramenta de tarefas. Se você quiser ver as suas demandas dentro dele, ele
lê uma pasta do Google Drive com um arquivo `.json` por demanda. O Biel só lê: não muda nem apaga nada lá.

## Ligar o Cadu

No **Cadu**:

1. Em `marca.local.json`, ligue o recurso e dê um nome ao espaço:
   `"recursos": { "geradorDeArtes": true }` e `"espacos": { "minha-marca": "Minha marca" }`. Reabra o app.
2. Conecte o Google, com permissão de escrita (o guia do Cadu mostra como).
3. Na ficha do cliente, em **Espaço no Biel**, escolha o espaço. O app cria a pasta "Biel · demandas do
   Cadu" no seu Drive e publica sozinho quando você salva. Entram as peças de projetos do tipo social:
   capa de Reels, estático, carrossel e story.
4. Aperte **Copiar o link da pasta**.

No **Biel**:

1. Conecte a mesma conta do Google: no espaço Principal, em ⚙ Ajustes; nos outros, em **Editar espaços**.
2. Em **Editar espaços**, cole o link em **Pasta de demandas do Cadu**.

**A volta da arte:** crie um espaço próprio no Biel e cole nele também a pasta "2. Criativos" que o Cadu
mostra. Antes, em Artes prontas, peça ao Cadu para criar a "Posts", que fica dentro dela. Quando você envia a peça, ela aparece no Cadu em Calendário,
**Artes prontas**; aperte **Juntar**. No espaço Principal a arte vai para a pasta do cliente e não volta
sozinha.

No espaço Principal, a pasta do Cadu entra no lugar do ClickUp.

## Outra ferramenta

Grave um arquivo por demanda na pasta. O nome tem de ser o `id` seguido de `.json` (`bolo-18-08.json`):

```json
{
  "contrato": "biel-demanda",
  "versao": 1,
  "id": "bolo-18-08",
  "cliente": "padaria-aurora",
  "clienteNome": "Padaria Aurora",
  "tipo": "capa",
  "data": "2026-08-18",
  "titulo": "Bolo de milho",
  "texto": "Bolo de milho com café, todo fim de tarde",
  "status": "a fazer"
}
```

- `tipo`: `capa`, `estatico`, `carrossel` ou `story`.
- `cards`: obrigatório no carrossel, uma lista de `{ "texto": "...", "soTexto": false, "foto": "link do Drive" }`.
- `status`: aparecem `a fazer`, `em andamento` e `refazer`.
- `cliente`: o apelido do cliente no Biel.
- Opcionais: `foto`, `fotosPasta`, `legenda`, `referencia`, `links` e `atualizadoEm`.

Arquivo com erro aparece na lista, com o motivo. Quem confere é a função `validar`, em
`src/core/demandas-do-design.js`.
