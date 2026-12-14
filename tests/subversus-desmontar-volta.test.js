/**
 * @file Ciclo montar/desmontar do subVersus, peça por peça: as áreas de tela do roteador (`navigation.js`), a
 * desmontagem da Mesa (`wireDungeonView` devolve quem desmonta), o cache do bitmap do mapa e a volta: quem saiu do
 * subVersus e voltou à mesma mesa tem a sincronia religada (jogador pelo mesmo convite, Mestre pela mesma chave e sala).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as navigation from "../client/js/app/navigation.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { leaveDungeonArea } from "../client/js/dungeon/dungeon-lifecycle.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { releaseMapBitmap, resolveMapBitmap } from "../client/js/dungeon/map-image-size.js";
import { currentVttAccount, createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { waitUntil } from "./helpers/wait-until.js";

function makeHost() {
  return { dataset: {}, innerHTML: "", ownerDocument: { querySelector: () => null }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
}

test("área de tela: rota da mesma área não desmonta; rota de fora desmonta uma vez só", () => {
  const { beginAreaMount, onAreaUnmount, settleAreaMount } = navigation;
  let closed = 0;
  const close = () => { closed += 1; };
  let claim = beginAreaMount();
  onAreaUnmount("teste-area", close);
  assert.deepEqual(settleAreaMount(claim), []);
  claim = beginAreaMount();
  onAreaUnmount("teste-area", close); // outra rota da mesma área registra a mesma função
  assert.deepEqual(settleAreaMount(claim), []);
  assert.equal(closed, 0);
  claim = beginAreaMount();
  assert.deepEqual(settleAreaMount(claim), ["teste-area"]);
  assert.equal(closed, 1, "a mesma função registrada duas vezes roda uma vez");
  assert.deepEqual(settleAreaMount(beginAreaMount()), [], "a área já saiu da lista");
});

test("área de tela: rota substituída por outra mais nova não desmonta nada; desmontagem que falha não trava as outras", () => {
  const { beginAreaMount, onAreaUnmount, settleAreaMount } = navigation;
  let closed = 0;
  onAreaUnmount("teste-falha", () => { throw new Error("já caiu"); });
  onAreaUnmount("teste-velha", () => { closed += 1; });
  const old = beginAreaMount();
  const fresh = beginAreaMount();
  assert.deepEqual(settleAreaMount(old), [], "a rota velha não decide");
  assert.deepEqual(settleAreaMount(fresh).sort(), ["teste-falha", "teste-velha"]);
  assert.equal(closed, 1);
});

test("wireDungeonView devolve a desmontagem: a sincronia deixa de redesenhar a tela que saiu", () => {
  const state = createDungeonSessionState();
  const host = makeHost();
  const unmount = wireDungeonView(host, { screen: "acampamento", state, store: createVttStore(createMemoryVttBackend()) });
  assert.equal(typeof unmount, "function");
  assert.equal(typeof state._onSyncUpdate, "function");
  unmount();
  assert.equal(state._onSyncUpdate, null);
  assert.equal(host.dataset.dungeonWired, "off");
});

test("bitmap do mapa: decodificado uma vez por hash e fechado ao sair", async () => {
  const prev = globalThis.createImageBitmap;
  let decoded = 0;
  let closed = 0;
  globalThis.createImageBitmap = async () => { decoded += 1; return { close: () => { closed += 1; } }; };
  try {
    const scene = { activeFloorZ: 0, floors: [{ z: 0, mapBlobHash: "mapa-1" }] };
    const store = { getBlob: async () => new Uint8Array([1, 2, 3]) };
    const a = await resolveMapBitmap(scene, store);
    assert.equal(await resolveMapBitmap(scene, store), a);
    assert.equal(decoded, 1);
    assert.equal(releaseMapBitmap(), true);
    assert.ok(await waitUntil(() => closed === 1), "o bitmap guardado é fechado");
    await resolveMapBitmap(scene, store);
    assert.equal(decoded, 2, "depois de sair, decodifica de novo");
  } finally {
    releaseMapBitmap();
    globalThis.createImageBitmap = prev;
  }
});

test("jogador que saiu do subVersus e voltou à mesa entra de novo pela mesma sala", async () => {
  globalThis.localStorage?.clear();
  const state = createDungeonSessionState();
  const key = generateRoomKey();
  globalThis.location = { hash: `#/dungeon/entrar/mesa-volta?gm=vx_gm#k=${key}` };
  const unmount = wireDungeonView(makeHost(), { screen: "mesa", state, joinP2p: true });
  assert.ok(await waitUntil(() => state.syncPeer), "entrou pelo convite");
  const first = state.syncPeer;
  unmount();
  assert.equal(leaveDungeonArea(state), true);
  assert.equal(state.syncPeer, null);
  globalThis.location = { hash: "#/dungeon/mesa/mesa-volta" };
  wireDungeonView(makeHost(), { screen: "mesa", state, tableId: "mesa-volta" });
  assert.ok(await waitUntil(() => state.syncPeer), "a sincronia voltou sem o convite na rota");
  assert.notEqual(state.syncPeer, first);
  assert.equal(state.joinMode, "p2p_player");
  assert.equal(state.roomKey, key);
  state.syncPeer.close();
});

test("Mestre que saiu do subVersus e voltou à mesa religa o par com a mesma chave e sala", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const pair = await generateVttKeypair({ extractable: false });
  const roomKey = generateRoomKey();
  let closed = 0;
  const state = createDungeonSessionState({ campaignId: "mesa-mestre", vttKeypair: pair, roomKey, persistenceReady: true, accountRouteId: currentVttAccount(), syncPeer: { close: () => { closed += 1; } } });
  assert.equal(leaveDungeonArea(state), true);
  assert.equal(closed, 1);
  wireDungeonView(makeHost(), { screen: "mesa", state, store, tableId: "mesa-mestre", minorsBand: false });
  assert.ok(await waitUntil(() => state.syncPeer), "o par do Mestre voltou");
  assert.equal(state.vttKeypair, pair);
  assert.equal(state.roomKey, roomKey);
  state.syncPeer.close();
});
