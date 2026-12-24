/**
 * @file Mesa de verdade para os testes de ficha ligada a token: campanha 5e salva com o Mestre `gm`, a ficha de Kael e
 * o token dela (`tok-kael`), do jogador `peerA`. Também troca a identidade do aparelho e mede os PV da ficha gravada.
 */
import { projectCharacterPools } from "../../client/js/rpg-sheet-and-lore.js";
import { createDungeonSessionState } from "../../client/js/dungeon/dungeon-state.js";
import { getActiveScene } from "../../client/js/dungeon/dungeon-scene-actions.js";
import { createAndSelectCampaign, updateSheetBasicInfo } from "../../client/js/dungeon/dungeon-persistence.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";

/** Token de Kael na cena. @type {string} */
export const TOKEN = "tok-kael";

/**
 * Campanha 5e salva com o Mestre `gm`, a ficha de Kael e o token dela, do jogador `peerA`.
 * @returns {Promise<{store: object, state: object, sheetId: string}>} Mesa pronta, com o Mestre no aparelho.
 */
export async function mesaKael() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await createAndSelectCampaign(state, "Mesa", { system: "5e", store });
  await updateSheetBasicInfo(state, { name: "Kael" }, { store });
  const sheetId = state.sheet.character_id;
  const sceneId = getActiveScene(state).sceneId;
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId, token: { tokenId: TOKEN, name: "Kael", sheetId, layer: "player", ownerRouteId: "peerA", x: 2, y: 2 } }, { store });
  hydrateStateFromCampaign(state, await store.saveCampaign({ ...state.campaignDoc, gmRouteId: "gm" }));
  state.localActor = "gm";
  return { store, state, sheetId };
}

/**
 * Faz `fn` com a identidade de `actor` (o aparelho dele grava a mesma op) e volta ao Mestre.
 * @param {object} state Estado da sessão.
 * @param {string} actor Identidade de quem grava.
 * @param {() => Promise<unknown>} fn Ação.
 * @returns {Promise<unknown>} O que `fn` devolve.
 */
export async function as(state, actor, fn) {
  state.localActor = actor;
  try { return await fn(); } finally { state.localActor = "gm"; }
}

/**
 * Ficha de Kael como a campanha a tem agora.
 * @param {{state: object, sheetId: string}} m Mesa.
 * @returns {object} Ficha.
 */
export const sheetOf = (m) => m.state.campaignDoc.sheetsById[m.sheetId];

/**
 * PV atuais de uma ficha, presos entre 0 e o máximo.
 * @param {object} sheet Ficha.
 * @returns {number} PV.
 */
export const hpOfSheet = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools.hp_current;

/**
 * O dono grava a partir de uma cópia velha da ficha (o celular dele ainda não recebeu a op do Mestre).
 * @param {{state: object}} m Mesa.
 * @param {object} stale Cópia da ficha de antes.
 * @param {() => Promise<unknown>} fn Ação do dono.
 * @returns {Promise<unknown>} O que `fn` devolve.
 */
export function fromStale(m, stale, fn) {
  return as(m.state, "peerA", () => { m.state.sheet = structuredClone(stale); return fn(); });
}
