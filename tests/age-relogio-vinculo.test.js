/**
 * @file O vencimento do vínculo não depende só do relógio do aparelho (piloto 13+): a data assinada pelo responsável
 * e a última hora vista pela conta são o piso; relógio atrás desse piso deixa a conta só em leitura até ser acertado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const age = await import("../client/js/age-gate.js");
const { linkExpiryNotice } = await import("../client/js/age-link-notice.js");
const { renderMinorLinkHtml } = await import("../client/js/render/guardian-link.js");
const { canonicalString, withSigv } = await import("../client/js/sig-format.js");
const { bytesToB64Url, computeRouteId, verifyPayload } = await import("../client/js/signed-verify.js");

const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;
const ON = { minorsEnabled: true };
const mem = () => {
  const d = new Map();
  return { get length() { return d.size; }, key: (i) => [...d.keys()][i] ?? null, getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), d };
};
const LINK = { type: age.LINK_TYPE, minorRouteId: "vx_menor", guardianRouteId: "vx_resp", issuedAt: NOW, expiresAt: NOW + age.MAX_LINK_MS, nonce: "ab".repeat(16) };

/** Aparelho de adolescente com vínculo emitido em `NOW`. */
function linkedMinor(extra = {}) {
  const s = mem();
  s.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17", confirmedAt: NOW, request: null, link: LINK, revoked: false, ...extra }));
  return s;
}
const stateAt = (s, now) => age.accessState({ storage: s, now, ...ON });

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

test("relógio em ordem: dia 89 vale, dia 91 venceu", () => {
  const s = linkedMinor();
  assert.equal(stateAt(s, NOW + 89 * DAY), "vinculado");
  assert.equal(stateAt(s, NOW + 91 * DAY), "expirado");
});

test("atrasar o relógio depois de usar a Vox não devolve o vínculo: a conta fica só em leitura", () => {
  const s = linkedMinor();
  assert.equal(stateAt(s, NOW + 91 * DAY), "expirado");
  assert.equal(stateAt(s, NOW + 30 * DAY), "relogio_atrasado", "voltar para dentro do prazo não reabre a escrita");
  const r = age.ageRestrictions({ storage: s, now: NOW + 30 * DAY, ...ON });
  assert.deepEqual({ ...r }, { state: "relogio_atrasado", canWrite: false, pix: false, listing: false, strangerDm: false, discoverable: false, likeCounts: false, media: false });
  assert.equal(linkExpiryNotice({ storage: s, now: NOW + 30 * DAY, ...ON }), null);
});

test("atrasar o relógio com o vínculo ainda válido também não estica o prazo", () => {
  const s = linkedMinor();
  assert.equal(stateAt(s, NOW + 80 * DAY), "vinculado");
  assert.equal(stateAt(s, NOW + 10 * DAY), "relogio_atrasado");
  assert.equal(stateAt(s, NOW + 80 * DAY + 1000), "vinculado", "com o relógio acertado a conta volta");
});

test("a data assinada pelo responsável é piso mesmo em aparelho que nunca marcou a hora", () => {
  const s = linkedMinor();
  assert.equal(stateAt(s, NOW - DAY), "relogio_atrasado");
  assert.equal(s.getItem(age.TIER_STORAGE_KEY).includes("seenAt"), false, "relógio atrasado não grava marca");
});

test("pequenas correções do relógio (até a folga) não bloqueiam ninguém", () => {
  const s = linkedMinor();
  assert.equal(stateAt(s, NOW + 5 * DAY), "vinculado");
  assert.equal(stateAt(s, NOW + 5 * DAY - age.CLOCK_TOLERANCE_MS + 1000), "vinculado");
  assert.equal(stateAt(s, NOW + 5 * DAY - age.CLOCK_TOLERANCE_MS - 1000), "relogio_atrasado");
});

test("a marca é gravada no máximo uma vez por minuto e nunca anda para trás", () => {
  const s = linkedMinor();
  let writes = 0;
  const counting = { ...s, getItem: s.getItem, setItem: (k, v) => { writes += 1; s.setItem(k, v); } };
  stateAt(counting, NOW + DAY);
  stateAt(counting, NOW + DAY + 30_000);
  stateAt(counting, NOW + DAY - 60_000);
  assert.equal(writes, 1);
  assert.equal(JSON.parse(s.getItem(age.TIER_STORAGE_KEY)).seenAt, NOW + DAY);
  stateAt(counting, NOW + DAY + 61_000);
  assert.equal(writes, 2);
  assert.deepEqual(JSON.parse(s.getItem(age.TIER_STORAGE_KEY)).link, LINK, "a marca não mexe no vínculo");
});

test("armazenamento só de leitura ou cheio não derruba a conferência do acesso", () => {
  const raw = linkedMinor().getItem(age.TIER_STORAGE_KEY);
  assert.equal(stateAt({ getItem: () => raw }, NOW + DAY), "vinculado");
  assert.equal(stateAt({ getItem: () => raw, setItem: () => { throw new Error("cheio"); } }, NOW + DAY), "vinculado");
});

test("a marca é da conta: trocar de conta e voltar não apaga a última hora vista", () => {
  const s = linkedMinor();
  stateAt(s, NOW + 80 * DAY);
  age.swapAccountTier("vx_menor", "vx_outra", s, ON);
  age.swapAccountTier("vx_outra", "vx_menor", s, ON);
  assert.equal(stateAt(s, NOW + 10 * DAY), "relogio_atrasado");
});

test("renovar o vínculo refaz a marca a partir da data assinada (saída para quem teve o relógio adiantado)", async () => {
  const [minor, guardian] = [await account(), await account()];
  const s = mem();
  const gs = mem();
  age.declareTier("13-17", { storage: s, now: NOW, ...ON });
  age.declareTier("18+", { storage: gs, now: NOW });
  s.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ ...JSON.parse(s.getItem(age.TIER_STORAGE_KEY)), link: { ...LINK, minorRouteId: minor.routeId }, seenAt: NOW + 400 * DAY }));
  assert.equal(stateAt(s, NOW + DAY), "relogio_atrasado");
  const request = age.createGuardianRequest(minor.routeId, { storage: s, now: NOW + DAY, ...ON });
  const link = await age.issueGuardianLink(request, { sign: guardian.sign, guardianRouteId: guardian.routeId, now: NOW + DAY, storage: gs });
  assert.equal(await age.acceptGuardianLink(link, { verify: verifyPayload, minorRouteId: minor.routeId, now: NOW + DAY + 1000, storage: s, ...ON }), true);
  assert.equal(stateAt(s, NOW + DAY + 2000), "vinculado");
  assert.equal(stateAt(s, NOW + DAY + 91 * DAY), "expirado");
});

test("vínculo com data de emissão no futuro do aparelho é recusado no aceite", async () => {
  const [minor, guardian] = [await account(), await account()];
  const s = mem();
  const gs = mem();
  age.declareTier("13-17", { storage: s, now: NOW, ...ON });
  age.declareTier("18+", { storage: gs, now: NOW });
  const request = age.createGuardianRequest(minor.routeId, { storage: s, now: NOW, ...ON });
  const future = await guardian.sign({ type: age.LINK_TYPE, version: 1, minorRouteId: minor.routeId, guardianRouteId: guardian.routeId, issuedAt: NOW + 30 * DAY, expiresAt: NOW + 120 * DAY, nonce: request.nonce, consent: age.CONSENT_VERSION });
  assert.equal(await age.acceptGuardianLink(future, { verify: verifyPayload, minorRouteId: minor.routeId, now: NOW + 1000, storage: s, ...ON }), false);
  assert.equal(stateAt(s, NOW + 2000), "pendente");
});

test("a tela do adolescente explica o relógio atrasado sem culpar e mantém a ajuda", () => {
  const html = renderMinorLinkHtml({ state: "relogio_atrasado", now: NOW });
  assert.match(html, /data ou a hora deste aparelho/i);
  assert.match(html, /você pode ler/i);
  assert.match(html, /href="#\/ajuda-urgente"/);
});

test("regressão: conta adulta e faixa desligada não ganham marca nem gravação nova", () => {
  const adult = mem();
  age.declareTier("18+", { storage: adult, now: NOW });
  const before = JSON.stringify([...adult.d]);
  assert.equal(age.accessState({ storage: adult, now: NOW - 400 * DAY, minorsEnabled: false }), "adulto");
  assert.equal(age.accessState({ storage: adult, now: NOW + 400 * DAY, minorsEnabled: true }), "adulto");
  assert.equal(JSON.stringify([...adult.d]), before);
  const minor = linkedMinor();
  const raw = minor.getItem(age.TIER_STORAGE_KEY);
  assert.equal(age.accessState({ storage: minor, now: NOW + DAY, minorsEnabled: false }), "bloqueado");
  assert.equal(minor.getItem(age.TIER_STORAGE_KEY), raw);
  assert.equal(age.accessState({ storage: mem(), now: NOW, minorsEnabled: false }), "adulto", "sem registro e faixa desligada vale o piloto 18+");
});
