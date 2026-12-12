/**
 * RS-13 — Casos extras de `computeTally` sobre o núcleo: voto anterior à abertura, quórum só de abstenções e estado
 * declarado na proposta. A tabela completa da spec fica em `governanca-invariantes.test.js`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { computeTally } from "../client/js/governance.js";

const proposta = (extra = {}) => ({ id: "P", createdAt: 1000, closesAt: 2000, minQuorum: 1, state: "open", ...extra });
const MEMBROS = ["A", "B", "C"].map((author) => ({ author, ts: 500 }));
const voto = (author, choice, ts, id) => ({ id, proposalId: "P", author, choice, ts });
const apurar = (votes, extra = {}) => computeTally({ proposal: proposta(extra.proposal), votes, memberships: MEMBROS, now: extra.now ?? 3000 });
const resumo = (t) => ({ yes: t.yes, no: t.no, abstain: t.abstain, state: t.state });

test("voto com ts anterior à abertura não conta e não apaga o voto válido do mesmo autor", () => {
  const t = apurar([voto("A", "yes", 1500, "v1"), voto("A", "no", 999, "v2")]);
  assert.deepEqual(resumo(t), { yes: 1, no: 0, abstain: 0, state: "merged" });
  assert.equal(t.votesDetail.length, 1);
  assert.equal(t.votesDetail[0].eligible, true);
});

test("voto só anterior à abertura aparece como excluído, com o motivo", () => {
  const t = apurar([voto("A", "yes", 999, "v1")]);
  assert.deepEqual(resumo(t), { yes: 0, no: 0, abstain: 0, state: "expired" });
  assert.match(t.votesDetail[0].reason, /abertura/);
});

test("só abstenções batem o quórum de contagem mas não o piso de votos decisivos", () => {
  for (const [minQuorum, autores] of [[3, ["A", "B", "C"]], [1, ["A"]]]) {
    const t = apurar(autores.map((a, i) => voto(a, "abstain", 1500, `v${i}`)), { proposal: { minQuorum } });
    assert.deepEqual(resumo(t), { yes: 0, no: 0, abstain: autores.length, state: "expired" });
  }
});

test("o estado declarado na proposta não vale; a apuração decide", () => {
  assert.equal(apurar([], { proposal: { state: "merged" } }).state, "expired");
  assert.equal(apurar([voto("A", "no", 1500, "v1")], { proposal: { state: "merged" } }).state, "rejected");
  assert.equal(apurar([voto("A", "yes", 1500, "v1")], { proposal: { state: "rejected" } }).state, "merged");
  assert.equal(apurar([voto("A", "yes", 1500, "v1")], { proposal: { state: "expired" }, now: 1500 }).state, "open");
});

test("adesão corrompida (ts NaN ou ausente) não anula adesão válida do mesmo membro e joinedAt é aceito", () => {
  const memberships = [
    { author: "A", ts: 500 },
    { author: "A", ts: "lixo" },
    { author: "A" },
    { author: "B", joinedAt: 600 },
  ];
  const r = computeTally({
    proposal: proposta(),
    votes: [voto("A", "yes", 1500, "v1"), voto("B", "yes", 1600, "v2")],
    memberships,
    now: 3000,
  });
  assert.deepEqual(resumo(r), { yes: 2, no: 0, abstain: 0, state: "merged" });
});

test("closesAt booleano é inválido e voto sem ts não é coagido para 0", () => {
  const rBool = computeTally({ proposal: proposta({ createdAt: 0, closesAt: true }), votes: [], memberships: [], now: 3000 });
  assert.equal(rBool.state, "invalid");
  const rNoTs = computeTally({
    proposal: proposta({ createdAt: 0, closesAt: 2000 }),
    votes: [{ id: "v1", proposalId: "P", author: "A", choice: "yes" }],
    memberships: [{ author: "A", ts: 0 }],
    now: 3000,
  });
  assert.equal(rNoTs.yes, 0);
  assert.equal(computeTally({ proposal: null }).isPassed, false);
});
