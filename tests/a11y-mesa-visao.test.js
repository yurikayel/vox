import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";

/** Pega a tag de abertura do botão que troca a visão na tela da Mesa. */
function botaoDeVisao(state) {
  return renderTableScreen(state).match(/<button[^>]*data-dungeon="toggle-viewer-role"[^>]*>/)?.[0] || "";
}

test("botão de visão da Mesa: sem aria-pressed e com nome que diz a troca (WCAG 4.1.2)", () => {
  const tag = botaoDeVisao(createDungeonSessionState({ tableId: "vila-nova" }));
  assert.ok(tag, "o botão de visão existe");
  assert.doesNotMatch(tag, /aria-pressed/);
  assert.match(tag, /aria-label="Visão: (Jogador|Mestre)\. Ative para trocar para (Mestre|Jogador)"/);
});
