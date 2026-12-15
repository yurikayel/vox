/**
 * RS-13 — A ata do cliente apura pelo núcleo `deliberation-tally.js`: prazo efetivo, desempate binário e
 * fechamento inválido. As regras vêm de `docs/specs/deliberacao-v0.md`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildAssemblyBundleFromPosts, tallyAssemblyClient } from "../client/js/assembly-minutes.js";

const T0 = Date.UTC(2026, 10, 15, 14, 0, 0);
const DUAS_HORAS = 7_200_000;

const convocacao = (extra = {}) => ({ id: "asm-1", communityId: "vila", title: "Assembleia", avisoKind: "convocacao", eventAt: T0, assemblyQuorumMin: 1, assemblyAgenda: "Quadra", ...extra });
const presenca = (pk) => ({ type: "aviso-resposta", avisoId: "asm-1", author: pk, choice: "vou", ts: T0 + 1, sig: `att_${pk}` });
const voto = (pk, choice, signedAt, sig = `v_${pk}_${signedAt}`) => ({ assemblyId: "asm-1", agendaId: "pauta-1", author: pk, voterPubkey: pk, choice, signedAt, sig });

test("ata: voto depois do fechamento não conta; no instante exato do fechamento conta", async () => {
  const bundle = buildAssemblyBundleFromPosts({ convocacao: convocacao({ assemblyClosesAt: T0 + 1000 }), responses: [presenca("a")], votes: [] });
  bundle.votes = [voto("a", "yes", T0 + 1000), voto("b", "no", T0 + 1001), voto("c", "no", T0 + 5000)];
  const t = await tallyAssemblyClient(bundle);
  assert.deepEqual(t.agenda[0].counts, { yes: 1, no: 0, abstain: 0, block: 0, total: 1 });
});

test("ata: sem assemblyClosesAt vale o fechamento efetivo (eventAt + 2 h), não prazo aberto", async () => {
  const votes = [voto("a", "yes", T0 + DUAS_HORAS), voto("b", "yes", T0 + DUAS_HORAS + 1)];
  const bundle = buildAssemblyBundleFromPosts({ convocacao: convocacao(), responses: [presenca("a")], votes });
  assert.equal(bundle.closedAt, T0 + DUAS_HORAS);
  const t = await tallyAssemblyClient({ ...bundle, votes: [...bundle.votes, voto("b", "yes", T0 + DUAS_HORAS + 1)] });
  assert.equal(t.agenda[0].counts.yes, 1);
});

test("ata: empate de signedAt do mesmo autor desempata por sig, não pela ordem do array", async () => {
  const base = buildAssemblyBundleFromPosts({ convocacao: convocacao(), responses: [presenca("a")], votes: [] });
  const v1 = voto("a", "yes", T0 + 10, "sig_1");
  const v2 = voto("a", "no", T0 + 10, "sig_2");
  const frente = await tallyAssemblyClient({ ...base, votes: [v1, v2] });
  const tras = await tallyAssemblyClient({ ...base, votes: [v2, v1] });
  assert.deepEqual(frente, tras);
  assert.equal(frente.agenda[0].counts.no, 1);
  assert.equal(frente.duplicateVotesRemoved, 1);
});

test("ata: a ordem é binária, não de localidade (maiúscula antes de minúscula)", async () => {
  const bundle = buildAssemblyBundleFromPosts({ convocacao: convocacao(), responses: [presenca("a"), presenca("Z")], votes: [] });
  const t = await tallyAssemblyClient(bundle);
  assert.deepEqual(t.attendance.map((e) => e.pubkey), ["Z", "a"]);
});

test("ata: fechamento sem valor utilizável (closedAt = 0) recusa a apuração", async () => {
  const bundle = buildAssemblyBundleFromPosts({ convocacao: convocacao(), responses: [presenca("a")], votes: [] });
  await assert.rejects(() => tallyAssemblyClient({ ...bundle, closedAt: 0, votes: [voto("a", "yes", 1)] }), RangeError);
});
