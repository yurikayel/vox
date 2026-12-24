/**
 * @file Página da comunidade: capa (nome, pessoas, uma ação principal), folha "Mais" e abas presas ao rolar.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, settle } from "./helpers/cov-t2-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import { readCss, ruleBody } from "./helpers/css-contrato.js";
import * as render from "../client/js/render.js";

globalThis.fetch = async () => { throw new Error("offline"); };

const sc = await import("../client/js/app/screens-community.js");
const data = await import("../client/js/app/community-data.js");
const controls = await import("../client/js/app/community-controls.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");

const META = { id: "centro", title: "Moradores do Centro", description: "Avisos da quadra.", owner: "vx_dona", category: "Bairro", memberCount: 214, createdAt: 1729000000000 };
const DIA = 24 * 60 * 60 * 1000;

/** HTML da página inteira para quem vê com `opts`. */
function pagina(opts = {}, meta = META) {
  const main = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  render.renderCommunity(main, "centro", [], meta, { activeTab: "posts", ...opts });
  return main.innerHTML;
}

/** Trecho do HTML entre dois marcos. */
const trecho = (html, de, ate) => html.slice(html.indexOf(de), html.indexOf(ate, html.indexOf(de)));
const capa = (html) => trecho(html, "<header class=\"community-vox-header", "</header>");
const mais = (html) => trecho(html, "<dialog", "</dialog>");

test("capa: nome, pessoas e uma ação principal conforme quem vê", () => {
  const visita = capa(pagina());
  assert.match(visita, /<h1 class="community-vox-name">Moradores do Centro<\/h1>/);
  assert.match(visita, /214 pessoas · Aberta</);
  assert.match(visita, /id="btn-join-comm"[^>]*>Entrar</);
  assert.doesNotMatch(visita, /Novo post/);
  const membro = capa(pagina({ isMember: true }));
  assert.match(membro, /214 pessoas · Aberta · Você é membro/);
  assert.match(membro, /href="#\/compose\/topic\?c=centro"/);
  assert.doesNotMatch(membro, /btn-join-comm/);
  assert.match(capa(pagina({ isMember: true, isMod: true })), /Você modera/);
  assert.match(capa(pagina({}, { ...META, memberCount: 1 })), />1 pessoa · /);
});

test("capa: em canal, quem participa e não modera não ganha botão que não funciona", () => {
  const html = capa(pagina({ isMember: true }, { ...META, postingMode: "mods" }));
  assert.doesNotMatch(html, /community-vox-join-pill/);
  assert.match(html, /só a moderação publica/);
});

test("Mais: cada ação aparece só para quem pode usá-la", () => {
  const visita = mais(pagina());
  assert.match(visita, /btn-whatsapp-comm/);
  assert.doesNotMatch(visita, /btn-leave-comm|input-comm-photo-file|btn-channel-mode|btn-toggle-comm-quarantine/);
  assert.match(mais(pagina({ isMember: true, routeId: "vx_ana" })), /btn-leave-comm/);
  const dona = mais(pagina({ isMember: true, isMod: true, routeId: "vx_dona" }));
  assert.match(dona, /input-comm-photo-file[\s\S]*btn-channel-mode[\s\S]*btn-toggle-comm-quarantine/);
  assert.doesNotMatch(dona, /btn-leave-comm/, "quem é dono continua membro mesmo depois de sair: o botão não faria nada");
});

test("ficha: dono, categoria, idioma e data ficam em Sobre", () => {
  const sobre = trecho(pagina(), "<details", "</details>");
  for (const parte of ["Sobre", "#/u/vx_dona", "Bairro", "Português", "2024"]) assert.ok(sobre.includes(parte), parte);
});

test("abas: tablist com quatro abas, uma escolhida, e só o painel dela visível", () => {
  const html = pagina({ activeTab: "governance" });
  assert.match(html, /role="tablist"/);
  const abas = [...html.matchAll(/<a [^>]*role="tab"[^>]*>([^<]+)/g)];
  assert.deepEqual(abas.map((a) => a[1].trim()), ["Tópicos", "Feira", "Governança", "Membros"]);
  assert.deepEqual(abas.map((a) => /aria-selected="true"/.test(a[0])), [false, false, true, false]);
  assert.deepEqual(abas.map((a) => /tabindex="0"/.test(a[0])), [false, false, true, false]);
  const paineis = [...html.matchAll(/<div [^>]*role="tabpanel"[^>]*>/g)].map((p) => p[0]);
  assert.deepEqual(paineis.map((p) => / hidden/.test(p)), [true, true, false, true]);
  for (const [i, aba] of abas.entries()) assert.ok(paineis[i].includes(`id="${/aria-controls="([^"]+)"/.exec(aba[0])[1]}"`));
  assert.match(trecho(html, 'id="comm-panel-governance"', 'id="comm-panel-members"'), /data-assembly-slot/, "o painel da assembleia continua na aba");
});

test("voto que falta: losango com texto na aba e aviso na capa que leva à votação", () => {
  const html = pagina({ isMember: true, pendingVote: { id: "p 1", closesAt: Date.now() + 3 * DIA + 5000 } });
  assert.match(trecho(html, 'id="comm-tab-governance"', "</a>"), /uma votação espera o seu voto/);
  assert.match(capa(html), /Falta você\.[\s\S]*encerra em 3 dias[\s\S]*#\/c\/centro\/proposal\/p%201/);
  assert.doesNotMatch(pagina({ isMember: true }), /Falta você|espera o seu voto/);
});

test("voto que falta: vale para quem participa, em votação aberta, até votar", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  const eu = await localAccount.getRouteId();
  const agora = Date.now();
  const p = { id: "p1", type: "governance-proposal", communityId: "voto-x", author: "vx_dona", createdAt: agora - DIA, closesAt: agora + DIA };
  await cacheNode.saveLocalPost(p);
  await cacheNode.saveLocalPost({ id: "m1", type: "membership", communityId: "voto-x", author: eu, joinedAt: agora - 2 * DIA });
  assert.equal((await data.findPendingVote("voto-x", [p], eu, true))?.id, "p1");
  assert.equal(await data.findPendingVote("voto-x", [p], eu, false), null, "visitante");
  assert.equal(await data.findPendingVote("voto-x", [{ ...p, closesAt: agora - 1 }], eu, true), null, "encerrada");
  await cacheNode.saveLocalPost({ id: "v1", type: "governance-vote", proposalId: "p1", communityId: "voto-x", author: eu, choice: "yes", ts: agora });
  assert.equal(await data.findPendingVote("voto-x", [p], eu, true), null, "já votou");
});

/** Página montada no DOM falso, com as quatro abas ligadas; devolve abas, conteúdo e o que foi para o histórico. */
async function paginaLigada(id) {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  await cacheNode.saveLocalPost({ id: `c_${id}`, type: "community", communityId: id, title: id, author: "vx_dona", createdAt: 1 });
  const doc = installFakeDom();
  const main = doc.add("main", { id: "app-main" });
  const page = doc.add("div", { cls: "community-vox-page", dataset: { communityId: id }, parent: main });
  const nav = doc.add("div", { cls: "community-vox-nav", parent: page });
  const abas = ["posts", "listings", "governance", "members"].map((tab) => {
    const el = doc.add("a", { parent: nav, dataset: { tab } });
    el.setAttribute("role", "tab");
    el.setAttribute("href", `#/c/${id}?tab=${tab}`);
    el.setAttribute("aria-selected", String(tab === "posts"));
    return el;
  });
  const slot = doc.add("div", { id: "community-tab-content", parent: page });
  const historico = [];
  globalThis.history = { pushState: (_s, _t, url) => historico.push(["push", url]), replaceState: (_s, _t, url) => historico.push(["replace", url]) };
  sc.bindCommunityTabs(page, id);
  const escolhida = () => abas.filter((a) => a.getAttribute("aria-selected") === "true").map((a) => a.dataset.tab).join();
  return { doc, page, nav, abas, slot, historico, escolhida };
}

test("abas: setas, Home e End trocam a aba e levam o foco, sem encher o histórico", async () => {
  const { nav, abas, historico, escolhida } = await paginaLigada("teclado");
  let atual = abas[0];
  for (const [key, esperada] of [["ArrowRight", "listings"], ["End", "members"], ["ArrowRight", "posts"], ["ArrowLeft", "members"], ["Home", "posts"]]) {
    nav.fire("keydown", { key, target: atual });
    assert.equal(escolhida(), esperada, key);
    atual = abas.find((a) => a.dataset.tab === esperada);
    assert.equal(atual.focused, true);
    assert.equal(atual.getAttribute("tabindex"), "0");
  }
  assert.ok(historico.every(([modo]) => modo === "replace"));
  nav.fire("keydown", { key: "ArrowLeft", altKey: true, target: atual });
  assert.equal(escolhida(), "posts", "Alt + seta é do navegador");
  await settle();
});

test("abas: trocas rápidas terminam na última escolhida, e o conteúdo volta com busca e ordem ligadas", async () => {
  const { doc, page, nav, abas, slot, historico } = await paginaLigada("rapidas");
  const busca = doc.add("input", { id: "input-comm-topic-search", parent: page });
  nav.fire("click", { target: abas[2] });
  nav.fire("click", { target: abas[0] });
  await waitUntil(() => slot.innerHTML);
  await settle();
  assert.match(slot.innerHTML, /id="comm-panel-posts"[^>]*tabindex="0">\s*</);
  assert.match(slot.innerHTML, /id="comm-panel-governance"[^>]* hidden/);
  assert.equal(busca.listeners.input?.length, 1);
  assert.deepEqual(historico.map(([modo]) => modo), ["push", "push"]);
});

test("entrar refaz a página inteira: a capa deixa de oferecer Entrar", async () => {
  const { doc, slot } = await paginaLigada("entrada");
  const main = doc.getElementById("app-main");
  doc.add("div", { id: "app-root" });
  controls.remountCommunity("entrada");
  await sc.showCommunity("entrada");
  assert.equal(slot.innerHTML, "", "a página velha não recebe só o painel");
  assert.match(main.innerHTML, /community-vox-header/);
});

test("Mais: o botão abre a folha, e tocar numa ação ou fora dela fecha", () => {
  const doc = installFakeDom();
  const botao = doc.add("button", { id: "btn-comm-mais" });
  const folha = doc.add("dialog", { id: "comm-mais" });
  const acao = doc.add("button", { parent: folha });
  const texto = doc.add("p", { parent: folha });
  const chamadas = [];
  folha.showModal = () => chamadas.push("abre");
  folha.close = () => chamadas.push("fecha");
  controls.bindCommunityMoreSheet(doc);
  botao.fire("click");
  folha.fire("click", { target: texto });
  folha.fire("click", { target: acao });
  folha.fire("click", { target: folha });
  assert.deepEqual(chamadas, ["abre", "fecha", "fecha"]);
});

test("CSS: as abas prendem logo abaixo da barra do topo e têm alvo de 44 px", () => {
  const css = readCss("style.css");
  assert.match(ruleBody(css, ".community-vox-nav"), /position:\s*sticky[\s\S]*top:\s*var\(--agora-topbar-h\)/);
  for (const alvo of [".community-vox-aba", ".community-vox-acao", ".community-vox-mais-item"]) {
    assert.match(ruleBody(css, alvo), /min-height:\s*(44|5\d)px/, alvo);
  }
});
