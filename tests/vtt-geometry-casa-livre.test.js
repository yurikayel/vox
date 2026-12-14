/**
 * @file Casa livre onde nasce um token novo (`nearestFreeCell` em `vtt-geometry.js`): andar cheio, outro andar e grade hex.
 * Os casos pela tela (formulário e bandeja) estão em `mesa-token-casa-livre-iniciativa-ficha.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { cellToWorldCenter, nearestFreeCell } from "../client/js/dungeon/vtt-geometry.js";

test("geometria: andar cheio devolve a casa do ponto presa ao andar; grade hex também acha casa livre", () => {
  const cheio = { z: 0, widthPx: 128, heightPx: 128, grid: { type: "square", cellPx: 64 } };
  const todos = [0, 1, 2, 3].map((i) => ({ x: i % 2, y: Math.floor(i / 2), floorZ: 0 }));
  assert.deepEqual(nearestFreeCell(cheio, todos, { wx: 999, wy: 10 }), { x: 1, y: 0 });
  const outroAndar = todos.map((t) => ({ ...t, floorZ: 1 }));
  assert.deepEqual(nearestFreeCell(cheio, outroAndar, { wx: 70, wy: 70 }), { x: 1, y: 1 });
  const hex = { z: 0, widthPx: 640, heightPx: 640, grid: { type: "hex", cellPx: 64 } };
  const alvo = cellToWorldCenter(4, 3, hex.grid);
  assert.deepEqual(nearestFreeCell(hex, [], alvo), { x: 4, y: 3 });
  assert.notDeepEqual(nearestFreeCell(hex, [{ x: 4, y: 3, floorZ: 0 }], alvo), { x: 4, y: 3 });
});
