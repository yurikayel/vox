/**
 * @file AppSec: o teto de tamanho vale antes do `JSON.parse` nos dois canais de dados (gossip e DM). Um par que manda
 * um texto enorme não pode obrigar o aparelho a analisá-lo antes de a mensagem ser descartada.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as conn from "../client/js/webrtc-connection.js";
import * as state from "../client/js/webrtc-peer-state.js";
import { onVoxMessage, onDmMessage } from "../client/js/webrtc-messaging.js";
import { FakeWebSocket, installRtcGlobals } from "./helpers/cov-t7-rtc-fakes.mjs";

const OVER = 1024 * 1024 + 1;
let restore;

beforeEach(() => {
  restore = installRtcGlobals();
  const ws = new FakeWebSocket("ws://sinal.test");
  ws.readyState = FakeWebSocket.OPEN;
  state.setSignalingWs(ws);
  state.setCurrentPeerId("peer-m");
  state.setConfigCache({ stun: ["stun:s.test"], turn: [] });
});
afterEach(() => {
  for (const id of [...state.peerConnections.keys()]) conn.closePeerConnection(id, true);
  state.setSignalingWs(null);
  state.setConfigCache(null);
  onVoxMessage(null);
  onDmMessage(null);
  restore();
});

/** Conta as chamadas de `JSON.parse` durante `fn`. */
function countParses(fn) {
  const real = JSON.parse;
  let n = 0;
  JSON.parse = (...a) => { n += 1; return real(...a); };
  try { fn(); } finally { JSON.parse = real; }
  return n;
}

test("canal de gossip: texto acima do teto não chega ao JSON.parse nem ao handler", async () => {
  const got = [];
  onVoxMessage((m) => got.push(m));
  const entry = await conn.createPeerConnection("peer-x", true);
  const big = `{"type":"x","pad":"${"a".repeat(OVER)}"}`;
  assert.equal(countParses(() => entry.dc.onmessage({ data: big })), 0);
  assert.equal(got.length, 0);
  entry.dc.onmessage({ data: '{"type":"ok"}' });
  assert.equal(got.length, 1);
});

test("canal de DM: texto acima do teto não chega ao JSON.parse nem ao handler", async () => {
  const got = [];
  onDmMessage((e) => got.push(e));
  const entry = await conn.createPeerConnection("peer-y", true);
  const big = `{"type":"DM","envelope":{"pad":"${"a".repeat(OVER)}"}}`;
  assert.equal(countParses(() => entry.dmDc.onmessage({ data: big })), 0);
  assert.equal(got.length, 0);
  entry.dmDc.onmessage({ data: '{"type":"DM","envelope":{"v":1}}' });
  assert.equal(got.length, 1);
});
