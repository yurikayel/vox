/**
 * @file Regra do `SHEET_UPSERT` por cima da ficha atual (`sheetAfterUpsert`, em `vtt-sheet-auth.js`): o histórico de
 * PV gravado pelo jogador junta o que a ficha já tem; o do Mestre substitui; as condições ficam as da ficha atual; ficha nova fica como veio.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sheetAfterUpsert } from "../client/js/dungeon/vtt-sheet-auth.js";

test("SHEET_UPSERT: histórico do jogador junta o da ficha atual; o do Mestre substitui; condições ficam as da ficha", () => {
  const op = (id, delta) => ({ op_id: id, lamport_clock: 1, target_pool: "hp_current", delta });
  const current = { character_id: "k", delta_ledger: [op("a", -3), op("gm", 5)], system_choices: { conditions: ["prone"], deathSaves: { successes: 0, failures: 0 } } };
  const sent = { character_id: "k", delta_ledger: [op("a", -3), op("b", 2)], system_choices: { deathSaves: { successes: 1, failures: 0 } } };
  const player = sheetAfterUpsert(current, sent, { isGm: false });
  assert.deepEqual(player.delta_ledger.map((o) => o.op_id), ["a", "b", "gm"]);
  assert.deepEqual(player.system_choices, { deathSaves: { successes: 1, failures: 0 }, conditions: ["prone"] });
  const gm = sheetAfterUpsert(current, sent, { isGm: true });
  assert.deepEqual(gm.delta_ledger.map((o) => o.op_id), ["a", "b"], "a importação do Mestre regrava os PV de propósito");
  assert.deepEqual(gm.system_choices.conditions, ["prone"]);
  assert.equal(sheetAfterUpsert(undefined, sent, { isGm: false }), sent, "ficha nova fica como veio");
});
