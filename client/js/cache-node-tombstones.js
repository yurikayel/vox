/**
 * @file Armazenamento e consulta de lápides de remoção de posts no cache local.
 * Post e lápide dividem a vaga do id; a vaga da lápide guarda uma lápide por autor (a principal mais `outros`),
 * porque o id sozinho não diz quem é o dono: quem chega primeiro não pode decidir por ele.
 */

import { openDB, LOCAL_POSTS_STORE } from "./cache-node-db.js";
import { dispatchCentralMemory } from "./cache-node-sink.js";
import { toStoredRecord, toWireForm } from "./post-wire.js";

/** Teto de lápides de autores diferentes por id; estourado, recusa as novas sem expulsar as guardadas. */
export const MAX_TOMBSTONES_PER_ID = 16;

const isTombstoneRecord = (rec) => Boolean(rec) && (rec.type === "tombstone" || rec.kind === "post-tombstone");

/**
 * Diz se o item é lápide (ou traz o campo reservado das lápides por autor): só `saveTombstone` grava a vaga delas.
 * @param {object} item Item recebido.
 * @returns {boolean} `true` se tem forma de lápide.
 */
export const isTombstoneShaped = (item) => item.type === "tombstone" || item.kind === "post-tombstone" || "outros" in item;

/** Lápide que chega de fora: com `id`, sem o campo reservado `outros` e sem tipo que a faça passar por outra coisa. */
function isStorableTombstone(t) {
  if (!t?.id || "outros" in t) return false;
  return (!t.type || t.type === "tombstone") && (!t.kind || t.kind === "post-tombstone");
}

/**
 * Lápides de um registro, na forma assinada: a principal e as de `outros`.
 * @param {object|null|undefined} record Registro da vaga.
 * @returns {object[]} Vazio se o registro não for uma lápide.
 */
function tombstonesOf(record) {
  if (!isTombstoneRecord(record)) return [];
  const { outros, ...main } = toWireForm(record);
  const others = Object.entries(outros && typeof outros === "object" ? outros : {})
    .filter(([key, t]) => t && t.id === main.id && (t.author || "") === key)
    .map(([, t]) => t);
  return [main, ...others];
}

/** Monta o registro da vaga: a primeira lápide como principal, as demais em `outros` por autor. */
function buildRecord(list) {
  const [main, ...rest] = list;
  const base = { type: "tombstone", kind: "post-tombstone", ...main };
  if (!rest.length) return toStoredRecord(base);
  return toStoredRecord({ ...base, outros: Object.fromEntries(rest.map((t) => [t.author || "", t])) });
}

/** Troca a lápide do mesmo autor ou acrescenta; nulo se estourar o teto. */
function mergeTombstone(list, tombstone) {
  const at = list.findIndex((t) => (t.author || "") === (tombstone.author || ""));
  if (at >= 0) return list.map((t, i) => (i === at ? tombstone : t));
  return list.length >= MAX_TOMBSTONES_PER_ID ? null : [...list, tombstone];
}

/**
 * Guarda a lápide de um post removido (na vaga do post, junto das de outros autores) e repassa à memória central.
 * @param {object} tombstone Lápide assinada.
 * @returns {Promise<boolean>} Falso sem `id`, com o campo reservado `outros` ou tipo estranho, se o teto por id for atingido ou se a gravação falhar.
 */
export async function saveTombstone(tombstone) {
  if (!isStorableTombstone(tombstone)) return false;
  const wire = { type: "tombstone", kind: "post-tombstone", ...tombstone };
  try {
    const db = await openDB();
    const stored = await new Promise((resolve) => {
      const tx = db.transaction(LOCAL_POSTS_STORE, "readwrite");
      const store = tx.objectStore(LOCAL_POSTS_STORE);
      const req = store.get(tombstone.id);
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        const merged = mergeTombstone(tombstonesOf(req.result), wire);
        if (!merged) return resolve(false);
        const put = store.put(buildRecord(merged));
        put.onsuccess = () => resolve(true);
        put.onerror = () => resolve(false);
      };
      tx.onerror = () => resolve(false);
    });
    if (stored) dispatchCentralMemory({ type: "GOSSIP_DELETE", tombstone: wire });
    return stored;
  } catch {
    return false;
  }
}

/**
 * Diz se a lápide vale para o post: lápide de outra pessoa não apaga nem bloqueia o post de quem o escreveu.
 * @param {object} tombstone Lápide guardada para o id.
 * @param {{ author?: string }} post Post ou atualização que chega.
 * @returns {boolean} Falso só quando os dois trazem autor e os autores diferem.
 */
export function tombstoneAppliesTo(tombstone, post) {
  return !(tombstone.author && post.author && tombstone.author !== post.author);
}

/**
 * Lápide guardada com este id, a do autor pedido.
 * @param {string} id Id do post.
 * @param {string} [author] Autor do post que chega; sem ele, devolve a primeira lápide guardada.
 * @returns {Promise<object|null>} A lápide na forma assinada (a do autor, ou uma legada sem autor), ou null.
 */
export async function getTombstone(id, author) {
  if (!id) return null;
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LOCAL_POSTS_STORE, "readonly");
      const req = tx.objectStore(LOCAL_POSTS_STORE).get(id);
      req.onsuccess = () => {
        const list = tombstonesOf(req.result);
        resolve((author ? list.find((t) => !t.author || t.author === author) : list[0]) || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Todas as lápides guardadas, uma por autor e id.
 * @returns {Promise<object[]>} Lápides na forma assinada; vazio se a leitura falhar.
 */
export async function getAllTombstones() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LOCAL_POSTS_STORE, "readonly");
      const req = tx.objectStore(LOCAL_POSTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []).flatMap(tombstonesOf));
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

/**
 * Registro guardado com este id, seja post ou lápide.
 * @param {string} id Id do registro.
 * @returns {Promise<object|null>} O registro na forma assinada, ou null.
 */
export async function getPostRecord(id) {
  if (!id) return null;
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LOCAL_POSTS_STORE, "readonly");
      const store = tx.objectStore(LOCAL_POSTS_STORE);
      const req = store.get(id);
      req.onsuccess = () => resolve(toWireForm(req.result) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
