/**
 * @file Cancelamento de gesto no canvas 2D: `pointercancel` aborta sem confirmar; toque de névoa sem movimento e pinça limpam preview.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attachCanvasInput } from "../client/js/dungeon/canvas-input.js";
import { createDefaultScene } from "../client/js/dungeon/vtt-scene-schema.js";

function setup(tool, tokens = []) {
  const scene = createDefaultScene("local");
  scene.tokens = tokens;
  const listeners = {};
  const canvas = { listeners, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }), addEventListener: (k, fn) => { listeners[k] = fn; }, removeEventListener: () => {} };
  const log = [];
  const rec = (n) => (...a) => log.push([n, ...a]);
  attachCanvasInput(canvas, {
    getScene: () => scene, getCamera: () => ({ panX: 0, panY: 0, zoom: 1 }), getViewerRole: () => "gm", getTool: () => tool,
    onTokenMove: rec("move"), onFogReveal: rec("fog"), onFogPreview: rec("fogPreview"), onDrawingCommit: rec("draw"),
    onAoeCommit: rec("aoe"), onAoePreview: rec("aoePreview"), onDragPreview: rec("dragPreview"), onDraftStroke: rec("draft"),
  });
  return { canvas, log, scene };
}
const at = (x, y, id = 1) => ({ pointerId: id, button: 0, clientX: x, clientY: y });
const commits = (log) => log.filter(([n]) => ["move", "fog", "draw", "aoe"].includes(n));

test("pointercancel não confirma fog, desenho nem AoE e limpa o preview", () => {
  for (const [tool, cleared] of [["fog-reveal", "fogPreview"], ["draw", "draft"], ["aoe", "aoePreview"]]) {
    const { canvas, log } = setup(tool);
    canvas.listeners.pointerdown(at(100, 100));
    canvas.listeners.pointermove(at(200, 220));
    canvas.listeners.pointercancel(at(200, 220));
    assert.deepEqual(commits(log), [], tool);
    assert.deepEqual(log.filter(([n]) => n === cleared).at(-1), [cleared, null], tool);
  }
});

test("pointercancel durante o arraste de token não move e limpa o preview", () => {
  const { canvas, log, scene } = setup("select");
  const tok = { tokenId: "t1", name: "A", x: 1, y: 1, sizeCells: 1, layer: "player", ownerRouteId: "", floorZ: 0 };
  scene.tokens = [tok];
  const probe = (x) => { canvas.listeners.pointerdown(at(1.5 * 64, 1.5 * 64)); canvas.listeners.pointermove(at(x, 1.5 * 64)); };
  probe(4.5 * 64);
  canvas.listeners.pointercancel(at(4.5 * 64, 1.5 * 64));
  assert.deepEqual(commits(log), []);
  assert.ok(log.some(([n, p]) => n === "dragPreview" && p), "houve preview de arraste");
  assert.deepEqual(log.filter(([n]) => n === "dragPreview").at(-1), ["dragPreview", null]);
});

test("toque de névoa sem movimento limpa o preview e não confirma", () => {
  const { canvas, log } = setup("fog-reveal");
  canvas.listeners.pointerdown(at(100, 100));
  canvas.listeners.pointerup(at(100, 100));
  assert.deepEqual(commits(log), []);
  assert.deepEqual(log.at(-1), ["fogPreview", null]);
});

test("segundo ponteiro (pinça) limpa o preview de arraste", () => {
  const { canvas, log, scene } = setup("select");
  scene.tokens = [{ tokenId: "t1", name: "A", x: 1, y: 1, sizeCells: 1, layer: "player", ownerRouteId: "", floorZ: 0 }];
  canvas.listeners.pointerdown(at(1.5 * 64, 1.5 * 64));
  canvas.listeners.pointermove(at(4.5 * 64, 1.5 * 64));
  assert.ok(log.some(([n, p]) => n === "dragPreview" && p), "preview de arraste existe");
  canvas.listeners.pointerdown(at(300, 300, 2));
  assert.deepEqual(log.filter(([n]) => n === "dragPreview").at(-1), ["dragPreview", null]);
});
