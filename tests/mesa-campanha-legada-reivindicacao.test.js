/**
 * @file Campanha antiga (gravada antes de existir dono) em aparelho compartilhado: abrir a Mesa nunca a entrega a uma
 * conta. Ela aparece à parte, para qualquer conta do aparelho, e só muda de dono por ação explícita com confirmação.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVttStore, createMemoryVttBackend } from "../client/js/dungeon/vtt-store.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { refreshStoreSummary } from "../client/js/dungeon/dungeon-restore.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderCampScreen } from "../client/js/dungeon/screen-camp.js";
import { isTableActionAllowed } from "../client/js/dungeon/table-age-gate.js";

const ID = "camp-velha";
const el = (campaignId) => ({ dataset: { campaignId } });

/** Aparelho de família: um banco só, com uma campanha gravada na versão anterior (linha sem `holderRouteId`). */
async function aparelhoComCampanhaAntiga(extra = {}) {
  const backend = createMemoryVttBackend();
  let active = "vx_mestre";
  const store = createVttStore(backend, { requestPersistenceFn: async () => true, ...extra, accountRouteIdFn: () => active });
  await store.saveCampaign(createCampaign({ id: ID, name: "Crônicas <velhas>" }));
  const meta = await backend.get("campaigns", ID);
  await backend.put("campaigns", { ...meta, holderRouteId: "" });
  const dono = async () => (await backend.get("campaigns", ID)).holderRouteId;
  return { backend, store, dono, as: (id) => { active = id; } };
}

async function telaDe(store) {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await refreshStoreSummary(state, store);
  return state;
}

test("faixa desligada: a conta errada abre a Mesa primeiro e não leva a campanha antiga do Mestre", async () => {
  const { store, dono, as } = await aparelhoComCampanhaAntiga();
  as("vx_irmao");
  assert.deepEqual(await store.listCampaigns(), []);
  assert.equal(await store.loadCampaign(ID), null);
  assert.equal(await store.countPendingOps(ID), 0);
  assert.equal(await dono(), "", "ler a lista ou a campanha não grava dono");
  as("vx_mestre");
  assert.deepEqual((await store.listUnclaimedCampaigns()).map((c) => c.id), [ID], "o Mestre ainda a vê, à parte");
});

test("campanha antiga sem dono não aceita gravação, op nem exclusão antes de ser reivindicada", async () => {
  const { backend, store, dono } = await aparelhoComCampanhaAntiga();
  const op = { opId: "op1", lamport: 1, ts: 1, type: "NOTE_ADD", payload: { text: "x" } };
  await assert.rejects(store.appendOp(ID, op));
  await assert.rejects(store.saveCampaign(createCampaign({ id: ID, name: "outra", updatedAt: 9 })));
  await assert.rejects(store.deleteCampaign(ID));
  assert.equal((await backend.get("snapshots", ID)).doc.name, "Crônicas <velhas>");
  assert.equal(await dono(), "");
});

test("reivindicar é explícito: quem confirma vira o dono, os dados ficam inteiros e a outra conta deixa de ver", async () => {
  const { store, dono, as } = await aparelhoComCampanhaAntiga();
  assert.equal(await store.claimCampaign(ID), true);
  assert.equal(await dono(), "vx_mestre");
  assert.equal((await store.loadCampaign(ID)).name, "Crônicas <velhas>");
  as("vx_irmao");
  assert.equal(await store.claimCampaign(ID), false);
  assert.deepEqual(await store.listUnclaimedCampaigns(), []);
  assert.deepEqual(await store.listCampaigns(), []);
});

test("sem conta ativa a campanha antiga não é listada nem reivindicada", async () => {
  const { store, dono, as } = await aparelhoComCampanhaAntiga();
  as("");
  assert.deepEqual(await store.listUnclaimedCampaigns(), []);
  assert.equal(await store.claimCampaign(ID), false);
  assert.equal(await dono(), "");
});

test("o Acampamento mostra a campanha antiga à parte, com o botão de trazer para a conta e sem abrir nem excluir", async () => {
  const { store } = await aparelhoComCampanhaAntiga();
  const state = await telaDe(store);
  assert.deepEqual(state.campaigns, []);
  assert.deepEqual(state.unclaimedCampaigns.map((c) => c.id), [ID]);
  const html = renderCampScreen(state, { lab: false });
  assert.match(html, /Campanhas antigas sem conta/);
  assert.match(html, /data-dungeon="arm-claim-campaign" data-campaign-id="camp-velha" aria-label="Trazer Crônicas &lt;velhas&gt; para esta conta"/);
  assert.doesNotMatch(html, /confirm-claim-campaign|open-campaign|#\/dungeon\/mesa\/camp-velha/);
});

test("o clique em trazer pede confirmação com a consequência escrita, e cancelar não muda o dono", async () => {
  const { store, dono } = await aparelhoComCampanhaAntiga();
  const state = await telaDe(store);
  ACTION_HANDLERS["arm-claim-campaign"](state, el(ID));
  assert.equal(await dono(), "", "armar não reivindica");
  const html = renderCampScreen(state, { lab: false });
  assert.match(html, /role="alert"[^>]*>[^<]*só nesta conta[^<]*outras contas deste aparelho deixam de ver/);
  assert.match(html, /data-dungeon="confirm-claim-campaign" data-campaign-id="camp-velha" aria-label="Confirmar que Crônicas &lt;velhas&gt; é desta conta"/);
  ACTION_HANDLERS["cancel-claim-campaign"](state);
  assert.equal(state.pendingClaimId, "");
  assert.equal(await dono(), "");
});

test("confirmar traz a campanha para a conta ativa: sai da lista de antigas, entra nas salvas e avisa", async () => {
  const { store, dono } = await aparelhoComCampanhaAntiga();
  const state = await telaDe(store);
  ACTION_HANDLERS["arm-claim-campaign"](state, el(ID));
  await ACTION_HANDLERS["confirm-claim-campaign"](state, el(ID), null, { store });
  assert.equal(await dono(), "vx_mestre");
  assert.equal(state.pendingClaimId, "");
  assert.deepEqual(state.campaigns.map((c) => c.id), [ID]);
  assert.deepEqual(state.unclaimedCampaigns, []);
  assert.match(state.campaignNotice, /agora é desta conta/);
  assert.match(renderCampScreen(state, { lab: false }), /data-dungeon="open-campaign" data-campaign-id="camp-velha"/);
});

test("confirmar depois que outra conta já levou a campanha não troca o dono e diz que ela não está mais disponível", async () => {
  const { store, dono, as } = await aparelhoComCampanhaAntiga();
  const state = await telaDe(store);
  as("vx_irmao");
  await store.claimCampaign(ID);
  as("vx_mestre");
  await ACTION_HANDLERS["confirm-claim-campaign"](state, el(ID), null, { store });
  assert.equal(await dono(), "vx_irmao");
  assert.deepEqual(state.campaigns, []);
  assert.match(state.campaignNotice, /já está em outra conta/);
});

test("sem escrita liberada, armar e cancelar passam e confirmar a reivindicação fica bloqueado", () => {
  const semEscrita = { minorsEnabled: true, storage: { getItem: () => null }, routeId: "vx_menor" };
  assert.equal(isTableActionAllowed("arm-claim-campaign", semEscrita), true);
  assert.equal(isTableActionAllowed("cancel-claim-campaign", semEscrita), true);
  assert.equal(isTableActionAllowed("confirm-claim-campaign", semEscrita), false);
});
