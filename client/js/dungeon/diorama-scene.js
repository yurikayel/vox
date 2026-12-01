/**
 * @file Leituras da cena ativa que o overlay Diorama precisa: o andar mostrado e o recorte (papel, tokens, seleção).
 * @module dungeon/diorama-scene
 */

/**
 * Andar mostrado da cena ativa: o do `activeFloorZ` ou, sem ele, o primeiro.
 *
 * @param {object} state Estado da sessão da Mesa.
 * @returns {object|undefined} Andar da cena, ou `undefined` sem cena.
 */
export function activeFloor(state) {
  const scene = state.campaignDoc?.scenesById?.[state.campaignDoc?.activeSceneId];
  return scene?.floors?.find((f) => f.z === scene.activeFloorZ) || scene?.floors?.[0];
}

/**
 * Cena que o overlay precisa: papel, tokens do mapa e seleção atuais.
 *
 * @param {object} state Estado da sessão da Mesa.
 * @returns {{role: string, tokens: object[], selectedId: string}} Recorte da cena.
 */
export function dioramaScene(state) {
  const scene = state.campaignDoc?.scenesById?.[state.campaignDoc?.activeSceneId];
  return { role: state.viewerRole, tokens: scene?.tokens || [], selectedId: state.selectedTokenId || "" };
}
