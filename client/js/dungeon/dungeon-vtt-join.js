/**
 * @file Entrada P2P do jogador via convite `#/dungeon/entrar/:id?gm=...#k=...` (BroadcastChannel na mesma origem, ou rede atrás da flag de laboratório).
 * @module dungeon/dungeon-vtt-join
 */
import { hydrateStateFromCampaign } from "./dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore, currentVttAccount } from "./vtt-store.js";
import { createVttSyncPeer } from "./vtt-sync.js";
import { chooseVttTransport, loadRtcVttTransport, loadVttSignalingClient } from "./vtt-rede-escolha.js";
import { parseRoomInviteHref, tabPlayerKeypair } from "./vtt-sync-codec.js";
import { wireFairplayDriver } from "./vtt-fairplay-wire.js";
import { tableWriteBlock } from "./table-age-gate.js";
import { minorTableGate } from "./mesa-e1-menor.js";
import { createDefaultScene } from "./vtt-scene-schema.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";

export { loadRtcVttTransport, loadVttSignalingClient };

/**
 * Texto de aviso para cada código de falha da entrada P2P.
 * @param {string} [code] Código de erro de {@link attachVttPlayerJoin}.
 * @returns {string} Mensagem para o jogador.
 */
export function joinFailureRollMessage(code) {
  if (code === "broadcast_channel_unavailable") {
    return "Convite P2P exige duas abas na mesma origem (BroadcastChannel indisponível neste contexto).";
  }
  if (code === "age_blocked") return "Para entrar numa mesa você precisa de um responsável vinculado.";
  if (code === "invalid_invite") return "Link de convite inválido ou incompleto.";
  if (code === "menor_sem_responsavel") return "Para entrar em uma mesa, peça a um responsável com 18 anos ou mais para aprovar sua conta.";
  return "Não foi possível entrar na mesa.";
}

/** Código de {@link attachVttPlayerJoin} quando a pessoa saiu do subVersus antes de a entrada assentar: não é falha. */
export const JOIN_LEFT_AREA = "area_left";

/**
 * Aviso de falha de entrada para gravar em `state.rollError`, ou `""` quando não há o que avisar (entrou, ou saiu no meio).
 * @param {{ok?: boolean, error?: string}|undefined} res Resultado de {@link attachVttPlayerJoin}.
 * @returns {string} Mensagem, ou `""`.
 */
export function joinRollError(res) {
  return res?.ok === false && res.error !== JOIN_LEFT_AREA ? joinFailureRollMessage(res.error) : "";
}

/** Aviso ao jogador que espera na porta (admissão manual): o pedido chegou e a decisão é do Mestre. */
export const TABLE_WAITING_NOTICE = "Pedido enviado. Aguardando o Mestre deixar você entrar na mesa.";
/** Aviso ao jogador que o Mestre não deixou entrar (recusado ou expulso). */
export const TABLE_REFUSED_NOTICE = "O Mestre não liberou a sua entrada nesta mesa.";

/** @param {object} state @param {object} invite @param {object} keypair */
function stampPlayerJoinState(state, invite, keypair) {
  state.vttKeypair = keypair;
  state.viewerRole = "player";
  state.joinMode = "p2p_player";
  state.campaignId = invite.tableId;
  state.tableId = invite.tableId;
  state.roomKey = invite.roomKey;
  state.gmRouteId = invite.gmRouteId;
  // Assento do par: a saída do subVersus pausa esta mesa e a volta entra de novo por este convite.
  state.syncSeat = { tableId: invite.tableId, role: "player", roomKey: invite.roomKey, gmRouteId: invite.gmRouteId };
  state.persistenceReady = true;
  state.accountRouteId = currentVttAccount(); // sem isto, a próxima rota da mesa lê "conta trocou" e derruba o jogador
  state.campaignNotice = "Sincronizando com a Mesa do Mestre (aba paralela na mesma origem)…";
  // Até o primeiro estado do Mestre o jogador não vê a cena, a crônica nem a iniciativa de demonstração: nada disso é desta mesa.
  const blank = createDefaultScene(keypair.routeId);
  Object.assign(state, { syncStatus: "conectando", scene: { ...blank, name: "", tokens: [], floors: blank.floors.map((f) => ({ ...f, doors: [] })) }, chronicle: [], initiative: createInitiativeState() });
}

function createGuestStore(opts) {
  return opts.store || createVttStore(createMemoryVttBackend());
}

/** Avisa a tela de que o estado mudou (a mesma saída para atualização, aviso e status do Fairplay). */
function notifyJoin(state, opts, camp) {
  (opts.onCampaign || state._onSyncUpdate)?.(camp);
}

/** Callbacks do par jogador: estado da mesa, recusa de ops e aviso de que o Mestre não respondeu. */
function playerSyncCallbacks(state, opts) {
  return {
    onUpdate: (camp) => {
      hydrateStateFromCampaign(state, camp);
      state.campaignNotice = "Conectado à Mesa (visão de jogador).";
      Object.assign(state, { fairplayHelloGaveUp: false, syncStatus: "ao_vivo", tableAccess: "ok" });
      notifyJoin(state, opts, camp);
      state.fairplayDriver?.onUpdate(camp);
    },
    onPending: () => {
      Object.assign(state, { tableAccess: "waiting", syncStatus: "na_porta", campaignNotice: TABLE_WAITING_NOTICE }); // já não é "Conectando…": o Mestre respondeu
      notifyJoin(state, opts);
    },
    onHelloGaveUp: () => {
      Object.assign(state, { fairplayHelloGaveUp: true, syncStatus: "mestre_inacessivel" });
      notifyJoin(state, opts);
    },
    onRejected: (msg) => {
      state.rollError = "Ação recusada pelo Mestre ou assinatura inválida.";
      if (msg?.reason === "revoked" && msg.scope === "table") Object.assign(state, { tableAccess: "refused", syncStatus: "recusado", campaignNotice: TABLE_REFUSED_NOTICE });
      state.fairplayDriver?.onRejected(msg);
      if (state.tableAccess === "refused") notifyJoin(state, opts);
    },
  };
}

/** @param {object} state @param {object} invite @param {object} opts */
function wirePlayerSyncPeer(state, invite, opts, transport) {
  if (state.syncPeer?.close) state.syncPeer.close();
  const store = createGuestStore(opts);
  state.syncPeer = createVttSyncPeer({
    role: "player",
    campaignId: invite.tableId,
    keypair: state.vttKeypair,
    store,
    transport,
    roomKey: invite.roomKey,
    gmRouteId: invite.gmRouteId,
    displayName: opts.displayName,
    schedule: opts.schedule,
    cancel: opts.cancel,
    ...playerSyncCallbacks(state, opts),
  });
  // Mestre que recarregou a página volta com a mesma chave e avisa: o jogador se reapresenta para voltar a receber.
  transport.onMessage((msg) => { if (msg?.kind === "HOST_BACK" && msg.from === invite.gmRouteId && msg.roomKey === invite.roomKey) { state.syncStatus = "conectando"; state.syncPeer?.join(); } });
  state.syncPeer.join();
  const onStatus = (status) => {
    state.fairplayAccess = status;
    notifyJoin(state, opts);
  };
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: state.vttKeypair.routeId, store, campaignId: invite.tableId, onStatus });
}

/** A pessoa saiu do subVersus enquanto a entrada abria: fecha o transporte recém-escolhido e não liga o par. */
function abandonJoin(transport) {
  transport.close?.();
  return { ok: false, error: JOIN_LEFT_AREA };
}

/**
 * Conecta a sessão como jogador P2P em store isolado (sem sobrescrever o IndexedDB do Mestre na mesma origem).
 * @param {object} state Estado da sessão dungeon.
 * @param {string} locationHash `location.hash` com query `gm` e fragmento `#k=`.
 * @param {{ age?: object, store?: object, displayName?: string, onCampaign?: (campaign: object) => void, network?: object, schedule?: Function, cancel?: Function, playerKey?: object }} [opts] `displayName`: nome anunciado ao Mestre (vem da camada de app); `network`: ajustes do transporte (testes); `schedule` e `cancel`: relógio do reenvio do HELLO (testes). `playerKey`: armazenamentos do par da aba (`storage`, `keyStore`; testes).
 * @returns {Promise<{ ok: boolean, error?: string }>} `error` é {@link JOIN_LEFT_AREA} quando a pessoa saiu do subVersus no meio.
 */
export async function attachVttPlayerJoin(state, locationHash, opts = {}) {
  const epoch = state._syncEpoch ?? 0; // `leaveDungeonArea` avança a época: a entrada que assentar depois desiste
  if (tableWriteBlock(opts.ageGate)) return { ok: false, error: "age_blocked" };
  const gate = minorTableGate({ via: "invite", ...opts.age });
  if (!gate.allowed) return { ok: false, error: `menor_${gate.reason}` };
  const invite = parseRoomInviteHref(locationHash || "");
  if (!invite) return { ok: false, error: "invalid_invite" };
  if (state.joinMode === "p2p_player" && state.syncPeer && state.campaignId === invite.tableId && state.roomKey === invite.roomKey) {
    return { ok: true };
  }
  // O par vive na aba (chave não extraível no IndexedDB): recarregar mantém o `routeId`; aba nova nasce com outro.
  const keypair = state.vttKeypair || await tabPlayerKeypair({ tableId: invite.tableId, account: currentVttAccount(), ...opts.playerKey });
  const chosen = await chooseVttTransport({
    tableId: invite.tableId, peerId: keypair.routeId, keypair, initiate: true, ...opts.network,
    onConnection: (conn) => { state.vttConnection = conn; notifyJoin(state, opts); },
  });
  if (!chosen) return { ok: false, error: "broadcast_channel_unavailable" };
  if ((state._syncEpoch ?? 0) !== epoch) return abandonJoin(chosen.transport);
  stampPlayerJoinState(state, invite, keypair);
  wirePlayerSyncPeer(state, invite, opts, chosen.transport);
  return { ok: true };
}