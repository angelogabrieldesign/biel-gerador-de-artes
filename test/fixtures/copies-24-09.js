'use strict';

/**
 * Descrições de demanda INVENTADAS, com a estrutura que as de verdade costumam ter: negrito, links,
 * minutagem, parênteses e escapes do ClickUp.
 */

const CARROSSEL = `**CARD 1:**
**Usar esse vídeo**
**0:32 - 0:42**
[https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAAAAAA/view?usp=drive\\_link](https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAAAAAA/view?usp=drive_link)
Método Exemplo
Resultado Fornada de teste

**CARD 2:**
**Usar o mesmo vídeo na minutagem 0:00 - 0:18**
Essa massa de teste cresceu demais e ficou com bolhas na casca.

**CARD 3:**
**Foto do médico em centro cirúrgico ou print do vídeo mesmo**

**CARD 4:**
**Foto do médico**
Fale com a equipe pelo WhatsApp (link na bio).

**LEGENDA:**
Isto é legenda e NUNCA pode ir para a arte.
Card 9: a legenda citando um card não pode virar quadro.
\\-
#hashtag`;

const ESTATICO_TEXTO = `**REF:** [https://www.instagram.com/p/XXXX/](https://www.instagram.com/p/XXXX/)
**(a referência é a distribuição do texto)**

**ORIENTAÇÕES:**
Fazer a **tela dividida** com antes x depois

**IMAGENS:**
**Antes (print do vídeo no 0:04):**
[https://drive.google.com/file/d/BBBBBBBBBBBBBBBBBBBBBBBB/view](https://drive.google.com/file/d/BBBBBBBBBBBBBBBBBBBBBBBB/view)

**TEXTO:**
O padeiro de teste acorda cedo e o pão sai antes do sol

**LEGENDA:**
Legenda longa que não entra.`;

const ESTATICO_PERGUNTAS = `**REF:** [https://www.instagram.com/p/YYYY/](https://www.instagram.com/p/YYYY/)
**(nas respostas pode ser um desenho)**

**TEXTO IMAGEM:**
**Qual o melhor pão?**
O de ontem à noite

**E o pior?**
O que ninguém provou

**LEGENDA:**
Qual pão você quer provar?`;

// Card na mesma linha do texto, com a imagem logo abaixo ("Card N - Rótulo: texto").
const CARROSSEL_INLINE = `TEMPLATE CARROSSEL
Tema/Procedimento: TESTE
CTA: Encomende o seu

BRIEFING VISUAL
*   Referência: [https://www.instagram.com/p/ZZZZ/](https://www.instagram.com/p/ZZZZ/)

Carrossel
Card 1 - Gancho: Frase de gancho do teste. E não é sobre receita.
Imagem: [https://drive.google.com/file/d/CCCCCCCCCCCCCCCCCCCCCCCC/view](https://drive.google.com/file/d/CCCCCCCCCCCCCCCCCCCCCCCC/view)

Card 2 - CTA + Autoridade: Encomende o pão de teste.
Imagem: foto do médico no consultório, sem link
Orientação ao designer: fundo desfocado

Legenda:
Legenda que não entra.

Assinatura do médico:
Dr. Teste`;

// "### 🖼️ Card N" com "Texto da imagem:" em itálico, e a orientação ao designer no meio.
const CARROSSEL_TEXTO_DA_IMAGEM = `**Objetivo:** teste
* * *

### 🖼️ Card 1
**Imagem:** Foto institucional do médico
[https://drive.google.com/file/d/EEEEEEEEEEEEEEEEEEEEEEEE/view](https://drive.google.com/file/d/EEEEEEEEEEEEEEEEEEEEEEEE/view)
**Texto da imagem:** _"Nem toda fornada de teste termina em festa."_

### 🖼️ Card 2
Orientação ao designer: mesmo tratamento do Card 1, close na região dos olhos
Texto da imagem: "Segundo quadro do teste"

### ✍️ LEGENDA
Texto da legenda que não entra.`;

// Estático sem seção TEXTO: só o "Texto da imagem:", com um comentário entre parênteses.
const ESTATICO_TEXTO_DA_IMAGEM = `## 07/10 (Quarta) · Estático · Caixinha de Pergunta
Imagem: (Seção 6) — Link: [https://drive.google.com/file/d/FFFFFFFFFFFFFFFFFFFFFFFF/view](https://drive.google.com/file/d/FFFFFFFFFFFFFFFFFFFFFFFF/view)

Texto da imagem: "Pergunta de teste muda o formato? Leia a legenda 👇" (pergunta em caixa de pergunta, estilo Instagram)

### Legenda:
Resposta que vai na legenda.`;

module.exports = { CARROSSEL, ESTATICO_TEXTO, ESTATICO_PERGUNTAS, CARROSSEL_INLINE, CARROSSEL_TEXTO_DA_IMAGEM, ESTATICO_TEXTO_DA_IMAGEM };
