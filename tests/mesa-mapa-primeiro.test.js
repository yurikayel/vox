/**
 * @file Lote 3 da Mesa (mapa primeiro): dock com grupos e ícones, cabeçalho do mapa sem a instrução longa, folha nova
 * registrada e sem `!important`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss } from "./helpers/css-contrato.js";
import { createDefaultScene } from "../client/js/dungeon/vtt-scene-schema.js";
import { renderTacticalToolbar } from "../client/js/dungeon/screen-table-tactics.js";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

test("dock: ferramentas agrupadas, cada uma com ícone decorativo e rótulo visível", () => {
  const scene = createDefaultScene();
  const gm = renderTacticalToolbar({ activeTool: "select" }, scene, scene.floors[0], true);
  const groups = [...gm.matchAll(/data-sv-tool-group="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(groups, ["Navegar", "Medir", "Marcar", "Áreas", "Névoa"]);
  assert.equal((gm.match(/class="sv-tool-icon"[^>]*aria-hidden="true"/g) || []).length, 8);
  assert.equal((gm.match(/<span class="sv-tool-label">/g) || []).length, 8);
  const player = renderTacticalToolbar({ activeTool: "select" }, scene, scene.floors[0], false);
  assert.doesNotMatch(player, /Névoa"|fog-reveal/);
});

test("folha do mapa registrada, sem !important e com movimento condicionado", () => {
  assert.ok(SV_SHEETS.some((s) => s.href === "css/sv-mesa-mapa.css"));
  const css = readCss("sv-mesa-mapa.css");
  assert.doesNotMatch(css, /!important/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)/);
});
