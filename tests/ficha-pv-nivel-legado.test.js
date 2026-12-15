/**
 * @file Migração na leitura da ficha: a subida de nível antiga gravava, além do PV máximo maior, uma op `+ganho` em
 * `hp_current` com motivo "Nível N". A projeção parte do máximo, então o ganho entrava duas vezes. Ficha local e
 * campanha carregada de snapshot (sem as ops para refazer) precisam sair corrigidas na leitura.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { appendPoolDeltaOp, createCharacterSheetDoc, projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { createCampaign, ensureSheetMeta } from "../client/js/dungeon/vtt-schema.js";

const GANHO = 5;
const hp = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools.hp_current;

/** Ficha como a subida de nível antiga deixava: máximo 20 + ganho, marco do nível 2 e a op "Nível 2" no livro-razão. */
function subidaAntiga(dano) {
  let sheet = createCharacterSheetDoc({ character_id: "p", pools_base: { hp_max: 20 } });
  if (dano) sheet = appendPoolDeltaOp(sheet, { op_id: "dano", lamport_clock: 1, target_pool: "hp_current", delta: -dano });
  sheet = appendPoolDeltaOp(sheet, { op_id: "hp-lvl-2-abc", lamport_clock: 2, target_pool: "hp_current", delta: GANHO, reason: "Nível 2" });
  return {
    ...sheet,
    pools_base: { ...sheet.pools_base, hp_max: 20 + GANHO },
    attributes_lww: { ...sheet.attributes_lww, level: 2 },
    sheet_meta: { level_milestones: [{ id: "lvl-2-abc", level: 2, ts: 1, preset: "libre" }] },
  };
}

test("legado: ficha ferida na subida antiga lê 10 + ganho, não 20", () => {
  const sheet = ensureSheetMeta(subidaAntiga(10));
  assert.equal(sheet.pools_base.hp_max, 20 + GANHO);
  assert.equal(hp(sheet), 10 + GANHO);
});

test("legado: campanha carregada de snapshot sai com o PV certo", () => {
  const campaign = createCampaign({ id: "camp-legado", sheetsById: { p: subidaAntiga(10) } });
  assert.equal(hp(campaign.sheetsById.p), 10 + GANHO);
});

test("legado: PV cheio na subida antiga não guarda escudo oculto", () => {
  const lida = ensureSheetMeta(subidaAntiga(0));
  const ferida = appendPoolDeltaOp(lida, { op_id: "dano-2", lamport_clock: 3, target_pool: "hp_current", delta: -5 });
  assert.equal(hp(ferida), 20 + GANHO - 5);
});

test("legado: cura com motivo de nível sem marco correspondente fica no livro-razão", () => {
  const sheet = appendPoolDeltaOp(subidaAntiga(10), { op_id: "cura", lamport_clock: 3, target_pool: "hp_current", delta: 3, reason: "Nível 3" });
  const lida = ensureSheetMeta(sheet);
  assert.ok(lida.delta_ledger.some((op) => op.op_id === "cura"));
  assert.ok(lida.delta_ledger.some((op) => op.op_id === "dano"));
  assert.equal(lida.delta_ledger.length, 2);
});

test("legado: ler de novo a ficha já corrigida não muda nada", () => {
  const uma = ensureSheetMeta(subidaAntiga(10));
  const duas = ensureSheetMeta(uma);
  assert.deepEqual(duas.delta_ledger, uma.delta_ledger);
  assert.equal(hp(duas), 10 + GANHO);
});
