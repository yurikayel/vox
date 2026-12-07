/**
 * @file Mesa de teste para a admissão manual (M1): Mestre e jogadores `createVttSyncPeer` sobre um hub em memória, com
 * o disco do Mestre compartilhado entre "recargas" e tudo o que cada jogador recebeu guardado para as asserções.
 */
import { createCampaign } from "../../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./wait-until.js";

/** Id da campanha de teste. */
export const MESA_ID = "mesa-porta";

const makeStore = (backend = createMemoryVttBackend()) => createVttStore(backend, {
  requestPersistenceFn: async () => ({ persisted: true, isSupported: true }),
  estimateStorageFn: async () => ({ quota: 100000, usage: 100, percentage: 0.1, isSupported: true }),
  checkPersistenceFn: async () => true,
});

/**
 * Quantas mensagens de um tipo o jogador recebeu.
 * @param {{received: object[]}} player Jogador de `mesaComPorta`.
 * @param {string} kind Tipo da mensagem (`SNAPSHOT_FILTERED`, `COMMIT_OP`, `PENDING`…).
 * @returns {number} Contagem.
 */
export function kinds(player, kind) {
  return player.received.filter((m) => m.kind === kind).length;
}

/**
 * Abre a mesa: Mestre ligado, sem jogadores. `entra` cria um jogador (par novo, ou o `keypair` dado) e manda o
 * `HELLO_SYNC`; `f5` fecha o par do Mestre e abre outro sobre o mesmo disco; `settle` espera as filas esvaziarem.
 * @param {{safety?: object, now?: () => number}} [opts] Bloco `safety` inicial do documento e relógio do Mestre.
 * @returns {Promise<object>} Peças da mesa.
 */
export async function mesaComPorta(opts = {}) {
  const [gm, roomKey, hub, backend] = [await generateVttKeypair(), generateRoomKey(), createInMemorySyncHub(), createMemoryVttBackend()];
  const gmStore = makeStore(backend);
  await gmStore.saveCampaign(createCampaign({ id: MESA_ID, name: "Mesa", gmRouteId: gm.routeId, safety: opts.safety }));
  const mesa = { gm, roomKey, hub, gmStore, players: [] };
  const abreMestre = () => createVttSyncPeer({ role: "gm", campaignId: MESA_ID, keypair: gm, store: makeStore(backend), transport: hub.connect(gm.routeId), roomKey, now: opts.now });
  mesa.gmPeer = abreMestre();
  mesa.settle = () => settlePeers(mesa.gmPeer, ...mesa.players.map((p) => p.peer));
  mesa.entra = async (name, keypair) => {
    const kp = keypair || await generateVttKeypair();
    const player = { kp, routeId: kp.routeId, received: [], store: makeStore(), transport: hub.connect(kp.routeId) };
    player.transport.onMessage((m) => player.received.push(m));
    player.peer = createVttSyncPeer({ role: "player", campaignId: MESA_ID, keypair: kp, store: player.store, transport: player.transport, roomKey, gmRouteId: gm.routeId, displayName: name });
    mesa.players.push(player);
    player.peer.join();
    await mesa.settle();
    return player;
  };
  mesa.f5 = async () => {
    mesa.gmPeer.close();
    mesa.gmPeer = abreMestre();
    await mesa.settle();
  };
  mesa.doc = () => gmStore.loadCampaign(MESA_ID);
  mesa.fila = () => (mesa.gmPeer.getPendingTablePeers?.() || []).map((p) => p.routeId);
  mesa.expulsa = async (routeId) => {
    await mesa.gmPeer.dispatchOp({ type: "SAFETY_EXPEL", payload: { routeId } });
    await mesa.settle();
  };
  return mesa;
}
