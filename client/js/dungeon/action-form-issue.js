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

/**
 * Depois de redesenhar a Ficha, traz o erro novo do formulário para a área visível: com o botão "Adicionar ação" perto
 * do fim da tela o erro (sob o botão) cairia abaixo do limite, ou atrás da faixa de conta. `block: "nearest"` não mexe
 * em nada se o erro já está à vista, e o foco não muda. Só o erro ainda não mostrado rola; redesenhos seguintes, não.
 * @param {{querySelector?: Function}} container Raiz da tela, já redesenhada.
 * @param {{actionFormIssue?: {shown?: boolean}|null}} state Estado da sessão.
 * @returns {void}
 */
export function revealActionFormIssue(container, state) {
  const issue = state?.actionFormIssue;
  if (!issue || issue.shown) return;
  const el = container?.querySelector?.(`#${ACTION_ERROR_ID}`);
  if (!el) return;
  issue.shown = true;
  el.scrollIntoView?.({ block: "nearest" });
}
