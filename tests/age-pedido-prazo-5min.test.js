/**
 * @file O pedido de vínculo vale 5 minutos, em um só lugar (piloto 13+): aprovar e aceitar conferem o mesmo prazo de
 * `age-gate.js`, no fluxo presencial e no de código de texto. Não existe um segundo prazo, mais longo, em outro módulo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const age = await import("../client/js/age-gate.js");
const g = await import("../client/js/age-guardian.js");
const flow = await import("../client/js/app/guardian-link-flow.js");
const { encodeCode } = await import("../client/js/age-link-code.js");
const { canonicalString, withSigv } = await import("../client/js/sig-format.js");
const { bytesToB64Url, computeRouteId, verifyPayload } = await import("../client/js/signed-verify.js");

const NOW = 1_800_000_000_000;
const FIVE_MIN = 5 * 60 * 1000;
const ON = { minorsEnabled: true };
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), d };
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
  const [minorStore, guardianStore] = [mem(), mem()];
  age.declareTier("13-17", { storage: minorStore, now: NOW, ...ON });
  age.declareTier("18+", { storage: guardianStore, now: NOW });
  const [minor, guardian] = [await account(), await account()];
  const request = age.createGuardianRequest(minor.routeId, { storage: minorStore, now: NOW, ...ON });
  return { minorStore, guardianStore, minor, guardian, request };
}
const approveText = (c, now) => g.approveRequest(JSON.stringify(c.request), { consent: true, sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now, storage: c.guardianStore });
const accept = (c, link, now) => age.acceptGuardianLink(link, { verify: verifyPayload, minorRouteId: c.minor.routeId, now, storage: c.minorStore, ...ON });

test("o prazo do pedido é um só: 5 minutos, e o módulo do código de texto não tem prazo próprio", () => {
  assert.equal(age.REQUEST_TTL_MS, FIVE_MIN);
  assert.equal("REQUEST_TTL_MS" in g, false, "sem segunda constante de prazo");
});

test("responsável (código de texto): aprova até 5 minutos, recusa depois e recusa pedido com data no futuro", async () => {
  const c = await setup();
  assert.equal(await approveText(c, NOW + FIVE_MIN + 1000), null, "6º minuto: recusado");
  assert.equal(await approveText(c, NOW + 7 * 24 * 3600 * 1000 - 1), null, "dias depois: recusado");
  assert.equal(await approveText(c, NOW - 1000), null, "pedido datado no futuro: recusado");
  assert.equal(g.listWards(c.guardian.routeId, c.guardianStore).length, 0, "pedido recusado não entra na lista");
  assert.ok(await approveText(c, NOW + FIVE_MIN), "no limite dos 5 minutos: aprovado");
});

test("responsável (presencial): a leitura do pedido recusa depois de 5 minutos", async () => {
  const c = await setup();
  const code = encodeCode(c.request);
  assert.equal(flow.readRequestCode(code, NOW + FIVE_MIN)?.nonce, c.request.nonce);
  assert.equal(flow.readRequestCode(code, NOW + FIVE_MIN + 1000), null);
  assert.equal(flow.readRequestCode(code, NOW - 1000), null);
});

test("adolescente: o aceite expira em 5 minutos mesmo com vínculo assinado dentro do prazo", async () => {
  const c = await setup();
  const link = await age.issueGuardianLink(c.request, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now: NOW + 60_000, storage: c.guardianStore });
  assert.ok(link, "assinado no 1º minuto");
  assert.equal(await accept(c, link, NOW + FIVE_MIN + 1000), false, "resposta que chega no 6º minuto não vale");
  assert.equal(age.accessState({ storage: c.minorStore, now: NOW + FIVE_MIN + 1000, ...ON }), "pendente");
  assert.equal(await accept(c, link, NOW + FIVE_MIN), true, "dentro dos 5 minutos vale");
});

test("uso único: depois do aceite o mesmo vínculo não entra de novo, e pedido novo troca o código", async () => {
  const c = await setup();
  const link = await age.issueGuardianLink(c.request, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now: NOW, storage: c.guardianStore });
  assert.equal(await accept(c, link, NOW + 1000), true);
  assert.equal(await accept(c, link, NOW + 2000), false, "o pedido foi consumido no aceite");
  const again = age.createGuardianRequest(c.minor.routeId, { storage: c.minorStore, now: NOW + 3000, ...ON });
  assert.notEqual(again.nonce, c.request.nonce);
  assert.equal(await accept(c, link, NOW + 4000), false, "vínculo do pedido antigo não serve para o novo");
});
