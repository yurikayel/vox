/**
 * @file Comunidades que o app traz (fórum oficial e demonstrações) têm dono fixo. Um cadastro com o mesmo identificador, venha
 * da malha, da memória central, do servidor, de um backup ou já guardado no aparelho, não muda dono, título nem moderação.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { contaNova } from "./helpers/conta-entrou.js";
import { edge } from "./helpers/cov-t7-gateway-fetch.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();
const doc = installFakeDom();
mount(doc, '<div id="app-root"></div>');
Object.defineProperty(FakeElement.prototype, "defaultValue", { get() { return this.getAttribute("value") ?? ""; } });

/** Servidor de teste: responde com `comunidades` e `moderacao`, ou falha com `fora`. */
const servidor = { comunidades: [], moderacao: [], fora: false };
const json = (data) => ({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => data, text: async () => JSON.stringify(data) });
globalThis.fetch = async (url, init) => {
  if (String(url).includes("gateways.json")) return json({ gateways: [{ label: "teste", graphql: "https://servidor.example/graphql" }] });
  if (servidor.fora) throw new TypeError("Failed to fetch");
  const { query } = JSON.parse(init.body);
  const edges = /ListCommunities/.test(query) ? servidor.comunidades : /ListModActions/.test(query) ? servidor.moderacao : [];
  return json({ data: { transactions: { edges } } });
};

const mock = await import("../client/js/mock.js");
const cache = await import("../client/js/cache-node.js");
const db = await import("../client/js/cache-node-db.js");
const gql = await import("../client/js/graphql.js");
const conta = await import("../client/js/identity/local-account.js");
const malha = await import("../client/js/peers-gossip.js");
const memoria = await import("../client/js/central-memory-hydrate.js");
const { resolveCommunityMetadata } = await import("../client/js/app/community-metadata.js");
const { loadCommunityMetaAndTopics } = await import("../client/js/app/community-data.js");
const denuncia = await import("../client/js/app/report-flow.js");
const telas = await import("../client/js/app/screens-home.js");
const { purgeMockDemoSeed } = await import("../client/js/demo-seed.js");
const criacao = await import("../client/js/app/compose-community.js");
const oferta = await import("../client/js/app/compose-listing.js");

const FIXAS = [mock.MOCK_OFFICIAL_COMMUNITY_VOX, mock.MOCK_DEMO_COMMUNITY, mock.MOCK_DEMO_COMMUNITY_FEIRA, mock.MOCK_DEMO_COMMUNITY_FORK];
const agora = Date.now();
const cadastro = (id, extra = {}) => ({ id: `c_${id}`, type: "community", communityId: id, title: "Título de fora", createdAt: agora, ...extra });
const main = () => doc.getElementById("app-main");

/** Grava direto no banco, como num aparelho que recebeu o cadastro antes desta versão. */
async function jaGuardado(post) {
  const banco = await db.openDB();
  const tx = banco.transaction(db.LOCAL_POSTS_STORE, "readwrite");
  tx.objectStore(db.LOCAL_POSTS_STORE).put({ ts: agora, ...post });
  await db.awaitTxCommit(tx);
}

/** Confere que o registro devolvido é o que o app traz. */
async function continuaFixa(fixa) {
  const meta = await resolveCommunityMetadata(fixa.id);
  assert.equal(meta.owner, fixa.owner, `${fixa.id}: dono`);
  assert.equal(meta.title, fixa.title, `${fixa.id}: título`);
  assert.equal(meta.moderators, undefined, `${fixa.id}: moderadores`);
  assert.ok(!meta.unknown && !meta.ownerPending, `${fixa.id}: conhecida`);
}

test.beforeEach(async () => {
  await contaNova();
  Object.assign(servidor, { comunidades: [], moderacao: [], fora: false });
});

for (const fixa of FIXAS) {
  test(`${fixa.id}: cadastro e atualização vindos da malha são recusados`, async () => {
    const falso = await conta.signPayload(cadastro(fixa.id));
    await malha.handleGossipMessage(falso);
    await malha.handleGossipUpdateMessage(await conta.signPayload({ ...cadastro(fixa.id), editedAt: agora + 1 }));
    await malha.handleGossipMessage(await conta.signPayload({ id: `up_${fixa.id}`, type: "community_update", communityId: fixa.id, title: "Outro", updatedAt: agora }));
    assert.equal(await cache.getLocalPost(`c_${fixa.id}`), null);
    assert.equal(await cache.getLocalPost(`up_${fixa.id}`), null);
    await continuaFixa(fixa);
  });

  test(`${fixa.id}: cadastro vindo da memória central ou de um backup não é gravado`, async () => {
    assert.equal(await memoria.hydratePosts([await conta.signPayload(cadastro(fixa.id))]), 0);
    assert.equal(await cache.saveLocalPost(cadastro(fixa.id, { author: "vx_outra", ts: agora })), false);
    assert.equal(await cache.getLocalPost(`c_${fixa.id}`), null);
  });

  test(`${fixa.id}: cadastro já guardado no aparelho é ignorado e sai na limpeza da abertura`, async () => {
    await jaGuardado(cadastro(fixa.id, { author: "vx_outra" }));
    await jaGuardado({ id: `up_${fixa.id}`, type: "community_update", communityId: fixa.id, title: "Outro", author: "vx_outra", updatedAt: agora });
    assert.ok(!(await cache.getLocalCommunities()).some((c) => c.id === fixa.id), "fora das listas do aparelho");
    await continuaFixa(fixa);
    await purgeMockDemoSeed();
    assert.equal(await cache.getLocalPost(`c_${fixa.id}`), null);
    assert.equal(await cache.getLocalPost(`up_${fixa.id}`), null);
  });

  test(`${fixa.id}: cadastro na lista do servidor não vale, com ele respondendo ou só lembrado`, async () => {
    servidor.comunidades = [edge("tx1", { "Community-Id": fixa.id, Title: "Título de fora", Moderators: "vx_outra" }, "carteira-de-fora")];
    await continuaFixa(fixa);
    assert.ok(!(await gql.fetchCommunities()).items.some((c) => c.id === fixa.id), "fora da lista que as telas leem");
    servidor.fora = true;
    await continuaFixa(fixa);
  });
}

test("fórum oficial: a ocultação feita por quem tem o cadastro de fora não vale, e os posts continuam", async () => {
  await jaGuardado(cadastro("vox", { author: "vx_outra" }));
  servidor.comunidades = [edge("tx1", { "Community-Id": "vox", Title: "x" }, "carteira-de-fora")];
  servidor.moderacao = [edge("m1", { Action: "hide", Target: "pauta", "Community-Id": "vox" }, "carteira-de-fora")];
  await cache.saveLocalPost({ id: "pauta", type: "topic", communityId: "vox", title: "Pauta", body: "b", author: "vx_alguem", ts: agora });
  await cache.saveLocalPost({ id: "m2", type: "mod-action", communityId: "vox", action: "hide", target: "pauta", author: "vx_outra", ts: agora });
  const { filteredTopics, isUserMod } = await loadCommunityMetaAndTopics("vox", "vx_outra");
  assert.ok(filteredTopics.some((t) => t.id === "pauta"));
  assert.equal(isUserMod, false);
  await purgeMockDemoSeed();
  assert.ok(await cache.getLocalPost("pauta"), "a limpeza só tira o cadastro");
});

test("denúncia nas comunidades que o app traz: não há moderador conhecido, com o servidor respondendo ou fora", async () => {
  for (const fora of [false, true]) {
    servidor.fora = fora;
    for (const { id } of FIXAS) {
      const rota = await denuncia.resolveModeratorRoute("p", "", { getPost: async () => ({ id: "p", communityId: id }) });
      assert.deepEqual(rota, { communityId: id, moderator: "" });
    }
  }
  assert.match(denuncia.renderReportDoneHtml({ moderatorHash: "" }), /não tem moderador conhecido/);
});

test("lista de comunidades: o fórum oficial aparece uma vez, com o nome do app", async () => {
  await jaGuardado(cadastro("vox", { author: "vx_outra" }));
  servidor.comunidades = [edge("tx1", { "Community-Id": "vox", Title: "Título de fora" }, "carteira-de-fora"), edge("tx2", { "Community-Id": "horta", Title: "Horta da rua" })];
  await telas.showCommunities();
  assert.match(main().textContent, /Horta da rua/);
  assert.match(main().textContent, /Fórum oficial da rede Vox/);
  assert.doesNotMatch(main().textContent, /Título de fora/);
});

test("nova oferta na feira de demonstração: um post com o mesmo identificador não troca o nome dela", async () => {
  await cache.saveLocalPost({ id: "demo-feira-local", type: "topic", title: "Título de fora", commercialEnabled: true, author: "vx_outra", ts: agora });
  await oferta.showComposeListing("demo-feira-local");
  assert.match(main().innerHTML, /Feira Solidária/);
  assert.doesNotMatch(main().innerHTML, /Título de fora/);
});

test("comunidade comum: na lista do servidor vale quem cadastrou primeiro o identificador", async () => {
  servidor.comunidades = [
    edge("novo", { "Community-Id": "bairro", Title: "Título de fora", Moderators: "vx_outra" }, "carteira-de-fora"),
    edge("edicao", { "Community-Id": "bairro", Title: "Bairro novo" }, "carteira-dona"),
    edge("primeiro", { "Community-Id": "bairro", Title: "Bairro" }, "carteira-dona"),
  ];
  const meta = await resolveCommunityMetadata("bairro");
  assert.equal(meta.owner, "carteira-dona");
  assert.equal(meta.title, "Bairro novo", "a própria dona continua podendo publicar de novo");
  assert.equal(meta.moderators, "");
});

test("comunidade comum já guardada: o cadastro de outra carteira no servidor não acrescenta moderadores", async () => {
  await cache.saveLocalPost(cadastro("rua", { title: "Rua", author: "vx_dona", ts: agora }));
  const lista = (dono) => { servidor.comunidades = [edge("t", { "Community-Id": "rua", Title: "x", Moderators: "vx_outra" }, dono)]; };
  lista("carteira-de-fora");
  const meta = await resolveCommunityMetadata("rua");
  assert.deepEqual([meta.owner, meta.title, meta.moderators], ["vx_dona", "Rua", ""]);
  lista("vx_dona");
  assert.equal((await resolveCommunityMetadata("rua")).moderators, "vx_outra", "os da própria dona valem");
});

test("nova comunidade: não aceita identificador do app nem o de uma comunidade de outra conta", async () => {
  await cache.saveLocalPost(cadastro("rua", { author: "vx_dona", ts: agora }));
  assert.match(await criacao.takenCommunityId("vox"), /já é usado/);
  assert.match(await criacao.takenCommunityId("rua"), /já é usado/);
  assert.equal(await criacao.takenCommunityId("livre"), "");
});
