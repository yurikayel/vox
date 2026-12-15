/**
 * @file Regras da ficha: subir de nível soma o ganho de PV uma vez só, e moedas de prata e cobre não somem por
 * arredondamento ao virar PO no livro-razão.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { appendPoolDeltaOp, createCharacterSheetDoc, projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { applyLevelUp, buildLevelUpPlan } from "../client/js/dungeon/vtt-levelup.js";
import { applyCurrencyDelta } from "../client/js/dungeon/vtt-inventory.js";

const pools = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools;

function feridoComDano(dano) {
  const sheet = createCharacterSheetDoc({ character_id: "p", pools_base: { hp_max: 20 } });
  return appendPoolDeltaOp(sheet, { op_id: "dano", lamport_clock: 1, target_pool: "hp_current", delta: -dano });
}

test("level-up: personagem ferido ganha o PV do nível uma vez só", () => {
  const sheet = feridoComDano(10);
  const { plan } = buildLevelUpPlan(sheet, 2, "libre");
  const next = applyLevelUp(sheet, plan, { op_id_hp: "lvl", lamport_clock: 2 });
  assert.equal(next.pools_base.hp_max, 20 + plan.hpGain);
  assert.equal(pools(next).hp_current, 10 + plan.hpGain);
});

test("level-up: personagem com PV cheio fica com PV cheio no novo máximo", () => {
  const sheet = createCharacterSheetDoc({ character_id: "p", pools_base: { hp_max: 20 } });
  const { plan } = buildLevelUpPlan(sheet, 2, "tormenta20");
  const next = applyLevelUp(sheet, plan, { op_id_hp: "lvl", lamport_clock: 2 });
  assert.equal(pools(next).hp_current, 26);
  assert.equal(next.pools_base.hp_max, 26);
});

test("moedas: 5 peças de prata valem 0,5 PO e não zeram", () => {
  const sheet = createCharacterSheetDoc({ character_id: "m" });
  const next = applyCurrencyDelta(sheet, { sp: 5 }, { op_id: "c1", lamport_clock: 1 });
  assert.equal(pools(next).currency_gp, 0.5);
});

test("moedas: cobre e prata somam ao centavo, sem erro de ponto flutuante", () => {
  let sheet = createCharacterSheetDoc({ character_id: "m", pools_base: { gold_initial: 3 } });
  sheet = applyCurrencyDelta(sheet, { cp: 7 }, { op_id: "c1", lamport_clock: 1 });
  sheet = applyCurrencyDelta(sheet, { sp: 1, cp: 3 }, { op_id: "c2", lamport_clock: 2 });
  sheet = applyCurrencyDelta(sheet, { cp: 20 }, { op_id: "c3", lamport_clock: 3 });
  assert.equal(pools(sheet).currency_gp, 3.4);
});

test("moedas: gastar cobre também desconta", () => {
  let sheet = createCharacterSheetDoc({ character_id: "m", pools_base: { gold_initial: 1 } });
  sheet = applyCurrencyDelta(sheet, { cp: -25 }, { op_id: "c1", lamport_clock: 1 });
  assert.equal(pools(sheet).currency_gp, 0.75);
});

test("livro-razão: PV continua inteiro", () => {
  const sheet = appendPoolDeltaOp(createCharacterSheetDoc({ character_id: "p" }), { op_id: "h", target_pool: "hp_current", delta: -2.7 });
  assert.equal(sheet.delta_ledger[0].delta, -2);
});

test("level-up: reaplicar a mesma op não soma o ganho de novo", () => {
  const sheet = createCharacterSheetDoc({ character_id: "p", pools_base: { hp_max: 20 } });
  const { plan } = buildLevelUpPlan(sheet, 2, "libre");
  const once = applyLevelUp(sheet, plan, { ts: 1 });
  const twice = applyLevelUp(once, plan, { ts: 1 });
  assert.equal(twice.pools_base.hp_max, 20 + plan.hpGain);
  assert.equal(pools(twice).hp_current, 20 + plan.hpGain);
});
