/**
 * @file Laço do "convite liga a rede" (mesa entre aparelhos): ninguém fica preso nem recebe alarme falso. O elo cujo ICE
 * falha antes do prazo (4G sem TURN) vira desistência com "Tentar de novo"; o Mestre que toca "Tentar de novo" ou
 * recarrega com jogador ao vivo volta a alcançá-lo; a sinalização que cai com a mesa ligada não vira erro; o jogador que
 * chega sem o Mestre no nó tem prazo; a conexão anterior ainda presa no nó (`peer_id_in_use`) tem texto próprio e novas
 * tentativas. Cliente de sinalização e transporte reais sobre nó, WebSocket, RTC e relógios falsos: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { retryMesaRede } from "../client/js/dungeon/mesa-convite-rede.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { buildRoomInviteHref, generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { renderVttConnection } from "../client/js/dungeon/vtt-rede-escolha.js";
import * as rede from "../client/js/dungeon/vtt-rede-escolha.js";
import * as signalingClient from "../client/js/dungeon/vtt-signaling-client.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";
import { createFakeSignalingNode } from "./helpers/fake-signaling-node.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

const EMPTY = { getItem: () => null };
const RETRY_OP = 'data-hud-op="mesa-rede-retry"';
/** Barreira sem relógio: nó, WebSocket e RTC falsos entregam por microtarefa. */
const flush = () => drainMicrotasks(200);
const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });
/** Prazos novos lidos por namespace: na base, sem as constantes, os testes reprovam por asserção, não por import. */
const WAITING_PEER_MS = 90_000;
const IN_USE_RETRY_MS = 10_000;

/** Relógio falso: guarda cada prazo; `fire(ms)` dispara os daquele prazo; `runAll` esvazia a fila em ordem. */
function fakeClock() {
  const timers = [];
  const live = () => timers.filter((t) => t.live);
  return {
    timers,
    live,
    schedule: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    fire: (ms) => live().filter((t) => t.ms === ms).forEach((t) => { t.live = false; t.fn(); }),
    runAll() { for (let i = 0; i < 50 && live().length; i += 1) { const t = live().sort((a, b) => a.ms - b.ms)[0]; t.live = false; t.fn(); } },
  };
}

/** Opções de rede de um aparelho: nó falso, `signaling.json` injetado, nó já acordado e relógio da sinalização falso. */
function deviceNet(node, createPeerConnection) {
  const clock = fakeClock();
  const network = { storage: EMPTY, loadSignalingConfig: config, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel, createPeerConnection };
  return { clock, network };
}

/** `RTCPeerConnection` falsa cujo ICE nunca fecha: o canal não abre e `failIce` põe a conexão em `failed`. */
function stuckRtc() {
  const pcs = [];
  const createPeerConnection = () => {
    const channel = { label: "vox-vtt-v0", readyState: "connecting", send() {}, close() { this.readyState = "closed"; } };
    const pc = {
      connectionState: "new", createDataChannel: () => channel, addIceCandidate: async () => {},
      createOffer: async () => ({ type: "offer", sdp: "v=0" }), setLocalDescription: async (d) => { pc.localDescription = d; },
      setRemoteDescription: async () => {}, close() { pc.connectionState = "closed"; },
    };
    pcs.push(pc);
    return pc;
  };
  const failIce = () => pcs.filter((pc) => pc.connectionState !== "closed").forEach((pc) => { pc.connectionState = "failed"; pc.onconnectionstatechange?.(); });
  return { createPeerConnection, failIce, pcs };
}

/** Jogador que entra pelo link marcado num nó falso, com relógio do HELLO falso. */
async function markedPlayer(node, createPeerConnection, gmRouteId = "vx_gm") {
  const net = deviceNet(node, createPeerConnection);
  const hello = fakeClock();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const href = buildRoomInviteHref({ tableId: "mesa-laco", gmRouteId, roomKey: generateRoomKey(), rede: true });
  const out = await attachVttPlayerJoin(state, href, { network: net.network, schedule: hello.schedule, cancel: hello.cancel });
  assert.equal(out.ok, true);
  await flush();
  return { state, net, hello };
}

test("4G sem TURN: o ICE falha antes dos 30 s, a tela sai do \"Conectando…\" e oferece Tentar de novo", async () => {
  const node = createFakeSignalingNode();
  node.attach("vx_gm");
  const rtc = stuckRtc();
  const { state, hello } = await markedPlayer(node, rtc.createPeerConnection);
  assert.ok(node.log.some((m) => m.type === "offer" && m.to === "vx_gm"), "o jogador ofertou ao Mestre presente no nó");
  hello.runAll();
  assert.equal(state.syncStatus, "conectando", "enquanto o elo liga, a desistência do HELLO fica guardada");
  rtc.failIce();
  await flush();
  assert.equal(state.vttConnection.status, "unreachable", "o elo que caiu sem nunca abrir é desistência");
  assert.equal(state.syncStatus, "mestre_inacessivel", "a desistência guardada vale");
  const html = renderVttConnection(state);
  assert.doesNotMatch(html, /Conectando/);
  assert.match(html, /Não deu para ligar ao celular do Mestre/);
  assert.ok(html.includes(RETRY_OP), "o botão Tentar de novo aparece");
  state.syncPeer.close();
});

/** Mestre com "Jogadores em outros celulares" e jogador ao vivo pela rede, no mesmo nó falso e RTC falso. */
async function liveTable() {
  const node = createFakeSignalingNode();
  const rtc = createFakeRtcNetwork();
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null, mesaRede: true });
  const gmNet = deviceNet(node, rtc.createPeerConnection);
  await generateTableInvite(gm, { store, network: gmNet.network });
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const plNet = deviceNet(node, rtc.createPeerConnection);
  assert.equal((await attachVttPlayerJoin(pl, gm.inviteHref, { network: plNet.network })).ok, true);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000), `o jogador entrou ao vivo (${pl.syncStatus}, ${pl.vttConnection?.status})`);
  return { node, rtc, store, gm, pl };
}

/** O Mestre (já religado) escreve na crônica; a op tem de chegar ao jogador. */
async function gmOpReaches(gmState, pl, text) {
  assert.ok(await waitUntil(() => gmState.connectedPeersCount === 1, 8000), `o Mestre volta a contar o jogador (${gmState.connectedPeersCount})`);
  await gmState.syncPeer.dispatchOp({ type: "CHRONICLE_APPEND", payload: { text } });
  const arrived = await waitUntil(() => JSON.stringify(pl.chronicle || []).includes(text), 8000);
  assert.ok(arrived, "a op do Mestre chegou ao jogador");
}

test("Mestre toca Tentar de novo com jogador ao vivo: o elo reabre, o jogador se reapresenta e a op do Mestre chega", async () => {
  const t = await liveTable();
  await retryMesaRede(t.gm, { store: t.store, network: deviceNet(t.node, t.rtc.createPeerConnection).network });
  await gmOpReaches(t.gm, t.pl, "depois do tentar de novo");
  t.gm.syncPeer.close();
  t.pl.syncPeer.close();
  localStorage.removeItem(`vox.mesa-rede.convite:${t.gm.campaignId}`);
});

test("F5 do Mestre com jogador ao vivo: o Mestre volta pela rede e a op dele chega ao jogador", async () => {
  const t = await liveTable();
  const id = t.gm.campaignId;
  t.gm.syncPeer.close();
  const again = createDungeonSessionState({ campaignId: id, syncPeer: null });
  again.campaignDoc = await t.store.loadCampaign(id);
  assert.equal(await resumeHostSession(again, { store: t.store, network: deviceNet(t.node, t.rtc.createPeerConnection).network }), "resumed");
  await gmOpReaches(again, t.pl, "depois do F5");
  again.syncPeer.close();
  t.pl.syncPeer.close();
  localStorage.removeItem(`vox.mesa-rede.convite:${id}`);
});

test("a sinalização cai com a mesa ligada: nem o Mestre nem o jogador veem erro nem o botão", async () => {
  const t = await liveTable();
  t.node.sockets.filter((s) => !s.closed).forEach((s) => t.node.drop(s));
  await flush();
  for (const side of [t.pl, t.gm]) {
    assert.equal(side.vttConnection.status, "signaling_lost", `estado próprio, não "error" (${side.vttConnection.status})`);
    const html = renderVttConnection(side);
    assert.match(html, /Mesa ligada\. O servidor de encontro caiu: quem chegar agora não consegue entrar\./);
    assert.ok(!html.includes(RETRY_OP), "sem o botão que derrubaria a mesa");
  }
  assert.equal(t.pl.syncStatus, "ao_vivo");
  t.rtc.log.channels.forEach((ch) => ch.close());
  await flush();
  assert.equal(t.pl.vttConnection.status, "error", "sem elo e sem sinalização, aí sim é erro com o botão");
  assert.ok(renderVttConnection(t.pl).includes(RETRY_OP));
  t.gm.syncPeer.close();
  t.pl.syncPeer.close();
  localStorage.removeItem(`vox.mesa-rede.convite:${t.gm.campaignId}`);
});

test("o Mestre não está no nó: a espera tem prazo, a tela diz o que fazer, e o Mestre que chega depois liga sozinho", async () => {
  assert.equal(rede.VTT_WAITING_PEER_TIMEOUT_MS, WAITING_PEER_MS, "prazo de 90 s para o Mestre aparecer");
  const node = createFakeSignalingNode();
  const rtc = stuckRtc();
  const { state, net, hello } = await markedPlayer(node, rtc.createPeerConnection);
  hello.runAll();
  assert.equal(state.vttConnection.status, "waiting_peer");
  assert.equal(state.syncStatus, "conectando");
  assert.ok(net.clock.live().some((t) => t.ms === WAITING_PEER_MS), "a espera pelo Mestre tem um prazo vivo");
  net.clock.fire(WAITING_PEER_MS);
  assert.equal(state.vttConnection.status, "gm_absent");
  assert.equal(state.syncStatus, "mestre_inacessivel", "a desistência do HELLO guardada vale");
  const html = renderVttConnection(state);
  assert.match(html, /O Mestre ainda não abriu a mesa\. Você entra sozinho assim que ele abrir; não precisa fazer nada\./);
  assert.ok(html.includes(RETRY_OP));
  node.attach("vx_gm");
  await flush();
  assert.ok(node.log.some((m) => m.type === "offer" && m.to === "vx_gm"), "o Mestre que chega depois recebe a oferta sozinho");
  assert.equal(state.vttConnection.status, "connecting");
  state.syncPeer.close();
});

test("conexão anterior presa no nó (peer_id_in_use): texto próprio, outra tentativa espaçada e registro quando o nó solta", async () => {
  assert.equal(signalingClient.VTT_IN_USE_RETRY_MS, IN_USE_RETRY_MS, "nova tentativa a cada 10 s");
  const node = createFakeSignalingNode();
  const net = deviceNet(node, stuckRtc().createPeerConnection);
  const seen = [];
  const sig = signalingClient.createVttSignalingClient({ url: "wss://no.exemplo", peerId: "vx_eu", wake: true, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: net.clock.schedule, cancel: net.clock.cancel, onStatus: (s) => seen.push(s) });
  const ghost = node.ghost("vx_eu");
  await flush();
  assert.deepEqual(seen, ["busy"], "o cliente entende o erro do nó");
  assert.equal(node.sockets[0].closed, true, "o socket recusado é fechado");
  net.clock.fire(IN_USE_RETRY_MS);
  await flush();
  assert.equal(node.sockets.length, 2, "tentou de novo depois da espera");
  node.drop(ghost);
  net.clock.fire(IN_USE_RETRY_MS);
  await flush();
  assert.equal(sig.state(), "open", "quando o nó solta a conexão antiga, o registro passa");
  sig.close();
});

test("peer_id_in_use na tela: \"tentando de novo\" enquanto tenta; vencido o prazo, texto próprio e Tentar de novo", async () => {
  const node = createFakeSignalingNode();
  const net = deviceNet(node, stuckRtc().createPeerConnection);
  const hello = fakeClock();
  const keypair = await generateVttKeypair();
  node.ghost(keypair.routeId);
  const state = createDungeonSessionState({ joinMode: "p2p_player", campaignId: "", syncPeer: null, vttKeypair: keypair });
  const href = buildRoomInviteHref({ tableId: "mesa-laco", gmRouteId: "vx_gm", roomKey: generateRoomKey(), rede: true });
  await attachVttPlayerJoin(state, href, { network: net.network, schedule: hello.schedule, cancel: hello.cancel });
  await flush();
  assert.equal(state.vttConnection.status, "in_use");
  hello.runAll();
  assert.equal(state.syncStatus, "conectando", "ainda tentando: a desistência do HELLO fica guardada");
  assert.match(renderVttConnection(state), /Sua conexão anterior ainda está no servidor; tentando de novo…/);
  assert.ok(!renderVttConnection(state).includes(RETRY_OP));
  net.clock.fire(signalingClient.VTT_WAKE_TIMEOUT_MS);
  assert.equal(state.vttConnection.status, "in_use_error");
  assert.equal(state.syncStatus, "mestre_inacessivel");
  const html = renderVttConnection(state);
  assert.match(html, /Sua conexão anterior ainda está no servidor\. Espere alguns minutos e toque em Tentar de novo\./);
  assert.ok(html.includes(RETRY_OP));
  state.syncPeer.close();
});
