/**
 * @file Sessão do anfitrião durável (invariantes I3 a I5): depois do F5 o Mestre dono da campanha reassume a chave e a
 * sala gravadas no aparelho, o convite antigo segue válido, pausar e expulsar mudam o disco, o jogador já conectado
 * volta a receber, e só uma aba do perfil vira anfitriã.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { waitUntil } from "./helpers/wait-until.js";

const novaSessao = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });

/**
 * Mesa com convite gerado sobre um hub em memória (no lugar do `BroadcastChannel`).
 * @returns {Promise<{store: object, network: object, gm: object, href: string, id: string}>} Peças da mesa.
 */
async function mesaComConvite() {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = createVttStore(createMemoryVttBackend());
  const gm = novaSessao();
  const href = await generateTableInvite(gm, { store, network });
  return { store, network, gm, href, id: gm.campaignId };
}

/**
 * F5 do Mestre: a aba antiga some (par fechado) e nasce uma sessão vazia sobre o mesmo disco.
 * @param {{store: object, network: object, gm: object, id: string}} mesa Mesa de `mesaComConvite`.
 * @returns {Promise<{state: object, result: string}>} Sessão nova e o resultado da retomada.
 */
async function f5DoMestre({ store, network, gm, id }) {
  gm.syncPeer?.close?.();
  const state = novaSessao();
  hydrateStateFromCampaign(state, await store.loadCampaign(id));
  const result = await resumeHostSession(state, { store, network });
  return { state, result };
}

/**
 * Jogador entra pelo link do convite, em store próprio.
 * @param {string} href Link do convite.
 * @param {object} network Transporte da mesa.
 * @returns {Promise<object>} Sessão do jogador.
 */
async function jogadorEntra(href, network) {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const res = await attachVttPlayerJoin(state, href, { network });
  assert.equal(res.ok, true);
  return state;
}

test("F5 do Mestre: mesma chave, mesma sala e mesmo convite (I3, I4)", async () => {
  const mesa = await mesaComConvite();
  const antes = { route: mesa.gm.vttKeypair.routeId, roomKey: mesa.gm.roomKey };
  const { state, result } = await f5DoMestre(mesa);
  assert.equal(result, "resumed");
  assert.equal(state.vttKeypair.routeId, antes.route);
  assert.equal(state.roomKey, antes.roomKey);
  assert.equal(state.inviteHref, mesa.href);
  assert.ok(state.syncPeer, "o par do anfitrião volta sozinho, sem clique");
  assert.equal(await generateTableInvite(state, { store: mesa.store, network: mesa.network }), mesa.href);
  assert.equal((await mesa.store.loadCampaign(mesa.id)).gmRouteId, antes.route);
  state.syncPeer.close();
});

test("F5 do Mestre: a chave privada guardada não é extraível e fica fora do documento da campanha", async () => {
  const mesa = await mesaComConvite();
  const guardada = await mesa.store.loadHostSession(mesa.id);
  assert.equal(guardada.privateKey.extractable, false);
  assert.equal(guardada.routeId, mesa.gm.vttKeypair.routeId);
  assert.doesNotMatch(JSON.stringify(await mesa.store.loadCampaign(mesa.id)), new RegExp(mesa.gm.roomKey));
  mesa.gm.syncPeer.close();
});

test("F5 do Mestre: pausar e expulsar mudam o disco (P4)", async () => {
  const mesa = await mesaComConvite();
  const { state } = await f5DoMestre(mesa);
  await dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: true }, { store: mesa.store });
  await dispatchCampaignOp(state, "SAFETY_EXPEL", { routeId: "vx_intruso" }, { store: mesa.store });
  const disco = await mesa.store.loadCampaign(mesa.id);
  assert.equal(disco.safety.paused, true);
  assert.deepEqual(disco.safety.expelled, ["vx_intruso"]);
  state.syncPeer.close();
});

test("F5 do Mestre: o jogador que já estava na mesa volta a receber sem recarregar", async () => {
  const mesa = await mesaComConvite();
  const jogador = await jogadorEntra(mesa.href, mesa.network);
  assert.ok(await waitUntil(() => jogador.campaignDoc?.id === mesa.id), "snapshot inicial");
  const { state } = await f5DoMestre(mesa);
  await waitUntil(() => state.syncPeer.getPeerCount() === 1);
  await dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: true }, { store: mesa.store });
  assert.ok(await waitUntil(() => jogador.campaignDoc?.safety?.paused === true), "a pausa pós-F5 chega ao jogador");
  state.syncPeer.close();
  jogador.syncPeer.close();
});

test("F5 do Mestre: convite emitido antes do F5 ainda deixa um jogador novo entrar (I4)", async () => {
  const mesa = await mesaComConvite();
  const { state } = await f5DoMestre(mesa);
  const jogador = await jogadorEntra(mesa.href, mesa.network);
  assert.ok(await waitUntil(() => jogador.campaignDoc?.id === mesa.id), "recebe o estado do Mestre");
  assert.notEqual(jogador.fairplayHelloGaveUp, true);
  state.syncPeer.close();
  jogador.syncPeer.close();
});

/**
 * Trava entre abas mínima: quem pede uma trava ocupada espera até ela ser solta.
 * @returns {{request: Function}} Gerenciador de travas.
 */
function travasDoPerfil() {
  const tails = new Map();
  return {
    request(name, _opts, fn) {
      const prev = tails.get(name) || Promise.resolve();
      const run = prev.then(() => fn({ name }));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}

test("duas abas do Mestre na mesma campanha: só uma vira anfitriã (I5)", async () => {
  const locks = travasDoPerfil();
  const hub = createInMemorySyncHub();
  const opts = { store: createVttStore(createMemoryVttBackend()), network: { createBroadcast: (_r, id) => hub.connect(id) }, locks, hostLockWaitMs: 20 };
  const aba1 = novaSessao();
  const href = await generateTableInvite(aba1, opts);
  const aba2 = novaSessao();
  hydrateStateFromCampaign(aba2, await opts.store.loadCampaign(aba1.campaignId));
  assert.equal(await resumeHostSession(aba2, opts), "elsewhere");
  assert.equal(aba2.syncPeer, null);
  assert.match(aba2.campaignNotice, /outra aba/);
  await assert.rejects(generateTableInvite(aba2, opts), /outra aba/);
  assert.equal((await opts.store.loadCampaign(aba1.campaignId)).gmRouteId, aba1.vttKeypair.routeId, "a 2ª aba não troca a chave do Mestre");
  aba1.syncPeer.close();
  const aba3 = novaSessao();
  hydrateStateFromCampaign(aba3, await opts.store.loadCampaign(aba1.campaignId));
  assert.equal(await resumeHostSession(aba3, opts), "resumed", "fechada a 1ª aba, a trava fica livre");
  assert.equal(aba3.inviteHref, href);
  aba3.syncPeer.close();
});

test("campanha que nunca teve convite não ganha sessão de anfitrião", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const state = novaSessao();
  const { createAndSelectCampaign } = await import("../client/js/dungeon/dungeon-persistence.js");
  await createAndSelectCampaign(state, "Sem convite", { store });
  assert.equal(await resumeHostSession(state, { store }), "none");
  assert.equal(state.vttKeypair, undefined);
  assert.equal(state.syncPeer, null);
});

test("jogador com conta ativa: outra rota da mesa não derruba o par nem o modo jogador (I2)", async () => {
  const { wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
  const { setVttAccountResolver } = await import("../client/js/dungeon/vtt-store.js");
  const { drainMicrotasks } = await import("./helpers/wait-until.js");
  setVttAccountResolver(() => "vx_conta_do_perfil");
  const mesa = await mesaComConvite();
  const jogador = await jogadorEntra(mesa.href, mesa.network);
  const par = jogador.syncPeer;
  const c = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(c, { screen: "mesa", tableId: mesa.id, state: jogador, store: mesa.store });
  await drainMicrotasks(300);
  setVttAccountResolver(() => "");
  assert.equal(jogador.joinMode, "p2p_player");
  assert.equal(jogador.syncPeer, par, "o par do jogador não foi fechado nem trocado");
  assert.equal(jogador.vttKeypair.routeId, par.routeId);
  par.close();
  mesa.gm.syncPeer.close();
});

test("a lista de campanhas não carrega a sessão do anfitrião", async () => {
  const mesa = await mesaComConvite();
  const [linha] = await mesa.store.listCampaigns();
  assert.equal(linha.id, mesa.id);
  assert.equal("hostSession" in linha, false);
  assert.ok(await mesa.store.loadHostSession(mesa.id), "segue gravada na linha de meta");
  mesa.gm.syncPeer.close();
});
