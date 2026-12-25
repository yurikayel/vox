/**
 * @file Sub-redutor puro da Entrega 3 (Tático & Combate): iniciativa com decremento de condições,
 * névoa de guerra, desenhos, áreas de efeito, portas, andares, permissões e projeção Zero-Spoiler.
 * @module dungeon/vtt-tactics-reducer
 */
import { createFloorDoc } from "./vtt-scene-schema.js";
import { clampTokenToFloor } from "./vtt-geometry.js";
import { isDoorRevealedByFog, isPointRevealedByFog, isTokenRevealedByFog } from "./vtt-tactics-geometry.js";
import {
  createAoeDoc,
  createDoorDoc,
  createDrawingDoc,
  createFogState,
  createInitiativeState,
  normalizeTokenConditions,
  sortInitiativeEntries,
} from "./vtt-tactics-schema.js";

function updateScene(state, sceneId, updater) {
  const id = sceneId || state.activeSceneId;
  const current = state.scenesById?.[id];
  if (!current) return state;
  return { ...state, scenesById: { ...state.scenesById, [id]: updater(current) } };
}

function updateFloor(state, sceneId, floorZ, updater) {
  return updateScene(state, sceneId, (scene) => {
    const z = Number.isFinite(Number(floorZ)) ? Math.trunc(Number(floorZ)) : scene.activeFloorZ;
    const floors = scene.floors.map((f) => (f.z === z ? updater(f) : f));
    return { ...scene, floors };
  });
}

function findTokenById(state, tokenId) {
  for (const scene of Object.values(state.scenesById || {})) {
    const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
    if (tok) return tok;
  }
  return null;
}

function decrementConditionsForToken(state, tokenId) {
  if (!tokenId) return state;
  const scenesById = {};
  for (const [id, scene] of Object.entries(state.scenesById || {})) {
    const tokens = (scene.tokens || []).map((t) => {
      if (t.tokenId !== tokenId) return t;
      const nextConds = normalizeTokenConditions(t.conditions)
        .map((c) => (c.durationRounds === null ? c : { ...c, durationRounds: c.durationRounds - 1 }))
        .filter((c) => c.durationRounds === null || c.durationRounds > 0);
      return { ...t, conditions: nextConds };
    });
    scenesById[id] = { ...scene, tokens };
  }
  return { ...state, scenesById };
}

/** Posição do combatente ativo (por id da entrada) numa lista reordenada; `fallback` quando ele saiu. */
function indexOfActive(entries, activeId, fallback) {
  const idx = activeId ? entries.findIndex((e) => e.id === activeId) : -1;
  return idx >= 0 ? idx : fallback;
}

function buildInitiativeEntry(state, op) {
  const raw = op.payload?.entry || {};
  const tok = raw.tokenId ? findTokenById(state, raw.tokenId) : null;
  return {
    id: raw.id || (raw.tokenId ? `init-${raw.tokenId}` : `init-${op.opId}`),
    tokenId: String(raw.tokenId || ""),
    name: String(raw.name || tok?.name || "Combatente").trim().slice(0, 48),
    roll: Math.trunc(Number(raw.roll) || 0),
    tieBreak: Number(raw.tieBreak) || 0,
    hidden: Boolean(raw.hidden || tok?.layer === "gm"),
  };
}

function applyInitiativeSetEntry(state, op) {
  const init = createInitiativeState(state.initiative);
  const entry = buildInitiativeEntry(state, op);
  const rest = init.entries.filter((e) => e.id !== entry.id && (!entry.tokenId || e.tokenId !== entry.tokenId));
  const activeOld = init.entries[init.turnIndex];
  const activeId = activeOld && !rest.some((e) => e.id === activeOld.id) ? entry.id : activeOld?.id;
  const entries = sortInitiativeEntries([...rest, entry]);
  // Na montagem (rodada 1, vez no topo, antes do primeiro "próximo") a vez fica no topo; em combate, acompanha o ativo.
  const started = init.round > 1 || init.turnIndex > 0;
  const turnIndex = started ? indexOfActive(entries, activeId, 0) : 0;
  return { ...state, initiative: createInitiativeState({ ...init, active: true, entries, turnIndex }) };
}

function applyInitiativeRemoveEntry(state, op) {
  const init = createInitiativeState(state.initiative);
  const entries = init.entries.filter((e) => e.id !== op.payload?.entryId && e.tokenId !== op.payload?.tokenId);
  const activeId = init.entries[init.turnIndex]?.id;
  // Se o ativo saiu, a vez passa a quem ocupa o mesmo lugar na lista (o sucessor).
  const turnIndex = indexOfActive(entries, activeId, entries.length ? init.turnIndex % entries.length : 0);
  return { ...state, initiative: createInitiativeState({ ...init, active: entries.length > 0, entries, turnIndex }) };
}

function applyInitiativeNext(state) {
  const init = createInitiativeState(state.initiative);
  if (!init.entries.length) return state;
  const ending = init.entries[init.turnIndex];
  const afterTick = decrementConditionsForToken(state, ending?.tokenId);
  const nextIndex = (init.turnIndex + 1) % init.entries.length;
  const nextRound = nextIndex === 0 ? init.round + 1 : init.round;
  return { ...afterTick, initiative: { ...init, active: true, turnIndex: nextIndex, round: nextRound } };
}

function applyInitiativeReset(state) {
  return { ...state, initiative: createInitiativeState({ active: false, round: 1, turnIndex: 0, entries: [] }) };
}

function applyTokenConditionSet(state, op) {
  const rawCond = op.payload?.condition;
  if (!rawCond || !op.payload?.tokenId) return state;
  return updateScene(state, op.payload?.sceneId, (scene) => ({
    ...scene,
    tokens: scene.tokens.map((t) => {
      if (t.tokenId !== op.payload.tokenId) return t;
      const incoming = normalizeTokenConditions([rawCond])[0];
      if (!incoming) return t;
      const existing = normalizeTokenConditions(t.conditions).filter((c) => c.id !== incoming.id);
      return { ...t, conditions: [...existing, incoming] };
    }),
  }));
}

function applyTokenConditionRemove(state, op) {
  const condId = String(op.payload?.conditionId || "").trim().toLowerCase();
  if (!condId || !op.payload?.tokenId) return state;
  return updateScene(state, op.payload?.sceneId, (scene) => ({
    ...scene,
    tokens: scene.tokens.map((t) => (
      t.tokenId !== op.payload.tokenId
        ? t
        : { ...t, conditions: normalizeTokenConditions(t.conditions).filter((c) => c.id !== condId) }
    )),
  }));
}

function applyFogSet(state, op) {
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => {
    const fog = createFogState(floor.fog);
    const enabled = op.payload?.enabled !== undefined ? Boolean(op.payload.enabled) : fog.enabled;
    if (op.payload?.reset) return { ...floor, fog: { enabled, revealedRects: [] } };
    let rects = [...fog.revealedRects];
    if (op.payload?.revealRect) {
      const r = op.payload.revealRect;
      rects.push({ id: r.id || `fog-${op.opId}`, x: Math.round(r.x), y: Math.round(r.y), w: Math.max(8, Math.round(r.w)), h: Math.max(8, Math.round(r.h)) });
    }
    if (op.payload?.hideRectId) rects = rects.filter((r) => r.id !== op.payload.hideRectId);
    return { ...floor, fog: createFogState({ enabled, revealedRects: rects }) };
  });
}

function applyDrawingAdd(state, op) {
  const raw = op.payload?.drawing;
  if (!raw?.points?.length) return state;
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => {
    const drw = createDrawingDoc({ ...raw, drawingId: raw.drawingId || `drw-${op.opId}`, author: op.actor });
    return { ...floor, drawings: [...(floor.drawings || []), drw].slice(-120) };
  });
}

function applyDrawingClear(state, op) {
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => ({ ...floor, drawings: [] }));
}

function applyAoeUpsert(state, op) {
  const raw = op.payload?.aoe;
  if (!raw) return state;
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => {
    const aoe = createAoeDoc({ ...raw, aoeId: raw.aoeId || `aoe-${op.opId}` });
    const rest = (floor.aoes || []).filter((a) => a.aoeId !== aoe.aoeId);
    return { ...floor, aoes: [...rest, aoe].slice(-24) };
  });
}

function applyAoeRemove(state, op) {
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => ({
    ...floor,
    aoes: (floor.aoes || []).filter((a) => a.aoeId !== op.payload?.aoeId),
  }));
}

function applyAoeClear(state, op) {
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => ({ ...floor, aoes: [] }));
}

function applyDoorUpsert(state, op) {
  const raw = op.payload?.door;
  if (!raw) return state;
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => {
    const door = createDoorDoc({ ...raw, doorId: raw.doorId || `door-${op.opId}` });
    const rest = (floor.doors || []).filter((d) => d.doorId !== door.doorId);
    return { ...floor, doors: [...rest, door] };
  });
}

function applyDoorStateSet(state, op) {
  const nextState = op.payload?.state;
  if (!["closed", "open", "locked", "secret"].includes(nextState)) return state;
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => ({
    ...floor,
    doors: (floor.doors || []).map((d) => (d.doorId === op.payload?.doorId ? { ...d, state: nextState } : d)),
  }));
}

function applyDoorRemove(state, op) {
  return updateFloor(state, op.payload?.sceneId, op.payload?.floorZ, (floor) => ({
    ...floor,
    doors: (floor.doors || []).filter((d) => d.doorId !== op.payload?.doorId),
  }));
}

function applyFloorAdd(state, op) {
  return updateScene(state, op.payload?.sceneId, (scene) => {
    const base = scene.floors[0];
    const maxZ = Math.max(...scene.floors.map((f) => f.z));
    const z = Number.isFinite(Number(op.payload?.floor?.z)) ? Math.trunc(Number(op.payload.floor.z)) : maxZ + 1;
    if (scene.floors.some((f) => f.z === z)) return scene;
    const floor = createFloorDoc({
      widthPx: base?.widthPx,
      heightPx: base?.heightPx,
      grid: base?.grid,
      ...op.payload?.floor,
      z,
      name: op.payload?.floor?.name || (z < 0 ? `Subsolo ${Math.abs(z)}` : `${z}º Andar`),
    });
    const floors = [...scene.floors, floor].sort((a, b) => a.z - b.z);
    return { ...scene, floors, activeFloorZ: op.payload?.select ? z : scene.activeFloorZ };
  });
}

function applyFloorSelect(state, op) {
  const targetZ = Math.trunc(Number(op.payload?.floorZ));
  if (!Number.isFinite(targetZ)) return state;
  return updateScene(state, op.payload?.sceneId, (scene) => (
    scene.floors.some((f) => f.z === targetZ) ? { ...scene, activeFloorZ: targetZ } : scene
  ));
}

function applyTokenChangeFloor(state, op) {
  const { tokenId, sceneId, x, y, floorZ } = op.payload || {};
  return updateScene(state, sceneId, (scene) => {
    const tokens = scene.tokens.map((t) => (t.tokenId === tokenId ? tokenAt(scene, t, { x, y, floorZ: floorZ ?? NaN }) || t : t));
    return { ...scene, tokens };
  });
}

/** Mapa de redutores puros das operações táticas da Entrega 3. */
export const TACTICS_OP_HANDLERS = Object.freeze({
  INITIATIVE_SET_ENTRY: applyInitiativeSetEntry,
  INITIATIVE_REMOVE_ENTRY: applyInitiativeRemoveEntry,
  INITIATIVE_NEXT: applyInitiativeNext,
  INITIATIVE_RESET: applyInitiativeReset,
  TOKEN_CONDITION_SET: applyTokenConditionSet,
  TOKEN_CONDITION_REMOVE: applyTokenConditionRemove,
  FOG_SET: applyFogSet,
  DRAWING_ADD: applyDrawingAdd,
  DRAWING_CLEAR: applyDrawingClear,
  AOE_UPSERT: applyAoeUpsert,
  AOE_REMOVE: applyAoeRemove,
  AOE_CLEAR: applyAoeClear,
  DOOR_UPSERT: applyDoorUpsert,
  DOOR_STATE_SET: applyDoorStateSet,
  DOOR_REMOVE: applyDoorRemove,
  FLOOR_ADD: applyFloorAdd,
  FLOOR_SELECT: applyFloorSelect,
  TOKEN_CHANGE_FLOOR: applyTokenChangeFloor,
});

function resolveTargetFloor(state, payload) {
  const scene = state.scenesById?.[payload?.sceneId || state.activeSceneId];
  if (!scene) return null;
  const z = Number.isFinite(Number(payload?.floorZ)) ? Math.trunc(Number(payload.floorZ)) : scene.activeFloorZ;
  return scene.floors?.find((f) => f.z === z) || null;
}

function canPlayerToggleDoor(state, op) {
  const targetState = op.payload?.state;
  if (targetState !== "open" && targetState !== "closed") return false;
  const floor = resolveTargetFloor(state, op.payload);
  const door = floor?.doors?.find((d) => d.doorId === op.payload?.doorId);
  return Boolean(door && (door.state === "closed" || door.state === "open"));
}

/** Rotas que nunca são de jogador: sem dono, mesa antes do convite e a peça inicial do Mestre. */
const GM_SIDE_ROUTES = new Set(["", "local", "gm"]);

/**
 * Rota de quem joga com a ficha, pela ficha exata que o documento guarda. O redutor grava ali quem assinou o envio, não o
 * dono escrito na ficha por quem joga.
 * @param {{gmRouteId?: string, sheetsById?: object}|null|undefined} doc Campanha.
 * @param {string} sheetId Id da ficha.
 * @returns {string} Rota da pessoa; vazio quando a ficha é do Mestre, não tem dono ou não existe.
 */
export function sheetPlayerIn(doc, sheetId) {
  const owner = String(doc?.sheetsById?.[sheetId]?.owner_pubkey_p256 || "");
  return GM_SIDE_ROUTES.has(owner) || owner === String(doc.gmRouteId || "") ? "" : owner;
}

/**
 * A ficha não está inteira neste documento: não veio, ou veio reduzida e sem dono, como a ficha alheia chega ao aparelho
 * de quem joga. A marca `reduced` sozinha não basta: ficha gravada por quem joga sempre tem dono no aparelho do Mestre.
 */
function isSheetPartial(doc, sheetId) {
  const sheet = doc.sheetsById?.[sheetId];
  return !sheet || (sheet.reduced === true && !sheet.owner_pubkey_p256);
}

/**
 * A regra da posse da peça ligada a uma ficha: ou é do Mestre, ou é de quem joga com essa ficha. Como a dona da peça
 * ligada também lê e grava a ficha (`isSheetOwner`), uma peça em nome de outra pessoa abriria a ficha para ela; aqui ela
 * volta ao Mestre. Toda op que grava token ou troca o dono de uma ficha passa por esta função. Mesa sem convite não tem
 * jogador, e token sem ficha não abre nada. Só decide onde a ficha está inteira: no aparelho das outras jogadoras vale o
 * dono que o Mestre já conferiu. Peça de ficha que ainda não existe é conferida quando a ficha chega (`SHEET_UPSERT`).
 * @param {object} doc Campanha, já com a ficha como fica depois da op.
 * @param {object} tok Token normalizado.
 * @returns {object} O mesmo token, ou uma cópia em nome do Mestre.
 */
export function withHonestOwner(doc, tok) {
  const gm = String(doc.gmRouteId || "");
  if (!tok.sheetId || GM_SIDE_ROUTES.has(gm) || GM_SIDE_ROUTES.has(tok.ownerRouteId) || tok.ownerRouteId === gm) return tok;
  return isSheetPartial(doc, tok.sheetId) || tok.ownerRouteId === sheetPlayerIn(doc, tok.sheetId) ? tok : { ...tok, ownerRouteId: gm };
}

/**
 * Token na casa pedida, presa ao tamanho do mapa do andar em que ele fica. Serve a mover (sem `floorZ`) e a trocar de
 * andar (sem `x` ou `y`, mantém a coluna ou a linha).
 * @param {{floors: object[]}} scene Cena.
 * @param {object} tok Token.
 * @param {{x?: number, y?: number, floorZ?: number}} to Destino.
 * @returns {object|null} Token no destino, ou `null` quando o andar não existe.
 */
export function tokenAt(scene, tok, to) {
  const z = to.floorZ === undefined ? tok.floorZ : Math.trunc(Number(to.floorZ));
  const floor = scene.floors.find((f) => f.z === z) || (to.floorZ === undefined ? scene.floors[0] : null);
  if (!floor) return null;
  const cell = (wanted, now) => (Number.isFinite(Number(wanted)) ? Number(wanted) : now);
  return { ...tok, floorZ: z, ...clampTokenToFloor(cell(to.x, tok.x), cell(to.y, tok.y), tok.sizeCells, floor) };
}

function isInSight(scene, tok) {
  return isTokenRevealedByFog(tok, scene.floors.find((f) => f.z === tok.floorZ));
}

function isOwnPieceInSight(scene, tok, actor) {
  return Boolean(tok && actor && tok.ownerRouteId === actor && tok.layer === "player" && isInSight(scene, tok));
}

/**
 * Julga a op de jogador que move a peça ou a troca de andar. A peça tem de ser dele e estar à vista dele: camada do
 * jogador, na cena que o Mestre abriu e fora da névoa. O destino também tem de estar fora da névoa, senão a peça sumiria
 * da tela dele sem volta. A resposta só olha a névoa, que o jogador já vê no mapa, nunca o que há debaixo dela.
 * @param {object} state Campanha.
 * @param {{actor?: string, payload?: {sceneId?: string, tokenId?: string, x?: number, y?: number, floorZ?: number}}} op `TOKEN_MOVE` ou `TOKEN_CHANGE_FLOOR`.
 * @returns {"ok"|"fog"|"refused"} `fog`: a peça é dele, mas o destino está coberto.
 */
export function judgePlayerMove(state, op) {
  const scene = state.scenesById?.[state.activeSceneId];
  const { sceneId, tokenId, x, y, floorZ } = op.payload || {};
  if (!scene || (sceneId && sceneId !== state.activeSceneId)) return "refused";
  const tok = scene.tokens?.find((t) => t.tokenId === tokenId);
  if (!isOwnPieceInSight(scene, tok, op.actor)) return "refused";
  const next = tokenAt(scene, tok, op.type === "TOKEN_CHANGE_FLOOR" ? { x, y, floorZ: floorZ ?? NaN } : { x, y });
  if (!next) return "refused";
  return isInSight(scene, next) ? "ok" : "fog";
}

/**
 * Avalia permissões de um não-Mestre para operações táticas da Entrega 3 (fail-closed).
 * @param {object} state Estado da campanha.
 * @param {object} op Operação `VttOp`.
 * @returns {boolean} `true` se um jogador comum pode executar esta operação tática.
 */
export function isPlayerAuthorizedForTacticsOp(state, op) {
  if (op.type === "DRAWING_ADD") return op.payload?.drawing?.layer !== "gm";
  if (op.type === "AOE_UPSERT") return op.payload?.aoe?.layer !== "gm";
  if (op.type === "DOOR_STATE_SET") return canPlayerToggleDoor(state, op);
  if (op.type === "TOKEN_CHANGE_FLOOR") return judgePlayerMove(state, op) === "ok";
  return false;
}

/**
 * Remove portas secretas e desenhos/AoEs da Camada GM de um piso antes do envio a jogadores.
 * @param {object} floor Documento `FloorDoc`.
 * @returns {object} Piso sanitizado (Zero-Spoiler).
 */
export function projectTacticsFloorForPlayer(floor) {
  const seen = (x, y) => isPointRevealedByFog(x, y, floor.fog);
  const cell = Math.max(1, Number(floor.grid?.cellPx) || 64);
  const cellCenter = (o) => seen((Number(floor.grid?.offsetX) || 0) + (Number(o.x) + 0.5) * cell, (Number(floor.grid?.offsetY) || 0) + (Number(o.y) + 0.5) * cell);
  return {
    ...floor,
    doors: (floor.doors || []).filter((d) => d.state !== "secret" && isDoorRevealedByFog(d, floor)),
    drawings: (floor.drawings || []).filter((d) => d.layer !== "gm" && (d.points || []).every((p) => seen(p.wx, p.wy))),
    aoes: (floor.aoes || []).filter((a) => a.layer !== "gm" && seen(a.wx, a.wy)),
    volumes: (floor.volumes || []).filter((v) => v.layer !== "gm" && cellCenter(v)),
    portals: (floor.portals || []).filter((p) => p.layer !== "gm" && cellCenter(p)),
  };
}

/**
 * Filtra entradas ocultas/camada GM do rastreador de iniciativa para jogadores (Zero-Spoiler).
 * @param {object} initiative Estado de iniciativa completo.
 * @param {Record<string, object>} scenesById Mapa de cenas da campanha.
 * @returns {object} Iniciativa projetada sem combatentes secretos; `turnIndex` -1 quando a vez é de um deles.
 */
export function projectInitiativeForPlayer(initiative, scenesById = {}) {
  const init = createInitiativeState(initiative);
  const gmTokenIds = new Set();
  for (const sc of Object.values(scenesById || {})) {
    for (const t of sc.tokens || []) {
      const floor = (sc.floors || []).find((f) => f.z === t.floorZ);
      if (t.layer === "gm" || !isTokenRevealedByFog(t, floor)) gmTokenIds.add(t.tokenId);
    }
  }
  const activeEntryId = init.entries[init.turnIndex]?.id || "";
  const visible = init.entries.filter((e) => !e.hidden && !gmTokenIds.has(e.tokenId));
  // Vez de um combatente oculto: -1 ("vez do Mestre"), para ninguém visível herdar a vez que não é dele.
  const turnIndex = visible.length ? visible.findIndex((e) => e.id === activeEntryId) : 0;
  return { ...init, entries: visible, turnIndex };
}
