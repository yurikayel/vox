/**
 * @file A ficha do Tormenta20 mostra os números do Tormenta20: o atributo é o valor do livro (0, +2), também em Editar, e não
 * há espaço de magia nem proficiência de outro sistema, na tela, no painel da Mesa e ao subir de nível. A 5e segue igual.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { resolveSheetVars } from "../client/js/dungeon/dice-engine.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { buildHudMagic } from "../client/js/dungeon/hud-bar-model.js";
import { buildSavesView } from "../client/js/dungeon/party-view-model.js";
import { renderSheetHero, renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";
import { renderLevelUpWizard, renderSheetEditPanel } from "../client/js/dungeon/screen-sheet-levelup.js";
import { isForeignSeed } from "../client/js/dungeon/vtt-schema.js";
import { applyLevelUp, buildLevelUpPlan } from "../client/js/dungeon/vtt-levelup.js";
import { T20_PACK } from "../client/js/dungeon/system-pack-t20.js";

const ABILITIES = { str: 12, dex: 10, con: 9, int: 10, wis: 10, cha: 10 };
function sessao(systemId, pools = {}) {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  Object.assign(state.sheet, {
    system: { id: systemId, version: 1 }, system_choices: {},
    attributes_lww: { name: "Kael", level: 1, armor_class: 12, abilities: { ...ABILITIES } },
    pools_base: { hp_max: 20, gold_initial: 0, spell_slots_max: { l1: 3, l2: 0, l3: 0 }, ...pools },
  });
  return state;
}
const campo = (html, nome) => new RegExp(`name="${nome}"[^>]*`).exec(html)?.[0];

test("T20: os atributos do cabeçalho são o valor do livro; na 5e, valor e modificador", () => {
  const t20 = renderSheetHero(sessao("t20").sheet);
  assert.deepEqual([...t20.matchAll(/data-ability="\w+"[^>]*><strong>([^<]*)</g)].map((m) => m[1]), ["+2", "0", "-1", "0", "0", "0"]);
  assert.match(renderSheetHero(sessao("5e").sheet), /<strong>12 \(\+1\)</);
});

test("T20: sem espaços de magia; com PM definido, mostra PM", () => {
  assert.doesNotMatch(renderSheetScreen(sessao("t20")), /Espaços de Magia/);
  assert.match(renderSheetScreen(sessao("t20", { mp_max: 6 })), /<span>PM<\/span><strong>6 \/ 6</);
  assert.match(renderSheetScreen(sessao("5e")), /Espaços de Magia \(1º\)<\/span><strong>3 \/ 3</);
  assert.match(renderSheetScreen(sessao("5e", { spell_slots_max: { l1: 0 } })), /Espaços de Magia \(1º\)<\/span><strong>0 \/ 0</, "sem espaço não inventa 3");
});

test("T20: o painel da Mesa ignora o espaço de magia guardado e mostra PM", () => {
  assert.equal(buildHudMagic(sessao("t20").sheet), null);
  assert.deepEqual(buildHudMagic(sessao("t20", { mp_max: 6 }).sheet), { label: "PM", text: "6/6" });
  assert.equal(buildHudMagic(sessao("5e").sheet).text, "3/3");
});

test("T20: Editar mostra e grava o valor do livro", async () => {
  const state = sessao("t20");
  const html = renderSheetEditPanel(state.sheet);
  assert.match(campo(html, "str"), /min="-9" max="20" value="2"/);
  assert.match(campo(html, "dex"), /value="0"/);
  const envia = (valores) => dispatchDungeonFormSubmit("edit-sheet-form", state, {
    querySelector: (sel) => { const k = /^\[name=(\w+)\]$/.exec(sel)?.[1]; return k in valores ? { value: valores[k] } : null; },
    querySelectorAll: () => [],
  }, { viewOpts: {}, redraw() {}, settle: (p) => p });
  await envia({ sheetName: "Kael", armorClass: "12", str: "3", dex: "0", con: "-2" });
  const { str, dex, con } = state.sheet.attributes_lww.abilities;
  assert.deepEqual([str, dex, con], [13, 10, 8]);
  await envia({ sheetName: "Kael", armorClass: "12", str: "25" });
  assert.match(state.sheetEditIssues[0].message, /Força: 25 está fora do intervalo -9–20/);
  assert.match(campo(renderSheetEditPanel(state.sheet, { draft: state.sheetEditDraft }), "str"), /value="25"/, "o digitado volta como foi digitado");
  assert.equal(state.sheet.attributes_lww.abilities.str, 13);
  assert.match(campo(renderSheetEditPanel(sessao("5e").sheet), "str"), /min="1" max="30" value="12"/);
});

test("T20: subir de nível não dá espaço de magia nem proficiência, e não os promete", () => {
  const state = sessao("t20");
  const { plan } = buildLevelUpPlan(state.sheet, 2, "tormenta20");
  assert.deepEqual([plan.slotsDelta, plan.proficiencyBonus], [{}, 0]);
  const subiu = applyLevelUp(state.sheet, plan);
  assert.equal(subiu.pools_base.spell_slots_max.l1, 3);
  assert.equal(resolveSheetVars(subiu).prof, 0);
  state.levelUpOpen = true;
  assert.doesNotMatch(renderLevelUpWizard(state), /slot|espaço|proficiência/i);
  const cinco = { ...sessao("5e"), levelUpOpen: true, levelUpPreset: "d20_fantasy" };
  assert.match(renderLevelUpWizard(cinco), /\+1 slot[\s\S]*proficiência:<\/strong> \+2[\s\S]*\+1 espaço/);
});

test("T20: o ataque pronto não cita proficiência, e o da ficha antiga continua à vista", () => {
  assert.equal(T20_PACK.seedActions[0].roll, "1d20+@for");
  const antigo = { ...T20_PACK.seedActions[0], roll: "1d20+@for+@prof" };
  assert.equal(isForeignSeed(antigo, "t20"), false);
  assert.equal(isForeignSeed(antigo, "gurps4e"), true);
});

test("a tabela de testes do grupo usa o modificador do sistema de cada ficha", () => {
  assert.equal(buildSavesView(sessao("t20")).rows[0].saves.find((s) => s.key === "str").text, "+2");
  assert.equal(buildSavesView(sessao("5e")).rows[0].saves.find((s) => s.key === "str").text, "+1");
});
