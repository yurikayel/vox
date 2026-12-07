/**
 * @file Sessão do anfitrião durável (invariantes I3 a I5): depois do F5 o Mestre dono da campanha reassume a chave e a
 * sala gravadas no aparelho, o convite antigo segue válido, pausar e expulsar mudam o disco, o jogador já conectado
 * volta a receber, e só uma aba do perfil vira anfitriã.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

/**
 * Store em memória com cofre de chaves: sem cofre a sessão do anfitrião não é guardada.
 * @returns {object} `VttStore`.
 */
function novoStore() {
  const cofre = cofreEmMemoria();
  return createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
}

const novaSessao = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });

/**
 * Mesa com convite gerado sobre um hub em memória (no lugar do `BroadcastChannel`).
 * @returns {Promise<{store: object, network: object, gm: object, href: string, id: string}>} Peças da mesa.
 */
async function mesaComConvite() {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = novoStore();
  const gm = novaSessao();
  const href = await generateTableInvite(gm, { store, network });
  return { store, network, gm, href, id: gm.campaignId };
}

/**
 * Abre a Mesa numa sessão vazia sobre o mesmo disco, pelo caminho da tela (`wireDungeonView`), e espera a leitura do
 * disco e a retomada do anfitrião assentarem (par ligado, ou aviso de que outra aba é a anfitriã).
 * @param {string} id Id da campanha na rota.
 * @param {object} opts Opções da tela (`store`, `network` e, nos testes de trava, `locks` e `hostLockWaitMs`).
 * @returns {Promise<object>} Sessão da aba nova.
 */
async function abreMesaEmAbaNova(id, opts) {
  localStorage.clear();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const c = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(c, { screen: "mesa", tableId: id, state, ...opts });
  await waitUntil(() => state.persistenceReady && (state.syncPeer || state.hostElsewhere), 1500);
  return state;
}

/**
 * F5 do Mestre: a aba antiga some (par fechado) e a Mesa é aberta de novo.
 * @param {{store: object, network: object, gm: object, id: string}} mesa Mesa de `mesaComConvite`.
 * @returns {Promise<{state: object}>} Sessão nova, depois da retomada.
 */
async function f5DoMestre({ store, network, gm, id }) {
  gm.syncPeer?.close?.();
  return { state: await abreMesaEmAbaNova(id, { store, network }) };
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
  const { state } = await f5DoMestre(mesa);
  assert.ok(state.syncPeer, "o par do anfitrião volta sozinho, sem clique");
  assert.equal(state.vttKeypair.routeId, antes.route);
  assert.equal(state.roomKey, antes.roomKey);
  assert.equal(state.inviteHref, mesa.href);
  assert.equal(state.viewerRole, "gm", "quem retoma a mesa volta na Visão Mestre, sem preferência gravada");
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
  assert.ok(await waitUntil(() => state.syncPeer?.getPeerCount() === 1, 1500), "o jogador se reapresenta ao Mestre que voltou");
  await dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: true }, { store: mesa.store });
  assert.ok(await waitUntil(() => jogador.campaignDoc?.safety?.paused === true), "a pausa pós-F5 chega ao jogador");
  state.syncPeer.close();
  jogador.syncPeer.close();
});

test("F5 do Mestre: convite emitido antes do F5 ainda deixa um jogador novo entrar (I4)", async () => {
  const mesa = await mesaComConvite();
  const { state } = await f5DoMestre(mesa);
  const jogador = await jogadorEntra(mesa.href, mesa.network);
  assert.ok(await waitUntil(() => jogador.campaignDoc?.id === mesa.id, 1500), "recebe o estado do Mestre");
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
  const opts = { store: novoStore(), network: { createBroadcast: (_r, id) => hub.connect(id) }, locks, hostLockWaitMs: 20 };
  const aba1 = novaSessao();
  const href = await generateTableInvite(aba1, opts);
  const aba2 = await abreMesaEmAbaNova(aba1.campaignId, opts);
  assert.equal(aba2.hostElsewhere, true);
  assert.equal(aba2.syncPeer, null);
  assert.match(aba2.campaignNotice, /outra aba/);
  await assert.rejects(generateTableInvite(aba2, opts), /outra aba/);
  assert.equal((await opts.store.loadCampaign(aba1.campaignId)).gmRouteId, aba1.vttKeypair.routeId, "a 2ª aba não troca a chave do Mestre");
  aba1.syncPeer.close();
  const aba3 = await abreMesaEmAbaNova(aba1.campaignId, opts);
  assert.ok(aba3.syncPeer, "fechada a 1ª aba, a trava fica livre");
  assert.equal(aba3.inviteHref, href);
  aba3.syncPeer.close();
});

test("campanha que nunca teve convite não ganha sessão de anfitrião", async () => {
  const store = novoStore();
  const state = novaSessao();
  const { createAndSelectCampaign } = await import("../client/js/dungeon/dungeon-persistence.js");
  await createAndSelectCampaign(state, "Sem convite", { store });
  const aba = await abreMesaEmAbaNova(state.campaignId, { store });
  assert.equal(aba.campaignId, state.campaignId);
  assert.equal(aba.vttKeypair, undefined);
  assert.equal(aba.syncPeer, null);
  assert.notEqual(aba.hostElsewhere, true);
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
