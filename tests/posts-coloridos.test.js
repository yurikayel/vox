/**
 * @file Posts coloridos: cor determinística pela rota estável do autor, chave de preferência e camada só com o ajuste ligado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { corDoNome, chaveDaCor, renderPostCorHtml } from "../client/js/render/util.js";
import { renderPostItem } from "../client/js/render/feed-post-item.js";
import {
  VOX_POSTS_COLORIDOS_KEY,
  readPostsColoridos,
  writePostsColoridos,
  applyPostsColoridosToRoot,
} from "../client/js/color-mode.js";

/** Storage mínimo em memória. */
function mockStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

/** Post de texto mínimo. */
function post(overrides = {}) {
  return { id: "p1", title: "Oi", body: "Mutirão sábado.", author: "addr_ana_01", authorDisplay: "Ana", ts: 1700000000000, ...overrides };
}

test("corDoNome é determinística e dá três gradientes radiais", () => {
  const a = corDoNome("addr_ana_01");
  assert.equal(a, corDoNome("addr_ana_01"));
  assert.equal(a.match(/radial-gradient\(/g).length, 3);
  assert.notEqual(a, corDoNome("addr_bia_02"));
  assert.equal(corDoNome(""), "");
  assert.equal(corDoNome(null), "");
});

test("a cor segue a rota do autor: trocar o nome exibido não muda a cor, e a mesma rota repete a cor", () => {
  const antes = renderPostCorHtml(post({ authorDisplay: "Ana" }), true);
  const depois = renderPostCorHtml(post({ authorDisplay: "Ana Souza (renomeada)" }), true);
  assert.ok(antes.includes("radial-gradient"));
  assert.equal(antes, depois);
  assert.equal(chaveDaCor(post()), "addr_ana_01");
  assert.equal(chaveDaCor({ owner: "addr_dono" }), "addr_dono");
  assert.notEqual(renderPostCorHtml(post({ author: "addr_outra" }), true), antes);
});

test("post externo usa o handle sem @, não o nome exibido", () => {
  const ext = { isExternal: true, author: "Nome Exibido", authorHandle: "@ana.bsky.social" };
  assert.equal(chaveDaCor(ext), "ana.bsky.social");
  assert.equal(renderPostCorHtml(ext, true), renderPostCorHtml({ ...ext, author: "Outro Nome" }, true));
});

test("desligado: nenhuma camada, nenhum style de gradiente e nenhuma classe no cartão", () => {
  assert.equal(renderPostCorHtml(post(), false), "");
  for (const p of [post(), post({ image: "data:image/png;base64,iVBORw0KGgo=" })]) {
    const html = renderPostItem(p, { colorido: false });
    assert.equal(html.includes("radial-gradient"), false);
    assert.equal(html.includes("post-cor"), false);
    assert.equal(html.includes("post-colorido"), false);
  }
});

test("ligado: texto e foto ganham a camada aria-hidden com o gradiente e a classe do cartão", () => {
  for (const p of [post(), post({ image: "data:image/png;base64,iVBORw0KGgo=" })]) {
    const html = renderPostItem(p, { colorido: true });
    assert.match(html, /<div class="post-cor" aria-hidden="true" style="background-image:radial-gradient\(/);
    assert.ok(html.includes("post-colorido"));
  }
});

test("sem opts.colorido, vale a preferência guardada no aparelho (desligada por padrão)", () => {
  localStorage.clear();
  assert.equal(renderPostItem(post()).includes("post-cor"), false);
  localStorage.setItem(VOX_POSTS_COLORIDOS_KEY, "1");
  assert.ok(renderPostItem(post()).includes("post-cor"));
  localStorage.clear();
});

test("preferência: ausente = desligado; grava 1; desligar apaga a chave; raiz recebe data-posts-coloridos", () => {
  const s = mockStorage();
  assert.equal(VOX_POSTS_COLORIDOS_KEY, "vox-posts-coloridos");
  assert.equal(readPostsColoridos(s), false);
  assert.equal(readPostsColoridos(null), false);
  writePostsColoridos(s, true);
  assert.equal(s.getItem(VOX_POSTS_COLORIDOS_KEY), "1");
  assert.equal(readPostsColoridos(s), true);
  writePostsColoridos(s, false);
  assert.equal(s.getItem(VOX_POSTS_COLORIDOS_KEY), null);
  const attrs = new Map();
  const root = { setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k) };
  applyPostsColoridosToRoot(root, true);
  assert.equal(attrs.get("data-posts-coloridos"), "1");
  applyPostsColoridosToRoot(root, false);
  assert.equal(attrs.has("data-posts-coloridos"), false);
});

test("o script de boot aplica data-posts-coloridos antes do primeiro paint, só com a chave em 1", async () => {
  const { readFileSync } = await import("node:fs");
  const vm = await import("node:vm");
  const src = readFileSync(new URL("../client/js/boot-color-mode.js", import.meta.url), "utf8");
  for (const [valor, esperado] of [["1", "1"], [null, undefined], ["0", undefined]]) {
    const attrs = {};
    const store = valor === null ? {} : { "vox-posts-coloridos": valor };
    vm.runInNewContext(src, {
      localStorage: { getItem: (k) => store[k] ?? null },
      document: { documentElement: { setAttribute: (k, v) => (attrs[k] = v), style: {} } },
    });
    assert.equal(attrs["data-posts-coloridos"], esperado);
  }
});

test("orçamento do shell: o ajuste não põe módulo novo no grafo estático do boot", async () => {
  const { analyzeShellBudget, DEFAULT_BUDGETS } = await import("../scripts/shell-budget-check.mjs");
  const r = analyzeShellBudget();
  assert.ok(r.staticGraph.moduleCount <= DEFAULT_BUDGETS.maxGraphModules);
  assert.deepEqual(r.breaches, []);
});
