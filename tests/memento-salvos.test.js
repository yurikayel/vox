/**
 * @file A aba de salvos do perfil tolera o id `memento:<id>` (o post memento usa a mesma lista local dos posts
 * guardados): ela mostra os posts reais e ignora o id que não conhece, sem lançar erro.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const data = await import("../client/js/app/profile-screen-data.js");
const tabs = await import("../client/js/render/profile-tabs.js");
const localAccount = await import("../client/js/identity/index.js");
const social = await import("../client/js/social.js");
const cacheNode = await import("../client/js/cache-node.js");

test("salvos com um memento e um post real: a aba mostra o post real e não quebra", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  const real = { id: "post-real-salvos-memento", type: "topic", author: "alguem", title: "Post real", body: "Corpo do post real", ts: 1 };
  assert.equal(await cacheNode.saveLocalPost(real), true);
  const ids = ["memento:wollstonecraft-poder-sobre-si", real.id];
  for (const id of ids) if (!social.isSaved(id)) social.toggleSave(id);
  try {
    data.invalidateProfileCache();
    await localAccount.ensureLocalAccount();
    const me = await localAccount.getRouteId();
    const perfil = await data.loadProfileData(me, true, me, "saved");
    assert.deepEqual(perfil.savedPosts.map((p) => p.id), [real.id]);
    const html = tabs.renderProfileTabContent("saved", { address: me, isCurrentWallet: true, savedList: perfil.savedPosts, authorPostList: [], starredList: [], memberships: [] });
    assert.ok(html.includes(real.id), "o post real aparece na aba");
    assert.ok(!html.includes("memento:"), "o id desconhecido fica de fora");
  } finally {
    for (const id of ids) if (social.isSaved(id)) social.toggleSave(id);
    globalThis.fetch = realFetch;
    data.invalidateProfileCache();
  }
});

test("Citações guardadas: um post memento por citação guardada, na ordem em que foram guardadas, ou nada", async () => {
  const { renderMementosSalvos } = await import("../client/js/render/memento-salvos.js");
  const { FRASES } = await import("../client/js/data/frases-dominio-publico.js");
  const [a, b] = [FRASES[3], FRASES[0]];
  const html = renderMementosSalvos([`memento:${a.id}`, "post-qualquer", `memento:${b.id}`, "memento:nao-existe"]);
  assert.match(html, /<h2[^>]*>Citações guardadas<\/h2>/);
  const ids = [...html.matchAll(/data-memento-id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, [a.id, b.id]);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 2, "os dois aparecem como guardados");
  assert.equal(renderMementosSalvos(["post-qualquer"]), "", "sem memento guardado, a seção não aparece");
});
