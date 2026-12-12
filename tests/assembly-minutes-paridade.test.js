/**
 * Paridade cliente × CLI da ata: o mesmo bundle dá a mesma apuração e o mesmo `minutesHash` em
 * `client/js/assembly-minutes.js` e em `scripts/assembly-minutes.mjs`. Cobre voto tardio, empate de `signedAt`,
 * ordem binária e o fechamento da ata (padrão início + 2 h; `closedAt` inválido falha).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { tallyAssemblyClient } from "../client/js/assembly-minutes.js";
import { tallyAssembly } from "../scripts/assembly-minutes.mjs";

const T0 = Date.UTC(2026, 10, 15, 14, 0, 0);
const DUAS_HORAS = 7_200_000;
const FECHA = T0 + DUAS_HORAS;

const voto = (pk, choice, signedAt, sig, extra = {}) => ({ agendaId: "pauta-1", voterPubkey: pk, choice, signedAt, sig, ...extra });
const presenca = (pk, sig = `att_${pk}`) => ({ pubkey: pk, displayName: "", signedAt: T0 + 1, sig });

const bundle = (votes, extra = {}) => ({
  assemblyId: "asm-1", communityId: "vila", title: "Assembleia", convenedAt: T0, closedAt: FECHA, quorumMin: 1,
  agenda: [{ id: "pauta-1", title: "Quadra", proposalId: "pauta-1" }],
  attendance: [presenca("a"), presenca("b"), presenca("Z")], votes, ...extra,
});

/** Apura o mesmo bundle nos dois caminhos; a CLI recebe cópia para provar que não depende de mutação. */
async function ambos(b) {
  return { cli: tallyAssembly(structuredClone(b)), cliente: await tallyAssemblyClient(structuredClone(b)) };
}

test("paridade: voto tardio fica fora nos dois; o do instante exato do fechamento conta", async () => {
  const { cli, cliente } = await ambos(bundle([voto("a", "yes", FECHA, "s1"), voto("b", "no", FECHA + 1, "s2"), voto("Z", "no", FECHA + 9000, "s3")]));
  assert.deepEqual(cli, cliente);
  assert.deepEqual(cli.agenda[0].counts, { yes: 1, no: 0, abstain: 0, block: 0, total: 1 });
  assert.equal(cli.duplicateVotesRemoved, 0);
  assert.equal(cliente.duplicateVotesRemoved, 0);
});

test("paridade: voto tardio do mesmo autor não apaga o voto válido anterior", async () => {
  const { cli, cliente } = await ambos(bundle([voto("a", "yes", T0 + 10, "s1"), voto("a", "no", FECHA + 5, "s2")]));
  assert.deepEqual(cli, cliente);
  assert.equal(cli.agenda[0].counts.yes, 1);
});

test("paridade: empate de signedAt do mesmo autor vale a maior sig, em qualquer ordem do array", async () => {
  const v1 = voto("a", "yes", T0 + 10, "sig_1");
  const v2 = voto("a", "no", T0 + 10, "sig_2");
  const frente = await ambos(bundle([v1, v2]));
  const tras = await ambos(bundle([v2, v1]));
  assert.deepEqual(frente.cli, frente.cliente);
  assert.deepEqual(tras.cli, tras.cliente);
  assert.deepEqual(frente.cli, tras.cli);
  assert.equal(frente.cli.agenda[0].counts.no, 1);
  assert.equal(frente.cli.duplicateVotesRemoved, 1);
});

test("paridade: empate de signedAt na presença vale a maior sig, em qualquer ordem", async () => {
  const p1 = { ...presenca("a", "att_1"), signedAt: T0 + 5 };
  const p2 = { ...presenca("a", "att_2"), signedAt: T0 + 5 };
  const frente = await ambos(bundle([], { attendance: [p1, p2] }));
  const tras = await ambos(bundle([], { attendance: [p2, p1] }));
  assert.deepEqual(frente.cli, frente.cliente);
  assert.deepEqual(frente.cli, tras.cli);
  assert.equal(frente.cli.duplicateAttendanceRemoved, 1);
});

test("paridade: ordem binária (maiúscula antes de minúscula) e minutesHash iguais", async () => {
  const { cli, cliente } = await ambos(bundle([voto("a", "yes", T0 + 3, "s1"), voto("Z", "yes", T0 + 2, "s2"), voto("b", "block", T0 + 4, "s3", { blockReason: "motivo" })]));
  assert.deepEqual(cli.attendance.map((e) => e.pubkey), ["Z", "a", "b"]);
  assert.deepEqual(cli.voteSigHashes.map((v) => v.voterPubkey), ["Z", "a", "b"]);
  assert.equal(cli.minutesHash, cliente.minutesHash);
  assert.deepEqual(cli, cliente);
});

test("fechamento: sem closedAt a CLI usa início + 2 h, o padrão do cliente", () => {
  const sem = bundle([voto("a", "yes", FECHA, "s1"), voto("b", "yes", FECHA + 1, "s2")]);
  delete sem.closedAt;
  const t = tallyAssembly(sem);
  assert.equal(t.closedAt, FECHA);
  assert.equal(t.agenda[0].counts.yes, 1);
});

test("fechamento: closedAt inválido falha de forma clara, como no cliente", async () => {
  assert.throws(() => tallyAssembly(bundle([], { convenedAt: 0, closedAt: 0 })), /closedAt deve ser um instante positivo/);
  assert.throws(() => tallyAssembly(bundle([], { closedAt: "ontem" })), /closedAt deve ser timestamp/);
  assert.throws(() => tallyAssembly(bundle([], { closedAt: -5 })), /closedAt/);
  await assert.rejects(() => tallyAssemblyClient(bundle([voto("a", "yes", 1, "s1")], { closedAt: 0 })), RangeError);
});
