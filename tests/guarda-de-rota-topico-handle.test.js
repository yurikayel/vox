/**
 * @file O tópico e a busca de handle não desenham (nem redirecionam) depois de a pessoa já ter ido para outra rota. As duas
 * telas esperam a rede e, quando ela voltava, limpavam `#app-main` e pintavam por cima da tela nova; a busca de handle ainda
 * fazia `location.hash = #/u/<dono>` e arrastava a pessoa de volta para um perfil que ela não pediu. Agora cada uma captura o
 * escopo da rota antes do 1º `await` e o confere depois de cada espera (`getRouteScope` + `routeLeft`, como a home).
 */
import "./setup.js";
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/cov-t1-dom.mjs";
import * as navegacao from "../client/js/app/navigation.js";
import { createScope } from "../client/js/shared/signals.js";
import * as handles from "../client/js/handles.js";
import { __resetGatewayConfigForTests } from "../client/js/graphql-gateway.js";

const { showTopic } = await import("../client/js/app/community-topic-screen.js");
const { showHandleLookup } = await import("../client/js/app/profile-screen-lookups.js");

const { getRouteScope, setRouteScope } = navegacao;
const dom = installFakeDom();
const realFetch = globalThis.fetch;
const locationAntes = globalThis.location;
const AVISO = '<p id="aviso-outra-tela">A tela da outra rota.</p>';

beforeEach(() => {
  __resetGatewayConfigForTests();
  globalThis.location = { hash: "#/busca" };
});

afterEach(() => {
  __resetGatewayConfigForTests();
  globalThis.fetch = realFetch;
  globalThis.location = locationAntes;
  setRouteScope(null);
  dom.reset();
});

/** O que `routeImpl` faz ao começar uma rota nova: descarta o escopo da anterior e abre o seguinte. */
function trocaDeRota() {
  getRouteScope()?.dispose();
  setRouteScope(createScope());
}

/** Rede que não responde até `soltar()`, e então falha (as telas caem no cache ou no que têm de reserva). */
function redeTravada() {
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  globalThis.fetch = async () => { await portao; throw new Error("rede caiu"); };
  return soltar;
}

/** Espera o `fetch` ser chamado (a tela já está esperando a rede). */
async function esperaAteChamar(chamadas) {
  for (let i = 0; i < 200 && !chamadas(); i += 1) await new Promise((r) => setImmediate(r));
}

test("a) busca de handle: a rota muda enquanto o fetch espera, e a busca não redireciona nem desenha por cima da tela nova", async () => {
  handles.cacheHandleMapping("maria", "vx_dona_da_maria");
  setRouteScope(createScope());
  let chamado = false;
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  globalThis.fetch = async () => { chamado = true; await portao; throw new Error("rede caiu"); };
  const busca = showHandleLookup("maria");
  await esperaAteChamar(() => chamado);
  assert.equal(chamado, true, "a busca está esperando a rede");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  globalThis.location.hash = "#/vote";
  soltar();
  await busca;
  assert.equal(globalThis.location.hash, "#/vote", "a busca de uma rota deixada não redireciona para #/u/…");
  assert.equal(dom.main.innerHTML, AVISO, "e não desenha por cima da tela nova");
});

test("b) busca de handle: a rota já mudou quando ela sai do 1º await, então nem o casco nem o carregando são desenhados", async () => {
  setRouteScope(createScope());
  const busca = showHandleLookup("maria");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  await busca;
  assert.equal(dom.main.innerHTML, AVISO);
});

test("c) busca de handle sem troca de rota redireciona para o perfil do dono (controle)", async () => {
  handles.cacheHandleMapping("joana", "vx_dona_da_joana");
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("rede caiu"); };
  await showHandleLookup("joana");
  assert.equal(globalThis.location.hash, "#/u/vx_dona_da_joana");
});

test("d) tópico: a rota muda enquanto a rede responde, e o tópico não é desenhado por cima da tela nova", async () => {
  setRouteScope(createScope());
  let chamado = false;
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  globalThis.fetch = async () => { chamado = true; await portao; throw new Error("rede caiu"); };
  const montagem = showTopic("top_que_so_existe_na_rede", "geral");
  await esperaAteChamar(() => chamado);
  assert.equal(chamado, true, "o tópico está esperando a rede");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  soltar();
  await montagem;
  assert.equal(dom.main.innerHTML, AVISO, "o tópico de uma rota deixada não limpa nem pinta a tela nova");
});

test("e) tópico: a rota já mudou quando ele sai do 1º await, então nem o casco nem o carregando são desenhados", async () => {
  setRouteScope(createScope());
  globalThis.fetch = realFetch;
  const montagem = showTopic("top_que_so_existe_na_rede", "geral");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  await montagem;
  assert.equal(dom.main.innerHTML, AVISO);
});

test("f) tópico sem troca de rota desenha a tela (controle)", async () => {
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("rede caiu"); };
  await showTopic("top_que_so_existe_na_rede", "geral");
  assert.notEqual(dom.main.innerHTML, "");
  assert.doesNotMatch(dom.main.innerHTML, /aviso-outra-tela/);
});
