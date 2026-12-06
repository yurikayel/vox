/**
 * @file Tabela de ações e formulário do kit de segurança da mesa (MVP-29), ligada ao controlador em
 * `dungeon-controller-actions.js`. Os módulos pesados entram por `import()` só quando a pessoa usa o botão.
 * @module dungeon/dungeon-safety-handlers
 */

const actions = () => import("./dungeon-safety-actions.js");

/**
 * Ações `data-dungeon="safety-*"` do controlador.
 * @type {Record<string, (state: object, el: HTMLElement) => Promise<unknown>>}
 */
export const SAFETY_ACTION_HANDLERS = {
  "safety-xcard": (state) => actions().then((m) => m.safetyXcard(state)),
  "safety-pause": (state) => actions().then((m) => m.safetyPause(state)),
  "safety-mute": (state, el) => actions().then((m) => m.safetyMute(state, el.dataset.routeId)),
  "safety-expel": (state, el) => actions().then((m) => m.safetyExpel(state, el.dataset.routeId)),
  "safety-report": (state) => actions().then((m) => m.safetyReport(state)),
  "safety-admit": (state, el) => actions().then((m) => m.safetyDoor(state, el.dataset.routeId, "admit")),
  "safety-refuse": (state, el) => actions().then((m) => m.safetyDoor(state, el.dataset.routeId, "refuse")),
};

/**
 * Envio do formulário de linhas e véus (`data-dungeon="safety-lines-form"`).
 * @type {Record<string, (state: object, form: HTMLFormElement, ctx: {settle: (p: Promise<unknown>) => unknown}) => unknown>}
 */
export const SAFETY_FORM_DISPATCHERS = {
  "safety-lines-form": (state, form, ctx) => ctx.settle(actions().then((m) => m.safetySaveLines(state, { linhas: form.querySelector("#sv-safety-lines")?.value, veus: form.querySelector("#sv-safety-veils")?.value }))),
};
