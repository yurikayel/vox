/**
 * @file SUB-24d: o Mestre pede um teste pela tela da Mesa (formulário "Pedir teste"). O pedido entra pelo caminho normal
 * da campanha; o jogador alvo vê o botão Rolar sem a CD no estado de sincronização; a rolagem aparece na Crônica e a
 * revelação mostra a CD e o resultado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { dispatchDungeonFormSubmit, SUBMIT_FORMS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { listCheckTargets, renderCheckRequestForm, submitCheckRequest } from "../client/js/dungeon/check-request-ui.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { checkEntryText } from "../client/js/dungeon/vtt-check-request.js";
import { renderChronicleEntry } from "../client/js/dungeon/screen-table-layout.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";

const GM = "vx_gm";
const PLAYER = "vx_jogador";

async function gmSession() {
  const store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "camp-24d", name: "Mesa", gmRouteId: GM });
  const sheet = { ...Object.values(camp.sheetsById)[0], owner_pubkey_p256: PLAYER };
  const saved = await store.saveCampaign({ ...camp, sheetsById: { ...camp.sheetsById, [sheet.character_id]: sheet } });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  Object.assign(state.sheet, { system: { id: "t20", version: 1 }, attributes_lww: { level: 3, abilities: { dex: 14 } }, pools_base: { hp_max: 20, hp_current: 20 }, inventory_orset: {} });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store };
}

const formOf = (fields, checked = [PLAYER], dataset = {}) => ({
  dataset,
  querySelector: (sel) => (sel in fields ? { value: fields[sel], checked: fields[sel] === "on" } : null),
  querySelectorAll: () => checked.map((value) => ({ value })),
});
const ctx = (store) => ({ viewOpts: { store }, redraw() {}, settle: (p) => p });

test("o formulário está registrado e só aparece para o Mestre", async () => {
  const { state } = await gmSession();
  assert.ok(SUBMIT_FORMS.has("check-request-form"));
  assert.match(renderCheckRequestForm(state, true), /data-dungeon="check-request-form"/);
  assert.equal(renderCheckRequestForm(state, false), "");
});

test("lista os donos de ficha; a rota do Mestre conta (mesa de um aparelho só)", async () => {
  const { state } = await gmSession();
  assert.deepEqual(listCheckTargets(state).map((t) => t.routeId), [PLAYER]);
  const sheets = state.campaignDoc.sheetsById;
  const gmSheet = { ...Object.values(sheets)[0], character_id: "sheet-gm", owner_pubkey_p256: GM };
  const solo = { campaignDoc: { sheetsById: { ...sheets, "sheet-gm": gmSheet } } };
  assert.deepEqual(listCheckTargets(solo).map((t) => t.routeId), [PLAYER, GM]);
});

test("campanha nova, ficha sem dono: o formulário monta e o alvo é a rota do Mestre", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const saved = await store.saveCampaign(createCampaign({ id: "camp-nova", name: "Mesa", gmRouteId: GM }));
  assert.equal(Object.values(saved.sheetsById)[0].owner_pubkey_p256 || "", "");
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  Object.assign(state.sheet, { system: { id: "t20", version: 1 }, attributes_lww: { level: 3, abilities: { dex: 14 } }, pools_base: { hp_max: 20, hp_current: 20 }, inventory_orset: {} });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  assert.deepEqual(listCheckTargets(state).map((t) => t.routeId), [GM]);
  assert.match(renderCheckRequestForm(state, true), /data-dungeon="check-request-form"/);
  const skill = renderCheckRequestForm(state, true).match(/<option value="([^"]+)"/)[1];
  await dispatchDungeonFormSubmit("check-request-form", state, formOf({ "[name=checkSkill]": skill, "[name=checkDc]": "15", "[name=checkDcHidden]": "on" }, [GM]), ctx(store));
  const [req] = Object.values(state.campaignDoc.checkRequestsById);
  assert.deepEqual(req.targets, [GM]);
  assert.equal(req.dc, undefined);
});

test("Mestre pede, jogador vê Rolar sem a CD, rola na Crônica e a revelação mostra a CD", async () => {
  const { state, store } = await gmSession();
  const skill = state.sheet && renderCheckRequestForm(state, true).match(/<option value="([^"]+)"/)[1];
  await dispatchDungeonFormSubmit("check-request-form", state, formOf({ "[name=checkSkill]": skill, "[name=checkDc]": "15", "[name=checkDcHidden]": "on" }), ctx(store));
  const request = Object.values(state.campaignDoc.checkRequestsById)[0];
  assert.equal(request.dcHidden, true);
  assert.equal("dc" in request, false, "a CD oculta não vai para o estado");
  assert.deepEqual(request.targets, [PLAYER]);
  const entry = state.chronicle.find((e) => e.badge === "Pedido");
  assert.match(entry.text, /CD oculta/);
  assert.doesNotMatch(JSON.stringify(state.campaignDoc), /"dc":15/);

  const player = { ...state, viewerRole: "player", joinMode: "p2p_player", vttKeypair: { routeId: PLAYER } };
  assert.match(renderChronicleEntry(entry, player), /data-dungeon="check-roll"/);

  await ACTION_HANDLERS["check-roll"](player, { dataset: { requestId: request.requestId }, closest: () => null }, null, { store });
  assert.match(renderCheckRequestForm(state, true), /name="revealDc"/);
  const reveal = formOf({ "[name=revealDc]": "15" }, [], { requestId: request.requestId });
  await dispatchDungeonFormSubmit("check-reveal-form", state, reveal, ctx(store));
  const revealed = state.campaignDoc.checkRequestsById[request.requestId];
  assert.equal(revealed.status, "revealed");
  const result = state.chronicle.find((e) => e.badge === "Resultado");
  assert.match(checkEntryText(result, state.campaignDoc), /CD 15/);
});

test("CD pública: o pedido mostra a CD e o Revelar não pede número", async () => {
  const { state, store } = await gmSession();
  await submitCheckRequest(state, { targets: [PLAYER], skillId: "acrobacia", dc: 12, dcHidden: false }, { store });
  assert.match(state.chronicle.find((e) => e.badge === "Pedido").text, /CD 12/);
  assert.doesNotMatch(renderCheckRequestForm(state, true), /name="revealDc"/);
});

test("CD inválida ou nenhum jogador: avisa e não grava nada", async () => {
  const { state, store } = await gmSession();
  assert.equal(await submitCheckRequest(state, { targets: [], skillId: "acrobacia", dc: 15 }, { store }), false);
  assert.equal(await submitCheckRequest(state, { targets: [PLAYER], skillId: "acrobacia", dc: 99 }, { store }), false);
  assert.match(state.checkRequestNotice, /CD de 1 a 60/);
  assert.equal(Object.keys(state.campaignDoc.checkRequestsById || {}).length, 0);
});
