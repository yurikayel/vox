/**
 * @file "Lido até" das conversas de DM, por conta: cada conta do aparelho tem o seu mapa (par → hora), para abrir uma
 * conversa numa conta não marcá-la como lida na outra. Reexportado por `dm-messenger.js`, que é por onde o resto do app o lê.
 * @module dm-read-state
 */

import { isSafeKey, withEntry } from "./shared/safe-key.js";
import { activeDmOwner, deviceAccountIds } from "./dm-owner.js";

/** Chave em `localStorage` (só neste aparelho). Sozinha, é o mapa antigo, do aparelho; com `:<conta>` é o da conta. @type {string} */
export const DM_READ_STORAGE_KEY = "vox-dm-read-ts-v1";

/**
 * Lê um JSON do `localStorage`; devolve o valor padrão se faltar ou falhar.
 * @param {string} key Chave
 * @param {*} fallback Valor padrão
 * @returns {*} Valor lido ou o padrão.
 */
function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Chave do "lido até" da conta ativa: cada conta do aparelho lê o seu, para abrir uma conversa numa conta não marcar como
 * lida a de outra. Sem conta ativa vale a chave antiga, do aparelho.
 * @returns {string} Chave no `localStorage`.
 */
function readStorageKey() {
  const me = activeDmOwner();
  return me ? `${DM_READ_STORAGE_KEY}:${me}` : DM_READ_STORAGE_KEY;
}

/**
 * "Lido até" por conversa da conta ativa (par → hora). A conta que ainda não tem o seu herda o mapa antigo, do aparelho, só se
 * é a única conta dele: com duas ou mais não há como saber de quem era, e o mapa antigo não passa de uma conta para outra.
 * @returns {Object<string, number>} Horário de leitura por par.
 */
export function readDmReadMap() {
  const own = readJsonStorage(readStorageKey(), null);
  if (own) return own;
  return deviceAccountIds().length <= 1 ? readJsonStorage(DM_READ_STORAGE_KEY, {}) : {};
}

/** Obtém LastReadTs.
 * @param {*} [peerAddress] Parâmetro `peerAddress`.
 * @returns {*} Resultado da operação.
 */
export function getLastReadTs(peerAddress) {
  if (!peerAddress) return 0;
  return Number(readDmReadMap()[peerAddress]) || 0;
}

/** Operação `markThreadRead` do módulo.
 * @param {*} [peerAddress] Parâmetro `peerAddress`.
 * @param {*} [ts] Parâmetro `ts`.
 */
export function markThreadRead(peerAddress, ts = Date.now()) {
  if (!isSafeKey(peerAddress)) return;
  const prev = readDmReadMap();
  const map = withEntry(prev, peerAddress, Math.max(Number(prev[peerAddress]) || 0, Number(ts) || Date.now()));
  try {
    localStorage.setItem(readStorageKey(), JSON.stringify(map));
  } catch {}
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("vox:dm-changed"));
    }
  } catch {}
}
