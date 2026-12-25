/**
 * @file Assembleia com duas contas no mesmo aparelho: a tela guarda o que a conta ativa escreve, e o texto de uma conta nunca fica na
 * tela nem é assinado por outra. Também prova a guarda do painel e a volta dos outros formulários.
 */
import "./setup.js";
import { contaNova } from "./helpers/conta-entrou.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

unrefLongTimers();
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
  const t = realSetInterval(...args);
  t.unref?.();
  return t;
};
globalThis.fetch = async () => { throw new Error("offline"); };
const kebab = (k) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
Object.defineProperties(FakeElement.prototype, {
  dataset: {
    get() {
      return new Proxy(this, {
        get: (el, k) => (typeof k === "string" ? el.getAttribute(kebab(k)) ?? undefined : undefined),
        set: (el, k, v) => { el.setAttribute(kebab(k), v); return true; },
      });
    },
  },
  parentElement: { get() { return this.parent; } }, // sem ele, os eventos do painel se ligam duas vezes: na página e no pai
  defaultValue: { get() { return this.getAttribute("value") ?? ""; } },
  defaultChecked: { get() { return this.hasAttribute("checked"); } },
});
FakeElement.prototype.replaceWith = function replaceWith(other) {
  const home = this.parent;
  other.parent?.removeChild(other);
  home.children = home.children.map((c) => (c === this ? other : c));
  other.parent = home;
  this.parent = null;
};

const doc = installFakeDom();
globalThis.location = { hash: "#/c/praca?tab=governance", search: "", origin: "https://vox.exemplo", pathname: "/" };
const cacheNode = await import("../client/js/cache-node.js");
const identity = await import("../client/js/identity/index.js");
const assembly = await import("../client/js/app/assembly-ui.js");
const wallet = await import("../client/js/wallet.js");
const sync = await import("../client/js/app/init-network-sync.js");
const { showCommunity } = await import("../client/js/app/screens-community.js");
sync.bindGossipSubscriptions();

/** Carteira guardada no aparelho: o endereço dela é o mesmo em todas as contas. */
const saveWallet = () => wallet.saveJwk({ kty: "RSA", e: "AQAB", n: "carteira-do-aparelho", d: "d", p: "p", q: "q", dp: "dp", dq: "dq", qi: "qi" });
test.afterEach(() => wallet.removeWallet());

// Nós se comparam com `===`: se `assert.equal` falha com eles, o Node descreve a página inteira e estoura a memória.
const reasons = () => doc.querySelectorAll("[data-assembly-form=vote] [name=blockReason]");
const votes = () => cacheNode.getLocalPosts({ type: "vote", communityId: "praca" });
const redraw = () => showCommunity("praca", "governance");
/** Pede o redesenho e espera o painel da assembleia novo ficar pronto. */
async function redrawAndWait() {
  const old = reasons()[0];
  assert.notEqual(await redraw(), false, "a tela foi redesenhada");
  assert.ok(await waitUntil(() => reasons().length === 2 && reasons()[0] !== old), "o painel novo apareceu");
}

/** Comunidade com a conta A na moderação e B participando, uma assembleia de dois itens e a tela aberta em Governança pela conta A. */
async function openAsA() {
  doc.body.replaceChildren();
  doc.activeElement = doc.body;
  mount(doc, '<div id="app-root"></div>');
  const a = await contaNova();
  const join = async (id) => cacheNode.saveLocalPost(await identity.signPayload({ id: `mem_praca_${id}`, type: "membership", communityId: "praca", joinedAt: Date.now() }));
  await cacheNode.saveLocalPost(await identity.signPayload({ id: "c_praca", type: "community", communityId: "praca", title: "Praça", visibility: "public", createdAt: 1 }));
  await join(a);
  await assembly.publishAssemblyConvocacao({ communityId: "praca", title: "Assembleia de dezembro", assemblyAgenda: "1. Quadra\n2. Feira", eventAt: Date.now() + 1e9 });
  const { routeId: b } = await identity.createAdditionalAccount({ displayName: "Bia" });
  await join(b);
  await identity.switchActiveAccount(a);
  await redraw();
  assert.ok(await waitUntil(() => reasons().length === 2), "as duas cédulas estão na tela");
  return { a, b };
}

test("quem escreve segura o redesenho do painel: a tela responde que esperou e o campo é o mesmo", async () => {
  await openAsA();
  const [field] = reasons();
  field.value = "texto de A";
  assert.equal(await redraw(), false, "`false` diz ao roteador para não mexer em foco nem em rolagem");
  assert.ok(reasons()[0] === field, "o campo é o mesmo");
  assert.equal(field.value, "texto de A");
});

for (const [onde, prepare] of [["", () => {}], [", com carteira no aparelho", saveWallet]]) test(`contas A, B, A na mesma página${onde}: cada texto fica protegido com a sua conta e nunca aparece na outra`, async () => {
  await prepare();
  const { a, b } = await openAsA();
  reasons()[0].value = "texto de A";
  await identity.switchActiveAccount(b);
  await redrawAndWait();
  assert.equal(reasons()[0].value, "", "B não vê o texto de A");

  reasons()[0].value = "texto de B";
  assert.equal(await redraw(), false, "o texto de B também segura a tela");
  assert.equal(reasons()[0].value, "texto de B");

  await identity.switchActiveAccount(a);
  await redrawAndWait();
  assert.equal(reasons()[0].value, "", "A não vê o texto de B");
});

test("conta trocada antes de a tela se redesenhar: o voto escrito pela outra é recusado e o painel refeito não o traz de volta", async () => {
  const { a, b } = await openAsA();
  await identity.switchActiveAccount(b);
  await redrawAndWait();
  await identity.switchActiveAccount(a);
  const form = doc.querySelector("[data-assembly-form=vote]");
  form.querySelector("[name=blockReason]").value = "texto de B";
  form.fields = { choice: "block", blockReason: "texto de B" };
  form.dispatchEvent({ type: "submit", target: form });
  const error = form.querySelector("[data-vote-error]");
  assert.ok(await waitUntil(() => !error.hidden));
  assert.match(error.textContent, /conta ativa mudou/);
  assert.deepEqual(await votes(), [], "nada foi assinado por A");

  await assembly.mountAssemblyPanel(form.closest("[data-assembly-slot]"), { communityId: "praca", meta: { owner: a } });
  assert.equal(reasons()[0].value, "");
});

test("com carteira no aparelho, a conta que entrou assina o próprio voto na primeira tentativa", async () => {
  await saveWallet();
  const { b } = await openAsA();
  reasons()[0].value = "texto de A";
  await identity.switchActiveAccount(b);
  await redrawAndWait();
  const form = doc.querySelector("[data-assembly-form=vote]");
  form.fields = { choice: "block", blockReason: "motivo de B" };
  form.dispatchEvent({ type: "submit", target: form });
  assert.ok(await waitUntil(async () => (await votes()).length === 1));
  assert.deepEqual((await votes()).map((v) => [v.author, v.blockReason]), [[b, "motivo de B"]]);
});

test("criar uma carteira no meio da escrita não apaga o texto: a conta é a mesma", async () => {
  await openAsA();
  const [field] = reasons();
  field.value = "texto de A";
  await saveWallet();
  assert.equal(await redraw(), false);
  assert.ok(reasons()[0] === field, "o campo é o mesmo");
  assert.equal(field.value, "texto de A");
});

test("refazer o painel devolve o formulário em escrita, menos o que foi enviado", async () => {
  const { a } = await openAsA();
  const [sent, other] = doc.querySelectorAll("[data-assembly-form=vote]");
  for (const form of [sent, other]) form.querySelector("[name=blockReason]").value = "em escrita";
  await assembly.mountAssemblyPanel(sent.closest("[data-assembly-slot]"), { communityId: "praca", meta: { owner: a }, sent });
  const [first, second] = doc.querySelectorAll("[data-assembly-form=vote]");
  assert.ok(first !== sent, "o formulário enviado é outro");
  assert.equal(first.querySelector("[name=blockReason]").value, "");
  assert.ok(second === other, "o formulário em escrita é o mesmo");
  assert.equal(second.querySelector("[name=blockReason]").value, "em escrita");
});
