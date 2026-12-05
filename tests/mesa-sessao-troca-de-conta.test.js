/**
 * @file Trocar de conta sem recarregar (navegação por hash) não deixa a sessão da Mesa da conta anterior na tela:
 * a lista de campanhas e a campanha ativa da conta A somem quando a conta ativa passa a ser a B.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { setDungeonSessionAccountResolver } from "../client/js/dungeon/dungeon-session-account.js";

test("a sessão da Mesa é recriada quando a conta ativa muda, sem reload", () => {
  let active = "vx_a";
  setDungeonSessionAccountResolver(() => active);
  getDungeonSession(true);
  const sessaoA = getDungeonSession();
  sessaoA.campaigns = [{ id: "camp-a", name: "da A" }];
  sessaoA.campaignId = "camp-a";
  assert.equal(getDungeonSession(), sessaoA, "mesma conta: mesma sessão");
  active = "vx_b";
  const sessaoB = getDungeonSession();
  assert.notEqual(sessaoB, sessaoA);
  assert.deepEqual(sessaoB.campaigns, []);
  assert.equal(sessaoB.campaignId, "");
  active = "vx_a";
  assert.deepEqual(getDungeonSession().campaigns, [], "voltar para A também começa limpo");
  setDungeonSessionAccountResolver(() => "");
});

test("pela tela: com persistenceReady, trocar a conta e navegar por hash não mostra a campanha da conta anterior", async () => {
  const { renderDungeonView, wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
  const { createDungeonSessionState } = await import("../client/js/dungeon/dungeon-state.js");
  const { createVttStore, createMemoryVttBackend } = await import("../client/js/dungeon/vtt-store.js");
  const { createCampaign } = await import("../client/js/dungeon/vtt-schema.js");
  const { drainMicrotasks } = await import("./helpers/wait-until.js");
  let active = "vx_a";
  setDungeonSessionAccountResolver(() => active);
  const store = createVttStore(createMemoryVttBackend(), { requestPersistenceFn: async () => true, accountRouteIdFn: () => active });
  await store.saveCampaign(createCampaign({ id: "camp-a", name: "Cripta Secreta da A" }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const montar = async () => {
    const c = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
    wireDungeonView(c, { screen: "acampamento", state, store });
    await drainMicrotasks(300);
    return `${renderDungeonView({ screen: "acampamento", state, store })}${c.innerHTML}`;
  };
  assert.match(await montar(), /Cripta Secreta da A/);
  assert.equal(state.persistenceReady, true);
  active = "vx_b";
  const htmlB = await montar();
  assert.doesNotMatch(htmlB, /Cripta Secreta da A/);
  assert.deepEqual(state.campaigns, []);
  setDungeonSessionAccountResolver(() => "");
});
