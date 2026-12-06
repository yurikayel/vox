/**
 * @file Token de retomada do `peerId` no cliente de sinalização: guardar o do próprio par, reenviá-lo ao
 * reconectar, esquecê-lo ao trocar de `peerId` e fechar o socket quando o relay recusa por `peer_id_in_use`.
 * Exercita `webrtc-signaling-ws.js` com `WebSocket` falso (os mesmos dublês de `cov-t7-webrtc-signaling.test.js`).
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as sig from "../client/js/webrtc-signaling-ws.js";
import * as state from "../client/js/webrtc-peer-state.js";
import { FakeWebSocket, installRtcGlobals } from "./helpers/cov-t7-rtc-fakes.mjs";

const CONFIG = { signalingUrls: ["ws://um.test"], nostrSignaling: { enabled: false }, stun: [], turn: [], maxRtcPeers: 2 };
let restore;
let savedEnv;

beforeEach(() => {
  restore = installRtcGlobals();
  savedEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "dev";
  state.setConfigCache({ ...CONFIG });
  localStorage.clear();
});
afterEach(() => {
  sig.disconnectWebRtc();
  state.setConfigCache(null);
  state.setCurrentPeerId(null);
  process.env.NODE_ENV = savedEnv;
  restore();
});

/** Liga o par, abre o socket e devolve-o. */
async function ligar(peerId, url = null) {
  await sig.initWebRtc(peerId, url);
  const ws = FakeWebSocket.all.at(-1);
  ws.open();
  return ws;
}

/** Entrega ao cliente uma mensagem do relay. */
function receber(ws, msg) {
  ws.onmessage({ data: JSON.stringify(msg) });
}

test("o token do `registered` do próprio par volta no registro seguinte", async () => {
  const ws = await ligar("rt-a");
  assert.equal("resumeToken" in ws.sent[0], false, "primeiro registro não leva token");
  receber(ws, { type: "registered", peerId: "rt-a", peers: [], addressMap: {}, resumeToken: "tok-1" });
  const novo = await ligar("rt-a", "ws://custom.test");
  assert.equal(novo.sent[0].resumeToken, "tok-1");
});

test("o token de um `registered` de outro peerId não é guardado", async () => {
  const ws = await ligar("rt-b");
  receber(ws, { type: "registered", peerId: "outro", peers: [], addressMap: {}, resumeToken: "tok-alheio" });
  const novo = await ligar("rt-b", "ws://custom.test");
  assert.equal("resumeToken" in novo.sent[0], false);
});

test("trocar de peerId esquece o token", async () => {
  const ws = await ligar("rt-c");
  receber(ws, { type: "registered", peerId: "rt-c", peers: [], addressMap: {}, resumeToken: "tok-c" });
  const outro = await ligar("rt-d", "ws://custom.test");
  assert.equal("resumeToken" in outro.sent[0], false, "o token do par antigo não vaza para o novo");
});

test("peer_id_in_use fecha o socket para a reconexão com espera tentar de novo", async () => {
  const ws = await ligar("rt-e");
  receber(ws, { type: "error", error: "peer_id_in_use", peerId: "rt-e" });
  assert.equal(ws.readyState, FakeWebSocket.CLOSED);
});

test("outro erro do relay não fecha o socket", async () => {
  const ws = await ligar("rt-f");
  receber(ws, { type: "error", error: "internal_error", peerId: "rt-f" });
  assert.equal(ws.readyState, FakeWebSocket.OPEN);
});
