/**
 * Trava da aba de jogador da Mesa (Web Locks). Fica num arquivo próprio, fora de `lead-tab.js`: uma página da versão
 * anterior ainda aberta já tem aquele módulo na memória, sem estas funções, e a Mesa da versão nova não abriria nela.
 * @module shared/mesa-tab-lock
 */

/** Travas de aba de jogador que esta página já segura, por gerenciador de travas. */
const heldMesaTabLocks = new WeakMap();

/**
 * Pega a trava da aba de jogador (`vox-vtt-jogador-<id>`, Web Locks, sem esperar) e a segura enquanto a página viver:
 * outra aba vê que o id está em uso e não o retoma. O boot (`app/storage-durability-flow.js`) e a Mesa usam a mesma função e o
 * mesmo registro: a aba recarregada fora da Mesa já segura a trava.
 * @param {object|null|undefined} locks Gerenciador de travas (`navigator.locks`).
 * @param {string} tabId Id da aba como jogador.
 * @returns {Promise<boolean>} Verdadeiro quando esta página segura a trava (pega agora ou antes).
 */
export function claimMesaTabLock(locks, tabId) {
  if (!tabId || typeof locks?.request !== "function") return Promise.resolve(false);
  const mine = heldMesaTabLocks.get(locks) || new Set();
  heldMesaTabLocks.set(locks, mine);
  if (mine.has(tabId)) return Promise.resolve(true);
  return new Promise((resolve) => {
    Promise.resolve(locks.request(`vox-vtt-jogador-${tabId}`, { ifAvailable: true }, (lock) => {
      if (lock) mine.add(tabId);
      resolve(Boolean(lock));
      return lock ? new Promise(() => {}) : undefined;
    })).catch(() => resolve(false));
  });
}

/**
 * Diz se esta página já segura a trava da aba de jogador `tabId`.
 * @param {object|null|undefined} locks Gerenciador de travas.
 * @param {string} tabId Id da aba como jogador.
 * @returns {boolean} Verdadeiro quando a trava é desta página.
 */
export function holdsMesaTabLock(locks, tabId) {
  return Boolean(locks && heldMesaTabLocks.get(locks)?.has(tabId));
}
