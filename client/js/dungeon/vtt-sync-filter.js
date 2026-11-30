/**
 * @file Filtro Zero-Spoiler das ops da Mesa antes do envio a um jogador (lista branca): o que cada tipo de op pode levar,
 * o que vira pedido de novo snapshot e o que não segue. Separado do protocolo de sincronização (`vtt-sync.js`), que o reexporta.
 * @module dungeon/vtt-sync-filter
 */
import { isDoorRevealedByFog, isTokenRevealedByFog } from "./vtt-tactics-geometry.js";

function findSceneToken(campaign, op) {
  const scene = campaign?.scenesById?.[op.payload?.sceneId || campaign.activeSceneId];
  const tokenId = op.payload?.tokenId || op.payload?.token?.tokenId;
  const tok = scene?.tokens?.find((t) => t.tokenId === tokenId);
  const floor = scene?.floors?.find((f) => f.z === tok?.floorZ);
  return { tok, floor };
}

/** Token fora da névoa revelada não segue como delta: quem já o via recebe um novo snapshot sem ele. */
function filterTokenMove(campaign, op) {
  const { tok, floor } = findSceneToken(campaign, op);
  if (!tok || tok.layer !== "player") return null;
  if (floor?.fog?.enabled) return { refreshSnapshot: true };
  return isTokenRevealedByFog(tok, floor) ? op : { refreshSnapshot: true };
}

function filterTokenChangeFloor(campaign, op) {
  const { tok } = findSceneToken(campaign, op);
  return tok?.layer === "gm" ? null : { refreshSnapshot: true };
}

function filterTokenUpsert(campaign, op) {
  if (op.payload?.token?.layer === "gm") return null;
  const { tok, floor } = findSceneToken(campaign, op);
  return !tok || isTokenRevealedByFog(tok, floor) ? op : { refreshSnapshot: true };
}

function filterDoorUpsert(campaign, op) {
  const door = op.payload?.door;
  if (door?.state === "secret") return null;
  const scene = campaign?.scenesById?.[op.payload?.sceneId || campaign.activeSceneId];
  const floor = scene?.floors?.find((f) => f.z === (op.payload?.floorZ ?? scene.activeFloorZ));
  return !door || !floor || isDoorRevealedByFog(door, floor) ? op : { refreshSnapshot: true };
}

function filterRollOp(_campaign, op, viewerRouteId) {
  const vis = op.payload?.rollResult?.visibility || op.payload?.visibility || "public";
  if (vis === "blind") return null;
  if (vis === "gm" && op.actor !== viewerRouteId) return null;
  return op;
}

/**
 * Tipos de op que seguem como estão para o jogador. A maioria não leva segredo do Mestre (só ids, contadores e estado já
 * público) ou tem trilha própria (Fairplay). **Lacuna conhecida (F109):** as ops de ficha (`SHEET_DELTA`,
 * `SHEET_ACTION_*`, `INVENTORY_MUTATE`, `CURRENCY_DELTA`, `LEVEL_UP_APPLY`) e `TOKEN_CONDITION_*` seguem aqui sem filtro
 * por dono: levam dado de ficha alheia (ação e item de uma ficha de NPC do Mestre) e a condição de token da camada do
 * Mestre; elas saem desta lista quando ganharem filtro. Tipo fora desta lista e sem filtro em `OP_FILTERS` pede um novo
 * snapshot, em vez de ir cru.
 */
export const PLAYER_PASS_OPS = new Set([
  "INITIATIVE_REMOVE_ENTRY",
  "INITIATIVE_RESET",
  "TOKEN_CONDITION_SET",
  "TOKEN_CONDITION_REMOVE",
  "DRAWING_CLEAR",
  "AOE_REMOVE",
  "AOE_CLEAR",
  "DOOR_REMOVE",
  "FLOOR_ADD",
  "FLOOR_SELECT",
  "SHEET_DELTA",
  "SHEET_ACTION_UPSERT",
  "SHEET_ACTION_REMOVE",
  "CALENDAR_SET",
  "CALENDAR_ADVANCE",
  "INVENTORY_MUTATE",
  "CURRENCY_DELTA",
  "LEVEL_UP_APPLY",
  "CHECK_REQUEST",
  "CHECK_REVEAL",
  "FAIRPLAY_ADMIT",
  "FAIRPLAY_REVOKE",
  "FAIRPLAY_KEY",
  "FAIRPLAY_OPEN",
  "FAIRPLAY_COMMIT",
  "FAIRPLAY_SHARES",
  "FAIRPLAY_REVEAL",
  "FAIRPLAY_SHARE",
  "FAIRPLAY_CLOSE",
]);

/**
 * Nota que o jogador pode receber, com a mesma regra da projeção do snapshot (`projectStateForPlayer`): a nota só do
 * Mestre (`gm_only`) não segue; a privada de outro jogador segue sem o desenho; e o segredo do Mestre sempre sai da cópia.
 * @param {object} _campaign Estado da campanha (não usado).
 * @param {object} op `NOTE_UPSERT`.
 * @param {string} viewerRouteId Identidade do jogador destinatário.
 * @returns {object|null} A op com a nota segura, a op sem nota, ou `null` quando a nota é só do Mestre.
 */
function filterNoteUpsert(_campaign, op, viewerRouteId) {
  const note = op.payload?.note;
  if (!note) return op;
  if (note.visibility === "gm_only") return null;
  const foreignPrivate = note.visibility === "player_private" && note.ownerRouteId !== viewerRouteId;
  return { ...op, payload: { ...op.payload, note: { ...note, gmSecretMarkdown: "", ...(foreignPrivate ? { canvasJson: null } : {}) } } };
}

const OP_FILTERS = {
  TOKEN_LAYER_SET: () => ({ refreshSnapshot: true }),
  TOKEN_UPSERT: filterTokenUpsert,
  TOKEN_MOVE: filterTokenMove,
  TOKEN_REMOVE: () => ({ refreshSnapshot: true }),
  TOKEN_CHANGE_FLOOR: filterTokenChangeFloor,
  DOOR_UPSERT: filterDoorUpsert,
  FOG_SET: () => ({ refreshSnapshot: true }),
  DOOR_STATE_SET: () => ({ refreshSnapshot: true }),
  DRAWING_ADD: (_c, op) => (op.payload?.drawing?.layer === "gm" ? null : op),
  AOE_UPSERT: (_c, op) => (op.payload?.aoe?.layer === "gm" ? null : op),
  INITIATIVE_SET_ENTRY: () => ({ refreshSnapshot: true }),
  INITIATIVE_NEXT: () => ({ refreshSnapshot: true }),
  NOTE_UPSERT: filterNoteUpsert,
  SHEET_UPSERT: (_c, op) => (op.payload?.sheet?.sheet_meta ? { ...op, payload: { ...op.payload, sheet: { ...op.payload.sheet, sheet_meta: { ...op.payload.sheet.sheet_meta, notes_gm: "" } } } } : op),
  ROLL_RECORDED: filterRollOp,
  CHRONICLE_APPEND: filterRollOp,
};

/** Tipos de op com filtro próprio para o jogador (cada um decide o que sai); os demais seguem `PLAYER_PASS_OPS` ou pedem snapshot. */
export const PLAYER_FILTERED_OPS = Object.freeze(Object.keys(OP_FILTERS));

/**
 * Filtra ou sanitiza uma operação `VttOp` antes do envio a um jogador (Zero-Spoiler). É uma lista branca: o tipo com
 * filtro próprio segue o filtro; o tipo sem segredo no payload (`PLAYER_PASS_OPS`) segue como está; qualquer outro tipo,
 * inclusive um que ainda não existe, vira `{ refreshSnapshot: true }` (reenvia a projeção do snapshot, que é fechada).
 * Retorna `null` se a operação não deve ser enviada diretamente (ou `{ refreshSnapshot: true }`).
 * @param {object} campaign Estado completo da campanha no Mestre.
 * @param {object} op Operação já aplicada no Mestre.
 * @param {string} viewerRouteId Identidade do jogador destinatário.
 * @returns {object|null} Operação segura para envio, `{ refreshSnapshot: true }`, ou `null`.
 */
export function filterOpForPlayer(campaign, op, viewerRouteId) {
  if (!op?.type) return null;
  const fn = OP_FILTERS[op.type];
  if (fn) return fn(campaign, op, viewerRouteId);
  return PLAYER_PASS_OPS.has(op.type) ? op : { refreshSnapshot: true };
}
