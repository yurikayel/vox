/**
 * @file Matriz de comunidades no MVP, nas duas posições da flag `communityCreate`.
 *
 * Com a flag desligada, criar comunidade é recusado (tela pausada, nada gravado nem espalhado),
 * mas entrar, ler, postar, votar e sair continuam valendo. Com a flag ligada, criar funciona.
 * O valor de produção da flag não é decidido aqui: o teste cobre as duas posições.
 */
import "./setup.js";
import { contaEntrou } from "./helpers/conta-entrou.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, withToasts, settle } from "./helpers/cov-t2-dom.mjs";
import { ligaAparelho } from "./helpers/aparelho-ligado.mjs";

ligaAparelho(); // com outro aparelho ligado, o aviso é o de publicado

const chamadasDeRede = [];
globalThis.fetch = async (url) => {
  if (!String(url).includes("gateways.json")) chamadasDeRede.push(String(url));
  if (String(url).includes("gateways.json")) {
    const data = JSON.parse(readFileSync(new URL("../client/config/gateways.json", import.meta.url), "utf8"));
    return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) };
  }
  throw new Error("offline");
};

const sc = await import("../client/js/app/screens-community.js");
const cc = await import("../client/js/app/compose-community.js");
const ct = await import("../client/js/app/compose-topic.js");
const vote = await import("../client/js/app/screens-vote.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");
const navigation = await import("../client/js/app/navigation.js");
const featureFlags = await import("../client/js/feature-flags.js");
const i18n = await import("../client/js/i18n-pt-br.js");

navigation.setRoute(async () => {});

/** Liga ou desliga a flag e devolve a função que restaura o padrão. */
function setCreate(on) {
  featureFlags.applyFlags({ flags: { communityCreate: on } });
  return () => featureFlags.applyFlags({});
}

async function account() {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  contaEntrou();
  return localAccount.getRouteId();
}

function shell() {
  const doc = installFakeDom();
  doc.add("div", { id: "app-root" });
  const main = doc.add("main", { id: "app-main" });
  return { doc, main };
}

function formCriar() {
  const { doc, main } = shell();
  const f = (id, over = {}) => doc.add("input", { id, ...over });
  return {
    doc, main, form: doc.add("form", { id: "form-compose-community" }),
    id: f("comm-id", { value: "Bairro-Novo" }), title: f("comm-title", { value: "Bairro Novo" }),
    category: f("comm-category", { value: "" }), desc: f("comm-desc", { value: "Descrição" }),
    type: f("comm-type", { value: "" }), quarantine: f("comm-new-key-quarantine", { checked: true }),
    url: f("comm-photo-url", { value: "" }), file: f("comm-photo-file"),
    preview: doc.add("div", { id: "comm-photo-preview" }), submit: doc.add("button", { id: "btn-submit-comm" }),
  };
}

const existente = (id) => cacheNode.saveLocalPost({
  id: `c_${id}`, type: "community", communityId: id, title: `Com ${id}`, author: "vx_dono_mx", createdAt: 1,
});

/** Tudo o que criar comunidade deixaria no aparelho ou na rede. */
async function rastroDeCriacao() {
  return { comunidades: (await cacheNode.getLocalPosts({ type: "community" })).length, rede: chamadasDeRede.length };
}

for (const ligada of [false, true]) {
  const rotulo = `communityCreate=${ligada}`;

  test(`[${rotulo}] entrar, ler e sair da comunidade existente continuam funcionando`, async () => {
    const restore = setCreate(ligada);
    try {
      const me = await account();
      await existente("ativa-mx");
      const { doc, main } = shell();
      const join = doc.add("button", { id: "btn-join-comm", parent: main });
      await sc.showCommunity("ativa-mx", "posts");
      assert.match(main.innerHTML, /Com ativa-mx/, "ler: página da comunidade monta");
      const entrou = await withToasts(doc, async () => { join.fire("click"); });
      assert.deepEqual(entrou, [i18n.joinedToast]);
      const mems = await cacheNode.getLocalPosts({ type: "membership", communityId: "ativa-mx" });
      assert.equal(mems.length, 1);
      assert.match(mems[0].id, new RegExp(`^mem_ativa-mx_${me}`));
    } finally { restore(); }
  });

  test(`[${rotulo}] sair da comunidade continua funcionando`, async () => {
    const restore = setCreate(ligada);
    try {
      const me = await account();
      await existente("saida-mx");
      await cacheNode.saveLocalPost(await localAccount.signPayload({ id: `mem_saida-mx_${me}`, type: "membership", communityId: "saida-mx", joinedAt: 1 }));
      const { doc, main } = shell();
      const leave = doc.add("button", { id: "btn-leave-comm", parent: main });
      const join = doc.add("button", { id: "btn-join-comm", parent: main });
      await sc.showCommunity("saida-mx", "posts");
      join.fire("click");
      const saiu = await withToasts(doc, async () => { leave.fire("click"); });
      assert.deepEqual(saiu, [i18n.leftToast]);
      assert.equal((await cacheNode.getLocalPosts({ type: "membership_leave", communityId: "saida-mx" })).length, 1);
    } finally { restore(); }
  });

  test(`[${rotulo}] postar numa comunidade existente continua funcionando`, async () => {
    const restore = setCreate(ligada);
    try {
      await account();
      await existente("posta-mx");
      const { doc, main } = shell();
      const form = doc.add("form", { id: "form-compose-topic" });
      doc.add("input", { id: "topic-comm-id", value: "posta-mx" });
      doc.add("input", { id: "topic-title", value: "Pauta" });
      doc.add("textarea", { id: "topic-body", value: "Texto do post" });
      doc.add("input", { id: "topic-civic-tag", value: "[Pauta]" });
      doc.add("button", { id: "btn-submit-topic" });
      await ct.showComposeTopic("posta-mx");
      assert.ok(main);
      await withToasts(doc, async () => { form.fire("submit", { target: form }); await settle(40); });
      const topicos = await cacheNode.getLocalPosts({ type: "topic" });
      assert.equal(topicos.length, 1);
      assert.equal(topicos[0].communityId, "posta-mx");
    } finally { restore(); }
  });

  test(`[${rotulo}] votar numa proposta de comunidade existente continua funcionando`, async () => {
    const restore = setCreate(ligada);
    try {
      const me = await account();
      const proposta = { id: "prop_mx", communityId: "vota-mx" };
      const assinado = await vote.castGovernanceVote(proposta, me, "sim");
      assert.equal(assinado.choice, "yes");
      assert.deepEqual((await vote.loadProposalVotes("prop_mx")).map((v) => v.choice), ["yes"]);
    } finally { restore(); }
  });
}

test("[communityCreate=false] criar comunidade é recusado: tela pausada e nada gravado nem espalhado", async () => {
  const restore = setCreate(false);
  try {
    await account();
    const t = formCriar();
    chamadasDeRede.length = 0;
    await cc.showComposeCommunity();
    assert.match(t.main.innerHTML, new RegExp(featureFlags.disabledMessage("communityCreate")));
    assert.equal(t.form.listeners.submit, undefined, "formulário não é ligado quando pausado");
    assert.deepEqual(await rastroDeCriacao(), { comunidades: 0, rede: 0 });
  } finally { restore(); }
});

test("[communityCreate=false] flag desligada com o formulário já aberto: o envio é recusado", async () => {
  const restore = setCreate(true);
  try {
    await account();
    const t = formCriar();
    await cc.showComposeCommunity();
    featureFlags.applyFlags({ flags: { communityCreate: false } }); // kill-switch remoto chega com a tela aberta
    let toasts;
    chamadasDeRede.length = 0;
    toasts = await withToasts(t.doc, async () => { t.form.fire("submit", { target: t.form }); await settle(40); });
    assert.deepEqual(await rastroDeCriacao(), { comunidades: 0, rede: 0 }, "nada pode ser criado depois do desligamento");
    assert.ok(toasts.some((m) => m.includes(featureFlags.disabledMessage("communityCreate"))), "avisa que está pausado");
  } finally { restore(); }
});

test("[communityCreate=true] criar comunidade funciona", async () => {
  const restore = setCreate(true);
  try {
    await account();
    const t = formCriar();
    await cc.showComposeCommunity();
    let toasts;
    toasts = await withToasts(t.doc, async () => { t.form.fire("submit", { target: t.form }); await settle(40); });
    assert.deepEqual(toasts, ["Comunidade criada na rede!"]);
    const [salva] = await cacheNode.getLocalPosts({ type: "community", communityId: "bairro-novo" });
    assert.equal(salva.title, "Bairro Novo");
    globalThis.location.hash = "#/";
  } finally { restore(); }
});
