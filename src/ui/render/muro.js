'use strict';

/**
 * O visual Muro no estúdio (etapa 2, 31/12/2026).
 *
 * Só organização da tela: os 4 passos da coluna da esquerda, o trilho das abas na janela de 980, o Biel
 * repetido nas barras e a escala da arte quando a moldura muda de tamanho. Nenhuma regra da peça mora aqui
 * e nenhuma chamada ao núcleo sai daqui.
 */

(function () {
// ------------------------------------------------------------------ o Biel
// Um desenho só (o do alto do painel); as outras telas levam uma cópia dele.
function porBiel(raiz = document) {
  const pet = document.querySelector('#painel .muro-topo .biel');
  const nome = document.querySelector('#painel .muro-topo svg.nome');
  for (const lugar of raiz.querySelectorAll('[data-biel]:empty')) {
    if (pet) lugar.append(pet.cloneNode(true));
    if (nome && lugar.dataset.biel === 'nome') lugar.append(nome.cloneNode(true));
  }
}
porBiel();

// ------------------------------------------------------------------ os passos: Texto · Foto · Cor e logo · Enviar

const coluna = document.querySelector('.controles');
const botoesDosPassos = [...document.querySelectorAll('#passosEst [data-passo]')];

function mostrarPasso(passo) {
  if (!botoesDosPassos.some((b) => b.dataset.passo === passo)) return;
  const mudou = coluna.dataset.passo !== passo;
  coluna.dataset.passo = passo; // o CSS esconde os fieldsets dos outros passos
  for (const b of botoesDosPassos) {
    const on = b.dataset.passo === passo;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  if (mudou) document.getElementById('estRola').scrollTop = 0;
}

/** Quem vai focar um campo abre antes o passo dele: focar um campo escondido não faz nada. */
function mostrarPassoDe(el) {
  const passo = el?.closest?.('[data-no-passo]')?.dataset.noPasso;
  if (passo) mostrarPasso(passo);
}

botoesDosPassos.forEach((b, i) => {
  b.onclick = () => mostrarPasso(b.dataset.passo);
  b.onkeydown = (e) => {
    const para = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: botoesDosPassos.length - 1 }[e.key];
    if (para === undefined) return;
    e.preventDefault();
    e.stopPropagation(); // as setas soltas movem camada na prévia
    const alvo = botoesDosPassos[(para + botoesDosPassos.length) % botoesDosPassos.length];
    alvo.focus();
    mostrarPasso(alvo.dataset.passo);
  };
});
mostrarPasso('texto');

// ------------------------------------------------------------------ a barra do alto

document.getElementById('trilhaPainel').onclick = () => document.getElementById('btVoltarPainel').click();
// o atalho repete o Refazer do Histórico (clique e trava), sem lógica própria
{
  const deVerdade = document.getElementById('btRefazer');
  const atalho = document.getElementById('btRefazerTopo');
  const copiar = () => { atalho.disabled = deVerdade.disabled; };
  atalho.onclick = () => deVerdade.click();
  new MutationObserver(copiar).observe(deVerdade, { attributes: true, attributeFilter: ['disabled'] });
  copiar();
}

// ------------------------------------------------------------------ o trilho das abas (janela estreita)
// Em 980 as 4 abas viram um trilho; clicar abre a aba por cima do palco e clicar de novo fecha.

const trilhoLigado = matchMedia('(max-width: 1040px)');
const lateral = document.getElementById('lateral');
function abrirTrilho(aberto) {
  lateral.classList.toggle('aberta', aberto);
  for (const b of document.querySelectorAll('#abasLat [data-aba]')) b.setAttribute('aria-expanded', String(!trilhoLigado.matches || (aberto && b.classList.contains('on'))));
}
// na captura: o app.js troca a aba no onclick, e aqui ainda se lê qual estava aberta antes
document.getElementById('abasLat').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aba]');
  if (!b || !trilhoLigado.matches) return;
  abrirTrilho(!(lateral.classList.contains('aberta') && b.classList.contains('on')));
}, true);
trilhoLigado.addEventListener('change', () => abrirTrilho(false));
abrirTrilho(false);

// ------------------------------------------------------------------ a escala da arte
// A moldura agora cabe na sobra do palco (altura E largura), então ela muda de tamanho sem a janela mudar:
// aparece a faixa de cards, um recado, o relatório. Sem isto a arte ficava na escala antiga.
new ResizeObserver(() => {
  if (typeof ajustarEscala !== 'function') return;
  ajustarEscala();
  posicionarBarraTexto?.();
  desenharMoldaDaCamada?.();
}).observe(document.querySelector('.moldura'));

window.porBiel = porBiel;
window.mostrarPasso = mostrarPasso;
window.mostrarPassoDe = mostrarPassoDe;
})();
