/**
 * @file Mesa carregada nos testes da Mesa: monta a campanha a partir da sessão, troca as fichas, grava num store em
 * memória e hidrata o estado como a tela faz ao abrir uma mesa (`state.campaignDoc` e `state.campaignId`). As fichas
 * curtas dos testes entram como estão (com `schema_version`), sem virar a ficha padrão do store.
 */
import { buildCampaignFromSession, hydrateStateFromCampaign } from "../../client/js/dungeon/dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";

/**
 * Carrega no estado uma mesa com as fichas pedidas, como se o Mestre tivesse aberto a mesa salva.
 * @param {object} state Estado da sessão (`createDungeonSessionState`).
 * @param {Record<string, object>} sheetsById Fichas da mesa, por `character_id`.
 * @param {string} [id="mesa-teste"] Id da mesa.
 * @returns {Promise<object>} Store em memória com a mesa gravada, para passar às ações.
 */
export async function loadTableWithSheets(state, sheetsById, id = "mesa-teste") {
  const store = createVttStore(createMemoryVttBackend());
  const sheets = Object.fromEntries(Object.entries(sheetsById).map(([k, s]) => [k, { schema_version: "1.0.0", ...s }]));
  await store.saveCampaign({ ...buildCampaignFromSession(state), id, sheetsById: sheets });
  hydrateStateFromCampaign(state, await store.loadCampaign(id));
  return store;
}
