/**
 * @file Cada campanha fica isolada na sua sala: trocar, criar ou excluir campanha fecha o par de sincronização e solta a
 * trava de anfitrião da sala anterior antes de abrir a nova, e o que se faz na nova não vai parar no disco da anterior.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import {
  createAndSelectCampaign,
  deleteSavedCampaign,
  openSavedCampaign,
  recordFormulaRoll,
} from "../client/js/dungeon/dungeon-persistence.js";
import { saveRestoredPackage } from "../client/js/dungeon/dungeon-restore.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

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

/**
 * Duas campanhas no mesmo disco; a primeira (A) já tem convite, par do Mestre ligado e trava de anfitrião.
 * @returns {Promise<{state: object, opts: object, store: object, a: string, b: string, aAntes: object}>} Peças da mesa.
 */
async function duasCampanhasComAHospedada() {
  const hub = createInMemorySyncHub();
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const opts = { store, network: { createBroadcast: (_r, id) => hub.connect(id) }, locks: travasDoPerfil(), hostLockWaitMs: 20 };
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const b = (await createAndSelectCampaign(state, "Campanha B", { store })).id;
  const a = (await createAndSelectCampaign(state, "Campanha A", { store })).id;
  await generateTableInvite(state, opts);
  assert.ok(state.syncPeer, "A está hospedada");
  return { state, opts, store, a, b, aAntes: await store.loadCampaign(a) };
}

/**
 * A trava de anfitrião da sala está livre? Pede a trava pelo mesmo gerenciador e vê se entra logo.
 * @returns {Promise<boolean>} `true` quando outra aba conseguiria hospedar a sala.
 */
async function travaLivre(locks, id) {
  let entrou = false;
  locks.request(`vox-vtt-host-${id}`, {}, () => { entrou = true; });
  return waitUntil(() => entrou, 300);
}

/** A campanha A no disco segue como estava antes da troca (nenhuma op da outra sala caiu nela). */
async function assertAIntacta({ store, a, aAntes }) {
  const aDepois = await store.loadCampaign(a);
  assert.equal(aDepois.rolls.length, aAntes.rolls.length, "nenhuma rolagem da outra sala caiu em A");
  assert.equal(aDepois.lamport, aAntes.lamport);
  assert.equal(aDepois.name, "Campanha A");
}

test("trocar de campanha fecha a sala anterior: a rolagem vai para B e A fica intacta", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  await openSavedCampaign(state, b, store);
  assert.equal(state.syncPeer, null, "o par da sala A foi fechado");
  assert.equal(state.vttKeypair, null, "a chave do Mestre de A não segue para B");
  assert.equal(state.roomKey, "", "a chave da sala A não segue para B");
  assert.ok(await travaLivre(mesa.opts.locks, a), "a trava de anfitrião de A foi solta");
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal(state.campaignId, b);
  assert.equal((await store.loadCampaign(b)).rolls.length, 1, "a rolagem ficou em B");
  await assertAIntacta(mesa);
});

test("convite de B depois da troca abre uma sala própria, sem herdar a de A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const salaA = state.roomKey;
  await openSavedCampaign(state, b, store);
  const href = await generateTableInvite(state, mesa.opts);
  assert.match(href, new RegExp(b));
  assert.notEqual(state.roomKey, salaA, "B tem chave de sala própria");
  assert.equal((await store.loadHostSession(a)).roomKey, salaA, "a sessão do anfitrião de A segue gravada");
  await assertAIntacta(mesa);
  state.syncPeer.close();
});

test("criar campanha nova fecha a sala anterior antes de abrir a nova", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a } = mesa;
  const c = await createAndSelectCampaign(state, "Campanha C", { store });
  assert.equal(state.syncPeer, null);
  assert.ok(await travaLivre(mesa.opts.locks, a));
  await recordFormulaRoll(state, "1d6", { store });
  assert.equal((await store.loadCampaign(c.id)).rolls.length, 1);
  await assertAIntacta(mesa);
});

test("excluir a campanha aberta fecha a sala dela e abre a restante sem misturar dados", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  await deleteSavedCampaign(state, a, store);
  assert.equal(state.syncPeer, null, "o par da sala excluída foi fechado");
  assert.ok(await travaLivre(mesa.opts.locks, a), "a trava da sala excluída foi solta");
  assert.equal(state.campaignId, b);
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal(await store.loadCampaign(a), null, "A excluída não volta a ser gravada pelo par antigo");
  assert.equal((await store.loadCampaign(b)).rolls.length, 1);
});

test("excluir outra campanha não derruba a sala aberta", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const par = state.syncPeer;
  await deleteSavedCampaign(state, b, store);
  assert.equal(state.syncPeer, par, "o par de A segue ligado");
  assert.equal(state.campaignId, a);
  assert.equal(await travaLivre(mesa.opts.locks, a), false, "A continua com a trava de anfitrião");
  await assertAIntacta(mesa);
  par.close();
});

test("voltar para A depois de B retoma a sala de A, com a mesma chave e o mesmo convite", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const antes = { route: state.vttKeypair.routeId, roomKey: state.roomKey, href: state.inviteHref };
  await openSavedCampaign(state, b, store);
  await openSavedCampaign(state, a, store);
  assert.equal(await resumeHostSession(state, mesa.opts), "resumed");
  assert.ok(state.syncPeer, "o par de A volta");
  assert.deepEqual({ route: state.vttKeypair.routeId, roomKey: state.roomKey, href: state.inviteHref }, antes);
  await assertAIntacta(mesa);
  state.syncPeer.close();
});

test("restaurar outra campanha de um arquivo fecha a sala aberta antes de abrir a restaurada", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a } = mesa;
  const restaurada = createCampaign({ id: "campanha-restaurada", name: "Restaurada" });
  await saveRestoredPackage(state, { campaign: restaurada, blobs: new Map() }, store, "voxrpg-zip", { overwrite: true });
  assert.equal(state.syncPeer, null);
  assert.ok(await travaLivre(mesa.opts.locks, a));
  await recordFormulaRoll(state, "1d4", { store });
  assert.equal((await store.loadCampaign("campanha-restaurada")).rolls.length, 1);
  await assertAIntacta(mesa);
});
