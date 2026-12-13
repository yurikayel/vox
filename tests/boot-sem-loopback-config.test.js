/**
 * @file O arquivo de sinalização publicado não lista loopback: em produção nenhuma URL 127.0.0.1 chega a ser candidata;
 * em localhost o endereço de desenvolvimento continua entrando pela leitura da configuração.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSignalingConfig, getSignalingCandidates } from "../client/js/webrtc-signaling-config.js";
import { setConfigCache } from "../client/js/webrtc-peer-state.js";

const SHIPPED = readFileSync(new URL("../client/config/signaling.json", import.meta.url), "utf8");
const LOOPBACK = /(127(?:\.\d{1,3}){3}|localhost|\[::1\])/i;
const realLocation = globalThis.location;
const realFetch = globalThis.fetch;

/**
 * Roda `fn` com a origem dada e o arquivo publicado servido por um fetch falso.
 * @param {string} hostname Host da página.
 * @param {(calls: string[]) => Promise<void>} fn Corpo do teste.
 */
async function withOrigin(hostname, fn) {
  const calls = [];
  globalThis.location = { hostname, protocol: "https:", hash: "#/", search: "" };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => JSON.parse(SHIPPED) };
  };
  localStorage.clear();
  setConfigCache(null);
  try {
    await fn(calls);
  } finally {
    globalThis.location = realLocation;
    globalThis.fetch = realFetch;
    setConfigCache(null);
  }
}

test("arquivo de sinalização publicado não contém endereço de loopback", () => {
  assert.doesNotMatch(SHIPPED, LOOPBACK);
});

test("produção: candidatos de sinalização lidos do arquivo não têm loopback", async () => {
  await withOrigin("yurikayel.github.io", async (calls) => {
    const config = await loadSignalingConfig();
    const candidates = getSignalingCandidates(config);
    assert.ok(candidates.length > 0);
    assert.deepEqual(candidates.filter((u) => LOOPBACK.test(u)), []);
    assert.deepEqual(calls.filter((u) => LOOPBACK.test(u)), []);
  });
});

test("localhost: o loopback de desenvolvimento continua entre os candidatos", async () => {
  for (const host of ["localhost", "127.0.0.1"]) {
    await withOrigin(host, async () => {
      const config = await loadSignalingConfig();
      assert.ok(getSignalingCandidates(config).includes("ws://127.0.0.1:3921"), host);
    });
  }
});
