/**
 * @file As listas do responsável (vinculados e vínculos emitidos) são de cada conta, não do aparelho (piloto 13+):
 * outra conta do mesmo aparelho não lê, não altera e não encerra; a lista antiga, que era do aparelho, migra só para
 * quem assinou cada vínculo; apagar a conta apaga a lista dela.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as age from "../client/js/age-gate.js";
import * as g from "../client/js/age-guardian.js";
import * as lists from "../client/js/age-guardian-store.js";
import * as flow from "../client/js/app/guardian-link-flow.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import * as localAccount from "../client/js/identity/local-account.js";

const NOW = 1_800_000_000_000;
const NONCE = "ab".repeat(16);
const mem = () => {
  const d = new Map();
  return { get length() { return d.size; }, key: (i) => [...d.keys()][i] ?? null, getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), d };
};
/** Assinatura de mentira: a lista não confere assinatura, só guarda o vínculo. */
const signAs = (routeId) => async (p) => ({ ...p, author: routeId, sigv: 2, sig: "x" });
const request = (minorRouteId, createdAt = NOW) => JSON.stringify({ type: "guardian_age_request", minorRouteId, nonce: NONCE, createdAt });
const ward = (guardianRouteId, minorRouteId) => ({ minorRouteId, issuedAt: NOW, expiresAt: NOW + 1000, nonce: NONCE, link: { type: age.LINK_TYPE, minorRouteId, guardianRouteId, nonce: NONCE } });

/** Aparelho com adulto declarado e um vínculo aprovado pela conta `vx_a`. */
async function approvedByA() {
  const s = mem();
  age.declareTier("18+", { storage: s, now: NOW });
  const code = await g.approveRequest(request("vx_filho"), { consent: true, sign: signAs("vx_a"), guardianRouteId: "vx_a", now: NOW, storage: s });
  assert.ok(code, "a conta vx_a aprova o pedido");
  return s;
}

beforeEach(() => {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
});

test("vinculados: a lista é da conta que aprovou; outra conta do aparelho vê lista vazia", async () => {
  const s = await approvedByA();
  assert.deepEqual(g.listWards("vx_a", s).map((w) => w.minorRouteId), ["vx_filho"]);
  assert.deepEqual(g.listWards("vx_b", s), []);
  assert.equal(s.getItem(lists.WARDS_STORAGE_KEY), null, "nada fica na chave do aparelho");
  assert.ok(s.getItem(`${lists.WARDS_STORAGE_KEY}:vx_a`));
});

test("vinculados: outra conta não encerra nem apaga o vínculo emitido pela primeira", async () => {
  const s = await approvedByA();
  assert.equal(await g.revokeWard("vx_filho", { sign: signAs("vx_b"), guardianRouteId: "vx_b", storage: s }), null);
  assert.equal(g.listWards("vx_a", s).length, 1, "a lista da vx_a fica intacta");
  const notice = JSON.parse(await g.revokeWard("vx_filho", { sign: signAs("vx_a"), guardianRouteId: "vx_a", storage: s }));
  assert.equal(notice.type, age.REVOKE_TYPE);
  assert.equal(g.listWards("vx_a", s).length, 0);
});

test("sem conta ativa nada é lido nem gravado (falha fechada)", async () => {
  const s = await approvedByA();
  for (const id of ["", undefined, null]) assert.deepEqual(g.listWards(id, s), []);
  assert.equal(await g.approveRequest(request("vx_outro"), { consent: true, sign: signAs(""), guardianRouteId: "", now: NOW, storage: s }), null);
  assert.equal(lists.writeAccountList(lists.WARDS_STORAGE_KEY, "", [ward("vx_a", "vx_x")], s), false);
  assert.deepEqual([...s.d.keys()].filter((k) => k.startsWith(lists.WARDS_STORAGE_KEY)), [`${lists.WARDS_STORAGE_KEY}:vx_a`]);
});

test("migração: cada vinculado da lista antiga vai para quem assinou o vínculo; item sem dono é descartado", () => {
  const s = mem();
  const semDono = { minorRouteId: "vx_orfao", link: { minorRouteId: "vx_orfao", nonce: NONCE } };
  const trocado = { minorRouteId: "vx_x", link: { minorRouteId: "vx_y", guardianRouteId: "vx_a", nonce: NONCE } };
  s.setItem(lists.WARDS_STORAGE_KEY, JSON.stringify([ward("vx_a", "vx_filho1"), ward("vx_b", "vx_filho2"), semDono, trocado, "lixo", null]));
  assert.deepEqual(g.listWards("vx_b", s).map((w) => w.minorRouteId), ["vx_filho2"]);
  assert.deepEqual(g.listWards("vx_a", s).map((w) => w.minorRouteId), ["vx_filho1"]);
  assert.deepEqual(g.listWards("vx_c", s), [], "conta que não assinou nada não herda a lista do aparelho");
  assert.equal(s.getItem(lists.WARDS_STORAGE_KEY), null, "a chave antiga some");
  assert.equal(JSON.stringify([...s.d.values()]).includes("vx_orfao"), false);
});

test("migração: o que a conta já tem na lista nova vence o item antigo do mesmo adolescente; lista antiga ilegível só é apagada", () => {
  const s = mem();
  const novo = { ...ward("vx_a", "vx_filho"), expiresAt: NOW + 9999 };
  s.setItem(`${lists.WARDS_STORAGE_KEY}:vx_a`, JSON.stringify([novo]));
  s.setItem(lists.WARDS_STORAGE_KEY, JSON.stringify([ward("vx_a", "vx_filho")]));
  assert.deepEqual(g.listWards("vx_a", s).map((w) => w.expiresAt), [NOW + 9999]);
  s.setItem(lists.WARDS_STORAGE_KEY, "{quebrado");
  assert.equal(g.listWards("vx_a", s).length, 1);
  assert.equal(s.getItem(lists.WARDS_STORAGE_KEY), null);
});

test("emitidos (fluxo presencial): a lista é da conta que aprovou e guarda quem emitiu", async () => {
  const guardian = (await localAccount.ensureLocalAccount()).routeId;
  age.declareTier("18+", { now: Date.now() });
  const frames = await flow.approveRequest({ type: "guardian_age_request", minorRouteId: "vx_filho", nonce: NONCE, createdAt: Date.now() }, { guardianRouteId: guardian });
  assert.ok(frames?.length, "o responsável aprova");
  assert.deepEqual(flow.listIssued(guardian).map((l) => [l.minorRouteId, l.guardianRouteId]), [["vx_filho", guardian]]);
  assert.deepEqual(flow.listIssued("vx_outra_conta"), []);
  assert.equal(localStorage.getItem(flow.ISSUED_KEY), null, "nada fica na chave do aparelho");
  assert.equal(await flow.revokeIssued("vx_filho", { guardianRouteId: "vx_outra_conta" }), null, "outra conta não encerra");
  assert.equal(flow.listIssued(guardian).length, 1);
  assert.ok((await flow.revokeIssued("vx_filho", { guardianRouteId: guardian }))?.length);
  assert.equal(flow.listIssued(guardian).length, 0);
});

test("emitidos: a lista antiga do aparelho não guarda dono e é descartada, nunca atribuída à conta ativa", () => {
  const s = mem();
  s.setItem(flow.ISSUED_KEY, JSON.stringify([{ minorRouteId: "vx_filho", nonce: NONCE, expiresAt: NOW + 1000 }]));
  assert.deepEqual(flow.listIssued("vx_a", s), []);
  assert.equal(s.getItem(flow.ISSUED_KEY), null);
  assert.equal(s.d.size, 0);
});

test("emitidos: o teto de 5 vínculos é por conta", () => {
  const s = mem();
  const five = [1, 2, 3, 4, 5].map((i) => ({ minorRouteId: `vx_f${i}`, nonce: NONCE, expiresAt: NOW, guardianRouteId: "vx_a" }));
  assert.equal(lists.writeAccountList(flow.ISSUED_KEY, "vx_a", five, s), true);
  assert.equal(flow.listIssued("vx_a", s).length, 5);
  assert.equal(flow.listIssued("vx_b", s).length, 0, "a conta vx_b começa do zero");
});

test("tirar uma conta do aparelho apaga as listas dela e só as dela; apagar tudo apaga todas e as antigas", () => {
  const s = mem();
  for (const id of ["vx_a", "vx_b"]) {
    lists.writeAccountList(lists.WARDS_STORAGE_KEY, id, [ward(id, "vx_filho")], s);
    lists.writeAccountList(lists.ISSUED_STORAGE_KEY, id, [{ minorRouteId: "vx_filho", nonce: NONCE, guardianRouteId: id }], s);
  }
  age.dropAccountTier("vx_a", s);
  assert.deepEqual(g.listWards("vx_a", s), []);
  assert.deepEqual(flow.listIssued("vx_a", s), []);
  assert.equal(g.listWards("vx_b", s).length, 1);
  assert.equal(flow.listIssued("vx_b", s).length, 1);
  s.setItem(lists.WARDS_STORAGE_KEY, JSON.stringify([ward("vx_z", "vx_filho")]));
  s.setItem(lists.ISSUED_STORAGE_KEY, "[]");
  age.dropAllTiers(s);
  assert.deepEqual([...s.d.keys()].filter((k) => k.startsWith("vx") || k.includes("guardian")), []);
});

test("regressão (faixa desligada): apagar a faixa de um aparelho só de adulto segue apagando o que apagava", () => {
  const s = mem();
  age.declareTier("18+", { storage: s, now: NOW });
  s.setItem(`${age.TIER_STORAGE_KEY}:vx_velha`, "{}");
  s.setItem("vox-outra-coisa", "fica");
  age.dropAllTiers(s);
  assert.deepEqual([...s.d.keys()], ["vox-outra-coisa"]);
});
