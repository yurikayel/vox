/**
 * @file Dano e cura do Mestre no token ligado numa mesa de verdade (Mestre `gm`, dono `peerA`): o que o aviso mostra é
 * o que a ficha fica, mesmo com PV escondidos acima do máximo ou abaixo de 0 no histórico (Dado de Vida perto do
 * máximo, -1 PV em 0).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { applyTokenHpChange } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { spendSheetHitDie } from "../client/js/dungeon/dungeon-persistence-sheet-rest.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderSelectedTokenEditor } from "../client/js/dungeon/screen-table-panels.js";
import { TOKEN, as, hpOfSheet, mesaKael, sheetOf } from "./helpers/mesa-kael.js";

const hpOf = (m) => hpOfSheet(sheetOf(m));
const maxOf = (m) => sheetOf(m).pools_base.hp_max;
const gmHp = (m, kind, amount) => applyTokenHpChange(m.state, TOKEN, { kind, amount }, { store: m.store });

test("R4: dano do Mestre depois de um Dado de Vida perto do máximo dá o que o aviso mostra", async () => {
  const m = await mesaKael();
  const max = maxOf(m);
  await gmHp(m, "damage", 2);
  await as(m.state, "peerA", () => spendSheetHitDie(m.state, { roll: 8, store: m.store }));
  assert.equal(hpOf(m), max, "a cura do Dado de Vida para no máximo");
  await gmHp(m, "damage", 5);
  assert.match(m.state.mapNotice, new RegExp(`Kael perdeu 5 de Vida \\(${max - 5}/${max}\\)`));
  assert.equal(hpOf(m), max - 5, "a ficha fica com o que o aviso diz");
  const panel = renderSelectedTokenEditor(getActiveScene(m.state), TOKEN, true, () => sheetOf(m));
  assert.match(panel, new RegExp(`Vida agora: ${max - 5} de ${max}`));
});

test("R2: cura do Mestre depois de o dono passar de 0 com -1 dá o que o aviso mostra", async () => {
  const m = await mesaKael();
  const max = maxOf(m);
  await gmHp(m, "damage", max);
  assert.equal(hpOf(m), 0);
  await as(m.state, "peerA", () => ACTION_HANDLERS["hp-minus"](m.state, {}, null, { store: m.store }));
  assert.equal(hpOf(m), 0, "o -1 em 0 não mostra PV negativo");
  await gmHp(m, "heal", 4);
  assert.match(m.state.mapNotice, new RegExp(`Kael recuperou 4 de Vida \\(4/${max}\\)`));
  assert.equal(hpOf(m), 4, "a ficha fica com o que o aviso diz");
});
