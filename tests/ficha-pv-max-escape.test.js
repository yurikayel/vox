/**
 * @file Ficha da mesa: o PV máximo que chega de outro aparelho não vira marcação na tela da ficha.
 *
 * A ficha com `schema_version` entra sem normalizar `pools_base`; o valor de `hp_max` precisa ser número antes de ir
 * ao HTML, tanto para o Mestre (ficha de jogador) quanto para o jogador (ficha mandada pelo Mestre).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";

/**
 * Monta a tela da ficha depois de receber uma ficha com o `hp_max` dado.
 * @param {unknown} hpMax valor mandado por outro aparelho.
 * @returns {string} HTML da tela da ficha.
 */
function telaComPvMax(hpMax) {
  const base = createDungeonSessionState({ peerAliases: {} });
  const ficha = { ...base.sheet, character_id: "outra", schema_version: 1, pools_base: { hp_max: hpMax } };
  const vazia = { ...createCampaign({ id: "camp-x", name: "Mesa", gmRouteId: "vx_gm" }), sheetsById: {}, activeSheetId: "" };
  const campanha = reduceCampaign(vazia, createVttOp({ type: "SHEET_UPSERT", actor: "vx_jogador", payload: { sheet: ficha } }));
  const state = createDungeonSessionState({ peerAliases: {} });
  hydrateStateFromCampaign(state, campanha);
  return renderSheetScreen(state);
}

test("hp_max com marcação vinda de outro aparelho não entra como HTML", () => {
  const html = telaComPvMax('<img src=x onerror=alert(1)>');
  assert.equal(html.includes("<img src=x"), false);
});

test("hp_max numérico segue aparecendo como número", () => {
  assert.match(telaComPvMax(40), /Vida Total<\/span><strong>[^<]* \/ 40</);
});
