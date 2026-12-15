/**
 * @file Montar e desmontar a Mesa do subVersus. A cada troca de rota a tela solta o canvas 2D (quadro pendente, toques,
 * `ResizeObserver`), a lente 3D (contexto WebGL2) e os redesenhos que ainda iam chegar. Sair do subVersus fecha também
 * a sincronia da mesa e os bitmaps decodificados; voltar religa a sincronia de onde parou (o Mestre com a mesma chave e
 * a mesma sala, o jogador com o mesmo convite). A mesa pausada é a do par que fechou (`state.syncSeat`), não a campanha
 * que estava na tela: com duas campanhas na sessão, a volta não abre par de uma com a chave da outra.
 * @module dungeon/dungeon-lifecycle
 */
import { releaseSharedAvatars } from "./canvas-token-layers.js";
import { releaseMapBitmap } from "./map-image-size.js";
import { bootstrapDungeonPersistence, openSavedCampaign } from "./dungeon-persistence.js";
import { attachVttPlayerJoin, joinRollError } from "./dungeon-vtt-join.js";
import { releaseHostLock, reopenHostSyncPeer } from "./vtt-host-wire.js";
import { buildRoomInviteHref } from "./vtt-sync-codec.js";

/** Desconector do canvas 2D por contêiner (toques, `ResizeObserver` e quadro pendente). */
export const CANVAS_DETACHERS = new WeakMap();
/** Lente 3D viva por contêiner (o `innerHTML` do redesenho apaga o DOM, não a lente). */
export const DIORAMA_OVERLAYS = new WeakMap();
/** Valor de `data-dungeon-wired` do contêiner que saiu da tela. */
const UNMOUNTED = "off";

/**
 * Diz se o contêiner já saiu da tela: o redesenho de uma tarefa que assenta depois da saída não remonta nada.
 * @param {{dataset?: object}} container Contêiner da Mesa.
 * @returns {boolean}
 */
export function isDungeonUnmounted(container) {
  return container?.dataset?.dungeonWired === UNMOUNTED;
}

/**
 * Desmonta a tela da Mesa montada no contêiner: solta o canvas 2D, destrói a lente 3D e desliga o redesenho pela
 * sincronia, se ainda for o desta tela. A sessão (campanha, ficha, sincronia) continua viva para a próxima tela.
 * @param {{dataset?: object}} container Contêiner da Mesa.
 * @param {object} state Estado da sessão.
 * @param {Function} onSync Redesenho pela sincronia que esta tela registrou em `state._onSyncUpdate`.
 * @returns {void}
 */
export function unmountDungeonContainer(container, state, onSync) {
  CANVAS_DETACHERS.get(container)?.();
  CANVAS_DETACHERS.delete(container);
  DIORAMA_OVERLAYS.get(container)?.destroy();
  DIORAMA_OVERLAYS.delete(container);
  if (state._onSyncUpdate === onSync) state._onSyncUpdate = null;
  if (container.dataset) container.dataset.dungeonWired = UNMOUNTED;
}

/**
 * Fecha o que só vale dentro do subVersus: os bitmaps decodificados (mapa e retratos), a sincronia da mesa (par,
 * condutor Fairplay e transporte) e a trava de anfitrião. Antes de fechar, o par se despede (`farewell`): o Mestre avisa
 * os jogadores (`HOST_AWAY`) e o jogador avisa o Mestre (`PLAYER_BYE`). Avança a época da sincronia (`_syncEpoch`): uma abertura de
 * par ainda em voo (religação, retomada do Mestre, entrada do jogador) desiste quando assentar. A sessão guarda como
 * pausada a mesa do par (`state.syncSeat.tableId`), para {@link resumeDungeonSync}; sem par aberto nem tentado, a pausa
 * que já havia fica como está.
 * @param {object} state Estado da sessão.
 * @returns {boolean} `true` se havia sincronia aberta.
 */
export function leaveDungeonArea(state) {
  releaseSharedAvatars();
  releaseMapBitmap();
  state._syncEpoch = (state._syncEpoch ?? 0) + 1;
  if (state.syncSeat?.tableId) state.syncPausedTable = state.syncSeat.tableId;
  const peer = state.syncPeer;
  if (peer) {
    try { peer.farewell?.(); } catch { /* transporte já caído: os outros percebem pela falta de resposta */ }
    state.fairplayDriver?.close?.();
    try { peer.close?.(); } catch { /* conexão já caída */ }
  }
  releaseHostLock(state);
  Object.assign(state, { syncPeer: null, fairplayDriver: null, vttConnection: null, connectedPeersCount: 0 });
  return Boolean(peer);
}

/** O jogador volta pelo mesmo convite: mesma mesa, mesmo Mestre e mesma sala, os do par que fechou. */
function rejoinAsPlayer(state, seat, viewOpts) {
  const href = buildRoomInviteHref({ tableId: seat.tableId, gmRouteId: seat.gmRouteId, roomKey: seat.roomKey });
  return attachVttPlayerJoin(state, href, { store: viewOpts.store, displayName: viewOpts.displayName, network: viewOpts.network }).then((res) => {
    state.rollError = joinRollError(res) || state.rollError;
    return res;
  });
}

/** O par pausado é o da mesa aberta, sem par vivo, e é a mesa que a tela pede (se ela pede alguma)? */
function pausedSeatIsOpen(state, seat, viewOpts) {
  const tableId = state.syncPausedTable;
  if (!tableId || state.syncPeer || seat?.tableId !== tableId || tableId !== state.campaignId) return false;
  return !viewOpts.tableId || viewOpts.tableId === tableId;
}

/** Assento pausado que dá para religar: o da mesa aberta, com sala, e, no Mestre, com a chave que a campanha aponta. */
function resumableSeat(state, viewOpts) {
  const seat = state.syncSeat;
  if (!pausedSeatIsOpen(state, seat, viewOpts) || !seat.roomKey) return null;
  if (seat.role === "player") return seat;
  return seat.pair?.routeId && seat.pair.routeId === state.campaignDoc?.gmRouteId ? seat : null;
}

/**
 * Religa a sincronia que {@link leaveDungeonArea} fechou, quando a campanha aberta é a mesa do par que fechou. Com
 * outra campanha na tela, não religa nada: a pausa fica para quando a pessoa abrir aquela mesa (ver
 * {@link resumeSyncAfterOpen}). O Mestre só religa se a chave do par for a que a campanha aponta em `gmRouteId`. Mesa
 * sem sala (o Mestre nunca convidou) não tem o que religar.
 * @param {object} state Estado da sessão.
 * @param {{tableId?: string, store?: object, displayName?: string, network?: object}} [viewOpts={}] Opções da tela que está
 * montando (`network`: ajustes do transporte, para testes).
 * @returns {Promise<unknown>|null} Tarefa da religação, ou `null` quando não há o que religar.
 */
export function resumeDungeonSync(state, viewOpts = {}) {
  const seat = resumableSeat(state, viewOpts);
  if (!seat) return null;
  state.syncPausedTable = "";
  if (seat.role === "player") return rejoinAsPlayer(state, seat, viewOpts);
  return reopenHostSyncPeer(state, viewOpts, seat);
}

/**
 * Encadeia {@link resumeDungeonSync} depois de abrir uma campanha dentro do subVersus (Acampamento ou rota de outra
 * mesa): abrir a mesa pausada religa o par dela.
 * @param {Promise<unknown>|null|undefined} work Abertura da campanha.
 * @param {object} state Estado da sessão.
 * @param {{tableId?: string, store?: object, displayName?: string}} viewOpts Opções da tela; `tableId` é a mesa aberta.
 * @returns {Promise<unknown>} Resolve com o resultado da abertura, depois da religação (se houver).
 */
export function resumeSyncAfterOpen(work, state, viewOpts) {
  return Promise.resolve(work).then(async (res) => {
    await resumeDungeonSync(state, viewOpts);
    return res;
  });
}

/**
 * Abre a campanha da rota ao montar a tela: na primeira vez, a do disco (`bootstrapDungeonPersistence`); depois, só se a
 * rota pede outra mesa já salva. Abrir a mesa que a saída do subVersus pausou religa o par dela ({@link resumeSyncAfterOpen}).
 * @param {object} state Estado da sessão.
 * @param {{tableId?: string, store?: object, displayName?: string}} viewOpts Opções da tela; `tableId` é a mesa da rota.
 * @returns {Promise<unknown>|null} Abertura em andamento, ou `null` quando a rota não pede troca.
 */
export function openRouteCampaign(state, viewOpts) {
  const { tableId, store } = viewOpts;
  const switchTable = tableId && tableId !== state.campaignId && state.campaigns?.some((c) => c.id === tableId);
  const opened = !state.persistenceReady ? bootstrapDungeonPersistence(state, store, tableId) : switchTable ? openSavedCampaign(state, tableId, store) : null;
  return opened && resumeSyncAfterOpen(opened, state, viewOpts);
}

/**
 * Abre pelo Acampamento uma campanha salva; se é a mesa que a saída do subVersus pausou, religa o par dela.
 * @param {object} state Estado da sessão.
 * @param {string} campaignId Campanha a abrir.
 * @param {{store?: object, displayName?: string}} [opts={}] Opções da tela.
 * @returns {Promise<object|null>} Campanha aberta (ou `null`), depois da religação (se houver).
 */
export function openCampaignAndResume(state, campaignId, opts = {}) {
  return resumeSyncAfterOpen(openSavedCampaign(state, campaignId, opts.store), state, { ...opts, tableId: campaignId });
}
