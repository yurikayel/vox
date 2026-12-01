/** @file Segredos das contas vinculadas (App Password, webhook): em memória e, se houver chave do aparelho, cifrados. */

import { openSealed, sealJsonStrict } from "./identity/keys.js";
import { activeAccountId, readScopedItem, removeScopedItem, writeScopedItem } from "./linked-accounts-scope.js";

const SECRETS_KEY = "vox-linked-secrets";
const SECRET_FIELDS = ["appPassword", "webhook"];
const PUBLIC_FIELDS = ["handle", "enabled", "verified", "via", "did", "accountId", "displayName", "linkedAt", "updatedAt"];
/** Segredos em memória, por conta: a conta B não lê os da A, mesmo no mesmo aparelho. @type {Map<string, Map<string, object>>} */
const memories = new Map();

/**
 * Segredos em memória da conta ativa (rede → segredos).
 * @returns {Map<string, object>} Mapa da conta ativa.
 */
function memory() {
  const me = activeAccountId();
  if (!memories.has(me)) memories.set(me, new Map());
  return memories.get(me);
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

/** Cifra com a chave do aparelho; sem chave, nada vai para o armazenamento. */
async function persistSecrets() {
  const me = activeAccountId();
  try {
    const sealed = await sealJsonStrict(Object.fromEntries(memory()));
    if (activeAccountId() !== me) return; // trocou de conta durante a cifra: não grava os segredos de uma na chave da outra
    writeScopedItem(SECRETS_KEY, JSON.stringify(sealed));
  } catch {
    try { if (activeAccountId() === me) removeScopedItem(SECRETS_KEY); } catch {}
  }
}

/**
 * Reabre os segredos cifrados neste aparelho para a memória (sem sobrescrever o que já está nela).
 * @returns {Promise<void>}
 */
export async function hydrateLinkedSecrets() {
  try {
    const raw = readScopedItem(SECRETS_KEY);
    if (!raw) return;
    const mem = memory();
    const opened = await openSealed(JSON.parse(raw));
    for (const [netId, s] of Object.entries(opened || {})) if (!mem.has(netId)) mem.set(netId, s);
  } catch {}
}

/**
 * Esquece os segredos de todas as contas na memória e o armazenamento da conta ativa.
 */
export function clearLinkedSecrets() {
  memories.clear();
  try { removeScopedItem(SECRETS_KEY); } catch {}
}
