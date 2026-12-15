/**
 * @file Projeção do jogador para fichas: fichas alheias só pela lista de permissão; o PV e as condições delas seguem
 * pelo token.
 */
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { sheetConditionState, tokenConditions } from "./token-ficha.js";

/**
 * Ids das fichas próprias: ficha ligada (`token.sheetId`) a um token cujo `ownerRouteId` é o do viewer.
 * Sem token do viewer na cena (ou sem identidade), a ficha conta como alheia e segue a lista de permissão.
 * @param {object} scenesById Cenas completas da campanha.
 * @param {string} viewerRouteId Identidade de quem lê.
 * @returns {Set<string>} Ids de ficha próprios.
 */
export function ownedSheetIds(scenesById, viewerRouteId) {
  const owned = new Set();
  if (!viewerRouteId) return owned;
  for (const scene of Object.values(scenesById || {})) {
    for (const t of scene?.tokens || []) {
      if (t.sheetId && t.ownerRouteId === viewerRouteId) owned.add(t.sheetId);
    }
  }
  return owned;
}

/**
 * Lista de permissão da ficha alheia: identificação, nome e CA. O resto (inventário, metadados, escolhas, recursos, atributos) fica fora.
 * @param {object} sheet Ficha completa.
 * @returns {object} Ficha reduzida.
 */
function foreignSheetView(sheet) {
  const attrs = sheet.attributes_lww || {};
  const out = { character_id: sheet.character_id, campaign_id: sheet.campaign_id, attributes_lww: { name: attrs.name, armor_class: attrs.armor_class } };
  if (sheet.name !== undefined) out.name = sheet.name;
  return out;
}

/**
 * Reduz à lista de permissão as fichas que não são do viewer; as próprias passam inteiras.
 * @param {object} sheetsById Fichas já projetadas (sem notas do Mestre).
 * @param {Set<string>} owned Ids de ficha próprios.
 * @returns {object} Fichas com o conteúdo completo só nas próprias.
 */
function hideForeignSheetFields(sheetsById, owned) {
  return Object.fromEntries(
    Object.entries(sheetsById).map(([id, s]) => [id, !s || typeof s !== "object" || owned.has(id) ? s : foreignSheetView(s)]),
  );
}

function sheetHp(sheet) {
  const max = Number(sheet?.pools_base?.hp_max);
  if (!Number.isFinite(max) || max <= 0) return null;
  const cur = Number(projectCharacterPools(sheet.pools_base, sheet.delta_ledger || []).pools?.hp_current);
  return Number.isFinite(cur) ? { hpCurrent: cur, hpMax: max } : null;
}

/** Token com o PV e as condições da ficha alheia ligada a ele (o que já está no token, se a ficha não tem). */
function foreignSheetOnToken(token, sheet) {
  const hp = sheetHp(sheet);
  const withHp = hp ? { ...token, ...hp } : token;
  return sheetConditionState(sheet) ? { ...withHp, conditions: tokenConditions(token, sheet) } : withHp;
}

/**
 * Um token como a mesa o vê pela ficha alheia ligada a ele: o PV calculado (o modo `hpVisible` ainda decide o que o
 * jogador vê) e as condições marcadas na ficha, que é a fonte única delas. Quem não é dono não recebe a ficha inteira,
 * então é o token que leva a condição ao mapa dele, marcada no token ou na ficha. O dono lê a própria ficha. Vale para o
 * snapshot (`withForeignSheetOnToken`) e para o delta `TOKEN_UPSERT` (`vtt-sync-filter.js`), que dão a mesma visão.
 * @param {object} token Token completo.
 * @param {object} sheetsById Fichas completas.
 * @param {Set<string>} owned Ids de ficha próprios.
 * @returns {object} O mesmo token (sem ficha alheia ligada) ou uma cópia com PV e condições da ficha.
 */
export function foreignSheetTokenView(token, sheetsById, owned) {
  if (!token?.sheetId || owned.has(token.sheetId) || !sheetsById?.[token.sheetId]) return token;
  return foreignSheetOnToken(token, sheetsById[token.sheetId]);
}

/**
 * Grava em cada token da cena o que a mesa vê da ficha alheia ligada a ele (`foreignSheetTokenView`).
 * @param {object} scene Cena completa.
 * @param {object} sheetsById Fichas completas.
 * @param {Set<string>} owned Ids de ficha próprios.
 * @returns {object} Cena com PV e condições de fichas alheias nos tokens.
 */
export function withForeignSheetOnToken(scene, sheetsById, owned) {
  const tokens = (scene.tokens || []).map((t) => foreignSheetTokenView(t, sheetsById, owned));
  return { ...scene, tokens };
}

/**
 * Fichas para o jogador: sem notas do Mestre; as alheias reduzidas à lista de permissão.
 * @param {{sheetsById?: object, scenesById?: object}} state Estado completo da campanha.
 * @param {string} viewerRouteId Identidade de quem lê.
 * @returns {{sheetsById: object, owned: Set<string>}} Fichas projetadas e ids próprios.
 */
export function projectSheetsForPlayer(state, viewerRouteId) {
  const owned = ownedSheetIds(state.scenesById, viewerRouteId);
  const noGmNotes = Object.fromEntries(
    Object.entries(state.sheetsById || {}).map(([id, s]) => [id, s?.sheet_meta ? { ...s, sheet_meta: { ...s.sheet_meta, notes_gm: "" } } : s]),
  );
  return { sheetsById: hideForeignSheetFields(noGmNotes, owned), owned };
}
