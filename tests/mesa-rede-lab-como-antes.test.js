/**
 * @file A flag de laboratório (`vox.lab.mesa-rede` + `.url`) com um link SEM a marca `&r=1` segue como antes do convite
 * em rede. As novidades da mesa do convite não vazam para ela: a desistência do HELLO adiada, o prazo de 90 s pelo
 * Mestre, os estados `gm_absent`, `unreachable` e `signaling_lost`, o botão "Tentar de novo" da rede, a reapresentação a
 * cada abertura e o texto que promete até 1 minuto (o laboratório segue com o prazo de 10 s). Sinalização, transporte e
 * relógios falsos: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { buildRoomInviteHref, generateRoomKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { connectionNeedsRetry, connectionText, MESA_REDE_LAB_KEY, MESA_REDE_URL_KEY, renderVttConnection, summarizeConnection } from "../client/js/dungeon/vtt-rede-escolha.js";

const RETRY_OP = 'data-hud-op="mesa-rede-retry"';
const LAB = { getItem: (k) => ({ [MESA_REDE_LAB_KEY]: "1", [MESA_REDE_URL_KEY]: "wss://no.exemplo" })[k] ?? null };
const LAB_CONNECTING = "Conectando à Mesa pela rede…";

/** Relógio falso: guarda cada prazo; `runAll` esvazia a fila em ordem. */
function fakeClock() {
  const timers = [];
  const live = () => timers.filter((t) => t.live);
  return {
    timers,
    live,
    schedule: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    runAll() { for (let i = 0; i < 50 && live().length; i += 1) { const t = live().sort((a, b) => a.ms - b.ms)[0]; t.live = false; t.fn(); } },
  };
}

/** Sinalização e transporte falsos, com a flag de laboratório ligada e o relógio da rede falso. */
function labRede() {
  const h = { sent: [], signals: [], clock: fakeClock() };
  const sig = { createVttSignalingClient: (o) => { const s = { o, onStatus: o.onStatus, close() {} }; h.signals.push(s); return s; } };
  const rtc = { createRtcVttTransport: (o) => { h.link = o.onStatus; return { peerId: o.peerId, send: (_to, msg) => h.sent.push(msg), onMessage: () => () => {}, close() {} }; } };
  h.network = { storage: LAB, loadRtc: async () => rtc, loadSignaling: async () => sig, schedule: h.clock.schedule, cancel: h.clock.cancel };
  h.signal = (s) => h.signals.at(-1).onStatus(s);
  h.hellos = () => h.sent.filter((m) => m?.kind === "HELLO_SYNC").length;
  return h;
}

/** Jogador que abre um link sem a marca, com a flag de laboratório ligada e o Mestre fora do nó. */
async function labPlayer() {
  const net = labRede();
  const hello = fakeClock();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const href = buildRoomInviteHref({ tableId: "mesa-lab", gmRouteId: "vx_gm", roomKey: generateRoomKey() });
  const out = await attachVttPlayerJoin(state, href, { network: net.network, schedule: hello.schedule, cancel: hello.cancel });
  assert.equal(out.ok, true);
  assert.equal(state.vttConnection.transport, "rede", "a flag liga a rede, como antes");
  return { net, hello, state };
}

test("laboratório: o texto de \"ligando\" é o de antes, sem prometer 1 minuto; a sinalização não acorda o nó", async () => {
  const { net, state } = await labPlayer();
  assert.equal(net.signals[0].o.wake, false, "sem a marca, prazo de 10 s e socket na hora");
  assert.equal(state.vttConnection.status, "connecting");
  assert.equal(connectionText(state.vttConnection), LAB_CONNECTING);
  assert.doesNotMatch(renderVttConnection(state), /1 minuto/);
  state.syncPeer.close();
});

test("laboratório, Mestre fora do nó: o fim do reenvio do HELLO vira \"Mestre inacessível\" com o Tentar de novo do Fairplay", async () => {
  const { net, hello, state } = await labPlayer();
  net.signal("open");
  net.link("vx_gm", "waiting_peer");
  assert.equal(state.vttConnection.status, "waiting_peer");
  hello.runAll();
  assert.equal(state.syncStatus, "mestre_inacessivel", "na hora, como antes");
  assert.equal(state.fairplayHelloGaveUp, true, "o botão é o do Fairplay");
  assert.ok(!net.clock.live().some((t) => t.ms === 90_000), "nenhum prazo novo de 90 s");
  net.clock.runAll();
  assert.equal(state.vttConnection.status, "waiting_peer", "nada de gm_absent");
  assert.ok(!renderVttConnection(state).includes(RETRY_OP), "nada do botão da rede");
  state.syncPeer.close();
});

test("laboratório: o HELLO esgotado enquanto a sinalização liga também vale na hora", async () => {
  const { hello, state } = await labPlayer();
  hello.runAll();
  assert.equal(state.syncStatus, "mestre_inacessivel");
  assert.equal(state.fairplayHelloGaveUp, true);
  state.syncPeer.close();
});

test("laboratório: o elo que reabre depois não reapresenta o jogador sozinho", async () => {
  const { net, hello, state } = await labPlayer();
  net.signal("open");
  hello.runAll();
  const before = net.hellos();
  net.link("vx_gm", "open");
  assert.equal(net.hellos(), before, "sem HELLO extra na abertura");
  assert.equal(state.syncStatus, "mestre_inacessivel");
  state.syncPeer.close();
});

test("laboratório: elo que não abre segue \"connecting\" e a sinalização que cai é \"error\", sem botão", async () => {
  const { net, state } = await labPlayer();
  net.signal("open");
  net.link("vx_gm", "timeout");
  net.link("vx_gm", "closed");
  assert.equal(state.vttConnection.status, "connecting", "nada de unreachable");
  net.link("vx_gm", "open");
  net.signal("closed");
  assert.equal(state.vttConnection.status, "error", "nada de signaling_lost");
  assert.ok(!renderVttConnection(state).includes(RETRY_OP));
  state.syncPeer.close();
});

test("resumo e textos sem a marca são os de antes; os estados novos só existem com convite", () => {
  const lab = (parts) => summarizeConnection({ links: {}, ...parts });
  assert.equal(lab({ signaling: "closed", links: { a: "open" }, initiate: false }), "error");
  assert.equal(lab({ signaling: "open", links: { gm: "timeout" }, initiate: true }), "connecting");
  assert.equal(lab({ signaling: "open", links: { gm: "waiting_peer" }, initiate: true, absent: true }), "waiting_peer");
  assert.equal(lab({ signaling: "busy", initiate: true }), "connecting");
  assert.equal(summarizeConnection({ signaling: "closed", links: { a: "open" }, initiate: false, convite: true }), "signaling_lost");
  assert.equal(connectionNeedsRetry({ transport: "rede", status: "error" }), false, "sem convite, sem o botão da rede");
  assert.equal(connectionNeedsRetry({ transport: "rede", status: "error", convite: true }), true);
  assert.equal(connectionText({ transport: "rede", status: "connecting" }), LAB_CONNECTING);
  assert.match(connectionText({ transport: "rede", status: "connecting", convite: true }), /até 1 minuto/);
});
