/**
 * @file Declarar 18+ não apaga nem sobe a faixa de uma conta 13-17 (piloto 13+): o registro, o vínculo e o pedido
 * ficam como estavam, com a faixa ligada ou desligada. Quem não tem registro 13-17 segue como antes.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const age = await import("../client/js/age-gate.js");

const NOW = 1_800_000_000_000;
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), d };
};
const LINK = { type: age.LINK_TYPE, minorRouteId: "vx_menor", guardianRouteId: "vx_resp", issuedAt: NOW, expiresAt: NOW + age.MAX_LINK_MS, nonce: "ab".repeat(16) };

/** Aparelho com conta 13-17 já vinculada. */
function linkedMinor() {
  const s = mem();
  s.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17", confirmedAt: NOW, request: null, link: LINK, revoked: false }));
  return s;
}

test("conta 13-17 vinculada: declarar 18+ é recusado e não grava nada", () => {
  const s = linkedMinor();
  const before = s.getItem(age.TIER_STORAGE_KEY);
  assert.equal(age.declareTier("18+", { storage: s, now: NOW + 1000, minorsEnabled: true }), false);
  assert.equal(s.getItem(age.TIER_STORAGE_KEY), before, "o registro e o vínculo ficam iguais");
  assert.equal(s.getItem(age.AGE_STORAGE_KEY), null, "a confirmação antiga de 18+ não é gravada para menor");
  assert.equal(age.accessState({ storage: s, now: NOW + 1000, minorsEnabled: true, routeId: "vx_menor" }), "vinculado");
  assert.equal(age.isAllowed("pix", { storage: s, now: NOW + 1000, minorsEnabled: true }), false);
});

test("com a faixa desligada, o registro 13-17 que ficou no aparelho também não vira 18+", () => {
  const s = linkedMinor();
  const before = s.getItem(age.TIER_STORAGE_KEY);
  assert.equal(age.declareTier("18+", { storage: s, now: NOW + 1000, minorsEnabled: false }), false);
  assert.equal(s.getItem(age.TIER_STORAGE_KEY), before);
  assert.equal(s.getItem(age.AGE_STORAGE_KEY), null);
  assert.equal(age.accessState({ storage: s, minorsEnabled: false }), "bloqueado", "segue em falha fechada");
});

test("conta 13-17 com pedido aberto ou sem responsável também não vira 18+", () => {
  const s = mem();
  age.declareTier("13-17", { storage: s, now: NOW, minorsEnabled: true });
  const request = age.createGuardianRequest("vx_menor", { storage: s, now: NOW, minorsEnabled: true });
  assert.equal(age.declareTier("18+", { storage: s, now: NOW + 1, minorsEnabled: true }), false);
  assert.equal(age.readTier(s, true).request.nonce, request.nonce, "o pedido aberto fica");
  assert.equal(age.accessState({ storage: s, now: NOW + 1, minorsEnabled: true }), "pendente");
});

test("declarar 13-17 de novo não apaga o vínculo existente", () => {
  const s = linkedMinor();
  const before = s.getItem(age.TIER_STORAGE_KEY);
  assert.equal(age.declareTier("13-17", { storage: s, now: NOW + 1000, minorsEnabled: true }), true);
  assert.equal(s.getItem(age.TIER_STORAGE_KEY), before);
});

test("regressão (faixa desligada): sem registro 13-17, declarar 18+ grava como antes", () => {
  const s = mem();
  assert.equal(age.declareTier("18+", { storage: s, now: NOW, minorsEnabled: false }), true);
  assert.deepEqual(JSON.parse(s.getItem(age.TIER_STORAGE_KEY)), { v: 2, tier: "18+", confirmedAt: NOW, request: null, link: null, revoked: false });
  assert.deepEqual(JSON.parse(s.getItem(age.AGE_STORAGE_KEY)), { adult: true, confirmedAt: NOW, v: 1 });
  assert.equal(age.declareTier("18+", { storage: s, now: NOW + 5, minorsEnabled: false }), true, "repetir 18+ segue aceito");
  assert.equal(JSON.parse(s.getItem(age.TIER_STORAGE_KEY)).confirmedAt, NOW + 5);
  assert.equal(age.declareTier("13-17", { storage: s, minorsEnabled: false }), false, "13-17 segue recusada com a faixa desligada");
  assert.equal(age.accessState({ storage: s, minorsEnabled: false }), "adulto");
});

test("registro ilegível não trava a entrada: declarar 18+ segue valendo", () => {
  const s = mem();
  s.setItem(age.TIER_STORAGE_KEY, "{quebrado");
  assert.equal(age.declareTier("18+", { storage: s, now: NOW, minorsEnabled: false }), true);
  assert.equal(age.accessState({ storage: s, minorsEnabled: false }), "adulto");
});
