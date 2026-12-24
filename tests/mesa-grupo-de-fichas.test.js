/**
 * @file Grupo de fichas de verdade na Mesa: a campanha aberta pelo caminho do app (salva no aparelho e reaberta) chega
 * inteira ao painel do grupo, às salvaguardas, à bandeja de tokens e à barra de status; "Adicionar ao mapa" de uma ficha
 * que não é a ativa grava o token no aparelho. Sem campanha salva, a ficha ativa ainda vai ao mapa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { buildPartyView, buildSavesView } from "../client/js/dungeon/party-view-model.js";
import { renderPartyPanel } from "../client/js/dungeon/screen-party-panels.js";
import { renderTokenTray } from "../client/js/dungeon/screen-token-tray.js";
import { buildHudStatus } from "../client/js/dungeon/hud-status-model.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const ficha = (id, name, hpMax, extra = {}) => ({ schema_version: "1.0.0", character_id: id, attributes_lww: { name, ...extra }, pools_base: { hp_max: hpMax }, delta_ledger: [] });
const FICHAS = [ficha("ana", "Ana", 14, { level: 2 }), ficha("bia", "Bia", 9, { level: 1 }), ficha("caio", "Caio", 22, { level: 3 })];

/**
 * Campanha salva no aparelho com as 3 fichas (a primeira é a ativa), reaberta pelo Mestre numa sessão nova.
 * @returns {Promise<{store: object, state: object}>} Store e sessão reaberta.
 */
async function mesaReaberta() {
  const store = createVttStore(createMemoryVttBackend());
  const sheetsById = Object.fromEntries(FICHAS.map((f) => [f.character_id, f]));
  const salva = await store.saveCampaign(createCampaign({ id: "cripta-1", name: "Cripta", system: "d20_fantasy", sheetsById, activeSheetId: "ana" }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await openSavedCampaign(state, salva.id, store);
  return { store, state };
}

const trayButton = (sheetId) => ({ dataset: { trayKind: "sheet", sheetId }, closest: () => ({ querySelector: () => null }) });

test("campanha com 3 fichas: o painel do grupo e as salvaguardas mostram as 3", async () => {
  const { state } = await mesaReaberta();
  assert.deepEqual(buildPartyView(state).map((m) => m.name), ["Ana", "Bia", "Caio"]);
  assert.deepEqual(buildSavesView(state).rows.map((r) => r.name), ["Ana", "Bia", "Caio"]);
  assert.equal((renderPartyPanel(state).match(/<li class="sv-party-row">/g) || []).length, 3);
  assert.match(renderPartyPanel(state), /Vida 22 \/ 22</);
});

test("a bandeja do Mestre lista as 3 fichas com 'Adicionar ao mapa'", async () => {
  const { state } = await mesaReaberta();
  const html = renderTokenTray(state, getActiveScene(state));
  for (const id of ["ana", "bia", "caio"]) assert.match(html, new RegExp(`data-sheet-id="${id}"`), id);
});

test("Adicionar ao mapa de uma ficha que não é a ativa cria o token e grava no aparelho", async () => {
  const { store, state } = await mesaReaberta();
  await ACTION_HANDLERS["tray-add"](state, trayButton("caio"), null, { store });
  const caio = getActiveScene(state).tokens.find((t) => t.sheetId === "caio");
  assert.ok(caio, "o token entrou na cena aberta");
  assert.deepEqual([caio.name, caio.layer, caio.hpMax], ["Caio", "player", 22]);
  const disco = await store.loadCampaign(state.campaignId);
  assert.ok(disco.scenesById[disco.activeSceneId].tokens.some((t) => t.sheetId === "caio"), "o token ficou salvo");
  assert.match(renderTokenTray(state, getActiveScene(state)), /disabled aria-label="No mapa: Caio"/);
});

test("barra de status: a ficha do token vem da campanha aberta; com a ficha ativa no mapa, vale a ativa", async () => {
  const { store, state } = await mesaReaberta();
  const ativa = state.sheet.character_id;
  const outra = FICHAS.find((f) => f.character_id !== ativa);
  await ACTION_HANDLERS["tray-add"](state, trayButton(outra.character_id), null, { store });
  assert.equal(buildHudStatus(state, getActiveScene(state))?.own.name, outra.attributes_lww.name);
  await ACTION_HANDLERS["tray-add"](state, trayButton(ativa), null, { store });
  assert.equal(buildHudStatus(state, getActiveScene(state))?.own.name, state.sheet.name);
});

test("sem campanha salva, 'Adicionar ao mapa' da ficha ativa cria o token", async () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  state.sheet = ficha("dora", "Dora", 11);
  const id = "dora";
  assert.match(renderTokenTray(state, getActiveScene(state)), new RegExp(`data-sheet-id="${id}"`));
  await ACTION_HANDLERS["tray-add"](state, trayButton(id), null, {});
  assert.ok(getActiveScene(state).tokens.some((t) => t.sheetId === id), "a ficha ativa ganhou token");
});
