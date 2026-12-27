/**
 * @file Projeção do jogador: campos internos de fichas alheias ficam fora; o PV delas segue pelo token.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { buildPartyView } from "../client/js/dungeon/party-view-model.js";
import { tokenHp } from "../client/js/dungeon/token-ficha.js";

const sheet = (id, hpMax) => ({
  character_id: id,
  campaign_id: "camp",
  name: id,
  role_title: "Bardo",
  owner_pubkey_p256: "chave",
  attributes_lww: { name: id, level: 2, armor_class: 15, class_name: "Bardo", abilities: { str: 8 }, conditions: ["prone"] },
  pools_base: { hp_max: hpMax },
  delta_ledger: [],
  inventory_orset: { adaga: { id: "adaga", qty: 1 } },
  system_choices: { conditions: ["prone"] },
  spatial_state: { x: 1 },
  sheet_meta: { notes_gm: "x", favorites: ["adaga"] },
});
const token = (tokenId, sheetId, ownerRouteId, hpVisible) => ({
  tokenId, sheetId, ownerRouteId, hpVisible, layer: "player", floorZ: 0, x: 1, y: 1, hpCurrent: 1, hpMax: 1,
});

function campaign(hpVisible = "exact") {
  return {
    activeSceneId: "s1",
    sheetsById: { ana: sheet("ana", 30), bia: sheet("bia", 7822) },
    scenesById: {
      s1: {
        floors: [{ z: 0 }],
        tokens: [token("t-ana", "ana", "vx_ana", "exact"), token("t-bia", "bia", "vx_bia", hpVisible)],
      },
    },
  };
}

test("ficha alheia chega só com a lista de permissão; a própria chega completa", () => {
  const view = projectStateForPlayer(campaign(), "player", "vx_ana");
  assert.deepEqual(view.sheetsById.bia, {
    character_id: "bia",
    campaign_id: "camp",
    reduced: true,
    name: "bia",
    armor_class: 15,
    attributes_lww: { name: "bia", armor_class: 15 },
  });
  assert.equal(view.sheetsById.ana.pools_base.hp_max, 30);
  assert.deepEqual(view.sheetsById.ana.sheet_meta.favorites, ["adaga"]);
  assert.ok(view.sheetsById.ana.inventory_orset.adaga);
});

test("cada campo fora da lista some da ficha alheia", () => {
  const bia = projectStateForPlayer(campaign(), "player", "vx_ana").sheetsById.bia;
  for (const key of ["pools_base", "delta_ledger", "inventory_orset", "system_choices", "spatial_state", "sheet_meta", "role_title", "owner_pubkey_p256"]) {
    assert.equal(bia[key], undefined, key);
  }
  for (const key of ["level", "class_name", "abilities", "conditions"]) assert.equal(bia.attributes_lww[key], undefined, key);
});

test("sem identidade, nenhuma ficha vem completa", () => {
  const view = projectStateForPlayer(campaign(), "player", "");
  assert.equal(view.sheetsById.ana.pools_base, undefined);
  assert.equal(view.sheetsById.bia.inventory_orset, undefined);
});

test("o Mestre vê tudo, como antes", () => {
  const view = projectStateForPlayer(campaign(), "gm", "vx_gm");
  assert.equal(view.sheetsById.bia.pools_base.hp_max, 7822);
  assert.deepEqual(view.sheetsById.bia.delta_ledger, []);
  assert.ok(view.sheetsById.bia.inventory_orset.adaga);
});

test("PV alheio vem pelo token: número com hpVisible exact, só rótulo com status", () => {
  const exact = projectStateForPlayer(campaign("exact"), "player", "vx_ana").scenesById.s1.tokens[1];
  assert.equal(exact.hpCurrent, 7822);
  assert.equal(exact.hpMax, 7822);
  const status = projectStateForPlayer(campaign("status"), "player", "vx_ana").scenesById.s1.tokens[1];
  assert.equal(status.hpCurrent, null);
  assert.equal(status.hpMax, null);
  assert.equal(status.hpStatus, "Ileso");
  assert.ok(!JSON.stringify(status).includes("7822"));
});

test("painel do grupo e tokenHp mostram o PV certo com a projeção", () => {
  const camp = projectStateForPlayer(campaign("exact"), "player", "vx_ana");
  const view = buildPartyView({ campaignDoc: camp });
  assert.deepEqual(view.map((m) => m.hp), ["Vida 30 / 30", "Vida 7822 / 7822"]);
  assert.deepEqual(tokenHp(camp.scenesById.s1.tokens[1], camp.sheetsById.bia), { hpCurrent: 7822, hpMax: 7822 });
});

test("painel do grupo mostra só o rótulo quando o PV alheio está em status", () => {
  const camp = projectStateForPlayer(campaign("status"), "player", "vx_ana");
  assert.equal(buildPartyView({ campaignDoc: camp })[1].hp, "Ileso");
});

test("token da ficha própria não é reescrito pela projeção", () => {
  const own = projectStateForPlayer(campaign(), "player", "vx_ana").scenesById.s1.tokens[0];
  assert.equal(own.hpCurrent, 1);
  assert.equal(own.hpMax, 1);
});

test("painel do grupo: classe e nível de ficha alheia ficam sem dado", () => {
  const camp = projectStateForPlayer(campaign("exact"), "player", "vx_ana");
  const [own, other] = buildPartyView({ campaignDoc: camp });
  assert.equal(own.level, "2");
  assert.equal(other.level, "—");
  assert.equal(other.role, "—");
});

test("sem token do viewer na cena, a ficha dele conta como alheia", () => {
  const camp = campaign();
  camp.scenesById.s1.tokens[0] = token("t-ana", "ana", "vx_outro", "exact");
  const ana = projectStateForPlayer(camp, "player", "vx_ana").sheetsById.ana;
  assert.equal(ana.pools_base, undefined);
  assert.equal(ana.inventory_orset, undefined);
  assert.equal(ana.attributes_lww.armor_class, 15);
});

test("ficha ligada a token do viewer é própria, mesmo sendo a de outro personagem", () => {
  const camp = campaign();
  camp.scenesById.s1.tokens[1] = token("t-bia", "bia", "vx_ana", "exact");
  const view = projectStateForPlayer(camp, "player", "vx_ana");
  assert.equal(view.sheetsById.bia.pools_base.hp_max, 7822);
});

test("sem identidade e token com dono vazio, nenhuma ficha vem completa", () => {
  const camp = campaign();
  camp.scenesById.s1.tokens = [token("t-ana", "ana", "", "exact"), token("t-bia", "bia", "", "exact")];
  const view = projectStateForPlayer(camp, "player", "");
  for (const id of ["ana", "bia"]) {
    assert.equal(view.sheetsById[id].pools_base, undefined, id);
    assert.equal(view.sheetsById[id].inventory_orset, undefined, id);
    assert.equal(view.sheetsById[id].sheet_meta, undefined, id);
  }
});

test("ficha própria: notas do Mestre zeradas e o resto de sheet_meta intacto", () => {
  const own = projectStateForPlayer(campaign(), "player", "vx_ana").sheetsById.ana;
  assert.equal(own.sheet_meta.notes_gm, "");
  assert.deepEqual(own.sheet_meta.favorites, ["adaga"]);
});
