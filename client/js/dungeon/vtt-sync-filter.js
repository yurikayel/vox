/**
 * @file Filtro Zero-Spoiler das ops da Mesa antes do envio a um jogador (lista branca): o que cada tipo de op pode levar,
 * o que vira pedido de novo snapshot e o que não segue. Separado do protocolo de sincronização (`vtt-sync.js`), que o reexporta.
 * @module dungeon/vtt-sync-filter
 */
import { isDoorRevealedByFog, isPointRevealedByFog, isTokenRevealedByFog } from "./vtt-tactics-geometry.js";
import { canPlayerSeeNote, projectTokenForPlayer } from "./vtt-reducer.js";
import { foreignSheetTokenView, ownedSheetIds } from "./vtt-sheet-projection.js";
import { isExpelledIn } from "./vtt-sync-expel.js";
import { isTableAdmittedIn } from "./vtt-safety-reducer.js";

export { handleUnlessExpelled, tableDoorApi } from "./vtt-sync-expel.js";

/**
 * Hashes dos blobs (mapas e avatares) que um estado de campanha referencia.
 * @param {object|null|undefined} campaign Estado (o completo, ou o já projetado para um jogador).
 * @returns {Set<string>} Hashes SHA-256 referenciados.
 */
export function collectReferencedBlobHashes(campaign) {
  const hashes = new Set();
  for (const scene of Object.values(campaign?.scenesById || {})) {
    for (const f of scene.floors || []) if (f.mapBlobHash) hashes.add(f.mapBlobHash);
    for (const t of scene.tokens || []) if (t.avatarBlobHash) hashes.add(t.avatarBlobHash);
  }
  return hashes;
}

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

/**
 * Token do jogador revelado segue com a mesma projeção do snapshot: ligado a ficha alheia, leva o PV e as condições da
 * ficha (o token cru do Mestre não guarda cópia delas); PV numérico só para o dono (`hpVisible: "status"`).
 * Camada, posição e piso valem os do estado já aplicado, não os do payload. Token que o estado não acha pelo id do
 * payload (token novo sem `tokenId`, ou id que o redutor normalizou) pede o snapshot, que é fechado: senão o payload
 * cru passaria por cima da névoa.
 */
function filterTokenUpsert(campaign, op, viewerRouteId) {
  if (op.payload?.token?.layer === "gm") return null;
  const { tok, floor } = findSceneToken(campaign, op);
  if (!tok) return { refreshSnapshot: true };
  if (tok.layer !== "player") return null;
  if (!isTokenRevealedByFog(tok, floor)) return { refreshSnapshot: true };
  const seen = foreignSheetTokenView(tok, campaign?.sheetsById, ownedSheetIds(campaign?.scenesById, viewerRouteId));
  return { ...op, payload: { ...op.payload, token: projectTokenForPlayer(seen, viewerRouteId) } };
}

function filterDoorUpsert(campaign, op) {
  const door = op.payload?.door;
  if (door?.state === "secret") return null;
  const scene = campaign?.scenesById?.[op.payload?.sceneId || campaign.activeSceneId];
  const floor = scene?.floors?.find((f) => f.z === (op.payload?.floorZ ?? scene.activeFloorZ));
  return !door || !floor || isDoorRevealedByFog(door, floor) ? op : { refreshSnapshot: true };
}

/** Piso alvo da op (o do payload ou o ativo da cena). */
function opFloor(campaign, op) {
  const scene = campaign?.scenesById?.[op.payload?.sceneId || campaign.activeSceneId];
  return scene?.floors?.find((f) => f.z === (op.payload?.floorZ ?? scene.activeFloorZ));
}

/** Desenho do jogador só segue com todos os pontos na área revelada (regra do snapshot); o da Camada GM nunca segue. */
function filterDrawingAdd(campaign, op) {
  const drawing = op.payload?.drawing;
  if (drawing?.layer === "gm") return null;
  const fog = opFloor(campaign, op)?.fog;
  return (drawing?.points || []).every((p) => isPointRevealedByFog(p.wx, p.wy, fog)) ? op : null;
}

/** AoE do jogador só segue com a origem na área revelada (regra do snapshot); a da Camada GM nunca segue. */
function filterAoeUpsert(campaign, op) {
  const aoe = op.payload?.aoe;
  if (aoe?.layer === "gm") return null;
  return isPointRevealedByFog(aoe?.wx, aoe?.wy, opFloor(campaign, op)?.fog) ? op : null;
}

function filterRollOp(_campaign, op, viewerRouteId) {
  const vis = op.payload?.rollResult?.visibility || op.payload?.visibility || "public";
  if (vis === "blind") return null;
  if (vis === "gm" && op.actor !== viewerRouteId) return null;
  return op;
}

/**
 * Tipos de op que seguem como estão para o jogador: o payload não leva segredo do Mestre (só ids, contadores e estado já
 * público) ou a op tem trilha própria (Fairplay). As ops de ficha e de condição de token NÃO estão aqui: têm filtro por dono
 * (`OP_FILTERS`). Tipo fora desta lista e sem filtro em `OP_FILTERS` pede um novo snapshot, em vez de ir cru.
 */
export const PLAYER_PASS_OPS = new Set([
  "INITIATIVE_REMOVE_ENTRY",
  "INITIATIVE_RESET",
  "DRAWING_CLEAR",
  "AOE_REMOVE",
  "AOE_CLEAR",
  "DOOR_REMOVE",
  "FLOOR_ADD",
  "FLOOR_SELECT",
  "CALENDAR_SET",
  "CALENDAR_ADVANCE",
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
  "SAFETY_LINES_SET",
  "SAFETY_PAUSE_SET",
  "SAFETY_MUTE_SET",
  "SAFETY_EXPEL",
  "SAFETY_ADMISSION_SET",
  "SAFETY_ADMIT",
  "SAFETY_REFUSE",
]);

/**
 * Nota que o jogador pode receber, com a mesma regra da projeção do snapshot (`projectStateForPlayer`): a nota só do
 * Mestre (`gm_only`) não segue; a privada de outro jogador segue sem o desenho; e o segredo do Mestre sempre sai da cópia.
 * @param {object} _campaign Estado da campanha (não usado).
 * @param {object} op `NOTE_UPSERT`.
 * @param {string} viewerRouteId Identidade do jogador destinatário.
 * @returns {object|null} A op com a nota segura, a op sem nota, ou `null` quando a nota é só do Mestre.
 */
function filterNoteUpsert(campaign, op, viewerRouteId) {
  const note = op.payload?.note;
  if (!note) return op;
  // Visibilidade e dono valem os do estado já aplicado; o payload da op não é confiável para decidir quem vê.
  if (!canPlayerSeeNote(campaign?.notesById?.[note.id] || note, viewerRouteId)) return null;
  return { ...op, payload: { ...op.payload, note: { ...note, gmSecretMarkdown: "" } } };
}

/** Piscinas da ficha que o jogador enxerga por fora dela: o PV vai ao token (`withForeignSheetOnToken`). */
const PUBLIC_SHEET_POOLS = new Set(["hp_current", "hp_max"]);

/** A ficha alvo da op é do jogador (token ligado a ela e a ele), a mesma regra da projeção do snapshot. */
function isViewerSheet(campaign, op, viewerRouteId) {
  const sheetId = String(op.payload?.sheetId || campaign?.activeSheetId || "");
  return Boolean(sheetId) && ownedSheetIds(campaign?.scenesById, viewerRouteId).has(sheetId);
}

/**
 * Op de ficha: só o dono da ficha recebe a op inteira. Os outros jogadores veem da ficha alheia só o nome, a CA, e o PV e as
 * condições pelo token (`projectStateForPlayer`), então a op não vai (`null`) ou pede o snapshot quando muda o que eles veem.
 * @param {(op: object) => boolean} changesPublicView Diz se a op mexe no que o jogador de fora enxerga.
 * @returns {(campaign: object, op: object, viewerRouteId: string) => object|null} Filtro da op.
 */
const sheetOwnerFilter = (changesPublicView) => (campaign, op, viewerRouteId) => {
  if (isViewerSheet(campaign, op, viewerRouteId)) return op;
  return changesPublicView(op) ? { refreshSnapshot: true } : null;
};

/** `SHEET_UPSERT`: o dono recebe a ficha sem a nota do Mestre; os outros pedem o snapshot (que traz só nome e CA). */
function filterSheetUpsert(campaign, op, viewerRouteId) {
  const sheet = op.payload?.sheet;
  const own = ownedSheetIds(campaign?.scenesById, viewerRouteId).has(String(sheet?.character_id || ""));
  if (!own) return { refreshSnapshot: true };
  if (!sheet?.sheet_meta) return op;
  return { ...op, payload: { ...op.payload, sheet: { ...sheet, sheet_meta: { ...sheet.sheet_meta, notes_gm: "" } } } };
}

/**
 * Carta X anônima para os outros jogadores: segue só o que o redutor usa (o contador), sem a rota, a chave pública, a
 * assinatura e o payload de quem a acionou. O autor vira o Mestre, que é quem repassa a op, para o redutor do jogador
 * aceitá-la (a Carta X não exige assinatura no jogador; ver `needsSignature`).
 * @param {object} campaign Estado completo da campanha no Mestre.
 * @param {object} op `SAFETY_XCARD` já aplicada no Mestre.
 * @returns {object} Cópia anônima da op.
 */
function filterXCard(campaign, op) {
  return { opId: op.opId, type: op.type, payload: {}, actor: String(campaign?.gmRouteId || ""), lamport: op.lamport, ts: op.ts };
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
  DRAWING_ADD: filterDrawingAdd,
  AOE_UPSERT: filterAoeUpsert,
  INITIATIVE_SET_ENTRY: () => ({ refreshSnapshot: true }),
  INITIATIVE_NEXT: () => ({ refreshSnapshot: true }),
  NOTE_UPSERT: filterNoteUpsert,
  SHEET_UPSERT: filterSheetUpsert,
  SHEET_DELTA: sheetOwnerFilter((op) => PUBLIC_SHEET_POOLS.has(op.payload?.target_pool)),
  SHEET_ACTION_UPSERT: sheetOwnerFilter(() => false),
  SHEET_ACTION_REMOVE: sheetOwnerFilter(() => false),
  INVENTORY_MUTATE: sheetOwnerFilter(() => false),
  CURRENCY_DELTA: sheetOwnerFilter(() => false),
  LEVEL_UP_APPLY: sheetOwnerFilter(() => true),
  SHEET_CONDITION_SET: sheetOwnerFilter(() => true),
  TOKEN_CONDITION_SET: filterTokenMove,
  TOKEN_CONDITION_REMOVE: filterTokenMove,
  ROLL_RECORDED: filterRollOp,
  CHRONICLE_APPEND: filterRollOp,
  SAFETY_XCARD: filterXCard,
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
  if (!op?.type || isExpelledIn(campaign, viewerRouteId) || !isTableAdmittedIn(campaign, viewerRouteId)) return null; // expulso ou não admitido: nada sai para ele (MVP-29/E1)
  const fn = OP_FILTERS[op.type];
  if (fn) return fn(campaign, op, viewerRouteId);
  return PLAYER_PASS_OPS.has(op.type) ? op : { refreshSnapshot: true };
}
