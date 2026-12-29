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

export { executeFrameAction, handleFrameActionClick } from "./init-frame-actions.js";
export { openPostEditModal, handleDeletePost } from "./init-post-mutation.js";
export { initSocialInteractions } from "./init-social-actions.js";
// Estático de propósito: o ouvinte precisa estar ligado antes da primeira mensagem direta chegar.
export { initDmListeners } from "./screens-dm.js";
