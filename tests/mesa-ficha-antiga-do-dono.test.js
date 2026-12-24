/**
 * @file Ficha antiga no celular do dono (Mestre `gm`, dono `peerA`): o dano, a cura e a condição que o Mestre grava na
 * ficha não somem quando o dono grava a ficha inteira (`SHEET_UPSERT`) a partir de uma cópia de antes, seja pelo teste
 * contra a morte, pelo Dado de Vida, pela Exaustão ou pelo nome, e chegue a op do Mestre antes ou depois.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { spendSheetHitDie, stepSheetExhaustion } from "../client/js/dungeon/dungeon-persistence-sheet-rest.js";
import { markSheetDeathSave } from "../client/js/dungeon/dungeon-persistence-sheet-system.js";
import { updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { fromStale, hpOfSheet, mesaKael, sheetOf } from "./helpers/mesa-kael.js";

const hpOf = (m) => hpOfSheet(sheetOf(m));
const maxOf = (m) => sheetOf(m).pools_base.hp_max;
const staleCopy = (m) => structuredClone(sheetOf(m));

/** Dano (negativo) ou cura que o Mestre grava nos PV da ficha, como o botão do token faz. */
const gmDelta = (m, delta) => dispatchCampaignOp(m.state, "SHEET_DELTA", { sheetId: m.sheetId, target_pool: "hp_current", delta, reason: delta < 0 ? "Dano" : "Cura" }, { store: m.store });

/** Condição que o Mestre marca na ficha pelo token. */
const gmCondition = (m, conditionId) => dispatchCampaignOp(m.state, "SHEET_CONDITION_SET", { sheetId: m.sheetId, conditionId, on: true }, { store: m.store });

test("R1: cura do Mestre não some quando o dono marca teste contra a morte com a ficha de antes", async () => {
  const m = await mesaKael();
  await gmDelta(m, -maxOf(m));
  const stale = staleCopy(m);
  await gmDelta(m, 7);
  assert.equal(hpOf(m), 7);
  await fromStale(m, stale, () => markSheetDeathSave(m.state, "failure", { store: m.store }));
  assert.equal(hpOf(m), 7, "a cura do Mestre continua na ficha");
  assert.equal(sheetOf(m).system_choices.deathSaves.failures, 1, "a marca do dono também entrou");
  const saved = (await m.store.loadCampaign(m.state.campaignId)).sheetsById[m.sheetId];
  assert.equal(hpOfSheet(saved), 7, "e na ficha gravada");
});

test("dano do Mestre não some quando o dono gasta o Dado de Vida com a ficha de antes", async () => {
  const m = await mesaKael();
  const max = maxOf(m);
  await gmDelta(m, -10);
  const stale = staleCopy(m);
  await gmDelta(m, -6);
  await fromStale(m, stale, () => spendSheetHitDie(m.state, { roll: 3, store: m.store }));
  const heal = Number(/\+(\d+) de Vida/.exec(m.state.campaignNotice)?.[1]);
  assert.ok(heal >= 1, "o Dado de Vida curou");
  assert.equal(hpOf(m), max - 16 + heal, "o dano de 6 do Mestre e a cura do dono valem os dois");
});

test("condição que o Mestre marcou não some quando o dono muda a Exaustão com a ficha de antes", async () => {
  const m = await mesaKael();
  const stale = staleCopy(m);
  await gmCondition(m, "poisoned");
  assert.deepEqual(sheetOf(m).system_choices.conditions, ["poisoned"]);
  await fromStale(m, stale, () => stepSheetExhaustion(m.state, 1, { store: m.store }));
  assert.deepEqual(sheetOf(m).system_choices.conditions, ["poisoned"], "Envenenado continua marcado");
  assert.equal(sheetOf(m).system_choices.exhaustion, 1, "a Exaustão do dono também entrou");
});

test("PV do Mestre não somem quando o dono salva o nome com a ficha de antes", async () => {
  const m = await mesaKael();
  const stale = staleCopy(m);
  await gmDelta(m, -3);
  await fromStale(m, stale, () => updateSheetBasicInfo(m.state, { name: "Kael, o Firme" }, { store: m.store }));
  assert.equal(sheetOf(m).attributes_lww.name, "Kael, o Firme");
  assert.equal(hpOf(m), maxOf(m) - 3);
});

test("ordem de chegada: a ficha antiga do dono antes ou depois da cura do Mestre dá a mesma ficha", async () => {
  const m = await mesaKael();
  await gmDelta(m, -maxOf(m));
  const doc = m.state.campaignDoc;
  const stale = { ...staleCopy(m), system_choices: { ...sheetOf(m).system_choices, deathSaves: { successes: 1, failures: 0 } } };
  const upsert = createVttOp({ type: "SHEET_UPSERT", actor: "peerA", lamport: doc.lamport + 1, payload: { sheet: stale } });
  const heal = createVttOp({ type: "SHEET_DELTA", actor: "gm", lamport: doc.lamport + 1, payload: { sheetId: m.sheetId, target_pool: "hp_current", delta: 7, reason: "Cura" } });
  const hp = (d) => hpOfSheet(d.sheetsById[m.sheetId]);
  assert.equal(hp(reduceCampaign(reduceCampaign(doc, heal), upsert)), 7);
  assert.equal(hp(reduceCampaign(reduceCampaign(doc, upsert), heal)), 7);
});
