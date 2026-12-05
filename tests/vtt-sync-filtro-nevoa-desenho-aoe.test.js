/**
 * @file Zero-Spoiler da névoa nos deltas de desenho e AoE: o que o snapshot esconde por estar fora da área revelada
 * também não segue como delta (senão o jogador vê o traço/área por baixo da névoa até o próximo snapshot).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createSceneDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

const P = "vx_p1";
const drawingAt = (wx, wy, layer = "player") => ({ drawingId: `d-${wx}`, layer, points: [{ wx, wy }, { wx: wx + 10, wy: wy + 10 }] });
const aoeAt = (wx, wy, layer = "player") => ({ aoeId: `a-${wx}`, layer, kind: "circle", wx, wy });

function state(fogEnabled = true) {
  const drawing = drawingAt(600, 450);
  const aoe = aoeAt(600, 450);
  const scene = createSceneDoc({
    sceneId: "sc",
    floors: [{ z: 0, grid: { cellPx: 64 }, fog: { enabled: fogEnabled, revealedRects: [{ id: "r", x: 0, y: 0, w: 256, h: 256 }] }, drawings: [drawing], aoes: [aoe] }],
  });
  return { ...createCampaign({ id: "camp-n", name: "N" }), scenesById: { sc: scene }, activeSceneId: "sc" };
}
const send = (campaign, type, payload) => filterOpForPlayer(campaign, { type, payload: { sceneId: "sc", floorZ: 0, ...payload } }, P);

test("o snapshot esconde traço e área fora da névoa revelada (referência)", () => {
  const f = projectStateForPlayer(state(), "player", P).scenesById.sc.floors[0];
  assert.equal(f.drawings.length, 0);
  assert.equal(f.aoes.length, 0);
});

test("DRAWING_ADD fora da área revelada não segue cru ao jogador", () => {
  const out = send(state(), "DRAWING_ADD", { drawing: drawingAt(600, 450) });
  assert.notEqual(out?.type, "DRAWING_ADD");
});

test("AOE_UPSERT fora da área revelada não segue cru ao jogador", () => {
  const out = send(state(), "AOE_UPSERT", { aoe: aoeAt(600, 450) });
  assert.notEqual(out?.type, "AOE_UPSERT");
});

test("DRAWING_ADD e AOE_UPSERT dentro da área revelada seguem como delta", () => {
  assert.equal(send(state(), "DRAWING_ADD", { drawing: drawingAt(70, 70) })?.type, "DRAWING_ADD");
  assert.equal(send(state(), "AOE_UPSERT", { aoe: aoeAt(100, 100) })?.type, "AOE_UPSERT");
});

test("sem névoa ligada, os deltas seguem em qualquer ponto", () => {
  assert.equal(send(state(false), "DRAWING_ADD", { drawing: drawingAt(600, 450) })?.type, "DRAWING_ADD");
  assert.equal(send(state(false), "AOE_UPSERT", { aoe: aoeAt(600, 450) })?.type, "AOE_UPSERT");
});

test("camada do Mestre nunca segue, com ou sem névoa", () => {
  assert.equal(send(state(false), "DRAWING_ADD", { drawing: drawingAt(70, 70, "gm") }), null);
  assert.equal(send(state(false), "AOE_UPSERT", { aoe: aoeAt(70, 70, "gm") }), null);
});

test("traço com um ponto fora da área revelada não segue (todos os pontos precisam estar à vista)", () => {
  const drawing = { drawingId: "misto", layer: "player", points: [{ wx: 70, wy: 70 }, { wx: 600, wy: 450 }] };
  assert.notEqual(send(state(), "DRAWING_ADD", { drawing })?.type, "DRAWING_ADD");
});
