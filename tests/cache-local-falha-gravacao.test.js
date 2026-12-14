/**
 * Cache local (IndexedDB): falha de abertura não envenena `openDB`, e falha de gravação de post/DM chega ao chamador
 * (retorno falso) e à interface (evento `vox:storage-failed`) em vez de ser tratada como gravação feita.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const dbUrl = new URL("../client/js/cache-node-db.js", import.meta.url).href;

/** Banco falso: `state.mode` decide se a escrita confirma, dá erro ou aborta (espaço cheio). */
const state = { mode: "ok" };

function fakeIdb() {
  const writes = [];
  const db = {
    objectStoreNames: { contains: () => true },
    onversionchange: null,
    transaction() {
      const tx = {
        error: state.mode === "ok" ? null : new Error("QuotaExceededError"),
        objectStore: () => ({
          get() {
            const r = { result: undefined };
            queueMicrotask(() => r.onsuccess?.({ target: r }));
            return r;
          },
          put(v) {
            writes.push(v);
            queueMicrotask(() => {
              if (state.mode === "ok") tx.oncomplete?.();
              else if (state.mode === "abort") tx.onabort?.();
              else tx.onerror?.();
            });
          },
          delete(id) {
            writes.push({ deleted: id });
            queueMicrotask(() => (state.mode === "ok" ? tx.oncomplete?.() : tx.onabort?.()));
          },
        }),
      };
      return tx;
    },
  };
  return { db, writes };
}

/** Prazo de cada teste de gravação: contra o código antigo a gravação abortada nunca resolve, e o corredor de testes reprova por tempo em vez de travar (sem espera fixa no teste). */
const GRAVACAO_TIMEOUT_MS = 1500;

/** Instala `window.indexedDB` e devolve o restaurador. */
function install(openImpl) {
  const prev = globalThis.window.indexedDB;
  globalThis.window.indexedDB = { open: openImpl };
  return () => { globalThis.window.indexedDB = prev; };
}

/** `open` que responde sucesso com o banco dado. */
const openOk = (db) => () => {
  const req = {};
  queueMicrotask(() => { req.onsuccess?.({ target: { result: db } }); });
  return req;
};

test("openDB: falha de abertura não fica em cache e a próxima chamada tenta de novo", async () => {
  const { db } = fakeIdb();
  let calls = 0;
  const restore = install(() => {
    calls += 1;
    const req = { error: new Error("blocked") };
    const n = calls;
    queueMicrotask(() => (n === 1 ? req.onerror?.() : req.onsuccess?.({ target: { result: db } })));
    return req;
  });
  try {
    const { openDB } = await import(`${dbUrl}?reabrir`);
    await assert.rejects(openDB(), /blocked/);
    assert.equal(await openDB(), db, "a segunda tentativa deve abrir de verdade");
    assert.equal(calls, 2);
  } finally { restore(); }
});

for (const mode of ["error", "abort"]) {
  test(`saveLocalPost: transação com ${mode} devolve false e avisa a interface`, { timeout: GRAVACAO_TIMEOUT_MS }, async () => {
    state.mode = mode;
    const { db } = fakeIdb();
    const restore = install(openOk(db));
    const seen = [];
    const prevDispatch = globalThis.window.dispatchEvent;
    globalThis.window.dispatchEvent = (e) => { if (e.type === "vox:storage-failed") seen.push(e.detail.kind); return true; };
    try {
      const { saveLocalPost } = await import("../client/js/cache-node-posts.js");
      const ok = await saveLocalPost({ id: `p-${mode}`, type: "post", author: "vx_a", ts: 1, text: "oi" });
      assert.equal(ok, false);
      assert.deepEqual(seen, ["post"]);
    } finally {
      globalThis.window.dispatchEvent = prevDispatch;
      restore();
    }
  });

  test(`saveDmMessage: transação com ${mode} devolve false e avisa a interface`, { timeout: GRAVACAO_TIMEOUT_MS }, async () => {
    state.mode = mode;
    const { db } = fakeIdb();
    const restore = install(openOk(db));
    const seen = [];
    const prevDispatch = globalThis.window.dispatchEvent;
    globalThis.window.dispatchEvent = (e) => { if (e.type === "vox:storage-failed") seen.push(e.detail.kind); return true; };
    try {
      const { saveDmMessage } = await import("../client/js/cache-node-dm.js");
      const ok = await saveDmMessage({ id: `m-${mode}`, peerAddress: "vx_b", text: "oi" });
      assert.equal(ok, false);
      assert.deepEqual(seen, ["dm"]);
    } finally {
      globalThis.window.dispatchEvent = prevDispatch;
      restore();
    }
  });
}
