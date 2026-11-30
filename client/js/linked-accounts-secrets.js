/** @file Segredos das contas vinculadas (App Password, webhook): em memória e, se houver chave do aparelho, cifrados. */

import { openSealed, sealJsonStrict } from "./identity/keys.js";
import { activeRouteId, readScoped, removeScoped, scopedKey } from "./linked-accounts-scope.js";

const SECRETS_KEY = "vox-linked-secrets";
const SECRET_FIELDS = ["appPassword", "webhook"];
const PUBLIC_FIELDS = ["handle", "enabled", "verified", "via", "did", "accountId", "displayName", "linkedAt", "updatedAt"];
/** Segredos em memória, um mapa por conta: trocar de conta não mostra à B o App Password da A. */
const memories = new Map();

/** O mapa da conta ativa. */
function memory() {
  const id = activeRouteId();
  if (!memories.has(id)) memories.set(id, new Map());
  return memories.get(id);
}

/**
 * Metadados de um vínculo, por lista branca: nunca carrega App Password, webhook nem campo desconhecido.
 * @param {object} acc Vínculo.
 * @returns {object} Só os campos públicos.
 */
export function publicFields(acc) {
  const pub = {};
  for (const f of PUBLIC_FIELDS) if (acc?.[f] !== undefined) pub[f] = acc[f];
  return pub;
}

/**
 * Campos secretos de um vínculo.
 * @param {object} acc Vínculo.
 * @returns {{appPassword?: string, webhook?: string}} Segredos presentes.
 */
export function secretFields(acc) {
  const secrets = {};
  for (const f of SECRET_FIELDS) if (acc?.[f]) secrets[f] = String(acc[f]);
  return secrets;
}

/**
 * Guarda os segredos de uma rede em memória (vazio apaga) e tenta persisti-los cifrados.
 * @param {string} netId Rede.
 * @param {{appPassword?: string, webhook?: string}} secrets Segredos.
 */
export function rememberSecrets(netId, secrets) {
  if (Object.keys(secrets).length) memory().set(netId, secrets);
  else memory().delete(netId);
  void persistSecrets();
}

/**
 * Segredos de uma rede guardados em memória.
 * @param {string} netId Rede.
 * @returns {{appPassword?: string, webhook?: string}} Segredos, ou vazio.
 */
export function recallSecrets(netId) {
  return memory().get(netId) || {};
}

/**
 * Cifra com a chave do aparelho; sem chave, nada vai para o armazenamento. A chave de destino é fixada antes do `await`:
 * se a conta ativa mudar enquanto cifra, os segredos continuam indo para a conta que os guardou.
 */
async function persistSecrets() {
  const key = scopedKey(SECRETS_KEY);
  const snapshot = Object.fromEntries(memory());
  try {
    const sealed = await sealJsonStrict(snapshot);
    localStorage.setItem(key, JSON.stringify(sealed));
  } catch {
    try { localStorage.removeItem(key); } catch {}
  }
}

/**
 * Reabre os segredos cifrados neste aparelho para a memória (sem sobrescrever o que já está nela).
 * @returns {Promise<void>}
 */
export async function hydrateLinkedSecrets() {
  try {
    const mem = memory();
    const raw = readScoped(SECRETS_KEY);
    if (!raw) return;
    const opened = await openSealed(JSON.parse(raw));
    for (const [netId, s] of Object.entries(opened || {})) if (!mem.has(netId)) mem.set(netId, s);
  } catch {}
}

/**
 * Esquece os segredos da conta ativa (memória e armazenamento).
 */
export function clearLinkedSecrets() {
  memory().clear();
  try { removeScoped(SECRETS_KEY); } catch {}
}
