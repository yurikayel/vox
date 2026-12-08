/**
 * @file Inicialização e acesso ao banco IndexedDB `vox-cache-db` do cache local persistente da Vox.
 */

const DB_NAME = "vox-cache-db";
const DB_VERSION = 4;

/** Nome da store de dados de transações. */
export const STORE_NAME = "tx-data";

/** Nome da store de conversas de DM. */
export const DM_STORE_NAME = "dm-threads";

/** Nome da store de posts locais e lápides. */
export const LOCAL_POSTS_STORE = "local-posts";

/** Nome da store do índice de tags. */
export const TAG_INDEX_STORE = "tag-index";

let dbPromise = null;

/**
 * Cria o armazém de transações do IndexedDB, se ainda não existir.
 * @param {IDBDatabase} db Banco
 */
function initTxStore(db) {
  if (db.objectStoreNames.contains(STORE_NAME)) return;
  const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
  store.createIndex("lastAccessed", "lastAccessed", { unique: false });
  store.createIndex("timestamp", "timestamp", { unique: false });
}

/**
 * Cria os armazéns de DM e de tags, se ainda não existirem.
 * @param {IDBDatabase} db Banco
 */
function initDmAndTagStores(db) {
  if (!db.objectStoreNames.contains(DM_STORE_NAME)) {
    const dmStore = db.createObjectStore(DM_STORE_NAME, { keyPath: "id" });
    dmStore.createIndex("peerAddress", "peerAddress", { unique: false });
    dmStore.createIndex("ts", "ts", { unique: false });
  }
  if (!db.objectStoreNames.contains(TAG_INDEX_STORE)) {
    const tagStore = db.createObjectStore(TAG_INDEX_STORE, { keyPath: "id" });
    tagStore.createIndex("slug", "slug", { unique: false });
  }
}

/**
 * Cria o armazém de posts locais, se ainda não existir.
 * @param {IDBDatabase} db Banco
 */
function initLocalPostsStore(db) {
  if (db.objectStoreNames.contains(LOCAL_POSTS_STORE)) return;
  const localStore = db.createObjectStore(LOCAL_POSTS_STORE, { keyPath: "id" });
  localStore.createIndex("type", "type", { unique: false });
  localStore.createIndex("communityId", "communityId", { unique: false });
  localStore.createIndex("replyTo", "replyTo", { unique: false });
  localStore.createIndex("ts", "ts", { unique: false });
}

/**
 * Aplica o esquema completo do banco durante o upgrade.
 * @param {IDBDatabase} db Banco
 */
function upgradeDatabaseSchema(db) {
  initTxStore(db);
  initDmAndTagStores(db);
  initLocalPostsStore(db);
}

/**
 * Abre (ou reaproveita) a conexão com o banco IndexedDB do cache.
 * @returns {Promise<IDBDatabase>} Conexão aberta do IndexedDB.
 */
export function openDB() {
  if (dbPromise) return dbPromise;
  const opening = new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      return reject(new Error("IndexedDB não suportado neste ambiente"));
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => upgradeDatabaseSchema(e.target.result);
    req.onsuccess = (e) => {
      const db = e.target.result;
      // "Apagar conta local" remove o banco: solta a conexão para a remoção não ficar presa.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  dbPromise = opening;
  // Falha de abertura não fica em cache: a próxima chamada tenta de novo, em vez de herdar a rejeição para sempre.
  opening.catch(() => {
    if (dbPromise === opening) dbPromise = null;
  });
  return opening;
}

/** Nome do evento da janela disparado quando uma gravação no cache local falha (a pessoa precisa saber). */
export const STORAGE_FAILED_EVENT = "vox:storage-failed";

/**
 * Espera a transação terminar: resolve ao confirmar e rejeita se ela falhar ou for abortada (ex.: espaço cheio).
 * @param {IDBTransaction} tx Transação já com as operações pedidas.
 * @param {() => void} [onCommit] Chamada só depois da confirmação.
 * @returns {Promise<void>} Rejeita com o erro da transação.
 */
export function awaitTxCommit(tx, onCommit) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      onCommit?.();
      resolve();
    };
    tx.onerror = () => reject(tx.error || new Error("gravação local falhou"));
    tx.onabort = () => reject(tx.error || new Error("gravação local cancelada"));
  });
}

/**
 * Avisa a interface que uma gravação local não aconteceu.
 * @param {"post"|"dm"} kind O que não foi guardado.
 * @returns {void}
 */
export function reportStorageFailure(kind) {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(STORAGE_FAILED_EVENT, { detail: { kind } }));
    }
  } catch {}
}
