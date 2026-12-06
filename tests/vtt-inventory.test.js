import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterSheetDoc } from "../client/js/rpg-sheet-and-lore.js";
import { applyInventoryMutation, listInventoryItems, totalCarriedWeight } from "../client/js/dungeon/vtt-inventory.js";

test("inventário: add e set_qty", () => {
  let sheet = createCharacterSheetDoc({ character_id: "a" });
  sheet = applyInventoryMutation(sheet, "add", { label: "Tocha", qty: 2, weightLb: 1 });
  const items = listInventoryItems(sheet.inventory_orset);
  assert.equal(items.length, 1);
  assert.equal(items[0].qty, 2);
  sheet = applyInventoryMutation(sheet, "set_qty", { itemId: items[0].id, qty: 5 });
  assert.equal(listInventoryItems(sheet.inventory_orset)[0].qty, 5);
  assert.equal(totalCarriedWeight(sheet.inventory_orset), 5);
});
test("inventário: acento não apaga letras do id — 'Pó', 'Pé' e 'Pão' deixam de colidir", () => {
  let sheet = createCharacterSheetDoc({ character_id: "a" });
  for (const label of ["Pó de Ouro", "Pé de Cabra", "Pão Duro", "Maçã Dourada"]) sheet = applyInventoryMutation(sheet, "add", { label });
  const ids = listInventoryItems(sheet.inventory_orset).map((i) => i.id).sort();
  assert.deepEqual(ids, ["maca-dourada", "pao-duro", "pe-de-cabra", "po-de-ouro"]);
  sheet = applyInventoryMutation(sheet, "add", { label: "Pô de Ouro" });
  assert.equal(listInventoryItems(sheet.inventory_orset).length, 4, "mesma palavra sem acento empilha no mesmo item");
});

test("inventário: ids já gravados (inclusive a chave de itens legados sem id) são preservados", () => {
  const legacy = { "p-de-ouro": { id: "p-de-ouro", label: "Pó de Ouro", qty: 2 }, "m-d-sem-id": { label: "Maçã Velha", qty: 1 } };
  const sheet = { ...createCharacterSheetDoc({ character_id: "a" }), inventory_orset: legacy };
  const out = applyInventoryMutation(sheet, "set_qty", { itemId: "p-de-ouro", qty: 9 });
  assert.equal(out.inventory_orset["p-de-ouro"].qty, 9);
  assert.equal(out.inventory_orset["m-d-sem-id"].label, "Maçã Velha", "chave legada intacta");
  assert.equal(out.inventory_orset["po-de-ouro"], undefined);
});
