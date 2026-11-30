/**
 * @file Chave de armazenamento com escopo de conta (F108-0): o `routeId` é a única identidade de cada conta, então todo dado
 * que uma conta cria ou recebe e que vive no `localStorage` leva o `routeId` no nome da chave. A primitiva nunca devolve a
 * chave global: sem conta (ou com identificador que não é um `routeId`) ela LANÇA, em vez de gravar o dado de uma conta onde
 * qualquer outra o leria. `ACCOUNT_SCOPED_KEYS` lista as chaves que devem passar a ter escopo (a migração, F108-1 em diante,
 * as troca uma a uma); o que fica do aparelho é `DEVICE_KEEP_KEYS` (`local-wipe.js`). `npm run audit:account-keys` lista todo
 * acesso sem escopo e não deixa a lista crescer.
 * @module identity/account-key
 */

import { getCachedRouteIdSync } from "./local-account.js";

/** Forma do `routeId`: `vx_` e 20 caracteres de base64 URL-safe. */
const ROUTE_ID_RE = /^vx_[A-Za-z0-9_-]{20}$/;

/** Separador entre o nome-base e o `routeId` na chave com escopo. */
const SEPARATOR = ":";

/**
 * Chaves do `localStorage` que guardam dado de UMA conta e devem ganhar escopo (alvo da migração F108). Hoje elas ainda são
 * globais do aparelho: a auditoria as lista como débito até cada uma passar por `accountKey`.
 */
export const ACCOUNT_SCOPED_KEYS = Object.freeze([
  "vox-contacts-v1",
  "vox-added-by-v1",
  "vox-dm-outbox-v1",
  "vox-dm-read-ts-v1",
  "vox-dm-pins-v1",
  "vox-known-dm-pubs",
  "vox-linked-accounts-v1",
  "vox-posse-webhooks",
  "vox-replication-webhook",
  "vox-wallet-jwk",
  "vox-wallet-encrypted",
  "vox-profile-readme",
  "vox-profile-github",
  "vox-profile-notes-v1",
  "vox-pix-key-v1",
  "vox-display-name",
  "vox-profile-enrichment-v1",
  "vox-moderation-blocked-v1",
  "vox-moderation-muted-v1",
]);

/**
 * Diz se um texto tem a forma de um `routeId`.
 * @param {unknown} routeId valor a conferir
 * @returns {boolean}
 */
export function isRouteId(routeId) {
  return typeof routeId === "string" && ROUTE_ID_RE.test(routeId);
}

/**
 * Chave de armazenamento com escopo da conta: `<base>:<routeId>`. Lança se a conta não for um `routeId` válido, para nunca cair
 * na chave global nem em uma chave de "conta vazia" que todas as contas compartilhariam.
 * @param {string} base nome-base da chave (`vox-contacts-v1`)
 * @param {string} routeId conta dona do dado
 * @returns {string} chave com escopo
 */
export function accountKey(base, routeId) {
  if (typeof base !== "string" || !base) throw new TypeError("accountKey: a chave-base é obrigatória");
  if (!isRouteId(routeId)) throw new RangeError("accountKey: sem conta válida, a chave não tem escopo (nunca devolve a chave global)");
  return `${base}${SEPARATOR}${routeId}`;
}

/**
 * Chave com escopo da conta ATIVA neste aparelho; lança se ainda não há conta.
 * @param {string} base nome-base da chave
 * @returns {string} chave com escopo
 */
export function activeAccountKey(base) {
  return accountKey(base, getCachedRouteIdSync());
}

/**
 * Desfaz `accountKey`: separa o nome-base e a conta de uma chave com escopo.
 * @param {string} key chave do armazenamento
 * @returns {{ base: string, routeId: string }|null} `null` se a chave não tem escopo de conta
 */
export function parseAccountKey(key) {
  if (typeof key !== "string") return null;
  const at = key.lastIndexOf(SEPARATOR);
  if (at <= 0) return null;
  const routeId = key.slice(at + 1);
  return isRouteId(routeId) ? { base: key.slice(0, at), routeId } : null;
}

/**
 * Apaga do armazenamento todo dado com escopo de UMA conta (a chave termina no `routeId` dela), sem tocar nas outras.
 * @param {string} routeId conta
 * @param {Storage} [store] armazenamento (padrão: `localStorage`)
 * @returns {number} quantas chaves saíram
 */
export function dropAccountKeys(routeId, store = globalThis.localStorage) {
  if (!isRouteId(routeId) || !store) return 0;
  const keys = [];
  for (let i = 0; i < store.length; i += 1) keys.push(store.key(i));
  const mine = keys.filter((k) => parseAccountKey(k)?.routeId === routeId);
  for (const k of mine) store.removeItem(k);
  return mine.length;
}
