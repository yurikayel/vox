/**
 * @file O lado do jogador na troca de campanha do Mestre: quando o Mestre sai da sala (troca, cria ou abre outra
 * campanha), o jogador fica sabendo, vê o aviso e a rolagem dele é recusada em vez de sumir em silêncio; quando o Mestre
 * volta, a rolagem seguinte chega ao disco da campanha. E o Mestre que abriu o próprio convite na mesma aba, ao voltar
 * para a campanha pela lista, sai da sala de convidado e retoma a de anfitrião: a rolagem cai no disco dela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { openSavedCampaign, recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { saveRestoredPackage } from "../client/js/dungeon/dungeon-restore.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { resumeHostAfter } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";
import { waitUntil } from "./helpers/wait-until.js";

/**
 * Jogador Q, em outra sessão, entra pelo convite da campanha hospedada (A) e espera o primeiro estado do Mestre.
 * @param {object} mesa Peças da mesa (`state`, `opts`).
 * @returns {Promise<object>} Sessão do jogador, ao vivo na sala de A.
 */
async function jogadorAoVivo(mesa) {
  const q = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const entrou = await attachVttPlayerJoin(q, mesa.state.inviteHref, { network: mesa.opts.network, store: createVttStore(createMemoryVttBackend()) });
  assert.equal(entrou.ok, true);
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"), "Q está ao vivo na sala de A");
  return q;
}

test("Mestre troca de campanha: o jogador vê o aviso e a rolagem dele é recusada, sem sumir em silêncio", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const q = await jogadorAoVivo(mesa);
  await openSavedCampaign(state, b, store);
  assert.ok(await waitUntil(() => q.syncStatus === "mestre_inacessivel"), "Q sabe que o Mestre saiu da sala");
  assert.match(q.campaignNotice, /Mestre saiu da mesa/);
  assert.equal(q.noticeError, true);
  await assert.rejects(recordFormulaRoll(q, "1d6"), (err) => err.code === "mestre_ausente" && /Mestre saiu da mesa/.test(err.message));
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length, "nada caiu em A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "nada caiu em B");
  q.syncPeer.close();
});

test("Mestre volta para A: o jogador volta ao vivo e a rolagem seguinte chega ao disco de A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const q = await jogadorAoVivo(mesa);
  await openSavedCampaign(state, b, store);
  assert.ok(await waitUntil(() => q.syncStatus === "mestre_inacessivel"));
  await resumeHostAfter(openSavedCampaign(state, a, store), state, mesa.opts);
  assert.ok(state.syncPeer, "o par do Mestre de A voltou");
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"), "HOST_BACK traz Q de volta");
  await recordFormulaRoll(q, "1d6");
  assert.ok(await waitUntil(async () => (await store.loadCampaign(a)).rolls.length === mesa.aAntes.rolls.length + 1), "a rolagem de Q chegou a A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "nada caiu em B");
  q.syncPeer.close();
  state.syncPeer.close();
});

test("Mestre que abriu o próprio convite na mesma aba volta para A pela lista: retoma a sala e a rolagem cai em A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a } = mesa;
  assert.equal((await attachVttPlayerJoin(state, state.inviteHref, { network: mesa.opts.network })).ok, true);
  assert.equal(state.joinMode, "p2p_player", "a aba virou convidada da própria mesa");
  await resumeHostAfter(openSavedCampaign(state, a, store), state, mesa.opts);
  assert.notEqual(state.joinMode, "p2p_player", "voltar para A sai da sala de convidado");
  assert.equal(state.viewerRole, "gm");
  assert.ok(state.syncPeer, "o par do Mestre de A foi retomado");
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length + 1, "a rolagem do Mestre caiu no disco de A");
  assert.equal(state.rolls.length, mesa.aAntes.rolls.length + 1, "e aparece na tela");
  state.syncPeer.close();
});

test("Mestre convidado da própria mesa restaura o pacote de A: sai da sala de convidado e a rolagem cai em A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a } = mesa;
  await attachVttPlayerJoin(state, state.inviteHref, { network: mesa.opts.network });
  const pacote = { campaign: await store.loadCampaign(a), blobs: new Map() };
  await resumeHostAfter(saveRestoredPackage(state, pacote, store, "voxrpg-zip", { overwrite: true }), state, mesa.opts);
  assert.notEqual(state.joinMode, "p2p_player", "restaurar A sai da sala de convidado");
  assert.equal(state.viewerRole, "gm");
  await recordFormulaRoll(state, "1d8", { store });
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length + 1, "a rolagem caiu no disco de A");
  state.syncPeer?.close();
});
