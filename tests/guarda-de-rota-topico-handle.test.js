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
import { waitUntil } from "./helpers/wait-until.js";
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

test("a) busca de handle: a rota muda enquanto o fetch espera, e a busca não redireciona nem desenha por cima da tela nova", async () => {
  handles.cacheHandleMapping("maria", "vx_dona_da_maria");
  setRouteScope(createScope());
  let chamado = false;
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  globalThis.fetch = async () => { chamado = true; await portao; throw new Error("rede caiu"); };
  const busca = showHandleLookup("maria");
  await waitUntil(() => chamado);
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
  const urls = [];
  globalThis.fetch = async (u) => { chamado = true; urls.push(String(u)); await portao; throw new Error("rede caiu"); };
  const montagem = showTopic("top_que_so_existe_na_rede", "geral");
  await waitUntil(() => chamado);
  assert.equal(chamado, true, "o tópico está esperando a rede");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  soltar();
  await montagem;
  assert.deepEqual(urls, ["./config/gateways.json", "http://127.0.0.1:3920/tx/top_que_so_existe_na_rede", "./config/gateways.json"], "depois de sair, o tópico não busca respostas nem moderação: só terminou o passo que já esperava");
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

test("g) tópico: a rota muda só na última espera (a moderação da comunidade): o tópico pronto não é desenhado", async () => {
  setRouteScope(createScope());
  let chamadas = 0;
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  // As 4 primeiras idas à rede (conteúdo e respostas) falham na hora; a 5ª, da moderação, fica esperando.
  globalThis.fetch = async () => {
    chamadas += 1;
    if (chamadas >= 5) await portao;
    throw new Error("rede caiu");
  };
  const montagem = showTopic("top_que_so_existe_na_rede", "geral");
  await waitUntil(() => chamadas >= 5);
  assert.ok(chamadas >= 5, "o tópico chegou à última espera");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  soltar();
  await montagem;
  assert.equal(dom.main.innerHTML, AVISO, "o tópico que ficou pronto depois de a pessoa sair não é desenhado");
});

test("h) tópico: a rota muda enquanto as respostas esperam, e depois delas o tópico não vai à rede da moderação", async () => {
  setRouteScope(createScope());
  let chamadas = 0;
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  // As 3 primeiras idas à rede (conteúdo) falham na hora; a 4ª, das respostas, fica esperando.
  globalThis.fetch = async () => {
    chamadas += 1;
    if (chamadas === 4) await portao;
    throw new Error("rede caiu");
  };
  const montagem = showTopic("top_que_so_existe_na_rede", "geral");
  await waitUntil(() => chamadas >= 4);
  assert.equal(chamadas, 4, "o tópico está esperando as respostas");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  soltar();
  await montagem;
  assert.equal(chamadas, 4, "saiu durante as respostas: a moderação não é buscada e nada é desenhado");
  assert.equal(dom.main.innerHTML, AVISO);
});
