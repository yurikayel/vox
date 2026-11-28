/**
 * @file Aba do perfil que o perfil não mostra (`?tab=lixo`, Salvos em perfil alheio, Sobre quando a barra não tem Sobre):
 * cai em Publicações, e a barra marca essa aba (classe `active` e `aria-current="page"`, só ela) com o mesmo conteúdo.
 * Antes, o `?tab=lixo` deixava a barra sem aba marcada e mostrava o conteúdo de Sobre. Cobre a primeira montagem
 * (`renderProfile`) e a troca de aba com o layout já montado (`showProfile`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl } from "./helpers/cov-t3-dom.mjs";
import { normalizeProfileTab, renderProfile } from "../client/js/render/profile-tabs.js";

const screens = await import("../client/js/app/screens-profile.js");
const localAccount = await import("../client/js/identity/index.js");

const realFetch = globalThis.fetch;
const ALHEIO = "vx_alheio_aba_invalida";

/** Abas da barra como `{ tab, current, active }`, na ordem. */
function abas(html) {
  const nav = /<nav class="profile-grid-tabs"[\s\S]*?<\/nav>/.exec(html)[0];
  return [...nav.matchAll(/<a [^>]*>/g)].map(([tag]) => ({
    tab: /data-tab="(\w+)"/.exec(tag)[1],
    current: /aria-current="page"/.test(tag),
    active: /class="[^"]*\bactive\b/.test(tag),
  }));
}

/** Monta o perfil pela primeira vez e devolve o HTML. */
function montar(address, isSelf, activeTab, opts = {}) {
  const main = { innerHTML: "" };
  renderProfile(main, address, [], isSelf, { activeTab, ...opts });
  return main.innerHTML;
}

/** Só a aba `tab` está ativa e anuncia `aria-current`. */
function soEstaMarcada(html, tab) {
  const lista = abas(html);
  assert.deepEqual(lista.filter((a) => a.active).map((a) => a.tab), [tab], "classe active só nela");
  assert.deepEqual(lista.filter((a) => a.current).map((a) => a.tab), [tab], "aria-current só nela");
}

test("aba desconhecida no próprio perfil marca Publicações e mostra as publicações, não o Sobre", () => {
  const html = montar("vx_dono_aba", true, "lixo");
  soEstaMarcada(html, "posts");
  assert.doesNotMatch(html, /profile-grid-about/, "o conteúdo não é o do Sobre");
});

test("aba desconhecida em perfil alheio também cai em Publicações", () => {
  const html = montar(ALHEIO, false, "lixo");
  soEstaMarcada(html, "posts");
  assert.doesNotMatch(html, /profile-grid-about/);
});

test("Salvos em perfil alheio cai em Publicações, e no próprio perfil marca Salvos", () => {
  soEstaMarcada(montar(ALHEIO, false, "saved"), "posts");
  soEstaMarcada(montar("vx_dono_aba", true, "saved"), "saved");
});

test("Sobre em perfil alheio sem a aba Sobre cai em Publicações; com a aba, marca Sobre", () => {
  const sem = montar(ALHEIO, false, "about");
  assert.equal(abas(sem).some((a) => a.tab === "about"), false, "a barra não tem a aba Sobre");
  soEstaMarcada(sem, "posts");
  assert.doesNotMatch(sem, /profile-grid-about/);
  const com = montar(ALHEIO, false, "about", { readme: "# oi" });
  soEstaMarcada(com, "about");
});

test("as abas que existem continuam marcando a si mesmas: Amizades (também por Seguidores), Voxels, Sobre legado", () => {
  soEstaMarcada(montar("vx_dono_aba", true, "following"), "following");
  soEstaMarcada(montar("vx_dono_aba", true, "followers"), "following");
  soEstaMarcada(montar("vx_dono_aba", true, "voxels"), "voxels");
  soEstaMarcada(montar("vx_dono_aba", true, "communities"), "about");
  soEstaMarcada(montar("vx_dono_aba", true, undefined), "posts");
});

test("normalizeProfileTab: o que o perfil não mostra vira posts", () => {
  assert.equal(normalizeProfileTab("lixo", true), "posts");
  assert.equal(normalizeProfileTab("", true), "posts");
  assert.equal(normalizeProfileTab("about", false, false), "posts");
  assert.equal(normalizeProfileTab("about", false, true), "about");
  assert.equal(normalizeProfileTab("starred", true, false), "posts", "o legado starred também respeita a barra");
  assert.equal(normalizeProfileTab("followers", false), "followers");
});

/** Perfil já montado com a barra de `tabs` (a ativa inicial é Publicações); devolve as abas, o conteúdo e `trocar`. */
async function perfilMontado(tabs, isSelf) {
  await localAccount.ensureLocalAccount();
  const me = isSelf ? await localAccount.getRouteId() : ALHEIO;
  screens.invalidateProfileCache();
  const slot = makeEl();
  const els = Object.fromEntries(tabs.map((tab) => [tab, makeEl({ dataset: { tab } })]));
  els.posts.classList.add("active");
  els.posts.attrs["aria-current"] = "page";
  const nav = makeEl();
  nav.querySelectorAll = () => Object.values(els);
  const layout = makeEl();
  layout.querySelector = (sel) => (sel === "#profile-tab-content" ? slot : sel === ".profile-grid-tabs" ? nav : null);
  const { document } = installDom({ ids: { "app-root": makeEl(), "app-main": makeEl() } });
  document.querySelector = (sel) => (sel === `.profile-grid-layout[data-profile-address="${me}"]` ? layout : null);
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  globalThis.location = { hash: "#/", origin: "https://vox.test", pathname: "/" };
  return { els, slot, trocar: (tab) => screens.showProfile(me, tab) };
}

/** A aba `tab` é a única ativa e a única com `aria-current="page"`. */
function soEstaAtiva(els, tab) {
  for (const [nome, el] of Object.entries(els)) {
    assert.equal(el.classList.contains("active"), nome === tab, `${nome}: classe active`);
    assert.equal(el.attrs["aria-current"], nome === tab ? "page" : undefined, `${nome}: aria-current`);
  }
}

test("troca de aba para uma aba desconhecida marca Publicações e mostra as publicações", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "voxels", "saved", "about"], true);
    await trocar("about");
    soEstaAtiva(els, "about");
    await trocar("lixo");
    soEstaAtiva(els, "posts");
    assert.doesNotMatch(slot.innerHTML, /profile-grid-about/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("troca em perfil alheio: saved e about, que a barra não tem, caem em Publicações", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "voxels"], false);
    await trocar("following");
    soEstaAtiva(els, "following");
    await trocar("saved");
    soEstaAtiva(els, "posts");
    await trocar("following");
    await trocar("about");
    soEstaAtiva(els, "posts");
    assert.doesNotMatch(slot.innerHTML, /profile-grid-about/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("troca para Seguidores marca Amizades e mantém o conteúdo de Seguidores", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "voxels"], true);
    await trocar("followers");
    soEstaAtiva(els, "following");
    assert.match(slot.innerHTML, /Seguidores/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("a permissão não depende da barra: Salvos em perfil alheio cai em Publicações mesmo que a barra tenha a aba", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "saved"], false);
    await trocar("saved");
    soEstaAtiva(els, "posts");
    assert.doesNotMatch(slot.innerHTML, /profile-grid-saved|Salvos/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("sem a barra de abas no layout, a troca mostra o conteúdo da aba pedida", async () => {
  try {
    const { slot, trocar } = await perfilMontado(["posts", "following"], true);
    const layoutSemBarra = globalThis.document.querySelector(`.profile-grid-layout[data-profile-address="${await localAccount.getRouteId()}"]`);
    const original = layoutSemBarra.querySelector;
    layoutSemBarra.querySelector = (sel) => (sel === ".profile-grid-tabs" ? null : original(sel));
    await trocar("followers");
    assert.match(slot.innerHTML, /Seguidores/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("troca para starred com a lista vazia: Sobre mantém o aviso de nenhum post favoritado", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "voxels", "saved", "about"], true);
    await trocar("starred");
    soEstaAtiva(els, "about");
    assert.match(slot.innerHTML, /profile-grid-about/);
    assert.match(slot.innerHTML, /Nenhum post favoritado/);
    assert.doesNotMatch(slot.innerHTML, /Nenhuma comunidade/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});

test("troca para communities com a lista vazia: Sobre mantém o aviso de nenhuma comunidade", async () => {
  try {
    const { els, slot, trocar } = await perfilMontado(["posts", "following", "voxels", "saved", "about"], true);
    await trocar("communities");
    soEstaAtiva(els, "about");
    assert.match(slot.innerHTML, /Nenhuma comunidade/);
    assert.doesNotMatch(slot.innerHTML, /Nenhum post favoritado/);
  } finally {
    globalThis.fetch = realFetch;
    screens.invalidateProfileCache();
  }
});
