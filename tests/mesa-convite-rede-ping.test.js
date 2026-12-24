/**
 * @file A sinalização da mesa do convite não morre por silêncio. O relay fecha o socket 600 s depois do último quadro do
 * cliente, e depois do encontro o jogo passa só pelo canal de dados: sem ping, uns 10 min depois da última entrada, com
 * a mesa em jogo, Mestre e jogadores perdiam a sinalização e quem chegasse (ou recarregasse) ficava esperando um Mestre
 * que já não estava no nó. Com `wake`, o cliente manda `{type: "ping"}` a cada 4 min depois do `registered`; sem `wake`
 * (flag de laboratório), nada muda. Nó falso com o prazo de silêncio do relay e relógio falso: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import * as signalingClient from "../client/js/dungeon/vtt-signaling-client.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";
import { createFakeSignalingNode } from "./helpers/fake-signaling-node.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

const EMPTY = { getItem: () => null };
const flush = () => drainMicrotasks(200);
/** Silêncio que o relay tolera (`DEFAULT_IDLE_TIMEOUT` em `relay/signaling.py`). */
const RELAY_IDLE_MS = 600_000;
const MINUTE = 60_000;
const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });

/** Relógio falso com tempo: cada prazo vence em `agora + ms`; `advance(ate)` vai até o instante `ate` (absoluto), disparando os vencidos em ordem. */
function timeline() {
  let now = 0;
  const timers = [];
  const next = (until) => timers.filter((t) => t.live && t.at <= until).sort((a, b) => a.at - b.at)[0];
  return {
    timers,
    now: () => now,
    live: () => timers.filter((t) => t.live),
    schedule: (fn, ms) => { const t = { fn, ms, at: now + ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    advance(until) {
      for (let t = next(until); t; t = next(until)) { now = t.at; t.live = false; t.fn(); }
      now = until;
    },
  };
}

/** Prazo de silêncio do relay sobre o nó falso: cada quadro do cliente renova; passou de 600 s, o nó derruba o socket. */
function relayIdle(node, clock) {
  const last = new Map();
  const send = node.WebSocket.prototype.send;
  node.WebSocket.prototype.send = function sendAndTouch(text) { last.set(this, clock.now()); return send.call(this, text); };
  return () => node.sockets.filter((s) => !s.closed && last.has(s) && clock.now() - last.get(s) >= RELAY_IDLE_MS).forEach((s) => node.drop(s));
}

const network = (node, clock, rtc) => ({ storage: EMPTY, loadSignalingConfig: config, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel, createPeerConnection: rtc.createPeerConnection });

/** Jogador que entra pelo link do Mestre e espera ficar ao vivo. */
async function joinLive(href, net) {
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(pl, href, { network: net })).ok, true);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000), `o jogador entrou ao vivo (${pl.syncStatus}, ${pl.vttConnection?.status})`);
  return pl;
}

test("com wake, o cliente manda ping a cada 4 min depois do registered; o pong não muda nada e close() para o ping", async () => {
  const { VTT_PING_INTERVAL_MS, createVttSignalingClient } = signalingClient;
  assert.ok(VTT_PING_INTERVAL_MS > 0 && VTT_PING_INTERVAL_MS <= 240_000, `ping a cada 4 min ou menos (${VTT_PING_INTERVAL_MS})`);
  const node = createFakeSignalingNode();
  const clock = timeline();
  const sig = createVttSignalingClient({ url: "wss://no.exemplo", peerId: "vx_eu", wake: true, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel });
  await flush();
  assert.equal(sig.state(), "open");
  const pings = () => node.log.filter((m) => m.type === "ping" && m.from === "vx_eu").length;
  assert.equal(pings(), 0, "nada de ping antes do prazo");
  clock.advance(VTT_PING_INTERVAL_MS);
  await flush();
  assert.equal(pings(), 1);
  assert.deepEqual(Object.keys(node.log.find((m) => m.type === "ping")).sort(), ["from", "type"], "o ping leva só o tipo");
  clock.advance(4 * VTT_PING_INTERVAL_MS);
  await flush();
  assert.equal(pings(), 4, "um ping a cada intervalo");
  assert.equal(sig.state(), "open", "o pong do nó só informa");
  assert.equal(sig.send({ type: "ping", to: "vx_gm" }), false, "a lista fechada de saída não ganhou o ping");
  sig.close();
  assert.equal(clock.live().length, 0, "fechado, nenhum ping fica agendado");
});

test("o socket cai depois do registered: o ping para junto", async () => {
  const node = createFakeSignalingNode();
  const clock = timeline();
  const sig = signalingClient.createVttSignalingClient({ url: "wss://no.exemplo", peerId: "vx_eu", wake: true, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel });
  await flush();
  node.drop(node.sockets[0]);
  assert.equal(sig.state(), "closed");
  assert.equal(clock.live().length, 0);
});

test("sem wake (flag de laboratório), nada muda: nenhum ping agendado depois do registered", async () => {
  const node = createFakeSignalingNode();
  const clock = timeline();
  const sig = signalingClient.createVttSignalingClient({ url: "ws://127.0.0.1:1", peerId: "vx_eu", WebSocketImpl: node.WebSocket, schedule: clock.schedule, cancel: clock.cancel });
  await flush();
  assert.equal(sig.state(), "open");
  assert.equal(clock.live().length, 0, "só o prazo do registro existia, e ele foi cancelado");
  sig.close();
});

test("mesa em jogo por 25 min sem ninguém novo: a sinalização segue viva e um jogador que chega depois entra", async () => {
  const node = createFakeSignalingNode();
  const clock = timeline();
  const idle = relayIdle(node, clock);
  const rtc = createFakeRtcNetwork();
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null, mesaRede: true });
  await generateTableInvite(gm, { store, network: network(node, clock, rtc) });
  const p1 = await joinLive(gm.inviteHref, network(node, clock, rtc));
  for (let m = 1; m <= 25; m += 1) {
    clock.advance(m * MINUTE);
    idle();
    await flush();
  }
  assert.equal(node.sockets.filter((s) => s.closed).length, 0, "o relay não derrubou ninguém por silêncio");
  assert.equal(gm.vttConnection.status, "open", `o Mestre segue no nó (${gm.vttConnection.status})`);
  assert.equal(p1.vttConnection.status, "open", `o jogador segue no nó (${p1.vttConnection.status})`);
  const p2 = await joinLive(gm.inviteHref, network(node, clock, rtc));
  assert.equal(p2.vttConnection.status, "open");
  [p1, p2, gm].forEach((s) => s.syncPeer.close());
  localStorage.removeItem(`vox.mesa-rede.convite:${gm.campaignId}`);
});
