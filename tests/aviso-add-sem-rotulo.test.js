/**
 * @file O aviso depois de incluir um item na mochila só cita o nome que entrou: um item sem rótulo não entra (a
 * normalização o descarta), então o aviso cai no texto genérico, como na remoção sem nome, em vez de dizer que entrou
 * um item chamado "item" ou "undefined".
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { mutateSheetInventory } from "../client/js/dungeon/dungeon-persistence.js";

/** Estes testes rodam sem campanha: o aviso diz também que a mudança vale só nesta tela. */
const SO_NA_TELA = " Vale só nesta tela: para guardar, crie uma campanha no Acampamento.";
const GENERICO = `Mochila atualizada.${SO_NA_TELA}`;

/** Inclui `payload` na mochila e devolve o aviso e quantos itens a mochila tem depois. */
async function incluir(payload) {
  const state = createDungeonSessionState();
  const antes = state.sheet.inventoryItems.length;
  state.campaignNotice = "";
  await mutateSheetInventory(state, "add", payload);
  return { aviso: state.campaignNotice, novos: state.sheet.inventoryItems.length - antes };
}

test("sem rótulo nada entra na mochila e o aviso é o genérico, sem 'item' nem 'undefined'", async () => {
  for (const payload of [{}, { qty: 1 }, { label: undefined }, { label: null }]) {
    const { aviso, novos } = await incluir(payload);
    assert.equal(novos, 0, `${JSON.stringify(payload)}: o item sem nome não entra`);
    assert.equal(aviso, GENERICO, `${JSON.stringify(payload)}: aviso genérico`);
    assert.doesNotMatch(aviso, /undefined|null/);
  }
});

test("rótulo só de espaços também cai no aviso genérico", async () => {
  const { aviso, novos } = await incluir({ label: "   " });
  assert.equal(novos, 0);
  assert.equal(aviso, GENERICO);
});

test("com rótulo o aviso cita o nome que entrou, sem os espaços das pontas", async () => {
  const { aviso, novos } = await incluir({ label: "  Arco Curto " });
  assert.equal(novos, 1);
  assert.equal(aviso, `Item "Arco Curto" adicionado à mochila.${SO_NA_TELA}`);
});

test("os outros avisos não mudam: remover diz o que saiu, equipar fica genérico", async () => {
  const state = createDungeonSessionState();
  const { id, label } = state.sheet.inventoryItems[0];
  await mutateSheetInventory(state, "toggle_equip", { itemId: id });
  assert.equal(state.campaignNotice, GENERICO);
  await mutateSheetInventory(state, "set_qty", { itemId: id, qty: 2, label: "Não é inclusão" });
  assert.equal(state.campaignNotice, GENERICO, "só a inclusão cita o rótulo do payload");
  await mutateSheetInventory(state, "remove", { itemId: id });
  assert.equal(state.campaignNotice, `Item "${label}" removido.${SO_NA_TELA}`);
});
