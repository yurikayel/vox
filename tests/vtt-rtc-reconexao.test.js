/**
 * @file Reconexão do enlace P2P da Mesa: depois que o canal de um jogador cai, o transporte do jogador volta a ofertar
 * sozinho (sem esperar tráfego), o canal reabre e a mesa volta a entregar mensagens do Mestre.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRtcVttTransport } from "../client/js/dungeon/vtt-rtc-transport.js";
import { createFakeRtcNetwork, createFakeSignalingHub } from "./helpers/fake-rtc.js";
import { waitUntil } from "./helpers/wait-until.js";

/** Mestre e jogador sobre RTC falso; `events` registra os estados do jogador. */
function makeTable(extra = {}) {
  const rtc = createFakeRtcNetwork();
  const hub = createFakeSignalingHub();
  const events = [];
  const gm = createRtcVttTransport({ peerId: "gm", initiate: false, signaling: hub.connect("gm"), createPeerConnection: rtc.createPeerConnection });
  const ana = createRtcVttTransport({
    peerId: "ana", initiate: true, signaling: hub.connect("ana"), createPeerConnection: rtc.createPeerConnection,
    onStatus: (id, s) => events.push(s), ...extra,
  });
  return { rtc, hub, events, gm, ana };
}

test("canal que caiu depois de aberto: o jogador reoferta sozinho e a mesa volta a entregar", async () => {
  const { rtc, events, gm, ana } = makeTable({ reconnectDelayMs: 0 });
  const received = [];
  ana.onMessage((m) => received.push(m.n));
  ana.connect("gm");
  assert.ok(await waitUntil(() => events.includes("open")), "abriu a primeira vez");

  rtc.log.channels[0].close();
  assert.ok(await waitUntil(() => events.filter((s) => s === "open").length === 2), `reabriu sem tráfego do jogador (estados: ${events})`);

  gm.send("ana", { kind: "COMMIT_OP", n: 7 });
  assert.ok(await waitUntil(() => received.includes(7)), "o Mestre volta a alcançar o jogador");
  ana.close();
  gm.close();
});

test("fechar o transporte de propósito não reconecta", async () => {
  const { events, gm, ana } = makeTable({ reconnectDelayMs: 0 });
  ana.connect("gm");
  assert.ok(await waitUntil(() => events.includes("open")));
  ana.close();
  await waitUntil(() => false, 50);
  assert.equal(events.filter((s) => s === "open").length, 1, "sem reabertura após close()");
  gm.close();
});
