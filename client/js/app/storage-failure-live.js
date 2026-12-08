/**
 * @file Avisa a pessoa quando o aparelho não consegue guardar um post ou uma mensagem (espaço cheio, banco bloqueado),
 * em vez de deixar a tela agir como se tivesse gravado.
 */

import { STORAGE_FAILED_EVENT } from "../cache-node-db.js";
import * as share from "../share.js";

let bound = false;

/**
 * Liga o aviso de falha de gravação local (uma vez só).
 * @returns {void}
 */
export function wireStorageFailureNotice() {
  if (bound || typeof window?.addEventListener !== "function") return;
  bound = true;
  window.addEventListener(STORAGE_FAILED_EVENT, (e) => {
    const what = e.detail?.kind === "dm" ? "A mensagem" : "O post";
    share.showToast(`${what} não foi guardado neste aparelho. Libere espaço e tente de novo.`, "error");
  });
}
