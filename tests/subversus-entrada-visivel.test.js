/**
 * @file Entrada visível do subVersus na navegação da Vox: o item "subVersus: jogar RPG" leva a `#/dungeon` no menu
 * lateral e na barra de baixo (primário, não secundário), a Mesa não mostra faixa de laboratório e mantém o aviso
 * honesto de limite ("Funciona melhor no mesmo Wi-Fi" com a Mesa pela rede). Contrato do CSS da barra de baixo com seis
 * colunas; a medida no navegador em 375 px fica em `e2e/test_subversus_entrada_e2e.py`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { renderSidebarNav } from "../client/js/render/shell-nav.js";
import { renderDungeonChrome } from "../client/js/dungeon/dungeon-chrome.js";
import { parseRoute } from "../client/js/app/route-parse.js";

const svAgora = css.readCss("sv-agora.css");

/** Âncora do item do subVersus no HTML da navegação. */
function itemSubversus(html) {
  const m = /<a [^>]*data-tab="subversus"[^>]*>[\s\S]*?<\/a>/.exec(html);
  assert.ok(m, "item do subVersus na navegação");
  return m[0];
}

test("navegação: o subVersus é primário, leva a #/dungeon e diz 'jogar RPG'", () => {
  const item = itemSubversus(renderSidebarNav("home"));
  assert.match(item, /href="#\/dungeon"/);
  assert.match(item, /aria-label="subVersus: jogar RPG"/);
  assert.match(item, /<span class="tab-label">subVersus<\/span>/);
  assert.match(item, /class="tab-hint"[^>]*>jogar RPG</);
  assert.doesNotMatch(item, /tab-item--secondary/, "primário: aparece também na barra de baixo do celular");
});

test("a rota #/dungeon abre a Mesa sem nenhuma flag de laboratório", () => {
  globalThis.localStorage.removeItem("vox.lab.mesa-rede");
  location.hash = "#/dungeon";
  assert.deepEqual(parseRoute(), { name: "dungeon", screen: "acampamento" });
});

test("Mesa sem faixa de laboratório, com aviso honesto de limite", () => {
  for (const networked of [false, true]) {
    const html = renderDungeonChrome({ activeTab: "acampamento", networked, bodyHtml: "" });
    assert.doesNotMatch(html, /laborat|experimental|\bLab\b/i, `sem faixa de laboratório (rede: ${networked})`);
    assert.match(html, /Roteiro fixo, sem IA/);
    assert.match(html, /Sair do subVersus/);
  }
  assert.match(renderDungeonChrome({ activeTab: "mesa", networked: true, bodyHtml: "" }), /Funciona melhor no mesmo Wi-Fi/);
  assert.match(renderDungeonChrome({ activeTab: "mesa", networked: false, bodyHtml: "" }), /só nesta aba/);
});

test("CSS: barra de baixo com seis colunas, subVersus na quinta e rótulos numa linha só", () => {
  assert.match(css.ruleBody(svAgora, ".agora-ui .tab-nav"), /grid-template-columns:\s*repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(css.ruleBody(svAgora, '.agora-ui .tab-nav > .tab-item[data-tab="subversus"]'), /grid-column:\s*5/);
  assert.match(css.ruleBody(svAgora, '.agora-ui .tab-nav > .tab-item[data-tab="profile"]'), /grid-column:\s*6/);
  assert.match(css.ruleBody(svAgora, ".agora-ui .tab-item .tab-label"), /text-transform:\s*none/);
  css.assertNoImportant(svAgora, "sv-agora.css");
});
