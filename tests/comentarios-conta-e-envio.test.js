/**
 * @file Comentário e post com carteira no aparelho: o texto de uma conta nunca sai assinado por outra, um envio lento não
 * publica duas vezes, e o aviso de outra aba não tira o campo do tópico de quem digita.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { completeFakeDom } from "./helpers/comentarios-dom.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
  const t = realSetInterval(...args);
  t.unref?.();
  return t;
};
globalThis.fetch = async () => { throw new Error("offline"); };
completeFakeDom();
const doc = installFakeDom();
const render = await import("../client/js/render.js");
const ir = await import("../client/js/app/compose-inline-replies.js");
const publish = await import("../client/js/app/inline-composer-publish.js");
const { persistLocalReply } = await import("../client/js/app/compose-shared.js");
const { showTopic } = await import("../client/js/app/community-topic-screen.js");
const { routeImpl } = await import("../client/js/app/route.js");
const navigation = await import("../client/js/app/navigation.js");
const cacheNode = await import("../client/js/cache-node.js");
const wallet = await import("../client/js/wallet.js");
const localAccount = await import("../client/js/identity/index.js");

const TOPIC = "top_conta";
const formOf = (root = doc) => root.querySelector(".post-comment-composer");
const buttonOf = (form) => form.querySelector(".btn-inline-reply");
const repliesTo = (replyTo) => cacheNode.getLocalPosts({ type: "reply", replyTo });
const newAccount = async (displayName) => (await localAccount.createAdditionalAccount({ displayName })).routeId;

/** Digita como a pessoa: muda o valor e avisa o app. */
function type(form, text) {
  form.querySelector("textarea").value = text;
  ir.onCommentInput(form);
}

/** Abre a tela do tópico e o campo dela. */
async function openTopic() {
  globalThis.location.hash = `#/t/${TOPIC}`;
  await showTopic(TOPIC);
  ir.openTopicComposer(doc.querySelector(".btn-topic-reply"));
  return formOf();
}

/** Cartão do feed com o painel fechado, e o toque que o abre. */
async function openCard(id) {
  const art = mount(doc, `<article data-id="${id}"><button class="btn-comment" aria-expanded="false"><span class="count-replies"></span></button>${render.renderPostComments(id, "praca", {})}</article>`);
  await ir.togglePostComments(art.querySelector(".btn-comment"));
  return { art, form: formOf(art) };
}

/** Segura a próxima assinatura até soltar, como num aparelho lento. */
function slowSigning(t) {
  const { subtle } = globalThis.crypto;
  const { sign } = subtle;
  let release;
  const gate = new Promise((r) => { release = r; });
  subtle.sign = async (...args) => { await gate; return sign.apply(subtle, args); };
  t.after(() => { subtle.sign = sign; release(); });
  return release;
}

test.before(async () => {
  await wallet.saveJwk({ kty: "RSA", e: "AQAB", n: "carteira" });
  assert.ok(await wallet.getAddress(), "há carteira no aparelho");
});

test.beforeEach(async () => {
  doc.body.replaceChildren();
  doc.activeElement = doc.body;
  globalThis.location = { hash: "#/", search: "", origin: "https://vox.exemplo", pathname: "/" };
  mount(doc, '<div id="app-root"></div>');
  await cacheNode.clearLocalPosts();
  await cacheNode.saveLocalPost({ id: TOPIC, type: "topic", title: "Feira", body: "sábado", author: "vx_a", communityId: "", ts: Date.now() });
  navigation.setRoute(routeImpl);
});

test("conta trocada com o tópico aberto: o campo da conta nova vem vazio, e o texto volta com a dona", async () => {
  const ana = await newAccount("Ana");
  type(await openTopic(), "segredo da Ana");
  await newAccount("Bia");
  await navigation.route();
  ir.openTopicComposer(doc.querySelector(".btn-topic-reply"));
  assert.equal(formOf().querySelector("textarea").value, "");
  await localAccount.switchActiveAccount(ana);
  await navigation.route();
  ir.openTopicComposer(doc.querySelector(".btn-topic-reply"));
  assert.equal(formOf().querySelector("textarea").value, "segredo da Ana");
});

test("campo aberto por outra conta e ainda na tela: não publica, diz o motivo e não passa o texto para a conta nova", async () => {
  await newAccount("Ana");
  const { art, form } = await openCard("t_barreira");
  type(form, "segredo da Ana");
  await newAccount("Bia");
  type(form, "segredo da Ana, até o fim");
  await ir.onInlineReplySubmit(form);
  assert.deepEqual(await repliesTo("t_barreira"), []);
  assert.match(form.querySelector(".post-comment-error").textContent, /outra conta/);
  art.remove();
  assert.equal((await openCard("t_barreira")).form.querySelector("textarea").value, "", "a conta nova não vê o texto");
});

test("reabrir o painel já com outra conta limpa o texto da anterior", async () => {
  await newAccount("Ana");
  const { art, form } = await openCard("t_reabre");
  type(form, "segredo da Ana");
  const btn = art.querySelector(".btn-comment");
  await ir.togglePostComments(btn);
  await newAccount("Bia");
  await ir.togglePostComments(btn);
  assert.equal(form.querySelector("textarea").value, "");
  type(form, "da Bia");
  await ir.onInlineReplySubmit(form);
  assert.deepEqual((await repliesTo("t_reabre")).map((r) => [r.body, r.author]), [["da Bia", localAccount.getCachedRouteIdSync()]]);
});

test("conta trocada durante o envio: nem comentário nem post saem assinados pela conta nova", async () => {
  const ana = await newAccount("Ana");
  await newAccount("Bia");
  await assert.rejects(persistLocalReply(TOPIC, "", "da Ana", { author: ana }), /conta/);
  await assert.rejects(publish.broadcastAndPersistInlineTopic({ id: "top_da_ana", type: "topic", communityId: "", title: "", body: "da Ana" }, "", "da Ana", "", { author: ana }), /conta/);
  assert.deepEqual(await repliesTo(TOPIC), []);
  assert.equal((await cacheNode.getLocalPosts({ type: "topic" })).some((p) => p.id === "top_da_ana"), false);
});

test("envio lento: quem sai e volta vê Publicando… e não publica de novo; no fim o campo fica limpo", async (t) => {
  await newAccount("Ana");
  const release = slowSigning(t);
  const first = await openCard("t_lento");
  type(first.form, "uma vez só");
  const sending = ir.onInlineReplySubmit(first.form);
  first.art.remove();
  const back = await openCard("t_lento");
  assert.deepEqual([buttonOf(back.form).textContent, buttonOf(back.form).disabled], ["Publicando…", true]);
  const again = ir.onInlineReplySubmit(back.form);
  release();
  await Promise.all([sending, again]);
  assert.equal((await repliesTo("t_lento")).length, 1);
  assert.equal(back.form.querySelector("textarea").value, "");
  type(back.form, "outro");
  assert.deepEqual([buttonOf(back.form).textContent, buttonOf(back.form).disabled], ["Publicar", false]);
});

test("aviso de outra aba no tópico: o campo é o mesmo e fica com o foco", async () => {
  await newAccount("Ana");
  await openTopic();
  await navigation.route();
  ir.openTopicComposer(doc.querySelector(".btn-topic-reply"));
  const field = formOf().querySelector("textarea");
  field.focus();
  type(formOf(), "no meio da fra");
  await navigation.route();
  assert.equal(formOf().querySelector("textarea") === field, true, "o campo não foi trocado");
  assert.deepEqual([field.value, doc.activeElement === field], ["no meio da fra", true]);
});
