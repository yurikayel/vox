/**
 * @file Rolagem pela mesa (Fairplay, flag `vox.lab.fairplay`) aberta em A × troca para B: a rolagem de A não entra na
 * crônica de B quando fecha, as pendências de A não aparecem na tela de B e a troca durante a leitura de A não chama o
 * condutor que a troca já fechou.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { openSavedCampaign, recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { FAIRPLAY_LAB_KEY } from "../client/js/dungeon/vtt-fairplay-selo.js";
import { roomBoundStore } from "../client/js/dungeon/vtt-room-leave.js";
import { fairplayDoc } from "./helpers/fairplay-mesa.js";

const ROLL = "roll-a";
const A = "mesa-a";
const B = "mesa-b";
const flag = { getItem: (k) => (k === FAIRPLAY_LAB_KEY ? "1" : null) };

/**
 * A aberta com o condutor Fairplay ligado e a rolagem da mesa já fechada no log; B só gravada.
 * @returns {Promise<{state: object, store: object, opened: object[]}>} Sessão, store e rolagens abertas no condutor.
 */
async function aComFairplay() {
  const store = createVttStore(createMemoryVttBackend());
  await store.saveCampaign(createCampaign({ id: B, name: "Campanha B" }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  hydrateStateFromCampaign(state, await store.saveCampaign(await fairplayDoc("done", { id: A, rollId: ROLL, name: "Campanha A" })));
  const opened = [];
  state.fairplayDriver = { openRoll: async (o) => { opened.push(o); return ROLL; }, close() {} };
  state.sheet = { ...state.sheet, name: "Ana" };
  return { state, store, opened };
}

/** Rola pela mesa e espera a rolagem assentar (fechar, anular ou desistir). */
function rolarPelaMesa(state, store) {
  return new Promise((resolve, reject) => {
    recordFormulaRoll(state, "1d20+3 # Teste", { store, storage: flag, sleep: async () => {}, maxWaitMs: 300, onSettled: resolve }).catch(reject);
  });
}

test("rolagem pela mesa aberta em A que fecha depois da troca para B: não entra na crônica de B", async () => {
  const { state, store } = await aComFairplay();
  const load = store.loadCampaign;
  let pendentesNaTelaDeB = null;
  store.loadCampaign = async (id) => {
    const doc = await load(id);
    if (id !== A || !state.fairplayPending?.[ROLL]) return doc;
    store.loadCampaign = load;
    await openSavedCampaign(state, B, store); // a troca cai entre a abertura da rolagem e o fechamento lido no log
    pendentesNaTelaDeB = Object.keys(state.fairplayPending || {}).length;
    return doc;
  };
  await rolarPelaMesa(state, store);
  assert.equal(state.campaignId, B);
  assert.equal(pendentesNaTelaDeB, 0, "a pendência da rolagem de A não aparece na tela de B");
  const bDepois = await store.loadCampaign(B);
  assert.equal(bDepois.chronicle.some((e) => e.fairplayRollId === ROLL), false, "a rolagem de A não entrou na crônica de B");
  assert.equal(bDepois.rolls.length, 0, "nenhuma rolagem caiu em B");
  assert.equal(state.rolls.length, 0, "a tela de B não mostra a rolagem de A");
});

test("troca para B durante a leitura de A: a rolagem não chama o condutor fechado nem cai em B", async () => {
  const { state, store, opened } = await aComFairplay();
  const load = store.loadCampaign;
  store.loadCampaign = async (id) => {
    store.loadCampaign = load;
    const doc = await load(id);
    await openSavedCampaign(state, B, store); // a troca fecha o condutor de A antes de a rolagem abrir nele
    return doc;
  };
  const res = await recordFormulaRoll(state, "1d20 # Teste", { store, storage: flag }).catch((err) => err);
  assert.equal(res instanceof Error, false, `a rolagem não quebra: ${res?.message}`);
  assert.equal(res.ok, false, "a rolagem pedida em A não vira rolagem de B");
  assert.equal(opened.length, 0, "nada foi aberto no condutor de A");
  assert.equal(state.campaignId, B);
  assert.equal((await store.loadCampaign(B)).rolls.length, 0, "nenhuma rolagem caiu em B");
});

test("store preso à sala de A recusa a op depois da troca: nada é gravado em B", async () => {
  const { state, store } = await aComFairplay();
  const presoEmA = roomBoundStore(store, state);
  await openSavedCampaign(state, B, store);
  await assert.rejects(dispatchCampaignOp(state, "ROLL_RECORDED", { speaker: "Ana", rollResult: { ok: true, formula: "1d20", total: 7 } }, { store: presoEmA }), { code: "sala_deixada" });
  assert.equal((await store.loadCampaign(B)).rolls.length, 0, "a op da rolagem de A não caiu em B");
  assert.equal(state.campaignId, B);
});
