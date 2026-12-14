/**
 * @file Combate, parte 1 da mesa num aparelho só: o token criado pelo formulário nasce na casa livre mais perto do
 * centro do mapa que está na tela (não mais sempre em (1,1)), e a iniciativa de cada token ligado a uma ficha soma
 * o bônus da própria ficha, não só o da ficha ativa. A bandeja lê as fichas da mesa carregada (`campaignDoc`), então
 * uma ficha que não é a ativa também entra no mapa pelo botão.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { addTokenToScene, getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { rollInitiativeForScene } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { listPartySheets } from "../client/js/dungeon/party-view-model.js";
import { resolveOwnSheet } from "../client/js/dungeon/hud-status-model.js";
import { addTrayToken, handleTrayAdd, submitAddToken } from "../client/js/dungeon/token-tray-actions.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createDefaultScene, createTokenDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

let state;
beforeEach(() => {
  state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
});

const tokens = () => getActiveScene(state).tokens;
const byName = (n) => tokens().find((t) => t.name === n);
const cellOf = (n) => [byName(n).x, byName(n).y];

/** Formulário falso com o canvas da mesa no mesmo documento (`w` x `h` px na tela). */
function fakeForm(name, viewport) {
  const canvas = viewport ? { clientWidth: viewport.w, clientHeight: viewport.h } : null;
  const doc = { getElementById: (id) => (id === "dungeon-vtt-canvas" ? canvas : null) };
  const fields = { "#dungeon-token-name": { value: name }, "#dungeon-token-layer": { value: "player" } };
  return { ownerDocument: doc, querySelector: (sel) => fields[sel] ?? null };
}

const ctx = { viewOpts: {}, settle: (p) => p };

test("formulário: com a câmera longe da origem, o token nasce na casa do centro da tela", async () => {
  state.camera = { panX: -320, panY: -192, zoom: 1 };
  await submitAddToken(state, fakeForm("Goblin", { w: 120, h: 116 }), ctx);
  assert.deepEqual(cellOf("Goblin"), [5, 3], "centro da tela em (380, 250) no mundo, casa (5, 3)");
});

test("formulário: casa do centro ocupada, o token vai para a casa livre mais perto", async () => {
  state.camera = { panX: -320, panY: -192, zoom: 1 };
  await addTokenToScene(state, { name: "Ocupante", x: 5, y: 3 });
  await submitAddToken(state, fakeForm("Goblin", { w: 120, h: 116 }), ctx);
  assert.deepEqual(cellOf("Goblin"), [6, 3]);
});

test("formulário: com zoom, o centro da tela continua valendo", async () => {
  state.camera = { panX: -600, panY: -300, zoom: 2 };
  await submitAddToken(state, fakeForm("Goblin", { w: 200, h: 100 }), ctx);
  assert.deepEqual(cellOf("Goblin"), [5, 2], "centro (100, 50) na tela é (350, 175) no mundo");
});

test("formulário: sem mapa na tela, nasce perto do centro do andar e nunca em (1,1)", async () => {
  await submitAddToken(state, fakeForm("A", null), ctx);
  await submitAddToken(state, fakeForm("B", null), ctx);
  const [ax, ay] = cellOf("A");
  assert.notDeepEqual([ax, ay], [1, 1]);
  assert.ok(Math.abs(ax - 5.5) <= 1 && Math.abs(ay - 4) <= 1, `A em (${ax}, ${ay}), longe do centro (12 x 9 casas)`);
  assert.notDeepEqual(cellOf("B"), cellOf("A"), "dois tokens novos não nascem na mesma casa");
});

test("formulário: o centro fora do mapa leva à casa livre mais perto dentro do andar", async () => {
  state.camera = { panX: 5000, panY: 5000, zoom: 1 };
  await submitAddToken(state, fakeForm("Perdido", { w: 100, h: 100 }), ctx);
  assert.deepEqual(cellOf("Perdido"), [0, 0]);
});

test("formulário: casa ocupada por um token grande também conta como ocupada", async () => {
  state.camera = { panX: -320, panY: -192, zoom: 1 };
  await addTokenToScene(state, { name: "Ogro", x: 4, y: 2, sizeCells: 2 });
  await submitAddToken(state, fakeForm("Goblin", { w: 120, h: 116 }), ctx);
  assert.deepEqual(cellOf("Goblin"), [6, 3]);
});

test("bandeja: o token simples também nasce no centro da tela", async () => {
  state.camera = { panX: -320, panY: -192, zoom: 1 };
  await addTrayToken(state, { kind: "simple", name: "Orc" }, { viewport: { w: 120, h: 116 } });
  assert.deepEqual(cellOf("Orc"), [5, 3]);
});

const fixedBytes = () => new Uint8Array(32).fill(7);
const sheetT20 = (id, dex) => ({
  schema_version: "1.0.0",
  character_id: id,
  system: { id: "t20", version: 1 },
  attributes_lww: { name: id, level: 3, abilities: { dex, con: 10 } },
  pools_base: { hp_max: 20, hp_current: 20 },
  inventory_orset: {},
});

async function mesaComTresFichas(semToken = "") {
  const store = createVttStore(createMemoryVttBackend());
  const scene = createDefaultScene("local");
  scene.tokens = [
    createTokenDoc({ tokenId: "tok-ativa", sheetId: "ativa", name: "Ativa", x: 1, y: 1 }),
    createTokenDoc({ tokenId: "tok-agil", sheetId: "agil", name: "Ágil", x: 2, y: 1 }),
    createTokenDoc({ tokenId: "tok-lerda", sheetId: "lerda", name: "Lerda", x: 3, y: 1 }),
    createTokenDoc({ tokenId: "tok-npc", name: "Goblin", x: 4, y: 1, layer: "gm" }),
  ].filter((t) => !semToken || t.sheetId !== semToken);
  const campaign = createCampaign({
    id: "mesa-ini", name: "Mesa", gmRouteId: "local", activeSheetId: "ativa",
    sheetsById: { ativa: sheetT20("ativa", 12), agil: sheetT20("agil", 18), lerda: sheetT20("lerda", 6) },
    activeSceneId: scene.sceneId, scenesById: { [scene.sceneId]: scene },
  });
  await store.saveCampaign(campaign);
  hydrateStateFromCampaign(state, await store.loadCampaign("mesa-ini"));
  return store;
}

test("iniciativa: cada token ligado a uma ficha soma o bônus da própria ficha", async () => {
  const store = await mesaComTresFichas();
  const init = await rollInitiativeForScene(state, { store, randomBytesFn: fixedBytes });
  const roll = (id) => init.entries.find((e) => e.tokenId === id).roll;
  const npc = roll("tok-npc");
  assert.equal(roll("tok-ativa"), npc + 2, "T20 Des 12 = +2 (ficha ativa)");
  assert.equal(roll("tok-agil"), npc + 8, "T20 Des 18 = +8, de outra ficha");
  assert.equal(roll("tok-lerda"), npc - 4, "T20 Des 6 = -4, de outra ficha");
});

test("iniciativa: token ligado a uma ficha que não está na mesa rola 1d20 puro", async () => {
  const store = await mesaComTresFichas();
  const scene = getActiveScene(state);
  scene.tokens.push(createTokenDoc({ tokenId: "tok-sumida", sheetId: "nao-existe", name: "Sumida", x: 5, y: 1 }));
  const init = await rollInitiativeForScene(state, { store, randomBytesFn: fixedBytes });
  const roll = (id) => init.entries.find((e) => e.tokenId === id).roll;
  assert.equal(roll("tok-sumida"), roll("tok-npc"));
});

test("bandeja pela tela: o clique em \"Adicionar ao mapa\" lê o mapa na tela e o token nasce no centro dele", async () => {
  state.camera = { panX: -320, panY: -192, zoom: 1 };
  const fields = { "#dungeon-tray-name": { value: "Orc" }, "#dungeon-tray-hidden": { checked: false } };
  const root = { querySelector: (sel) => fields[sel] ?? null };
  const canvas = { clientWidth: 120, clientHeight: 116 };
  const el = {
    dataset: { trayKind: "simple" },
    ownerDocument: { getElementById: (id) => (id === "dungeon-vtt-canvas" ? canvas : null) },
    closest: () => root,
  };
  await handleTrayAdd(state, el);
  assert.deepEqual(cellOf("Orc"), [5, 3], "centro da tela em (380, 250) no mundo, casa (5, 3)");
});

test("bandeja: a ficha que não é a ativa aparece no grupo e entra no mapa pelo botão", async () => {
  const store = await mesaComTresFichas("agil");
  assert.deepEqual(listPartySheets(state).map((s) => s.character_id), ["ativa", "agil", "lerda"]);
  await addTrayToken(state, { kind: "sheet", sheetId: "agil" }, { store });
  const tok = getActiveScene(state).tokens.filter((t) => t.sheetId === "agil");
  assert.equal(tok.length, 1, "a ficha não ativa ganhou um token no mapa");
  assert.equal(tok[0].name, "agil");
});

test("visor do jogador: a ficha própria vem da mesa carregada, mesmo sem ser a ficha ativa", async () => {
  await mesaComTresFichas();
  state.localActor = "vx_bia";
  const own = resolveOwnSheet(state, [{ sheetId: "lerda", ownerRouteId: "vx_bia" }]);
  assert.equal(own?.character_id, "lerda");
});
