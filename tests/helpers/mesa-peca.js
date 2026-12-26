/**
 * @file Montagem comum dos testes da peça de quem joga: a campanha com Mestre, Ana e Bia, a sessão do Mestre e atalhos de op.
 */
import { createDungeonSessionState } from "../../client/js/dungeon/dungeon-state.js";
import { getActiveScene } from "../../client/js/dungeon/dungeon-scene-actions.js";
import { hydrateStateFromCampaign } from "../../client/js/dungeon/dungeon-sync-bridge.js";
import { addTrayToken } from "../../client/js/dungeon/token-tray-actions.js";
import { createCampaign, createVttOp } from "../../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../../client/js/dungeon/vtt-reducer.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";

/** Rota do Mestre. @type {string} */
export const GM = "vx_gm";
/** Rota da Ana, dona da Tuca. @type {string} */
export const ANA = "vx_ana";
/** Rota da Bia, dona do Rui. @type {string} */
export const BIA = "vx_bia";
/**
 * Ficha mínima.
 * @param {string} id Id.
 * @param {string} name Nome.
 * @param {string} owner Dono escrito na ficha.
 * @returns {object} Ficha.
 */
export const sheet = (id, name, owner) => ({ schema_version: "1.0.0", character_id: id, attributes_lww: { name }, pools_base: { hp_max: 20 }, owner_pubkey_p256: owner });
let seq = 0;
/**
 * Op com id e relógio em sequência.
 * @param {string} actor Autor.
 * @param {string} type Tipo.
 * @param {object} payload Carga.
 * @returns {object} `VttOp`.
 */
export const op = (actor, type, payload) => createVttOp({ opId: `op-${(seq += 1)}`, type, actor, payload, lamport: seq });
/**
 * Aplica uma op.
 * @param {object} doc Campanha.
 * @param {string} actor Autor.
 * @param {string} type Tipo.
 * @param {object} payload Carga.
 * @returns {object} Campanha depois da op.
 */
export const apply = (doc, actor, type, payload) => reduceCampaign(doc, op(actor, type, payload));
/**
 * Diz se o redutor recusou a op.
 * @param {object} doc Campanha.
 * @param {string} actor Autor.
 * @param {string} type Tipo.
 * @param {object} payload Carga.
 * @returns {boolean} `true` quando nada mudou.
 */
export const refused = (doc, actor, type, payload) => apply(doc, actor, type, payload) === doc;

/**
 * Campanha do Mestre: Tuca (ficha enviada pela Ana), Rui (pela Bia) e Ogro, ficha do Mestre sem dono.
 * @returns {object} Campanha.
 */
export function campanha() {
  const doc = createCampaign({ id: "mesa-peca", name: "Mesa", gmRouteId: GM, sheetsById: { ogro: sheet("ogro", "Ogro", "") } });
  const comAna = apply(doc, ANA, "SHEET_UPSERT", { sheet: sheet("tuca", "Tuca", ANA) });
  return apply(comAna, BIA, "SHEET_UPSERT", { sheet: sheet("rui", "Rui", BIA) });
}

/**
 * Sessão do Mestre com a campanha aberta, a bandeja (`poe`) e a peça de uma ficha (`peca`).
 * @param {object} [doc] Campanha.
 * @returns {Promise<object>} `{ state, store, poe, peca }`.
 */
export async function mestre(doc = campanha()) {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  hydrateStateFromCampaign(state, await store.saveCampaign(doc));
  state.vttKeypair = { routeId: GM };
  const poe = (sheetId) => addTrayToken(state, { kind: "sheet", sheetId }, { store });
  return { state, store, poe, peca: (sheetId) => getActiveScene(state).tokens.find((t) => t.sheetId === sheetId) };
}

/**
 * Carga de `TOKEN_MOVE`.
 * @param {{tokenId: string}} tok Peça.
 * @param {number} [x] Coluna.
 * @param {number} [y] Linha.
 * @returns {object} Carga.
 */
export const move = (tok, x = 1, y = 1) => ({ tokenId: tok.tokenId, x, y });
