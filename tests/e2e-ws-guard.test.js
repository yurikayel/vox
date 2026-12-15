/**
 * @file Testes de scripts/e2e-ws-guard.mjs (PM-99): o que fica de fora da guarda, a ponte para o relay local e a recusa.
 * Usa um contexto e uma rota falsos no lugar do Playwright e o relay Nostr efêmero de verdade.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWsUrl, isLoopbackWsUrl, bridgeWebSocket, guardExternalWebSockets } from "../scripts/e2e-ws-guard.mjs";
import { startEphemeralNostrRelay } from "../scripts/nostr-ephemeral-relay.mjs";

/**
 * Rota falsa no formato do `WebSocketRoute` do Playwright.
 * @param {string} url Endereço que a página abriu.
 * @returns {object} Rota com o que foi enviado à página e se ela foi fechada.
 */
function fakeRoute(url) {
  const route = { sent: [], closed: null, onMsg: null, onCls: null };
  route.url = () => url;
  route.send = (m) => route.sent.push(m);
  route.close = async (opts = {}) => { route.closed = opts; };
  route.onMessage = (fn) => { route.onMsg = fn; };
  route.onClose = (fn) => { route.onCls = fn; };
  return route;
}

/**
 * Espera até a condição valer ou o prazo acabar.
 * @param {() => boolean} cond Condição.
 * @param {number} [ms=3000] Prazo.
 * @returns {Promise<void>}
 */
async function until(cond, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("prazo esgotado");
    await new Promise((r) => setTimeout(r, 20));
  }
}

test("e2e-ws-guard - loopback fica de fora; relay público entra na guarda", () => {
  for (const url of ["ws://127.0.0.1:1", "ws://localhost:3921/", "ws://[::1]:9000"]) assert.equal(isLoopbackWsUrl(url), true, url);
  for (const url of ["wss://relay.damus.io", "wss://relay.vox-e2e.test/", "ws://10.0.0.2:80", "lixo"]) assert.equal(isLoopbackWsUrl(url), false, url);
});

test("e2e-ws-guard - normalizeWsUrl trata 'wss://x' e 'wss://x/' como o mesmo e devolve '' para lixo", () => {
  assert.equal(normalizeWsUrl("wss://relay.vox-e2e.test"), normalizeWsUrl("wss://relay.vox-e2e.test/"));
  assert.equal(normalizeWsUrl("não é url"), "");
});

test("e2e-ws-guard - endereço fora da ponte é recusado e anotado; predicado deixa loopback passar", async () => {
  let registered = null;
  const context = { routeWebSocket: async (match, handler) => { registered = { match, handler }; } };
  const debug = [];
  const externalHits = [];
  await guardExternalWebSockets(context, { bridges: {}, debug, externalHits });
  assert.equal(registered.match(new URL("ws://127.0.0.1:5000")), false);
  assert.equal(registered.match(new URL("wss://nos.lol")), true);
  const route = fakeRoute("wss://nos.lol/");
  await registered.handler(route);
  assert.equal(route.closed.code, 1008);
  assert.deepEqual(externalHits, ["wss://nos.lol/"]);
  assert.deepEqual(debug, ["ws-blocked:wss://nos.lol/"]);
});

test("e2e-ws-guard - a ponte leva REQ e EVENT ao relay local e devolve o EVENT à página", async () => {
  const relay = await startEphemeralNostrRelay();
  try {
    const route = fakeRoute("wss://relay.vox-e2e.test/");
    bridgeWebSocket(route, relay.url);
    route.onMsg(JSON.stringify(["REQ", "s1", { kinds: [25050], "#t": ["sala"] }]));
    const event = { id: "a".repeat(64), pubkey: "b".repeat(64), kind: 25050, tags: [["t", "sala"]], content: "{}" };
    route.onMsg(JSON.stringify(["EVENT", event]));
    await until(() => route.sent.some((m) => JSON.parse(m)[0] === "EVENT"));
    assert.equal(relay.getStats().events, 1);
    assert.deepEqual(JSON.parse(route.sent.find((m) => JSON.parse(m)[0] === "EVENT"))[2], event);
    route.onCls();
  } finally {
    await relay.close();
  }
});
