/**
 * Ações do sheet ⋯ (`app/post-more-actions.js`): rótulos, visibilidade por contexto,
 * salvar local e roteador desviado (`app/navigation.js`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const actions = await import("../client/js/app/post-more-actions.js");
const nav = await import("../client/js/app/navigation.js");
const social = await import("../client/js/social.js");

test("toggleSaveFromMenu: alterna o estado salvo local", () => {
  assert.equal(social.isSaved("p_tog"), false);
  actions.toggleSaveFromMenu("p_tog");
  assert.equal(social.isSaved("p_tog"), true);
  actions.toggleSaveFromMenu("p_tog");
  assert.equal(social.isSaved("p_tog"), false);
});

test("apoiarFromMenu: sem chave Pix não abre modal (nem toca no DOM)", () => {
  delete globalThis.document;
  assert.doesNotThrow(() => actions.apoiarFromMenu({ title: "Autor" }));
  assert.doesNotThrow(() => actions.apoiarFromMenu({ pix: "" }));
});

test("marcarFromMenu: ignora post alheio ou sem imagem", () => {
  delete globalThis.document;
  assert.doesNotThrow(() => actions.marcarFromMenu({ postId: "p", isOwn: false, hasImage: true }));
  assert.doesNotThrow(() => actions.marcarFromMenu({ postId: "p", isOwn: true, hasImage: false }));
});

test("navigation: route() chama a função registrada por setRoute", async () => {
  let calls = 0;
  nav.setRoute(async () => { calls += 1; });
  await nav.route();
  await nav.route();
  assert.equal(calls, 2);
  nav.setRoute(async () => {});
});
