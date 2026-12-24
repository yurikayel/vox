import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const rateLimit = await import("../client/js/rate-limit.js");
const localAccount = await import("../client/js/identity/local-account.js");
const cacheNode = await import("../client/js/cache-node.js");
const gossip = await import("../client/js/peers-gossip.js");

const NOW = Date.now();
const sign = (payload) => localAccount.signPayload(payload);

/** Entrega ao tratador real de gossip `count` itens assinados do mesmo autor e diz quantos foram gravados. */
async function deliver(count, type, prefix, extra = {}) {
  let saved = 0;
  for (let i = 0; i < count; i++) {
    const item = await sign({ id: `${prefix}_${i}`, type, communityId: "circulo", ts: NOW - 60_000 + i, ...extra });
    await gossip.handleGossipMessage(item, "rtc");
    if (await cacheNode.getLocalPost(item.id)) saved++;
  }
  return saved;
}

// O limitador é do módulo e dura 10 min: a ordem dos testes abaixo é parte do cenário (mesmo autor, mesma janela).
test("votos, propostas e adesões legítimos acima de 20 chegam inteiros", async () => {
  assert.equal(await deliver(1, "membership", "mem", { joinedAt: NOW }), 1);
  // A proposta leva `createdAt`, como a do app: sem ele a abertura cairia no `ts` e a proposta é recusada.
  assert.equal(await deliver(30, "governance-proposal", "prop", { title: "p", createdAt: NOW - 60_000 }), 30, "30 propostas assinadas");
  assert.equal(await deliver(40, "governance-vote", "vote", { proposalId: "prop_0", choice: "yes" }), 40, "40 votos assinados");
});

test("flood de 1.000 votos falsos do mesmo autor continua barrado pelo teto estrutural", async () => {
  const already = 1 + 30 + 40;
  const accepted = await deliver(1000, "governance-vote", "flood", { proposalId: "prop_0", choice: "no" });
  assert.equal(accepted, rateLimit.GOSSIP_STRUCTURAL_MAX_PER_WINDOW - already, "só cabe o que sobra do teto");
  assert.ok(accepted < 1000 - 500, "a maior parte do flood é descartada");
});

test("a cota estrutural não consome a cota dos posts comuns, que seguem em 20", async () => {
  assert.equal(await deliver(30, "topic", "topic", { title: "t", body: "b" }), rateLimit.GOSSIP_MAX_PER_WINDOW);
});

test("limitador: tipos estruturais têm teto próprio e o resto fica em 20", () => {
  const author = "vx_unit";
  const count = (item, n) => Array.from({ length: n }, () => rateLimit.allowGossipFromAuthor(author, item)).filter(Boolean).length;
  assert.equal(count({ type: "topic" }, 100), rateLimit.GOSSIP_MAX_PER_WINDOW);
  assert.equal(count({ type: "governance-vote", communityId: "c", proposalId: "p", choice: "yes" }, 2000), rateLimit.GOSSIP_STRUCTURAL_MAX_PER_WINDOW);
  assert.ok(rateLimit.GOSSIP_STRUCTURAL_MAX_PER_WINDOW > rateLimit.GOSSIP_MAX_PER_WINDOW);
  for (const type of ["community", "community_update", "membership", "membership_leave", "governance-proposal", "governance-vote", "vote"]) {
    assert.equal(rateLimit.isStructuralType(type), true, type);
  }
  assert.equal(rateLimit.isStructuralType("topic"), false);
  assert.equal(rateLimit.isStructuralType(undefined), false);
});
