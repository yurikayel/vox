/**
 * @file Ciclo montar/desmontar do subVersus, peça por peça: as áreas de tela do roteador (`navigation.js`), a
 * desmontagem da Mesa (`wireDungeonView` devolve quem desmonta), o cache do bitmap do mapa e a volta: quem saiu do
 * subVersus e voltou à mesma mesa tem a sincronia religada (jogador pelo mesmo convite, Mestre pela mesma chave e sala),
 * e quem sai com a abertura do par ainda em curso não deixa par ligado nem a trava de anfitrião presa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as navigation from "../client/js/app/navigation.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { leaveDungeonArea, resumeDungeonSync } from "../client/js/dungeon/dungeon-lifecycle.js";
import { bootstrapDungeonPersistence } from "../client/js/dungeon/dungeon-persistence.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { resumeHostAfter } from "../client/js/dungeon/vtt-host-wire.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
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


/** Travas do perfil (Web Locks) em memória: um pedido por vez por nome, na ordem de chegada. */
function travasDoPerfil() {
  const tails = new Map();
  return {
    request(name, _opts, fn) {
      const run = (tails.get(name) || Promise.resolve()).then(() => fn({ name }));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}

/** A trava de anfitrião da mesa está livre: outra aba a pega na hora. */
async function travaLivre(locks, tableId) {
  let got = false;
  locks.request(`vox-vtt-host-${tableId}`, {}, () => { got = true; });
  return waitUntil(() => got, 1000);
}

/** Mesa do Mestre com convite (chave guardada no cofre), sobre um hub em memória e travas do perfil. */
async function mesaDoMestre() {
  const cofre = cofreEmMemoria();
  const hub = createInMemorySyncHub();
  const opts = { store: createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre }), network: { createBroadcast: (_r, id) => hub.connect(id) }, locks: travasDoPerfil(), hostLockWaitMs: 200, minorsBand: false };
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, opts);
  return { opts, gm, href, id: gm.campaignId };
}

test("Mestre que sai com a religação em voo não deixa par aberto nem a trava presa; na volta religa", async () => {
  const { opts, gm, id } = await mesaDoMestre();
  assert.equal(leaveDungeonArea(gm), true);
  const job = resumeDungeonSync(gm, opts); // voltou ao subVersus...
  assert.ok(job, "há religação a fazer");
  leaveDungeonArea(gm); // ...e saiu antes de ela assentar
  await job;
  assert.equal(gm.syncPeer, null, "a religação que assentou depois da saída não liga o par");
  assert.equal(gm._hostLockRelease ?? null, null, "a trava de anfitrião não fica presa");
  assert.ok(await travaLivre(opts.locks, id), "outra aba consegue virar anfitriã");
  await resumeDungeonSync(gm, opts);
  assert.ok(gm.syncPeer, "na volta seguinte a sincronia religa");
  gm.syncPeer.close();
  assert.ok(await travaLivre(opts.locks, id));
});

test("Mestre que sai durante a retomada do disco (bootstrap e resumeHostSession) não deixa par nem trava; na volta religa", async () => {
  const { opts, gm, id } = await mesaDoMestre();
  gm.syncPeer.close();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const job = resumeHostAfter(bootstrapDungeonPersistence(state, opts.store, id), state, opts);
  leaveDungeonArea(state);
  await job;
  assert.ok(state.vttKeypair, "a chave do Mestre foi retomada do aparelho");
  assert.equal(state.syncPeer, null);
  assert.equal(state._hostLockRelease ?? null, null);
  assert.ok(await travaLivre(opts.locks, id));
  await resumeDungeonSync(state, { ...opts, tableId: id });
  assert.ok(state.syncPeer, "na volta a sincronia religa com a chave retomada");
  state.syncPeer.close();
});

test("jogador que sai com a entrada ou a religação em voo não deixa par aberto nem aviso de erro", async () => {
  const { opts, gm, href, id } = await mesaDoMestre();
  const player = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const entrada = attachVttPlayerJoin(player, href, { network: opts.network });
  leaveDungeonArea(player);
  await entrada;
  assert.equal(player.syncPeer, null, "a entrada que assentou depois da saída não liga o par");
  const rejoin = createDungeonSessionState({ campaignId: id, joinMode: "p2p_player", roomKey: gm.roomKey, gmRouteId: gm.vttKeypair.routeId, syncPausedTable: id, rollError: "" });
  const job = resumeDungeonSync(rejoin, {});
  assert.ok(job, "há religação a fazer");
  leaveDungeonArea(rejoin);
  await job;
  assert.equal(rejoin.syncPeer, null, "a religação que assentou depois da saída não liga o par");
  assert.equal(rejoin.rollError, "", "sair no meio não é falha de entrada");
  assert.equal(rejoin.syncPausedTable, id, "a mesa segue pausada para a volta");
  gm.syncPeer.close();
});

test("sair solta a trava de anfitrião que ficou sem par (religação sem transporte)", async () => {
  const { opts, gm, id } = await mesaDoMestre();
  leaveDungeonArea(gm);
  assert.equal(await resumeDungeonSync(gm, { ...opts, network: { BroadcastChannelImpl: null } }), "none", "nenhum transporte serve");
  assert.equal(gm.syncPeer, null);
  assert.equal(typeof gm._hostLockRelease, "function", "a trava ficou com esta aba");
  leaveDungeonArea(gm);
  assert.equal(gm._hostLockRelease, null);
  assert.ok(await travaLivre(opts.locks, id), "outra aba consegue virar anfitriã");
});

test("mesa sem sala (o Mestre nunca convidou) não tem o que religar: a volta segue o caminho normal da tela", () => {
  const state = createDungeonSessionState({ campaignId: "mesa-sem-convite", syncPausedTable: "mesa-sem-convite", syncPeer: null });
  assert.equal(resumeDungeonSync(state, { tableId: "mesa-sem-convite" }), null);
});

test("voltar ao subVersus por outra mesa não religa a mesa pausada", async () => {
  const pair = await generateVttKeypair({ extractable: false });
  const state = createDungeonSessionState({ campaignId: "mesa-a", vttKeypair: pair, roomKey: generateRoomKey(), syncPausedTable: "mesa-a", syncPeer: null });
  assert.equal(resumeDungeonSync(state, { tableId: "mesa-b" }), null);
  assert.equal(state.syncPausedTable, "mesa-a", "a pausa da mesa A fica para quando a pessoa voltar a ela");
  assert.equal(state.syncPeer, null);
});

test("desmontar uma tela não desliga o redesenho pela sincronia de outra tela montada depois", () => {
  const state = createDungeonSessionState();
  const store = createVttStore(createMemoryVttBackend());
  const unmountA = wireDungeonView(makeHost(), { screen: "acampamento", state, store });
  const unmountB = wireDungeonView(makeHost(), { screen: "acampamento", state, store });
  const onSyncB = state._onSyncUpdate;
  unmountA();
  assert.equal(state._onSyncUpdate, onSyncB, "a tela B segue recebendo a sincronia");
  unmountB();
  assert.equal(state._onSyncUpdate, null);
});
