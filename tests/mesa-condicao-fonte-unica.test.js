/**
 * @file Condição de token ligado a ficha numa mesa de verdade (Mestre com identidade, dono e outro jogador): a ficha é a
 * fonte única. Marcar ou desmarcar no token ou na ficha aparece igual para o Mestre, o dono e o resto da mesa, e a
 * marcação pelo token não regrava a ficha inteira (não apaga uma edição do dono que chegou antes).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { toggleConditionOnToken } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { toggleSheetCondition } from "../client/js/dungeon/dungeon-persistence-sheet-rest.js";
import { createAndSelectCampaign, updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderInitiativePanel } from "../client/js/dungeon/screen-table-tactics.js";
import { tokenConditions } from "../client/js/dungeon/token-ficha.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const TOKEN = "tok-kael";

/** Campanha 5e salva com o Mestre `gm`, a ficha de Kael e o token dela, do jogador `peerA`. */
async function mesaReal() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await createAndSelectCampaign(state, "Mesa", { system: "5e", store });
  await updateSheetBasicInfo(state, { name: "Kael" }, { store });
  const sheetId = state.sheet.character_id;
  const sceneId = getActiveScene(state).sceneId;
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId, token: { tokenId: TOKEN, name: "Kael", sheetId, layer: "player", ownerRouteId: "peerA", x: 2, y: 2 } }, { store });
  hydrateStateFromCampaign(state, await store.saveCampaign({ ...state.campaignDoc, gmRouteId: "gm" }));
  state.localActor = "gm";
  return { store, state, sheetId, sceneId };
}

/** Faz `fn` com a identidade de `actor` (o aparelho dele grava a mesma op) e volta ao Mestre. */
async function as(state, actor, fn) {
  state.localActor = actor;
  try { return await fn(); } finally { state.localActor = "gm"; }
}

const marked = (m) => m.state.campaignDoc.sheetsById[m.sheetId].system_choices?.conditions || [];

/** Condições que `peer` vê no token de Kael, pela projeção que o Mestre manda a ele. */
function seenBy(m, peer) {
  const doc = projectStateForPlayer(m.state.campaignDoc, "player", peer);
  const t = doc.scenesById[m.sceneId].tokens.find((x) => x.tokenId === TOKEN);
  return tokenConditions(t, doc.sheetsById[m.sheetId]).map((c) => c.label).sort();
}

function gmPanel(m) {
  return renderInitiativePanel({ ...m.state, selectedTokenId: TOKEN }, getActiveScene(m.state), true);
}

test("dono desmarca na ficha a condição que o Mestre marcou no token: some para o dono, para o resto e no painel do Mestre", async () => {
  const m = await mesaReal();
  await toggleConditionOnToken(m.state, TOKEN, "poisoned", { store: m.store });
  assert.deepEqual(marked(m), ["poisoned"]);
  assert.deepEqual(seenBy(m, "peerB"), ["Envenenado"]);
  await as(m.state, "peerA", () => toggleSheetCondition(m.state, "poisoned", { store: m.store }));
  assert.deepEqual(marked(m), []);
  assert.deepEqual(seenBy(m, "peerA"), [], "o dono não vê mais no mapa");
  assert.deepEqual(seenBy(m, "peerB"), [], "o resto da mesa também não");
  assert.match(gmPanel(m), /data-condition-id="poisoned" aria-pressed="false"/, "o botão do Mestre desmarca");
  const tok = getActiveScene(m.state).tokens.find((t) => t.tokenId === TOKEN);
  assert.deepEqual(tok.conditions, [], "o token não guarda cópia da condição da ficha");
});

test("condição marcada pelo dono na ficha chega ao mapa do resto da mesa", async () => {
  const m = await mesaReal();
  await as(m.state, "peerA", () => toggleSheetCondition(m.state, "blinded", { store: m.store }));
  assert.deepEqual(marked(m), ["blinded"]);
  assert.deepEqual(seenBy(m, "peerA"), ["Cego"]);
  assert.deepEqual(seenBy(m, "peerB"), ["Cego"], "a mesma condição é pública, marcada na ficha ou no token");
  assert.match(gmPanel(m), /data-condition-id="blinded" aria-pressed="true"/);
});

test("marcar pelo token não apaga a edição do dono que chegou antes (sem regravar a ficha inteira)", async () => {
  const m = await mesaReal();
  const hp = () => {
    const s = m.state.campaignDoc.sheetsById[m.sheetId];
    return projectCharacterPools(s.pools_base, s.delta_ledger).pools.hp_current;
  };
  const before = hp();
  const ownerDelta = createVttOp({ type: "SHEET_DELTA", actor: "peerA", lamport: m.state.campaignDoc.lamport, payload: { sheetId: m.sheetId, target_pool: "hp_current", delta: -5, reason: "Dano" } });
  const arrived = (await m.store.appendOp(m.state.campaignId, ownerDelta)).campaign.sheetsById[m.sheetId];
  assert.equal(projectCharacterPools(arrived.pools_base, arrived.delta_ledger).pools.hp_current, before - 5, "o dano do dono entrou");
  // O Mestre ainda vê a ficha antiga (o delta do dono não chegou à tela dele) e marca Atordoado pelo token.
  await toggleConditionOnToken(m.state, TOKEN, "stunned", { store: m.store });
  assert.deepEqual(marked(m), ["stunned"]);
  assert.equal(hp(), before - 5, "os PV que o dono tirou continuam tirados");
});

test("SHEET_CONDITION_SET: Mestre e dono marcam; outro jogador não; id fora da lista do sistema não muda nada", async () => {
  const m = await mesaReal();
  const doc = m.state.campaignDoc;
  const op = (actor, conditionId, on) => createVttOp({ type: "SHEET_CONDITION_SET", actor, lamport: 99, payload: { sheetId: m.sheetId, conditionId, on } });
  const conds = (d) => d.sheetsById[m.sheetId].system_choices?.conditions || [];
  assert.deepEqual(conds(reduceCampaign(doc, op("gm", "prone", true))), ["prone"]);
  assert.deepEqual(conds(reduceCampaign(doc, op("peerA", "prone", true))), ["prone"]);
  assert.equal(reduceCampaign(doc, op("peerB", "prone", true)), doc, "quem não é dono nem Mestre não marca");
  assert.deepEqual(conds(reduceCampaign(doc, op("gm", "voando", true))), []);
  const twice = reduceCampaign(reduceCampaign(doc, op("gm", "prone", true)), op("gm", "prone", true));
  assert.deepEqual(conds(twice), ["prone"], "marcar o que já está marcado não repete");
  assert.deepEqual(conds(reduceCampaign(twice, op("peerA", "prone", false))), []);
});

test("envio: o dono recebe a op de condição; o resto da mesa pede a projeção nova", async () => {
  const m = await mesaReal();
  const op = createVttOp({ type: "SHEET_CONDITION_SET", actor: "gm", payload: { sheetId: m.sheetId, conditionId: "prone", on: true } });
  const doc = { ...m.state.campaignDoc, tableAdmission: undefined };
  assert.equal(filterOpForPlayer(doc, op, "peerA"), op);
  assert.deepEqual(filterOpForPlayer(doc, op, "peerB"), { refreshSnapshot: true });
});
