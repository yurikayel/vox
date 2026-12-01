/**
 * @file O chip "Só para o Mestre" vale para a próxima rolagem, seja qual for: teste de atributo ou perícia, ataque, dano,
 * rolagem rápida e fórmula livre. Antes só os testes de atributo e perícia liam o chip; o ataque, o dano e a fórmula saíam
 * PÚBLICOS e ainda gastavam o chip (`recordFormulaRoll` o desligava em qualquer rolagem), então a pessoa armava o secreto e a
 * mesa via o ataque. Agora a rolagem que consome o chip sai com `visibility: "gm"`, o que o `filterRollOp` esconde dos outros
 * jogadores (o autor e o Mestre veem). Fórmula inválida não é rolagem e não gasta o chip; o painel do HUD, onde o chip não
 * aparece, o ignora; `/blind` continua cego.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { recordFormulaRoll, recordSheetActionRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

/** Ficha com um ataque que tem dano, e um par que captura as ops que iriam à mesa. */
function mesa() {
  const state = createDungeonSessionState({ viewerRole: "player", campaignId: "", syncPeer: null });
  Object.assign(state.sheet, { system: { id: "t20", version: 1 }, attributes_lww: { level: 3, abilities: { dex: 14 } }, pools_base: { hp_max: 20, hp_current: 20 }, inventory_orset: {} });
  state.sheet.sheet_meta = { clickable_actions: [{ id: "a1", label: "Espada", roll: "1d20+2", damage: "1d8+1", tag: "ataque" }] };
  state.loreNodes = [];
  state.vttKeypair = { routeId: "autor" };
  state.sent = [];
  state.syncPeer = { dispatchOp: async (op) => { state.sent.push(op); return null; } };
  return state;
}

const rolagens = (state) => state.sent.filter((op) => op.type === "ROLL_RECORDED");

test("a) ataque e dano com o chip ligado saem gm: o outro jogador não recebe nenhuma das duas, o autor e o Mestre veem", async () => {
  const state = mesa();
  state.rollSecret = true;
  const r = await recordSheetActionRoll(state, "a1");
  assert.equal(r.ok, true);
  assert.equal(r.attack.visibility, "gm", "o ataque é secreto");
  assert.equal(r.damage.visibility, "gm", "o dano também");
  const ops = rolagens(state);
  assert.equal(ops.length, 2, "a mesa recebeu a rolagem de ataque e a de dano (o Mestre as vê)");
  for (const op of ops) {
    assert.equal(op.payload.rollResult.visibility, "gm");
    assert.equal(filterOpForPlayer(null, op, "outro-jogador"), null, "o outro jogador não vê");
    assert.equal(filterOpForPlayer(null, op, "autor"), op, "o autor vê o eco");
  }
  assert.equal(state.rollSecret, false, "o chip foi gasto pelas duas rolagens secretas");
  assert.ok(state.rolls.every((x) => x.visibility === "gm"), "a crônica local marca as duas como gm");
});

test("b) o botão de ação pelo tratador do clique, e a rolagem rápida, também saem gm", async () => {
  const state = mesa();
  state.rollSecret = true;
  await ACTION_HANDLERS["roll-action"](state, { dataset: { actionId: "a1" } }, null, {});
  assert.deepEqual(rolagens(state).map((op) => op.payload.rollResult.visibility), ["gm", "gm"]);
  assert.equal(state.rollSecret, false);
  state.rollSecret = true;
  await ACTION_HANDLERS["roll-quick"](state, { dataset: { formula: "1d20" } }, null, {});
  assert.equal(rolagens(state).at(-1).payload.rollResult.visibility, "gm");
  assert.equal(filterOpForPlayer(null, rolagens(state).at(-1), "outro-jogador"), null);
  assert.equal(state.rollSecret, false);
});

test("c) fórmula livre com o chip ligado sai gm, mesmo com /roll explícito; /gmroll segue gm e /blind segue cego", async () => {
  for (const [entrada, esperado] of [["1d6", "gm"], ["/roll 1d6", "gm"], ["/r 1d6 # x", "gm"], ["/gmroll 1d6", "gm"], ["/blind 1d6", "blind"],
    // O prefixo não distingue maiúsculas (PREFIX_RE é /i): com o chip ligado, `/R` e `/ROLL` também saem gm.
    ["/R 1d6", "gm"], ["/ROLL 1d6 # x", "gm"], ["/GMROLL 1d6", "gm"], ["/Blind 1d6", "blind"],
    // As formas longas dos dois prefixos que ficam como estão: `/blindroll` segue cego e `/gm` segue gm.
    ["/blindroll 1d6", "blind"], ["/gm 1d6", "gm"]]) {
    const state = mesa();
    state.rollSecret = true;
    const r = await recordFormulaRoll(state, entrada);
    assert.equal(r.ok, true, entrada);
    assert.equal(r.visibility, esperado, `${entrada} → ${esperado}`);
    assert.equal(state.rollSecret, false, `${entrada}: o chip foi gasto`);
  }
});

test("d) sem o chip, o ataque, o dano e a fórmula seguem públicos (controle)", async () => {
  const state = mesa();
  const r = await recordSheetActionRoll(state, "a1");
  assert.equal(r.attack.visibility, "public");
  assert.equal(r.damage.visibility, "public");
  assert.equal((await recordFormulaRoll(state, "1d6")).visibility, "public");
  assert.equal(filterOpForPlayer(null, rolagens(state)[0], "outro-jogador"), rolagens(state)[0], "a pública chega ao outro jogador");
});

test("e) o chip vale uma rolagem só: a seguinte, depois do ataque secreto, sai pública", async () => {
  const state = mesa();
  state.rollSecret = true;
  await recordSheetActionRoll(state, "a1");
  const seguinte = await recordFormulaRoll(state, "1d6");
  assert.equal(seguinte.visibility, "public");
});

test("f) fórmula inválida não é rolagem: não gasta o chip, e a próxima válida sai gm", async () => {
  const state = mesa();
  state.rollSecret = true;
  const ruim = await recordFormulaRoll(state, "isso não é dado");
  assert.equal(ruim.ok, false);
  assert.equal(state.rollSecret, true, "o chip continua armado");
  const boa = await recordFormulaRoll(state, "1d6");
  assert.equal(boa.visibility, "gm");
  assert.equal(state.rollSecret, false);
});

test("g) no painel do HUD o chip não aparece: o ataque e a rolagem rápida saem públicos, ignoram o chip e o desligam", async () => {
  const state = mesa();
  const noHud = { dataset: { actionId: "a1", formula: "1d20" }, closest: (sel) => (sel === "[data-hud-panel]" ? {} : null) };
  state.rollSecret = true;
  await ACTION_HANDLERS["roll-action"](state, noHud, null, {});
  assert.deepEqual(rolagens(state).map((op) => op.payload.rollResult.visibility), ["public", "public"]);
  assert.equal(state.rollSecret, false);
  state.rollSecret = true;
  await ACTION_HANDLERS["roll-quick"](state, noHud, null, {});
  assert.equal(rolagens(state).at(-1).payload.rollResult.visibility, "public");
  assert.equal(state.rollSecret, false);
});

test("h) `secret` manda no chip: false rola pública e ignora o chip, true força o Mestre sem o chip", async () => {
  const state = mesa();
  state.rollSecret = true;
  const r = await recordFormulaRoll(state, "1d20", { secret: false });
  assert.equal(r.visibility, "public", "secret: false manda no chip");
  assert.equal(state.rollSecret, false, "a chamada desliga o chip; o pedido de teste o restaura logo depois de lançar");
  const gm = await recordFormulaRoll(state, "1d20", { secret: true });
  assert.equal(gm.visibility, "gm", "secret: true força o Mestre sem o chip");
});
