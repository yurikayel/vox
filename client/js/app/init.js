/** @file App initialization, social interactions, and gossip routing facade. */
import { STORAGE_FAILED_EVENT } from "../cache-node-db.js";
import * as share from "../share.js";
import { wireTabSyncAtBoot, bindGossipSubscriptions } from "./init-network-sync.js";

let storageNoticeBound = false;

/**
 * Avisa a pessoa quando o aparelho não consegue guardar um post ou uma mensagem (espaço cheio, banco bloqueado),
 * em vez de deixar a tela agir como se tivesse gravado. Liga uma vez só.
 * @returns {void}
 */
function wireStorageFailureNotice() {
  if (storageNoticeBound || typeof window?.addEventListener !== "function") return;
  storageNoticeBound = true;
  window.addEventListener(STORAGE_FAILED_EVENT, (e) => {
    const what = e.detail?.kind === "dm" ? "A mensagem" : "O post";
    share.showToast(`${what} não foi guardado neste aparelho. Libere espaço e tente de novo.`, "error");
  });
}

/**
 * Registra listeners de gossip, signaling e recompensa de voxel local (boot social).
 *
 * @returns {void}
 */
export function initGossipListeners() {
  wireTabSyncAtBoot();
  void import("./dm-badge-live.js").then((m) => m.wireDmBadgeLive()).catch(() => {});
  wireStorageFailureNotice();
  void import("./sidebar-circles-live.js").then((m) => m.wireSidebarCirclesLive()).catch(() => {});
  bindGossipSubscriptions();
}

/**
 * Carrega sob demanda e executa uma ação de botão de Open Frame no post.
 *
 * @param {object} frame Metadados do frame no post.
 * @param {string} postId Id do post.
 * @param {number} index Índice do botão.
 * @param {string} label Rótulo do botão.
 * @returns {Promise<void>}
 */
export async function executeFrameAction(frame, postId, index, label) {
  return (await import("./init-frame-actions.js")).executeFrameAction(frame, postId, index, label);
}

/**
 * Carrega sob demanda o handler de clique em botão de Open Frame.
 *
 * @param {HTMLElement} btn Botão com datasets do frame.
 * @returns {Promise<void>}
 */
export async function handleFrameActionClick(btn) {
  return (await import("./init-frame-actions.js")).handleFrameActionClick(btn);
}

/**
 * Carrega sob demanda o modal de edição de post local do autor.
 *
 * @param {string} postId Id do post.
 * @returns {Promise<void>}
 */
export async function openPostEditModal(postId) {
  return (await import("./init-post-mutation.js")).openPostEditModal(postId);
}

/**
 * Carrega sob demanda a remoção de post local do autor.
 *
 * @param {string} postId Id do post.
 * @returns {Promise<void>}
 */
export async function handleDeletePost(postId) {
  return (await import("./init-post-mutation.js")).handleDeletePost(postId);
}

export { initSocialInteractions } from "./init-social-actions.js";
// Estático de propósito: o ouvinte precisa estar ligado antes da primeira mensagem direta chegar.
export { initDmListeners } from "./screens-dm.js";
