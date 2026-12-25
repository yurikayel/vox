/**
 * @file Cobertura de `app/compose-inline-replies.js` (lote T4): painéis de comentário, carga e contagem. O campo, o rascunho e o envio
 * estão em `comentarios-um-campo.test.js`.
 *
 * Painéis e artigos são `FakeEl` com consultas programadas; cache, identidade e render são reais.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument } from "./helpers/cov-t4-dom.mjs";

globalThis.fetch = async () => { throw new Error("offline"); };

const ir = await import("../client/js/app/compose-inline-replies.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/local-account.js");
const mock = await import("../client/js/mock.js");

/**
 * Cria artigo com botão de comentar, contadores e painel de comentários.
 * @param {string} [topic] Id do tópico no painel.
 * @returns {{ article: FakeEl, btn: FakeEl, panel: FakeEl, counts: FakeEl[], slot: FakeEl, input: FakeEl }} Peças.
 */
function makeArticle(topic = "top_x") {
  const article = new FakeEl("", { tag: "ARTICLE" });
  const btn = new FakeEl("", { classes: ["btn-comment"] }).stubClosest("article", article);
  const counts = [new FakeEl(), new FakeEl()];
  const slot = new FakeEl();
  const input = new FakeEl("", { tag: "TEXTAREA" });
  const panel = new FakeEl("", { dataset: { topic, comm: "geral" } }).stubClosest("article", article);
  panel.hidden = true;
  panel.stub(".post-comments-feed", slot).stub(".post-comment-input", input);
  article.stub(".post-comments", panel).stub(".count-replies", counts).stub(".btn-comment", [btn]);
  btn.stub(".count-replies", counts[0]);
  return { article, btn, panel, counts, slot, input };
}

test("inline-replies — setCommentOpen sincroniza hidden, classe, aria-expanded e botão ativo", () => {
  const { btn, panel } = makeArticle();
  ir.setCommentOpen(btn, panel, true);
  assert.deepEqual([panel.hidden, panel.classList.contains("is-open"), btn.getAttribute("aria-expanded"), btn.classList.contains("active")], [false, true, "true", true]);
  ir.setCommentOpen(btn, panel, false);
  assert.deepEqual([panel.hidden, panel.classList.contains("is-open"), btn.getAttribute("aria-expanded"), btn.classList.contains("active")], [true, false, "false", false]);
});

test("inline-replies — closeOtherCommentPanels fecha só os outros painéis abertos", () => {
  const dom = installFakeDocument();
  const a = makeArticle("a");
  const b = makeArticle("b");
  ir.setCommentOpen(a.btn, a.panel, true);
  ir.setCommentOpen(b.btn, b.panel, true);
  const orphan = new FakeEl("", { classes: ["is-open"] });
  dom.doc.stub(".post-comments.is-open", [a.panel, b.panel, orphan]);
  ir.closeOtherCommentPanels(a.panel);
  assert.equal(a.panel.hidden, false, "o mantido continua aberto");
  assert.equal(b.panel.hidden, true);
  assert.equal(b.btn.getAttribute("aria-expanded"), "false");
  dom.restore();
});

test("inline-replies — loadInlineReplies une locais (marcando as próprias) e demo sem duplicar ids", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Duda");
  const me = await localAccount.getRouteId();
  const demoIds = mock.mockReplies("top_demo").items.map((r) => r.id);
  await cacheNode.saveLocalPost({ id: "r_mine", type: "reply", replyTo: "top_demo", author: me, body: "minha" });
  await cacheNode.saveLocalPost({ id: "r_other", type: "reply", replyTo: "top_demo", author: "vx_outro", authorDisplay: "Eli", body: "dele" });
  const out = await ir.loadInlineReplies("top_demo");
  const mine = out.find((r) => r.id === "r_mine");
  assert.equal(mine.isOwnLocalPost, true);
  assert.equal(mine.authorDisplay, "Duda");
  assert.equal(mine.isLocalP2p, true);
  const other = out.find((r) => r.id === "r_other");
  assert.equal(other.isOwnLocalPost, false);
  assert.equal(other.authorDisplay, "Eli");
  assert.equal(out.length, 2 + demoIds.length);
  assert.equal(new Set(out.map((r) => r.id)).size, out.length);
  localAccount.wipeLocalAccount();
});

test("inline-replies — togglePostComments abre, carrega uma vez, atualiza contadores e fecha", async () => {
  await cacheNode.clearLocalPosts();
  await cacheNode.saveLocalPost({ id: "r_a", type: "reply", replyTo: "top_t", author: "vx_a", body: "um" });
  const dom = installFakeDocument();
  const { btn, panel, counts, slot, input } = makeArticle("top_t");
  const expected = 1 + mock.mockReplies("top_t").items.length;
  await ir.togglePostComments(btn);
  assert.equal(panel.hidden, false);
  assert.equal(panel.dataset.loaded, "1");
  assert.equal(slot.outerHTML.includes("um"), true, "feed substituído pelo HTML das respostas");
  assert.deepEqual(counts.map((c) => c.textContent), [String(expected), String(expected)]);
  assert.equal(input.focusCalls, 1);
  await ir.togglePostComments(btn);
  assert.equal(panel.hidden, true, "segundo clique fecha");
  await ir.togglePostComments(btn);
  assert.equal(panel.hidden, false);
  assert.equal(input.focusCalls, 2, "já carregado: só foca");
  dom.restore();
});

test("inline-replies — togglePostComments ignora botão sem painel", async () => {
  const article = new FakeEl("", { tag: "ARTICLE" });
  const btn = new FakeEl().stubClosest("article", article);
  assert.equal(await ir.togglePostComments(btn), undefined);
  assert.equal(await ir.togglePostComments(new FakeEl()), undefined);
});

test("inline-replies — bumpReplyCount soma 1 e ajusta o rótulo; sem artigo não faz nada", () => {
  const { article, btn, counts } = makeArticle();
  counts[0].textContent = "2";
  counts[1].textContent = "";
  ir.bumpReplyCount(article);
  assert.deepEqual(counts.map((c) => c.textContent), ["3", "1"]);
  assert.equal(btn.getAttribute("aria-label"), "Comentar, 3 comentários");
  assert.equal(ir.bumpReplyCount(null), undefined);
});
