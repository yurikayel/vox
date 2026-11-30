/**
 * @file O perfil e a consulta Pix não desenham depois de a pessoa já ter ido para outra rota, e duas trocas de aba do perfil
 * na MESMA rota não se atropelam. `showProfile` esperava a rede e, quando ela voltava, limpava `#app-main` e pintava o perfil
 * por cima da tela nova; clicando em duas abas em sequência, a carga mais lenta terminava por último e desenhava a aba antiga
 * por cima da nova. Agora cada chamada captura o escopo da rota antes do 1º `await` (`getRouteScope` + `routeLeft`) e o
 * perfil ainda usa uma época (`createViewEpoch`) que só deixa a última chamada desenhar.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl } from "./helpers/cov-t3-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import * as navegacao from "../client/js/app/navigation.js";
import { createScope } from "../client/js/shared/signals.js";

const screens = await import("../client/js/app/screens-profile.js");
const lookups = await import("../client/js/app/profile-screen-lookups.js");
const localAccount = await import("../client/js/identity/index.js");

const { getRouteScope, setRouteScope } = navegacao;
const realFetch = globalThis.fetch;
const locationAntes = globalThis.location;
const AVISO = '<p id="aviso-outra-tela">A tela da outra rota.</p>';

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.location = locationAntes;
  setRouteScope(null);
  screens.invalidateProfileCache();
});

/** O que `routeImpl` faz ao começar uma rota nova: descarta o escopo da anterior e abre o seguinte. */
function trocaDeRota() {
  getRouteScope()?.dispose();
  setRouteScope(createScope());
}

/** `fetch` que registra as chamadas e as segura em portões, na ordem em que a tela os pede. */
function redeComPortoes() {
  const portoes = [];
  const chamadas = { n: 0 };
  globalThis.fetch = async () => {
    chamadas.n += 1;
    const meu = portoes.at(-1);
    if (meu) await meu.promessa;
    throw new Error("sem rede");
  };
  return {
    chamadas,
    /** Abre um portão novo: as chamadas feitas dali em diante esperam por ele. */
    novoPortao() {
      let solta;
      const promessa = new Promise((r) => { solta = r; });
      portoes.push({ promessa, solta });
      return solta;
    },
  };
}

async function contaLocal() {
  await localAccount.ensureLocalAccount();
  return localAccount.getRouteId();
}

test("a) perfil: a rota muda enquanto a carga espera a rede, e o perfil não é desenhado por cima da tela nova", async () => {
  globalThis.location = { hash: "#/u/x", origin: "https://vox.test", pathname: "/" };
  const me = await contaLocal();
  const main = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main } });
  setRouteScope(createScope());
  const rede = redeComPortoes();
  const solta = rede.novoPortao();
  const montagem = screens.showProfile(me, "posts");
  await waitUntil(() => rede.chamadas.n >= 1);
  assert.ok(rede.chamadas.n >= 1, "o perfil está esperando a rede");
  trocaDeRota();
  main.innerHTML = AVISO;
  solta();
  await montagem;
  assert.equal(main.innerHTML, AVISO, "o perfil de uma rota deixada não limpa nem pinta a tela nova");
});

test("b) perfil: a rota já mudou quando ele sai do 1º await, então nem o casco nem o carregando são desenhados", async () => {
  const me = await contaLocal();
  const main = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main } });
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  const montagem = screens.showProfile(me, "posts");
  trocaDeRota();
  main.innerHTML = AVISO;
  await montagem;
  assert.equal(main.innerHTML, AVISO);
});

test("c) perfil sem troca de rota desenha o perfil (controle)", async () => {
  globalThis.location = { hash: "#/u/x", origin: "https://vox.test", pathname: "/" };
  const me = await contaLocal();
  const main = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main } });
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  await screens.showProfile(me, "posts");
  assert.match(main.innerHTML, /id="profile-tab-content"/);
});

/** Perfil já montado, com a barra de abas e o conteúdo da aba; `escritas` guarda tudo o que foi escrito no conteúdo. */
function perfilMontado(me) {
  const escritas = [];
  const slot = makeEl();
  Object.defineProperty(slot, "innerHTML", { get: () => escritas.at(-1) ?? "", set: (v) => escritas.push(v), configurable: true });
  const abas = ["posts", "following", "about"].map((tab) => makeEl({ dataset: { tab } }));
  const nav = makeEl();
  nav.querySelectorAll = () => abas;
  const layout = makeEl();
  layout.querySelector = (sel) => (sel === "#profile-tab-content" ? slot : sel === ".profile-grid-tabs" ? nav : null);
  const { document } = installDom({ ids: { "app-root": makeEl(), "app-main": makeEl() } });
  document.querySelector = (sel) => (sel === `.profile-grid-layout[data-profile-address="${me}"]` ? layout : null);
  return { escritas };
}

test("d) duas trocas de aba na mesma rota: a carga mais lenta, que termina por último, não desenha a aba antiga por cima da nova", async () => {
  globalThis.location = { hash: "#/u/x", origin: "https://vox.test", pathname: "/" };
  const me = await contaLocal();
  screens.invalidateProfileCache();
  const { escritas } = perfilMontado(me);
  setRouteScope(createScope());
  const rede = redeComPortoes();
  const soltaA = rede.novoPortao();
  const abaA = screens.showProfile(me, "about"); // a 1ª aba pedida: a rede dela fica presa
  await waitUntil(() => rede.chamadas.n >= 1);
  const soltaB = rede.novoPortao();
  const abaB = screens.showProfile(me, "posts"); // a 2ª aba, pedida depois: ela termina antes
  soltaB();
  await abaB;
  const depoisDaB = escritas.length;
  soltaA();
  await abaA;
  assert.equal(depoisDaB, 1, "a aba mais nova desenhou uma vez");
  assert.equal(escritas.length, 1, "a aba antiga, que terminou por último, não escreveu por cima");
});

test("e) uma troca de aba sem concorrência desenha uma vez (controle)", async () => {
  globalThis.location = { hash: "#/u/x", origin: "https://vox.test", pathname: "/" };
  const me = await contaLocal();
  screens.invalidateProfileCache();
  const { escritas } = perfilMontado(me);
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  await screens.showProfile(me, "posts");
  assert.equal(escritas.length, 1);
});

test("f) a rota muda enquanto a troca de aba espera: o conteúdo antigo não é escrito", async () => {
  globalThis.location = { hash: "#/u/x", origin: "https://vox.test", pathname: "/" };
  const me = await contaLocal();
  screens.invalidateProfileCache();
  const { escritas } = perfilMontado(me);
  setRouteScope(createScope());
  const rede = redeComPortoes();
  const solta = rede.novoPortao();
  const troca = screens.showProfile(me, "about");
  await waitUntil(() => rede.chamadas.n >= 1);
  trocaDeRota();
  solta();
  await troca;
  assert.equal(escritas.length, 0, "saiu da rota: nada é escrito no conteúdo da aba");
});

test("g) consulta Pix: a rota já mudou quando ela sai do 1º await, então nem o casco nem o resultado são desenhados", async () => {
  const main = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main } });
  setRouteScope(createScope());
  const montagem = lookups.showPixLookup("alguem@pix.test");
  trocaDeRota();
  main.innerHTML = AVISO;
  await montagem;
  assert.equal(main.innerHTML, AVISO);
});

test("h) consulta Pix sem troca de rota desenha o resultado (controle)", async () => {
  const main = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main } });
  setRouteScope(createScope());
  await lookups.showPixLookup("alguem@pix.test");
  assert.notEqual(main.innerHTML, "");
  assert.doesNotMatch(main.innerHTML, /aviso-outra-tela/);
});
