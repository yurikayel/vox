/**
 * @file PM-93 — chave do aparelho para guardar segredos em repouso.
 *
 * Uma chave AES-GCM-256 **não exportável** fica no IndexedDB deste navegador. Com ela, as chaves privadas
 * (identidade, DM, carteira) são gravadas cifradas no `localStorage` em vez de em texto claro. Quem copia o
 * armazenamento ou os arquivos do navegador leva só texto cifrado. Depois do backup com a Senha Soberana, a
 * chave privada vira uma referência travada (`LOCKED_TAG`) para uma `CryptoKey` não exportável guardada aqui
 * (`key-lock.js`, PM-93 etapa 2).
 *
 * Regras de segurança contra perda de identidade:
 * - se o IndexedDB não funciona, nada é cifrado (modo degradado, igual a antes);
 * - a chave só é usada depois de gravada e relida;
 * - um segredo cifrado que não abre agora lança `KeystoreUnavailableError`: quem chama nunca deve gerar uma
 *   chave nova por cima dele.
 *
 * Também reúne a leitura/gravação segura de JSON no `localStorage` usada pela identidade (`readStoredRecord`,
 * `writeStoredJson`, `ownRecord`, `isPlainRecord`).
 */

const DB_NAME = "vox-keystore";
const STORE = "vox-keystore";
const DEVICE_KEY_ID = "device-key-v1";
/** Marca de valor cifrado pela chave do aparelho (`{ sealed, iv, ct }`). */
export const SEALED_TAG = "vox-device-v1";
/** Marca de chave travada pela Senha Soberana (`{ locked, kid }`): só abre pela cópia cifrada. */
export const LOCKED_TAG = "vox-locked-v1";

/** O navegador não conseguiu abrir as chaves guardadas (IndexedDB indisponível ou chave perdida). */
export class KeystoreUnavailableError extends Error {
  /**
   * Erro de chaves guardadas indisponíveis (IndexedDB não abriu).
   */
  constructor() {
    super("Não foi possível abrir as chaves guardadas neste aparelho. Se estiver em aba privada, use uma aba normal; senão, recarregue a página e tente de novo.");
    this.name = "KeystoreUnavailableError";
  }
}

/** A chave está travada: só sai do aparelho pela cópia cifrada com a Senha Soberana. */
export class KeyLockedError extends Error {
  /**
   * Erro de conta travada pela Senha Soberana.
   *
   * @param {string} [message="Esta conta está travada pela Senha Soberana. Digite a senha para exportar o backup."]
   */
  constructor(message = "Esta conta está travada pela Senha Soberana. Digite a senha para exportar o backup.") {
    super(message);
    this.name = "KeyLockedError";
  }
}

let devicePromise = null;

/**
 * Codifica bytes em base64.
 *
 * @param {ArrayBuffer|Uint8Array} bytes
 * @returns {string}
 */
const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
/**
 * Decodifica base64 para bytes.
 *
 * @param {string} text
 * @returns {Uint8Array}
 */
const fromB64 = (text) => Uint8Array.from(atob(String(text)), (c) => c.charCodeAt(0));

/**
 * Converte um `IDBRequest` em promessa.
 *
 * @param {IDBRequest} req
 * @returns {Promise<*>}
 */
function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB"));
  });
}

/** Conexões abertas agora: "Apagar conta local" precisa fechá-las, senão o navegador segura a remoção do banco. */
const openConnections = new Set();

/**
 * Fecha a conexão IndexedDB e a tira da lista de abertas.
 *
 * @param {IDBDatabase} db
 */
function releaseConnection(db) {
  openConnections.delete(db);
  try {
    db.close();
  } catch {
    /* conexão já fechada */
  }
}

/**
 * Abre (ou cria) o banco de chaves; `null` se IndexedDB não existe.
 *
 * @returns {Promise<IDBDatabase|null>}
 */
async function openDb() {
  const idb = globalThis.indexedDB;
  if (!idb?.open) return null;
  const req = idb.open(DB_NAME, 1);
  req.onupgradeneeded = (event) => {
    const db = event?.target?.result || req.result;
    if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
  };
  const db = await requestToPromise(req);
  openConnections.add(db);
  // Outra aba (ou a limpeza local) quer apagar o banco: solta esta conexão em vez de travá-la.
  db.onversionchange = () => releaseConnection(db);
  return db;
}

/**
 * Abre o banco, roda `run` sobre o armazém e fecha a conexão no fim (nada fica aberto entre chamadas).
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => Promise<any>} run
 * @returns {Promise<any>} o que `run` devolveu, ou null se o IndexedDB não existe
 */
async function inStore(mode, run) {
  const db = await openDb();
  if (!db) return null;
  try {
    return await run(db.transaction(STORE, mode).objectStore(STORE));
  } finally {
    releaseConnection(db);
  }
}

/**
 * Fecha as conexões abertas e esquece a chave do aparelho em memória; chamado antes de apagar `vox-keystore`.
 * Sem isso, a chave seguiria viva na aba depois que a cópia guardada sumiu.
 */
export function closeKeystore() {
  for (const db of [...openConnections]) releaseConnection(db);
  devicePromise = null;
}

/**
 * `CryptoKey` guardada no IndexedDB, ou null.
 * @param {string} id identificador da chave
 * @returns {Promise<CryptoKey|null>}
 */
export async function loadKey(id) {
  const entry = await inStore("readonly", (store) => requestToPromise(store.get(id)));
  return entry?.key || null;
}

/**
 * Guarda uma `CryptoKey` e devolve a que foi relida (null se não ficou gravada).
 * @param {string} id identificador da chave
 * @param {CryptoKey} key chave (pode ser não exportável)
 * @returns {Promise<CryptoKey|null>}
 */
export async function storeKey(id, key) {
  const wrote = await inStore("readwrite", (store) => requestToPromise(store.put({ id, key, createdAt: Date.now() })));
  return wrote === null ? null : loadKey(id);
}

/**
 * Apaga uma chave do IndexedDB (sem erro se não existir ou se o banco não abrir).
 * @param {string} id identificador da chave
 * @returns {Promise<void>}
 */
export async function removeKey(id) {
  await inStore("readwrite", (store) => requestToPromise(store.delete(id)));
}

/**
 * Apaga todas as chaves cujo identificador começa por `prefix` (sem erro se não houver nenhuma).
 * @param {string} prefix começo do identificador, por exemplo as chaves de uma conta
 * @returns {Promise<void>}
 */
export async function removeKeysWithPrefix(prefix) {
  await inStore("readwrite", async (store) => {
    const rows = await requestToPromise(store.getAll());
    const mine = rows.filter((row) => String(row.id).startsWith(prefix));
    await Promise.all(mine.map((row) => requestToPromise(store.delete(row.id))));
  });
}

/** Web Lock entre abas: só uma cria a chave do aparelho por vez. */
export const DEVICE_KEY_LOCK = "vox-device-key-create-v0";

/** Roda `work` sob Web Lock exclusivo; sem a API, executa direto. */
async function withWebLock(name, work) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return work();
  return locks.request(name, { mode: "exclusive" }, () => work());
}

/** Grava com `add` (nunca sobrescreve): false se outra aba já gravou a chave; null sem IndexedDB. */
function addKeyIfAbsent(id, key) {
  return inStore("readwrite", (store) =>
    requestToPromise(store.add({ id, key, createdAt: Date.now() })).then(
      () => true,
      (err) => {
        if (err?.name === "ConstraintError") return false;
        throw err;
      },
    ),
  );
}

/**
 * Carrega a chave AES do aparelho, criando-a não extraível se ainda não existe (sob Web Lock, sem sobrescrever).
 *
 * @returns {Promise<CryptoKey|null>}
 */
async function loadOrCreateDeviceKey() {
  return withWebLock(DEVICE_KEY_LOCK, async () => {
    const existing = await loadKey(DEVICE_KEY_ID);
    if (existing) return existing;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const added = await addKeyIfAbsent(DEVICE_KEY_ID, key);
    // Quem perdeu a corrida (ou gravou sem trava) descarta a sua e usa a que ficou no banco.
    return added === null ? null : loadKey(DEVICE_KEY_ID);
  });
}

/**
 * Chave do aparelho, ou null se este navegador não consegue guardá-la. Falha não fica em cache.
 * @returns {Promise<CryptoKey|null>}
 */
export function getDeviceKey() {
  if (!devicePromise) {
    devicePromise = loadOrCreateDeviceKey()
      .catch(() => null)
      .then((key) => {
        if (!key) devicePromise = null;
        return key;
      });
  }
  return devicePromise;
}

/**
 * Valor cifrado pela chave do aparelho?
 * @param {unknown} value valor guardado
 * @returns {boolean}
 */
export function isSealed(value) {
  return Boolean(value && typeof value === "object" && value.sealed === SEALED_TAG && value.iv && value.ct);
}

/**
 * Referência de chave travada pela Senha Soberana?
 * @param {unknown} value valor guardado
 * @returns {boolean}
 */
export function isLocked(value) {
  return Boolean(value && typeof value === "object" && value.locked === LOCKED_TAG && value.kid);
}

/**
 * Cifra um valor JSON com a chave do aparelho. Sem chave disponível, devolve o valor como está.
 * @param {unknown} value valor serializável em JSON
 * @returns {Promise<unknown>} envelope `{ sealed, iv, ct }` ou o próprio valor
 */
export async function sealJson(value) {
  if (value == null || isSealed(value) || isLocked(value)) return value;
  const key = await getDeviceKey();
  if (!key) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return { sealed: SEALED_TAG, iv: toB64(iv), ct: toB64(ct) };
}

/**
 * Como `sealJson`, mas nunca devolve em claro: sem chave do aparelho, lança `KeystoreUnavailableError`.
 * Para o que é de outra pessoa (pedaço de guardião), que não pode ficar em claro nem como último recurso.
 * @param {unknown} value
 * @returns {Promise<{ sealed: string, iv: string, ct: string }>}
 */
export async function sealJsonStrict(value) {
  const key = await getDeviceKey();
  if (!key) throw new KeystoreUnavailableError();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { sealed: SEALED_TAG, iv: toB64(iv), ct: toB64(ct) };
}

/**
 * Cifra um segredo para gravar: já cifrado ou travado passa como está; em claro exige a chave do aparelho.
 * Nunca devolve segredo em claro: sem a chave, lança `KeystoreUnavailableError` e quem chama não grava nada.
 * @param {unknown} value segredo serializável em JSON (ou envelope já cifrado/travado)
 * @returns {Promise<unknown>} envelope `{ sealed, iv, ct }`, ou o envelope cifrado/travado recebido
 * @throws {KeystoreUnavailableError} sem chave do aparelho
 */
export async function sealAtRest(value) {
  if (value == null || isSealed(value) || isLocked(value)) return value;
  return sealJsonStrict(value);
}

/**
 * Abre um valor cifrado pelo aparelho; valor em claro passa direto; chave travada não abre aqui.
 * @param {unknown} value valor guardado (envelope ou em claro)
 * @returns {Promise<unknown>} valor aberto
 */
export async function openSealed(value) {
  if (isLocked(value)) throw new KeyLockedError();
  if (!isSealed(value)) return value;
  const key = await getDeviceKey();
  if (!key) throw new KeystoreUnavailableError();
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(value.iv) }, key, fromB64(value.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new KeystoreUnavailableError();
  }
}

/**
 * Pede ao navegador para não apagar os dados deste site sob pressão de espaço.
 * @returns {Promise<boolean>} se o armazenamento ficou persistente
 */
export async function requestPersistentStorage() {
  try {
    if (await globalThis.navigator?.storage?.persisted?.()) return true;
    return Boolean(await globalThis.navigator?.storage?.persist?.());
  } catch {
    return false;
  }
}

// ---- JSON no localStorage (guardiões, trava de chaves, saídas da conta, sementes) ----
// O que está guardado pode ter sido corrompido ou mexido à mão: aqui "mapa" é só objeto plano (nem array, nem
// primitivo, nem null) e qualquer outra coisa conta como vazia. Ler nunca apaga nem regrava; o valor corrompido só
// some quando uma gravação legítima o substitui. (Vive aqui, e não em módulo próprio, para não mexer no
// `SHELL_ASSETS` do `sw.js`; pode virar `storage-json.js` quando esse arquivo for liberado.)

/**
 * É um objeto plano (mapa ou registro)? Array, primitivo e null não são.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Lê um mapa do `localStorage`. JSON inválido, valor que não é objeto plano ou armazenamento indisponível devolvem
 * `fallback`. A chave `__proto__` é descartada: JSON a cria como chave própria, e ela não deve ir adiante.
 * @param {string} key
 * @param {*} [fallback] devolvido quando não há mapa (padrão: `{}`)
 * @returns {*} cópia do mapa lido, ou `fallback`
 */
export function readStoredRecord(key, fallback = {}) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    if (!isPlainRecord(parsed)) return fallback;
    return Object.fromEntries(Object.entries(parsed).filter(([name]) => name !== "__proto__"));
  } catch {
    return fallback;
  }
}

/**
 * Grava JSON no `localStorage`. Cota cheia ou armazenamento bloqueado viram `false`: quem chama não pode dar o
 * dado como guardado.
 * @param {string} key
 * @param {unknown} value
 * @returns {boolean} se gravou
 */
export function writeStoredJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Entrada própria de um mapa que é registro, ou null. Nomes do protótipo (`constructor`, `__proto__`…) não contam.
 * @param {Record<string, unknown>} map
 * @param {string} id
 * @returns {object|null}
 */
export function ownRecord(map, id) {
  return Object.hasOwn(map, id) && isPlainRecord(map[id]) ? map[id] : null;
}

/** Só para testes: esquece a chave do aparelho em memória. */
export function __resetKeystoreForTests() {
  devicePromise = null;
}
