import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createInitiativeState } from "../client/js/dungeon/vtt-tactics-schema.js";
import { createFloorDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import {
  isPlayerAuthorizedForTacticsOp,
  projectInitiativeForPlayer,
  projectTacticsFloorForPlayer,
  TACTICS_OP_HANDLERS,
} from "../client/js/dungeon/vtt-tactics-reducer.js";

test("vtt-tactics-reducer: projectTacticsFloorForPlayer Zero-Spoiler", () => {
  const floor = createFloorDoc({
    doors: [
      { doorId: "pub", state: "open" },
      { doorId: "sec", state: "secret" },
    ],
    drawings: [
      { drawingId: "d-pl", layer: "player", points: [{ wx: 0, wy: 0 }] },
      { drawingId: "d-gm", layer: "gm", points: [{ wx: 1, wy: 1 }] },
    ],
    aoes: [{ aoeId: "a-pl", layer: "player" }, { aoeId: "a-gm", layer: "gm" }],
  });
  const view = projectTacticsFloorForPlayer(floor);
  assert.deepEqual(view.doors.map((d) => d.doorId), ["pub"]);
  assert.deepEqual(view.drawings.map((d) => d.drawingId), ["d-pl"]);
  assert.deepEqual(view.aoes.map((a) => a.aoeId), ["a-pl"]);
});

test("vtt-tactics-reducer: projectInitiativeForPlayer oculta GM/hidden e ajusta turnIndex", () => {
  const scenes = {
    sc1: {
      tokens: [{ tokenId: "gm-t", layer: "gm" }, { tokenId: "pl-t", layer: "player" }],
    },
  };
  const initiative = {
    active: true,
    round: 2,
    turnIndex: 1,
    entries: [
      { id: "e-pl", tokenId: "pl-t", name: "Lyra", roll: 18, hidden: false },
      { id: "e-gm", tokenId: "gm-t", name: "Boss", roll: 20, hidden: false },
      { id: "e-hid", tokenId: "", name: "Trap", roll: 15, hidden: true },
    ],
  };
  const view = projectInitiativeForPlayer(initiative, { sc1: scenes.sc1 });
  assert.equal(view.entries.length, 1);
  assert.equal(view.entries[0].tokenId, "pl-t");
  assert.equal(view.turnIndex, 0);
});

test("vtt-tactics-reducer: isPlayerAuthorizedForTacticsOp fail-closed e INITIATIVE_RESET", () => {
  let c = createCampaign({ id: "red-1", gmRouteId: "vx_gm" });
  c.scenesById["sc-cripta"].tokens[0].ownerRouteId = "vx_p1";
  const floor = c.scenesById["sc-cripta"].floors[0];
  floor.doors.push({ doorId: "toggle-me", state: "closed", x1: 0, y1: 0, x2: 1, y2: 0 });

  assert.equal(isPlayerAuthorizedForTacticsOp(c, { type: "DRAWING_ADD", payload: { drawing: { layer: "player" } } }), true);
  assert.equal(isPlayerAuthorizedForTacticsOp(c, { type: "DRAWING_ADD", payload: { drawing: { layer: "gm" } } }), false);
  assert.equal(isPlayerAuthorizedForTacticsOp(c, { type: "DOOR_STATE_SET", payload: { sceneId: "sc-cripta", floorZ: 0, doorId: "toggle-me", state: "open" } }), true);
  assert.equal(isPlayerAuthorizedForTacticsOp(c, { type: "FOG_SET", payload: {} }), false);
  assert.equal(
    isPlayerAuthorizedForTacticsOp(c, { type: "TOKEN_CHANGE_FLOOR", actor: "vx_p1", payload: { tokenId: "tok-lyra", floorZ: 0 } }),
    true,
  );

  c = { ...c, initiative: { active: true, round: 3, turnIndex: 1, entries: [{ id: "x" }] } };
  const next = TACTICS_OP_HANDLERS.INITIATIVE_RESET(c);
  assert.equal(next.initiative.active, false);
  assert.equal(next.initiative.entries.length, 0);
  assert.equal(next.initiative.round, 1);
});
const TACTICS_INIT = (i) => createInitiativeState(i);
function initState() {
  const mk = (id, roll, tokenId) => ({ id, tokenId, name: id, roll, tieBreak: 0, hidden: false });
  const st = {
    scenesById: { s: { tokens: ["tb", "td"].map((tokenId) => ({ tokenId, conditions: [{ id: "c1", label: "Atordoado", durationRounds: 3 }] })) } },
    initiative: { active: true, round: 1, turnIndex: 1, entries: [mk("A", 20, "ta"), mk("B", 15, "tb"), mk("C", 10, "tc")] },
  };
  return { ...st, initiative: TACTICS_INIT(st.initiative) };
}
const activeOf = (st) => st.initiative.entries[st.initiative.turnIndex].name;
const idOf = (st, name) => st.initiative.entries.find((e) => e.name === name).id;
const durOf = (st, tid) => st.scenesById.s.tokens.find((t) => t.tokenId === tid).conditions[0]?.durationRounds;

test("iniciativa: entrada nova com roll maior não passa a vez a outro combatente", () => {
  const st = TACTICS_OP_HANDLERS.INITIATIVE_SET_ENTRY(initState(), { opId: "o1", payload: { entry: { tokenId: "td", name: "D", roll: 18 } } });
  assert.deepEqual(st.initiative.entries.map((e) => e.name), ["A", "D", "B", "C"]);
  assert.equal(activeOf(st), "B");
  const nx = TACTICS_OP_HANDLERS.INITIATIVE_NEXT(st);
  assert.equal(durOf(nx, "tb"), 2, "tick vai ao combatente que terminou o turno (B)");
  assert.equal(durOf(nx, "td"), 3);
  assert.equal(activeOf(nx), "C");
});

test("iniciativa: na montagem (antes do primeiro próximo) a vez fica no topo quando entra roll maior", () => {
  const base = initState();
  const setup = { ...base, initiative: TACTICS_INIT({ ...base.initiative, turnIndex: 0 }) };
  const st = TACTICS_OP_HANDLERS.INITIATIVE_SET_ENTRY(setup, { opId: "o1", payload: { entry: { tokenId: "td", name: "D", roll: 25 } } });
  assert.deepEqual(st.initiative.entries.map((e) => e.name), ["D", "A", "B", "C"]);
  assert.equal(activeOf(st), "D", "combate não começou: quem tem a maior iniciativa abre");
  assert.equal(st.initiative.round, 1);
});

test("iniciativa: com o combate em curso e a vez de volta ao topo (rodada 2), novato com roll maior não toma a vez", () => {
  const base = initState();
  const wrapped = { ...base, initiative: TACTICS_INIT({ ...base.initiative, turnIndex: 0, round: 2 }) };
  const st = TACTICS_OP_HANDLERS.INITIATIVE_SET_ENTRY(wrapped, { opId: "o1", payload: { entry: { tokenId: "td", name: "D", roll: 25 } } });
  assert.deepEqual(st.initiative.entries.map((e) => e.name), ["D", "A", "B", "C"]);
  assert.equal(activeOf(st), "A", "a vez segue com quem já estava agindo");
  assert.equal(st.initiative.round, 2);
});

test("iniciativa: remover combatente antes do ativo mantém o ativo; remover o ativo passa ao sucessor", () => {
  const base = initState();
  const st = TACTICS_OP_HANDLERS.INITIATIVE_REMOVE_ENTRY(base, { payload: { entryId: idOf(base, "A") } });
  assert.equal(activeOf(st), "B");
  const st2 = TACTICS_OP_HANDLERS.INITIATIVE_REMOVE_ENTRY(base, { payload: { entryId: idOf(base, "B") } });
  assert.equal(activeOf(st2), "C");
});
