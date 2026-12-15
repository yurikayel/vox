/**
 * @file Casa livre onde nasce um token novo (`nearestFreeCell` em `dungeon-scene-actions.js`): andar cheio, outro andar e
 * grade hex. A conta mora fora da geometria protegida da Mesa (`vtt-geometry.js`), que só é lida, e num módulo que já
 * está no precache, para a Mesa abrir sem rede. Os casos pela tela (formulário e
 * bandeja) estão em `mesa-token-casa-livre-iniciativa-ficha.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as geometry from "../client/js/dungeon/vtt-geometry.js";

const spawn = await import("../client/js/dungeon/dungeon-scene-actions.js").catch(() => ({}));
const { cellToWorldCenter } = geometry;
const { nearestFreeCell, spawnCellNearView, viewCenterWorld } = spawn;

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

test("geometria: andar sem tamanho usa 12 x 9 casas e a grade sem cellPx usa 64 px", () => {
  const semTamanho = { z: 0, grid: {} };
  assert.deepEqual(viewCenterWorld(semTamanho, null, null), { wx: 384, wy: 288 });
  assert.deepEqual(nearestFreeCell(semTamanho, [], { wx: 5000, wy: 5000 }), { x: 11, y: 8 });
  const cena = { floors: [semTamanho], activeFloorZ: 0, tokens: [] };
  assert.deepEqual(spawnCellNearView(cena, { x: 2, y: 7 }, null, null), { x: 2, y: 7 });
});

test("geometria protegida: a casa livre mora em dungeon-scene-actions.js, e vtt-geometry.js não ganha essas funções", () => {
  for (const nome of ["nearestFreeCell", "viewCenterWorld", "spawnCellNearView"]) {
    assert.equal(typeof spawn[nome], "function", `${nome} exportada por dungeon-scene-actions.js`);
    assert.equal(nome in geometry, false, `${nome} fora de vtt-geometry.js`);
  }
});
