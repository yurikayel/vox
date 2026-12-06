/**
 * @file Endurecimento da chave do Mestre: a sessão do anfitrião é da conta que a gravou (nem conta vizinha, nem store
 * sem conta, nem quem reivindica a campanha a recebe), a chave privada mora no cofre de chaves da conta, a chave
 * restaurada é conferida contra o `routeId` da mesa, a lista de campanhas sem dono não carrega a sessão e a chave em
 * uso não é extraível.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { waitUntil } from "./helpers/wait-until.js";

/**
 * Store de uma conta sobre o disco dado (sem `conta`, o store não tem isolamento, como no uso embutido).
 * @param {object} backend Disco compartilhado pelas contas do aparelho.
 * @param {string} [conta] `routeId` da conta ativa.
 * @param {object} [extra] Outras opções do `createVttStore`.
 * @returns {object} `VttStore`.
 */
function storeDe(backend, conta, extra = {}) {
  return createVttStore(backend, conta === undefined ? extra : { accountRouteIdFn: () => conta, ...extra });
}

/**
 * Mesa com convite gerado pelo store dado, sobre um hub em memória.
 * @param {object} store Store da conta que vira Mestre.
 * @returns {Promise<{store: object, network: object, gm: object, href: string, id: string}>} Peças da mesa.
 */
async function mesaComConvite(store) {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, { store, network });
  return { store, network, gm, href, id: gm.campaignId };
}

/**
 * F5 do Mestre: fecha o par e abre a Mesa de novo pela tela, esperando a retomada assentar (par ligado ou aviso).
 * @param {{store: object, network: object, gm: object, id: string}} mesa Mesa de `mesaComConvite`.
 * @returns {Promise<object>} Sessão da aba nova.
 */
async function f5DoMestre({ store, network, gm, id }) {
  gm.syncPeer?.close?.();
  localStorage.clear();
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const c = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(c, { screen: "mesa", tableId: id, state, store, network });
  await waitUntil(() => state.persistenceReady && (state.syncPeer || state.noticeError), 1500);
  return state;
}

/**
 * Cofre de chaves em memória, com a mesma interface do cofre da conta (`tableHostKeys`).
 * @returns {{keys: Map<string, CryptoKey>, put: Function, get: Function, remove: Function}} Cofre.
 */
function cofreEmMemoria() {
  const keys = new Map();
  return {
    keys,
    put: async (conta, mesa, key) => Boolean(keys.set(`${conta}|${mesa}`, key)),
    get: async (conta, mesa) => keys.get(`${conta}|${mesa}`) || null,
    remove: async (conta, mesa) => { keys.delete(`${conta}|${mesa}`); },
  };
}

test("sessão gravada sem conta não vai para a conta que reivindica a campanha, e ler a sessão não reivindica", async () => {
  const backend = createMemoryVttBackend();
  const mesa = await mesaComConvite(storeDe(backend));
  assert.equal(await storeDe(backend, "vx_conta_b").loadHostSession(mesa.id), null, "campanha sem dono não entrega a chave");
  assert.equal((await backend.get("campaigns", mesa.id)).holderRouteId, "", "pedir a sessão não reivindica a campanha");
  assert.ok(await mesa.store.loadHostSession(mesa.id), "quem gravou segue lendo");
  mesa.gm.syncPeer.close();
});

test("sessão gravada pela conta A não sai para store sem conta nem para outra conta, mesmo com o dono trocado no disco", async () => {
  const backend = createMemoryVttBackend();
  const mesa = await mesaComConvite(storeDe(backend, "vx_conta_a"));
  assert.equal(await storeDe(backend).loadHostSession(mesa.id), null, "store sem isolamento não lê sessão de conta");
  const linha = await backend.get("campaigns", mesa.id);
  await backend.put("campaigns", { ...linha, holderRouteId: "vx_conta_b" });
  assert.equal(await storeDe(backend, "vx_conta_b").loadHostSession(mesa.id), null, "a sessão é de quem a gravou, não do dono da linha");
  await backend.put("campaigns", linha);
  const minha = await mesa.store.loadHostSession(mesa.id);
  assert.equal(minha.routeId, mesa.gm.vttKeypair.routeId);
  mesa.gm.syncPeer.close();
});

test("com cofre de chaves, a chave privada do Mestre fica nele sob a conta, fora da linha da campanha", async () => {
  const [backend, cofre] = [createMemoryVttBackend(), cofreEmMemoria()];
  const mesa = await mesaComConvite(storeDe(backend, "vx_conta_a", { hostKeyVaultFn: () => cofre }));
  const linha = await backend.get("campaigns", mesa.id);
  assert.equal(linha.hostSession.privateKey, undefined, "a linha da campanha não guarda a chave privada");
  assert.deepEqual([...cofre.keys.keys()], [`vx_conta_a|${mesa.id}`]);
  assert.equal(cofre.keys.get(`vx_conta_a|${mesa.id}`).extractable, false);
  assert.equal(await storeDe(backend, "vx_conta_b", { hostKeyVaultFn: () => cofre }).loadHostSession(mesa.id), null);
  const state = await f5DoMestre(mesa);
  assert.ok(state.syncPeer, "o Mestre retoma com a chave vinda do cofre");
  assert.equal(state.inviteHref, mesa.href);
  state.syncPeer.close();
  await mesa.store.deleteCampaign(mesa.id);
  assert.equal(cofre.keys.size, 0, "apagar a campanha apaga a chave do cofre");
});

test("cofre da conta: guarda só chave não extraível, entrega só à conta que guardou e some com a conta", async () => {
  const keyLock = await import("../client/js/identity/key-lock.js");
  assert.equal(typeof keyLock.tableHostKeys?.put, "function", "o cofre das chaves de Mestre existe ao lado das chaves da conta");
  const cofre = keyLock.tableHostKeys;
  const [viva, guardavel] = [await generateVttKeypair(), await generateVttKeypair({ extractable: false })];
  assert.equal(await cofre.put("vx_conta_a", "mesa-1", viva.privateKey), false, "chave extraível não entra");
  assert.equal(await cofre.put("", "mesa-1", guardavel.privateKey), false, "sem conta não há cofre");
  assert.equal(await cofre.put("vx_conta_a", "mesa-1", guardavel.privateKey), true);
  assert.equal(await cofre.put("vx_conta_b", "mesa-2", guardavel.privateKey), true);
  assert.equal(await cofre.get("vx_conta_b", "mesa-1"), null, "outra conta não recebe a chave");
  assert.ok(await cofre.get("vx_conta_a", "mesa-1"));
  await keyLock.forgetLockedAccount("vx_conta_a");
  assert.equal(await cofre.get("vx_conta_a", "mesa-1"), null, "remover a conta do aparelho leva as chaves de Mestre dela");
  assert.ok(await cofre.get("vx_conta_b", "mesa-2"), "as da outra conta ficam");
  await cofre.remove("vx_conta_b", "mesa-2");
  assert.equal(await cofre.get("vx_conta_b", "mesa-2"), null);
});

test("chave restaurada que não é a da mesa não é retomada: aviso claro, e um convite novo troca a chave", async () => {
  const backend = createMemoryVttBackend();
  const mesa = await mesaComConvite(storeDe(backend));
  const linha = await backend.get("campaigns", mesa.id);
  const estranha = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  await backend.put("campaigns", { ...linha, hostSession: { ...linha.hostSession, privateKey: estranha.privateKey } });
  const state = await f5DoMestre(mesa);
  assert.equal(Boolean(state.syncPeer), false, "o par do Mestre não abre com chave que não assina pela mesa");
  assert.equal(state.vttKeypair, undefined);
  assert.match(String(state.campaignNotice), /não confere/);
  assert.equal(state.noticeError, true);
  const novo = await generateTableInvite(state, { store: mesa.store, network: mesa.network });
  assert.notEqual(novo, mesa.href);
  assert.equal((await mesa.store.loadCampaign(mesa.id)).gmRouteId, state.vttKeypair.routeId);
  state.syncPeer.close();
});

test("chave pública gravada que não deriva o routeId da mesa também não é retomada", async () => {
  const backend = createMemoryVttBackend();
  const mesa = await mesaComConvite(storeDe(backend));
  const linha = await backend.get("campaigns", mesa.id);
  const outra = await generateVttKeypair();
  await backend.put("campaigns", { ...linha, hostSession: { ...linha.hostSession, publicJwk: outra.publicJwk, privateKey: outra.privateKey } });
  const state = await f5DoMestre(mesa);
  assert.equal(Boolean(state.syncPeer), false, "chave pública de outra mesa não retoma");
  assert.match(String(state.campaignNotice), /não confere/);
});

test("a lista de campanhas sem dono não carrega a sessão do anfitrião", async () => {
  const backend = createMemoryVttBackend();
  const mesa = await mesaComConvite(storeDe(backend));
  const [linha] = await storeDe(backend, "vx_conta_b", { minorsBandFn: () => true }).listUnclaimedCampaigns();
  assert.equal(linha.id, mesa.id);
  assert.equal("hostSession" in linha, false);
  mesa.gm.syncPeer.close();
});

test("a chave do Mestre em uso na aba não é extraível", async () => {
  const mesa = await mesaComConvite(storeDe(createMemoryVttBackend()));
  assert.equal(mesa.gm.vttKeypair.privateKey.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("jwk", mesa.gm.vttKeypair.privateKey));
  assert.equal((await mesa.store.loadHostSession(mesa.id)).privateKey.extractable, false);
  mesa.gm.syncPeer.close();
});
