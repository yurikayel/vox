/**
 * @file As campanhas do aparelho ficam por conta: outra conta do mesmo aparelho não as lista, e a campanha antiga
 * (sem dono) é reivindicada pela primeira conta que lista, sem perda de dados.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVttStore, createMemoryVttBackend } from "../client/js/dungeon/vtt-store.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";

const opts = { requestPersistenceFn: async () => true };
function twoAccounts() {
  const backend = createMemoryVttBackend();
  let active = "vx_a";
  const store = createVttStore(backend, { ...opts, accountRouteIdFn: () => active });
  return { backend, store, as: (id) => { active = id; } };
}

test("a conta B não lista a campanha da conta A, e A a recupera ao voltar", async () => {
  const { store, as } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  as("vx_b");
  assert.deepEqual(await store.listCampaigns(), []);
  as("vx_a");
  assert.deepEqual((await store.listCampaigns()).map((c) => c.id), ["camp-a"]);
});

test("regravar a campanha com outra conta ativa não troca o dono", async () => {
  const { store, as } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  as("vx_b");
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A", updatedAt: 9 }));
  assert.deepEqual(await store.listCampaigns(), []);
});

test("campanha sem dono é reivindicada pela primeira conta que lista; a outra não a vê", async () => {
  const { backend, store, as } = twoAccounts();
  const legacy = createCampaign({ id: "camp-velha", name: "velha" });
  await store.saveCampaign(legacy);
  const meta = await backend.get("campaigns", "camp-velha");
  await backend.put("campaigns", { ...meta, holderRouteId: "" });
  assert.deepEqual((await store.listCampaigns()).map((c) => c.id), ["camp-velha"]);
  as("vx_b");
  assert.deepEqual(await store.listCampaigns(), []);
  as("vx_a");
  assert.equal((await store.loadCampaign("camp-velha")).name, "velha");
});

test("sem conta ativa lista tudo e não reivindica", async () => {
  const { backend, store, as } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  const meta = await backend.get("campaigns", "camp-a");
  await backend.put("campaigns", { ...meta, holderRouteId: "" });
  as("");
  assert.equal((await store.listCampaigns()).length, 1);
  assert.equal((await backend.get("campaigns", "camp-a")).holderRouteId, "");
});
