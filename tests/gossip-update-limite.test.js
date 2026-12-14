import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const rateLimit = await import("../client/js/rate-limit.js");
const localAccount = await import("../client/js/identity/local-account.js");
const cacheNode = await import("../client/js/cache-node.js");
const gossip = await import("../client/js/peers-gossip.js");

const NOW = Date.now();
const sign = (payload) => localAccount.signPayload(payload);

/** Entrega ao tratador real de GOSSIP_UPDATE `count` edições assinadas de ids novos e diz quantas foram gravadas. */
async function deliverUpdates(count, type, prefix, extra = {}) {
  let saved = 0;
  for (let i = 0; i < count; i++) {
    const item = await sign({ id: `${prefix}_${i}`, type, communityId: "circulo", ts: NOW - 60_000, editedAt: NOW - 1000 + i, ...extra });
    await gossip.handleGossipUpdateMessage(item, "rtc");
    if (await cacheNode.getLocalPost(item.id)) saved++;
  }
  return saved;
}

// Mesmo autor e mesma janela em todos os testes do arquivo.
test("GOSSIP_UPDATE: 300 edições de ids novos de posts comuns não passam do teto comum", async () => {
  const accepted = await deliverUpdates(300, "topic", "upd", { title: "t", body: "b" });
  assert.ok(accepted <= rateLimit.GOSSIP_MAX_PER_WINDOW, `${accepted} de 300 entraram`);
  assert.ok(accepted > 0, "o que está dentro do teto continua entrando");
});

test("GOSSIP_UPDATE: flood de 1.000 itens estruturais com a forma certa para no teto estrutural", async () => {
  const accepted = await deliverUpdates(1000, "membership", "updmem", { joinedAt: NOW });
  assert.equal(accepted, rateLimit.GOSSIP_STRUCTURAL_MAX_PER_WINDOW);
});
