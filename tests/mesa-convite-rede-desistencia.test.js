/**
 * @file Revisão do "convite liga a rede": ninguém fica em "Conectando…" para sempre. O elo que não abre (4G sem TURN)
 * tira a tela do "Conectando…" e oferece "Tentar de novo", que refaz a ligação inteira; a sinalização com `wake` tenta
 * outro socket dentro do prazo de 60 s; sem internet, a tela diz isso em português simples. Também trava o que a
 * mutação mostrou solto: o HELLO guardado enquanto a rede liga, o reenvio quando o elo abre, o F5 do Mestre pela rede,
 * a flag de laboratório sem a marca (10 s, socket na hora) e a marca estrita `&r=1`. Transportes, sinalização e
 * relógios falsos: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { runHudOp } from "../client/js/dungeon/dungeon-hud-actions.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { buildRoomInviteHref, generateRoomKey, generateVttKeypair, parseRoomInviteHref } from "../client/js/dungeon/vtt-sync-codec.js";
import { chooseVttTransport, connectionText, MESA_REDE_LAB_KEY, MESA_REDE_URL_KEY, renderVttConnection, summarizeConnection } from "../client/js/dungeon/vtt-rede-escolha.js";
import * as signalingClient from "../client/js/dungeon/vtt-signaling-client.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";

const EMPTY = { getItem: () => null };
const flush = () => new Promise((resolve) => setImmediate(resolve));
const RETRY_OP = 'data-hud-op="mesa-rede-retry"';
const { createVttSignalingClient, VTT_WAKE_TIMEOUT_MS } = signalingClient;
/** Espera entre tentativas de socket com `wake` (lida por namespace: na base, sem a constante, o teste reprova por asserção). */
const VTT_WAKE_RETRY_MS = 3_000;

/** Relógio falso: guarda cada prazo pedido; `fire(ms)` dispara os daquele prazo, `runAll` esvazia a fila em ordem. */
function fakeClock() {
  const timers = [];
  const live = () => timers.filter((t) => t.live);
  return {
    timers,
    schedule: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    fire: (ms) => live().filter((t) => t.ms === ms).forEach((t) => { t.live = false; t.fn(); }),
    runAll() { for (let i = 0; i < 50 && live().length; i += 1) { const t = live().sort((a, b) => a.ms - b.ms)[0]; t.live = false; t.fn(); } },
  };
}

/** Sinalização e transporte de rede falsos: guardam os ouvintes de estado e o que o jogador enviou. */
function fakeRede() {
  const h = { sent: [], signals: [] };
  const sig = { createVttSignalingClient: (o) => { const s = { onStatus: o.onStatus, closed: false, close() { s.closed = true; } }; h.signals.push(s); return s; } };
  const rtc = { createRtcVttTransport: (o) => { h.link = o.onStatus; return { peerId: o.peerId, send: (_to, msg) => h.sent.push(msg), onMessage: () => () => {}, close() {} }; } };
  const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });
  h.network = { storage: EMPTY, loadSignalingConfig: config, loadRtc: async () => rtc, loadSignaling: async () => sig };
  h.signal = (s) => h.signals.at(-1).onStatus(s);
  h.hellos = () => h.sent.filter((m) => m?.kind === "HELLO_SYNC").length;
  return h;
}

const markedHref = () => buildRoomInviteHref({ tableId: "mesa-celulares", gmRouteId: "vx_gm", roomKey: generateRoomKey(), rede: true });

/** Jogador entra pelo link marcado, com rede e relógio do HELLO falsos. */
async function playerOnMarkedInvite() {
  const net = fakeRede();
  const clock = fakeClock();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const out = await attachVttPlayerJoin(state, markedHref(), { network: net.network, schedule: clock.schedule, cancel: clock.cancel });
  assert.equal(out.ok, true);
  return { net, clock, state };
}

test("o elo que não abre (timeout) tira o jogador do \"Conectando…\" e oferece Tentar de novo", async () => {
  const { net, clock, state } = await playerOnMarkedInvite();
  net.signal("open");
  net.link("vx_gm", "connecting");
  clock.runAll();
  assert.equal(state.syncStatus, "conectando", "enquanto o elo liga, a desistência do HELLO fica guardada");
  assert.ok(!state.fairplayHelloGaveUp, "ainda não é \"Mestre inacessível\"");
  net.link("vx_gm", "timeout");
  net.link("vx_gm", "closed");
  assert.equal(state.vttConnection.status, "unreachable", "o elo que esgotou o prazo e caiu continua contando como não ligado");
  assert.equal(state.syncStatus, "mestre_inacessivel", "a desistência guardada vale assim que a rede desiste");
  const html = renderVttConnection(state);
  assert.doesNotMatch(html, /Conectando/);
  assert.match(html, /Não deu para ligar ao celular do Mestre/);
  assert.ok(html.includes(RETRY_OP), "o botão Tentar de novo da rede aparece");
  assert.equal(state.fairplayHelloGaveUp, false, "um botão só: o da rede, que refaz a ligação inteira");
  state.syncPeer.close();
});

test("com a marca, o HELLO esgotado enquanto a sinalização liga não vira \"Mestre inacessível\"; o elo abre e o HELLO volta", async () => {
  const { net, clock, state } = await playerOnMarkedInvite();
  clock.runAll();
  assert.equal(state.syncStatus, "conectando");
  assert.ok(!state.fairplayHelloGaveUp);
  const before = net.hellos();
  net.signal("open");
  net.link("vx_gm", "open");
  assert.equal(net.hellos(), before + 1, "o jogador se reapresenta quando o elo abre");
  assert.equal(state.syncStatus, "conectando");
  net.link("vx_gm", "closed");
  assert.equal(state.syncStatus, "conectando", "o pedido guardado foi gasto na abertura: a queda não vira desistência");
  state.syncPeer.close();
});

test("resumo da mesa do convite: para quem inicia, todos os elos esgotados é \"unreachable\"; o Mestre e o elo ainda ligando não", () => {
  const s = (links, initiate = true) => summarizeConnection({ signaling: "open", links, initiate, convite: true });
  assert.equal(s({ gm: "timeout" }), "unreachable");
  assert.equal(s({ gm: "link_limit" }), "unreachable");
  assert.equal(s({ gm: "timeout", outro: "connecting" }), "connecting");
  assert.equal(s({ gm: "timeout" }, false), "open");
  assert.equal(s({}), "connecting");
  assert.equal(summarizeConnection({ signaling: "connecting", links: { gm: "timeout" }, initiate: true, convite: true }), "connecting");
});

test("Tentar de novo refaz a ligação: fecha a sinalização morta e cria outra", async () => {
  const { net, state } = await playerOnMarkedInvite();
  net.signal("error");
  assert.match(connectionText(state.vttConnection), /Não deu para ligar à mesa pela internet\. Confira a conexão e toque em Tentar de novo\./);
  assert.ok(renderVttConnection(state).includes(RETRY_OP));
  await runHudOp(state, { dataset: { hudOp: "mesa-rede-retry" } }, {});
  assert.equal(net.signals.length, 2, "uma sinalização nova");
  assert.equal(net.signals[0].closed, true, "a antiga foi fechada");
  assert.equal(state.vttConnection.status, "connecting");
  assert.equal(state.syncStatus, "conectando");
  state.syncPeer.close();
});

/** Troca `navigator.onLine` durante `fn` e restaura depois. */
async function withOnLine(value, fn) {
  const nav = globalThis.navigator;
  const had = Object.getOwnPropertyDescriptor(nav, "onLine");
  Object.defineProperty(nav, "onLine", { value, configurable: true });
  try {
    return await fn();
  } finally {
    if (had) Object.defineProperty(nav, "onLine", had);
    else delete nav.onLine;
  }
}

test("sem internet e sem signaling.json: a tela diz que precisa de internet, nunca \"outra aba\", e oferece Tentar de novo", async () => {
  const keypair = await generateVttKeypair();
  const seen = [];
  const noConfig = async () => { throw new Error("offline"); };
  const opts = { tableId: "t", peerId: "me", keypair, initiate: true, rede: true, storage: EMPTY, loadSignalingConfig: noConfig, BroadcastChannelImpl: class {}, createBroadcast: () => ({}), onConnection: (c) => seen.push(c) };
  const out = await chooseVttTransport(opts);
  assert.ok(out, "a mesa segue de pé");
  assert.deepEqual(seen, [{ transport: "rede", status: "error", convite: true }], "diz que a rede não ligou, sem passar por \"mesma origem\"");
  await withOnLine(false, () => {
    assert.equal(connectionText(seen[0]), "Você está sem internet. A mesa em outros celulares precisa de internet para começar.");
  });
  const html = renderVttConnection({ vttConnection: seen[0] });
  assert.doesNotMatch(html, /outra aba|nó de sinalização/);
  assert.ok(html.includes(RETRY_OP));
  assert.match(connectionText({ transport: "rede", status: "error" }), /Sem conexão com o servidor de encontro/, "a flag de laboratório segue com o texto genérico de erro");
});

/** WebSocket falso que guarda as instâncias. */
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

test("com wake, o socket que cai antes do registered é aberto de novo dentro dos 60 s; vencido o prazo, para", async () => {
  assert.equal(signalingClient.VTT_WAKE_RETRY_MS, VTT_WAKE_RETRY_MS, "nova tentativa a cada 3 s");
  const clock = fakeClock();
  const { FakeWebSocket, sockets } = fakeWs();
  const seen = [];
  const sig = createVttSignalingClient({ url: "wss://no.exemplo", peerId: "me", wake: true, WebSocketImpl: FakeWebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel, onStatus: (s) => seen.push(s) });
  await flush();
  assert.equal(sockets.length, 1);
  sockets[0].onerror();
  sockets[0].onclose();
  assert.equal(sig.state(), "connecting", "o erro antes do registered não é final com wake");
  assert.deepEqual(seen, []);
  clock.fire(VTT_WAKE_RETRY_MS);
  assert.equal(sockets.length, 2, "abriu um segundo socket antes dos 60 s");
  sockets[1].onerror();
  clock.fire(VTT_WAKE_TIMEOUT_MS);
  assert.equal(sig.state(), "error", "vencido o prazo único, a tela diz que não ligou");
  clock.fire(VTT_WAKE_RETRY_MS);
  assert.equal(sockets.length, 2, "nenhum socket depois do prazo");
  const ok = fakeWs();
  const sig2 = createVttSignalingClient({ url: "wss://no.exemplo", peerId: "me", wake: true, WebSocketImpl: ok.FakeWebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel });
  await flush();
  ok.sockets[0].onclose();
  clock.fire(VTT_WAKE_RETRY_MS);
  ok.sockets[1].onopen();
  ok.sockets[1].receive({ type: "registered", peerId: "me", peers: [] });
  assert.equal(sig2.state(), "open", "a segunda tentativa registra");
  sig2.close();
});

test("com wake, o nó que acorda só depois do prazo não abre socket", async () => {
  const clock = fakeClock();
  const { FakeWebSocket, sockets } = fakeWs();
  let wake;
  const sig = createVttSignalingClient({ url: "wss://no.exemplo", peerId: "me", wake: true, WebSocketImpl: FakeWebSocket, fetchImpl: () => new Promise((resolve) => { wake = resolve; }), schedule: clock.schedule, cancel: clock.cancel });
  clock.fire(VTT_WAKE_TIMEOUT_MS);
  wake({});
  await flush();
  assert.equal(sig.state(), "error");
  assert.equal(sockets.length, 0);
});

test("sem wake (flag de laboratório), o erro antes do registered continua final, como antes", () => {
  const clock = fakeClock();
  const { FakeWebSocket, sockets } = fakeWs();
  const sig = createVttSignalingClient({ url: "wss://no.exemplo", peerId: "me", WebSocketImpl: FakeWebSocket, schedule: clock.schedule, cancel: clock.cancel });
  sockets[0].onerror();
  assert.equal(sig.state(), "error");
  clock.fire(VTT_WAKE_RETRY_MS);
  assert.equal(sockets.length, 1);
});

test("só a flag de laboratório, sem a marca: prazo de 10 s, socket na hora e nada de acordar o nó", async () => {
  const clock = fakeClock();
  const { FakeWebSocket, sockets } = fakeWs();
  const wakes = [];
  const storage = { getItem: (k) => ({ [MESA_REDE_LAB_KEY]: "1", [MESA_REDE_URL_KEY]: "wss://no.exemplo" })[k] ?? null };
  const keypair = await generateVttKeypair();
  const out = await chooseVttTransport({ tableId: "t", peerId: "me", keypair, initiate: true, storage, WebSocketImpl: FakeWebSocket, fetchImpl: async (u) => { wakes.push(u); }, schedule: clock.schedule, cancel: clock.cancel, createPeerConnection: () => ({}) });
  assert.equal(out.kind, "rede");
  assert.deepEqual(clock.timers.map((t) => t.ms), [10_000], "o prazo de antes");
  assert.equal(sockets.length, 1, "o socket nasce na hora, sem esperar o nó acordar");
  assert.deepEqual(wakes, []);
  out.transport.close();
});

test("a marca do convite é estrita: só &r=1", () => {
  const plain = buildRoomInviteHref({ tableId: "mesa-celulares", gmRouteId: "vx_gm", roomKey: generateRoomKey() });
  assert.equal(parseRoomInviteHref(plain)?.rede, false, "o link sem marca é válido");
  assert.equal(parseRoomInviteHref(`${plain}&r=2`), null);
  assert.equal(parseRoomInviteHref(`${plain}&r=10`), null);
  assert.equal(parseRoomInviteHref(`${plain}&r=1&r=1`), null);
  assert.equal(parseRoomInviteHref(`${plain}&r=1`)?.rede, true);
});

test("F5 do Mestre com \"Jogadores em outros celulares\": religa pela rede e o link sai com &r=1", async () => {
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null, mesaRede: true });
  const first = fakeRede();
  await generateTableInvite(gm, { store, network: first.network });
  assert.match(gm.campaignNotice, /cada jogador entra pelo link no próprio celular/, "o aviso do Mestre diz que a mesa é em outros celulares");
  const id = gm.campaignId;
  gm.syncPeer.close();
  const again = createDungeonSessionState({ campaignId: id, syncPeer: null });
  again.campaignDoc = await store.loadCampaign(id);
  const net = fakeRede();
  assert.equal(await resumeHostSession(again, { store, network: net.network }), "resumed");
  assert.equal(again.mesaRede, true);
  assert.ok(again.inviteHref.endsWith("&r=1"), "o link retomado leva a marca");
  assert.equal(again.vttConnection?.transport, "rede", "o Mestre volta pela rede, não pelo BroadcastChannel");
  assert.equal(net.signals.length, 1);
  again.syncPeer.close();
  localStorage.removeItem(`vox.mesa-rede.convite:${id}`);
});
