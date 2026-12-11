/**
 * @file Ajudante dos testes da tela `#/frase` (SEG-03, SEG-04): monta o DOM falso, abre a tela de verdade
 * (cripto e armazenamento reais) e dirige a revelação das palavras e a conferência.
 */
import { makeEl, installDom, waitFor } from "./cov-t5-dom.mjs";

/**
 * Abre `#/frase`, revela a frase e devolve o que o teste precisa para dirigir a tela.
 *
 * @param {{ freshModule?: boolean }} [opts] `freshModule`: carrega o módulo da tela de novo (simula recarga da página).
 * @returns {Promise<{ screen: object, ids: object, all: object, error: object, doc: object }>} Tela e elementos.
 */
export async function openPhraseWords({ freshModule = false } = {}) {
  const screen = makeEl({ id: "phrase-screen" });
  const form = makeEl();
  const error = makeEl({ hidden: true });
  const ids = {
    "phrase-screen": screen,
    "form-phrase-show": form,
    "phrase-error": error,
    "btn-phrase-print": makeEl(),
    "btn-phrase-written": makeEl(),
    "btn-phrase-back": makeEl(),
    "form-phrase-confirm": makeEl(),
    "btn-phrase-show": makeEl(),
  };
  const all = {};
  const doc = installDom({ ids, all });
  const view = freshModule
    ? await import(`../../client/js/app/screens-phrase-view.js?recarga=${Date.now()}`)
    : await import("../../client/js/app/screens-phrase-view.js");
  await view.showRecoveryPhrase();
  await form.fire("submit");
  await waitFor(() => screen.innerHTML.includes("phrase-words"));
  return { screen, ids, all, error, doc };
}

/**
 * Posições (base 0) pedidas na conferência atual.
 *
 * @param {object} screen Elemento `#phrase-screen`.
 * @returns {number[]} Posições.
 */
export const askedPositions = (screen) => [...screen.innerHTML.matchAll(/data-phrase-pos="(\d+)"/g)].map((m) => Number(m[1]));

/**
 * Preenche a conferência com `valueOf(posição)` e envia o formulário.
 *
 * @param {{ screen: object, ids: object, all: object }} ui Tela aberta por `openPhraseWords`.
 * @param {(pos: number) => string} valueOf Texto digitado em cada posição.
 * @returns {Promise<void>}
 */
export async function submitConfirm({ screen, ids, all }, valueOf) {
  const inputs = askedPositions(screen).map((p) => makeEl({ dataset: { phrasePos: String(p) }, value: valueOf(p) }));
  all["[data-phrase-pos]"] = inputs;
  await ids["form-phrase-confirm"].fire("submit");
}
