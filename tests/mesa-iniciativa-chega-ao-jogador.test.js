/**
 * @file #955: a iniciativa rolada pelo Mestre chega ao jogador (projeção Zero-Spoiler: sem combatente da Camada GM).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";

const tok = (tokenId, name, layer, owner) => ({ tokenId, ownerRouteId: owner, name, initials: name.slice(0, 2), color: "#78d6cf", floorZ: 0, x: 1, y: 1, sizeCells: 1, layer, hpVisible: "status", hpCurrent: 10, hpMax: 10 });

test("#955: (regressão) INITIATIVE_SET_ENTRY e INITIATIVE_NEXT do Mestre chegam ao jogador, sem o NPC da Camada GM", async () => {
  const gm = await generateVttKeypair();
  const p1 = await generateVttKeypair();
  const roomKey = generateRoomKey();
  const gmStore = createVttStore(createMemoryVttBackend());
  const p1Store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "mesa-ini", name: "Mesa", gmRouteId: gm.routeId });
  camp.scenesById["sc-cripta"].tokens = [
    tok("t-lyra", "Lyra", "player", p1.routeId),
    tok("t-kael", "Kael", "player", gm.routeId),
    tok("t-npc", "Espreitador", "gm", gm.routeId),
  ];
  await gmStore.saveCampaign(camp);
  const hub = createInMemorySyncHub();
  const gmPeer = createVttSyncPeer({ role: "gm", campaignId: "mesa-ini", keypair: gm, store: gmStore, transport: hub.connect(gm.routeId), roomKey });
  const p1Peer = createVttSyncPeer({ role: "player", campaignId: "mesa-ini", keypair: p1, store: p1Store, transport: hub.connect(p1.routeId), roomKey, gmRouteId: gm.routeId });
  p1Peer.join();
  await settlePeers(gmPeer, p1Peer);

  const rolls = [["t-lyra", "Lyra", 12, false], ["t-kael", "Kael", 18, false], ["t-npc", "Espreitador", 20, true]];
  for (const [tokenId, name, roll, hidden] of rolls) {
    await gmPeer.dispatchOp({ type: "INITIATIVE_SET_ENTRY", payload: { entry: { tokenId, name, roll, tieBreak: 0, hidden } } });
  }
  await settlePeers(gmPeer, p1Peer);
  const seen = (await p1Store.loadCampaign("mesa-ini")).initiative;
  assert.deepEqual(seen.entries.map((e) => e.name), ["Kael", "Lyra"], "ordem do Mestre, sem o NPC da Camada GM");
  assert.equal(seen.active, true);

  await gmPeer.dispatchOp({ type: "INITIATIVE_NEXT", payload: {} });
  await settlePeers(gmPeer, p1Peer);
  const after = (await p1Store.loadCampaign("mesa-ini")).initiative;
  assert.equal(after.entries[after.turnIndex].name, "Kael", "o turno saiu do NPC oculto e a vez é do primeiro visível");
  assert.equal(after.round, 1);
  gmPeer.close();
  p1Peer.close();
});
