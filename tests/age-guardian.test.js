import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const age = await import("../client/js/age-gate.js");
const g = await import("../client/js/age-guardian.js");
const { canonicalString, withSigv } = await import("../client/js/sig-format.js");
const { bytesToB64Url, computeRouteId, verifyPayload } = await import("../client/js/signed-verify.js");

const NOW = 1_800_000_000_000;
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), d };
};

async function account() {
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
  const [minor, guardian] = [await account(), await account()];
  const request = age.createGuardianRequest(minor.routeId, { storage: minorStore, now: NOW, minorsEnabled: true });
  return { minorStore, guardianStore, minor, guardian, request, text: JSON.stringify(request) };
}
const approve = (c, over = {}) => g.approveRequest(c.text, { consent: true, sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now: NOW, storage: c.guardianStore, ...over });
const accept = (c, text) => g.acceptCode(text, { verify: verifyPayload, minorRouteId: c.minor.routeId, now: NOW + 1000, storage: c.minorStore, minorsEnabled: true });

test("fluxo completo: pedido, aprovação com consentimento, vínculo e revogação", async () => {
  const c = await setup();
  assert.equal(age.accessState({ storage: c.minorStore, minorsEnabled: true, now: NOW }), "pendente");
  const code = await approve(c);
  assert.equal(JSON.parse(code).consent, age.CONSENT_VERSION, "o consentimento vai assinado no vínculo");
  assert.equal(await accept(c, code), "vinculado");
  assert.equal(age.accessState({ storage: c.minorStore, minorsEnabled: true, now: NOW + 1000 }), "vinculado");
  assert.equal(g.listWards(c.guardian.routeId, c.guardianStore).length, 1);
  const notice = await g.revokeWard(c.minor.routeId, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, storage: c.guardianStore });
  assert.equal(await accept(c, notice), "revogado");
  assert.equal(g.listWards(c.guardian.routeId, c.guardianStore).length, 0);
  assert.equal(age.ageRestrictions({ storage: c.minorStore, minorsEnabled: true, now: NOW + 2000 }).canWrite, false);
});

test("sem consentimento marcado, pedido velho, malformado ou de conta sem vx_ não é aprovado", async () => {
  const c = await setup();
  assert.equal(await approve(c, { consent: false }), null);
  assert.equal(await approve(c, { now: NOW + age.REQUEST_TTL_MS + 1 }), null);
  const bad = { ...c.request, nonce: "xyz" };
  assert.equal(await g.approveRequest(JSON.stringify(bad), { consent: true, sign: c.guardian.sign, guardianRouteId: "g", now: NOW, storage: c.guardianStore }), null);
  assert.equal(await g.approveRequest("{", { consent: true, sign: c.guardian.sign, guardianRouteId: "g", now: NOW, storage: c.guardianStore }), null);
  assert.equal(await g.approveRequest("x".repeat(g.MAX_CODE_LENGTH + 1), { consent: true, sign: c.guardian.sign, guardianRouteId: "g", now: NOW, storage: c.guardianStore }), null);
  assert.equal(g.listWards(c.guardian.routeId, c.guardianStore).length, 0);
});

test("menor não aprova o próprio pedido (aparelho 13-17 não é responsável)", async () => {
  const c = await setup();
  assert.equal(await approve(c, { storage: c.minorStore }), null);
});

test("vínculo sem a versão do consentimento ou com validade acima de 90 dias não vale", async () => {
  const c = await setup();
  const link = JSON.parse(await approve(c));
  const sign = c.guardian.sign;
  const old = await sign({ ...link, consent: 0, author: undefined, sig: undefined, pubKey: undefined, sigv: undefined });
  assert.equal(await accept(c, JSON.stringify(old)), null, "consentimento de outra versão");
  const long = await sign({ ...link, expiresAt: link.issuedAt + age.MAX_LINK_MS + 1, author: undefined, sig: undefined, pubKey: undefined, sigv: undefined });
  assert.equal(await accept(c, JSON.stringify(long)), null, "validade acima do teto");
  assert.equal(await accept(c, "lixo"), null);
  assert.equal(age.MAX_LINK_MS, 90 * 24 * 3600 * 1000);
});

test("telas: o painel mostra o consentimento em destaque e escapa ids; o aviso do menor diz o que o responsável não lê", () => {
  const html = g.renderGuardianPanelHtml({ wards: [{ minorRouteId: 'vx_"><b>x', expiresAt: NOW + 5 * 86400000 }], now: NOW });
  assert.ok(html.includes("<strong>") && html.includes("não leio as mensagens"));
  assert.ok(!html.includes('"><b>'), "id escapado");
  assert.ok(html.includes("vence em 5 dias"));
  const minor = g.renderMinorStatusHtml({ expiresAt: NOW + 86400000, now: NOW });
  assert.ok(minor.includes("não lê suas mensagens") && minor.includes("Desvincular"));
  assert.equal(g.daysLeft(NOW - 1, NOW), 0);
});
