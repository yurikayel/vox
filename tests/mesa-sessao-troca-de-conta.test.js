/**
 * @file Trocar de conta sem recarregar (navegação por hash) não deixa a sessão da Mesa da conta anterior na tela:
 * a lista de campanhas e a campanha ativa da conta A somem quando a conta ativa passa a ser a B.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { setVttAccountResolver as setDungeonSessionAccountResolver } from "../client/js/dungeon/vtt-store.js";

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

test("trocar de conta fecha a conexão P2P da sessão anterior e a nova sessão não herda o papel de mestre", async () => {
  const { resetSessionForAccountChange } = await import("../client/js/dungeon/dungeon-restore.js");
  let active = "vx_a";
  setDungeonSessionAccountResolver(() => active);
  getDungeonSession(true);
  let fechou = 0;
  const a = getDungeonSession();
  a.syncPeer = { close: () => { fechou += 1; } };
  a.viewerRole = "papel-da-A";
  a._dungeonPrefsApplied = true;
  active = "vx_b";
  const b = getDungeonSession();
  assert.equal(fechou, 1, "o peer da conta A é fechado ao trocar a sessão");
  assert.notEqual(b.viewerRole, "papel-da-A");
  assert.ok(!b._dungeonPrefsApplied, "as preferências são aplicadas de novo para a conta B");
  const c = getDungeonSession();
  c.syncPeer = { close: () => { fechou += 1; } };
  c.viewerRole = "papel-da-A";
  c._dungeonPrefsApplied = true;
  resetSessionForAccountChange(c);
  assert.equal(fechou, 2);
  assert.notEqual(c.viewerRole, "papel-da-A", "o reset no lugar também não herda o papel");
  assert.ok(!c._dungeonPrefsApplied);
  setDungeonSessionAccountResolver(() => "");
});

test("trocar de conta limpa a região viva dos avisos, que guardava o nome da campanha da conta anterior", async () => {
  const { announceNotice } = await import("../client/js/dungeon/notice-live.js");
  let active = "vx_a";
  setDungeonSessionAccountResolver(() => active);
  getDungeonSession(true);
  const nodes = new Map();
  const doc = {
    body: { appendChild: (n) => nodes.set(n.id, n) },
    getElementById: (id) => nodes.get(id) || null,
    createElement: () => ({ id: "", className: "", textContent: "", setAttribute() {} }),
  };
  globalThis.document = doc;
  try {
    getDungeonSession().noticePending = 'Campanha "Mesa Secreta da A" salva neste aparelho.';
    announceNotice(getDungeonSession(), doc);
    assert.match(nodes.get("dungeon-notice-live").textContent, /Mesa Secreta da A/);
    active = "vx_b";
    getDungeonSession();
    assert.equal(nodes.get("dungeon-notice-live").textContent, "");
  } finally {
    delete globalThis.document;
    setDungeonSessionAccountResolver(() => "");
  }
});

test("a troca da conta ativa limpa o aviso lido em voz alta na hora, mesmo fora da rota da Mesa", async () => {
  await import("../client/js/app/screens-labs.js");
  const { storeActiveAccount, getCachedRouteIdSync } = await import("../client/js/identity/index.js");
  const { announceNotice } = await import("../client/js/dungeon/notice-live.js");
  const { getDungeonSession: sessao } = await import("../client/js/dungeon/dungeon-state.js");
  const conta = (routeId) => ({ routeId, publicJwk: { kty: "EC" }, privateJwk: { kty: "EC" }, createdAt: 1 });
  const nodes = new Map();
  const doc = {
    body: { appendChild: (n) => nodes.set(n.id, n) },
    getElementById: (id) => nodes.get(id) || null,
    createElement: () => ({ id: "", className: "", textContent: "", setAttribute() {} }),
  };
  globalThis.document = doc;
  try {
    storeActiveAccount(conta("vx_a"));
    assert.equal(getCachedRouteIdSync(), "vx_a");
    sessao(true).noticePending = 'Campanha "Mesa Secreta da A" salva neste aparelho.';
    announceNotice(sessao(), doc);
    assert.match(nodes.get("dungeon-notice-live").textContent, /Mesa Secreta da A/);
    storeActiveAccount(conta("vx_b")); // sem hashchange, sem abrir a rota da Mesa
    assert.equal(nodes.get("dungeon-notice-live").textContent, "");
  } finally {
    delete globalThis.document;
  }
});
