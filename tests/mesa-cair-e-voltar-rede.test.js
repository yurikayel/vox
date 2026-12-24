/**
 * @file Cair e voltar (R5), rede: o celular do jogador que troca de Wi-Fi para 4G perde o servidor de encontro e o elo
 * com o Mestre ao mesmo tempo; a mesa tenta voltar sozinha, diz isso na tela e devolve o jogador ao vivo sem tocar em
 * nada. O jogador que abre o link com o Mestre fora da mesa lê um aviso claro e entra sozinho quando o Mestre chega.
 * Cliente de sinalização e transporte reais sobre nó, WebSocket, RTC e relógios falsos: nenhum tráfego externo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachVttPlayerJoin, renderPlayerConnection } from "../client/js/dungeon/dungeon-vtt-join.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import * as rede from "../client/js/dungeon/vtt-rede-escolha.js";
import { VTT_WAKE_TIMEOUT_MS } from "../client/js/dungeon/vtt-signaling-client.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";
import { createFakeSignalingNode } from "./helpers/fake-signaling-node.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

const EMPTY = { getItem: () => null };
/** Prazos lidos por namespace: na base, sem as constantes novas, os testes reprovam por asserção, não por import. */
const VTT_RECONNECT_BASE_MS = 2_000;
const { VTT_WAITING_PEER_TIMEOUT_MS } = rede;
const flush = () => drainMicrotasks(200);
const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });

/** Relógio falso: guarda cada prazo; `fireAll` dispara uma vez os prazos vivos de agora. */
function fakeClock() {
  const timers = [];
  const live = () => timers.filter((t) => t.live);
  return {
    live,
    schedule: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    cancel: (t) => { if (t) t.live = false; },
    fire: (ms) => live().filter((t) => t.ms === ms).forEach((t) => { t.live = false; t.fn(); }),
    fireAll: () => live().forEach((t) => { t.live = false; t.fn(); }),
  };
}

function deviceNet(node, createPeerConnection) {
  const clock = fakeClock();
  return { clock, network: { storage: EMPTY, loadSignalingConfig: config, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), schedule: clock.schedule, cancel: clock.cancel, createPeerConnection } };
}

/** Mestre com "Jogadores em outros celulares" no nó falso; o convite já leva a marca de rede. */
async function mestreEmRede() {
  const node = createFakeSignalingNode();
  const rtc = createFakeRtcNetwork();
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null, mesaRede: true });
  await generateTableInvite(gm, { store, network: deviceNet(node, rtc.createPeerConnection).network });
  return { node, rtc, store, gm };
}

/** Jogador que abre o convite em rede, com o relógio da entrada (HELLO e nova tentativa) falso. */
async function jogadorAbre(t) {
  const net = deviceNet(t.node, t.rtc.createPeerConnection);
  const clock = fakeClock();
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const out = await attachVttPlayerJoin(pl, t.gm.inviteHref, { network: net.network, schedule: clock.schedule, cancel: clock.cancel });
  assert.equal(out.ok, true);
  return { pl, net, clock };
}

/** O Mestre (ao vivo) escreve na crônica; a op tem de chegar ao jogador. */
async function opDoMestreChega(gm, pl, text) {
  assert.ok(await waitUntil(() => gm.connectedPeersCount >= 1, 8000), `o Mestre conta o jogador (${gm.connectedPeersCount})`);
  await gm.syncPeer.dispatchOp({ type: "CHRONICLE_APPEND", payload: { text } });
  assert.ok(await waitUntil(() => JSON.stringify(pl.chronicle || []).includes(text), 8000), "a op do Mestre chegou ao jogador");
}

/** O celular troca de rede: o nó perde o socket do jogador e o elo com o Mestre cai. */
function trocaDeRede(t, pl) {
  t.node.drop(t.node.peers.get(pl.vttKeypair.routeId));
  t.rtc.log.channels.forEach((ch) => ch.close());
}

/** Voltas agendadas no relógio da entrada (o reenvio do HELLO usa prazos curtos, abaixo da espera base). */
const voltas = (clock) => clock.live().map((x) => x.ms).filter((ms) => ms >= VTT_RECONNECT_BASE_MS);

const fim = (t, ...sessoes) => {
  sessoes.forEach((s) => s.syncPeer?.close());
  localStorage.removeItem(`vox.mesa-rede.convite:${t.gm.campaignId}`);
};

test("Wi-Fi para 4G: a mesa avisa que está tentando voltar e devolve o jogador ao vivo sem ele tocar em nada", async () => {
  const t = await mestreEmRede();
  const { pl, clock } = await jogadorAbre(t);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000), "entrada inicial ao vivo");
  trocaDeRede(t, pl);
  await flush();
  assert.match(renderPlayerConnection(pl), /tentando voltar sozinh/i, "a tela diz que a volta é automática");
  assert.doesNotMatch(renderPlayerConnection(pl), /O Mestre saiu da mesa/, "quem caiu foi o jogador, não o Mestre");
  assert.match(pl.campaignNotice, /A sua conexão com a mesa caiu/);
  assert.ok(clock.live().length > 0, "a nova tentativa ficou agendada, sem esperar o toque");
  clock.fireAll();
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo" && pl.vttConnection?.status === "open", 8000), `volta ao vivo (${pl.syncStatus}, ${pl.vttConnection?.status})`);
  await opDoMestreChega(t.gm, pl, "depois da troca de rede");
  fim(t, pl, t.gm);
});

test("sem sinal por um tempo: a volta tenta de novo com espera maior, volta quando o sinal volta e para com a mesa fechada", async () => {
  const t = await mestreEmRede();
  const { pl, net, clock } = await jogadorAbre(t);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000));
  trocaDeRede(t, pl);
  await flush();
  assert.equal(rede.VTT_RECONNECT_BASE_MS, VTT_RECONNECT_BASE_MS, "a primeira volta espera 2 s");
  assert.deepEqual(voltas(clock), [VTT_RECONNECT_BASE_MS], "a primeira volta sai depois da espera base");
  const send = t.node.WebSocket.prototype.send;
  t.node.WebSocket.prototype.send = () => {}; // sem sinal: o nó nunca confirma o registro
  clock.fireAll();
  await flush();
  net.clock.fire(VTT_WAKE_TIMEOUT_MS);
  await flush();
  assert.deepEqual(voltas(clock), [VTT_RECONNECT_BASE_MS * 2], "a tentativa que falhou dobra a espera");
  assert.match(renderPlayerConnection(pl), /tentando voltar sozinh/i);
  t.node.WebSocket.prototype.send = send;
  clock.fireAll();
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo" && pl.vttConnection.status === "open", 8000), `o sinal voltou: ao vivo (${pl.syncStatus}, ${pl.vttConnection.status})`);
  trocaDeRede(t, pl);
  await flush();
  assert.deepEqual(voltas(clock), [VTT_RECONNECT_BASE_MS], "caiu de novo depois de voltar: a espera recomeça da base");
  pl.syncPeer.close();
  assert.equal(clock.live().length, 0, "fechar a mesa cancela a volta agendada");
  fim(t, t.gm);
});

test("Mestre fora da mesa: aviso claro, sem pedir toque, e a entrada acontece sozinha quando ele chega", async () => {
  const t = await mestreEmRede();
  const id = t.gm.campaignId;
  t.gm.syncPeer.close();
  const { pl, net } = await jogadorAbre(t);
  await flush();
  assert.equal(pl.vttConnection.status, "waiting_peer");
  assert.match(renderPlayerConnection(pl), /Mestre/);
  net.clock.fire(VTT_WAITING_PEER_TIMEOUT_MS);
  assert.equal(pl.vttConnection.status, "gm_absent");
  const aviso = renderPlayerConnection(pl);
  assert.match(aviso, /O Mestre ainda não abriu a mesa/, "diz o que está acontecendo");
  assert.match(aviso, /você entra sozinh/i, "diz que a entrada é automática");
  const volta = createDungeonSessionState({ campaignId: id, syncPeer: null });
  volta.campaignDoc = await t.store.loadCampaign(id);
  assert.equal(await resumeHostSession(volta, { store: t.store, network: deviceNet(t.node, t.rtc.createPeerConnection).network }), "resumed");
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000), `entrou sozinho (${pl.syncStatus}, ${pl.vttConnection?.status})`);
  await opDoMestreChega(volta, pl, "o Mestre chegou");
  fim(t, pl, volta);
});
