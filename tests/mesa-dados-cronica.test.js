/**
 * @file Lote 5 da Mesa: bandeja de dados compacta, modo de rolagem segmentado, autor da crônica com avatar e folha registrada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss } from "./helpers/css-contrato.js";
import { renderChronicleEntry, renderDiceAside } from "../client/js/dungeon/screen-table-layout.js";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

const state = { viewerRole: "gm", lastRoll: { value: 16, committed: false }, playerPos: { x: 0, y: 0 }, rollMode: "advantage" };

test("bandeja: dado e resultado no mesmo cabeçalho, mesmos controles de rolagem", () => {
  const html = renderDiceAside(state, { hideTacticalDemo: true });
  assert.match(html, /class="sv-dice-head"[\s\S]*dungeon-d20-stage[\s\S]*sv-dice-result/);
  assert.match(html, /data-dungeon="roll-d20"/);
  assert.match(html, /data-dungeon="roll-formula-form"/);
  assert.match(html, /class="dungeon-chips-row sv-seg" role="group" aria-label="Modo de rolagem"/);
  assert.match(html, /data-mode="advantage"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-mode="advantage"/);
});

test("crônica: o autor ganha avatar decorativo e o texto continua escapado", () => {
  const html = renderChronicleEntry({ speaker: "Guardião <b>", badge: "Cena", text: "x", visibility: "public" }, { viewerRole: "gm" });
  assert.match(html, /class="sv-turn-who"><span class="sv-avatar" aria-hidden="true">/, "nome de ficha com \"Guardião\" não vira Mestre");
  assert.doesNotMatch(html, /<b>/);
  const antiga = renderChronicleEntry({ speaker: "Guardião da Mesa", badge: "Cena Inicial", text: "x", visibility: "public" }, { viewerRole: "gm" });
  assert.match(antiga, /class="sv-turn-who"><span class="sv-avatar is-gm" aria-hidden="true">/);
});

test("folha de dados registrada e sem !important", () => {
  assert.ok(SV_SHEETS.some((s) => s.href === "css/sv-mesa-dados.css"));
  assert.doesNotMatch(readCss("sv-mesa-dados.css"), /!important/);
});
