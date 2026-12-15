import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const sync = await import("../client/js/peer-sync.js");
const localAccount = await import("../client/js/identity/local-account.js");
const cacheNode = await import("../client/js/cache-node.js");
const gossip = await import("../client/js/peers-gossip.js");

const NOW = Date.now();
const sign = (payload) => localAccount.signPayload(payload);

/** Aparelho do fundador: comunidade e adesão são as mais antigas; depois vêm propostas e votos. */
async function founderState(extra) {
  const community = await sign({ id: "c_circulo", type: "community", communityId: "circulo", title: "Círculo do Bairro", category: "Geral", description: "d", visibility: "open", createdAt: NOW - 3_600_000, ts: NOW - 3_600_000 });
  const membership = await sign({ id: `mem_circulo_${await localAccount.getRouteId()}`, type: "membership", communityId: "circulo", joinedAt: NOW - 3_600_000, ts: NOW - 3_599_000 });
  const later = [];
  for (let i = 0; i < extra; i++) later.push(await sign({ id: `prop_${i}`, type: "proposal", communityId: "circulo", title: `p${i}`, ts: NOW - 3_000_000 + i * 1000 }));
  return [community, membership, ...later];
}

/** Conecta B (vazio) ao fundador A pelo protocolo de inventário e entrega o que A manda ao tratador de gossip de B. */
async function connectLateJoiner(posts) {
  const shared = sync.selectShared({ posts: [...posts].sort((a, b) => b.ts - a.ts) });
  const inv = await sync.buildInventory(shared);
  const nonce = "nonce-abcdefgh";
  const remote = sync.parseInventory(sync.inventoryMessage(inv, nonce, "A"));
  const wants = sync.computeWants(remote, await sync.buildInventory({ posts: [], dels: [], cards: [] }));
  const served = sync.messagesForWant({ ackOf: nonce, ...wants }, inv);
  for (const m of served) if (m.type === "GOSSIP") await gossip.handleGossipMessage(m.item, "rtc");
  return served;
}

// O limitador de posts novos por autor é do módulo e dura 10 min: o caso pequeno vem primeiro para a cota estar intacta.
test("A-04 - cache pequeno: comunidade, adesão e proposta chegam por inventário", async () => {
  const posts = await founderState(2);
  await connectLateJoiner(posts);
  assert.equal((await cacheNode.getLocalCommunities()).length, 1);
  assert.ok(await cacheNode.getLocalPost("prop_1"));
});

test("A-04 - quem conecta depois recebe a comunidade e a adesão do fundador mesmo com muitos posts novos", async () => {
  const posts = await founderState(30);
  await connectLateJoiner(posts);
  const communities = await cacheNode.getLocalCommunities();
  assert.deepEqual(communities.map((c) => c.id), ["circulo"], "a comunidade entra na lista de quem chegou depois");
  assert.equal(communities[0].title, "Círculo do Bairro");
  assert.ok(await cacheNode.getLocalPost(`mem_circulo_${await localAccount.getRouteId()}`), "a adesão do fundador chega");
});

test("A-04 - uma segunda conexão não duplica o que já foi replicado", async () => {
  const posts = await founderState(30);
  await connectLateJoiner(posts);
  const before = (await cacheNode.getLocalPosts()).length;
  await connectLateJoiner(posts);
  assert.equal((await cacheNode.getLocalPosts()).length, before);
  assert.equal((await cacheNode.getLocalCommunities()).length, 1);
});

const plain = (id, type, ts, extra = {}) => ({ id, type, ts, sig: "s", pubKey: {}, author: "vx_x", ...extra });
const select = (posts) => sync.selectShared({ posts: [...posts].sort((a, b) => b.ts - a.ts) }).posts;

test("A-04 - recorte acima do teto: comunidade e adesão antes do resto, comunidade antes da atualização", () => {
  const posts = [
    plain("c_a", "community", 1, { communityId: "a" }),
    plain("mem_a_1", "membership", 2, { communityId: "a" }),
    plain("up_a", "community_update", 3, { communityId: "a" }),
  ];
  for (let i = 0; i < sync.SYNC_LIMITS.posts + 10; i++) posts.push(plain(`p${i}`, "proposal", 100 + i, { author: "vx_ana" }));
  const out = select(posts);
  assert.equal(out.length, sync.SYNC_LIMITS.posts);
  assert.deepEqual(out.slice(0, 3).map((p) => p.id), ["c_a", "mem_a_1", "up_a"]);
});

test("A-04 - adesões de muitos autores não passam da cota e não expulsam os posts novos", () => {
  const posts = [plain("c_a", "community", 1, { communityId: "a" })];
  for (let i = 0; i < 300; i++) posts.push(plain(`mem_a_${i}`, "membership", 2 + i, { communityId: "a", author: `vx_${i}` }));
  for (let i = 0; i < 40; i++) posts.push(plain(`ana${i}`, "proposal", 10_000 + i, { author: "vx_ana" }));
  const out = select(posts);
  assert.equal(out.slice(0, sync.STRUCTURAL_QUOTA).filter((p) => p.type !== "proposal").length, sync.STRUCTURAL_QUOTA);
  assert.equal(out.filter((p) => p.author === "vx_ana").length, 40, "os 40 posts novos de Ana continuam no recorte");
  assert.equal(out[0].id, "c_a");
});

test("A-04 - adesão e atualização de comunidade que não está no aparelho não ganham prioridade", () => {
  const posts = [plain("mem_z_1", "membership", 1, { communityId: "z" }), plain("up_z", "community_update", 2, { communityId: "z" }), plain("p1", "proposal", 3)];
  assert.deepEqual(select(posts).map((p) => p.id), ["p1", "up_z", "mem_z_1"]);
});

test("A-04 - mais de 128 comunidades: só a cota vai na frente, o total fica no teto", () => {
  const posts = [];
  for (let i = 0; i < 200; i++) posts.push(plain(`c_${i}`, "community", i + 1, { communityId: String(i) }));
  for (let i = 0; i < 50; i++) posts.push(plain(`n${i}`, "proposal", 1000 + i));
  const out = select(posts);
  assert.equal(out.length, sync.SYNC_LIMITS.posts);
  assert.equal(out.slice(0, sync.STRUCTURAL_QUOTA).every((p) => p.type === "community"), true);
  assert.equal(out.filter((p) => p.type === "proposal").length, 50);
});
