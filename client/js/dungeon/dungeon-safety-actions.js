/**
 * @file Ações do kit de segurança da mesa (MVP-29): despacham as ops `SAFETY_*` e abrem a denúncia.
 * @module dungeon/dungeon-safety-actions
 */
import { resetSessionInPlace } from "./dungeon-restore.js";
import { dispatchCampaignOp, leaveCampaignRoom } from "./dungeon-sync-bridge.js";
import { normalizeSafetyLines } from "./vtt-safety-reducer.js";
import { openMesaReport } from "./mesa-report.js";

/**
 * Junta os dois campos do editor (um item por linha) em linhas e véus.
 * @param {string} linhas Texto do campo "não pode aparecer".
 * @param {string} veus Texto do campo "fora de cena".
 * @returns {Array<{id: string, kind: "linha"|"veu", text: string}>} Lista normalizada.
 */
export function parseSafetyLinesText(linhas, veus) {
  const take = (kind, text) => String(text || "").split(/\r?\n/).map((t) => ({ kind, text: t }));
  return normalizeSafetyLines([...take("linha", linhas), ...take("veu", veus)]);
}

/** Intervalo mínimo entre dois toques na carta X (freio de inundação; o redutor não confia em relógio de op). */
const XCARD_BUTTON_GAP_MS = 2000;

/**
 * Carta X: qualquer jogador aciona; o estado da mesa não guarda quem foi.
 * @param {object} state Estado da sessão.
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetyXcard(state) {
  const now = Date.now();
  if (now - (state.safetyXcardAt || 0) < XCARD_BUTTON_GAP_MS) return Promise.resolve();
  state.safetyXcardAt = now;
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
 * @param {{linhas?: string, veus?: string}} fields Texto dos dois campos.
 * @returns {Promise<object>} Campanha atualizada.
 */
export function safetySaveLines(state, { linhas, veus }) {
  return dispatchCampaignOp(state, "SAFETY_LINES_SET", { lines: parseSafetyLinesText(linhas, veus) });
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

/** Chave da fila de ações do jogador na sessão da aba (mesma de `dungeon-vtt-join.js` e `vtt-sync-codec.js`). */
const HELD_OPS_KEY = "vox-vtt-fila";

/**
 * Sai da mesa na hora, sem mandar op nem texto: fecha a conexão, esquece o convite e a fila guardados na aba e volta ao Acampamento.
 * O jogador começa uma sessão limpa (a crônica e a cena eram da mesa deixada); a campanha do Mestre continua no aparelho.
 * A rota troca de lugar no histórico: Voltar não reabre o convite.
 * @param {object} state Estado da sessão (mudado no lugar: as telas guardam este objeto).
 * @param {(hash: string) => void} [go] Troca a rota (trocável nos testes).
 * @returns {void}
 */
export function safetyLeaveTable(state, go = (hash) => globalThis.location?.replace?.(hash)) {
  const guest = state.joinMode === "p2p_player";
  const kept = !guest && Boolean(state.campaignId);
  leaveCampaignRoom(state);
  try { globalThis.sessionStorage?.removeItem?.(HELD_OPS_KEY); } catch { /* armazenamento indisponível: não há fila a tirar */ }
  if (guest) {
    const { _onSyncUpdate, _roomEpoch, _guestPanelWatch, accountRouteId } = state;
    resetSessionInPlace(state, { _onSyncUpdate, _roomEpoch, _guestPanelWatch, accountRouteId });
  }
  Object.assign(state, { campaignId: "", campaignDoc: null, noticeError: false });
  state.campaignNotice = kept ? "Você saiu da mesa. A campanha continua guardada neste aparelho." : "Você saiu da mesa.";
  go("#/dungeon");
}

/**
 * Abre a denúncia da mesa, com a saída a um toque.
 * @param {object} state Estado da sessão.
 * @returns {void}
 */
export function safetyReport(state) {
  openMesaReport({ tableId: state.tableId, onLeave: () => safetyLeaveTable(state) });
}

/**
 * Fila de entrada (admissão manual): o Mestre deixa entrar ou recusa quem pede. Recusado não volta à fila.
 * @param {object} state Estado da sessão (com `syncPeer` do Mestre).
 * @param {string} routeId Rota de quem pediu para entrar.
 * @param {"admit"|"refuse"} verdict Decisão do Mestre.
 * @returns {Promise<boolean>} `true` quando o pedido saiu da fila.
 */
export async function safetyDoor(state, routeId, verdict) {
  const peer = state.syncPeer;
  if (!peer?.getPendingTablePeers || !routeId) return false;
  const changed = await (verdict === "refuse" ? peer.refuseTablePeer(routeId) : peer.approveTablePeer(routeId));
  state.tablePendingPeers = peer.getPendingTablePeers();
  return changed;
}
