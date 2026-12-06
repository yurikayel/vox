/**
 * @file MVP-29/E1: expulsar corta de verdade no host. O expulso não recebe mais `COMMIT_OP` nem snapshot, o `JOIN`
 * (HELLO_SYNC) do mesmo `routeId` é recusado, o corte sobrevive ao F5 do Mestre e quem não foi expulso segue recebendo.
 * Limite conhecido: a `roomKey` não muda, então o expulso pode voltar com outra conta pelo mesmo convite.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";

const ID = "mesa-expulsao";
const makeStore = (backend = createMemoryVttBackend()) => createVttStore(backend, {
  requestPersistenceFn: async () => ({ persisted: true, isSupported: true }),
  estimateStorageFn: async () => ({ quota: 100000, usage: 100, percentage: 0.1, isSupported: true }),
  checkPersistenceFn: async () => true,
});

async function mesa() {
  const [gm, bad, good] = [await generateVttKeypair(), await generateVttKeypair(), await generateVttKeypair()];
  const [roomKey, hub, backend] = [generateRoomKey(), createInMemorySyncHub(), createMemoryVttBackend()];
  const gmStore = makeStore(backend);
  await gmStore.saveCampaign(createCampaign({ id: ID, name: "Mesa", gmRouteId: gm.routeId }));
  const mkGm = (transport) => createVttSyncPeer({ role: "gm", campaignId: ID, keypair: gm, store: makeStore(backend), transport, roomKey });
  const mkPlayer = (kp) => {
    const received = [];
    const transport = hub.connect(kp.routeId);
    transport.onMessage((m) => received.push(m));
    const peer = createVttSyncPeer({ role: "player", campaignId: ID, keypair: kp, store: makeStore(), transport, roomKey, gmRouteId: gm.routeId });
    return { peer, received };
  };
  const gmPeer = mkGm(hub.connect(gm.routeId));
  const [b, g] = [mkPlayer(bad), mkPlayer(good)];
  b.peer.join(); g.peer.join();
  await settlePeers(gmPeer, b.peer, g.peer);
  return { gm, bad, good, gmPeer, b, g, hub, mkGm, mkPlayer, roomKey, settle: (...p) => settlePeers(gmPeer, b.peer, g.peer, ...p) };
}

const kinds = (p, kind) => p.received.filter((m) => m.kind === kind).length;
const note = (text) => ({ type: "NOTE_UPSERT", payload: { id: `n-${text}`, text } });

test("expulso não recebe COMMIT_OP depois da expulsão; o outro jogador continua recebendo", async () => {
  const t = await mesa();
  await t.gmPeer.dispatchOp(note("antes"));
  await t.settle();
  const [beforeBad, beforeGood] = [kinds(t.b, "COMMIT_OP"), kinds(t.g, "COMMIT_OP")];
  await t.gmPeer.dispatchOp({ type: "SAFETY_EXPEL", payload: { routeId: t.bad.routeId } });
  await t.gmPeer.dispatchOp({ type: "CHRONICLE_APPEND", payload: { text: "depois" } });
  await t.settle();
  assert.equal(kinds(t.b, "COMMIT_OP"), beforeBad, "o expulso não recebe op nenhuma após a expulsão");
  assert.ok(kinds(t.g, "COMMIT_OP") > beforeGood, "quem não foi expulso segue recebendo");
});

test("JOIN do mesmo routeId é recusado: sem snapshot e com OP_REJECTED revoked", async () => {
  const t = await mesa();
  await t.gmPeer.dispatchOp({ type: "SAFETY_EXPEL", payload: { routeId: t.bad.routeId } });
  await t.settle();
  const snaps = kinds(t.b, "SNAPSHOT_FILTERED");
  t.b.peer.join();
  await t.settle();
  assert.equal(kinds(t.b, "SNAPSHOT_FILTERED"), snaps, "novo JOIN não devolve o estado");
  assert.ok(t.b.received.some((m) => m.kind === "OP_REJECTED" && m.reason === "revoked"));
  assert.equal(t.gmPeer.getPeerCount(), 1, "só o jogador não expulso conta como presente");
});

test("após F5 do Mestre o expulso continua bloqueado (lista vive no documento da campanha)", async () => {
  const t = await mesa();
  await t.gmPeer.dispatchOp({ type: "SAFETY_EXPEL", payload: { routeId: t.bad.routeId } });
  await t.settle();
  t.gmPeer.close();
  const gm2 = t.mkGm(t.hub.connect(t.gm.routeId)); // F5: par novo, mesmo armazenamento
  const snaps = kinds(t.b, "SNAPSHOT_FILTERED");
  t.b.peer.join();
  await settlePeers(gm2, t.b.peer);
  assert.equal(kinds(t.b, "SNAPSHOT_FILTERED"), snaps, "o Mestre recarregado segue recusando o expulso");
  assert.ok(t.b.received.some((m) => m.kind === "OP_REJECTED" && m.reason === "revoked"));
  t.g.peer.join();
  await settlePeers(gm2, t.g.peer);
  assert.equal(gm2.getPeerCount(), 1, "quem não foi expulso entra normalmente");
});

test("Zero-Spoiler segue: o jogador não expulso não recebe op de Mestre fora da lista branca", async () => {
  const t = await mesa();
  await t.gmPeer.dispatchOp({ type: "SAFETY_EXPEL", payload: { routeId: t.bad.routeId } });
  await t.settle();
  const before = kinds(t.g, "COMMIT_OP");
  await t.gmPeer.dispatchOp({ type: "GM_NOTE_UPSERT", payload: { id: "s", text: "segredo" } });
  await t.settle();
  assert.equal(kinds(t.g, "COMMIT_OP"), before, "op secreta do Mestre não vaza");
});
