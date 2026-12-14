import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const rateLimit = await import("../client/js/rate-limit.js");
const localAccount = await import("../client/js/identity/local-account.js");
const cacheNode = await import("../client/js/cache-node.js");
const gossip = await import("../client/js/peers-gossip.js");

const NOW = Date.now();
const sign = (payload) => localAccount.signPayload(payload);

/** Entrega ao tratador real `count` itens assinados do mesmo autor e diz quantos foram gravados. */
async function deliver(count, type, prefix, extra = {}) {
  let saved = 0;
  for (let i = 0; i < count; i++) {
    const item = await sign({ id: `${prefix}_${i}`, type, communityId: "circulo", ts: NOW - 60_000 + i, ...extra });
    await gossip.handleGossipMessage(item, "rtc");
    if (await cacheNode.getLocalPost(item.id)) saved++;
  }
  return saved;
}

// O limitador é do módulo e dura 10 min: a ordem dos testes é parte do cenário (mesmo autor, mesma janela).
test("presença, status e resposta da assembleia entram na cota estrutural, acima de 20", async () => {
  assert.equal(await deliver(25, "assembly-presence", "pres", { assemblyId: "as1", present: true }), 25);
  assert.equal(await deliver(1, "assembly-status", "stat", { assemblyId: "as1", decisionStatus: "approved" }), 1);
  assert.equal(await deliver(3, "aviso-resposta", "resp", { avisoId: "av1", choice: "vou" }), 3);
});

test("rótulo estrutural sem a forma do tipo ou grande demais não usa a cota de 200", async () => {
  const shapeless = await deliver(60, "vote", "falso", { pad: "x".repeat(200_000) });
  assert.ok(shapeless <= rateLimit.GOSSIP_MAX_PER_WINDOW, `${shapeless} itens "vote" de 200 KB entraram`);
  const bigButShaped = await deliver(60, "governance-vote", "gordo", { proposalId: "p", choice: "yes", pad: "x".repeat(200_000) });
  assert.equal(bigButShaped, 0, "a cota comum já está gasta; voto com a forma certa mas de 200 KB não passa pela estrutural");
});

test("flood de 1.000 votos com a forma certa continua barrado no teto estrutural", async () => {
  const already = 25 + 1 + 3;
  const accepted = await deliver(1000, "vote", "flood", { assemblyId: "as1", agendaId: "a1", proposalId: "p1", choice: "no" });
  assert.equal(accepted, rateLimit.GOSSIP_STRUCTURAL_MAX_PER_WINDOW - already);
});

test("limitador: forma e bytes por tipo decidem a cota", () => {
  const vote = { type: "vote", communityId: "c", assemblyId: "a", agendaId: "g", proposalId: "p", choice: "yes" };
  assert.equal(rateLimit.isStructuralItem(vote), true);
  assert.equal(rateLimit.isStructuralItem({ ...vote, choice: "talvez" }), false);
  assert.equal(rateLimit.isStructuralItem({ type: "vote" }), false);
  assert.equal(rateLimit.isStructuralItem({ ...vote, pad: "x".repeat(9_000) }), false);
  assert.equal(rateLimit.isStructuralItem({ ...vote, pad: "é".repeat(5_000) }), false, "mede em UTF-8");
  assert.equal(rateLimit.isStructuralItem({ type: "assembly-presence", communityId: "c", assemblyId: "a" }), true);
  assert.equal(rateLimit.isStructuralItem({ type: "aviso-resposta", communityId: "c", avisoId: "a", choice: "vou" }), true);
  assert.equal(rateLimit.isStructuralItem({ type: "community", communityId: "c", title: "t", image: "x".repeat(100_000) }), true);
  assert.equal(rateLimit.isStructuralItem({ type: "community", communityId: "c", title: "t", image: "x".repeat(200_000) }), false);
  assert.equal(rateLimit.isStructuralItem(null), false);
  assert.equal(rateLimit.isStructuralType("toString"), false);
});
