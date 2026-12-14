/**
 * @file Montar e desmontar a Mesa do subVersus. A cada troca de rota a tela solta o canvas 2D (quadro pendente, toques,
 * `ResizeObserver`), a lente 3D (contexto WebGL2) e os redesenhos que ainda iam chegar. Sair do subVersus fecha também
 * a sincronia da mesa e os bitmaps decodificados; voltar religa a sincronia de onde parou (o Mestre com a mesma chave e
 * a mesma sala, o jogador com o mesmo convite).
 * @module dungeon/dungeon-lifecycle
 */
import { releaseSharedAvatars } from "./canvas-token-layers.js";
import { releaseMapBitmap } from "./map-image-size.js";
import { attachVttPlayerJoin, joinFailureRollMessage } from "./dungeon-vtt-join.js";
import { reopenHostSyncPeer } from "./vtt-host-wire.js";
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
 * Fecha o que só vale dentro do subVersus: os bitmaps decodificados (mapa e retratos) e a sincronia da mesa (par,
 * condutor Fairplay e transporte). A sessão guarda a mesa cuja sincronia foi fechada, para {@link resumeDungeonSync}.
 * @param {object} state Estado da sessão.
 * @returns {boolean} `true` se havia sincronia aberta.
 */
export function leaveDungeonArea(state) {
  releaseSharedAvatars();
  releaseMapBitmap();
  const peer = state.syncPeer;
  if (!peer) return false;
  state.fairplayDriver?.close?.();
  try { peer.close?.(); } catch { /* conexão já caída */ }
  Object.assign(state, { syncPeer: null, fairplayDriver: null, vttConnection: null, connectedPeersCount: 0, syncPausedTable: state.campaignId });
  return true;
}

/** O jogador volta pelo mesmo convite: mesma mesa, mesmo Mestre e mesma sala. */
function rejoinAsPlayer(state, tableId, viewOpts) {
  const href = buildRoomInviteHref({ tableId, gmRouteId: state.gmRouteId, roomKey: state.roomKey });
  return attachVttPlayerJoin(state, href, { store: viewOpts.store, displayName: viewOpts.displayName }).then((res) => {
    if (res?.ok === false) state.rollError = joinFailureRollMessage(res.error);
    return res;
  });
}

/**
 * Religa a sincronia que {@link leaveDungeonArea} fechou, quando a pessoa volta ao subVersus na mesma mesa.
 * @param {object} state Estado da sessão.
 * @param {{tableId?: string, store?: object, displayName?: string}} [viewOpts={}] Opções da tela que está montando.
 * @returns {Promise<unknown>|null} Tarefa da religação, ou `null` quando não há o que religar.
 */
export function resumeDungeonSync(state, viewOpts = {}) {
  const tableId = state.syncPausedTable;
  if (!tableId || state.syncPeer || tableId !== state.campaignId) return null;
  if (viewOpts.tableId && viewOpts.tableId !== tableId) return null;
  state.syncPausedTable = "";
  if (state.joinMode === "p2p_player") return rejoinAsPlayer(state, tableId, viewOpts);
  return reopenHostSyncPeer(state, viewOpts);
}
