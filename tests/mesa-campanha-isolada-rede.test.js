/**
 * @file A Mesa pela rede (WebRTC, o caminho de dois celulares) quando o Mestre sai da sala e volta: o `HOST_BACK`
 * difundido no nascimento do par não chega a ninguém, porque o transporte novo do Mestre ainda não tem elo. O jogador
 * não pode ficar preso em "mestre_inacessivel" com o elo já reaberto: ele se reapresenta quando o elo com o Mestre abre,
 * o Mestre o chama de volta por elo, e reabrir o convite na mesma aba também destrava.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { openSavedCampaign, recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { resumeHostAfter } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";
import { redeEmMemoria } from "./helpers/mesa-rede-memoria.js";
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
  assert.equal(q.vttConnection?.transport, "rede", "a mesa vai pela rede");
  return q;
}

/** Mesa pela rede com A hospedada, Q ao vivo, e o Mestre que troca para B: Q recebe o HOST_AWAY. */
async function mestreSaiDaSala() {
  const { network, rtc } = redeEmMemoria();
  const mesa = await duasCampanhasComAHospedada({ network });
  const q = await jogadorAoVivo(mesa);
  await openSavedCampaign(mesa.state, mesa.b, mesa.store);
  assert.ok(await waitUntil(() => q.syncStatus === "mestre_inacessivel"), "Q sabe que o Mestre saiu da sala");
  return { mesa, q, rtc };
}

test("pela rede, o Mestre volta para A: o jogador sai de 'mestre_inacessivel' e a rolagem dele chega ao disco de A", async () => {
  const { mesa, q, rtc } = await mestreSaiDaSala();
  const { state, store, a, b } = mesa;
  await resumeHostAfter(openSavedCampaign(state, a, store), state, mesa.opts);
  assert.ok(state.syncPeer, "o par do Mestre de A voltou");
  assert.ok(await waitUntil(() => q.vttConnection?.status === "open" && q.syncStatus === "ao_vivo"), `Q volta ao vivo (status: ${q.syncStatus})`);
  assert.ok(rtc.log.sent.some((t) => t.includes("HOST_BACK")), "o Mestre chama Q de volta pelo elo novo");
  await recordFormulaRoll(q, "1d6");
  assert.ok(await waitUntil(async () => (await store.loadCampaign(a)).rolls.length === mesa.aAntes.rolls.length + 1), "a rolagem de Q chegou a A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "nada caiu em B");
  q.syncPeer.close();
  state.syncPeer.close();
});

test("jogador sem Mestre reabre o convite na mesma aba: volta a se apresentar e sai ao vivo quando o Mestre responde", async () => {
  const { mesa, q } = await mestreSaiDaSala();
  const { state, store, a } = mesa;
  await resumeHostAfter(openSavedCampaign(state, a, store), state, mesa.opts);
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"));
  q.syncStatus = "mestre_inacessivel"; // o Mestre voltou, mas o aviso de volta não chegou a esta aba
  const par = q.syncPeer;
  assert.deepEqual(await attachVttPlayerJoin(q, state.inviteHref, { network: mesa.opts.network }), { ok: true });
  assert.equal(q.syncPeer, par, "a aba segue no mesmo par, sem nascer outro");
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"), `reabrir o convite destrava Q (status: ${q.syncStatus})`);
  await recordFormulaRoll(q, "1d4");
  assert.ok(await waitUntil(async () => (await store.loadCampaign(a)).rolls.length === mesa.aAntes.rolls.length + 1), "a rolagem de Q chegou a A");
  q.syncPeer.close();
  state.syncPeer.close();
});
