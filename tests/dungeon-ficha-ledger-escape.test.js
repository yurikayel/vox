/**
 * Defesa em profundidade: o painel de histórico da ficha escapa `delta` (vem do ledger, que pode vir de outro aparelho).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";

const PAYLOAD = "<img src=x onerror=alert(1)>";

test("ficha — delta malicioso no histórico não vira marcação", () => {
  const state = createDungeonSessionState({ peerAliases: {} });
  state.sheet.delta_ledger = [{ op_id: "x1", target_pool: "hp_current", delta: PAYLOAD, reason: "teste" }];
  const html = renderSheetScreen(state);
  assert.equal(html.includes("<img src=x"), false);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("ficha — delta numérico segue com sinal", () => {
  const state = createDungeonSessionState({ peerAliases: {} });
  state.sheet.delta_ledger = [{ op_id: "x2", target_pool: "currency_gp", delta: 5, reason: "ok" }];
  assert.match(renderSheetScreen(state), /\+5 moedas/);
});
