/**
 * @file Link direto `#/ficha/ver` como primeira rota: "Usar como modelo" grava a ficha na campanha salva da conta ativa,
 * e a ficha continua lá quando a pessoa chega à Mesa. Antes, a sessão nascia sem conta (o resolvedor só era registrado
 * pela tela da Mesa), a ficha ficava só na memória e sumia quando a Mesa recriava a sessão. O store dos testes segue a
 * conta do resolvedor, como o padrão da aba: sem a fiação da conta, a lista de campanhas vem vazia.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState, getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore, currentVttAccount, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { exportVoxchar, importVoxchar } from "../client/js/dungeon/voxchar.js";
import { drainMicrotasks } from "./helpers/wait-until.js";

const ROUTE_ID = "vx_ficha_link_direto";
const ACCOUNT_KEY = "vox-local-account-v1";
const FICHA_VER = "../client/js/app/screens-ficha-ver.js";
const TEMPLATE_CAMPAIGN_NAME = "Minhas fichas";

async function voxcharBytes(name) {
  const state = createDungeonSessionState();
  await updateSheetBasicInfo(state, { name, class_name: "Mago" });
  return exportVoxchar(state.sheet).bytes;
}

/** Store como o padrão da aba: a conta vem do resolvedor registrado, não de um valor fixo. */
const accountStore = () => createVttStore(createMemoryVttBackend(), { requestPersistenceFn: async () => true, accountRouteIdFn: () => currentVttAccount() });

async function savedCampaignWithBruna() {
  const store = accountStore();
  setVttAccountResolver(() => ROUTE_ID);
  const saved = await store.saveCampaign(createCampaign({ id: "camp-bruna", name: "Mesa da Bruna" }));
  const state = hydrateStateFromCampaign(createDungeonSessionState(), saved);
  assert.equal((await importVoxchar(state, { bytes: await voxcharBytes("Bruna") }, { store })).ok, true);
  return store;
}

async function useTemplateCold(store, name) {
  getDungeonSession(true);
  const realLocation = globalThis.location;
  globalThis.location = { hash: "#/ficha/ver", pathname: "/", search: "" };
  const status = { textContent: "" };
  try {
    const { useAsTemplate } = await import(FICHA_VER);
    await useAsTemplate(await voxcharBytes(name), status, { store });
    assert.equal(globalThis.location.hash, `#/dungeon/ficha/${getDungeonSession().sheet.character_id}`, status.textContent);
  } finally { globalThis.location = realLocation; }
  return getDungeonSession();
}

const sheetNames = (campaign) => Object.values(campaign?.sheetsById || {}).map((s) => s.attributes_lww?.name);
const hasBoth = (campaign) => ["Kael", "Bruna"].every((n) => sheetNames(campaign).includes(n));

test("link direto #/ficha/ver a frio: a ficha usada como modelo fica salva e não some ao entrar na Mesa", async () => {
  const store = await savedCampaignWithBruna();
  globalThis.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ routeId: ROUTE_ID }));
  setVttAccountResolver(() => ""); // a frio: nenhuma tela da Mesa foi aberta, ninguém registrou a conta
  await useTemplateCold(store, "Kael");
  assert.equal(currentVttAccount(), ROUTE_ID, "o link registrou a conta ativa");

  await import("../client/js/app/screens-labs.js");
  const { wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
  const state = getDungeonSession();
  const host = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(host, { screen: "ficha", state, store });
  await drainMicrotasks(300);

  assert.equal(state.sheet?.attributes_lww?.name, "Kael", "a ficha nova é a ativa na Mesa");
  assert.ok(hasBoth(state.campaignDoc), `a campanha aberta tem a ficha nova e a já salva: ${sheetNames(state.campaignDoc)}`);
  assert.ok(hasBoth(await store.loadCampaign("camp-bruna")), "a ficha nova foi gravada no aparelho, ao lado da já salva");
  globalThis.localStorage.removeItem(ACCOUNT_KEY);
});

test("link direto a frio numa conta sem campanha: a ficha ganha uma campanha salva em vez de ficar só na memória", async () => {
  const store = accountStore();
  setVttAccountResolver(() => ROUTE_ID); // conta nova, nada salvo no aparelho
  const state = await useTemplateCold(store, "Kael");

  assert.notEqual(state.campaignId, "", "a sessão ficou com uma campanha aberta");
  const saved = await store.listCampaigns();
  assert.deepEqual(saved.map((c) => c.name), [TEMPLATE_CAMPAIGN_NAME], "uma campanha nova foi salva no aparelho");
  const doc = await store.loadCampaign(state.campaignId);
  assert.ok(sheetNames(doc).includes("Kael"), `a ficha foi gravada na campanha nova: ${sheetNames(doc)}`);
  assert.equal(state.sheet?.attributes_lww?.name, "Kael", "a ficha nova é a ativa");
  setVttAccountResolver(() => "");
});
