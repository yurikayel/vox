/**
 * @file Assistente de criar ficha por sistema: pergunta o sistema, cria fichas de 5e e de Tormenta20 com os campos de
 * cada um e não oferece GURPS enquanto a ficha não rola 3d6. Fichas GURPS que já existem continuam abrindo e editando.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createAndSelectCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import * as packs from "../client/js/dungeon/system-pack.js";
import * as wizard from "../client/js/dungeon/sheet-wizard.js";
import { renderWizard } from "../client/js/dungeon/sheet-wizard-view.js";
import * as actions from "../client/js/dungeon/sheet-wizard-actions.js";
import { renderDerivedStrip, renderSystemSelect } from "../client/js/dungeon/screen-sheet-derived.js";

async function ready() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState();
  await createAndSelectCampaign(state, "Mesa", { store });
  const writes = [];
  const real = store.appendOp.bind(store);
  store.appendOp = (...a) => { writes.push(a[1].type); return real(...a); };
  return { state, store, writes };
}

const next = (state, values, store) => actions.stepWizard(state, { dataset: { dir: "next" } }, values, { store });
const finish = (state, store) => actions.stepWizard(state, { dataset: { dir: "finish" } }, {}, { store });
const ABILITIES = { str: "12", dex: "14", con: "13", int: "10", wis: "10", cha: "8" };
/** No Tormenta20 o assistente pede o valor do livro (0 é a média). */
const T20_ABILITIES = { str: "1", dex: "2", con: "1", int: "0", wis: "0", cha: "-1" };

async function openGuided(state, system) {
  await actions.openWizard(state);
  await actions.chooseMode(state, { dataset: { mode: "guided" } }, { sheetSystem: system });
}

test("a tela de entrada pergunta o sistema e oferece 5e e Tormenta20, sem GURPS", () => {
  const html = renderWizard(wizard.createWizard());
  assert.match(html, /<select[^>]*name="sheetSystem"/);
  assert.match(html, /<option value="5e"/);
  assert.match(html, /<option value="t20"[^>]*>Tormenta20</);
  assert.doesNotMatch(html, /gurps/i);
  assert.deepEqual(wizard.wizardSystemIds?.(), ["5e", "t20"]);
});

test("só os sistemas que a ficha rola de verdade são oferecidos: GURPS (3d6) fica fora", () => {
  assert.deepEqual(packs.listPlayableSystemIds?.(), ["5e", "t20"]);
  for (const id of packs.listPlayableSystemIds()) assert.equal(packs.getSystemPack(id).testKind, "d20_vs_cd", id);
});

test("criar 5e pelo Guiado: sete passos, com salvaguardas, Dado de Vida e Deslocamento", async () => {
  const { state, store, writes } = await ready();
  await openGuided(state, "5e");
  assert.deepEqual(wizard.wizardSteps?.("5e"), ["Quem é", "Atributos", "Perícias", "Salvaguardas", "Defesa e movimento", "Equipamento", "Resumo"]);
  await next(state, { sheetName: "Lyra", className: "Ladina", ancestry: "Elfa" }, store);
  await next(state, ABILITIES, store);
  await next(state, { skill: ["stealth"], expertSkill: ["stealth"] }, store);
  await next(state, { saveProf: ["dex"] }, store);
  assert.match(renderWizard(state.sheetWizard), /Dado de Vida/);
  await next(state, { armorClass: "14", speedFt: "30", hitDie: "8" }, store);
  await next(state, {}, store);
  assert.match(renderWizard(state.sheetWizard), /Passo 7 de 7: Resumo/);
  await finish(state, store);
  assert.equal(state.sheetWizard, null);
  assert.equal(state.sheet.system.id, "5e");
  assert.deepEqual(state.sheet.system_choices.proficientSaves, ["dex"]);
  assert.deepEqual(writes, ["SHEET_UPSERT"]);
});

test("criar Tormenta20 pelo Guiado: Raça, perícias do T20, Defesa, PV e PM; sem salvaguardas, especialização, Dado de Vida nem pés", async () => {
  const { state, store, writes } = await ready();
  await openGuided(state, "t20");
  assert.deepEqual(wizard.wizardSteps?.("t20"), ["Quem é", "Atributos", "Perícias", "Defesa, Vida e PM", "Equipamento", "Resumo"]);
  assert.match(renderWizard(state.sheetWizard), /<span>Raça<\/span>/);
  await next(state, { sheetName: "Kaia", className: "Guerreira", ancestry: "Humana" }, store);
  await next(state, T20_ABILITIES, store);
  const skills = renderWizard(state.sheetWizard);
  assert.match(skills, /value="luta"/);
  assert.doesNotMatch(skills, /Especialização|value="stealth"/);
  await next(state, { skill: ["luta", "fortitude"] }, store);
  const defense = renderWizard(state.sheetWizard);
  assert.match(defense, /Passo 4 de 6: Defesa, Vida e PM/);
  assert.match(defense, /<span>Defesa<\/span>/);
  assert.match(defense, /<span>Vida máxima<\/span>/);
  assert.match(defense, /<span>PM máximo<\/span>/);
  assert.doesNotMatch(defense, /Dado de Vida|pés|Salvaguardas|<span>CA<\/span>/);
  await next(state, { armorClass: "15", hp_max: "18", mp_max: "4" }, store);
  assert.doesNotMatch(renderWizard(state.sheetWizard), /Armadura/, "T20 não tem tipos de armadura no pacote");
  await next(state, {}, store);
  const summary = renderWizard(state.sheetWizard);
  assert.match(summary, /Passo 6 de 6: Resumo/);
  assert.match(summary, /Defesa 15 · Vida 18 · PM 4/);
  assert.doesNotMatch(summary, /Bônus de proficiência|Percepção passiva|Dado de Vida|pés/);
  await finish(state, store);
  assert.equal(state.sheetWizard, null, "a ficha foi criada e o assistente fechou");
  const sheet = state.sheet;
  assert.equal(sheet.system.id, "t20");
  assert.equal(sheet.attributes_lww.ancestry, "Humana");
  assert.equal(sheet.attributes_lww.armor_class, 15);
  assert.deepEqual(sheet.system_choices.proficientSkills, ["luta", "fortitude"]);
  assert.equal(sheet.system_choices.hitDie, undefined);
  assert.equal(sheet.pools_base.hp_max, 18);
  assert.equal(sheet.pools_base.mp_max, 4);
  assert.match(renderDerivedStrip(sheet), /<dt>PM<\/dt>/);
  assert.deepEqual(writes, ["SHEET_UPSERT"]);
});

test("Tormenta20: os avisos usam os nomes do sistema (Raça, Defesa, PV) e recusam PV fora do limite", () => {
  const wz = wizard.createWizard();
  wz.draft = { ...wz.draft, systemId: "t20", name: "Kaia", ancestry: "a".repeat(61), armor_class: 99, pools: { hp_max: 0, mp_max: 2 } };
  assert.match(wizard.validateStep(1, wz.draft)[0].message, /^Raça:/);
  const defense = wizard.validateStep(4, wz.draft).map((i) => i.message).join(" | ");
  assert.match(defense, /^Defesa:/);
  assert.match(defense, /Vida máxima/);
  assert.doesNotMatch(defense, /PM máximo/);
});

test("Rápido também pergunta o sistema: cria Tormenta20 só com o nome", async () => {
  const { state, store } = await ready();
  await actions.openWizard(state);
  await actions.chooseMode(state, { dataset: { mode: "quick" } }, { sheetSystem: "t20" });
  assert.match(renderWizard(state.sheetWizard), /Tormenta20/);
  await actions.stepWizard(state, { dataset: { dir: "finish" } }, { sheetName: "Bram" }, { store });
  assert.equal(state.sheet.attributes_lww.name, "Bram");
  assert.equal(state.sheet.system.id, "t20");
});

test("GURPS forjado no formulário não cria ficha GURPS: o assistente volta para 5e", async () => {
  const { state, store } = await ready();
  await actions.openWizard(state);
  await actions.chooseMode(state, { dataset: { mode: "quick" } }, { sheetSystem: "gurps4e" });
  await actions.stepWizard(state, { dataset: { dir: "finish" } }, { sheetName: "Zed" }, { store });
  assert.equal(state.sheet.system.id, "5e");
  assert.equal((await wizard.finishQuick(state, "Zed", { store, systemId: "gurps4e" })).ok, true);
  assert.equal(state.sheet.system.id, "5e");
});

test("painel Editar: GURPS não é oferecido para ficha de outro sistema, mas a ficha GURPS existente continua com o seu", () => {
  const sheetOf = (id) => ({ character_id: "f1", system: { id, version: 1 }, attributes_lww: { level: 1, abilities: {} }, pools_base: { hp_max: 10 }, inventory_orset: {} });
  const fiveE = renderSystemSelect(sheetOf("5e"));
  assert.doesNotMatch(fiveE, /value="gurps4e"/);
  assert.match(fiveE, /value="t20"/);
  assert.match(renderSystemSelect(sheetOf("gurps4e")), /<option value="gurps4e" selected>/);
  assert.doesNotThrow(() => renderDerivedStrip(sheetOf("gurps4e")));
});
