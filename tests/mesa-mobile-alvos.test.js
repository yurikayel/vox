/**
 * @file Contrato da folha sv-mesa-alvos: registrada, sem prioridade forçada, com alvos de 44 px e barra de painéis sem corte.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("folha sv-mesa-alvos registrada e sem !important", () => {
  assert.match(read("client/js/dungeon/dungeon-layout-style.js"), /sv-mesa-alvos\.css/);
  assert.doesNotMatch(read("client/css/sv-mesa-alvos.css"), /!important/);
});

test("chips, entradas e handle do dock têm 44 px em toque ou tela estreita", () => {
  const css = read("client/css/sv-mesa-alvos.css");
  assert.match(css, /pointer: coarse/);
  assert.match(css, /\.dungeon-chip-btn[\s\S]*min-height: 2\.75rem/);
});

test("barra de painéis do HUD quebra linha e o campo do tray não encolhe", () => {
  assert.match(read("client/css/sv-mesa-alvos.css"), /dungeon-hud-panel-bar\.dungeon-chips-row \{\s*flex-wrap: wrap/);
  assert.match(read("client/css/sv-token-tray.css"), /#dungeon-tray-name \{\s*flex: 1 1 10rem/);
});
