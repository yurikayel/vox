/**
 * @file Novidade da rede enquanto alguém escreve um comentário: o redesenho espera e acontece depois, post apagado ou de
 * conta bloqueada sai na hora sem levar o texto, e a falha de envio avisa quem já saiu da tela.
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

unrefLongTimers();
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
  const t = realSetInterval(...args);
  t.unref?.();
  return t;
};
globalThis.fetch = async () => { throw new Error("offline"); };

const kebab = (k) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
Object.defineProperty(FakeElement.prototype, "dataset", {
  get() {
    return new Proxy(this, {
      get: (el, k) => (typeof k === "string" ? el.getAttribute(kebab(k)) ?? undefined : undefined),
      set: (el, k, v) => { el.setAttribute(kebab(k), v); return true; },
    });
  },
});
Object.defineProperty(FakeElement.prototype, "isConnected", { get() { return this.ownerDocument?.contains(this) ?? false; } });

const doc = installFakeDom();
const render = { ...(await import("../client/js/render.js")), ...(await import("../client/js/render/topic.js")) };
const ir = await import("../client/js/app/compose-inline-replies.js");
const actions = await import("../client/js/app/init-social-actions.js");
const sync = await import("../client/js/app/init-network-sync.js");
const home = await import("../client/js/app/screens-home.js");
const navigation = await import("../client/js/app/navigation.js");
const composer = await import("../client/js/app/inline-composer.js");
const wallet = await import("../client/js/wallet.js");
const events = await import("../client/js/peers-events.js");
const cacheNode = await import("../client/js/cache-node.js");
const moderation = await import("../client/js/moderation.js");
const localAccount = await import("../client/js/identity/index.js");

/** Cartão como o do feed: cabeçalho com link do autor, texto e painel de comentários aberto. */
function card(id, author, expanded = false) {
  const art = mount(doc, `<article data-id=""><header><a href="#/u/${author}">Nome</a></header><div class="post-content">corpo ${id}</div><button class="btn-comment" aria-expanded="true"><span class="count-replies"></span></button>${render.renderPostComments(id, "praca", { expanded })}</article>`);
  art.setAttribute("data-id", id);
  const form = art.querySelector(".post-comment-composer");
  return { art, form, field: form.querySelector("textarea"), btn: art.querySelector(".btn-comment"), panel: art.querySelector(".post-comments") };
}

/** Abre um cartão e deixa a pessoa escrevendo nele. */
function writeIn(id, author, text = "em escrita") {
  const mine = card(id, author, true);
  mine.field.focus();
  mine.field.value = text;
  ir.onCommentInput(mine.form);
  return mine;
}

/** Sai do campo, como um toque fora dele. */
function leave(field) {
  doc.activeElement = doc.body;
  field.dispatchEvent({ type: "focusout", target: field });
}

/** Chega pela rede uma remoção já conferida e guardada. */
async function tombstone(id, author) {
  const t = { id, author, ts: 1, editedAt: Date.now(), sig: "s", kind: "post-tombstone", type: "tombstone" };
  await cacheNode.saveTombstone(t);
  events.dispatchGossipTombstone(t);
}

/** Chega um post novo; volta quando o app já decidiu esperar (o cartão de conta bloqueada, usado de sinal, saiu). */
async function holdRedraw() {
  const signal = card(`sinal_${Math.random()}`, "vx_sinal");
  moderation.blockUser("vx_sinal");
  events.dispatchGossipPost({ id: "novo", type: "topic", title: "Feira", ts: Date.now(), communityId: "praca" });
  assert.ok(await waitUntil(() => !signal.art.isConnected));
}

/** Sai do campo e deixa passar, no relógio simulado, bem mais do que o app espera; depois confirma que nada foi redesenhado. */
async function leaveAndExpectNoRedraw(field) {
  mock.timers.enable({ apis: ["setTimeout"] });
  leave(field);
  mock.timers.tick(5000);
  mock.timers.reset();
  await drainMicrotasks();
  await cacheNode.getLocalPosts({ type: "topic" }); // uma ida ao armazenamento: o redesenho já teria começado
  assert.equal(drawn(), false);
}

sync.bindGossipSubscriptions();
actions.initSocialInteractions();
/** Quem desenha a Ágora mexe em `#app-root`: o teste conta as vezes em que ela é desenhada. */
const app = () => doc.querySelector("#app-root") || mount(doc, '<div id="app-root"></div>');
const drawn = () => app().innerHTML !== "";

test.beforeEach(() => {
  doc.body.replaceChildren();
  doc.activeElement = doc.body;
  globalThis.location = { hash: "#/", search: "", origin: "https://vox.exemplo", pathname: "/" };
  app();
});

test("o redesenho espera quem escreve e acontece quando o campo fica vazio e sem foco", async () => {
  const { form, field } = writeIn("p1", "vx_a");
  await holdRedraw();
  await leaveAndExpectNoRedraw(field);
  field.value = "";
  ir.onCommentInput(form);
  field.focus();
  leave(field);
  assert.ok(await waitUntil(drawn));
});

test("fechar o painel com texto também solta o redesenho", async () => {
  const { btn } = writeIn("p2", "vx_a");
  await holdRedraw();
  doc.activeElement = doc.body;
  await ir.togglePostComments(btn);
  assert.ok(await waitUntil(drawn));
});

test("envio concluído com a pessoa fora do campo solta o redesenho", async () => {
  await localAccount.ensureLocalAccount();
  const { art, form } = writeIn("p3", "vx_a");
  await holdRedraw();
  doc.activeElement = mount(doc, "<button></button>");
  await ir.onInlineReplySubmit(form);
  assert.match(art.innerHTML, /em escrita/);
  assert.ok(await waitUntil(drawn));
});

test("quem trocou de tela não vê a anterior redesenhada", async () => {
  const { form, field } = writeIn("p4", "vx_a");
  await holdRedraw();
  globalThis.location.hash = "#/config";
  field.value = "";
  ir.onCommentInput(form);
  await leaveAndExpectNoRedraw(field);
});

test("post apagado sai na hora; remoção assinada por outra conta não tira o post de ninguém", async () => {
  const dele = card('estranho"] x', "vx_b");
  const outro = card("fica", "vx_c");
  const { field } = writeIn("p5", "vx_a");
  await tombstone("fica", "vx_intruso");
  await tombstone('estranho"] x', "vx_b");
  assert.ok(await waitUntil(() => !dele.art.isConnected));
  assert.equal(outro.art.isConnected, true);
  assert.deepEqual([field.isConnected, field.value, doc.activeElement === field], [true, "em escrita", true]);
});

test("apagado o post em que a pessoa escreve: vira aviso, o texto fica e não dá para publicar", async () => {
  const { art, form, field } = writeIn("p6", "vx_a", "não me perca");
  await tombstone("p6", "vx_a");
  assert.ok(await waitUntil(() => /não está mais disponível/.test(art.textContent)));
  assert.doesNotMatch(art.textContent, /corpo p6/);
  assert.deepEqual([field.isConnected, field.value, doc.activeElement === field], [true, "não me perca", true]);
  ir.onCommentInput(form);
  assert.equal(form.querySelector(".btn-inline-reply").disabled, true);
  await ir.onInlineReplySubmit(form);
  assert.deepEqual(await cacheNode.getLocalPosts({ type: "reply", replyTo: "p6" }), []);
});

test("post de conta bloqueada sai da tela enquanto alguém escreve noutro", async () => {
  const { field } = writeIn("p7", "vx_a");
  await holdRedraw();
  assert.equal(field.value, "em escrita");
});

test("tópico apagado enquanto alguém responde: a tela e o texto ficam, com aviso", async () => {
  globalThis.location.hash = "#/t/top_9";
  const main = mount(doc, "<main></main>");
  render.renderTopic(main, "top_9", { id: "top_9", title: "Título", body: "corpo do tópico", author: "vx_a", ts: 1 }, [], { communityId: "praca" });
  ir.openTopicComposer(main.querySelector(".btn-topic-reply"));
  const form = main.querySelector(".post-comment-composer");
  form.querySelector("textarea").value = "resposta longa";
  ir.onCommentInput(form);
  await tombstone("top_9", "vx_a");
  assert.ok(await waitUntil(() => /não está mais disponível/.test(main.textContent)));
  assert.equal(globalThis.location.hash, "#/t/top_9");
  assert.doesNotMatch(main.textContent, /corpo do tópico/);
  assert.equal(form.querySelector("textarea").value, "resposta longa");
  doc.activeElement = doc.body;
  ir.closeTopicComposer(form);
  assert.ok(await waitUntil(() => globalThis.location.hash === "#/"));
});

test("envio que falha depois que a pessoa saiu da tela avisa e diz onde está o texto", async () => {
  await localAccount.ensureLocalAccount();
  const { subtle } = globalThis.crypto;
  const saved = { sign: subtle.sign, env: process.env.NODE_ENV };
  subtle.sign = async () => { throw new Error("sem chave"); };
  process.env.NODE_ENV = "development";
  const toasts = () => doc.body.querySelectorAll(".vox-toast").map((t) => t.textContent).join("|");
  try {
    const visivel = writeIn("p8", "vx_a");
    await ir.onInlineReplySubmit(visivel.form);
    assert.equal(toasts(), "", "com o campo à vista, o erro fica junto dele");
    const saiu = writeIn("p9", "vx_a");
    const envio = ir.onInlineReplySubmit(saiu.form);
    saiu.art.remove();
    await envio;
    assert.match(toasts(), /não foi publicado.*texto.*campo de comentário/i);
  } finally {
    subtle.sign = saved.sign;
    process.env.NODE_ENV = saved.env;
  }
});

test("versão nova: atualizar pergunta pelo comentário guardado em outra tela, e, sem mostrar nada, pelo de outra conta", async (t) => {
  const keepers = new Map();
  globalThis.voxUpdate = { keepsDraft: (key, find) => keepers.set(key, find) };
  t.after(() => { delete globalThis.voxUpdate; });
  const kept = (here) => keepers.get("comentario")(here);
  await localAccount.wipeLocalAccount(); // os textos dos testes anteriores são de contas que já não estão no aparelho
  await localAccount.ensureLocalAccount();
  await localAccount.createAdditionalAccount({ displayName: "Ana" });
  const ana = localAccount.getCachedRouteIdSync();
  globalThis.location.hash = "";
  const agora = writeIn("v1", "vx_a", "na Ágora");
  const what = "o comentário que estava escrevendo";
  assert.deepEqual(kept(""), { what, href: "#/" }, "Ágora sem endereço: o aviso passa vazio quando não há texto à vista");
  assert.equal(kept("#/"), null, "o texto à vista já entra na pergunta");
  globalThis.location.hash = "#/t/v2";
  const topico = writeIn("v2", "vx_a", "no tópico");
  assert.deepEqual(kept("#/t/v2"), { what, href: "#/" }, "o rascunho mais novo não esconde o da outra tela");
  await localAccount.createAdditionalAccount({ displayName: "Bia" });
  assert.notEqual(localAccount.getCachedRouteIdSync(), ana);
  globalThis.location.hash = "#/config";
  const alheio = kept("#/config");
  assert.equal(alheio.what, "um comentário de outra conta deste aparelho", "atualizar apagaria o texto dela");
  assert.doesNotMatch(JSON.stringify(alheio), /Ana|Ágora|tópico|v1|v2/, "sem dizer de quem, o que nem onde");
  globalThis.location.hash = "#/t/v3";
  writeIn("v3", "vx_a", "da Bia");
  assert.equal(kept("#/config").what, `${what} e um comentário de outra conta deste aparelho`);
  await localAccount.switchActiveAccount(ana);
  for (const { form, field } of [agora, topico]) {
    field.value = "";
    ir.onCommentInput(form);
  }
  assert.equal(kept("#/config").what, "um comentário de outra conta deste aparelho", "campo limpo não pergunta; sobra o da Bia");
});

/** Abre o compositor da Ágora que está na tela e deixa a pessoa escrevendo nele. */
function writePost(text) {
  composer.expandInlineComposer();
  const field = doc.getElementById("inline-topic-body");
  field.focus();
  field.value = text;
  field.dispatchEvent({ type: "input", target: field });
  return field;
}

/** Desenha a Ágora de verdade, com o compositor dela. */
async function openHome() {
  await localAccount.ensureLocalAccount();
  await home.showHome("for-you");
  assert.ok(doc.getElementById("inline-topic-body"), "a Ágora tem compositor");
}

/** O campo é o mesmo, com o texto inteiro e o foco. */
function assertStillWriting(field, text) {
  assert.ok(doc.getElementById("inline-topic-body") === field, "o campo não foi trocado");
  assert.deepEqual([field.isConnected, field.value, doc.activeElement === field], [true, text, true]);
}

test("post novo no meio da digitação de um post não fecha o campo; ao recolher, a tela se atualiza", async () => {
  await openHome();
  const field = writePost("Mutirão de sáb");
  await holdRedraw();
  field.value += "ado, às 9 h";
  assertStillWriting(field, "Mutirão de sábado, às 9 h");
  mock.timers.enable({ apis: ["setTimeout"] });
  leave(field);
  mock.timers.tick(5000);
  mock.timers.reset();
  await drainMicrotasks();
  await cacheNode.getLocalPosts({ type: "topic" });
  assert.equal(field.isConnected, true, "ainda há texto por publicar");
  field.focus();
  composer.collapseInlineComposer();
  leave(field);
  assert.ok(await waitUntil(() => !field.isConnected), "recolheu: a tela se atualiza");
});

test("redesenho do próprio app que já tinha começado não leva o que a pessoa passou a escrever", async () => {
  await openHome();
  const late = home.showHome("for-you"); // como depois do pacto: a tela só é trocada quando os dados chegam
  const field = writePost("começou a escrever");
  await late;
  assertStillWriting(field, "começou a escrever");
});

test("com carteira, aviso de outra aba espera quem escreve um post; se a conta mudou, a tela é redesenhada", async (t) => {
  await wallet.saveJwk({ kty: "RSA", e: "AQAB", n: "carteira" });
  t.after(() => wallet.removeWallet());
  await openHome();
  let routed = 0;
  navigation.setRoute(async () => { routed += 1; });
  const field = writePost("em outra janela");
  await navigation.route();
  assert.equal(routed, 0);
  assertStillWriting(field, "em outra janela");
  await localAccount.createAdditionalAccount({ displayName: "Outra" });
  await navigation.route();
  assert.equal(routed, 1);
});

test("quem volta à Ágora com o foco num campo de outra tela vê a Ágora desenhada", async () => {
  await openHome();
  app().innerHTML = "<p>outra tela</p>";
  writeIn("p10", "vx_a");
  await home.showHome("for-you");
  assert.doesNotMatch(app().innerHTML, /outra tela/);
});
