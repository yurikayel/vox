/**
 * @file Assembleia: o voto conta para quem o assinou e só na assembleia que ele nomeia.
 *
 * O votante é o `author` do voto assinado; um `voterPubkey` diferente dele faz o voto não valer. Com a assembleia
 * informada, voto sem `assemblyId` igual ao dela não entra. Vale no painel (`filterAssemblyVotes`) e na ata.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { filterAssemblyVotes } from "../client/js/assembly-presence.js";
import { buildAssemblyBundleFromPosts, tallyAssemblyClient } from "../client/js/assembly-minutes.js";

const T0 = Date.UTC(2026, 11, 1);
const CONV = {
  id: "asm-1", communityId: "c1", type: "topic", avisoKind: "convocacao", title: "A", assemblyAgenda: "Item um",
  eventAt: T0, assemblyClosesAt: T0 + 3_600_000, assemblyQuorumMin: 1, ts: T0 - 1000,
};

/**
 * Voto de assembleia como chega da malha.
 * @param {object} campos campos que mudam.
 * @returns {object} voto.
 */
const voto = (campos) => ({ type: "vote", assemblyId: "asm-1", agendaId: "pauta-1", choice: "yes", sig: `s_${campos.author}_${campos.ts}`, ...campos });

test("voto com voterPubkey de outra pessoa não substitui o voto dela", () => {
  const votos = [voto({ author: "vx_ana", ts: T0 + 100 }), voto({ author: "vx_bia", voterPubkey: "vx_ana", choice: "no", ts: T0 + 200 })];
  const ana = filterAssemblyVotes(votos, CONV).filter((v) => v.voterPubkey === "vx_ana");
  assert.deepEqual(ana.map((v) => v.choice), ["yes"]);
});

test("uma chave não vira vários votantes trocando o voterPubkey", () => {
  const votos = ["k1", "k2", "k3"].map((k, i) => voto({ author: "vx_bia", voterPubkey: k, ts: T0 + i }));
  assert.ok(filterAssemblyVotes(votos, CONV).length <= 1);
});

test("na ata, o voto conta para quem assinou", async () => {
  const votes = [voto({ author: "vx_ana", ts: T0 + 100 }), voto({ author: "vx_bia", voterPubkey: "vx_ana", choice: "no", ts: T0 + 200 })];
  const ata = await tallyAssemblyClient(buildAssemblyBundleFromPosts({ convocacao: CONV, votes }));
  assert.equal(ata.agenda[0].counts.yes, 1);
  assert.equal(ata.agenda[0].counts.no, 0);
});

test("voto sem assemblyId não conta na assembleia", () => {
  const semAssembleia = { type: "vote", agendaId: "pauta-1", author: "vx_ana", choice: "yes", ts: T0 + 1, sig: "s" };
  assert.equal(filterAssemblyVotes([semAssembleia], CONV).length, 0);
});

test("voto sem author (como num arquivo antigo restaurado) não conta no painel nem na ata", async () => {
  const semAutor = { type: "vote", assemblyId: "asm-1", agendaId: "pauta-1", voterPubkey: "vx_ana", choice: "no", ts: T0 + 300, sig: "s_x" };
  assert.equal(filterAssemblyVotes([semAutor], CONV).length, 0);
  const ata = await tallyAssemblyClient(buildAssemblyBundleFromPosts({ convocacao: CONV, votes: [semAutor] }));
  assert.equal(ata.agenda[0].counts.no, 0);
});
