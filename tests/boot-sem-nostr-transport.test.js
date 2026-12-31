/**
 * @file PM-01: o transporte de sinalização Nostr (`nostr-transport.js` e `nostr-event.js`) sai do grafo estático de boot.
 * `webrtc-signaling-ws.js` carrega o módulo sob demanda via `import()`; os 2 módulos seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { staticModules } from "../scripts/shell-graph.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { installRtcGlobals, FakeWebSocket } from "./helpers/cov-t7-rtc-fakes.mjs";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";
import * as sig from "../client/js/webrtc-signaling-ws.js";
import * as state from "../client/js/webrtc-peer-state.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = [
  "js/nostr-transport.js",
  "js/nostr-event.js",
];

const BASE_CONFIG = {
  signalingUrls: ["ws://ws.test"],
  nostrSignaling: { enabled: true, room: "sala-lazy", maxRelays: 1 },
  nostrRelays: ["wss://relay.lazy.test"],
  stun: [],
  turn: [],
  maxRtcPeers: 2,
};

test("o grafo estático de app.js não inclui nostr-transport nem nostr-event", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo Nostr voltou ao boot estático",
  );
});

test("os 2 módulos Nostr seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo Nostr saiu do SHELL_ASSETS",
  );
});

test("webrtc-signaling-ws.js carrega nostr-transport.js por import() e não o importa estaticamente", () => {
  const src = fs.readFileSync(path.join(client, "js", "webrtc-signaling-ws.js"), "utf8");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter((s) => s.includes("nostr-transport.js")),
    [],
    "webrtc-signaling-ws.js não deve importar nostr-transport.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(src, { static: false }).filter((s) => s.includes("nostr-transport.js")),
    ["./nostr-transport.js"],
    "webrtc-signaling-ws.js deve carregar nostr-transport.js por import()",
  );
});

test("falha na carga de nostr-transport preserva WebSocket e permite tentar novamente", async () => {
  const restore = installRtcGlobals();
  const savedEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "dev";
  state.setConfigCache({ ...BASE_CONFIG });
  let tentativas = 0;
  let iniciados = 0;
  const restaura = sig.useNostrLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return {
      DEFAULT_ROOM: "sala-padrao",
      createNostrTransport: () => ({ start: () => { iniciados += 1; }, stop() {} }),
    };
  });
  try {
    await sig.initWebRtc("peer-lazy-1");
    await drainMicrotasks(20);
    assert.equal(tentativas, 1);
    assert.equal(state.getNostrTransport(), null);
    assert.ok(FakeWebSocket.all.some((w) => w.url === "ws://ws.test"), "WebSocket segue funcionando");

    await sig.initWebRtc("peer-lazy-1");
    await waitUntil(() => iniciados === 1);
    assert.equal(tentativas, 2);
    assert.notEqual(state.getNostrTransport(), null);
  } finally {
    sig.disconnectWebRtc();
    state.setConfigCache(null);
    state.setCurrentPeerId(null);
    restaura();
    process.env.NODE_ENV = savedEnv;
    restore();
  }
});

test("disconnectWebRtc durante carga de nostr-transport não liga o transporte depois", async () => {
  const restore = installRtcGlobals();
  const savedEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "dev";
  state.setConfigCache({ ...BASE_CONFIG });
  let resolver = null;
  let iniciados = 0;
  const restaura = sig.useNostrLoaderForTests(() => new Promise((resolve) => { resolver = resolve; }));
  try {
    await sig.initWebRtc("peer-lazy-2");
    await waitUntil(() => resolver !== null);
    sig.disconnectWebRtc();
    resolver({
      DEFAULT_ROOM: "sala-padrao",
      createNostrTransport: () => ({ start: () => { iniciados += 1; }, stop() {} }),
    });
    await drainMicrotasks(20);
    assert.equal(iniciados, 0);
    assert.equal(state.getNostrTransport(), null);
  } finally {
    sig.disconnectWebRtc();
    state.setConfigCache(null);
    state.setCurrentPeerId(null);
    restaura();
    process.env.NODE_ENV = savedEnv;
    restore();
  }
});
