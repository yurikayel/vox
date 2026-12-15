/**
 * @file O convite liga a rede (mesa entre aparelhos, PR 1): o link marcado "Jogadores em outros celulares" (`&r=1`)
 * faz o jogador entrar pela rede sem flag de laboratório; sem a marca, tudo segue na mesma origem; o endereço do nó
 * vem do `config/signaling.json` publicado; o nó é acordado com espera única de 60 s. WebSocket, RTC e `fetch`
 * falsos: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseVttTransport, MESA_REDE_URL_KEY } from "../client/js/dungeon/vtt-rede-escolha.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { runHudOp } from "../client/js/dungeon/dungeon-hud-actions.js";
import * as scene from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { buildRoomInviteHref, generateRoomKey, generateVttKeypair, parseRoomInviteHref } from "../client/js/dungeon/vtt-sync-codec.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";

const SIGNALING_JSON = JSON.parse(readFileSync(new URL("../client/config/signaling.json", import.meta.url), "utf8"));
const EMPTY = { getItem: () => null };
const flush = () => new Promise((resolve) => setImmediate(resolve));

function fakeWs() {
  const sockets = [];
  class FakeWebSocket {
    constructor(url) { this.url = url; this.sent = []; this.closed = false; sockets.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.closed = true; }
    receive(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
  }
  return { FakeWebSocket, sockets };
}

/** Configuração de sinalização injetada, que conta as leituras. */
function fakeConfig(urls = ["wss://no.exemplo"]) {
  const calls = { load: 0 };
  const mod = { loadSignalingConfig: async () => ({ signalingUrls: urls }), getSignalingCandidates: (c) => c.signalingUrls };
  return { calls, loader: async () => { calls.load += 1; return mod; } };
}

function network(extra = {}) {
  const ws = fakeWs();
  const cfg = fakeConfig();
  const wakes = [];
  const opts = {
    storage: EMPTY, WebSocketImpl: ws.FakeWebSocket, createPeerConnection: createFakeRtcNetwork().createPeerConnection,
    fetchImpl: async (url) => { wakes.push(url); return { ok: true }; }, loadSignalingConfig: cfg.loader, ...extra,
  };
  return { opts, sockets: ws.sockets, cfg, wakes };
}

const keypair = await generateVttKeypair();
const base = (extra = {}) => ({ tableId: "t", peerId: "me", keypair, initiate: true, BroadcastChannelImpl: class {}, createBroadcast: () => ({ marca: "bc" }), ...extra });
const unmarked = () => buildRoomInviteHref({ tableId: "mesa-celulares", gmRouteId: "vx_gm", roomKey: generateRoomKey() });

test("o link com a marca &r=1 escolhe a rede, sem flag de laboratório", async () => {
  const href = `${unmarked()}&r=1`;
  assert.equal(parseRoomInviteHref(href)?.rede, true, "o convite com a marca é aceito e diz rede");
  const sala = { tableId: "m", gmRouteId: "vx_gm", roomKey: generateRoomKey() };
  assert.equal(buildRoomInviteHref({ ...sala, rede: true }), `${buildRoomInviteHref(sala)}&r=1`, "a marca vai no fim do fragmento");
  const net = network();
  const state = createDungeonSessionState();
  const out = await attachVttPlayerJoin(state, href, { network: net.opts });
  assert.equal(out.ok, true);
  assert.equal(state.vttConnection?.transport, "rede");
  await flush();
  assert.equal(net.sockets.length, 1, "abriu a sinalização da mesa");
  assert.equal(net.sockets[0].url, "wss://no.exemplo/");
  assert.deepEqual(net.wakes, ["https://no.exemplo/health"], "acordou o nó antes do socket");
  state.syncPeer.close();
  assert.equal(net.sockets[0].closed, true);
});

test("sem a marca, o convite continua na mesma origem e não toca na rede", async () => {
  const href = unmarked();
  assert.equal(parseRoomInviteHref(href)?.rede, false, "link antigo continua valendo, sem rede");
  const net = network();
  const state = createDungeonSessionState();
  const out = await attachVttPlayerJoin(state, href, { network: net.opts });
  assert.equal(out.ok, true);
  assert.equal(state.vttConnection?.transport, "mesma_origem");
  assert.equal(net.cfg.calls.load, 0, "não leu o signaling.json");
  assert.deepEqual(net.wakes, [], "não acordou nó nenhum");
  assert.equal(net.sockets.length, 0);
  state.syncPeer.close();
});

test("o endereço do nó vem do config/signaling.json publicado, o mesmo da Praça", async () => {
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return String(url) === "config/signaling.json" ? { ok: true, json: async () => SIGNALING_JSON } : { ok: true };
  };
  const { FakeWebSocket, sockets } = fakeWs();
  try {
    const out = await chooseVttTransport(base({ rede: true, storage: EMPTY, WebSocketImpl: FakeWebSocket, createPeerConnection: createFakeRtcNetwork().createPeerConnection }));
    await flush();
    assert.equal(out?.kind, "rede");
    const published = new URL(SIGNALING_JSON.signalingUrls[0]);
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, published.href);
    assert.ok(asked.includes("config/signaling.json"), "leu o arquivo publicado");
    assert.ok(asked.includes(`https://${published.host}/health`), "acordou o nó publicado");
    out.transport.close();
  } finally {
    globalThis.fetch = realFetch;
  }
});

/** Relógio falso: guarda cada prazo pedido e deixa disparar à mão. */
function fakeClock() {
  const timers = [];
  return {
    timers,
    schedule: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    fire: (ms) => timers.filter((t) => t.ms === ms && t.live).forEach((t) => { t.live = false; t.fn(); }),
  };
}

test("a espera pelo servidor de encontro é de 60 s, não mais 10 s (relógio falso)", async () => {
  const clock = fakeClock();
  const storage = { getItem: (k) => (k === MESA_REDE_URL_KEY ? "wss://no.exemplo" : null) };
  const seen = [];
  const { FakeWebSocket, sockets } = fakeWs();
  const asleep = () => new Promise(() => {});
  const out = await chooseVttTransport(base({ rede: true, storage, fetchImpl: asleep, WebSocketImpl: FakeWebSocket, schedule: clock.schedule, cancel: clock.cancel, createPeerConnection: createFakeRtcNetwork().createPeerConnection, onConnection: (c) => seen.push(c.status) }));
  await flush();
  assert.deepEqual(clock.timers.map((t) => t.ms), [60_000], "um prazo só, de 60 s");
  assert.equal(sockets.length, 0, "o socket espera o nó acordar");
  assert.equal(seen.at(-1), "connecting");
  clock.fire(60_000);
  assert.equal(seen.at(-1), "error", "passados 60 s sem o nó, a tela diz que não ligou");
  out.transport.close();
  const awake = fakeClock();
  const ws = fakeWs();
  const gm = await chooseVttTransport(base({ rede: true, storage, initiate: false, peerId: "gm", fetchImpl: async () => ({ ok: true }), WebSocketImpl: ws.FakeWebSocket, schedule: awake.schedule, cancel: awake.cancel, createPeerConnection: createFakeRtcNetwork().createPeerConnection }));
  await flush();
  ws.sockets[0].onopen();
  ws.sockets[0].receive({ type: "registered", peerId: "gm", peers: [] });
  assert.equal(awake.timers[0].live, false, "o nó respondeu: o prazo foi cancelado");
  gm.transport.close();
});

test("o Mestre marca \"Jogadores em outros celulares\": o link ganha a marca e a mesa liga pela rede; desmarcar volta", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const st = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const box = { dataset: { hudOp: "mesa-rede" } };
  await runHudOp(st, box, { store });
  assert.equal(st.mesaRede, true, "marcar antes do convite guarda a escolha");
  const net = network();
  await scene.generateTableInvite(st, { store, network: net.opts });
  assert.ok(st.inviteHref.endsWith("&r=1"), "o link leva a marca de rede");
  assert.equal(st.vttConnection?.transport, "rede");
  assert.equal(globalThis.localStorage.getItem(`vox.mesa-rede.convite:${st.campaignId}`), "1", "a escolha fica gravada para a mesa");
  await flush();
  await runHudOp(st, box, { store });
  assert.equal(st.mesaRede, false);
  assert.equal(st.inviteHref.endsWith("&r=1"), false, "o link volta a ser o de mesma origem");
  assert.equal(net.sockets[0]?.closed, true, "a sinalização da rede foi fechada");
  assert.equal(st.vttConnection?.transport, "mesma_origem");
  assert.equal(globalThis.localStorage.getItem(`vox.mesa-rede.convite:${st.campaignId}`), null);
  st.syncPeer?.close();
});
