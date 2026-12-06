/**
 * @file Armazenamento local-first da Mesa Soberana em IndexedDB dedicado (`vox-vtt-db-v1`)
 * com backend em memória injetável para testes unitários sem dependências extras.
 * @module dungeon/vtt-store
 */
import { sha256Hex } from "../rpg-crypto-table.js";
import { checkPersistence, estimateStorage, requestPersistence } from "../storage-persistence.js";
import { reduceCampaign, replayCampaignOps } from "./vtt-reducer.js";
import { createCampaign, validateCampaignDoc } from "./vtt-schema.js";
import { VTT_DB_NAME } from "../shared/device-databases.js";

export { VTT_DB_NAME };
/** Versão de schema do banco IndexedDB do VTT. */
export const VTT_DB_VERSION = 1;
/** Intervalo padrão de compactação automática do log `ops` para `snapshots`. */
export const SNAPSHOT_INTERVAL = 50;

const STORES = Object.freeze({
  campaigns: "campaigns",
  snapshots: "snapshots",
  ops: "ops",
  blobs: "blobs",
});

function keyForStore(storeName, value) {
  if (storeName === STORES.campaigns) return value.id;
  if (storeName === STORES.snapshots) return value.campaignId;
  if (storeName === STORES.blobs) return value.sha256;
  return `${value.campaignId}::${value.opId}`;
}

function getMemoryOps(opsMap, campaignId) {
  const list = [];
  for (const row of opsMap.values()) {
    if (row.campaignId === campaignId) list.push(structuredClone(row));
  }
  return list;
}

function deleteMemoryOps(opsMap, campaignId) {
  for (const [k, row] of opsMap.entries()) {
    if (row.campaignId === campaignId) opsMap.delete(k);
  }
}

/**
 * Cria um backend puro em memória com a mesma interface do backend IndexedDB (ideal para `node:test`).
 * @returns {object} Backend assíncrono compatível com `createVttStore`.
 */
export function createMemoryVttBackend() {
  const tables = {
    [STORES.campaigns]: new Map(),
    [STORES.snapshots]: new Map(),
    [STORES.ops]: new Map(),
    [STORES.blobs]: new Map(),
  };
  return {
    get: async (storeName, key) => (tables[storeName]?.has(key) ? structuredClone(tables[storeName].get(key)) : null),
    put: async (storeName, value) => { tables[storeName].set(keyForStore(storeName, value), structuredClone(value)); },
    delete: async (storeName, key) => { tables[storeName]?.delete(key); },
    getAll: async (storeName) => [...(tables[storeName]?.values() || [])].map((v) => structuredClone(v)),
    getOpsByCampaign: async (campaignId) => getMemoryOps(tables[STORES.ops], campaignId),
    deleteOpsByCampaign: async (campaignId) => deleteMemoryOps(tables[STORES.ops], campaignId),
  };
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Erro em requisição IndexedDB."));
  });
}

function upgradeVttSchema(db) {
  if (!db.objectStoreNames.contains(STORES.campaigns)) db.createObjectStore(STORES.campaigns, { keyPath: "id" });
  if (!db.objectStoreNames.contains(STORES.snapshots)) db.createObjectStore(STORES.snapshots, { keyPath: "campaignId" });
  if (!db.objectStoreNames.contains(STORES.blobs)) db.createObjectStore(STORES.blobs, { keyPath: "sha256" });
  if (!db.objectStoreNames.contains(STORES.ops)) {
    const opsStore = db.createObjectStore(STORES.ops, { keyPath: ["campaignId", "opId"] });
    opsStore.createIndex("byCampaign", "campaignId", { unique: false });
  }
}

function openVttDb(idb, onReleased) {
  return new Promise((resolve, reject) => {
    const req = idb.open(VTT_DB_NAME, VTT_DB_VERSION);
    req.onupgradeneeded = () => upgradeVttSchema(req.result);
    req.onsuccess = () => {
      const db = req.result;
      // O navegador avisa quando outro contexto pede para apagar ou atualizar o banco ("Apagar chaves deste navegador"):
      // soltar a conexão deixa o apagamento andar em vez de ficar preso na própria Mesa; a próxima leitura reabre.
      db.onversionchange = () => {
        db.close();
        onReleased();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error("Não foi possível abrir o banco local da Mesa."));
  });
}

async function withIdbStore(dbPromise, storeName, mode, fn) {
  const db = await dbPromise;
  const tx = db.transaction(storeName, mode);
  const store = tx.objectStore(storeName);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Falha na transação IndexedDB."));
    tx.onabort = () => reject(tx.error || new Error("Transação IndexedDB abortada."));
  });
  const result = await fn(store);
  await done;
  return result;
}

/**
 * Cria um backend IndexedDB dedicado (`vox-vtt-db-v1`) com 4 object stores (`campaigns`, `snapshots`, `ops`, `blobs`).
 * @param {IDBFactory} [idb=globalThis.indexedDB] Instância IndexedDB do navegador.
 * @returns {object} Backend assíncrono compatível com `createVttStore`.
 */
export function createIdbVttBackend(idb = globalThis.indexedDB) {
  if (!idb || typeof idb.open !== "function") {
    throw new Error("IndexedDB indisponível neste ambiente.");
  }
  let dbPromise = null;
  const getDb = () => (dbPromise ||= openVttDb(idb, () => { dbPromise = null; }));
  return {
    get: (storeName, key) => withIdbStore(getDb(), storeName, "readonly", async (s) => (await reqToPromise(s.get(key))) ?? null),
    put: (storeName, value) => withIdbStore(getDb(), storeName, "readwrite", (s) => reqToPromise(s.put(value))),
    delete: (storeName, key) => withIdbStore(getDb(), storeName, "readwrite", (s) => reqToPromise(s.delete(key))),
    getAll: (storeName) => withIdbStore(getDb(), storeName, "readonly", (s) => reqToPromise(s.getAll())),
    getOpsByCampaign: (campaignId) => withIdbStore(getDb(), STORES.ops, "readonly", (s) => reqToPromise(s.index("byCampaign").getAll(campaignId))),
    deleteOpsByCampaign: (campaignId) => withIdbStore(getDb(), STORES.ops, "readwrite", async (s) => {
      const keys = await reqToPromise(s.index("byCampaign").getAllKeys(campaignId));
      for (const k of keys) s.delete(k);
    }),
  };
}

/** `hostSession` (chave e sala do anfitrião, ver `vtt-host-wire.js`) mora só nesta linha: não entra no documento nem no backup. */
function toCampaignMeta(doc, holderRouteId = "", hostSession = undefined) {
  return {
    id: doc.id,
    holderRouteId,
    ...(hostSession ? { hostSession } : {}),
    name: doc.name,
    system: doc.system,
    activeSheetId: doc.activeSheetId,
    sheetCount: Object.keys(doc.sheetsById || {}).length,
    chronicleCount: (doc.chronicle || []).length,
    lamport: doc.lamport || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Regra de dono das campanhas. O isolamento é LÓGICO, não criptográfico: todas as contas do aparelho compartilham o mesmo
 * banco e a mesma origem, e quem abre as ferramentas do navegador lê tudo. Serve para a interface e a API da Mesa não
 * cruzarem campanhas de contas diferentes, não para esconder dados de quem controla o aparelho.
 * - `isolated`: há resolvedor de conta (a instância padrão sempre tem). Sem ele (testes, uso embutido) não há filtro.
 * - Sem conta ativa, nada é visível nem gravável.
 * - Campanha sem dono (gravada antes do campo) com a faixa 13+ desligada é reivindicada pela primeira conta que a toca;
 *   com a faixa ligada nunca é automática: só `claimCampaign`, ação explícita da conta ativa.
 */
function ownerPolicy(cfg) {
  return { isolated: cfg.isolated, account: cfg.accountRouteIdFn() || "", band: Boolean(cfg.minorsBandFn()) };
}

/** Decide o acesso a uma campanha: `"own"`, `"claim"` (sem dono, reivindicável agora) ou `"deny"`. */
function accessFor(meta, pol) {
  if (!pol.isolated) return "own";
  if (!pol.account || !meta) return "deny";
  if (meta.holderRouteId === pol.account) return "own";
  if (!meta.holderRouteId && !pol.band) return "claim";
  return "deny";
}

async function claimMeta(backend, meta, account) {
  const claimed = { ...meta, holderRouteId: account };
  await backend.put(STORES.campaigns, claimed);
  return claimed;
}

/** Checa o dono da campanha (reivindicando a antiga quando a regra permite). Devolve a meta ou `null` se negado/ausente. */
async function guardCampaign(backend, cfg, campaignId) {
  const meta = await backend.get(STORES.campaigns, campaignId);
  if (!meta) return null;
  const pol = ownerPolicy(cfg);
  const access = accessFor(meta, pol);
  if (access === "deny") return null;
  return access === "claim" ? claimMeta(backend, meta, pol.account) : meta;
}

async function listCampaignsWithBackend(backend, cfg) {
  const rows = await backend.getAll(STORES.campaigns);
  const pol = ownerPolicy(cfg);
  const mine = [];
  for (const row of rows) {
    const access = accessFor(row, pol);
    if (access === "own") mine.push(row);
    else if (access === "claim") mine.push(await claimMeta(backend, row, pol.account));
  }
  return publicRows(mine);
}

/** Linhas para as listas, mais recentes primeiro e sem `hostSession`: a sessão do anfitrião só sai por `loadHostSession`. */
function publicRows(rows) {
  return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map(({ hostSession: _hostSession, ...row }) => row);
}

async function listUnclaimedWithBackend(backend, cfg) {
  const pol = ownerPolicy(cfg);
  if (!pol.isolated || !pol.account) return [];
  const rows = await backend.getAll(STORES.campaigns);
  return publicRows(rows.filter((r) => !r.holderRouteId));
}

async function claimCampaignWithBackend(backend, cfg, campaignId) {
  const pol = ownerPolicy(cfg);
  const meta = await backend.get(STORES.campaigns, campaignId);
  if (!pol.isolated || !pol.account || !meta || meta.holderRouteId) return false;
  await claimMeta(backend, meta, pol.account);
  return true;
}

async function saveCampaignWithBackend(backend, cfg, rawDoc) {
  const check = validateCampaignDoc(rawDoc);
  if (!check.valid) throw new Error(check.error);
  const doc = createCampaign(rawDoc);
  const prior = await backend.get(STORES.campaigns, doc.id);
  const pol = ownerPolicy(cfg);
  if (pol.isolated && !pol.account) throw new Error("Sem conta ativa: não dá para gravar campanha.");
  if (prior && !(await guardCampaign(backend, cfg, doc.id))) throw new Error(`Campanha de outra conta: "${doc.id}".`);
  const existing = await backend.getAll(STORES.campaigns);
  if (existing.length === 0) await cfg.requestPersistenceFn().catch(() => null);
  const holder = prior?.holderRouteId || pol.account;
  await backend.put(STORES.snapshots, { campaignId: doc.id, doc, lamport: doc.lamport, updatedAt: doc.updatedAt });
  await backend.put(STORES.campaigns, toCampaignMeta(doc, holder, prior?.hostSession));
  await backend.deleteOpsByCampaign(doc.id);
  return doc;
}

async function replayStored(backend, campaignId) {
  const snap = await backend.get(STORES.snapshots, campaignId);
  if (!snap?.doc) return null;
  const rows = await backend.getOpsByCampaign(campaignId);
  const ops = rows.map((r) => r.op).filter(Boolean);
  return ops.length ? replayCampaignOps(snap.doc, ops) : createCampaign(snap.doc);
}

async function loadCampaignWithBackend(backend, cfg, campaignId) {
  if (!(await guardCampaign(backend, cfg, campaignId))) return null;
  return replayStored(backend, campaignId);
}

async function countPendingWithBackend(backend, cfg, campaignId) {
  if (!(await guardCampaign(backend, cfg, campaignId))) return 0;
  return (await backend.getOpsByCampaign(campaignId)).length;
}

async function appendOpWithBackend(backend, cfg, campaignId, op) {
  const meta = await guardCampaign(backend, cfg, campaignId);
  const current = meta ? await replayStored(backend, campaignId) : null;
  if (!current) throw new Error(`Campanha não encontrada: "${campaignId}".`);
  const next = reduceCampaign(current, op);
  if (next === current) return { campaign: current, snapshotted: false, duplicate: true };
  await backend.put(STORES.ops, { campaignId, opId: op.opId, lamport: op.lamport, ts: op.ts, op });
  const pendingOps = await backend.getOpsByCampaign(campaignId);
  let snapshotted = false;
  if (pendingOps.length >= cfg.snapshotInterval) {
    await backend.put(STORES.snapshots, { campaignId, doc: next, lamport: next.lamport, updatedAt: next.updatedAt });
    await backend.deleteOpsByCampaign(campaignId);
    snapshotted = true;
  }
  await backend.put(STORES.campaigns, toCampaignMeta(next, meta.holderRouteId || "", meta.hostSession));
  return { campaign: next, snapshotted, duplicate: false };
}

/**
 * Grava a sessão do anfitrião na linha de meta da campanha, carimbada com a conta ativa (`account`); `false` se a
 * campanha não existe ou é de outra conta. Com cofre de chaves (`hostKeyVaultFn`, o das chaves da conta), a chave
 * privada vai para ele sob a conta e a linha fica sem ela; cofre que não grava é erro, nunca chave em outro lugar.
 */
async function saveHostSessionWithBackend(backend, cfg, campaignId, { privateKey, ...session }) {
  const meta = await guardCampaign(backend, cfg, campaignId);
  if (!meta) return false;
  const [account, vault] = [ownerPolicy(cfg).account, cfg.hostKeyVaultFn()];
  if (vault && !(await vault.put(account, campaignId, privateKey))) throw new Error("Não foi possível guardar a chave do Mestre neste aparelho.");
  await backend.put(STORES.campaigns, { ...meta, hostSession: { ...session, ...(vault ? {} : { privateKey }), account } });
  return true;
}

/**
 * Sessão do anfitrião, só para a conta que a gravou: precisa ser a dona da campanha e a do carimbo `account`. Ler não
 * reivindica campanha sem dono, e store sem conta só lê o que foi gravado sem conta.
 */
async function loadHostSessionWithBackend(backend, cfg, campaignId) {
  const meta = await backend.get(STORES.campaigns, campaignId);
  const pol = ownerPolicy(cfg);
  if (!meta?.hostSession || accessFor(meta, pol) !== "own" || meta.hostSession.account !== pol.account) return null;
  const { account, ...session } = meta.hostSession;
  const privateKey = session.privateKey || (await cfg.hostKeyVaultFn()?.get(account, campaignId));
  return privateKey ? { ...session, privateKey } : null;
}

async function deleteCampaignWithBackend(backend, cfg, campaignId) {
  const meta = await guardCampaign(backend, cfg, campaignId);
  if (!meta) {
    if (await backend.get(STORES.campaigns, campaignId)) throw new Error(`Campanha de outra conta: "${campaignId}".`);
    return;
  }
  if (meta.hostSession) await cfg.hostKeyVaultFn()?.remove(meta.hostSession.account || "", campaignId);
  await backend.delete(STORES.campaigns, campaignId);
  await backend.delete(STORES.snapshots, campaignId);
  await backend.deleteOpsByCampaign(campaignId);
}

async function putBlobWithBackend(backend, bytes, mime = "application/octet-stream") {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sha256 = await sha256Hex(data);
  const existing = await backend.get(STORES.blobs, sha256);
  if (existing) return { sha256, size: data.length, deduplicated: true };
  await backend.put(STORES.blobs, { sha256, bytes: data, mime, size: data.length, createdAt: Date.now() });
  return { sha256, size: data.length, deduplicated: false };
}

async function getBlobWithBackend(backend, sha256) {
  const row = await backend.get(STORES.blobs, sha256);
  return row?.bytes instanceof Uint8Array ? row.bytes : null;
}

async function getAllBlobsMapWithBackend(backend) {
  const rows = await backend.getAll(STORES.blobs);
  const out = new Map();
  for (const row of rows) {
    if (row?.sha256 && row.bytes instanceof Uint8Array) out.set(row.sha256, row.bytes);
  }
  return out;
}

async function getBlobsMapWithBackend(backend, hashes) {
  const out = new Map();
  for (const hash of hashes) {
    const bytes = await getBlobWithBackend(backend, hash);
    if (bytes) out.set(hash, bytes);
  }
  return out;
}

async function estimateUsageWithCfg(cfg) {
  const est = await cfg.estimateStorageFn();
  const persisted = await cfg.checkPersistenceFn();
  return { ...est, persisted };
}

function createCampaignQueue() {
  const tails = new Map();
  return (key, fn) => {
    const prev = tails.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {}).finally(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    tails.set(key, tail);
    return run;
  };
}

/** Configuração do store a partir das opções de `createVttStore`, com os padrões do navegador. */
function storeConfig(opts) {
  return {
    snapshotInterval: Math.max(1, Math.trunc(Number(opts.snapshotInterval) || SNAPSHOT_INTERVAL)),
    requestPersistenceFn: opts.requestPersistenceFn || requestPersistence,
    estimateStorageFn: opts.estimateStorageFn || estimateStorage,
    checkPersistenceFn: opts.checkPersistenceFn || checkPersistence,
    accountRouteIdFn: opts.accountRouteIdFn || (() => ""),
    isolated: typeof opts.accountRouteIdFn === "function",
    minorsBandFn: opts.minorsBandFn || (() => false),
    hostKeyVaultFn: opts.hostKeyVaultFn || (() => null),
  };
}

/**
 * Instancia o repositório local-first da Mesa Soberana sobre um backend (IndexedDB ou memória).
 * @param {object} [backend] Backend de persistência; usa IndexedDB quando disponível, ou memória em fallback.
 * @param {object} [opts={}] Opções (`snapshotInterval`, `requestPersistenceFn`, `estimateStorageFn`, `checkPersistenceFn`, `accountRouteIdFn`: conta ativa, dona das campanhas novas; informá-la liga o isolamento por conta; `minorsBandFn`: `true` com a faixa 13+ ligada, e então campanha sem dono nunca é reivindicada sozinha; `hostKeyVaultFn`: devolve o cofre `{ put, get, remove }` da chave privada do Mestre, por conta e mesa, ou `null` para guardá-la na linha da campanha).
 * @returns {object} API completa do `VttStore`.
 */
export function createVttStore(backend, opts = {}) {
  const b = backend || (typeof globalThis.indexedDB?.open === "function" ? createIdbVttBackend() : createMemoryVttBackend());
  const enqueue = createCampaignQueue();
  const cfg = storeConfig(opts);
  return {
    listCampaigns: () => listCampaignsWithBackend(b, cfg),
    saveCampaign: (doc) => enqueue(doc?.id || "__new__", () => saveCampaignWithBackend(b, cfg, doc)),
    listUnclaimedCampaigns: () => listUnclaimedWithBackend(b, cfg),
    claimCampaign: (id) => claimCampaignWithBackend(b, cfg, id),
    loadCampaign: (id) => loadCampaignWithBackend(b, cfg, id),
    countPendingOps: (id) => countPendingWithBackend(b, cfg, id),
    appendOp: (id, op) => enqueue(id, () => appendOpWithBackend(b, cfg, id, op)),
    deleteCampaign: (id) => enqueue(id, () => deleteCampaignWithBackend(b, cfg, id)),
    loadHostSession: (id) => loadHostSessionWithBackend(b, cfg, id),
    saveHostSession: (id, session) => enqueue(id, () => saveHostSessionWithBackend(b, cfg, id, session)),
    putBlob: (bytes, mime) => putBlobWithBackend(b, bytes, mime),
    getBlob: (sha256) => getBlobWithBackend(b, sha256),
    getAllBlobsMap: () => getAllBlobsMapWithBackend(b),
    getBlobsMap: (hashes) => getBlobsMapWithBackend(b, hashes),
    estimateUsage: () => estimateUsageWithCfg(cfg),
  };
}

let defaultStore = null;
let accountResolver = () => "";
let bandResolver = () => false;

/**
 * Define quem é a conta ativa para o `VttStore` padrão (a camada acima injeta; `dungeon/` não importa `identity/`).
 * @param {() => string} fn Devolve o `routeId` da conta ativa, ou `""` se não houver.
 * @param {() => boolean} [minorsBandFn] Diz se a faixa 13+ está ligada (então campanha sem dono não é reivindicada sozinha).
 * @returns {void}
 */
export function setVttAccountResolver(fn, minorsBandFn) {
  accountResolver = typeof fn === "function" ? fn : () => "";
  bandResolver = typeof minorsBandFn === "function" ? minorsBandFn : () => false;
}

let hostKeyVault = null;

/**
 * Define o cofre da chave privada do Mestre para o `VttStore` padrão: o das chaves da conta (a camada acima injeta).
 * @param {{put: Function, get: Function, remove: Function}|null} vault Cofre por conta e mesa (`null` volta à linha da campanha).
 * @returns {void}
 */
export function setVttHostKeyVault(vault) {
  hostKeyVault = vault || null;
}

/** @returns {string} `routeId` da conta ativa segundo o resolvedor injetado (`""` sem conta). */
export function currentVttAccount() {
  return accountResolver() || "";
}

/**
 * Retorna a instância padrão (singleton lazy) do `VttStore` para a aba atual.
 * @param {boolean} [reset=false] Recria a instância (útil em testes).
 * @returns {object} Instância padrão do `VttStore`.
 */
export function getDefaultVttStore(reset = false) {
  if (!defaultStore || reset) defaultStore = createVttStore(undefined, { accountRouteIdFn: () => accountResolver(), minorsBandFn: () => bandResolver(), hostKeyVaultFn: () => hostKeyVault });
  return defaultStore;
}
