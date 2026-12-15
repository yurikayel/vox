/**
 * Setup de ambiente e mocks globais para execução dos testes unitários em Node.js.
 */

class MockLocalStorage {
  constructor() {
    this.store = new Map();
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
  get length() {
    return this.store.size;
  }
  key(index) {
    return [...this.store.keys()][index] ?? null;
  }
}

class MockLockManager {
  constructor() {
    /** @type {Map<string, Promise<void>>} */
    this.tails = new Map();
  }

  /**
   * @param {string} name
   * @param {object|(() => Promise<unknown>)} optionsOrFn
   * @param {() => Promise<unknown>} [maybeFn]
   */
  async request(name, optionsOrFn, maybeFn) {
    const fn = typeof optionsOrFn === "function" ? optionsOrFn : maybeFn;
    if (!fn) throw new TypeError("MockLockManager.request: callback ausente");
    // `ifAvailable`, como na API real: com a trava presa, chama o callback com `null` na hora, sem entrar na fila.
    if (optionsOrFn?.ifAvailable && this.held?.has(name)) return fn(null);
    this.held = this.held || new Set();
    const prev = this.tails.get(name) || Promise.resolve();
    let release;
    const slot = new Promise((resolve) => {
      release = resolve;
    });
    this.tails.set(name, prev.then(() => slot));
    await prev;
    this.held.add(name);
    try {
      return await fn({ name });
    } finally {
      this.held.delete(name);
      release();
    }
  }
}

class MockBroadcastChannel {
  static channels = new Map();

  constructor(name) {
    this.name = name;
    if (!MockBroadcastChannel.channels.has(name)) {
      MockBroadcastChannel.channels.set(name, new Set());
    }
    MockBroadcastChannel.channels.get(name).add(this);
    this.onmessage = null;
  }

  postMessage(data) {
    const set = MockBroadcastChannel.channels.get(this.name);
    if (set) {
      for (const ch of set) {
        if (ch !== this && typeof ch.onmessage === "function") {
          ch.onmessage({ data });
        }
      }
    }
  }

  close() {
    const set = MockBroadcastChannel.channels.get(this.name);
    if (set) set.delete(this);
  }
}

export class MockIndexedDBStore {
  constructor() {
    this.map = new Map();
  }
  get(key) {
    const req = { onsuccess: null, onerror: null, result: this.map.get(key) || null };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  }
  put(entry) {
    this.map.set(entry.id, entry);
    const req = { onsuccess: null, onerror: null };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  }
  add(entry) {
    const req = { onsuccess: null, onerror: null, error: null };
    const dup = this.map.has(entry.id);
    if (!dup) this.map.set(entry.id, entry);
    else req.error = Object.assign(new Error("Key already exists"), { name: "ConstraintError" });
    queueMicrotask(() => (dup ? req.onerror && req.onerror() : req.onsuccess && req.onsuccess()));
    return req;
  }
  getAll() {
    const req = { onsuccess: null, onerror: null, result: Array.from(this.map.values()) };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  }
  clear() {
    this.map.clear();
    const req = { onsuccess: null, onerror: null };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  }
  delete(key) {
    this.map.delete(key);
    const req = { onsuccess: null, onerror: null };
    queueMicrotask(() => req.onsuccess && req.onsuccess());
    return req;
  }
  createIndex() {}
  index() {
    return this;
  }
}

export const mockStores = new Map();

export const mockDB = {
  close() {},
  objectStoreNames: {
    contains: (name) => mockStores.has(name),
  },
  createObjectStore: (name) => {
    const s = new MockIndexedDBStore();
    mockStores.set(name, s);
    return s;
  },
  transaction: (storeName) => {
    if (!mockStores.has(storeName)) {
      mockStores.set(storeName, new MockIndexedDBStore());
    }
    const store = mockStores.get(storeName);
    const tx = {
      objectStore: () => store,
      oncomplete: null,
      onerror: null,
    };
    queueMicrotask(() => tx.oncomplete && tx.oncomplete());
    return tx;
  },
};

export function setupBrowserGlobals() {
  if (!globalThis.localStorage) {
    globalThis.localStorage = new MockLocalStorage();
  }
  if (!globalThis.window) {
    globalThis.window = globalThis;
  }
  globalThis.BroadcastChannel = MockBroadcastChannel;
  if (!globalThis.navigator) {
    globalThis.navigator = {
      connection: { type: "wifi", saveData: false },
    };
  }
  if (!globalThis.navigator.locks) {
    globalThis.navigator.locks = new MockLockManager();
  }
  if (!globalThis.location) {
    globalThis.location = { hash: "#/" };
  }
  if (!globalThis.window.indexedDB) {
    globalThis.window.indexedDB = {
      open: () => {
        const req = {
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          result: mockDB,
        };
        queueMicrotask(() => {
          if (req.onupgradeneeded) {
            req.onupgradeneeded({ target: { result: mockDB } });
          }
          if (req.onsuccess) req.onsuccess({ target: { result: mockDB } });
        });
        return req;
      },
    };
  }
}

process.env.NODE_ENV = "test";
setupBrowserGlobals();
