/**
 * @file Redutor puro determinístico da Mesa Soberana (E1 + E2): crônica, rolagens, fichas CRDT,
 * notas, cenas 2D, tokens, permissões Mestre/Jogador e projeção Zero-Spoiler fail-closed.
 * @module dungeon/vtt-reducer
 */
import { appendPoolDeltaOp } from "../rpg-sheet-and-lore.js";
import {
  createChronicleEntry,
  createDiceRollEntry,
  createNoteDoc,
  ensureSheetMeta,
  isValidVttId,
  sanitizeVttId,
} from "./vtt-schema.js";
import { createFloorDoc, createSceneDoc, createTokenDoc, hpStatusLabel, normalizeSceneGrid } from "./vtt-scene-schema.js";
import { isTokenRevealedByFog } from "./vtt-tactics-geometry.js";
import {
  isPlayerAuthorizedForTacticsOp,
  projectInitiativeForPlayer,
  judgePlayerMove,
  projectTacticsFloorForPlayer,
  TACTICS_OP_HANDLERS,
  tokenAt,
  withHonestOwner,
} from "./vtt-tactics-reducer.js";
import { CAMPAIGN_OP_HANDLERS, isPlayerAuthorizedForCampaignOp, isPlayerAuthorizedForNoteUpsert } from "./vtt-campaign-reducer.js";
import { projectSheetsForPlayer, withForeignSheetOnToken } from "./vtt-sheet-projection.js";
import { FAIRPLAY_OP_HANDLERS } from "./vtt-fairplay-log.js";
import { SAFETY_OP_HANDLERS, safetyAllowsOp } from "./vtt-safety-reducer.js";
import { activeSheetAfterUpsert, isPlayerAuthorizedForSheetOp, isSheetOp, ownerForUpsert, sheetAfterUpsert } from "./vtt-sheet-auth.js";

const GM_ONLY_OPS = new Set([
  "FAIRPLAY_ADMIT",
  "FAIRPLAY_REVOKE",
  "SCENE_UPSERT",
  "SCENE_SELECT",
  "SCENE_MAP_SET",
  "TOKEN_UPSERT",
  "TOKEN_LAYER_SET",
  "TOKEN_REMOVE",
  "CAMPAIGN_META_UPDATE",
  "CALENDAR_SET",
  "CALENDAR_ADVANCE",
  "NOTE_PIN",
  "NOTE_VISIBILITY",
  "SAFETY_LINES_SET",
  "SAFETY_PAUSE_SET",
  "SAFETY_MUTE_SET",
  "SAFETY_EXPEL", "SAFETY_ADMISSION_SET", "SAFETY_ADMIT", "SAFETY_REFUSE",
]);

/**
 * Ops que qualquer jogador pode assinar sem autorizador dedicado (comportamento histórico, agora explícito).
 * Op nova do redutor precisa constar aqui, em `GM_ONLY_OPS` ou ter autorizador; senão é recusada.
 */
export const PLAYER_FREE_OPS = new Set([
  "CHRONICLE_APPEND",
  "ROLL_RECORDED",
  "FAIRPLAY_KEY",
  "FAIRPLAY_OPEN",
  "FAIRPLAY_COMMIT",
  "FAIRPLAY_SHARES",
  "FAIRPLAY_REVEAL",
  "FAIRPLAY_SHARE",
  "FAIRPLAY_CLOSE",
  "SAFETY_XCARD",
]);

/** Ops com autorizador explícito de jogador além de tática e campanha. */
export const PLAYER_GUARDED_OPS = new Set(["TOKEN_MOVE", "NOTE_UPSERT"]);

/**
 * Classifica um tipo de op quanto à autorização de jogador.
 * @param {string} type Tipo da op.
 * @returns {"gm_only"|"guarded"|"player_free"|null} Classe, ou `null` quando não classificada.
 */
export function classifyVttOpType(type) {
  if (GM_ONLY_OPS.has(type)) return "gm_only";
  if (type in TACTICS_OP_HANDLERS || type in CAMPAIGN_OP_HANDLERS || isSheetOp(type) || PLAYER_GUARDED_OPS.has(type)) return "guarded";
  if (PLAYER_FREE_OPS.has(type)) return "player_free";
  return null;
}

function isGmActor(state, actor) {
  const gmId = String(state?.gmRouteId || "");
  if (!gmId || gmId === "local") return true;
  return Boolean(actor && actor === gmId);
}

/**
 * Maior salto de relógio lógico aceito numa op de jogador. O jogador numera a op com o relógio que conhece mais um;
 * um salto enorme (ou número fora da faixa inteira segura) igualava os relógios das ops seguintes do Mestre por perda de
 * precisão e embaralhava a ordem delas na reaplicação (névoa reaberta, token de volta da camada do Mestre).
 */
export const PLAYER_LAMPORT_MAX_JUMP = 1_000_000;

/**
 * Diz se o relógio lógico da op de jogador está dentro do salto aceito.
 * @param {object} state Estado atual da campanha.
 * @param {object} op Operação candidata.
 * @returns {boolean} `true` sem relógio declarado ou com relógio inteiro até o salto máximo.
 */
function isPlayerLamportSane(state, op) {
  if (op.lamport === undefined || op.lamport === null) return true;
  const lamport = Number(op.lamport);
  return Number.isSafeInteger(lamport) && lamport >= 0 && lamport <= (Number(state.lamport) || 0) + PLAYER_LAMPORT_MAX_JUMP;
}

/**
 * Ficha nova de jogador só entra com id no formato da mesa. Um id quase igual ao de outra ficha (espaço no fim, caractere
 * invisível) seria outra chave no mapa de fichas e a mesma ficha para quem o apara. A ficha que já existe não é barrada.
 */
function hasPlainSheetId(state, op) {
  const id = op.payload?.sheet?.character_id;
  return op.type !== "SHEET_UPSERT" || isValidVttId(id) || (typeof id === "string" && Boolean(state.sheetsById?.[id]));
}

/**
 * Verifica se o autor de uma operação `VttOp` tem permissão para aplicá-la no estado atual (INV-7).
 * @param {object} state Estado atual da campanha.
 * @param {object} op Operação `VttOp` candidata.
 * @returns {boolean} `true` quando autorizada.
 */
export function isAuthorizedVttOp(state, op) {
  if (!state || !op?.type) return false;
  if (isGmActor(state, op.actor)) return true;
  if (!isPlayerLamportSane(state, op)) return false;
  if (GM_ONLY_OPS.has(op.type) || !safetyAllowsOp(state, op)) return false;
  if (op.type in TACTICS_OP_HANDLERS) return isPlayerAuthorizedForTacticsOp(state, op);
  if (op.type in CAMPAIGN_OP_HANDLERS) return isPlayerAuthorizedForCampaignOp(state, op, false);
  if (op.type === "TOKEN_MOVE") return judgePlayerMove(state, op) === "ok";
  if (isSheetOp(op.type)) return hasPlainSheetId(state, op) && isPlayerAuthorizedForSheetOp(state, op);
  if (op.type === "NOTE_UPSERT") return isPlayerAuthorizedForNoteUpsert(state, op);
  return PLAYER_FREE_OPS.has(op.type);
}

function formatRollSummary(roll) {
  const diceText = roll.rolls.map((d) => (d.kept ? `${d.value}` : `~~${d.value}~~`)).join(", ");
  const tag = roll.crits ? " · CRÍTICO!" : roll.fumbles ? " · FALHA CRÍTICA!" : "";
  const vis = roll.visibility === "gm" ? "[Mestre] " : roll.visibility === "blind" ? "[Cega] " : "";
  const label = roll.label ? `${roll.label}: ` : "";
  return `${vis}${label}${roll.formula} → [${diceText}] = ${roll.total}${tag}`;
}

/** Só o Mestre pode gravar outro autor na entrada; de jogador, o autor é sempre quem enviou a op. */
function applyChronicleAppend(state, op) {
  const id = op.payload?.id || `turn-${op.opId}`;
  const isGm = isGmActor(state, op.actor);
  const author = isGm ? op.payload?.author || op.actor : op.actor;
  const entry = createChronicleEntry({ ...op.payload, fairplayRollId: "", fairplayValue: undefined, fairplayFaultRoll: op.payload?.fairplayFault === true && isGm ? op.payload.fairplayRollId : "", id, author, ts: op.ts });
  return { ...state, chronicle: [...state.chronicle, entry] };
}

/** Autor da rolagem: a prova de justiça e o vínculo com pedido de teste exigem quem enviou a op; senão vale o rótulo do payload. */
/**
 * Autor da rolagem na Crônica. Com prova de justiça ou pedido do Mestre, é quem enviou a op. O rótulo do payload só
 * vale para o Mestre (rolar por um NPC): vindo de jogador, deixaria rolagem e texto livre passarem como do Mestre,
 * inclusive pelo filtro de desconhecidos da faixa 13–17.
 * @param {object} state Campanha
 * @param {object} op Op de rolagem
 * @param {object} result Resultado da rolagem
 * @returns {string} Rota do autor.
 */
function rollAuthor(state, op, result) {
  if (result?.fairplay?.rollId || result?.requestId || !isGmActor(state, op.actor)) return op.actor;
  return op.payload?.author || op.actor;
}

function applyRollRecorded(state, op) {
  const result = op.payload?.rollResult || op.payload;
  const fairplay = result?.fairplay || {};
  const created = createDiceRollEntry({
    id: op.payload?.id || `roll-${op.opId}`,
    author: rollAuthor(state, op, result),
    speaker: op.payload?.speaker,
    rollResult: result,
    ts: op.ts,
  });
  const roll = created.requestId ? { ...created, lamport: op.lamport, opId: op.opId } : created;
  const entry = createChronicleEntry({
    id: `turn-${roll.id}`,
    speaker: roll.speaker,
    badge: roll.visibility === "public" ? "Rolagem" : roll.visibility === "gm" ? "Rolagem GM" : "Rolagem Cega",
    text: formatRollSummary(roll),
    rollNote: `${roll.formula} = ${roll.total}`,
    visibility: roll.visibility,
    author: roll.author,
    ts: roll.ts,
    fairplayRollId: fairplay.rollId,
    fairplayValue: fairplay.value,
  });
  return { ...state, rolls: [...state.rolls, roll], chronicle: [...state.chronicle, entry] };
}

/**
 * Cenas depois de gravar uma ficha: a peça ligada a ela segue a regra da posse com o dono de agora. Ficha nova de jogador
 * não alcança peça que já citava aquele id sem a ficha existir: a peça vira token simples do Mestre.
 */
function scenesAfterSheet(state, sheetId, adopts) {
  const settle = (t) => (t.sheetId !== sheetId ? t : adopts ? withHonestOwner(state, t) : { ...t, sheetId: "", ownerRouteId: state.gmRouteId });
  return Object.fromEntries(Object.entries(state.scenesById || {}).map(([id, sc]) => [id, (sc.tokens || []).some((t) => t.sheetId === sheetId) ? { ...sc, tokens: sc.tokens.map(settle) } : sc]));
}

function applySheetUpsert(state, op) {
  const isGm = isGmActor(state, op.actor);
  const { reduced: _mark, ...sheet } = op.payload?.sheet || {}; // a marca é só da projeção: ficha gravada é inteira
  const sent = ensureSheetMeta({ ...sheet, campaign_id: state.id });
  const incoming = sheetAfterUpsert(state.sheetsById?.[sent.character_id], sent, { isGm });
  incoming.owner_pubkey_p256 = ownerForUpsert(state, incoming.character_id, op.actor, isGm, incoming.owner_pubkey_p256);
  const sheetsById = { ...state.sheetsById, [incoming.character_id]: incoming };
  const activeSheetId = activeSheetAfterUpsert(state, { isGm, setActive: Boolean(op.payload?.setActive), sheetId: incoming.character_id });
  const next = { ...state, sheetsById, activeSheetId };
  return { ...next, scenesById: scenesAfterSheet(next, incoming.character_id, isGm || Boolean(state.sheetsById?.[incoming.character_id])) };
}

function applySheetDelta(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  if (!current) return state;
  const updated = appendPoolDeltaOp(current, {
    op_id: op.payload?.deltaOpId || op.opId,
    lamport_clock: op.lamport,
    actor_pubkey: op.actor,
    target_pool: op.payload?.target_pool,
    delta: op.payload?.delta,
    reason: op.payload?.reason || "Mesa",
  });
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: { ...current, ...updated } } };
}

function applySheetActionUpsert(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  if (!current || !op.payload?.action?.label) return state;
  const normalized = ensureSheetMeta(current);
  const existing = normalized.sheet_meta.clickable_actions;
  const action = {
    id: op.payload.action.id || sanitizeVttId(op.payload.action.label, "act"),
    label: String(op.payload.action.label).trim().slice(0, 60),
    roll: String(op.payload.action.roll || "1d20").trim().slice(0, 80),
    damage: String(op.payload.action.damage || "").trim().slice(0, 80),
    tag: String(op.payload.action.tag || "").trim().slice(0, 24) || "acao",
  };
  const nextActions = [...existing.filter((a) => a.id !== action.id), action];
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: { ...normalized, sheet_meta: { ...normalized.sheet_meta, clickable_actions: nextActions } } } };
}

function applySheetActionRemove(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  const actionId = String(op.payload?.actionId || "");
  if (!current || !actionId) return state;
  const normalized = ensureSheetMeta(current);
  const nextActions = normalized.sheet_meta.clickable_actions.filter((a) => a.id !== actionId);
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: { ...normalized, sheet_meta: { ...normalized.sheet_meta, clickable_actions: nextActions } } } };
}

function applyNoteUpsert(state, op) {
  const raw = op.payload?.note || {};
  const ownerRouteId = raw.ownerRouteId || (raw.visibility === "player_private" ? op.actor : "");
  const note = createNoteDoc({ ...raw, ownerRouteId, updatedAt: op.ts });
  return { ...state, notesById: { ...state.notesById, [note.id]: note } };
}

function applyCampaignMetaUpdate(state, op) {
  const name = op.payload?.name ? String(op.payload.name).trim().slice(0, 80) : state.name;
  const system = op.payload?.system ? String(op.payload.system).trim().slice(0, 40) : state.system;
  const activeSheetId = op.payload?.activeSheetId && state.sheetsById[op.payload.activeSheetId]
    ? op.payload.activeSheetId
    : state.activeSheetId;
  return { ...state, name: name || state.name, system: system || state.system, activeSheetId };
}

function withUpdatedScene(state, sceneId, updater) {
  const targetId = sceneId || state.activeSceneId;
  const current = state.scenesById?.[targetId];
  if (!current) return state;
  const nextScene = updater(current);
  return { ...state, scenesById: { ...state.scenesById, [targetId]: nextScene } };
}

function applySceneUpsert(state, op) {
  const raw = createSceneDoc(op.payload?.scene || {});
  const sc = { ...raw, tokens: raw.tokens.map((t) => withHonestOwner(state, t)) };
  const scenesById = { ...(state.scenesById || {}), [sc.sceneId]: sc };
  const activeSceneId = op.payload?.setActive ? sc.sceneId : state.activeSceneId || sc.sceneId;
  return { ...state, scenesById, activeSceneId };
}

function applySceneSelect(state, op) {
  const target = op.payload?.sceneId;
  return target && state.scenesById?.[target] ? { ...state, activeSceneId: target } : state;
}

function applySceneMapSet(state, op) {
  return withUpdatedScene(state, op.payload?.sceneId, (scene) => {
    const floorZ = Number.isFinite(Number(op.payload?.floorZ)) ? Math.trunc(Number(op.payload.floorZ)) : scene.activeFloorZ;
    const floors = scene.floors.map((f) => {
      if (f.z !== floorZ) return f;
      return createFloorDoc({
        ...f,
        mapBlobHash: op.payload?.mapBlobHash !== undefined ? op.payload.mapBlobHash : f.mapBlobHash,
        widthPx: op.payload?.widthPx ?? f.widthPx,
        heightPx: op.payload?.heightPx ?? f.heightPx,
        grid: op.payload?.grid ? normalizeSceneGrid({ ...f.grid, ...op.payload.grid }) : f.grid,
      });
    });
    return { ...scene, floors };
  });
}

function applyTokenUpsert(state, op) {
  return withUpdatedScene(state, op.payload?.sceneId, (scene) => {
    const raw = op.payload?.token || {};
    const tok = withHonestOwner(state, createTokenDoc({ floorZ: scene.activeFloorZ, ...raw, tokenId: raw.tokenId || `tok-${op.opId}` }));
    const rest = scene.tokens.filter((t) => t.tokenId !== tok.tokenId);
    return { ...scene, tokens: [...rest, tok] };
  });
}

function applyTokenMove(state, op) {
  return withUpdatedScene(state, op.payload?.sceneId, (scene) => {
    const { tokenId, x, y } = op.payload || {};
    const tokens = scene.tokens.map((t) => (t.tokenId === tokenId ? tokenAt(scene, t, { x, y }) : t));
    return { ...scene, tokens };
  });
}

function applyTokenLayerSet(state, op) {
  const layer = op.payload?.layer === "gm" ? "gm" : "player";
  return withUpdatedScene(state, op.payload?.sceneId, (scene) => ({
    ...scene,
    tokens: scene.tokens.map((t) => (t.tokenId === op.payload?.tokenId ? { ...t, layer } : t)),
  }));
}

function applyTokenRemove(state, op) {
  return withUpdatedScene(state, op.payload?.sceneId, (scene) => ({
    ...scene,
    tokens: scene.tokens.filter((t) => t.tokenId !== op.payload?.tokenId),
  }));
}

/**
 * Lista os tipos de op que o redutor sabe aplicar (base da guarda de classificação).
 * @returns {string[]} Tipos de op.
 */
export function listVttOpTypes() {
  return Object.keys(OP_HANDLERS);
}

const OP_HANDLERS = {
  CHRONICLE_APPEND: applyChronicleAppend,
  ROLL_RECORDED: applyRollRecorded,
  SHEET_UPSERT: applySheetUpsert,
  SHEET_DELTA: applySheetDelta,
  SHEET_ACTION_UPSERT: applySheetActionUpsert,
  SHEET_ACTION_REMOVE: applySheetActionRemove,
  NOTE_UPSERT: applyNoteUpsert,
  CAMPAIGN_META_UPDATE: applyCampaignMetaUpdate,
  SCENE_UPSERT: applySceneUpsert,
  SCENE_SELECT: applySceneSelect,
  SCENE_MAP_SET: applySceneMapSet,
  TOKEN_UPSERT: applyTokenUpsert,
  TOKEN_MOVE: applyTokenMove,
  TOKEN_LAYER_SET: applyTokenLayerSet,
  TOKEN_REMOVE: applyTokenRemove,
  ...TACTICS_OP_HANDLERS,
  ...CAMPAIGN_OP_HANDLERS,
  ...FAIRPLAY_OP_HANDLERS,
  ...SAFETY_OP_HANDLERS,
};

/**
 * Reduz uma `VttOp` sobre um `CampaignDoc` de forma pura, autorizada e idempotente por `opId`.
 * @param {object} state Estado atual da campanha.
 * @param {object} op Operação `VttOp`.
 * @returns {object} Novo estado da campanha (ou o mesmo se `opId` duplicado, tipo inválido ou sem permissão).
 */
export function reduceCampaign(state, op) {
  if (!state || !op?.opId || !OP_HANDLERS[op.type]) return state;
  if (state.appliedOpIds?.includes(op.opId)) return state;
  if (!isAuthorizedVttOp(state, op)) return state;
  const next = OP_HANDLERS[op.type](state, op);
  if (next === state && op.type in FAIRPLAY_OP_HANDLERS) return state; // recusada: não entra no log (ADR-040 §2.1a)
  return {
    ...next,
    appliedOpIds: [...(state.appliedOpIds || []), op.opId],
    lamport: Math.max(Number(state.lamport) || 0, Number(op.lamport) || 0),
    updatedAt: Math.max(Number(state.updatedAt) || 0, Number(op.ts) || 0),
  };
}

/**
 * Ordena operações por `(lamport, opId)` e as reaplica sobre o estado base de forma determinística.
 * @param {object} baseState Snapshot inicial da campanha.
 * @param {Array<object>} [ops=[]] Lista de operações (pode chegar fora de ordem ou duplicada).
 * @returns {object} Estado materializado final.
 */
export function replayCampaignOps(baseState, ops = []) {
  const ordered = [...(ops || [])].sort(
    (a, b) => (Number(a?.lamport) || 0) - (Number(b?.lamport) || 0) || String(a?.opId || "").localeCompare(String(b?.opId || "")),
  );
  return ordered.reduce((acc, op) => reduceCampaign(acc, op), baseState);
}

function canPlayerSeeEntry(entry, viewerRouteId) {
  if (entry.visibility === "public" || !entry.visibility) return true;
  if (entry.visibility === "gm") return Boolean(viewerRouteId && entry.author === viewerRouteId);
  return false;
}

/**
 * Projeção do token para o jogador: com `hpVisible: "status"` e dono diferente do destinatário, o PV numérico sai e fica só o rótulo.
 * Usada no snapshot e no delta `TOKEN_UPSERT` (`vtt-sync-filter.js`), para os dois darem a mesma visão.
 * @param {object} tok Token completo.
 * @param {string} viewerRouteId Identidade do jogador destinatário.
 * @returns {object} Cópia do token segura para o jogador.
 */
export function projectTokenForPlayer(tok, viewerRouteId) {
  if (tok.hpVisible === "status" && tok.ownerRouteId !== viewerRouteId) {
    return { ...tok, hpCurrent: null, hpMax: null, hpStatus: hpStatusLabel(tok.hpCurrent, tok.hpMax) };
  }
  return { ...tok };
}

function projectSceneForPlayer(scene, viewerRouteId) {
  const floors = (scene.floors || []).map(projectTacticsFloorForPlayer);
  const floorOf = (t) => floors.find((f) => f.z === t.floorZ);
  const visibleTokens = (scene.tokens || [])
    .filter((t) => t.layer === "player" && isTokenRevealedByFog(t, floorOf(t)))
    .map((t) => projectTokenForPlayer(t, viewerRouteId));
  return { ...scene, floors, tokens: visibleTokens };
}

/**
 * Diz se um jogador pode receber a nota. Fail-closed: `gm_only` nunca sai; `player_private` só para o dono gravado
 * (sem dono, só o Mestre a vê).
 * @param {object} note Nota (`NoteDoc`) ou `undefined`.
 * @param {string} viewerRouteId Identidade de quem recebe.
 * @returns {boolean} `true` quando a nota pode chegar a esse jogador.
 */
export function canPlayerSeeNote(note, viewerRouteId) {
  if (note?.visibility === "gm_only") return false;
  if (note?.visibility === "player_private") return Boolean(viewerRouteId) && note.ownerRouteId === viewerRouteId;
  return true;
}

function projectNotesForPlayer(notesById, viewerRouteId) {
  return Object.fromEntries(
    Object.entries(notesById || {})
      .filter(([, n]) => canPlayerSeeNote(n, viewerRouteId))
      .map(([id, n]) => [id, { ...n, gmSecretMarkdown: "" }]),
  );
}

/**
 * Cena que o jogador vê: a ativa ou, sem ativa válida, a primeira (mesma regra do `createCampaign`).
 * @param {object} state Campanha completa
 * @returns {string} Id da cena, ou vazio.
 */
function playerVisibleSceneId(state) {
  const scenes = state.scenesById || {};
  return scenes[state.activeSceneId] ? state.activeSceneId : Object.keys(scenes)[0] || "";
}

/**
 * Projeta o estado da campanha de forma fail-closed: apenas `viewerRole === "gm"` recebe segredos;
 * qualquer outro papel recebe projeção sem camada GM, portas secretas, iniciativa oculta, segredos `%%...%%`, PV exato oculto e rolagens cegas.
 * @param {object} state Estado completo da campanha.
 * @param {"gm"|"player"} [viewerRole="player"] Papel de quem lê.
 * @param {string} [viewerRouteId=""] Identidade do jogador.
 * @returns {object|null} Estado projetado sem vazamento de segredos.
 */
export function projectStateForPlayer(state, viewerRole = "player", viewerRouteId = "") {
  if (!state) return null;
  if (viewerRole === "gm") return structuredClone(state);
  const { sheetsById, owned } = projectSheetsForPlayer(state, viewerRouteId);
  const notesById = projectNotesForPlayer(state.notesById, viewerRouteId);
  // Só a cena ativa vai ao jogador: as preparadas (mapa, tokens, PV, nome) são segredo do Mestre até ele abri-las.
  const activeId = playerVisibleSceneId(state);
  const scenesById = Object.fromEntries(
    Object.entries(state.scenesById || {})
      .filter(([id]) => id === activeId)
      .map(([id, sc]) => [id, projectSceneForPlayer(withForeignSheetOnToken(sc, state.sheetsById, owned), viewerRouteId)]),
  );
  return {
    ...state,
    sheetsById,
    notesById,
    scenesById,
    initiative: projectInitiativeForPlayer(state.initiative, state.scenesById),
    chronicle: (state.chronicle || []).filter((e) => canPlayerSeeEntry(e, viewerRouteId)),
    rolls: (state.rolls || []).filter((r) => canPlayerSeeEntry(r, viewerRouteId)),
  };
}
