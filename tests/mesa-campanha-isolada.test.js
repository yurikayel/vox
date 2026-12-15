/**
 * @file Cada campanha fica isolada na sua sala: trocar, criar ou excluir campanha fecha o par de sincronização e solta a
 * trava de anfitrião da sala anterior antes de abrir a nova, e o que se faz na nova não vai parar no disco da anterior.
 * Fixa também a limitação conhecida: com o Mestre em outra campanha, a rolagem do jogador na sala deixada não é gravada
 * (ainda sem aviso de Mestre ausente) e volta a ser quando o Mestre retoma a sala.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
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
import { createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { assertAIntacta, duasCampanhasComAHospedada, espiarClose, travaLivre } from "./helpers/mesa-duas-campanhas.js";
import { settlePeers } from "./helpers/wait-until.js";

/**
 * Jogador que entra na sala de A pelo convite e manda uma rolagem: prova se o par de A ainda escuta e grava na sessão.
 * @param {object} mesa Peças da mesa (`hub`, `a`).
 * @param {{routeId: string, roomKey: string}} sala Mestre e chave da sala de A, lidos antes da troca.
 * @returns {Promise<{peer: object, rolar: Function}>} Par do jogador e a ação de rolar.
 */
async function jogadorNaSalaDeA(mesa, sala) {
  const kp = await generateVttKeypair();
  const peer = createVttSyncPeer({ role: "player", campaignId: mesa.a, keypair: kp, store: createVttStore(createMemoryVttBackend()), transport: mesa.hub.connect(kp.routeId), roomKey: sala.roomKey, gmRouteId: sala.routeId });
  peer.join();
  const rolar = async (gm) => {
    await peer.dispatchOp({ type: "ROLL_RECORDED", payload: { speaker: "Jogador", rollResult: { ok: true, formula: "1d20", total: 7 } }, actor: kp.routeId });
    await settlePeers(peer, ...(gm ? [gm] : []));
  };
  await settlePeers(peer, mesa.state.syncPeer);
  return { peer, rolar };
}

test("trocar de campanha fecha a sala anterior: a rolagem vai para B e A fica intacta", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const par = espiarClose(state.syncPeer);
  const condutor = espiarClose((state.fairplayDriver = { close() {}, onUpdate() {} }));
  await openSavedCampaign(state, b, store);
  assert.equal(par.vezes, 1, "o par da sala A foi fechado de fato, não só esquecido");
  assert.equal(condutor.vezes, 1, "o condutor Fairplay de A foi fechado");
  assert.equal(state.syncPeer, null, "o par da sala A saiu da sessão");
  assert.equal(state.vttKeypair, null, "a chave do Mestre de A não segue para B");
  assert.equal(state.roomKey, "", "a chave da sala A não segue para B");
  assert.equal(state.inviteHref, "", "o convite de A não aparece na tela de B");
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

test("jogador que segue na sala de A depois da troca não traz a sessão de volta para A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const gm = state.syncPeer;
  const jogador = await jogadorNaSalaDeA(mesa, { routeId: state.vttKeypair.routeId, roomKey: state.roomKey });
  await jogador.rolar(gm);
  assert.equal((await store.loadCampaign(a)).rolls.length, 1, "antes da troca, a rolagem do jogador chega à sala de A");
  await openSavedCampaign(state, b, store);
  await jogador.rolar(gm);
  assert.equal(state.campaignId, b, "a sessão continua em B");
  assert.equal(state.rolls.length, 0, "a rolagem da sala de A não aparece na tela de B");
  assert.equal((await store.loadCampaign(a)).rolls.length, 1, "a sala de A, fechada, não grava mais");
  jogador.peer.close();
});

test("trava pega sem transporte (sem par ligado) é solta ao trocar de campanha", async () => {
  const mesa = await duasCampanhasComAHospedada({ network: { BroadcastChannelImpl: null } });
  const { state, store, a, b } = mesa;
  assert.equal(state.syncPeer, null, "sem transporte, não há par cujo close solte a trava");
  assert.equal(await travaLivre(mesa.opts.locks, a), false, "A segura a trava de anfitrião");
  await openSavedCampaign(state, b, store);
  assert.ok(await travaLivre(mesa.opts.locks, a), "a trava de A foi solta na troca");
});

test("rolagem do jogador com o Mestre em outra campanha não é gravada; a volta do Mestre para A retoma a gravação", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const jogador = await jogadorNaSalaDeA(mesa, { routeId: state.vttKeypair.routeId, roomKey: state.roomKey });
  await jogador.rolar(state.syncPeer);
  await openSavedCampaign(state, b, store);
  await jogador.rolar();
  // limitação conhecida: sem o aviso de Mestre ausente, esta rolagem se perde sem aviso (nem A nem B a gravam)
  assert.equal((await store.loadCampaign(a)).rolls.length, 1, "com o Mestre em B, a rolagem do jogador não chega a A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "nem cai em B");
  await openSavedCampaign(state, a, store);
  assert.equal(await resumeHostSession(state, mesa.opts), "resumed");
  await jogador.rolar(state.syncPeer);
  assert.equal((await store.loadCampaign(a)).rolls.length, 2, "com o Mestre de volta em A, o jogador volta a gravar em A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "B segue sem a rolagem do jogador");
  jogador.peer.close();
  state.syncPeer.close();
});
