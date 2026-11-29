/**
 * @file Erro do formulário "Adicionar ação" da Ficha: aparece logo abaixo dos campos (a aba Habilidades fica mais de mil
 * pixels abaixo do banner de rolagem, onde o erro ia antes e não era visto), os campos inválidos o apontam por
 * `aria-describedby` e `aria-invalid`, e ele sai quando a pessoa digita ou envia a ação certa.
 * @module dungeon/action-form-issue
 */

/** Id do parágrafo de erro, alvo do `aria-describedby` dos campos inválidos. */
export const ACTION_ERROR_ID = "dungeon-action-error";

/** Campo do formulário → id do `<input>`: `label` (nome), `roll` (rolagem) e `damage` (dano opcional). */
export const ACTION_FIELD_IDS = Object.freeze({ label: "dungeon-action-label", roll: "dungeon-action-formula", damage: "dungeon-action-damage" });

/**
 * Digitar em um campo do formulário tira o erro: some da sessão, do parágrafo e dos atributos de todos os campos, sem
 * redesenhar a tela (o texto e o foco ficam onde estão).
 * @param {object} state Estado da sessão.
 * @param {HTMLInputElement|object} input Campo em que a pessoa digitou.
 * @returns {void}
 */
export function clearActionFormIssue(state, input) {
  if (!state.actionFormIssue) return;
  state.actionFormIssue = null;
  const form = input.closest?.("form");
  for (const id of Object.values(ACTION_FIELD_IDS)) {
    const field = form?.querySelector?.(`#${id}`);
    field?.removeAttribute?.("aria-invalid");
    field?.removeAttribute?.("aria-describedby");
  }
  form?.querySelector?.(`#${ACTION_ERROR_ID}`)?.remove?.();
}
