/**
 * @file Ligação do condutor Fairplay ao par da mesa (ADR-040): só com a flag `vox.lab.fairplay`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { wireFairplayDriver } from "../client/js/dungeon/vtt-fairplay-wire.js";
import { waitUntil } from "./helpers/wait-until.js";
import { TIER_STORAGE_KEY } from "../client/js/age-gate.js";

const NOW = 1_800_000_000_000;
const tierStorage = (raw) => ({ getItem: (k) => (k === TIER_STORAGE_KEY ? raw : null), setItem() {} });
const minor = (over) => JSON.stringify({ v: 2, tier: "13-17", confirmedAt: NOW, request: null, link: null, revoked: false, ...over });
const link = (expiresAt) => ({ type: "guardian_age_link", version: 1, minorRouteId: "vx_m", guardianRouteId: "vx_g", author: "vx_g", expiresAt, nonce: "n" });
const ageGate = (raw) => ({ storage: tierStorage(raw), now: NOW, minorsEnabled: true, routeId: "vx_m" });
/** Liga o condutor com a flag de laboratório e a faixa dada; devolve o que foi ao par. */
function wireWithTier(raw) {
  const sent = [];
  const state = {};
  const driver = wireFairplayDriver(state, { peer: fakePeer(sent), peerId: "p1", store: {}, campaignId: "c", storage: memStorage("1"), ageGate: ageGate(raw) });
  return { sent, state, driver };
}

function memStorage(v) {
  return { getItem: (k) => (k === "vox.lab.fairplay" ? v : null) };
}

function fakePeer(sent) {
  return { dispatchOp: async (op) => { sent.push(op.type); return { opId: `op-${sent.length}` }; } };
}

test("fairplay wire: com a flag desligada não cria condutor nem manda nada", async () => {
  const sent = [];
  const state = {};
  const out = wireFairplayDriver(state, { peer: fakePeer(sent), peerId: "p1", store: {}, campaignId: "c", storage: memStorage(null) });
  await Promise.resolve(); // sem flag nada é agendado: não há o que esperar
  assert.equal(out, null);
  assert.equal(state.fairplayDriver, null);
  assert.deepEqual(sent, []);
});

test("fairplay wire: com a flag ligada cria o condutor e publica a chave da sessão", async () => {
  const sent = [];
  const state = {};
  const out = wireFairplayDriver(state, { peer: fakePeer(sent), peerId: "p1", store: {}, campaignId: "c", storage: memStorage("1") });
  await waitUntil(() => sent.length > 0);
  assert.equal(state.fairplayDriver, out);
  assert.deepEqual(sent, ["FAIRPLAY_KEY"]);
  out.close();
});

test("fairplay wire: 13 a 17 sem vínculo (ou com vínculo vencido ou revogado) não envia FAIRPLAY_KEY e fica sem condutor", async () => {
  for (const raw of [minor({}), minor({ link: link(NOW - 1) }), minor({ revoked: true }), null, "{"]) {
    const { sent, state } = wireWithTier(raw);
    await waitUntil(() => state.fairplayDriver === null);
    assert.deepEqual(sent, [], `nada vai ao par: ${raw}`);
  }
});

test("fairplay wire: adulto e 13 a 17 com vínculo válido seguem publicando a chave da sessão", async () => {
  for (const raw of [JSON.stringify({ v: 2, tier: "18+" }), minor({ link: link(NOW + 1000) })]) {
    const { sent, state, driver } = wireWithTier(raw);
    await waitUntil(() => sent.length > 0);
    assert.deepEqual(sent, ["FAIRPLAY_KEY"]);
    assert.equal(state.fairplayDriver, driver);
    driver.close();
  }
});

test("fairplay wire: o gate vale a cada operação: vínculo que vence no meio da sessão barra o despacho seguinte", async () => {
  const sent = [];
  const gate = ageGate(minor({ link: link(NOW + 1000) }));
  const driver = wireFairplayDriver({}, { peer: fakePeer(sent), peerId: "p1", store: {}, campaignId: "c", storage: memStorage("1"), ageGate: gate });
  await waitUntil(() => sent.length > 0);
  gate.now = NOW + 2000;
  await assert.rejects(driver.openRoll({ sides: 20, formula: "1d20" }), (err) => err.code === "age_blocked");
  assert.deepEqual(sent, ["FAIRPLAY_KEY"], "nenhuma operação nova chegou ao par");
  driver.close();
});
