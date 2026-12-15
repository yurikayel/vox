/**
 * @file Assistente de criar ficha no Tormenta20: o passo Atributos pergunta o valor do livro (o bônus, de -5 a +10, com
 * 0 como média) e grava o valor interno (bônus + 10). Quem digita "Força 2" do livro tem Força +2 na ficha, e não -8.
 * A 5e continua pedindo o valor de 1 a 30.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createAndSelectCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import * as wizard from "../client/js/dungeon/sheet-wizard.js";
import { renderWizard } from "../client/js/dungeon/sheet-wizard-view.js";
import * as actions from "../client/js/dungeon/sheet-wizard-actions.js";

const BOOK = { str: "2", dex: "4", con: "1", int: "0", wis: "-1", cha: "0" };

async function guidedAt(system) {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState();
  await createAndSelectCampaign(state, "Mesa", { store });
  await actions.openWizard(state);
  await actions.chooseMode(state, { dataset: { mode: "guided" } }, { sheetSystem: system });
  const next = (values) => actions.stepWizard(state, { dataset: { dir: "next" } }, values, { store });
  await next({ sheetName: "Kaia", className: "Guerreira", ancestry: "Humana" });
  return { state, store, next };
}

test("T20: o passo Atributos pede o valor do livro (-5 a +10, padrão 0) com a dica ligada a cada campo", async () => {
  const { state } = await guidedAt("t20");
  const html = renderWizard(state.sheetWizard);
  assert.match(html, /Passo 2 de 6: Atributos/);
  const str = html.match(/<input[^>]*name="str"[^>]*>/)?.[0] || "";
  assert.match(str, /min="-5"/);
  assert.match(str, /max="10"/);
  assert.match(str, /value="0"/);
  const hintId = str.match(/aria-describedby="([^"]+)"/)?.[1] || "";
  assert.ok(hintId, "o campo aponta para a dica");
  const hint = html.match(new RegExp(`id="${hintId.split(" ")[0]}"[^>]*>([^<]+)<`))?.[1] || "";
  assert.match(hint, /valor do livro/);
  assert.match(hint, /0 é a média/);
});

test("T20: Força 2 e Destreza 4 do livro viram +2 e +4 na ficha (valor guardado 12 e 14), não -8 e -6", async () => {
  const { state, store, next } = await guidedAt("t20");
  await next(BOOK);
  assert.deepEqual(state.sheetWizard.issues, []);
  await next({ skill: ["luta"] });
  await next({ armorClass: "12", hp_max: "18", mp_max: "4" });
  await next({});
  const summary = renderWizard(state.sheetWizard);
  assert.match(summary, /Força \+2/);
  assert.match(summary, /Sabedoria -1/);
  assert.doesNotMatch(summary, /-8|-6/);
  await actions.stepWizard(state, { dataset: { dir: "finish" } }, {}, { store });
  assert.equal(state.sheetWizard, null);
  assert.deepEqual(state.sheet.attributes_lww.abilities, { str: 12, dex: 14, con: 11, int: 10, wis: 9, cha: 10 });
});

test("T20: valor fora de -5 a +10, em branco ou quebrado é recusado com aviso no campo, em termos do livro", async () => {
  const { state, next } = await guidedAt("t20");
  await next({ ...BOOK, str: "12", dex: "", con: "-6", int: "1.5" });
  const fields = state.sheetWizard.issues.map((i) => i.field);
  assert.deepEqual(fields, ["str", "dex", "con", "int"]);
  assert.match(state.sheetWizard.issues[0].message, /^Força: .*-5 a \+10/);
  assert.match(renderWizard(state.sheetWizard), /Passo 2 de 6/);
});

test("5e segue com o valor de 1 a 30, padrão 10, sem a dica do livro", async () => {
  const { state } = await guidedAt("5e");
  const html = renderWizard(state.sheetWizard);
  const str = html.match(/<input[^>]*name="str"[^>]*>/)?.[0] || "";
  assert.match(str, /min="1"/);
  assert.match(str, /max="30"/);
  assert.match(str, /value="10"/);
  assert.doesNotMatch(html, /valor do livro/);
  assert.equal(wizard.createDraft("5e").abilities.str, 10);
});
