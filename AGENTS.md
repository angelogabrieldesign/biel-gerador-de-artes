# Instruções para a IA

Este é o **Biel**, um gerador de artes local-first: a identidade de cada cliente vira dado e a peça
sai fiel à marca. Antes de qualquer coisa, leia **[GUIA-DA-IA.md](GUIA-DA-IA.md)** inteiro e siga-o.

O resumo das regras, que valem sempre:

- Dado de cliente (logo, foto, fonte da marca, peça, base) **nunca** entra no git.
- Chave e token só em ⚙ Ajustes, nunca num arquivo do repositório.
- Rode `npm test` antes e depois de mexer no código.
- CLI antes da tela; toda data passa por `src/core/tempo.js`; teste por mutação.
- Pergunte à pessoa o que só ela sabe. Não invente dado de cliente.
