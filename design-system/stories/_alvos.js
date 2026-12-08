/**
 * @file Medição de alvos de toque, sem dependência de Storybook: a story mostra o relatório e `scripts/alvos.mjs`
 * (que injeta esta função como texto no navegador) reprova o build. Por isso a função não pode usar nada de fora dela.
 */

/** Menor alvo de toque aceito pelo projeto, em px. */
export const ALVO_MINIMO = 44;

/**
 * Mede os controles interativos visíveis de uma raiz. Campo de marcar ou botão-chave invisível (`opacity: 0`) vale pela
 * área do rótulo que o contém ou aponta para ele, que é onde a pessoa toca.
 * @param {ParentNode} raiz Elemento ou documento com os controles.
 * @param {number} [minimo] Menor lado aceito, em px.
 * @returns {Array<{nome: string, largura: number, altura: number, ok: boolean, ok24: boolean}>} Uma linha por controle (`ok24`: passa no piso de 24 px do mouse).
 */
export function medirAlvos(raiz, minimo = 44) {
  const seletor = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]";
  return [...raiz.querySelectorAll(seletor)]
    .filter((el) => !el.closest("[hidden], .sr-only") && el.getClientRects().length > 0)
    .map((el) => {
      const rotulo = el.labels?.[0] ?? el.closest("label");
      const invisivel = getComputedStyle(el).opacity === "0" || ["checkbox", "radio"].includes(el.type);
      const caixa = (invisivel && rotulo ? rotulo : el).getBoundingClientRect();
      const nome = (el.textContent || el.getAttribute("aria-label") || el.id || el.tagName).trim().slice(0, 28);
      const largura = Math.round(caixa.width);
      const altura = Math.round(caixa.height);
      return { nome, largura, altura, ok: largura >= minimo && altura >= minimo, ok24: largura >= 24 && altura >= 24 };
    });
}
