/**
 * Service Worker — a versão nova é instalada com os arquivos dela.
 * Roda o `client/sw.js` de verdade numa sandbox `node:vm`, com um Cache API falso que guarda os corpos e um servidor falso
 * que troca de versão no meio. Confere que a instalação não aceita, sem conferir com o servidor, a cópia do cache HTTP do
 * navegador, e que grava tudo ou nada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const BASE = "https://vox.test/vox/";
const source = fs.readFileSync(new URL("../client/sw.js", import.meta.url), "utf8");
const CACHE_NAME = source.match(/const CACHE_NAME = "([^"]+)"/)[1];

const urlOf = (request) => new URL(typeof request === "string" ? request : request.url, BASE).href;

/** Pedido falso: o de verdade, no Node, não resolve caminho relativo. */
class FakeRequest {
  constructor(url, init = {}) {
    this.url = urlOf(url);
    this.method = "GET";
    this.cache = init.cache || "default";
  }
}

/** Cache API falso: `addAll` grava tudo ou nada, e `match` sem `cacheName` procura em todos, na ordem de criação. */
function createCaches(network) {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      put: async (request, response) => { store.set(urlOf(request), response); },
      addAll: async (requests) => {
        const found = await Promise.all(requests.map(async (request) => [urlOf(request), await network(request)]));
        if (found.some(([, response]) => response.status !== 200)) throw new TypeError("addAll falhou");
        found.forEach(([url, response]) => store.set(url, response));
      },
    };
  };
  const match = async (request, { cacheName } = {}) => {
    const searched = cacheName ? [stores.get(cacheName)] : [...stores.values()];
    return searched.find((store) => store?.has(urlOf(request)))?.get(urlOf(request));
  };
  return { stores, api: { open, match, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) } };
}

/** Carrega o SW com um servidor falso (`server.version`, `server.fails`) e um cache HTTP ainda no prazo (`httpCache`). */
function loadServiceWorker() {
  const listeners = {};
  const server = { version: "nova", fails: new Set(), requests: [], httpCache: new Map() };
  const network = async (request) => {
    const url = urlOf(request);
    const fromHttpCache = (request.cache ?? "default") === "default" && server.httpCache.get(url);
    if (fromHttpCache) return { status: 200, body: fromHttpCache, clone() { return this; } };
    server.requests.push(url);
    if (server.fails.has(url)) throw new TypeError("sem rede");
    return { status: 200, body: server.version, clone() { return this; } };
  };
  const { stores, api } = createCaches(network);
  const self = {
    location: { origin: new URL(BASE).origin },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => { server.skipped = true; },
  };
  vm.runInNewContext(source, { URL, console, self, caches: api, fetch: network, Request: FakeRequest }, { filename: "sw.js" });
  const install = () => {
    let done;
    listeners.install({ waitUntil: (promise) => { done = promise; } });
    return done;
  };
  const get = async (path) => {
    let response;
    listeners.fetch({ request: new FakeRequest(path), respondWith: (promise) => { response = promise; } });
    const { body } = await response;
    await new Promise((resolve) => setImmediate(resolve));
    return body;
  };
  return { server, stores, install, get };
}

test("a instalação confere com o servidor a cópia ainda no prazo do cache HTTP do navegador", async () => {
  const { server, stores, install } = loadServiceWorker();
  server.httpCache.set(urlOf("./js/app.js"), "antiga");
  await install();
  assert.equal(stores.get(CACHE_NAME).get(urlOf("./js/app.js")).body, "nova");
});

test("instalação que falha no meio não grava nada nem assume; a tentativa seguinte completa", async () => {
  const { server, stores, install } = loadServiceWorker();
  server.fails.add(urlOf("./js/sky-theme.js"));
  await assert.rejects(install());
  assert.equal(stores.get(CACHE_NAME).size, 0);
  assert.equal(server.skipped, undefined, "a versão incompleta não assume");
  server.fails.clear();
  await install();
  assert.ok(stores.get(CACHE_NAME).has(urlOf("./js/sky-theme.js")));
  assert.equal(server.skipped, true);
});

test("config/signaling.json continua rede primeiro e guarda a última cópia para quando não há rede", async () => {
  const { server, install, get } = loadServiceWorker();
  await install();
  server.version = "seguinte";
  assert.equal(await get("./config/signaling.json"), "seguinte");
  server.fails.add(urlOf("./config/signaling.json"));
  assert.equal(await get("./config/signaling.json"), "seguinte");
});
