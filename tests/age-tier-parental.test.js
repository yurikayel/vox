import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const age = await import("../client/js/age-gate.js");
const { canonicalString, withSigv } = await import("../client/js/sig-format.js");
const { bytesToB64Url, computeRouteId, verifyPayload } = await import("../client/js/signed-verify.js");
const { buildPixPayload } = await import("../client/js/brcode.js");

const NOW = 1_800_000_000_000;
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), d };
};

/** Conta de teste com chave P-256 real; `sign` espelha `signPayload` (author, sigv 2, pubKey, sig). */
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

/** Aparelho do menor já declarado 13-17 com pedido ativo e aparelho do responsável 18+. */
async function setup() {
  const minorStore = mem();
  const guardianStore = mem();
  age.declareTier("13-17", { storage: minorStore, now: NOW, minorsEnabled: true });
  age.declareTier("18+", { storage: guardianStore, now: NOW });
  const [minor, guardian] = [await makeAccount(), await makeAccount()];
  const request = age.createGuardianRequest(minor.routeId, { storage: minorStore, now: NOW, minorsEnabled: true, random: (n) => new Uint8Array(n).fill(7) });
  return { minorStore, guardianStore, minor, guardian, request };
}

const issue = (c, req = c.request) => age.issueGuardianLink(req, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, now: NOW, storage: c.guardianStore });
const accept = (c, link, over = {}) => age.acceptGuardianLink(link, { verify: verifyPayload, minorRouteId: c.minor.routeId, now: NOW + 1000, storage: c.minorStore, minorsEnabled: true, ...over });
const state = (store, now = NOW + 1000) => age.accessState({ storage: store, now, minorsEnabled: true });

test("T-AGE-01: faixa ausente, corrompida ou desconhecida falha fechada; v1 legado vale 18+", () => {
  for (const raw of ["{", '{"v":2,"tier":"12"}', '{"v":2,"tier":"16-17"}', "true"]) {
    const s = mem();
    s.setItem(age.TIER_STORAGE_KEY, raw);
    assert.equal(age.readTier(s, true), null, raw);
    assert.equal(state(s), "bloqueado", raw);
  }
  assert.equal(age.readTier(mem(), true), null);
  const legacy = mem();
  age.confirmAdult(NOW, legacy);
  assert.equal(age.readTier(legacy, true).tier, "18+");
});

test("T-AGE-02: com menores desligados (padrão) 13-17 é recusado e o G1 não muda", () => {
  assert.equal(age.MINORS_ENABLED, false);
  const s = mem();
  assert.equal(age.declareTier("13-17", { storage: s }), false);
  assert.equal(age.declareTier("12", { storage: s, minorsEnabled: true }), false);
  assert.equal(s.getItem(age.TIER_STORAGE_KEY), null);
  assert.equal(age.isAllowed("pix", { storage: s }), true, "sem registro e sem menores: sem restrição, como no G1");
  s.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17" }));
  assert.equal(age.isAllowed("pix", { storage: s }), false, "registro de menor com a chave desligada bloqueia");
  assert.equal(age.hasDeclaredAge(s), false);
});

test("declarar 18+ grava o registro antigo; 13-17 nunca marca adult", () => {
  const a = mem();
  age.declareTier("18+", { storage: a, now: NOW });
  assert.equal(age.hasConfirmedAdult(a), true);
  const m = mem();
  age.declareTier("13-17", { storage: m, now: NOW, minorsEnabled: true });
  assert.equal(age.hasConfirmedAdult(m), false);
  assert.deepEqual(JSON.parse(m.getItem(age.TIER_STORAGE_KEY)), { v: 2, tier: "13-17", confirmedAt: NOW, request: null, link: null, revoked: false });
});

test("menor sem responsável só lê: escrita, Pix, Feira e DM de estranho bloqueados", () => {
  const s = mem();
  age.declareTier("13-17", { storage: s, now: NOW, minorsEnabled: true });
  const r = age.ageRestrictions({ storage: s, minorsEnabled: true, now: NOW });
  assert.deepEqual(r, { state: "sem_responsavel", canWrite: false, pix: false, listing: false, strangerDm: false, discoverable: false, likeCounts: false, media: false });
  age.createGuardianRequest("vx_menor", { storage: s, now: NOW, minorsEnabled: true });
  assert.equal(state(s), "pendente");
  assert.equal(age.createGuardianRequest("vx_menor", { storage: mem(), minorsEnabled: true }), null);
});

test("vínculo válido libera escrita mas mantém Pix, Feira e DM de estranho bloqueados", async () => {
  const c = await setup();
  assert.equal(await accept(c, await issue(c)), true);
  const r = age.ageRestrictions({ storage: c.minorStore, minorsEnabled: true, now: NOW + 1000 });
  assert.deepEqual(r, { state: "vinculado", canWrite: true, pix: false, listing: false, strangerDm: false, discoverable: false, likeCounts: false, media: false });
});

test("T-AGE-08: vínculo adulterado, de outra conta, auto-aval, nonce errado ou vencido não vale", async () => {
  const c = await setup();
  const link = await issue(c);
  const wrong = { ...link, expiresAt: link.expiresAt + 1 };
  assert.equal(await accept(c, wrong), false, "adulterado");
  assert.equal(await accept(c, link, { minorRouteId: "vx_outra" }), false, "outra conta");
  assert.equal(await accept(c, link, { now: link.expiresAt + 1 }), false, "vencido");
  assert.equal(await accept(c, { ...link, nonce: "00" }), false, "nonce");
  const self = await age.issueGuardianLink(c.request, { sign: c.minor.sign, guardianRouteId: c.minor.routeId, now: NOW, storage: c.minorStore });
  assert.equal(self, null, "menor não aprova a si mesmo");
  assert.equal(state(c.minorStore), "pendente", "nada disso destravou");
});

test("responsável que declarou 13-17 não aprova; pedido inválido não gera vínculo", async () => {
  const c = await setup();
  assert.equal(await age.issueGuardianLink(c.request, { sign: c.guardian.sign, guardianRouteId: c.guardian.routeId, storage: c.minorStore }), null);
  assert.equal(await age.issueGuardianLink({ minorRouteId: "", nonce: "x" }, { sign: c.guardian.sign, guardianRouteId: "g", storage: c.guardianStore }), null);
});

test("T-AGE-09: aviso do responsável revoga; de outra chave ou de outro vínculo não; desvincular volta a sem_responsavel", async () => {
  const c = await setup();
  const link = await issue(c);
  await accept(c, link);
  const stranger = await makeAccount();
  const fake = await age.issueGuardianRevoke({ ...link, guardianRouteId: stranger.routeId }, stranger.sign);
  assert.equal(await age.applyGuardianRevoke(fake, { verify: verifyPayload, storage: c.minorStore, minorsEnabled: true }), false);
  const other = await age.issueGuardianRevoke({ ...link, nonce: "zz" }, c.guardian.sign);
  assert.equal(await age.applyGuardianRevoke(other, { verify: verifyPayload, storage: c.minorStore, minorsEnabled: true }), false);
  assert.equal(state(c.minorStore), "vinculado");
  const notice = await age.issueGuardianRevoke(link, c.guardian.sign);
  assert.equal(await age.applyGuardianRevoke(notice, { verify: verifyPayload, storage: c.minorStore, minorsEnabled: true }), true);
  assert.equal(state(c.minorStore), "revogado");
  assert.equal(age.ageRestrictions({ storage: c.minorStore, minorsEnabled: true }).canWrite, false);
});

test("vínculo vence e o menor pode desvincular", async () => {
  const c = await setup();
  const link = await issue(c);
  await accept(c, link);
  assert.equal(state(c.minorStore, link.expiresAt + 1), "expirado");
  age.unlinkGuardian(c.minorStore, true);
  assert.equal(state(c.minorStore), "sem_responsavel");
});

test("a faixa e o vínculo não entram em cartão, post nem DM: guardados só no armazenamento local", async () => {
  const c = await setup();
  await accept(c, await issue(c));
  const keys = [...c.minorStore.d.keys()];
  assert.deepEqual(keys, [age.TIER_STORAGE_KEY]);
  assert.equal(JSON.parse(c.minorStore.getItem(age.TIER_STORAGE_KEY)).confirmedAt, NOW);
});

test("pacto com menores ligados traz a escolha 18+/13-17; desligado, só a caixa de 18+", () => {
  const on = age.renderAdultCheckHtml(true);
  assert.ok(on.includes(`id="${age.AGE_CHECKBOX_ID}"`) && on.includes(`id="${age.AGE_MINOR_ID}"`));
  const off = age.renderAdultCheckHtml(false);
  assert.ok(off.includes('type="checkbox"') && !off.includes(age.AGE_MINOR_ID));
  const els = { [age.AGE_CHECKBOX_ID]: { checked: false }, [age.AGE_MINOR_ID]: { checked: false } };
  const doc = { getElementById: (id) => els[id] };
  assert.equal(age.selectedTier(doc), null);
  els[age.AGE_MINOR_ID].checked = true;
  assert.equal(age.selectedTier(doc), "13-17");
  els[age.AGE_MINOR_ID].checked = false;
  els[age.AGE_CHECKBOX_ID].checked = true;
  assert.equal(age.selectedTier(doc), "18+");
});

test("Pix recusa gerar BR Code para menor; adulto segue gerando", () => {
  const prev = globalThis.localStorage;
  const store = mem();
  globalThis.localStorage = store;
  try {
    store.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17" }));
    assert.throws(() => buildPixPayload({ key: "a@b.com" }), /indisponível/);
    store.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+" }));
    assert.match(buildPixPayload({ key: "a@b.com" }), /^000201/);
  } finally {
    globalThis.localStorage = prev;
  }
});
