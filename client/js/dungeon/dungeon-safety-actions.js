/**
 * @file Ações do kit de segurança da mesa (MVP-29): despacham as ops `SAFETY_*` e abrem a denúncia.
 * @module dungeon/dungeon-safety-actions
 */
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { normalizeSafetyLines } from "./vtt-safety-reducer.js";
import { openMesaReport } from "./mesa-report.js";

/**
 * Converte o texto do editor (`L: texto` ou `V: texto`, um por linha) em linhas e véus.
 * @param {string} text Texto do campo.
 * @returns {Array<{id: string, kind: "linha"|"veu", text: string}>} Lista normalizada.
 */
export function parseSafetyLinesText(text) {
  const items = String(text || "").split(/\r?\n/).map((raw) => {
    const m = /^\s*([LV])\s*:\s*(.*)$/i.exec(raw);
    return m ? { kind: m[1].toUpperCase() === "L" ? "linha" : "veu", text: m[2] } : { kind: "linha", text: raw };
  });
  return normalizeSafetyLines(items);
}

/**
 * Carta X: qualquer jogador aciona; o estado da mesa não guarda quem foi.
 * @param {object} state Estado da sessão.
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetyXcard(state) {
  return dispatchCampaignOp(state, "SAFETY_XCARD", {});
}

/**
 * Pausa ou retoma a sessão (Mestre).
 * @param {object} state Estado da sessão.
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetyPause(state) {
  return dispatchCampaignOp(state, "SAFETY_PAUSE_SET", { paused: state.campaignDoc?.safety?.paused !== true });
}

/**
 * Salva a lista de linhas e véus (Mestre).
 * @param {object} state Estado da sessão.
 * @param {string} text Texto do editor (`L:`/`V:`, um por linha).
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetySaveLines(state, text) {
  return dispatchCampaignOp(state, "SAFETY_LINES_SET", { lines: parseSafetyLinesText(text) });
}

/**
 * Silencia ou reativa a fala de um jogador (Mestre).
 * @param {object} state Estado da sessão.
 * @param {string} routeId Jogador alvo.
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetyMute(state, routeId) {
  const muted = !(state.campaignDoc?.safety?.muted || []).includes(routeId);
  return dispatchCampaignOp(state, "SAFETY_MUTE_SET", { routeId, muted });
}

/**
 * Expulsa um jogador em dois toques: o primeiro arma a confirmação, o segundo executa.
 * @param {object} state Estado da sessão.
 * @param {string} routeId Jogador alvo.
 * @returns {Promise<object|void>}
 */
export function safetyExpel(state, routeId) {
  if (state.safetyExpelArm !== routeId) {
    state.safetyExpelArm = routeId;
    return Promise.resolve();
  }
  state.safetyExpelArm = "";
  return dispatchCampaignOp(state, "SAFETY_EXPEL", { routeId });
}

/**
 * Abre a denúncia da mesa.
 * @param {object} state Estado da sessão.
 * @returns {void}
 */
export function safetyReport(state) {
  openMesaReport({ tableId: state.tableId });
}
