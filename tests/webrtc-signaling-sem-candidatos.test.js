/**
 * @file Sem candidatos de sinalização WebSocket (ex.: produção sem servidor configurado), `connectSignaling`
 * e `handleSignalingSocketClose` não abrem `new WebSocket("")` nem entram em loop de reconexão de 300 ms.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as sig from "../client/js/webrtc-signaling-ws.js";
import * as state from "../client/js/webrtc-peer-state.js";
import { FakeWebSocket, installRtcGlobals } from "./helpers/cov-t7-rtc-fakes.mjs";

const realLocation = globalThis.location;
let restore;
let savedEnv;

beforeEach(() => {
  restore = installRtcGlobals();
  savedEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "dev";
  globalThis.location = { hostname: "vox.exemplo.org", protocol: "https:", hash: "#/", search: "" };
  localStorage.clear();
});

afterEach(() => {
  sig.disconnectWebRtc();
  state.setConfigCache(null);
  state.setCurrentPeerId(null);
  globalThis.location = realLocation;
  process.env.NODE_ENV = savedEnv;
  restore();
});

test("produção sem candidatos WS: initWebRtc não chama WebSocket('') nem agenda reconexão", async () => {
  const dialed = [];
  globalThis.WebSocket = class StrictWs extends FakeWebSocket {
    constructor(url) {
      dialed.push(url);
      if (!url) throw new SyntaxError("Failed to construct 'WebSocket': The URL '' is invalid.");
      super(url);
    }
  };
  state.setConfigCache({ signalingUrls: ["ws://127.0.0.1:3921"], nostrSignaling: { enabled: false }, stun: [], turn: [] });
  await sig.initWebRtc("peer-prod-sem-ws");
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(dialed, []);
  assert.equal(state.getReconnectTimer(), null);
  assert.equal(state.getSignalingWs(), null);
});

test("fechamento de socket quando não restam candidatos não agenda reconexão", async () => {
  state.setConfigCache({ signalingUrls: ["wss://sinal.exemplo.org"], nostrSignaling: { enabled: false }, stun: [], turn: [] });
  await sig.initWebRtc("peer-prod-close");
  await Promise.resolve();
  await Promise.resolve();
  const ws = FakeWebSocket.all.at(-1);
  assert.ok(ws);
  ws.open();
  state.setConfigCache({ signalingUrls: ["ws://127.0.0.1:3921"], nostrSignaling: { enabled: false }, stun: [], turn: [] });
  ws.onclose();
  assert.equal(state.getReconnectTimer(), null);
  assert.equal(state.getSignalingWs(), null);
});
