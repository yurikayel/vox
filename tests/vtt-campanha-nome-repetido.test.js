/**
 * @file Criar duas campanhas com o mesmo nome não pode sobrescrever a primeira nem apagar suas ops pendentes.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createAndSelectCampaign } from "../client/js/dungeon/dungeon-persistence.js";

test("campanha nova com nome repetido mantém a 1ª e suas ops pendentes", async () => {
  const store = createVttStore(createMemoryVttBackend(), {
    snapshotInterval: 50,
    requestPersistenceFn: async () => null,
  });
  const a = await createAndSelectCampaign({ chronicle: [], rolls: [] }, "Nova Campanha", { store });
  await store.appendOp(a.id, createVttOp({ opId: "op-a1", type: "CHRONICLE_APPEND", lamport: 1, payload: { text: "Só na 1ª" } }));
  assert.equal(await store.countPendingOps(a.id), 1);

  const b = await createAndSelectCampaign({ chronicle: [], rolls: [] }, "Nova Campanha", { store });

  assert.notEqual(b.id, a.id, "ids distintos");
  assert.equal(await store.countPendingOps(a.id), 1, "ops da 1ª preservadas");
  const reloaded = await store.loadCampaign(a.id);
  assert.ok(reloaded.chronicle.some((e) => e.text === "Só na 1ª"), "crônica da 1ª preservada");
  assert.equal((await store.listCampaigns()).length, 2);
});
