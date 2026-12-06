/**
 * @file Endurecimento da chave do Mestre: a sessão do anfitrião é da conta que a gravou (nem conta vizinha, nem store
 * sem conta, nem quem reivindica a campanha a recebe), a chave privada mora só no cofre de chaves da conta (sem cofre
 * nada é gravado e a tela avisa), a chave restaurada é conferida contra o `routeId` da mesa, a lista de campanhas sem
 * dono não carrega a sessão e a chave em uso não é extraível.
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
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

/**
 * Aparelho: o disco das campanhas e o cofre de chaves, compartilhados pelas contas.
 * @returns {{backend: object, cofre: object}} Disco e cofre.
 */
const novoAparelho = () => ({ backend: createMemoryVttBackend(), cofre: cofreEmMemoria() });

/**
 * Store de uma conta sobre o aparelho dado (sem `conta`, o store não tem isolamento, como no uso embutido).
 * @param {{backend: object, cofre: object|null}} aparelho Disco e cofre (`cofre: null` = aparelho sem cofre).
 * @param {string} [conta] `routeId` da conta ativa.
 * @param {object} [extra] Outras opções do `createVttStore`.
 * @returns {object} `VttStore`.
 */
function storeDe({ backend, cofre }, conta, extra = {}) {
  const opts = { hostKeyVaultFn: () => cofre, ...extra };
  return createVttStore(backend, conta === undefined ? opts : { accountRouteIdFn: () => conta, ...opts });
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

test("sessão gravada sem conta não vai para a conta que reivindica a campanha, e ler a sessão não reivindica", async () => {
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho));
  assert.equal(await storeDe(aparelho, "vx_conta_b").loadHostSession(mesa.id), null, "campanha sem dono não entrega a chave");
  assert.equal((await aparelho.backend.get("campaigns", mesa.id)).holderRouteId, "", "pedir a sessão não reivindica a campanha");
  assert.ok(await mesa.store.loadHostSession(mesa.id), "quem gravou segue lendo");
  mesa.gm.syncPeer.close();
});

test("sessão gravada pela conta A não sai para store sem conta nem para outra conta, mesmo com o dono trocado no disco", async () => {
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho, "vx_conta_a"));
  assert.equal(await storeDe(aparelho).loadHostSession(mesa.id), null, "store sem isolamento não lê sessão de conta");
  const linha = await aparelho.backend.get("campaigns", mesa.id);
  await aparelho.backend.put("campaigns", { ...linha, holderRouteId: "vx_conta_b" });
  assert.equal(await storeDe(aparelho, "vx_conta_b").loadHostSession(mesa.id), null, "a sessão é de quem a gravou, não do dono da linha");
  await aparelho.backend.put("campaigns", linha);
  const minha = await mesa.store.loadHostSession(mesa.id);
  assert.equal(minha.routeId, mesa.gm.vttKeypair.routeId);
  mesa.gm.syncPeer.close();
});

test("a chave privada do Mestre fica no cofre sob a conta, fora da linha da campanha", async () => {
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho, "vx_conta_a"));
  const linha = await aparelho.backend.get("campaigns", mesa.id);
  assert.equal(linha.hostSession.privateKey, undefined, "a linha da campanha não guarda a chave privada");
  assert.deepEqual([...aparelho.cofre.keys.keys()], [`vx_conta_a|${mesa.id}`]);
  assert.equal(aparelho.cofre.keys.get(`vx_conta_a|${mesa.id}`).extractable, false);
  assert.equal(await storeDe(aparelho, "vx_conta_b").loadHostSession(mesa.id), null);
  const state = await f5DoMestre(mesa);
  assert.ok(state.syncPeer, "o Mestre retoma com a chave vinda do cofre");
  assert.equal(state.inviteHref, mesa.href);
  state.syncPeer.close();
  await mesa.store.deleteCampaign(mesa.id);
  assert.equal(aparelho.cofre.keys.size, 0, "apagar a campanha apaga a chave do cofre");
});

/**
 * Confere o caminho sem cofre que grave: nada da sessão fica no disco, a tela avisa ao gerar o convite e depois do F5,
 * e o Mestre só volta a conduzir com um convite novo.
 * @param {{backend: object, cofre: object|null}} aparelho Aparelho sem cofre, ou com cofre que não grava.
 * @returns {Promise<void>}
 */
async function confereSemCofre(aparelho) {
  const mesa = await mesaComConvite(storeDe(aparelho));
  assert.equal((await aparelho.backend.get("campaigns", mesa.id)).hostSession, undefined, "sem cofre, a sessão não vai para a linha");
  assert.ok(mesa.gm.syncPeer, "a mesa funciona nesta aba");
  assert.match(mesa.gm.campaignNotice, /não conseguiu guardar a chave do Mestre/);
  const state = await f5DoMestre(mesa);
  assert.equal(Boolean(state.syncPeer), false, "sem chave guardada o Mestre não é retomado");
  assert.match(String(state.campaignNotice), /chave do Mestre desta mesa não está neste aparelho/);
  assert.notEqual(await generateTableInvite(state, { store: mesa.store, network: mesa.network }), mesa.href);
  state.syncPeer.close();
}

test("sem cofre de chaves a chave do Mestre não é gravada em lugar nenhum, e a tela avisa", async () => {
  await confereSemCofre({ backend: createMemoryVttBackend(), cofre: null });
});

test("cofre que não consegue gravar: mesma recusa, sem erro e sem chave na linha", async () => {
  await confereSemCofre({ backend: createMemoryVttBackend(), cofre: { ...cofreEmMemoria(), put: async () => false } });
});

test("chave privada que esteja na linha da campanha nunca é lida: só vale a do cofre", async () => {
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho));
  const linha = await aparelho.backend.get("campaigns", mesa.id);
  const naLinha = await aparelho.cofre.get("", mesa.id);
  await aparelho.backend.put("campaigns", { ...linha, hostSession: { ...linha.hostSession, privateKey: naLinha } });
  aparelho.cofre.keys.clear();
  assert.equal(await mesa.store.loadHostSession(mesa.id), null);
  assert.equal(await storeDe({ ...aparelho, cofre: null }).loadHostSession(mesa.id), null);
  mesa.gm.syncPeer.close();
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
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho));
  const estranha = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  await aparelho.cofre.put("", mesa.id, estranha.privateKey);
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
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho));
  const linha = await aparelho.backend.get("campaigns", mesa.id);
  const outra = await generateVttKeypair({ extractable: false });
  await aparelho.backend.put("campaigns", { ...linha, hostSession: { ...linha.hostSession, publicJwk: outra.publicJwk } });
  await aparelho.cofre.put("", mesa.id, outra.privateKey);
  const state = await f5DoMestre(mesa);
  assert.equal(Boolean(state.syncPeer), false, "chave pública de outra mesa não retoma");
  assert.match(String(state.campaignNotice), /não confere/);
});

test("a lista de campanhas sem dono não carrega a sessão do anfitrião", async () => {
  const aparelho = novoAparelho();
  const mesa = await mesaComConvite(storeDe(aparelho));
  const [linha] = await storeDe(aparelho, "vx_conta_b", { minorsBandFn: () => true }).listUnclaimedCampaigns();
  assert.equal(linha.id, mesa.id);
  assert.equal("hostSession" in linha, false);
  mesa.gm.syncPeer.close();
});

test("a chave do Mestre em uso na aba não é extraível", async () => {
  const mesa = await mesaComConvite(storeDe(novoAparelho()));
  assert.equal(mesa.gm.vttKeypair.privateKey.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("jwk", mesa.gm.vttKeypair.privateKey));
  assert.equal((await mesa.store.loadHostSession(mesa.id)).privateKey.extractable, false);
  mesa.gm.syncPeer.close();
});
