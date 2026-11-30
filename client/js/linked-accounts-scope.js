/**
 * @file Dono das contas vinculadas, da replicação automática, do webhook geral e dos segredos (F108-2): cada conta do aparelho
 * tem as suas, guardadas em `<chave>:<routeId>`. Antes eram 4 chaves do aparelho, e a conta B publicava nas redes (e no
 * webhook) da conta A. As chaves antigas migram para a conta ativa quando o cofre tem uma conta só; com duas ou mais ficam
 * guardadas e ocultas (nenhum leitor as lê), sem apagar e sem dar a uma conta que talvez não seja a dona.
 * @module linked-accounts-scope
 */
import * as localAccount from "./identity/index.js";

/** As quatro chaves que eram do aparelho e agora são da conta. */
export const LINKED_BASE_KEYS = Object.freeze(["vox-linked-accounts-v1", "vox-auto-replicate-enabled", "vox-replication-webhook", "vox-linked-secrets"]);

/**
 * Conta ativa, sem esperar nada.
 * @returns {string} `vx_…`, ou vazio quando ainda não há conta.
 */
export function activeRouteId() {
  return localAccount.getCachedRouteIdSync() || "";
}

/**
 * Chave de armazenamento da conta ativa para uma chave-base. Sem conta (primeiro acesso), vale a chave-base, como antes.
 * @param {string} base Chave-base (uma de `LINKED_BASE_KEYS`).
 * @returns {string} `<base>:<routeId>` ou `<base>`.
 */
export function scopedKey(base) {
  const id = activeRouteId();
  return id ? `${base}:${id}` : base;
}

/**
 * Traz a chave antiga do aparelho para a conta ativa, uma vez: só quando a conta ainda não tem a dela e o cofre guarda
 * exatamente uma conta. Com duas ou mais, a chave antiga fica onde está, intacta e sem leitor (oculta), até uma decisão
 * explícita de quem é a dona. A cópia é conferida antes de a antiga sair.
 * @param {string} base Chave-base.
 * @returns {void}
 */
export function adoptLegacyKey(base) {
  const id = activeRouteId();
  if (!id || typeof localStorage === "undefined") return;
  try {
    const target = `${base}:${id}`;
    const legacy = localStorage.getItem(base);
    if (legacy === null || localStorage.getItem(target) !== null) return;
    if (localAccount.listVaultAccountsSync().length !== 1) return;
    localStorage.setItem(target, legacy);
    if (localStorage.getItem(target) === legacy) localStorage.removeItem(base);
  } catch {
    // armazenamento bloqueado ou cheio: a chave antiga fica, e nada se perde
  }
}

/**
 * Lê o valor da chave da conta ativa (já migrando a antiga quando for o caso).
 * @param {string} base Chave-base.
 * @returns {string|null} Texto guardado, ou `null`.
 */
export function readScoped(base) {
  adoptLegacyKey(base);
  return localStorage.getItem(scopedKey(base));
}

/**
 * Grava o valor na chave da conta ativa.
 * @param {string} base Chave-base.
 * @param {string} value Texto a guardar.
 * @returns {void}
 */
export function writeScoped(base, value) {
  localStorage.setItem(scopedKey(base), value);
}

/**
 * Apaga a chave da conta ativa (a antiga do aparelho nunca é apagada por aqui).
 * @param {string} base Chave-base.
 * @returns {void}
 */
export function removeScoped(base) {
  localStorage.removeItem(scopedKey(base));
}
