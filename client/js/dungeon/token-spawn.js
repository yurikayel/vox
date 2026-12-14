/**
 * @file Casa onde nasce um token novo na Mesa: a casa livre do andar ativo mais perto do centro do mapa que está na
 * tela. Conta pura, sem DOM; só usa as funções públicas da geometria da Mesa (`vtt-geometry.js`), que não muda aqui.
 * @module dungeon/token-spawn
 */
import { cellToWorldCenter, clampTokenToFloor, createCamera, screenToWorld, snapWorldToCell } from "./vtt-geometry.js";

const DEFAULT_FLOOR_W = 768;
const DEFAULT_FLOOR_H = 576;

/** Colunas e linhas do andar: a última casa válida, presa ao andar pela própria geometria, mais um. */
function floorCellCount(floor) {
  const last = clampTokenToFloor(1e9, 1e9, 1, floor);
  return { cols: last.x + 1, rows: last.y + 1 };
}

function occupiedCells(floor, tokens) {
  const z = Number(floor?.z) || 0;
  const taken = new Set();
  for (const t of tokens || []) {
    if ((Number(t?.floorZ) || 0) !== z) continue;
    const size = Math.max(1, Math.trunc(Number(t.sizeCells) || 1));
    for (let i = 0; i < size * size; i += 1) taken.add(`${t.x + (i % size)},${t.y + Math.floor(i / size)}`);
  }
  return taken;
}

/**
 * Casa livre do andar mais perto de um ponto do mundo (distância de centro a centro, grade quadrada ou hex).
 * Casas cobertas por tokens do mesmo andar, inclusive os grandes, contam como ocupadas. No empate vale a primeira na
 * leitura (linha a linha, da esquerda para a direita). Sem nenhuma casa livre, a casa do ponto, presa ao andar.
 * @param {{ z?: number, widthPx?: number, heightPx?: number, grid?: object }} floor Andar.
 * @param {Array<{ x: number, y: number, sizeCells?: number, floorZ?: number }>} tokens Tokens da cena.
 * @param {{ wx: number, wy: number }} point Ponto no mundo (pixels do mapa).
 * @returns {{ x: number, y: number }} Coluna e linha da casa.
 */
export function nearestFreeCell(floor, tokens, point) {
  const grid = floor?.grid || {};
  const { cols, rows } = floorCellCount(floor);
  const taken = occupiedCells(floor, tokens);
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < cols * rows; i += 1) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    const c = cellToWorldCenter(x, y, grid);
    const dist = (c.wx - point.wx) ** 2 + (c.wy - point.wy) ** 2;
    if (dist < bestDist && !taken.has(`${x},${y}`)) [best, bestDist] = [{ x, y }, dist];
  }
  if (best) return best;
  const snap = snapWorldToCell(point.wx, point.wy, grid);
  return clampTokenToFloor(snap.x, snap.y, 1, floor);
}

/**
 * Ponto do mundo no centro do mapa que está na tela. Sem o tamanho da tela (mapa ainda não desenhado), o centro do andar.
 * @param {{ widthPx?: number, heightPx?: number }} floor Andar.
 * @param {{ panX: number, panY: number, zoom: number }|null|undefined} camera Câmera atual.
 * @param {{ w: number, h: number }|null|undefined} viewport Tamanho do mapa na tela, em pixels CSS.
 * @returns {{ wx: number, wy: number }} Ponto no mundo.
 */
export function viewCenterWorld(floor, camera, viewport) {
  const w = Number(viewport?.w) || 0;
  const h = Number(viewport?.h) || 0;
  if (w > 0 && h > 0) return screenToWorld(w / 2, h / 2, createCamera(camera || {}));
  return { wx: (Number(floor?.widthPx) || DEFAULT_FLOOR_W) / 2, wy: (Number(floor?.heightPx) || DEFAULT_FLOOR_H) / 2 };
}

/**
 * Casa onde um token novo nasce: a posição pedida, se veio inteira; se não, a casa livre do andar ativo mais perto do
 * centro do mapa que está na tela.
 * @param {{ floors: object[], activeFloorZ?: number, tokens?: object[] }} scene Cena ativa.
 * @param {{ x?: number, y?: number }|null|undefined} wanted Posição pedida (opcional).
 * @param {{ panX: number, panY: number, zoom: number }|null|undefined} camera Câmera atual.
 * @param {{ w: number, h: number }|null|undefined} viewport Tamanho do mapa na tela, em pixels CSS.
 * @returns {{ x: number, y: number }} Coluna e linha.
 */
export function spawnCellNearView(scene, wanted, camera, viewport) {
  if (Number.isFinite(wanted?.x) && Number.isFinite(wanted?.y)) return { x: wanted.x, y: wanted.y };
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  return nearestFreeCell(floor, scene.tokens, viewCenterWorld(floor, camera, viewport));
}
