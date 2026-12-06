/**
 * @file Op recusada pelo documento da campanha nunca vira sucesso (invariante I1): depois do F5 o Mestre perde a
 * chave que o disco aponta como a do Mestre; rolar iniciativa, pausar e expulsar têm de mudar o disco ou falhar à vista.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { rollInitiativeForScene } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

/**
 * Mestre gera o convite e recarrega: sessão nova sobre o mesmo disco, sem par de chaves, `roomKey` nem `syncPeer`.
 * @returns {Promise<{store: object, state: object, id: string}>} Store, sessão pós-F5 e id da campanha.
 */
async function mestreAposF5() {
  const store = createVttStore(createMemoryVttBackend());
  const antes = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await generateTableInvite(antes, { store });
  antes.syncPeer?.close?.();
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  hydrateStateFromCampaign(state, await store.loadCampaign(antes.campaignId));
  return { store, state, id: antes.campaignId };
}

const recusada = { code: "op_recusada", message: /não foi aplicada/i };

test("F5 do Mestre: rolar iniciativa recusada não grava aviso de sucesso", async () => {
  const { store, state, id } = await mestreAposF5();
  await assert.rejects(rollInitiativeForScene(state, { store }), recusada);
  assert.doesNotMatch(String(state.mapNotice || ""), /Iniciativa rolada/);
  const disco = await store.loadCampaign(id);
  assert.equal((disco.initiative?.entries || []).length, 0);
});

test("F5 do Mestre: pausar a sessão muda o disco ou falha à vista (P4)", async () => {
  const { store, state, id } = await mestreAposF5();
  await assert.rejects(dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: true }, { store }), recusada);
  assert.notEqual((await store.loadCampaign(id)).safety?.paused, true);
  assert.notEqual(state.campaignDoc?.safety?.paused, true, "a tela não mostra pausa que o disco não tem");
});

test("F5 do Mestre: expulsar muda o disco ou falha à vista (P4)", async () => {
  const { store, state, id } = await mestreAposF5();
  await assert.rejects(dispatchCampaignOp(state, "SAFETY_EXPEL", { routeId: "vx_intruso" }, { store }), recusada);
  assert.deepEqual((await store.loadCampaign(id)).safety?.expelled || [], []);
});

test("op aceita segue devolvendo o documento, sem erro", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await generateTableInvite(state, { store });
  state.syncPeer?.close?.();
  state.syncPeer = null;
  const doc = await dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: true }, { store });
  assert.equal(doc.safety.paused, true);
  assert.equal((await store.loadCampaign(state.campaignId)).safety.paused, true);
});
