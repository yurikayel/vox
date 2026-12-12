/**
 * RS-13 — A ata do cliente apura pelo núcleo `deliberation-tally.js`: prazo efetivo, desempate binário e
 * fechamento inválido. As regras vêm de `docs/specs/deliberacao-v0.md`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildAssemblyBundleFromPosts, tallyAssemblyClient } from "../client/js/assembly-minutes.js";
import { tallyAssembly } from "../scripts/assembly-minutes.mjs";

const T0 = Date.UTC(2026, 10, 15, 14, 0, 0);
const DUAS_HORAS = 7_200_000;

const convocacao = (extra = {}) => ({ id: "asm-1", communityId: "vila", title: "Assembleia", avisoKind: "convocacao", eventAt: T0, assemblyQuorumMin: 1, assemblyAgenda: "Quadra", ...extra });
const presenca = (pk) => ({ type: "aviso-resposta", avisoId: "asm-1", author: pk, choice: "vou", ts: T0 + 1, sig: `att_${pk}` });
const voto = (pk, choice, signedAt, sig = `v_${pk}_${signedAt}`) => ({ agendaId: "pauta-1", voterPubkey: pk, choice, signedAt, sig });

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

test("ata: cliente e CLI batem em minutesHash, contagem e duplicateVotesRemoved com voto tardio, empate e ordem binária", async () => {
  const bundle = {
    assemblyId: "asm-par", communityId: "vila", title: "Assembleia Paridade",
    convenedAt: T0, closedAt: T0 + 2000, quorumMin: 1,
    agenda: [{ id: "pauta-1", title: "Quadra", proposalId: "prop-1" }],
    attendance: [
      { pubkey: "a", displayName: "A", signedAt: T0 + 100, sig: "att_a" },
      { pubkey: "Z", displayName: "Z", signedAt: T0 + 100, sig: "att_Z" },
    ],
    votes: [
      { agendaId: "pauta-1", voterPubkey: "a", choice: "yes", blockReason: "", signedAt: T0 + 500, sig: "sig_1" },
      { agendaId: "pauta-1", voterPubkey: "a", choice: "no", blockReason: "", signedAt: T0 + 500, sig: "sig_2" },
      { agendaId: "pauta-1", voterPubkey: "Z", choice: "yes", blockReason: "", signedAt: T0 + 2500, sig: "sig_tardio" },
    ],
  };
  const cli = tallyAssembly(bundle);
  const cliRev = tallyAssembly({ ...bundle, votes: [...bundle.votes].reverse(), attendance: [...bundle.attendance].reverse() });
  const client = await tallyAssemblyClient(bundle);
  assert.equal(client.minutesHash, cli.minutesHash);
  assert.equal(cliRev.minutesHash, cli.minutesHash);
  assert.deepEqual(client.agenda[0].counts, { yes: 0, no: 1, abstain: 0, block: 0, total: 1 });
  assert.equal(client.duplicateVotesRemoved, 1);
  assert.equal(cli.duplicateVotesRemoved, 1);
});

test("ata: voto tardio sozinho não infla duplicateVotesRemoved nem no cliente nem no CLI", async () => {
  const bundle = {
    assemblyId: "asm-late", communityId: "vila", title: "Assembleia Tardio",
    convenedAt: T0, closedAt: T0 + 2000, quorumMin: 1,
    agenda: [{ id: "pauta-1", title: "Quadra", proposalId: "prop-1" }],
    attendance: [{ pubkey: "a", displayName: "A", signedAt: T0 + 100, sig: "att_a" }],
    votes: [
      { agendaId: "pauta-1", voterPubkey: "a", choice: "yes", blockReason: "", signedAt: T0 + 500, sig: "sig_1" },
      { agendaId: "pauta-1", voterPubkey: "b", choice: "no", blockReason: "", signedAt: T0 + 2500, sig: "sig_2" },
    ],
  };
  const cli = tallyAssembly(bundle);
  const client = await tallyAssemblyClient(bundle);
  assert.equal(client.minutesHash, cli.minutesHash);
  assert.equal(client.duplicateVotesRemoved, 0);
  assert.equal(cli.duplicateVotesRemoved, 0);
  assert.equal(client.decisionStatus, "approved");
  assert.equal(cli.decisionStatus, "approved");
});
