/**
 * @file As campanhas do aparelho ficam por conta: outra conta do mesmo aparelho não as lista, e a campanha antiga
 * (sem dono) nunca é reivindicada por leitura, só por `claimCampaign`, sem perda de dados.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVttStore, createMemoryVttBackend } from "../client/js/dungeon/vtt-store.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";

const opts = { requestPersistenceFn: async () => true };
function twoAccounts(extra = {}) {
  const backend = createMemoryVttBackend();
  let active = "vx_a";
  const store = createVttStore(backend, { ...opts, ...extra, accountRouteIdFn: () => active });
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

async function orphan(backend, store, id = "camp-velha") {
  await store.saveCampaign(createCampaign({ id, name: "velha" }));
  const meta = await backend.get("campaigns", id);
  await backend.put("campaigns", { ...meta, holderRouteId: "" });
}
const op = (lamport) => ({ opId: `op${lamport}`, lamport, ts: lamport, type: "NOTE_ADD", payload: { text: "x" } });

test("loadCampaign, countPendingOps, appendOp, saveCampaign e deleteCampaign recusam campanha de outra conta", async () => {
  const { backend, store, as } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  as("vx_b");
  assert.equal(await store.loadCampaign("camp-a"), null);
  assert.equal(await store.countPendingOps("camp-a"), 0);
  await assert.rejects(store.appendOp("camp-a", op(1)));
  await assert.rejects(store.saveCampaign(createCampaign({ id: "camp-a", name: "invasor", updatedAt: 9 })));
  await assert.rejects(store.deleteCampaign("camp-a"));
  assert.equal((await backend.get("snapshots", "camp-a")).doc.name, "da A");
  assert.equal((await backend.getOpsByCampaign("camp-a")).length, 0);
  as("vx_a");
  assert.equal((await store.loadCampaign("camp-a")).name, "da A");
});

test("appendOp da dona preserva o dono da campanha", async () => {
  const { backend, store } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  await store.appendOp("camp-a", op(1));
  assert.equal((await backend.get("campaigns", "camp-a")).holderRouteId, "vx_a");
});

test("sem conta ativa não lista, não carrega e não grava op", async () => {
  const { backend, store, as } = twoAccounts();
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "da A" }));
  as("");
  assert.deepEqual(await store.listCampaigns(), []);
  assert.equal(await store.loadCampaign("camp-a"), null);
  await assert.rejects(store.appendOp("camp-a", op(1)));
  assert.equal((await backend.get("campaigns", "camp-a")).holderRouteId, "vx_a");
});

test("campanha sem dono nunca é reivindicada por listar nem por carregar, nem pela segunda conta", async () => {
  const { backend, store, as } = twoAccounts();
  await orphan(backend, store);
  assert.deepEqual(await store.listCampaigns(), []);
  assert.equal(await store.loadCampaign("camp-velha"), null);
  as("vx_b");
  assert.deepEqual(await store.listCampaigns(), []);
  assert.equal((await backend.get("campaigns", "camp-velha")).holderRouteId, "");
});

test("só a ação explícita da conta ativa reivindica a campanha sem dono", async () => {
  const { backend, store, as } = twoAccounts();
  await orphan(backend, store);
  assert.deepEqual((await store.listUnclaimedCampaigns()).map((c) => c.id), ["camp-velha"]);
  assert.equal(await store.claimCampaign("camp-velha"), true);
  assert.deepEqual((await store.listCampaigns()).map((c) => c.id), ["camp-velha"]);
  as("vx_b");
  assert.equal(await store.claimCampaign("camp-velha"), false);
  assert.deepEqual(await store.listUnclaimedCampaigns(), []);
});

test("campanha sem dono reivindicada volta a carregar com os dados inteiros", async () => {
  const { backend, store } = twoAccounts();
  await orphan(backend, store);
  assert.deepEqual(await store.listCampaigns(), []);
  assert.equal(await store.loadCampaign("camp-velha"), null);
  assert.equal((await backend.get("campaigns", "camp-velha")).holderRouteId, "");
  assert.equal(await store.claimCampaign("camp-velha"), true);
  assert.equal((await store.loadCampaign("camp-velha")).name, "velha");
});
