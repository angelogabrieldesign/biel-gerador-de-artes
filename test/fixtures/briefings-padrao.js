'use strict';

// Os três exemplos de docs/PADRAO-BRIEFING-BIEL.md (06/12/2026), com ids de Drive de mentira.
const FOTO_ID = '1Exemplo1b28804500000000000000000';

const ESTATICO = `BRIEFING BIEL v1
CLIENTE: estudioexemplo
TIPO: estatico
DATA: 2026-12-12
PEÇA: Landing page que vende

TÍTULO: Sua landing page
DESTAQUE: precisa vender sozinha
TEXTO: Design, texto e velocidade trabalhando juntos.
CTA: Fale comigo — link na bio
FOTO: do acervo
NOTA: usar a foto de perfil verde

LEGENDA:
Uma landing bonita que não converte é só um cartão de visita caro. #design #landingpage`;

const CAPA = `BRIEFING BIEL v1
CLIENTE: loja
TIPO: capa
PEÇA: Totem impresso em 3D

TÍTULO: Imprimi um totem
DESTAQUE: de 1,20 m
FOTO: https://drive.google.com/file/d/${FOTO_ID}/view`;

const CARROSSEL = `BRIEFING BIEL v1
CLIENTE: loja
TIPO: carrossel
DATA: 2026-12-10
PEÇA: 3 erros de modelagem

CARD 1
TÍTULO: 3 erros de modelagem
DESTAQUE: que estragam a sua impressão
FOTO: https://drive.google.com/file/d/${FOTO_ID}/view

CARD 2
TÍTULO: 1. Parede fina demais
TEXTO: Abaixo de 0,8 mm a peça quebra na mão.
SÓ TEXTO

CARD 3
TÍTULO: 2. Sem tolerância nos encaixes
TEXTO: Deixe 0,2 mm de folga entre peças que se encaixam.
FOTO: IA: duas peças impressas encaixadas, fundo preto, luz azul

CARD 4
TÍTULO: Quer a sua peça sem erro?
CTA: Peça seu orçamento — link na bio
FOTO: do acervo

LEGENDA:
Salva para não errar na próxima. #impressao3d #loja
REFERÊNCIA: https://www.figma.com/design/abc/ref`;

module.exports = { ESTATICO, CAPA, CARROSSEL, FOTO_ID };
