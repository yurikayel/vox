/**
 * @file Store preso à sala (`roomBoundStore`): quem só recebe o store, como a rolagem pela mesa que espera o fechamento
 * por minutos, não lê nem grava na campanha aberta depois da troca.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createAndSelectCampaign, openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { roomBoundStore, roomLeftAsResult } from "../client/js/dungeon/vtt-room-leave.js";

const ROLAGEM = { speaker: "Ana", rollResult: { ok: true, formula: "1d20", total: 7 } };

/** A e B gravadas; A aberta. */
async function aAbertaEB() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const b = (await createAndSelectCampaign(state, "Campanha B", { store })).id;
  const a = (await createAndSelectCampaign(state, "Campanha A", { store })).id;
  return { state, store, a, b };
}

test("store preso à sala de A recusa a op depois da troca para B: nada é gravado em B", async () => {
  const { state, store, b } = await aAbertaEB();
  const presoEmA = roomBoundStore(store, state);
  await openSavedCampaign(state, b, store);
  await assert.rejects(dispatchCampaignOp(state, "ROLL_RECORDED", ROLAGEM, { store: presoEmA }), { code: "sala_deixada" });
  await assert.rejects(presoEmA.loadCampaign(b), { code: "sala_deixada" }, "nem a leitura vale fora da sala");
  assert.equal((await store.loadCampaign(b)).rolls.length, 0, "a op da sala de A não caiu em B");
  assert.equal(state.campaignId, b);
});

test("store preso à sala aberta grava normalmente enquanto a sessão segue nela", async () => {
  const { state, store, a } = await aAbertaEB();
  await dispatchCampaignOp(state, "ROLL_RECORDED", ROLAGEM, { store: roomBoundStore(store, state) });
  assert.equal((await store.loadCampaign(a)).rolls.length, 1);
  assert.deepEqual(roomLeftAsResult({ code: "sala_deixada", message: "x" }), { ok: false, error: "x", roomLeft: true });
  assert.throws(() => roomLeftAsResult(new TypeError("outro")), TypeError, "outro erro segue adiante");
});
