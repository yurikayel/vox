/**
 * @file A home não desenha depois de a pessoa já ter ido para outra rota. `showHome` espera a rede (gateways, comunidades,
 * montagem do feed) e, quando voltava, limpava `#app-main` e pintava o feed com o cartão de erro por cima do que estivesse
 * lá, por exemplo o aviso de uma tela que falhou ao carregar (o `lazy-module` escreve no `#app-main` que ainda é o da
 * home, porque a tela nova nem chegou a montar o casco). Agora a home confere o escopo da rota (capturado antes do 1º
 * `await`) antes do casco, antes do feed e antes do desenho de emergência, como o `showCommunity` já faz.
 */
import "./setup.js";
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/cov-t1-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import * as home from "../client/js/app/screens-home.js";
import * as navegacao from "../client/js/app/navigation.js";
import { createScope } from "../client/js/shared/signals.js";
import { __resetGatewayConfigForTests } from "../client/js/graphql-gateway.js";

const { getRouteScope, setRouteScope } = navegacao;
const dom = installFakeDom();
const realFetch = globalThis.fetch;
const DISMISS_KEY = "vox-welcome-post-dismissed";
const AVISO = '<p id="aviso-outra-tela">Esta tela precisa de conexão na primeira vez. Confira a internet e tente de novo.</p>';

beforeEach(() => {
  localStorage.setItem(DISMISS_KEY, "1");
  __resetGatewayConfigForTests();
});

afterEach(() => {
  localStorage.removeItem(DISMISS_KEY);
  __resetGatewayConfigForTests();
  globalThis.fetch = realFetch;
  setRouteScope(null);
  dom.reset();
});

/** O que `routeImpl` faz ao começar uma rota nova: descarta o escopo da anterior e abre o seguinte. */
function trocaDeRota() {
  getRouteScope()?.dispose();
  setRouteScope(createScope());
}

/** Rede que não responde até `soltar()`, e então falha: a home espera e depois cai no cartão de erro. */
function redeTravada() {
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  globalThis.fetch = async () => { await portao; throw new Error("rede caiu"); };
  return soltar;
}

test("a) a rota muda enquanto a home espera a rede: o cartão de erro tardio não cobre o aviso da outra tela", async () => {
  setRouteScope(createScope());
  const soltar = redeTravada();
  const montagem = home.showHome("for-you");
  try {
    await waitUntil(() => dom.main.innerHTML !== "");
    trocaDeRota();
    dom.main.innerHTML = AVISO;
  } finally {
    soltar();
  }
  await montagem;
  assert.equal(dom.main.innerHTML, AVISO, "o aviso da outra tela continua inteiro");
  assert.doesNotMatch(dom.main.innerHTML, /sv-state|Não deu para carregar o feed|feed-chrome/);
});

test("b) a rota já mudou quando a home sai do 1º await: nem o casco nem o carregando são desenhados", async () => {
  setRouteScope(createScope());
  const montagem = home.showHome("for-you");
  trocaDeRota();
  dom.main.innerHTML = AVISO;
  await montagem;
  assert.equal(dom.main.innerHTML, AVISO, "a home capturou o escopo antes do 1º await e viu que a rota acabou");
});

test("c) o desenho do feed falha e a rota muda nesse meio tempo: o desenho de emergência não cobre a tela nova", async () => {
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("rede indisponível"); };
  let valor = "";
  let gravacoes = 0;
  Object.defineProperty(dom.main, "innerHTML", {
    configurable: true,
    get: () => valor,
    set(v) {
      gravacoes += 1;
      if (gravacoes === 2) { // 1ª: carregando; 2ª: a limpeza do feed, que falha depois de a rota mudar
        trocaDeRota();
        valor = AVISO;
        throw new Error("falha ao montar a lista");
      }
      valor = v;
    },
  });
  await home.showHome("civic");
  assert.equal(valor, AVISO, "o desenho de emergência também confere a rota");
});

test("d) controle: na rota da home o cartão de erro aparece como sempre, com ou sem escopo de rota", async () => {
  globalThis.fetch = async () => { throw new Error("rede indisponível"); };
  setRouteScope(createScope());
  await home.showHome("civic");
  assert.match(dom.main.innerHTML, /sv-state--(error|offline)/, "com escopo vivo");
  dom.reset();
  setRouteScope(null);
  await home.showHome("civic");
  assert.match(dom.main.innerHTML, /sv-state--(error|offline)/, "sem escopo (fora do roteador)");
});

test("e) routeLeft: sem escopo ou com escopo vivo a pessoa não saiu; com o escopo descartado, saiu; o escopo capturado fica o da rota que começou", () => {
  assert.equal(typeof navegacao.routeLeft, "function", "navigation.js exporta routeLeft");
  const { routeLeft } = navegacao;
  assert.equal(routeLeft(null), false);
  assert.equal(routeLeft(undefined), false);
  assert.equal(routeLeft({}), false);
  const velho = createScope();
  setRouteScope(velho);
  const capturado = getRouteScope();
  assert.equal(routeLeft(capturado), false);
  trocaDeRota();
  assert.equal(routeLeft(capturado), true, "o escopo capturado antes é o que foi descartado");
  assert.notEqual(getRouteScope(), capturado);
  assert.equal(routeLeft(getRouteScope()), false, "o escopo da rota nova está vivo");
});
