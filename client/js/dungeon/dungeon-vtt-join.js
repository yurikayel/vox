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

/** Aviso ao jogador que espera na porta (admissão manual): o pedido chegou e a decisão é do Mestre. */
export const TABLE_WAITING_NOTICE = "Pedido enviado. Aguardando o Mestre deixar você entrar na mesa.";
/** Aviso ao jogador que o Mestre não deixou entrar (recusado ou expulso). */
export const TABLE_REFUSED_NOTICE = "O Mestre não liberou a sua entrada nesta mesa.";

/** @param {object} state @param {object} invite @param {object} keypair */
function stampPlayerJoinState(state, invite, keypair) {
  state.vttKeypair = keypair;
  if (state.joinMode !== "p2p_player") state._roleBeforeJoin = state.viewerRole; // sair da sala de convidado devolve este papel
  state.viewerRole = "player";
  state.joinMode = "p2p_player";
  state.campaignId = invite.tableId;
  state.tableId = invite.tableId;
  state.roomKey = invite.roomKey;
  state.gmRouteId = invite.gmRouteId;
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
      Object.assign(state, { fairplayHelloGaveUp: false, syncStatus: "ao_vivo", tableAccess: "ok", noticeError: false }); // o aviso de Mestre ausente já não vale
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

/** Aviso ao jogador cujo Mestre saiu da sala (trocou de campanha ou fechou a mesa): as ações dele não têm quem grave. */
export const HOST_AWAY_NOTICE = "O Mestre saiu da mesa. As suas ações ficam paradas até ele voltar.";

/**
 * Presença do Mestre na sala: `HOST_AWAY` (ele saiu) deixa o jogador em "mestre_inacessivel", com aviso na tela, e a
 * ponte recusa as ações; `HOST_BACK` (ele voltou com a mesma chave) faz o jogador se reapresentar para voltar a receber.
 */
function hostPresenceListener(state, invite, opts) {
  return (msg) => {
    if (msg?.from !== invite.gmRouteId || msg.roomKey !== invite.roomKey) return;
    if (msg.kind === "HOST_AWAY") {
      Object.assign(state, { syncStatus: "mestre_inacessivel", campaignNotice: HOST_AWAY_NOTICE, noticeError: true });
      notifyJoin(state, opts);
    }
    if (msg.kind === "HOST_BACK") rejoinHost(state);
  };
}

/** O jogador se reapresenta ao Mestre (HELLO de novo) para voltar a receber o estado da mesa. */
function rejoinHost(state) {
  state.syncStatus = "conectando";
  state.syncPeer?.join();
}

/**
 * Elo com o Mestre (re)aberto com o jogador ainda sem Mestre: ele se reapresenta. Pela rede, o `HOST_BACK` difundido
 * quando o Mestre volta não chega a quem ainda não tem elo com o transporte novo dele, e o elo reabre logo depois.
 * @param {object} state Estado da sessão.
 * @param {object} conn Estado da conexão (`status`).
 * @param {object|null} peer Par desta entrada; outro par na sessão (convite trocado) não é mexido.
 */
function rejoinWhenLinkOpens(state, conn, peer) {
  if (conn?.status !== "open" || !peer || state.syncPeer !== peer) return;
  if (state.syncStatus === "mestre_inacessivel") rejoinHost(state);
}

/** Já está nesta sala como jogador? Sem Mestre (`mestre_inacessivel`), reabrir o convite reapresenta o jogador. */
function alreadyInRoom(state, invite) {
  if (state.joinMode !== "p2p_player" || !state.syncPeer) return false;
  if (state.campaignId !== invite.tableId || state.roomKey !== invite.roomKey) return false;
  if (state.syncStatus === "mestre_inacessivel") rejoinHost(state);
  return true;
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
  transport.onMessage(hostPresenceListener(state, invite, opts));
  state.syncPeer.join();
  const onStatus = (status) => {
    state.fairplayAccess = status;
    notifyJoin(state, opts);
  };
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: state.vttKeypair.routeId, store, campaignId: invite.tableId, onStatus });
}

/**
 * Conecta a sessão como jogador P2P em store isolado (sem sobrescrever o IndexedDB do Mestre na mesma origem).
 * @param {object} state Estado da sessão dungeon.
 * @param {string} locationHash `location.hash` com query `gm` e fragmento `#k=`.
 * @param {{ age?: object, store?: object, displayName?: string, onCampaign?: (campaign: object) => void, network?: object, schedule?: Function, cancel?: Function, playerKey?: object }} [opts] `displayName`: nome anunciado ao Mestre (vem da camada de app); `network`: ajustes do transporte (testes); `schedule` e `cancel`: relógio do reenvio do HELLO (testes). `playerKey`: armazenamentos do par da aba (`storage`, `keyStore`; testes).
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
export async function attachVttPlayerJoin(state, locationHash, opts = {}) {
  if (tableWriteBlock(opts.ageGate)) return { ok: false, error: "age_blocked" };
  const gate = minorTableGate({ via: "invite", ...opts.age });
  if (!gate.allowed) return { ok: false, error: `menor_${gate.reason}` };
  const invite = parseRoomInviteHref(locationHash || "");
  if (!invite) return { ok: false, error: "invalid_invite" };
  if (alreadyInRoom(state, invite)) return { ok: true };
  // O par vive na aba (chave não extraível no IndexedDB): recarregar mantém o `routeId`; aba nova nasce com outro.
  // O par do Mestre (a aba que abre o próprio convite) não serve de chave de jogador: só a de uma entrada anterior.
  const keypair = (state.joinMode === "p2p_player" && state.vttKeypair) || await tabPlayerKeypair({ tableId: invite.tableId, account: currentVttAccount(), ...opts.playerKey });
  const wired = { peer: null };
  const chosen = await chooseVttTransport({
    tableId: invite.tableId, peerId: keypair.routeId, keypair, initiate: true, ...opts.network,
    onConnection: (conn) => { state.vttConnection = conn; rejoinWhenLinkOpens(state, conn, wired.peer); notifyJoin(state, opts); },
  });
  if (!chosen) return { ok: false, error: "broadcast_channel_unavailable" };
  stampPlayerJoinState(state, invite, keypair);
  wirePlayerSyncPeer(state, invite, opts, chosen.transport);
  wired.peer = state.syncPeer;
  return { ok: true };
}