/**
 * @file Contrato da direção "cartas": dock e iniciativa dentro do palco do mapa, folha de estilo registrada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("palco: canvas, dock e iniciativa ficam dentro de .sv-stage", () => {
  const src = read("client/js/dungeon/screen-table.js");
  const stage = src.slice(src.indexOf('data-sv-stage'), src.indexOf("renderMapHud(state, scene)"));
  assert.match(stage, /dungeon-vtt-canvas/);
  assert.match(stage, /renderTacticalToolbar/);
  assert.match(stage, /\$\{initHtml\}/);
});

test("trilho de iniciativa tem a classe sv-init-rail", () => {
  assert.match(read("client/js/dungeon/screen-table-tactics.js"), /dungeon-panel sv-init-rail/);
});

test("folha sv-mesa-cartas registrada e sem prioridade forçada", () => {
  assert.match(read("client/js/dungeon/dungeon-layout-style.js"), /sv-mesa-cartas\.css/);
  assert.doesNotMatch(read("client/css/sv-mesa-cartas.css"), /!important/);
});

test("celular: a folha não reposiciona a dock nem encolhe alvos de toque (vale sv-mesa-alvos)", () => {
  const css = read("client/css/sv-mesa-cartas.css");
  const at = css.indexOf(".sv-stage .sv-dock {");
  assert.ok(at > 0);
  assert.match(css.slice(css.lastIndexOf("@media", at), at), /not all and \(max-width: 40em\)/, "pílula só em janela larga");
  const compact = css.indexOf("@media (pointer: fine)");
  assert.ok(compact > 0 && css.indexOf("min-height: 2rem") > compact, "compactação só com mouse");
  assert.doesNotMatch(css.slice(0, compact), /min-height: 2rem/);
});

test("folha nova está no pré-cache do boot offline", () => {
  assert.match(read("client/sw.js"), /\.\/css\/sv-mesa-cartas\.css/);
});
