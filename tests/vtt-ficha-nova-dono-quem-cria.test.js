/**
 * @file A ficha nova (assistente ou import `.voxchar`) nasce com quem a cria como dono, e não com o dono da ficha
 * aberta no aparelho. Com a ficha da Ana aberta no Mestre, o NPC que ele cria não chega inteiro ao celular da Ana.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { exportVoxchar, freshSheet, importVoxchar } from "../client/js/dungeon/voxchar.js";
import { createCharacterSheetDoc } from "../client/js/rpg-sheet-and-lore.js";

const GM = "vx_gm";
const ANA = "vx_ana";

/** Mesa do Mestre cuja ficha ativa é a da Ana (ex.: `.voxchar` importado sem ficha e a da Ana gravada primeiro). */
async function gmWithAnaActive() {
  const store = createVttStore(createMemoryVttBackend());
  const ana = createCharacterSheetDoc({ character_id: "ficha_ana", owner_pubkey_p256: ANA, name: "Ana" });
  const saved = await store.saveCampaign(createCampaign({ id: "mesa", name: "Mesa", gmRouteId: GM, activeSheetId: "ficha_ana", sheetsById: { ficha_ana: ana } }));
  const state = createDungeonSessionState();
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store };
}

const npcIds = (camp) => Object.keys(camp.sheetsById).filter((id) => id !== "ficha_ana");

test("o NPC que o Mestre cria com a ficha da Ana aberta é dele, e o celular da Ana não o recebe inteiro", async () => {
  const { state, store } = await gmWithAnaActive();
  assert.equal(state.sheet.owner_pubkey_p256, ANA);
  assert.equal((await finishQuick(state, "Lich Secreto", { store })).ok, true);
  assert.equal((await finishQuick(state, "Lich Dois", { store })).ok, true);
  const camp = state.campaignDoc;
  const ids = npcIds(camp);
  assert.equal(ids.length, 2);
  const seen = projectStateForPlayer(camp, "player", ANA).sheetsById;
  for (const id of ids) {
    assert.equal(camp.sheetsById[id].owner_pubkey_p256, GM);
    assert.equal(seen[id]?.pools_base, undefined, "pools do NPC não chegam à Ana");
    assert.equal(seen[id]?.inventory_orset, undefined, "inventário do NPC não chega à Ana");
  }
  assert.equal(seen.ficha_ana.owner_pubkey_p256, ANA);
});

test("delta: o SHEET_UPSERT do NPC novo não vai inteiro à Ana; ela pede snapshot", async () => {
  const { state, store } = await gmWithAnaActive();
  await finishQuick(state, "Lich Secreto", { store });
  const camp = state.campaignDoc;
  const npc = camp.sheetsById[npcIds(camp)[0]];
  const op = createVttOp({ type: "SHEET_UPSERT", actor: GM, lamport: 9, ts: 1, payload: { sheet: { ...npc, pools_base: { hp_max: 99 } } } });
  assert.deepEqual(filterOpForPlayer(camp, op, ANA), { refreshSnapshot: true });
});

test("import de .voxchar no Mestre com a ficha da Ana aberta também nasce do Mestre", async () => {
  const { state, store } = await gmWithAnaActive();
  const art = exportVoxchar(createCharacterSheetDoc({ character_id: "x", owner_pubkey_p256: ANA, name: "Bram" }));
  await importVoxchar(state, { bytes: art.bytes }, { store });
  const camp = state.campaignDoc;
  assert.equal(camp.sheetsById[npcIds(camp)[0]].owner_pubkey_p256, GM);
});

test("freshSheet: dono é quem cria (rota do aparelho, ou ator local sem rota)", () => {
  const sheet = { owner_pubkey_p256: ANA };
  assert.equal(freshSheet({ vttKeypair: { routeId: "vx_bia" }, localActor: "local", sheet }).owner_pubkey_p256, "vx_bia");
  assert.equal(freshSheet({ localActor: "local", sheet }).owner_pubkey_p256, "local");
});
