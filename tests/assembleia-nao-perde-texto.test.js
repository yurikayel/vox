/**
 * @file Novidade da rede enquanto alguém escreve na assembleia: a convocação e o motivo do voto ficam no lugar, e a tela só é
 * redesenhada quando a pessoa termina ou envia.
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
Object.defineProperty(FakeElement.prototype, "defaultValue", { get() { return this.getAttribute("value") ?? ""; } });
Object.defineProperty(FakeElement.prototype, "defaultChecked", { get() { return this.hasAttribute("checked"); } });

const doc = installFakeDom();
const { renderAssemblyPanel } = await import("../client/js/render/assembly-panel.js");
const actions = await import("../client/js/app/init-social-actions.js");
const sync = await import("../client/js/app/init-network-sync.js");
const navigation = await import("../client/js/app/navigation.js");
const events = await import("../client/js/peers-events.js");
const moderation = await import("../client/js/moderation.js");
const cacheNode = await import("../client/js/cache-node.js");

const app = () => doc.querySelector("#app-root") || mount(doc, '<div id="app-root"></div>');
const drawn = () => app().innerHTML !== "";

/** Desenha o painel de quem modera, com uma votação aberta em que a pessoa já tinha justificado um bloqueio. */
function panel() {
  const agendaItem = { id: "pauta_1", title: "Reforma da quadra", counts: { yes: 0, no: 0, abstain: 0, block: 1 }, blockReasons: [], myVote: { choice: "block", blockReason: "motivo antigo" } };
  const item = {
    convocacao: { id: "asm_1", communityId: "praca", title: "Assembleia", eventAt: Date.now(), assemblyClosesAt: Date.now() + 1e8 },
    voteSummary: { items: [agendaItem] },
  };
  const slot = mount(doc, "<div data-assembly-slot></div>");
  slot.innerHTML = renderAssemblyPanel({ communityId: "praca", items: [item], isMod: true, canRespond: true });
  return slot;
}

/** Chega um post novo; volta quando o app já decidiu esperar (o cartão de conta bloqueada, usado de sinal, saiu). */
async function newPostHeld() {
  const signal = mount(doc, `<article data-id="sinal_${Math.random()}"><header><a href="#/u/vx_sinal">Nome</a></header></article>`);
  moderation.blockUser("vx_sinal");
  newPost();
  assert.ok(await waitUntil(() => !doc.contains(signal)), "o app esperou quem escreve");
  assert.equal(drawn(), false);
}

/** Chega um post novo. */
function newPost() {
  events.dispatchGossipPost({ id: "novo", type: "topic", title: "Feira", ts: Date.now(), communityId: "praca" });
}

/** Sai do campo, como um toque fora dele. */
function leave(field) {
  doc.activeElement = doc.body;
  field.dispatchEvent({ type: "focusout", target: field });
}

/** Sai do campo e deixa passar, no relógio simulado, bem mais do que o app espera: nada pode ser redesenhado. */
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

test.beforeEach(() => {
  doc.body.replaceChildren();
  doc.activeElement = doc.body;
  globalThis.location = { hash: "#/c/praca?tab=governance", search: "", origin: "https://vox.exemplo", pathname: "/" };
  app();
});

for (const [nome, seletor] of [["o título da convocação", "#assembly-title"], ["o motivo do voto", "[name=blockReason]"]]) {
  test(`post novo espera ${nome} e a tela se redesenha quando a pessoa termina`, async () => {
    const field = panel().querySelector(seletor);
    const before = field.value;
    field.focus();
    field.value = "em escrita";
    await newPostHeld();
    await leaveAndExpectNoRedraw(field);
    assert.deepEqual([doc.contains(field), field.value], [true, "em escrita"]);
    field.value = before;
    field.focus();
    leave(field);
    assert.ok(await waitUntil(drawn));
  });
}

test("texto mudado e sem foco também segura o redesenho pedido pela própria tela", async () => {
  const field = panel().querySelector("#assembly-title");
  const ask = () => navigation.holdRedraw(() => {}, "[data-assembly-form]");
  assert.equal(ask(), false, "nada escrito: pode desenhar");
  field.value = "em escrita";
  assert.equal(ask(), true);
  assert.equal(navigation.holdRedraw(() => {}, "#form-inline-topic"), false, "o pedido que só cuida do post não muda");
});

test("caixa marcada na convocação também conta como escrita", async () => {
  panel().querySelector("[name=ritualRule]").checked = true;
  await newPostHeld();
});

test("painel aberto sem nada escrito, com motivo de voto já assinado, não segura a tela", async () => {
  panel();
  newPost();
  assert.ok(await waitUntil(drawn));
});
