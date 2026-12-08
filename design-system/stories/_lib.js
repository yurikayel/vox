/**
 * @file Auxiliares das stories: vitrine de estados, relatório de alvos de toque e par claro/escuro.
 */
import { userEvent } from "storybook/test";
import { ALVO_MINIMO, medirAlvos } from "./_alvos.js";

export { ALVO_MINIMO };

/**
 * Monta uma grade rotulada de estados.
 * @param {Array<[string, string]>} itens Pares [rótulo, HTML].
 * @returns {string} HTML da grade.
 */
export function vitrine(itens) {
  return `<div class="ds-grade">${itens
    .map(([rotulo, html]) => `<div class="ds-celula"><span class="ds-rotulo">${rotulo}</span>${html}</div>`)
    .join("")}</div>`;
}

/**
 * Mede os controles interativos e anexa um relatório ✔/✖ de alvo ≥44 px (a galeria mostra o achado; `npm run alvos` reprova o build).
 * @param {HTMLElement} raiz Elemento com os controles.
 * @returns {{total: number, falhas: number}} Contagem da medição.
 */
export function anexarRelatorioAlvos(raiz) {
  const alvos = medirAlvos(raiz, ALVO_MINIMO);
  const coarse = matchMedia("(pointer: coarse)").matches;
  const linhas = alvos.map(({ nome, largura, altura, ok, ok24 }) => {
    const resultado = ok ? "✔ ≥44" : ok24 && !coarse ? "▲ ≥24 (piso do mouse; 44 em toque)" : "✖ <44";
    return `<tr><td>${nome}</td><td>${largura}×${altura}</td><td class="${ok || (ok24 && !coarse) ? "ds-ok" : "ds-falha"}">${resultado}</td></tr>`;
  });
  const falhas = alvos.filter((a) => !a.ok && (coarse || !a.ok24)).length;
  const rel = document.createElement("section");
  rel.setAttribute("aria-label", "Alvo de toque");
  rel.innerHTML = `<h3 class="ds-titulo">Alvo de toque (mínimo ${ALVO_MINIMO}×${ALVO_MINIMO}px): ${falhas} de ${alvos.length} abaixo</h3>
    <table class="ds-tabela"><thead><tr><th>Controle</th><th>Tamanho</th><th>Resultado</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
  raiz.append(rel);
  return { total: alvos.length, falhas };
}

/**
 * Foca por teclado o primeiro controle (para o `:focus-visible` aparecer).
 * @param {HTMLElement} raiz Elemento com os controles.
 * @param {string} [seletor] Seletor do controle; padrão: primeiro focável.
 * @returns {Promise<void>} Conclui após o foco.
 */
export async function focarPorTeclado(raiz, seletor = "button:not(:disabled), a[href], input, textarea") {
  raiz.ownerDocument.body.focus();
  const alvo = raiz.querySelector(seletor);
  await userEvent.tab();
  if (alvo && raiz.ownerDocument.activeElement !== alvo) alvo.focus({ focusVisible: true });
}

/**
 * Mostra a mesma story nos dois temas, lado a lado, em iframes do próprio Storybook.
 * @param {string} idStory Id da story (ex.: `componentes-botao--padrao`).
 * @returns {string} HTML com os dois iframes.
 */
export function ladoALado(idStory) {
  const url = (tema) => `iframe.html?id=${idStory}&viewMode=story&globals=tema:${tema}`;
  return `<div class="ds-lado"><div><p class="ds-rotulo">claro</p><iframe title="claro" src="${url("claro")}"></iframe></div>
    <div><p class="ds-rotulo">escuro</p><iframe title="escuro" src="${url("escuro")}"></iframe></div></div>`;
}
