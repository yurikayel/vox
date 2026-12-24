/**
 * @file Paridade painel × ata da assembleia: para o mesmo registro, o painel ao vivo (`assembly-presence.js`) dá o
 * mesmo resultado que a ata assinada (`assembly-minutes.js`). A ata é a verdade; o painel segue a escolha estrita
 * (sem baixar a caixa) e o prazo efetivo da ata (`max(eventAt, assemblyClosesAt || eventAt + 2 h)`).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildAssemblyBundleFromPosts, tallyAssemblyClient } from "../client/js/assembly-minutes.js";
import { isAssemblyVotingOpen, tallyAssemblyAgendaVotes } from "../client/js/assembly-presence.js";

const HORA = 3_600_000;

/**
 * Convocação de pauta única, aberta em 1000 e fechada em 2000, com quórum 1.
 * @param {object} [o={}] Campos a sobrescrever.
 * @returns {object}
 */
const conv = (o = {}) => ({
  id: "asm1", communityId: "c1", type: "topic", avisoKind: "convocacao", title: "T", assemblyAgenda: "Pauta A",
  eventAt: 1000, ts: 900, assemblyClosesAt: 2000, assemblyQuorumMin: 1, ...o,
});

/**
 * Voto assinado (assinatura sintética) do autor `pk` na pauta única.
 * @param {string} pk Autor.
 * @param {string} choice Escolha como veio na rede.
 * @param {number} ts Instante do voto.
 * @returns {object}
 */
const voto = (pk, choice, ts) => ({ assemblyId: "asm1", agendaId: "pauta-1", author: pk, choice, ts, sig: `v-${pk}-${ts}-${choice}` });

/** Check-in de presença de `A`, que dá o quórum 1. */
const presencas = [{ type: "assembly-presence", assemblyId: "asm1", author: "A", present: true, ts: 1100, sig: "s-A" }];

/**
 * Apura o mesmo registro nos dois lados e devolve contagem e status de cada um.
 * @param {object} c Convocação.
 * @param {object[]} votes Votos.
 * @returns {Promise<{painel: string, ata: string}>}
 */
async function ladoALado(c, votes) {
  const fmt = (x) => `y${x.counts.yes} n${x.counts.no} a${x.counts.abstain} b${x.counts.block} ${x.decisionStatus}`;
  const painel = tallyAssemblyAgendaVotes(c, votes, { quorumMet: true }).items[0];
  const ata = await tallyAssemblyClient(buildAssemblyBundleFromPosts({ convocacao: c, presences: presencas, votes }));
  return { painel: fmt(painel), ata: fmt(ata.agenda[0]) };
}

const casos = [
  ["escolha com maiúscula ('Yes') não conta, como na ata", conv(), [voto("A", "Yes", 1500)], "y0 n0 a0 b0 rejected"],
  ["'yes' e depois 'No': o 'No' não troca o voto, como na ata", conv(), [voto("A", "yes", 1200), voto("A", "No", 1300)], "y1 n0 a0 b0 approved"],
  ["closesAt=0: voto em eventAt+3h fica fora (prazo efetivo eventAt+2h)", conv({ assemblyClosesAt: 0 }), [voto("A", "yes", 1000 + 3 * HORA)], "y0 n0 a0 b0 rejected"],
  ["closesAt=0: 'sim' em +1h vale e o 'não' em +3h não troca", conv({ assemblyClosesAt: 0 }), [voto("A", "yes", 1000 + HORA), voto("A", "no", 1000 + 3 * HORA)], "y1 n0 a0 b0 approved"],
  ["closesAt antes de eventAt: o prazo efetivo é o eventAt", conv({ eventAt: 5000, assemblyClosesAt: 2000 }), [voto("A", "yes", 3000)], "y1 n0 a0 b0 approved"],
  ["controle: 'yes' dentro do prazo conta nos dois lados", conv(), [voto("A", "yes", 1500)], "y1 n0 a0 b0 approved"],
];

for (const [nome, c, votes, esperado] of casos) {
  test(`painel segue a ata: ${nome}`, async () => {
    const { painel, ata } = await ladoALado(c, votes);
    assert.equal(ata, esperado, "a ata é a referência deste caso");
    assert.equal(painel, ata);
  });
}

test("painel segue a ata: com closesAt=0 a votação fecha em eventAt+2h, o mesmo fechamento da ata", () => {
  const c = conv({ eventAt: 10 * HORA, assemblyClosesAt: 0 });
  assert.equal(isAssemblyVotingOpen(c, 12 * HORA - 1), true);
  assert.equal(isAssemblyVotingOpen(c, 12 * HORA), false);
  assert.equal(isAssemblyVotingOpen(c, 13 * HORA), false);
});
