/**
 * ADR-032 §3.5 — faixa "esta conta só existe neste navegador": aparece para quem tem conta sem saída,
 * "Agora não" esconde, e some quando a saída existe. Quem só lê não vê.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mockStores } from "./setup.js";
import * as banner from "../client/js/app/account-exit-banner.js";
import * as accountExit from "../client/js/identity/account-exit.js";
import * as localAccount from "../client/js/identity/local-account.js";

/** Documento mínimo: guarda os elementos anexados ao body, acha por id e guarda as variáveis CSS postas em `<html>`. */
function fakeDoc() {
  const byId = new Map();
  const vars = new Map();
  const observers = [];
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) { this.observed.push(el); }
    disconnect() { this.disconnected = true; }
  }
  const win = { innerHeight: 844, ResizeObserver: FakeResizeObserver, listeners: new Map(), addEventListener(t, fn) { this.listeners.set(t, fn); }, removeEventListener(t) { this.listeners.delete(t); } };
  const box = { top: 700, height: 120 };
  const make = (id) => ({ id, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, remove() { byId.delete(id); }, getBoundingClientRect: () => ({ ...box }) });
  return {
    byId,
    vars,
    observers,
    box,
    defaultView: win,
    documentElement: { style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) } },
    body: { appendChild(el) { byId.set(el.id, el); byId.set("btnAccountExitLater", make("btnAccountExitLater")); } },
    createElement: () => ({ set innerHTML(_html) { this.firstElementChild = make(banner.EXIT_BANNER_ID); } }),
    getElementById: (id) => byId.get(id) || null,
  };
}

async function freshAccount() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  return (await localAccount.ensureLocalAccount()).routeId;
}

test("faixa de saída — quem só lê não vê", async () => {
  await freshAccount();
  const doc = fakeDoc();
  assert.equal(await banner.refreshAccountExitBanner({ doc, hasAccount: () => false }), false);
  assert.equal(doc.byId.size, 0);
});

test("faixa de saída — conta sem saída vê; \"Agora não\" tira da tela e não volta logo", async () => {
  await freshAccount();
  const doc = fakeDoc();
  assert.equal(await banner.refreshAccountExitBanner({ doc, hasAccount: () => true }), true);
  assert.ok(doc.getElementById(banner.EXIT_BANNER_ID));
  doc.getElementById("btnAccountExitLater").listeners.click();
  assert.equal(doc.getElementById(banner.EXIT_BANNER_ID), null);
  assert.equal(await banner.refreshAccountExitBanner({ doc, hasAccount: () => true }), false);
});

test("faixa de saída — some quando a conta ganha uma saída", async () => {
  const me = await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.ok(doc.getElementById(banner.EXIT_BANNER_ID));
  accountExit.markAccountExit("email", me);
  assert.equal(await banner.refreshAccountExitBanner({ doc, hasAccount: () => true }), false);
  assert.equal(doc.getElementById(banner.EXIT_BANNER_ID), null);
});

test("faixa de saída — só fala de Google quando a conta veio de um login com Google", () => {
  const plain = banner.renderAccountExitBannerHtml();
  assert.match(plain, /só existe neste navegador/);
  assert.doesNotMatch(plain, /Google/);
  const html = banner.renderAccountExitBannerHtml({ google: true });
  assert.match(html, /Google não traz de volta/);
  assert.ok(html.includes(`href="${banner.EXIT_ROUTE}"`));
});

test("faixa de saída — reserva o lugar dela: guarda a altura e a distância até o fim da janela em <html>", async () => {
  await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.vars.get("--exit-banner-h"), "120px");
  assert.equal(doc.vars.get("--exit-banner-clear"), "144px", "844 - 700: inclui a barra de baixo do celular");
});

test("faixa de saída — mede de novo quando a janela muda de tamanho", async () => {
  await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  doc.box.top = 640;
  doc.box.height = 180;
  doc.defaultView.listeners.get("resize")();
  assert.equal(doc.vars.get("--exit-banner-h"), "180px");
  assert.equal(doc.vars.get("--exit-banner-clear"), "204px");
});

test("faixa de saída — \"Agora não\" devolve o espaço e para de ouvir a janela", async () => {
  await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  doc.getElementById("btnAccountExitLater").listeners.click();
  assert.equal(doc.vars.size, 0);
  assert.equal(doc.defaultView.listeners.has("resize"), false);
});

test("faixa de saída — quando a faixa some por outro motivo, o espaço volta junto", async () => {
  const me = await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.vars.size, 2);
  accountExit.markAccountExit("email", me);
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.vars.size, 0, "a saída foi criada");
  await freshAccount();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.vars.size, 2);
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => false });
  assert.equal(doc.vars.size, 0, "sem conta");
});

test("faixa de saída — o ResizeObserver observa a faixa e mede de novo quando ela cresce sem evento resize (fonte maior)", async () => {
  await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.observers.length, 1, "um observador por faixa");
  const [obs] = doc.observers;
  assert.deepEqual(obs.observed, [doc.getElementById(banner.EXIT_BANNER_ID)], "observa a própria faixa");
  doc.box.top = 573;
  doc.box.height = 271;
  obs.callback();
  assert.equal(doc.vars.get(banner.SPACE_HEIGHT_VAR), "271px");
  assert.equal(doc.vars.get(banner.SPACE_CLEAR_VAR), "271px", "844 - 573");
});

test("faixa de saída — \"Agora não\" e a faixa que some desconectam o ResizeObserver", async () => {
  await freshAccount();
  const doc = fakeDoc();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  doc.getElementById("btnAccountExitLater").listeners.click();
  assert.equal(doc.observers[0].disconnected, true);
  await freshAccount();
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.observers.length, 2);
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => false });
  assert.equal(doc.observers[1].disconnected, true);
});

test("faixa de saída — sem ResizeObserver no navegador, o resize da janela segue medindo", async () => {
  await freshAccount();
  const doc = fakeDoc();
  delete doc.defaultView.ResizeObserver;
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.observers.length, 0);
  doc.box.height = 90;
  doc.defaultView.listeners.get("resize")();
  assert.equal(doc.vars.get(banner.SPACE_HEIGHT_VAR), "90px");
});

test("faixa de saída — em janela baixa a faixa sai do fixo e não reserva lugar; ao voltar a ser fixa, reserva de novo", async () => {
  await freshAccount();
  const doc = fakeDoc();
  let position = "static";
  doc.defaultView.getComputedStyle = () => ({ position });
  await banner.refreshAccountExitBanner({ doc, hasAccount: () => true });
  assert.equal(doc.vars.get(banner.SPACE_HEIGHT_VAR), "0px");
  assert.equal(doc.vars.get(banner.SPACE_CLEAR_VAR), "0px");
  position = "fixed";
  doc.defaultView.listeners.get("resize")();
  assert.equal(doc.vars.get(banner.SPACE_HEIGHT_VAR), "120px");
  assert.equal(doc.vars.get(banner.SPACE_CLEAR_VAR), "144px");
});

test("style.css — em janela baixa (zoom alto) a faixa de conta deixa de ser fixa", () => {
  const css = readFileSync(new URL("../client/css/style.css", import.meta.url), "utf8");
  assert.match(css, /@media \(max-height: 30em\) \{\s*#accountExitBanner \{ position: static; \}\s*\}/);
});

test("style.css — a folha reserva o lugar da faixa com as mesmas variáveis que o JS escreve", () => {
  const css = readFileSync(new URL("../client/css/style.css", import.meta.url), "utf8");
  const h = banner.SPACE_HEIGHT_VAR;
  const clear = banner.SPACE_CLEAR_VAR;
  assert.match(css, new RegExp(String.raw`html\s*\{\s*scroll-padding-bottom:\s*var\(${clear},\s*0px\);\s*\}`), "o campo focado rola para acima da faixa");
  assert.match(css, new RegExp(String.raw`body\s*\{\s*padding-bottom:\s*var\(${h},\s*0px\);\s*\}`), "o fim da página reserva a altura da faixa");
});
