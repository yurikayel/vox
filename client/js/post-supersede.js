/**
 * @file Um post que chega (malha ou arquivo) perde para lápide ou versão igual ou mais nova, ou id de outro autor.
 * Na edição e na memória central também: id com rota só vale com essa rota ({@link isIdBoundToOtherAuthor}) e as
 * regras de votação não mudam ({@link changesLockedRules}; a conta fica em `vote-locked-rules.js`).
 */

import * as cacheNode from "./cache-node.js";
import { tombstoneAppliesTo } from "./cache-node-tombstones.js";
import { claimsBundledCommunity } from "./mock.js";

/** @param {object|null} tombstone Lápide. @param {object} item Item. @param {number} incomingTime Horário. @returns {boolean} A lápide vale e é igual ou mais nova? */
function tombstoneWins(tombstone, item, incomingTime) {
  return Boolean(tombstone) && tombstoneAppliesTo(tombstone, item) && (tombstone.editedAt || tombstone.ts || 0) >= incomingTime;
}

/** Ids `<prefixo><contexto>_<rota>`; só o fim (`_vx_` + 20) conta como rota; cartão é `pc_<rota>`. */
const ROUTE_SUFFIX_PREFIXES = Object.freeze(["mem_leave_", "mem_", "civicvote_"]);
const ROUTE_TAIL = /_vx_[A-Za-z0-9_-]{20}$/;
const PROFILE_CARD_PREFIX = "pc_";

/**
 * O id aponta para outra rota que não o `author`? Ids antigos com carteira no fim seguem valendo.
 * @param {{ id?: string, author?: string }} item Item.
 * @returns {boolean}
 */
export function isIdBoundToOtherAuthor(item) {
  const id = String(item?.id || "");
  const author = String(item?.author || "");
  if (id.startsWith(PROFILE_CARD_PREFIX)) return id !== `${PROFILE_CARD_PREFIX}${author}`;
  if (!ROUTE_SUFFIX_PREFIXES.some((prefix) => id.startsWith(prefix))) return false;
  if (author && id.endsWith(`_${author}`)) return false;
  return !author || ROUTE_TAIL.test(id);
}

/** @returns {Promise<object|null>} Conta das regras (fora do boot), ou `null` se o módulo não carrega (sem rede). */
async function lockedRules() {
  try {
    return await import("./vote-locked-rules.js");
  } catch {
    return null;
  }
}

/** @param {object} item Item que chega. @returns {Promise<boolean>} Recusado sem olhar o guardado? Sem o módulo das regras, recusa. */
export async function isRefusedOnArrival(item) {
  if (claimsBundledCommunity(item) || isIdBoundToOtherAuthor(item) || reusesDeletedLockedId(item)) return true;
  if (!hasLockedRules(item)) return false;
  const rules = await lockedRules();
  return !rules || rules.lacksLockedAnchor(item) || rules.hasMalformedLockedRules(item);
}

/** Ids apagados de proposta ou convocação. */
export const LOCKED_DELETED_KEY = "vox-locked-deleted-ids";

/** @returns {string[]} Ids apagados que tinham regras travadas. */
export function readLockedDeleted() {
  try {
    const list = JSON.parse(localStorage.getItem(LOCKED_DELETED_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Anota o id apagado. Sem o módulo das regras, grava direto na lista; o corte pelo teto fica para quando ele carregar.
 * @param {object|null} deleted Item apagado. @param {object} [store] Lápides. @returns {Promise<void>}
 */
export async function noteDeletedLockedRules(deleted, store = cacheNode) {
  if (!hasLockedRules(deleted) || !deleted.id) return;
  const id = String(deleted.id);
  const rules = await lockedRules();
  if (rules) return rules.noteDeletedId(id, store);
  const list = readLockedDeleted();
  try {
    if (!list.includes(id)) localStorage.setItem(LOCKED_DELETED_KEY, JSON.stringify([...list, id]));
  } catch {
    /* armazenamento cheio: segue valendo a lápide */
  }
}

/** @param {{ id?: string }} item Item. @returns {boolean} Reusa id de proposta ou convocação apagada? */
export function reusesDeletedLockedId(item) {
  return Boolean(item?.id) && readLockedDeleted().includes(String(item.id));
}

/** @param {object|null} existing Guardado. @param {object} incoming Novo. @returns {boolean} Vira, ou deixa de ser, proposta ou convocação? */
export function flipsLockedRules(existing, incoming) {
  return Boolean(existing) && hasLockedRules(existing) !== hasLockedRules(incoming);
}

/** @param {object|null} item Item. @returns {boolean} Proposta ou convocação (regras travadas)? */
export function hasLockedRules(item) {
  return Boolean(item) && (item.type === "governance-proposal" || item.avisoKind === "convocacao");
}

/** @param {object|null} tombstone Lápide. @param {object} item Item. @returns {boolean} Republica proposta ou convocação apagada pelo autor? */
export function republishesDeletedRules(tombstone, item) {
  return Boolean(tombstone) && tombstoneAppliesTo(tombstone, item) && hasLockedRules(item);
}

/** @param {object|null} existing Guardado. @param {object} incoming Novo. @returns {Promise<boolean>} Muda as regras efetivas da votação? Sem o módulo, conta que muda. */
export async function changesLockedRules(existing, incoming) {
  if (!hasLockedRules(existing)) return false;
  const rules = await lockedRules();
  return !rules || rules.differsInLockedRules(existing, incoming);
}

/** @param {object} existing Guardado. @param {object} item Novo. @returns {boolean} O guardado ocupa o id e o novo é o dono? */
export function reclaimsSquattedId(existing, item) {
  return isIdBoundToOtherAuthor(existing) && !isIdBoundToOtherAuthor(item);
}

/**
 * O post que chega já foi superado pelo que está guardado?
 * @param {{ id: string, ts?: number, editedAt?: number, author?: string }} item
 * @param {{ getTombstone: Function, getLocalPost: Function }} [store] para testes
 * @returns {Promise<boolean>}
 */
export async function isSupersededLocally(item, store = cacheNode) {
  if (await isRefusedOnArrival(item)) return true;
  const incomingTime = item.editedAt || item.ts || 0;
  const tombstone = await store.getTombstone(item.id, item.author);
  if (republishesDeletedRules(tombstone, item)) {
    await noteDeletedLockedRules(item, store);
    return true;
  }
  if (tombstoneWins(tombstone, item, incomingTime)) return true;

  return await losesToStored(await store.getLocalPost(item.id), item, incomingTime);
}

/** @param {object|null} existing Guardado. @param {object} item Novo. @param {number} incomingTime Horário. @returns {Promise<boolean>} Perde para o guardado? */
async function losesToStored(existing, item, incomingTime) {
  if (!existing) return false;
  if (existing.author && item.author && existing.author !== item.author) return !reclaimsSquattedId(existing, item);
  const existingTime = existing.editedAt || existing.ts || 0;
  return existingTime >= incomingTime || flipsLockedRules(existing, item) || (await changesLockedRules(existing, item));
}
