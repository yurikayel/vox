/**
 * @file P0 (F109), pelo canal de verdade (Mestre e jogador ligados por `createInMemorySyncHub`): a ficha de um NPC do Mestre
 * (com a ação "VENENO_NPC" e o item "CARTA_DO_TRAIDOR") e a condição de um token da camada do Mestre não chegam ao jogador por
 * nenhuma mensagem, nem pelas ops nem pelos snapshots. A ficha do próprio jogador chega pelo canal normalmente.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";

const ID = "mesa-canal-ficha";
const SEGREDOS = ["VENENO_NPC", "CARTA_DO_TRAIDOR", "Envenenado-do-mestre"];

const ficha = (id, nome, extra = {}) => ({
  schema_version: "1.0.0", character_id: id, campaign_id: ID, owner_pubkey_p256: "",
  attributes_lww: { name: nome, armor_class: 12, level: 1 }, pools_base: { hp_max: 20 }, delta_ledger: [],
  inventory_orset: {}, spatial_state: {}, sheet_meta: { clickable_actions: [], notes_gm: "", notes_public: "" }, ...extra,
});

/** Mestre e um jogador ligados pelo hub; o jogador é dono da ficha "a", e o NPC "npc" tem ação e item secretos. */
async function mesa() {
  const [gm, player] = [await generateVttKeypair(), await generateVttKeypair()];
  const store = createVttStore(createMemoryVttBackend(), {
    requestPersistenceFn: async () => ({ persisted: true, isSupported: true }),
    estimateStorageFn: async () => ({ quota: 100000, usage: 100, percentage: 0.1, isSupported: true }),
    checkPersistenceFn: async () => true,
  });
  const npc = ficha("npc", "Capanga", {
    inventory_orset: { carta: { itemId: "carta", name: "CARTA_DO_TRAIDOR", qty: 1 } },
    sheet_meta: { clickable_actions: [{ id: "act-veneno", label: "VENENO_NPC", roll: "1d20", damage: "1d6", tag: "ataque" }], notes_gm: "", notes_public: "" },
  });
  const camp = createCampaign({ id: ID, name: "Mesa", gmRouteId: gm.routeId, sheetsById: { a: ficha("a", "Ana"), npc }, activeSheetId: "a" });
  const tk = (tokenId, layer, owner, sheetId) => ({ tokenId, name: tokenId, layer, floorZ: 0, x: 1, y: 1, ownerRouteId: owner, sheetId, hpVisible: "status", conditions: [] });
  camp.scenesById[camp.activeSceneId].tokens = [tk("ta", "player", player.routeId, "a"), tk("tnpc", "gm", "", "npc")];
  await store.saveCampaign(camp);
  const hub = createInMemorySyncHub();
  const roomKey = generateRoomKey();
  const gmPeer = createVttSyncPeer({ role: "gm", campaignId: ID, keypair: gm, store, transport: hub.connect(gm.routeId), roomKey, now: () => 1_000_000 });
  const wire = hub.connect(player.routeId);
  const got = [];
  wire.onMessage((m) => got.push(m));
  wire.send(gm.routeId, { roomKey, kind: "HELLO_SYNC" });
  await settlePeers(gmPeer);
  got.length = 0;
  return { gmPeer, got, camp, sceneId: camp.activeSceneId };
}

const enviado = (got) => JSON.stringify(got);

test("ações, itens, moedas e PV da ficha do NPC não chegam ao jogador por nenhuma mensagem do canal", async () => {
  const { gmPeer, got } = await mesa();
  await gmPeer.dispatchOp({ type: "SHEET_ACTION_UPSERT", payload: { sheetId: "npc", action: { id: "veneno2", label: "VENENO_NPC 2", roll: "1d20" } } });
  await gmPeer.dispatchOp({ type: "SHEET_ACTION_REMOVE", payload: { sheetId: "npc", actionId: "act-veneno" } });
  await gmPeer.dispatchOp({ type: "INVENTORY_MUTATE", payload: { sheetId: "npc", kind: "add", itemId: "x", name: "CARTA_DO_TRAIDOR 2", qty: 1 } });
  await gmPeer.dispatchOp({ type: "CURRENCY_DELTA", payload: { sheetId: "npc", coins: { gp: 5 } } });
  await gmPeer.dispatchOp({ type: "SHEET_DELTA", payload: { sheetId: "npc", target_pool: "gold", delta: 3 } });
  assert.deepEqual(got, [], "ação, item, moeda e ouro do NPC: nenhuma mensagem ao jogador");
  await gmPeer.dispatchOp({ type: "SHEET_DELTA", payload: { sheetId: "npc", target_pool: "hp_current", delta: -5 } });
  assert.deepEqual(got.map((m) => m.kind), ["SNAPSHOT_FILTERED"], "o PV do NPC muda o token que o jogador vê: um snapshot filtrado");
  for (const segredo of SEGREDOS) assert.ok(!enviado(got).includes(segredo), `${segredo} não saiu`);
  gmPeer.close();
});

test("a condição de um token do Mestre não chega ao jogador, e a de um token do jogador chega", async () => {
  const { gmPeer, got, sceneId } = await mesa();
  await gmPeer.dispatchOp({ type: "TOKEN_CONDITION_SET", payload: { sceneId, tokenId: "tnpc", condition: { id: "veneno", label: "Envenenado-do-mestre", turns: 3 } } });
  assert.deepEqual(got, [], "token da camada do Mestre: nada");
  await gmPeer.dispatchOp({ type: "TOKEN_CONDITION_SET", payload: { sceneId, tokenId: "ta", condition: { id: "atordoado", label: "Atordoado", turns: 1 } } });
  assert.deepEqual(got.map((m) => m.kind), ["COMMIT_OP"], "token do jogador: a op chega");
  assert.ok(!enviado(got).includes("Envenenado-do-mestre"));
  gmPeer.close();
});

test("a ficha do próprio jogador chega pelo canal, com a op inteira", async () => {
  const { gmPeer, got } = await mesa();
  await gmPeer.dispatchOp({ type: "INVENTORY_MUTATE", payload: { sheetId: "a", kind: "add", itemId: "pocao", name: "Poção", qty: 1 } });
  assert.deepEqual(got.map((m) => m.kind), ["COMMIT_OP"]);
  assert.equal(got[0].op.payload.name, "Poção");
  gmPeer.close();
});
