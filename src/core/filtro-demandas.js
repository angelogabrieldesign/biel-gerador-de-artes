'use strict';

/**
 * Pesquisar e filtrar as demandas (30/09/2026). Pedido dele: "gostaria de poder pesquisar o nome
 * da demanda para facilitar a procura e poder filtrar por status". A lista junta as 5 listas do
 * /agenda e passa de dezenas de linhas; achar "a Caixinha da Árvore" era rolar.
 *
 * Função pura, a mesma para o painel e para o estúdio: a tela carrega este arquivo por <script>
 * (vira `window.filtroDemandas`) e o teste, por require.
 *
 * A busca: cada palavra digitada tem que aparecer em algum lugar da demanda — nome da tarefa,
 * cliente, texto da arte, status, tipo ou data (DD/MM) —, sem diferença de acento nem de
 * maiúscula ("cliente exemplo", "14/10", "carrossel exemplo"). O status: vários de uma vez;
 * nenhum marcado = todos.
 */
(function (raiz) {
  const ROTULO_TIPO = { capa: 'capa', estatico: 'estático', carrossel: 'carrossel', story: 'story', reels: 'reels', outro: 'outro' };
  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const ddmm = (d) => (d ? `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}` : '');

  function textoDaDemanda(c) {
    return semAcento([c.nome, c.cliente, c.titulo, c.status, ROTULO_TIPO[c.tipo] || c.tipo, ddmm(c.dataPostagem), c.lista].filter(Boolean).join(' '));
  }

  /** As demandas que batem com a busca e com os status marcados (Set ou lista; vazio = todos). */
  function filtrar(lista, { busca = '', status = [] } = {}) {
    const termos = semAcento(busca).split(/\s+/).filter(Boolean);
    const marcados = new Set([...status].map((s) => String(s).toLowerCase()));
    return (lista || []).filter((c) => {
      if (marcados.size && !marcados.has(String(c.status || '').toLowerCase())) return false;
      if (!termos.length) return true;
      const t = textoDaDemanda(c);
      return termos.every((p) => t.includes(p));
    });
  }

  /** Os status presentes, com quantas demandas cada um tem — os botões do filtro. */
  function statusDaLista(lista) {
    const n = new Map();
    for (const c of lista || []) {
      const s = String(c.status || '').toLowerCase() || 'sem status';
      n.set(s, (n.get(s) || 0) + 1);
    }
    return [...n.entries()].map(([status, quantas]) => ({ status, quantas })).sort((a, b) => b.quantas - a.quantas || a.status.localeCompare(b.status));
  }

  /**
   * O critério do lote (Story 9.2a, 20/10/2026), o mesmo para a CLI (`--cliente`, `--ate`, `--tipo`)
   * e para os filtros prontos do painel (9.2b) — antes ele morava só dentro de `demandasAbertas`.
   * `slug` é o cliente casado (a demanda já chega com `slug`), `ate` é AAAA-MM-DD inclusive. Demanda
   * SEM data fica fora de um filtro por data: não dá para dizer que ela vence até lá.
   */
  function filtrarPorLista(lista, { ate = null, slug = null, tipo = null } = {}) {
    return (lista || [])
      .filter((x) => !slug || x.slug === slug)
      .filter((x) => !tipo || x.tipo === tipo)
      .filter((x) => !ate || (!!x.dataPostagem && x.dataPostagem <= ate));
  }

  /**
   * A próxima sexta-feira a partir de `hoje` (AAAA-MM-DD), contando hoje se hoje for sexta — o "até
   * sexta" do painel. O "hoje" vem de quem chama (`tempo.hoje()` no núcleo, que respeita GERADOR_HOJE):
   * `tempo.js` lê `process.env` e não roda na tela. Conta em UTC só para somar dias sem horário de verão.
   */
  function proximaSexta(hoje) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoje || ''))) throw new Error(`data inválida: ${hoje}`);
    const d = new Date(`${hoje}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7));
    return d.toISOString().slice(0, 10);
  }

  const api = { filtrar, statusDaLista, semAcento, filtrarPorLista, proximaSexta };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.filtroDemandas = api;
})(typeof window !== 'undefined' ? window : globalThis);
