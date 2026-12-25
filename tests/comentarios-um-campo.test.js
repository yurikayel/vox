/**
 * @file Comentários em fio com um campo só: hora de cada comentário, texto em escrita que não se perde, comentário
 * malformado que não derruba a lista e campo que abre na própria tela do tópico.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
  const t = realSetInterval(...args);
  t.unref?.();
  return t;
};
globalThis.fetch = async () => { throw new Error("offline"); };

/** Completa o DOM de mentira com o que os comentários usam: `dataset` gravável, troca de nó e inserção depois. */
function completeFakeDom() {
  const proto = FakeElement.prototype;
  const kebab = (k) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  Object.defineProperty(proto, "dataset", {
    get() {
      return new Proxy(this, {
        get: (el, k) => (typeof k === "string" ? el.getAttribute(kebab(k)) ?? undefined : undefined),
        set: (el, k, v) => { el.setAttribute(kebab(k), v); return true; },
        deleteProperty: (el, k) => { el.removeAttribute(kebab(k)); return true; },
      });
    },
  });
  const outer = Object.getOwnPropertyDescriptor(proto, "outerHTML").get;
  const swap = (el, nodes) => {
    const { parent } = el;
    const at = parent.children.indexOf(el);
    nodes.forEach((n) => { n.parent?.removeChild(n); n.parent = parent; });
    parent.children.splice(at, 1, ...nodes);
    el.parent = null;
  };
  const parse = (html, doc) => { const box = new FakeElement("div", doc); box.innerHTML = html; return [...box.children]; };
  Object.defineProperty(proto, "outerHTML", { get: outer, set(html) { swap(this, parse(html, this.ownerDocument)); } });
  proto.replaceWith = function replaceWith(...nodes) { swap(this, nodes); };
  Object.defineProperty(proto, "isConnected", { get() { return this.ownerDocument?.contains(this) ?? false; } });
  const insert = proto.insertAdjacentHTML;
  proto.insertAdjacentHTML = function insertAdjacentHTML(where, html) {
    if (where !== "afterend") return insert.call(this, where, html);
    const nodes = parse(html, this.ownerDocument);
    nodes.forEach((n) => { n.parent = this.parent; });
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, ...nodes);
    return undefined;
  };
}
completeFakeDom();
const doc = installFakeDom();

const render = await import("../client/js/render.js");
const ir = await import("../client/js/app/compose-inline-replies.js");
const { isWritingComment } = await import("../client/js/render/feed-comments.js");
const actions = await import("../client/js/app/init-social-actions.js");
const sync = await import("../client/js/app/init-network-sync.js");
const topicScreen = await import("../client/js/app/community-topic-screen.js");
const events = await import("../client/js/peers-events.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");
const { formatPostAge } = await import("../client/js/shared/date-format.js");

const HOUR = 3600000;
const reply = (id, extra = {}) => ({ id, author: `vx_${id}`, authorDisplay: `Pessoa ${id}`, body: `texto ${id}`, ts: Date.now() - HOUR, ...extra });

/** Monta um cartão com o botão Comentar e o painel; devolve as peças. */
function card(topicId, replies = [], expanded = true) {
  const art = mount(doc, `<article data-id="${topicId}"><button class="btn-comment" aria-expanded="false"><span class="count-replies"></span></button>${render.renderPostComments(topicId, "praca", { replies, expanded })}</article>`);
  const panel = art.querySelector(".post-comments");
  return { art, panel, btn: art.querySelector(".btn-comment"), form: panel.querySelector(".post-comment-composer"), field: panel.querySelector(".post-comment-input") };
}

/** Digita como a pessoa: muda o valor e avisa o app. */
function type(form, text) {
  form.querySelector(".post-comment-input").value = text;
  ir.onCommentInput(form);
}

/** Desenha a tela do tópico num `main` ligado ao documento. */
function topicPage(replies, topic = {}) {
  const main = mount(doc, "<main></main>");
  render.renderTopic(main, "top_1", { id: "top_1", title: "Título", body: "corpo", author: "vx_a", ts: Date.now(), ...topic }, replies, { communityId: "praca" });
  return main;
}

test.beforeEach(() => { doc.body.replaceChildren(); doc.activeElement = doc.body; });

test("hora: a mesma forma curta do cartão, com a data completa para leitor de tela, no feed e no tópico", () => {
  const r = reply("c1", { ts: Date.now() - 2 * HOUR });
  for (const html of [render.renderInlineReplyItem(r), topicPage([r]).querySelector("#reply-c1").outerHTML]) {
    const time = html.match(/<time [\s\S]*?<\/time>/)?.[0] ?? "";
    assert.match(time, new RegExp(`datetime="${new Date(r.ts).toISOString()}"`));
    assert.match(time, new RegExp(`<span aria-hidden="true">${formatPostAge(r.ts)}</span>`));
    assert.match(time, new RegExp(`class="sr-only">[^<]*de ${new Date(r.ts).getFullYear()}`), "dia, mês e ano por extenso");
  }
  assert.doesNotMatch(render.renderInlineReplyItem(reply("c2", { ts: "ontem" })), /<time|Invalid/);
});

test("um campo só por post, com Publicar; nenhum formulário escondido em cada comentário", () => {
  const { panel } = card("t_um", [reply("a"), reply("b", { parentId: "a" }), reply("c")]);
  assert.equal(panel.querySelectorAll("textarea").length, 1);
  assert.equal(panel.querySelector(".btn-inline-reply").textContent, "Publicar");
  assert.equal(panel.querySelector(".btn-inline-reply").hasAttribute("disabled"), true, "sem texto não publica");
  assert.equal(topicPage([reply("a")]).querySelectorAll("textarea").length, 1);
});

test("fio com um recuo: resposta de resposta fica no mesmo nível", () => {
  const { panel } = card("t_fio", [reply("a", { ts: 1e12 }), reply("b", { parentId: "a", ts: 2e12 }), reply("c", { parentId: "b", ts: 3e12 })]);
  assert.equal(panel.querySelectorAll(".post-comment-nested-list").length, 1);
  assert.deepEqual(panel.querySelectorAll(".post-comment-nested-list .post-comment-item").map((i) => i.dataset.commentId), ["b", "c"]);
});

test("comentário malformado não derruba a lista nem a tela do tópico", () => {
  const estranhos = [null, 42, {}, { id: "sem-nada" }, { id: "corpo", author: "vx_z", body: { x: 1 }, authorDisplay: 7 },
    { id: "constructor", author: "vx_z", body: "k" }, { id: "p", author: "vx_z", body: "k", parentId: "__proto__" }, { id: "__proto__", body: "k" },
    { id: "meio", author: "\uD800", body: "k", ts: {} }, { id: "x", parentId: "y", body: "k" }, { id: "y", parentId: "x", body: "k" }, reply("bom")];
  assert.match(render.renderCommentList(estranhos, { topicId: "t" }), /texto bom/);
  assert.match(topicPage(estranhos).innerHTML, /texto bom/);
  assert.doesNotMatch(render.renderCommentList(estranhos, { topicId: "t" }), /\[object Object\]/);
});

test("resposta da rede com id estranho no pai entra na lista sem erro", () => {
  const { panel } = card("t_id", [reply("a")]);
  ir.appendInlineReply(panel, reply("novo", { parentId: '"] x' }));
  assert.match(panel.innerHTML, /texto novo/);
  ir.appendInlineReply(panel, reply("novo"));
  assert.equal(panel.querySelectorAll('.post-comment-item[data-comment-id="novo"]').length, 1, "a mesma resposta não entra duas vezes");
});

test("nome e texto de outra pessoa entram como texto", () => {
  const mau = reply("m", { authorDisplay: "<img src=x onerror=1>", body: "<b onclick=1>oi</b>" });
  const { panel, form } = card("t_xss", [mau]);
  assert.equal(panel.querySelectorAll("b, img").length, 0);
  ir.startReply(panel.querySelector(".btn-comment-reply"));
  assert.equal(form.querySelectorAll("img").length, 0);
  assert.match(form.querySelector(".post-comment-target").textContent, /Respondendo a <img src=x onerror=1>/);
});

test("Ver os outros: quatro à vista e mais vinte por toque", () => {
  const { panel } = card("t_mais", Array.from({ length: 30 }, (_, i) => reply(`n${i}`, { ts: 1e12 + i })));
  const visiveis = () => panel.querySelectorAll(".post-comment-item").filter((i) => !i.hidden).length;
  const mais = panel.querySelector(".btn-comments-more");
  assert.deepEqual([visiveis(), mais.textContent], [4, "Ver os outros 26 comentários"]);
  ir.showMoreComments(mais);
  assert.deepEqual([visiveis(), mais.textContent], [24, "Ver os outros 6 comentários"]);
  ir.showMoreComments(mais);
  assert.deepEqual([visiveis(), panel.querySelector(".btn-comments-more")], [30, null]);
  assert.equal(doc.activeElement.dataset.commentId, "n24", "o foco segue para o primeiro que apareceu");
});

test("Responder usa o campo do post e cancelar não apaga o texto", () => {
  const { panel, form, field } = card("t_resp", [reply("a")]);
  type(form, "já escrevi");
  ir.startReply(panel.querySelector(".btn-comment-reply"));
  assert.deepEqual([doc.activeElement === field, form.dataset.parent, form.querySelector(".post-comment-target").hidden], [true, "a", false]);
  ir.cancelReply(form);
  assert.deepEqual([field.value, form.dataset.parent, form.querySelector(".post-comment-target").hidden], ["já escrevi", "", true]);
});

test("comentário que chega não troca o campo em escrita", () => {
  const { panel, form, field } = card("t_chega", []);
  field.focus();
  type(form, "olá, você vem amanhã?");
  ir.appendInlineReply(panel, reply("novo"));
  ir.fillCommentFeed(panel, [reply("novo"), reply("outro")]);
  assert.equal(panel.querySelector(".post-comment-input"), field, "é o mesmo elemento");
  assert.deepEqual([field.value, doc.activeElement === field], ["olá, você vem amanhã?", true]);
  assert.equal(panel.getAttribute("aria-label"), "Comentários, 2");
});

test("texto começado volta quando o cartão é redesenhado, com quem se respondia", async () => {
  const antes = card("t_volta", [reply("a")]);
  ir.startReply(antes.panel.querySelector(".btn-comment-reply"));
  type(antes.form, "pela metade");
  antes.art.remove();
  const depois = card("t_volta", [], false);
  await ir.togglePostComments(depois.btn);
  assert.deepEqual([depois.field.value, depois.form.dataset.parent], ["pela metade", "a"]);
  const outro = card("t_outro", [], false);
  await ir.togglePostComments(outro.btn);
  assert.equal(outro.field.value, "", "cada post guarda o seu");
});

test("contador só perto do limite; o aviso para leitor de tela muda só em 450 e em 500", () => {
  const { form } = card("t_cont");
  const ve = () => [form.querySelector(".post-comment-count").hidden, form.querySelector(".post-comment-count").textContent, form.querySelector(".post-comment-limit").textContent];
  type(form, "a".repeat(449));
  assert.deepEqual([ve()[0], ve()[2]], [true, ""]);
  type(form, "a".repeat(450));
  const aviso = ve()[2];
  assert.deepEqual([ve()[0], ve()[1]], [false, "450 / 500"]);
  type(form, "a".repeat(480));
  assert.equal(ve()[2], aviso);
  type(form, "a".repeat(500));
  assert.notEqual(ve()[2], aviso);
});

test("publicar limpa o campo; o que foi escrito durante o envio fica", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  const { panel, form, field } = card("t_pub");
  type(form, "primeiro");
  await ir.onInlineReplySubmit(form);
  assert.equal(field.value, "");
  assert.match(panel.innerHTML, /primeiro/);
  type(form, "segundo");
  const envio = ir.onInlineReplySubmit(form);
  await ir.onInlineReplySubmit(form);
  type(form, "segundo e mais");
  await envio;
  assert.equal(field.value, "segundo e mais");
  assert.equal((await cacheNode.getLocalPosts({ type: "reply", replyTo: "t_pub" })).length, 2, "dois toques não publicam duas vezes");
});

test("falha ao publicar mostra o motivo junto do campo e mantém o texto", async () => {
  const { form, field } = card("t_falha");
  type(form, "não me perca");
  const { subtle } = globalThis.crypto;
  const real = subtle.sign;
  subtle.sign = async () => { throw new Error("sem chave"); };
  try { await ir.onInlineReplySubmit(form); } finally { subtle.sign = real; }
  const erro = form.querySelector(".post-comment-error");
  assert.deepEqual([field.value, erro.hidden, erro.getAttribute("role")], ["não me perca", false, "alert"]);
  assert.match(erro.textContent, /Seu texto continua aqui/);
});

test("tópico: o campo abre na própria tela, Esc fecha, guarda o texto e devolve o foco", () => {
  const main = topicPage([reply("a")]);
  assert.doesNotMatch(main.innerHTML, /#\/compose\/reply/);
  const form = main.querySelector(".post-comment-composer");
  const abrir = main.querySelector(".btn-topic-reply");
  assert.deepEqual([form.hidden, abrir.getAttribute("aria-controls")], [true, form.id]);
  ir.openTopicComposer(abrir);
  assert.deepEqual([form.hidden, doc.activeElement === form.querySelector("textarea")], [false, true]);
  type(form, "rascunho");
  const esc = { key: "Escape", target: form.querySelector("textarea"), isComposing: true, preventDefault() { this.defaultPrevented = true; } };
  actions.closeCommentOnEscape(esc);
  assert.equal(form.hidden, false, "Esc que fecha a composição de acento não fecha o campo");
  actions.closeCommentOnEscape({ ...esc, isComposing: false });
  assert.deepEqual([form.hidden, doc.activeElement === abrir], [true, true]);
  ir.openTopicComposer(abrir);
  assert.equal(form.querySelector("textarea").value, "rascunho");
  assert.equal(topicPage([], { isLocked: true }).querySelector("textarea"), null, "tópico encerrado não tem campo");
});

test("tópico: resposta publicada entra logo abaixo de quem foi respondido", async () => {
  await localAccount.ensureLocalAccount();
  const main = topicPage([reply("a", { ts: 1e12 }), reply("a1", { parentId: "a", ts: 2e12 }), reply("b", { ts: 3e12 })]);
  ir.startReply(main.querySelector("#reply-a").querySelector(".btn-comment-reply"));
  const form = main.querySelector(".post-comment-composer");
  type(form, "chego já");
  await ir.onInlineReplySubmit(form);
  const linhas = main.querySelectorAll(".reply-item");
  assert.deepEqual([linhas.length, linhas[2].dataset.depth], [4, "1"]);
  assert.match(linhas[2].textContent, /chego já/);
  assert.match(main.querySelector(".agora-thread-divider").textContent, /\(4\)/);
});

test("tópico: novidade da rede troca as respostas e não o campo aberto", () => {
  const main = topicPage([reply("a")]);
  ir.openTopicComposer(main.querySelector(".btn-topic-reply"));
  const campo = main.querySelector("textarea");
  campo.value = "em escrita";
  const next = (topic) => (box) => render.renderTopic(box, "top_1", { id: "top_1", title: "T", author: "vx_a", ...topic }, [reply("a"), reply("z")], {});
  assert.equal(topicScreen.swapTopicAroundComposer(next({})), true);
  assert.match(main.innerHTML, /texto z/);
  assert.deepEqual([main.querySelector("textarea") === campo, campo.value], [true, "em escrita"]);
  assert.equal(topicScreen.swapTopicAroundComposer(next({ isLocked: true })), false, "encerrado: a tela é desenhada de novo, sem campo");
});

test("post novo da rede não redesenha a comunidade enquanto alguém escreve um comentário", async () => {
  sync.bindGossipSubscriptions();
  globalThis.location = { hash: "#/", search: "", origin: "https://vox.exemplo", pathname: "/" };
  const main = mount(doc, '<main id="app-main"></main>');
  main.innerHTML = render.renderPostComments("t_rede", "praca", { expanded: true });
  const form = main.querySelector(".post-comment-composer");
  form.querySelector("textarea").focus();
  type(form, "escrevendo");
  const antes = main.innerHTML;
  events.dispatchGossipPost({ id: "t9", type: "topic", title: "Feira", body: "sábado", ts: Date.now(), communityId: "praca" });
  await cacheNode.getLocalPosts({ type: "topic" }); // uma ida ao armazenamento: o redesenho já teria começado
  assert.equal(main.innerHTML, antes);
  assert.equal(isWritingComment(), true);
});
