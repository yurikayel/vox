/**
 * @file Em produção (origem https não-local) o cliente não sonda o loopback 127.0.0.1:3920/3921;
 * em localhost continua com os padrões de desenvolvimento.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as centralMemory from "../client/js/central-memory.js";
import { postToFirstAvailable } from "../client/js/central-memory-urls.js";
import { checkDesktopRelay } from "../client/js/peers-relay.js";
import { getSignalingCandidates } from "../client/js/webrtc-signaling-config.js";

const realLocation = globalThis.location;
const realFetch = globalThis.fetch;

/**
 * Roda `fn` com uma origem e um fetch falso que registra cada endereço chamado.
 * @param {string} hostname Host da página.
 * @param {(calls: string[]) => Promise<void>} fn Corpo do teste.
 */
async function withOrigin(hostname, fn) {
  const calls = [];
  globalThis.location = { hostname, protocol: "https:", hash: "#/", search: "" };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    throw new Error("sem rede");
  };
  localStorage.clear();
  try {
    await fn(calls);
  } finally {
    globalThis.location = realLocation;
    globalThis.fetch = realFetch;
  }
}

test("origem https de produção: memória central não chama 127.0.0.1", async () => {
  await withOrigin("vox.exemplo.org", async (calls) => {
    assert.deepEqual(centralMemory.getCentralMemoryUrls(), []);
    assert.equal(await postToFirstAvailable("/memory/sync", {}), null);
    assert.equal((await checkDesktopRelay()).online, false);
    assert.deepEqual(calls.filter((u) => u.includes("127.0.0.1")), []);
    assert.deepEqual(calls, []);
  });
});

test("origem de produção: servidor configurado explicitamente continua sendo usado", async () => {
  await withOrigin("vox.exemplo.org", async (calls) => {
    localStorage.setItem("vox-relay-http-url", "https://relay.exemplo.org");
    assert.deepEqual(centralMemory.getCentralMemoryUrls(), ["https://relay.exemplo.org"]);
    await postToFirstAvailable("/memory/sync", {});
    assert.ok(calls.length > 0 && calls.every((u) => u.startsWith("https://relay.exemplo.org")));
  });
});

test("origem de produção: sinalização descarta loopback; localhost mantém", async () => {
  const config = { signalingUrls: ["wss://sinal.exemplo.org", "ws://127.0.0.1:3921"] };
  await withOrigin("vox.exemplo.org", async () => {
    assert.deepEqual(getSignalingCandidates(config), ["wss://sinal.exemplo.org"]);
    assert.deepEqual(getSignalingCandidates({ signalingUrls: ["ws://127.0.0.1:3921"] }), []);
  });
  await withOrigin("localhost", async () => {
    assert.deepEqual(getSignalingCandidates(config), config.signalingUrls);
  });
});

test("localhost: padrões de desenvolvimento 3920 e 3921 permanecem", async () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    await withOrigin(host, async () => {
      const urls = centralMemory.getCentralMemoryUrls();
      assert.ok(urls.includes("http://127.0.0.1:3920"));
      assert.ok(urls.includes("http://127.0.0.1:3921"));
    });
  }
});
