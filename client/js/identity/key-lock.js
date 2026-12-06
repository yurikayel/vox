/**
 * @file PM-93 etapa 2 — trava das chaves depois do backup com a Senha Soberana.
 *
 * Antes do primeiro backup, a chave privada fica cifrada pela chave do aparelho (`keystore.js`). Depois dele:
 * - assinatura (ECDSA) e DM (ECDH) usam `CryptoKey` **não exportável**, guardada no IndexedDB;
 * - no `localStorage` fica só uma referência travada (`{ locked, kid }`) no lugar da chave;
 * - a única cópia exportável é a cifrada pela senha (`vox-locked-keys-v1`, formato do cofre v2), aberta só para
 *   fazer outro backup.
 *
 * Ordem segura: chave gravada e testada no IndexedDB, depois a cópia por senha, e só então quem chama troca a
 * chave pela referência. Qualquer falha antes disso deixa tudo como estava.
 */

import {
  KeyLockedError, KeystoreUnavailableError, LOCKED_TAG, isLocked, loadKey, openSealed, ownRecord, readStoredRecord, removeKey,
  removeKeysWithPrefix, storeKey, writeStoredJson,
} from "./keystore.js";
import { decryptVaultRecord, encryptVaultV2 } from "../vault/envelope.js";

const LOCKED_COPIES = "vox-locked-keys-v1";
/** Mesmo mínimo do cofre (`VAULT_PASSPHRASE_MIN`): senha curta não trava nada. */
export const LOCK_MIN_PASSPHRASE = 12;

const ECDSA = { name: "ECDSA", namedCurve: "P-256" };
const ECDH = { name: "ECDH", namedCurve: "P-256" };
const sessionKeys = new Map();

/**
 * Identificador da chave de assinatura no cofre de chaves.
 *
 * @param {string} routeId
 * @returns {string}
 */
const signKid = (routeId) => `sign:${routeId}`;
/**
 * Identificador da chave de DM no cofre de chaves.
 *
 * @param {string} routeId
 * @returns {string}
 */
const dmKid = (routeId) => `dm:${routeId}`;
/**
 * Referência no armazenamento que aponta para uma chave travada.
 *
 * @param {string} kid
 * @returns {object}
 */
const lockedRef = (kid) => ({ locked: LOCKED_TAG, kid });

/** Mapa `routeId → cópia`; o que estiver guardado e não for mapa conta como vazio. */
function readCopies() {
  return readStoredRecord(LOCKED_COPIES);
}

/** @returns {boolean} se gravou (cota cheia não lança: quem chama não pode dar a cópia por feita) */
function writeCopies(map) {
  return writeStoredJson(LOCKED_COPIES, map);
}

/**
 * Obtém a `CryptoKey` de um segredo selado ou travado (em sessão ou no cofre de chaves).
 *
 * @param {object} atRest
 * @param {object} algo
 * @param {string[]} usages
 * @returns {Promise<CryptoKey>}
 */
async function keyFor(atRest, algo, usages) {
  if (!isLocked(atRest)) return crypto.subtle.importKey("jwk", await openSealed(atRest), algo, false, usages);
  if (!sessionKeys.has(atRest.kid)) {
    const key = await loadKey(atRest.kid).catch(() => null);
    if (!key) throw new KeystoreUnavailableError();
    sessionKeys.set(atRest.kid, key);
  }
  return sessionKeys.get(atRest.kid);
}

/**
 * Chave de assinatura para uso, a partir do que está guardado (cifrado, em claro ou travado).
 * @param {object} atRest JWK privado guardado, envelope do aparelho ou referência travada
 * @returns {Promise<CryptoKey>}
 */
export function signingKey(atRest) {
  return keyFor(atRest, ECDSA, ["sign"]);
}

/**
 * Chave privada de DM para uso, a partir do que está guardado.
 * @param {object} atRest JWK privado guardado, envelope do aparelho ou referência travada
 * @returns {Promise<CryptoKey>}
 */
export function dmPrivateKey(atRest) {
  return keyFor(atRest, ECDH, ["deriveKey"]);
}

/**
 * Confere que a chave assina um desafio verificável pela chave pública.
 *
 * @param {CryptoKey} key
 * @param {JsonWebKey} publicJwk
 * @returns {Promise<boolean>}
 */
async function signsForPublicKey(key, publicJwk) {
  const nonce = crypto.getRandomValues(new Uint8Array(32));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, nonce);
  const pub = await crypto.subtle.importKey("jwk", publicJwk, ECDSA, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig, nonce);
}

/**
 * Guarda a chave de assinatura travada se ela corresponde à pública; devolve o id ou `null`.
 *
 * @param {string} routeId
 * @param {JsonWebKey} publicJwk
 * @param {JsonWebKey} privateJwk
 * @returns {Promise<string|null>}
 */
async function storeSigningKey(routeId, publicJwk, privateJwk) {
  const key = await crypto.subtle.importKey("jwk", privateJwk, ECDSA, false, ["sign"]);
  const stored = await storeKey(signKid(routeId), key);
  return stored && (await signsForPublicKey(stored, publicJwk)) ? signKid(routeId) : null;
}

/**
 * Guarda a chave de DM travada; devolve o id ou `null`.
 *
 * @param {string} routeId
 * @param {object} dmKeypair
 * @returns {Promise<string|null>}
 */
async function storeDmKey(routeId, dmKeypair) {
  if (!dmKeypair?.privateJwk) return null;
  const key = await crypto.subtle.importKey("jwk", dmKeypair.privateJwk, ECDH, false, ["deriveKey"]);
  return (await storeKey(dmKid(routeId), key)) ? dmKid(routeId) : null;
}

/**
 * Trava as chaves de uma conta. Recebe as chaves abertas (e a semente, se houver: ADR-032) e a Senha Soberana;
 * devolve as referências que substituem as chaves guardadas, ou null se este aparelho não consegue travar
 * (inclusive sem espaço para gravar a cópia por senha: nada é trocado, e a cópia anterior segue valendo).
 * @param {{ routeId: string, publicJwk: object, privateJwk: object, dmKeypair?: object, seed?: string|null }} account chaves abertas da conta
 * @param {string} passphrase Senha Soberana (mínimo `LOCK_MIN_PASSPHRASE`)
 * @returns {Promise<{ privateJwk: object, dmPrivateJwk: object|null }|null>}
 */
export async function lockKeys({ routeId, publicJwk, privateJwk, dmKeypair, seed = null }, passphrase) {
  const secret = String(passphrase || "").trim();
  if (!routeId || !privateJwk || secret.length < LOCK_MIN_PASSPHRASE) return null;
  const signId = await storeSigningKey(routeId, publicJwk, privateJwk).catch(() => null);
  if (!signId) return null;
  const dmId = await storeDmKey(routeId, dmKeypair).catch(() => null);
  const copy = await encryptVaultV2({ routeId, privateJwk, dmKeypair: dmId ? dmKeypair : null, seed }, secret);
  if (!writeCopies({ ...readCopies(), [routeId]: copy })) return null;
  sessionKeys.delete(signId);
  if (dmId) sessionKeys.delete(dmId);
  return { privateJwk: lockedRef(signId), dmPrivateJwk: dmId ? lockedRef(dmId) : null };
}

/**
 * Abre a cópia exportável de uma conta travada. Só a Senha Soberana que travou abre.
 * @param {string} routeId conta (`vx_…`)
 * @param {string} passphrase Senha Soberana
 * @returns {Promise<object>} chaves e semente abertas
 * @throws {KeyLockedError} sem cópia neste aparelho ou senha incorreta
 */
export async function openLockedCopy(routeId, passphrase) {
  const secret = String(passphrase || "").trim();
  if (!secret) throw new KeyLockedError();
  const record = ownRecord(readCopies(), routeId);
  if (!record) {
    throw new KeyLockedError("A cópia travada desta conta não está neste aparelho. Restaure pelo cofre ou pelo arquivo .voxid.");
  }
  try {
    return await decryptVaultRecord(record, secret);
  } catch {
    throw new KeyLockedError("Senha incorreta. Use a Senha Soberana com que esta conta foi travada.");
  }
}

/**
 * Apaga a cópia por senha e as chaves não exportáveis de uma conta. Sem espaço para regravar o mapa, a cópia
 * (cifrada pela senha, inútil sem ela) fica, e as chaves não exportáveis saem do mesmo jeito.
 * @param {string} routeId conta (`vx_…`)
 * @returns {Promise<void>}
 */
export async function forgetLockedAccount(routeId) {
  const copies = readCopies();
  if (Object.hasOwn(copies, routeId)) {
    delete copies[routeId];
    writeCopies(copies);
  }
  for (const kid of [signKid(routeId), dmKid(routeId)]) {
    sessionKeys.delete(kid);
    await removeKey(kid).catch(() => {});
  }
  await removeKeysWithPrefix(tableKid(routeId, "")).catch(() => {});
}

/**
 * Identificador da chave de Mestre de uma mesa, sob a conta que a guardou.
 *
 * @param {string} routeId
 * @param {string} tableId
 * @returns {string}
 */
const tableKid = (routeId, tableId) => `mesa:${routeId}:${tableId}`;

/**
 * Cofre das chaves de Mestre da Mesa: uma `CryptoKey` não exportável por conta e mesa, no mesmo banco das chaves
 * travadas da conta. Só entra chave não exportável e com conta; quem pede informa a conta, e a chave de uma conta
 * não sai sob o nome de outra. `forgetLockedAccount` apaga as da conta removida do aparelho.
 * - `put(routeId, tableId, key)`: guarda e relê; `false` se não ficou gravada.
 * - `get(routeId, tableId)`: a chave guardada, ou `null`.
 * - `remove(routeId, tableId)`: apaga (sem erro se não existir).
 */
export const tableHostKeys = Object.freeze({
  put: async (routeId, tableId, key) => {
    if (!routeId || !key || key.extractable !== false) return false;
    return Boolean(await storeKey(tableKid(routeId, tableId), key).catch(() => null));
  },
  get: async (routeId, tableId) => (routeId ? loadKey(tableKid(routeId, tableId)).catch(() => null) : null),
  remove: (routeId, tableId) => removeKey(tableKid(routeId, tableId)).catch(() => {}),
});

/** Limpeza local: esquece todas as contas travadas deste aparelho. */
export async function forgetAllLockedAccounts() {
  const ids = Object.keys(readCopies());
  try {
    localStorage.removeItem(LOCKED_COPIES);
  } catch {
    /* ignore */
  }
  await Promise.all(ids.map((id) => forgetLockedAccount(id)));
}

/** Só para testes: esquece as chaves abertas nesta sessão. */
export function __resetKeyLockForTests() {
  sessionKeys.clear();
}
