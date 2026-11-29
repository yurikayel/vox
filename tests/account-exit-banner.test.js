/**
 * ADR-032 §3.5 — faixa "esta conta só existe neste navegador": aparece para quem tem conta sem saída,
 * "Agora não" esconde, e some quando a saída existe. Quem só lê não vê.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as banner from "../client/js/app/account-exit-banner.js";
import * as accountExit from "../client/js/identity/account-exit.js";
import * as localAccount from "../client/js/identity/local-account.js";

/** Documento mínimo: guarda os elementos anexados ao body, acha por id e guarda as variáveis CSS postas em `<html>`. */
function fakeDoc() {
  const byId = new Map();
  const vars = new Map();
  const win = { innerHeight: 844, listeners: new Map(), addEventListener(t, fn) { this.listeners.set(t, fn); }, removeEventListener(t) { this.listeners.delete(t); } };
  const box = { top: 700, height: 120 };
  const make = (id) => ({ id, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, remove() { byId.delete(id); }, getBoundingClientRect: () => ({ ...box }) });
  return {
    byId,
    vars,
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

test("faixa de saída — o texto diz que entrar com Google não traz a conta de volta", () => {
  const html = banner.renderAccountExitBannerHtml();
  assert.match(html, /só existe neste navegador/);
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
