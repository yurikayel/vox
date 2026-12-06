/**
 * @file ADR-032 §3.3 — a semente de onde nascem as chaves das contas novas, guardada por `routeId`.
 *
 * - **Conta destravada:** a semente fica cifrada pela chave do aparelho (`keystore.sealAtRest`, que nunca grava em claro), como a chave privada.
 * - **Conta travada (ADR-026):** a semente entra na cópia cifrada pela Senha Soberana (`key-lock.js`) e aqui fica só
 *   a marca `{ locked }`. Assim continua valendo que a única cópia exportável é a da senha.
 * - **Sem semente** (conta de antes do ADR-032, ou restaurada por cofre ou `.voxid`): a frase é a de 24 palavras,
 *   tirada da própria chave de assinatura.
 */

import { KeystoreUnavailableError, LOCKED_TAG, isLocked, openSealed, readStoredRecord, sealAtRest } from "./keystore.js";
import * as keyLock from "./key-lock.js";
import { identityFromSeed, newSeed } from "./recovery-phrase.js";
import { bytesToB64Url, computeRouteId } from "../signed-verify.js";

/** Chave do `localStorage` com as sementes deste aparelho (entra na limpeza local). */
export const SEED_STORAGE = "vox-identity-seed-v1";

/**
 * Decodifica base64url para bytes.
 *
 * @param {string} s
 * @returns {Uint8Array}
 */
const fromB64url = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Mapa plano no `localStorage`; array, primitivo ou null contam como vazio. */
function readSeeds() {
  return readStoredRecord(SEED_STORAGE);
}

/**
 * Grava (ou remove, se nulo) a semente de uma conta no mapa guardado.
 *
 * @param {string} routeId
 * @param {string|null} value
 */
function writeSeed(routeId, value) {
  const map = readSeeds();
  if (value == null) delete map[routeId];
  else map[routeId] = value;
  localStorage.setItem(SEED_STORAGE, JSON.stringify(map));
}

/**
 * Guarda a semente de uma conta, cifrada pela chave do aparelho.
 * @param {string} routeId
 * @param {Uint8Array} seed
 */
export async function storeSeed(routeId, seed) {
  writeSeed(routeId, await sealAtRest({ seed: bytesToB64Url(seed) }));
}

/**
 * Conta nova a partir de uma semente sorteada agora; a semente fica guardada, cifrada.
 * Sem chave do aparelho a semente NÃO é gravada (nunca em claro): `persisted` vem `false` e a conta só existe em memória.
 * @returns {Promise<{ routeId: string, publicJwk: object, privateJwk: object, dmKeypair: object, persisted: boolean }>}
 */
export async function createSeededAccount() {
  const seed = newSeed();
  const { signing, dm } = await identityFromSeed(seed);
  const routeId = await computeRouteId(signing.publicJwk);
  let persisted = true;
  try {
    await storeSeed(routeId, seed);
  } catch (err) {
    if (!(err instanceof KeystoreUnavailableError)) throw err;
    persisted = false;
  }
  return { routeId, publicJwk: signing.publicJwk, privateJwk: signing.privateJwk, dmKeypair: dm, persisted };
}

/**
 * Conta que só existe em memória (sem chave do aparelho nada de segredo é gravado); some ao recarregar.
 * @param {{ routeId: string, publicJwk: object, privateJwk: object }} born conta de `createSeededAccount`
 * @returns {{ routeId: string, publicJwk: object, privateJwk: object, createdAt: number, memoryOnly: true }}
 */
export function memoryOnlyAccount(born) {
  return { routeId: born.routeId, publicJwk: born.publicJwk, privateJwk: born.privateJwk, createdAt: Date.now(), memoryOnly: true };
}

/**
 * Se a conta tem semente neste aparelho (travada ou não).
 * @param {string} routeId
 * @returns {boolean}
 */
export function hasSeed(routeId) {
  return Boolean(readSeeds()[routeId]);
}

/**
 * A semente em texto (base64url) enquanto a conta não está travada, para entrar na cópia por senha; senão null.
 * @param {string} routeId
 * @returns {Promise<string|null>}
 */
export async function seedForLock(routeId) {
  const stored = readSeeds()[routeId];
  if (!stored || isLocked(stored)) return null;
  return (await openSealed(stored))?.seed || null;
}

/**
 * Depois de travar: a semente cifrada pelo aparelho sai, fica só a marca (a cópia está com a da senha).
 * @param {string} routeId
 */
export function markSeedLocked(routeId) {
  if (hasSeed(routeId)) writeSeed(routeId, { locked: LOCKED_TAG, kid: `seed:${routeId}` });
}

/**
 * Abre a semente. Conta travada pede a Senha Soberana (lança `KeyLockedError` sem ela).
 * @param {string} routeId
 * @param {string} [passphrase]
 * @returns {Promise<Uint8Array|null>} null quando a conta não tem semente
 */
export async function openSeed(routeId, passphrase = "") {
  const stored = readSeeds()[routeId];
  if (!stored) return null;
  const text = isLocked(stored) ? (await keyLock.openLockedCopy(routeId, passphrase))?.seed : (await openSealed(stored))?.seed;
  return text ? fromB64url(text) : null;
}

/**
 * Esquece a semente de uma conta (conta removida do aparelho).
 * @param {string} routeId
 */
export function forgetSeed(routeId) {
  if (hasSeed(routeId)) writeSeed(routeId, null);
}

/**
 * Reconstrói assinatura e chaves DM a partir da semente em base64url e guarda a semente no aparelho.
 * @param {string} seedB64
 * @param {string} [expectedRouteId]
 * @returns {Promise<{ routeId: string, publicJwk: JsonWebKey, privateJwk: JsonWebKey, dmKeypair: { publicJwk: JsonWebKey, privateJwk: JsonWebKey } } | null>}
 */
export async function restoreAccountFromSeedB64(seedB64, expectedRouteId = "") {
  if (typeof seedB64 !== "string" || !seedB64) return null;
  let seed;
  try {
    seed = fromB64url(seedB64);
  } catch {
    return null;
  }
  if (seed.length !== 16) return null;
  const { signing, dm } = await identityFromSeed(seed);
  const routeId = await computeRouteId(signing.publicJwk);
  if (expectedRouteId && routeId !== expectedRouteId) return null;
  await storeSeed(routeId, seed);
  return { routeId, publicJwk: signing.publicJwk, privateJwk: signing.privateJwk, dmKeypair: dm };
}
