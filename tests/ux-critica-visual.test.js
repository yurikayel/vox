/**
 * @file Ajustes de UX vindos da crítica visual do Subversus: peso da mochila em kg, texto de demonstração coerente com a Mesa
 * pela rede, faixa de conta local compacta no celular, formulário de token sem corte, ficha em coluna estreita e dado 3D fora
 * do centro da tela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss } from "./helpers/css-contrato.js";
import { renderDungeonChrome } from "../client/js/dungeon/dungeon-chrome.js";
import { renderInventoryPanel } from "../client/js/dungeon/screen-sheet-inventory.js";
import { renderAccountExitBannerHtml } from "../client/js/app/account-exit-banner.js";
import { mountDice3dOverlay } from "../client/js/dungeon/dice-3d.js";
import { KG_PER_LB } from "../client/js/dungeon/vtt-inventory.js";

test("UX-06: o campo de peso do item pede quilos, a mesma unidade do cabeçalho da Mochila", () => {
  const html = renderInventoryPanel({ sheet: { inventoryItems: [], attributes_lww: {} } });
  assert.match(html, /Peso \(kg\)/);
  assert.doesNotMatch(html, /libras/);
  assert.ok(Math.abs(0.5 / KG_PER_LB - 1.1023) < 0.001, "conversão usada ao guardar (o inventário segue em libras)");
});

test("UX-04: com a Mesa pela rede os textos não dizem 'sem rede' nem 'só nesta aba'", () => {
  const local = renderDungeonChrome({ activeTab: "mesa", bodyHtml: "" });
  const rede = renderDungeonChrome({ activeTab: "mesa", networked: true, bodyHtml: "" });
  assert.match(local, /só nesta aba/);
  assert.doesNotMatch(rede, /só nesta aba|nada sai desta aba|SEM REDE|sem rede/);
  assert.match(rede, /aparelhos conectados/);
  assert.match(local, /class="dungeon-demo-detail"/);
});

test("UX-03: a faixa de conta local tem a frase-chave separada do detalhe, que o celular esconde", () => {
  assert.match(renderAccountExitBannerHtml(), /<span class="banner-detail">/);
  const css = readCss("style.css");
  assert.match(css, /\.account-exit-banner \.banner-detail \{ display: none; \}/);
});

test("UX-05 e UX-02: CSS do formulário de token e da ficha em coluna estreita", () => {
  const ficha = readCss("sv-estados.css");
  assert.match(ficha, /\[data-dungeon="add-token-form"\] \.dungeon-input-row \{ flex-wrap: wrap; \}/);
  assert.match(ficha, /add-token-form"\] \.dungeon-input-row > \.dungeon-input \{ flex: 1 1 100%/);
  assert.match(ficha, /\.dungeon-sheet-aside \.dungeon-sheet-hero \{ grid-template-columns: minmax\(0, 1fr\)/);
});

test("UX-01: o dado 3D aparece no canto superior, sem cobrir o centro da Mesa e sem capturar toque", () => {
  const appended = [];
  const doc = {
    body: { appendChild: (n) => appended.push(n) },
    createElement: () => ({ className: "", style: {}, dataset: {}, innerHTML: "", setAttribute: () => {}, appendChild: () => {}, remove: () => {} }),
  };
  const done = mountDice3dOverlay({ ownerDocument: doc }, { ok: true, total: 14, crits: 0, rolls: [{ sides: 20, kept: true, value: 14 }] });
  assert.match(appended[0].style.cssText, /place-items:start end/);
  assert.match(appended[0].style.cssText, /pointer-events:none/);
  done();
});
