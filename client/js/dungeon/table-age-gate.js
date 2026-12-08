/**
 * @file Gate de faixa na mesa: escrita, convite e entrada na mesa respeitam a faixa do aparelho, com falha fechada.
 * Registro ausente (com menores ligados), corrompido, fora do enum, expirado, revogado ou de outra conta = bloqueio.
 * Com menores desligados e sem registro vale o G1 (nada é restringido); a barreira é o pacto.
 */
import { ageRestrictions } from "../age-gate.js";
import { getCachedRouteIdSync } from "../identity/index.js";

/** Ações da mesa que só leem ou mudam a vista local (zoom, seleção, exportar). Fora desta lista: bloqueada. @type {ReadonlySet<string>} */
export const READ_ONLY_ACTIONS = new Set([
  "canvas-zoom-in", "canvas-zoom-out", "canvas-reset", "canvas-fit", "select-token", "select-tool", "select-floor",
  "diorama-mode", "toggle-viewer-role", "notice-close", "chip", "roll-mode", "open-campaign", "export-voxchar",
  "export-voxrpg", "export-chronicle-md", "export-voxrpg-enc", "arm-delete-campaign", "cancel-delete-campaign",
  "dismiss-first-table", "level-up-cancel", "wizard-cancel", "arm-claim-campaign", "cancel-claim-campaign",
]);

/** Segurança e denúncia da mesa, e apagar a própria campanha local: nunca dependem de vínculo (quem mais precisa pode estar sem ele). @type {ReadonlySet<string>} */
export const ALWAYS_ALLOWED_ACTIONS = new Set(["safety-xcard", "safety-pause", "safety-mute", "safety-expel", "safety-report", "safety-admit", "safety-refuse", "confirm-delete-campaign"]);

/**
 * Operações do kit de segurança que não passam pelo bloqueio de escrita: quem mais precisa delas pode estar sem vínculo.
 * Nenhuma carrega texto livre. `SAFETY_LINES_SET` fica de fora de propósito: é texto que vai a toda a mesa e viraria um canal de escrita.
 * @type {ReadonlySet<string>}
 */
export const ALWAYS_ALLOWED_OPS = new Set(["SAFETY_XCARD", "SAFETY_PAUSE_SET", "SAFETY_MUTE_SET", "SAFETY_EXPEL"]);

const MESSAGES = Object.freeze({
  expirado: "O vínculo com seu responsável venceu. Você pode ler a mesa, mas não escrever. Peça um novo em Conta.",
  revogado: "O vínculo com seu responsável foi encerrado. Você pode ler a mesa, mas não escrever.",
  default: "Para escrever, convidar ou entrar numa mesa, você precisa de um responsável vinculado. Você pode ler a mesa.",
});

/**
 * Motivo do bloqueio de escrita na mesa, ou `null` se a escrita está liberada.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean, routeId?: string}} [opts] Armazenamento, instante, chave de ligação e conta local.
 * @returns {{state: string, message: string}|null}
 */
export function tableWriteBlock(opts = {}) {
  const r = ageRestrictions({ routeId: getCachedRouteIdSync() ?? "", ...opts });
  return r.canWrite ? null : { state: r.state, message: MESSAGES[r.state] || MESSAGES.default };
}

/**
 * Diz se uma ação de clique da mesa é permitida: leitura sempre; o resto só com escrita liberada.
 * @param {string} action Valor de `data-dungeon`.
 * @param {object} [opts] Opções de `tableWriteBlock`.
 * @returns {boolean}
 */
export function isTableActionAllowed(action, opts = {}) {
  return READ_ONLY_ACTIONS.has(action) || ALWAYS_ALLOWED_ACTIONS.has(action) || tableWriteBlock(opts) === null;
}

/**
 * Envolve os handlers de clique da mesa: com a escrita bloqueada, só os de leitura rodam; os demais viram um aviso.
 * @param {Record<string, Function>} handlers Mapa `data-dungeon` -> handler `(state, el, container, opts)`.
 * @returns {Record<string, Function>}
 */
export function gateTableHandlers(handlers) {
  return Object.fromEntries(Object.entries(handlers).map(([name, fn]) => [name, (state, ...rest) => refuseIfBlocked(state, name) ? undefined : fn(state, ...rest)]));
}

/**
 * Recusa a ação se a escrita está bloqueada: grava o aviso no estado da mesa.
 * @param {object} state Estado da sessão.
 * @param {string} action Valor de `data-dungeon`; vazio para formulário.
 * @param {object} [opts] Opções de `tableWriteBlock`.
 * @returns {boolean} `true` se foi recusada.
 */
export function refuseIfBlocked(state, action, opts = {}) {
  const block = action && isTableActionAllowed(action, opts) ? null : tableWriteBlock(opts);
  if (!block) return false;
  state.campaignNotice = block.message;
  state.noticeError = true;
  return true;
}

/**
 * Lança se a escrita na mesa está bloqueada para este aparelho.
 * @param {object} [opts] Opções de `tableWriteBlock`.
 * @returns {void}
 */
export function assertTableWrite(opts = {}) {
  const block = tableWriteBlock(opts);
  if (block) throw Object.assign(new Error(block.message), { code: "age_blocked", state: block.state });
}
