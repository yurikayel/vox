/**
 * @file Projeção do jogador para fichas: fichas alheias só pela lista de permissão; o PV delas segue pelo token.
 * Fail-closed: a ficha alheia só sai quando um token ligado a ela está à vista do jogador (camada do jogador, cena ativa,
 * fora da névoa). A própria (token dele ou dono declarado em `owner_pubkey_p256`) sai sempre, inteira.
 */
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { isTokenRevealedByFog } from "./vtt-tactics-geometry.js";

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
 * Ids das fichas próprias do viewer: as do token dele (`ownedSheetIds`) e as que declaram ele como dono
 * (`owner_pubkey_p256`), mesmo sem token. É a mesma regra de dono que autoriza a gravação (`isSheetOwner`).
 * @param {{sheetsById?: object, scenesById?: object}} state Estado completo da campanha.
 * @param {string} viewerRouteId Identidade de quem lê.
 * @returns {Set<string>} Ids de ficha próprios.
 */
export function viewerSheetIds(state, viewerRouteId) {
  const owned = ownedSheetIds(state?.scenesById, viewerRouteId);
  if (!viewerRouteId) return owned;
  for (const [id, s] of Object.entries(state?.sheetsById || {})) if (s?.owner_pubkey_p256 === viewerRouteId) owned.add(id);
  return owned;
}

/**
 * Ids das fichas ligadas a um token que o jogador vê no mapa: camada do jogador, na cena ativa e fora da névoa do piso
 * dele (a regra do token no snapshot). Ficha de token da Camada do Mestre, sob a névoa ou de outra cena fica de fora.
 * @param {{activeSceneId?: string, scenesById?: object}} state Estado completo da campanha.
 * @returns {Set<string>} Ids de ficha que o jogador pode saber que existem.
 */
export function playerVisibleSheetIds(state) {
  const scene = state?.scenesById?.[state?.activeSceneId];
  const floorOf = (t) => (scene?.floors || []).find((f) => f.z === t.floorZ);
  const ids = new Set();
  for (const t of scene?.tokens || []) if (t.sheetId && t.layer === "player" && isTokenRevealedByFog(t, floorOf(t))) ids.add(t.sheetId);
  return ids;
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

/**
 * Grava no token o PV calculado da ficha alheia ligada a ele; o modo `hpVisible` ainda decide o que o jogador vê.
 * @param {object} scene Cena completa.
 * @param {object} sheetsById Fichas completas.
 * @param {Set<string>} owned Ids de ficha próprios.
 * @returns {object} Cena com PV de fichas alheias nos tokens.
 */
export function withForeignSheetHp(scene, sheetsById, owned) {
  const tokens = (scene.tokens || []).map((t) => {
    if (!t.sheetId || owned.has(t.sheetId)) return t;
    const hp = sheetHp(sheetsById?.[t.sheetId]);
    return hp ? { ...t, ...hp } : t;
  });
  return { ...scene, tokens };
}

/**
 * Fichas para o jogador: sem notas do Mestre; as alheias reduzidas à lista de permissão, e só as de token que ele vê no
 * mapa (`playerVisibleSheetIds`). As próprias (`viewerSheetIds`) passam sempre e inteiras, com o dono declarado, mesmo
 * antes de ganhar token.
 * @param {{sheetsById?: object, scenesById?: object, activeSceneId?: string}} state Estado completo da campanha.
 * @param {string} viewerRouteId Identidade de quem lê.
 * @returns {{sheetsById: object, owned: Set<string>}} Fichas projetadas e ids próprios.
 */
export function projectSheetsForPlayer(state, viewerRouteId) {
  const owned = viewerSheetIds(state, viewerRouteId);
  const visible = playerVisibleSheetIds(state);
  const noGmNotes = Object.fromEntries(
    Object.entries(state.sheetsById || {})
      .filter(([id]) => owned.has(id) || visible.has(id))
      .map(([id, s]) => [id, s?.sheet_meta ? { ...s, sheet_meta: { ...s.sheet_meta, notes_gm: "" } } : s]),
  );
  return { sheetsById: hideForeignSheetFields(noGmNotes, owned), owned };
}
