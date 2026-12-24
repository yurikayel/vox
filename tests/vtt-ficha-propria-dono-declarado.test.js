/**
 * @file A ficha que o jogador declara como dele (`owner_pubkey_p256`) conta como própria mesmo sem token dele: chega
 * inteira ao aparelho dele, o delta segue a mesma regra do snapshot e a gravação dele no Mestre não apaga dado da ficha.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";
import { createCharacterSheetDoc } from "../client/js/rpg-sheet-and-lore.js";

const GM = "vx_gm";
const ANA = "vx_ana";
const ADAGA = { "item-adaga": { name: "Adaga", qty: 1 } };

/** Ficha da Ana feita no celular dela: Ladina nv 3, Des 18, PV 27, com uma adaga. */
const anaSheet = () =>
  createCharacterSheetDoc({
    character_id: "ficha_ana",
    owner_pubkey_p256: ANA,
    name: "Ana", class_name: "Ladina", level: 3, armor_class: 14, abilities: { str: 10, dex: 18, con: 12, int: 13, wis: 11, cha: 14 },
    pools_base: { hp_max: 27 },
    inventory_orset: ADAGA,
  });

/** Mesa do Mestre: a ativa é a ficha do Mestre, sem token na camada do jogador; a Ana ainda não tem token. */
function table() {
  const gmSheet = createCharacterSheetDoc({ character_id: "ficha_gm", owner_pubkey_p256: GM, name: "Capanga", class_name: "Guerreiro" });
  return createCampaign({ id: "mesa", name: "Mesa", gmRouteId: GM, activeSheetId: "ficha_gm", sheetsById: { ficha_gm: gmSheet, ficha_ana: anaSheet() } });
}

function anaPhone(camp, sent) {
  const phone = createDungeonSessionState();
  phone.joinMode = "p2p_player";
  phone.vttKeypair = { routeId: ANA };
  phone.syncPeer = { dispatchOp: async (op) => (sent.push(op), null) };
  hydrateStateFromCampaign(phone, projectStateForPlayer(camp, "player", ANA));
  return phone;
}

test("o celular da Ana recebe a ficha dela inteira, com o dono, mesmo sem token dela", () => {
  const own = projectStateForPlayer(table(), "player", ANA).sheetsById.ficha_ana;
  assert.equal(own.owner_pubkey_p256, ANA);
  assert.equal(own.attributes_lww.abilities.dex, 18);
  assert.equal(own.attributes_lww.class_name, "Ladina");
  assert.equal(own.pools_base.hp_max, 27);
  assert.deepEqual(own.inventory_orset, ADAGA);
});

test("a tela da Ana abre a ficha dela, e não outra que sobrou no snapshot", () => {
  const phone = anaPhone(table(), []);
  assert.equal(phone.sheet.character_id, "ficha_ana");
  assert.equal(phone.sheet.attributes_lww.abilities.dex, 18);
});

test("a Ana troca só o nome e o Mestre guarda atributos, PV, inventário e classe", async () => {
  const camp = table();
  const sent = [];
  await updateSheetBasicInfo(anaPhone(camp, sent), { name: "Ana Sombra" });
  assert.equal(sent.length, 1);
  const op = createVttOp({ ...sent[0], lamport: 5, ts: 1 });
  const saved = reduceCampaign(camp, op).sheetsById.ficha_ana;
  assert.equal(saved.attributes_lww.name, "Ana Sombra");
  assert.equal(saved.attributes_lww.class_name, "Ladina");
  assert.equal(saved.attributes_lww.abilities.dex, 18);
  assert.equal(saved.pools_base.hp_max, 27);
  assert.deepEqual(saved.inventory_orset, ADAGA);
});

test("delta: a op da ficha declarada vai inteira à dona, como no snapshot; a outra pede snapshot", () => {
  const camp = table();
  const upsert = createVttOp({ type: "SHEET_UPSERT", actor: GM, lamport: 5, ts: 1, payload: { sheet: anaSheet() } });
  assert.equal(filterOpForPlayer(camp, upsert, ANA), upsert);
  assert.deepEqual(filterOpForPlayer(camp, upsert, "vx_bia"), { refreshSnapshot: true });
  const inv = createVttOp({ type: "INVENTORY_MUTATE", actor: GM, lamport: 6, ts: 1, payload: { sheetId: "ficha_ana" } });
  assert.equal(filterOpForPlayer(camp, inv, ANA), inv);
  assert.equal(filterOpForPlayer(camp, inv, "vx_bia"), null);
});
