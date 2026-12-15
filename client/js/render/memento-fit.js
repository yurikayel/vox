/**
 * @file Encaixe da citação do post memento (spec do post memento, "Regras de texto"): a letra começa em 26 px e desce
 * até a citação caber no espaço livre do cartão quadrado, com piso de 15 px, sem reticências. É uma busca binária pelo
 * maior tamanho inteiro que cabe, refeita quando o cartão muda de largura (`ResizeObserver`).
 *
 * Carrega por `import()` depois do primeiro desenho da Praça e do perfil memento, para não pesar no boot a frio. Sem
 * este módulo (offline antes de entrar no precache, ou no 3G até o `import()` chegar), o cartão fica sem a marca
 * `data-fit`: a citação usa o tamanho do CSS e o cartão cresce em vez de cortar (`overflow: clip` em `.sv-memento`
 * não faz dele um contêiner de rolagem, então o `aspect-ratio` vira só a altura mínima).
 * @module render/memento-fit
 */

/** Altura da linha da citação, em múltiplos da letra (a mesma de `.sv-memento-texto` em `sv-agora.css`). */
const ALTURA_DA_LINHA = 1.4;

/**
 * Aplica à citação o maior tamanho de letra, entre `min` e `max`, em que o miolo do cartão não transborda. Marca o
 * cartão com `data-fit`, que deixa o cartão quadrado. Se nada cabe, fica no piso e tira a marca: o cartão cresce em
 * vez de cortar a citação (a que não cabe com 15 px no menor cartão não entra no acervo, ver `tests/memento-fit.test.js`).
 *
 * @param {HTMLElement} el O `.sv-memento-texto`.
 * @param {object} [options={}] Limites.
 * @param {number} [options.max=26] Tamanho inicial, em px.
 * @param {number} [options.min=15] Piso, em px.
 * @returns {number} Tamanho aplicado, em px; 0 se `el` não está num cartão.
 */
export function encaixarCitacao(el, { max = 26, min = 15 } = {}) {
  const meio = el.closest(".sv-memento-meio");
  if (!meio) return 0;
  const card = meio.closest(".sv-memento");
  card?.setAttribute("data-fit", "");
  let [lo, hi, melhor] = [min, max, min];
  while (lo <= hi) {
    const px = Math.floor((lo + hi) / 2);
    el.style.fontSize = `${px}px`;
    if (meio.scrollHeight <= meio.clientHeight) [melhor, lo] = [px, px + 1];
    else hi = px - 1;
  }
  el.style.fontSize = `${melhor}px`;
  if (meio.scrollHeight > meio.clientHeight) card?.removeAttribute("data-fit");
  return melhor;
}

/**
 * Encaixa toda citação de memento dentro de `raiz` e refaz o encaixe de um cartão quando a largura dele muda.
 *
 * @param {ParentNode} raiz Onde procurar os `.sv-memento-texto`.
 * @returns {() => void} Desliga o observador.
 */
export function observarMementos(raiz) {
  const textos = [...raiz.querySelectorAll(".sv-memento-texto")];
  textos.forEach((el) => encaixarCitacao(el));
  if (typeof globalThis.ResizeObserver !== "function") return () => {};
  const ro = new globalThis.ResizeObserver((entradas) => {
    for (const { target } of entradas) {
      const el = target.isConnected && target.querySelector(".sv-memento-texto");
      if (el) encaixarCitacao(el);
      else ro.unobserve?.(target);
    }
  });
  for (const el of textos) {
    const card = el.closest(".sv-memento");
    if (card) ro.observe(card);
  }
  return () => ro.disconnect();
}

/**
 * Versão pura do encaixe, para a guarda do acervo: quebra a citação por palavra (o espaço que não quebra une as
 * palavras, como no navegador) e diz se as linhas cabem na altura com a letra de `min` px.
 *
 * @param {string} texto Citação já com as últimas palavras presas.
 * @param {number} largura Largura útil, em px.
 * @param {(px: number) => number} medir Largura média de um caractere com a letra de `px`, em px.
 * @param {number} altura Altura útil, em px.
 * @param {number} [min=15] Tamanho da letra, em px.
 * @returns {boolean}
 */
export function cabeEm(texto, largura, medir, altura, min = 15) {
  const porLinha = Math.floor(largura / medir(min));
  let linhas = 1;
  let usado = 0;
  for (const palavra of texto.split(" ")) {
    const n = palavra.length;
    if (usado && usado + 1 + n > porLinha) [linhas, usado] = [linhas + 1, n];
    else usado += (usado ? 1 : 0) + n;
  }
  return linhas * min * ALTURA_DA_LINHA <= altura;
}
