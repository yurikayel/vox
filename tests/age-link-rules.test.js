/** @file Regras do vínculo parental no piloto 13+ (MVP-26, A1.1-A1.8): um teste por estado de falha. */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as age from "../client/js/age-gate.js";
import * as notice from "../client/js/age-link-notice.js";
import { canonicalString, withSigv } from "../client/js/sig-format.js";
import { bytesToB64Url, computeRouteId, verifyPayload } from "../client/js/signed-verify.js";

const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), d };
};

async function makeAccount() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubKey = await crypto.subtle.exportKey("jwk", kp.publicKey);
  const routeId = await computeRouteId(pubKey);
  const sign = async (payload) => {
    const body = withSigv({ ...payload, author: routeId, ts: NOW });
    const buf = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode(canonicalString(body)));
    return { ...body, pubKey, sig: bytesToB64Url(buf) };
  };
  return { routeId, sign };
}

async function setup() {
  const minorStore = mem();
  const guardianStore = mem();
  age.declareTier("13-17", { storage: minorStore, now: NOW, minorsEnabled: true });
  age.declareTier("18+", { storage: guardianStore, now: NOW });
  const [minor, guardian] = [await makeAccount(), await makeAccount()];
  const request = age.createGuardianRequest(minor.routeId, { storage: minorStore, now: NOW, minorsEnabled: true });
  return { minorStore, guardianStore, minor, guardian, request };
}
const issue = (c, req = c.request, now = NOW + 1000) => age.issueGuardianLink(req, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now, storage: c.guardianStore });
const accept = (c, link, over = {}) => age.acceptGuardianLink(link, { verify: verifyPayload, minorRouteId: c.minor.routeId, now: NOW + 2000, storage: c.minorStore, minorsEnabled: true, ...over });

test("A1.1: declarar menos de 13 é recusado e nada é gravado", () => {
  const s = mem();
  assert.equal(age.declareTier("<13", { storage: s, now: NOW, minorsEnabled: true }), false);
  assert.equal(s.d.size, 0);
});

test("A1.2/A1.3: 13-15 sem vínculo válido não escreve (ausente, vencido, revogado)", async () => {
  const s = mem();
  age.declareTier("13-17", { storage: s, now: NOW, minorsEnabled: true });
  assert.equal(age.ageRestrictions({ storage: s, now: NOW, minorsEnabled: true }).canWrite, false);
  const c = await setup();
  assert.equal(await accept(c, await issue(c)), true);
  assert.equal(age.ageRestrictions({ storage: c.minorStore, now: NOW + 3000, minorsEnabled: true }).canWrite, true);
  assert.equal(age.accessState({ storage: c.minorStore, now: NOW + 91 * DAY, minorsEnabled: true }), "expirado");
});

test("A1.4: vínculo rejeita nonce, assinatura e routeId errados", async () => {
  const c = await setup();
  const link = await issue(c);
  assert.equal(await accept(c, { ...link, nonce: "00" }), false, "nonce");
  assert.equal(await accept(c, { ...link, sig: `${link.sig[0] === "A" ? "B" : "A"}${link.sig.slice(1)}` }), false, "assinatura");
  assert.equal(await accept(c, link, { minorRouteId: "vx_outro" }), false, "routeId do menor");
  assert.equal(await accept(c, { ...link, guardianRouteId: c.minor.routeId }), false, "responsável = menor");
});

test("A1.4/A1.5: expiresAt acima de 90 dias é rejeitado e o emitido nasce com 90", async () => {
  const c = await setup();
  const link = await issue(c);
  assert.equal(link.expiresAt - link.issuedAt, 90 * DAY);
  assert.equal(age.MAX_LINK_MS, 90 * DAY);
  assert.equal(await accept(c, { ...link, expiresAt: link.issuedAt + 91 * DAY }), false);
});

test("pedido vale 5 minutos: emitir e aceitar com pedido velho é recusado", async () => {
  const c = await setup();
  assert.equal(await issue(c, c.request, NOW + 5 * 60_000 + 1), null);
  const link = await issue(c);
  assert.equal(await accept(c, link, { now: NOW + 5 * 60_000 + 1 }), false);
});

test("A1.6: responsável não é o menor nem conta 13-17 neste aparelho", async () => {
  const c = await setup();
  assert.equal(await age.issueGuardianLink(c.request, { sign: c.minor.sign, guardianRouteId: c.minor.routeId, now: NOW + 1000, storage: c.guardianStore }), null);
  assert.equal(await age.issueGuardianLink(c.request, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now: NOW + 1000, storage: c.minorStore }), null);
});

test("A1.7: backup com adult legado não sobe a faixa de quem é 13-17", () => {
  const s = mem();
  age.declareTier("13-17", { storage: s, now: NOW, minorsEnabled: true });
  age.confirmAdult(NOW, s);
  assert.equal(age.readTier(s, true).tier, "13-17");
  const raw = JSON.parse(s.getItem(age.TIER_STORAGE_KEY));
  assert.equal(raw.tier, "13-17");
});

test("faixa por routeId: vínculo de outra conta não vale", async () => {
  const c = await setup();
  await accept(c, await issue(c));
  const ok = age.accessState({ storage: c.minorStore, now: NOW + 3000, minorsEnabled: true, routeId: c.minor.routeId });
  const outra = age.accessState({ storage: c.minorStore, now: NOW + 3000, minorsEnabled: true, routeId: "vx_outra" });
  assert.equal(ok, "vinculado");
  assert.notEqual(outra, "vinculado");
});

test("aviso de validade: nada acima de 14 dias, aviso a ≤14, urgente a ≤3", async () => {
  const c = await setup();
  await accept(c, await issue(c));
  const at = (days) => notice.linkExpiryNotice({ storage: c.minorStore, now: NOW + 1000 + 90 * DAY - days * DAY, minorsEnabled: true });
  assert.equal(at(30), null);
  assert.deepEqual(at(14), { daysLeft: 14, level: "aviso" });
  assert.equal(at(3).level, "urgente");
});

test("E3: desvincular apaga o vínculo local e não emite nada (sem rede, sem evento, sem aviso)", async () => {
  const c = await setup();
  await accept(c, await issue(c));
  const emitted = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...a) => { emitted.push(a); return Promise.reject(new Error("rede")); };
  const writes = [];
  const spy = { getItem: (k) => c.minorStore.getItem(k), setItem: (k, v) => { writes.push(k); c.minorStore.setItem(k, v); }, removeItem: (k) => c.minorStore.removeItem(k) };
  try {
    notice.leaveGuardianLink({ storage: spy, minorsEnabled: true });
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(emitted, []);
  assert.deepEqual([...new Set(writes)], [age.TIER_STORAGE_KEY]);
  const rec = age.readTier(c.minorStore, true);
  assert.equal(rec.link, null);
  assert.equal(age.accessState({ storage: c.minorStore, now: NOW + 3000, minorsEnabled: true }), "sem_responsavel");
});

test("routeId vazio com vínculo falha fechado; sem routeId informado não confere", async () => {
  const c = await setup();
  await accept(c, await issue(c));
  const st = (routeId) => age.accessState({ storage: c.minorStore, now: NOW + 3000, minorsEnabled: true, routeId });
  assert.equal(st(""), "sem_responsavel");
  assert.equal(st(undefined), "vinculado");
});
