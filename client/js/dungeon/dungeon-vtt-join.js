/**
 * @file Entrada P2P do jogador via convite `#/dungeon/entrar/:id?gm=...#k=...` (BroadcastChannel na mesma origem; rede
 * quando o link traz a marca `&r=1` de "Jogadores em outros celulares", ou com a flag de laboratório).
 * @module dungeon/dungeon-vtt-join
 */
import { hydrateStateFromCampaign } from "./dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore, currentVttAccount } from "./vtt-store.js";
import { createVttSyncPeer } from "./vtt-sync.js";
import { chooseVttTransport, connectionNeedsRetry, loadRtcVttTransport, loadVttSignalingClient } from "./vtt-rede-escolha.js";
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
  state.viewerRole = "player";
  state.joinMode = "p2p_player";
  state.campaignId = invite.tableId;
  state.tableId = invite.tableId;
  state.roomKey = invite.roomKey;
  state.gmRouteId = invite.gmRouteId;
  state.persistenceReady = true;
  state.accountRouteId = currentVttAccount(); // sem isto, a próxima rota da mesa lê "conta trocou" e derruba o jogador
  state.campaignNotice = invite.rede ? "Conectando à mesa do Mestre pela internet…" : "Sincronizando com a Mesa do Mestre (aba paralela na mesma origem)…";
  // Até o primeiro estado do Mestre o jogador não vê a cena, a crônica nem a iniciativa de demonstração: nada disso é desta mesa.
  const blank = createDefaultScene(keypair.routeId);
  Object.assign(state, { syncStatus: "conectando", _helloGaveUpPending: false, scene: { ...blank, name: "", tokens: [], floors: blank.floors.map((f) => ({ ...f, doors: [] })) }, chronicle: [], initiative: createInitiativeState() });
}

function createGuestStore(opts) {
  return opts.store || createVttStore(createMemoryVttBackend());
}

/** Avisa a tela de que o estado mudou (a mesma saída para atualização, aviso e status do Fairplay). */
function notifyJoin(state, opts, camp) {
  (opts.onCampaign || state._onSyncUpdate)?.(camp);
}

/** Estados em que a rede ainda tenta sozinha: ligando, esperando o Mestre (dentro do prazo) ou com a conexão anterior presa no nó. */
const NETWORK_PENDING = new Set(["connecting", "waiting_peer", "in_use"]);
/** Estados com o elo do Mestre aberto: `signaling_lost` é a mesa ligada com o servidor de encontro fora. */
const LINK_UP = new Set(["open", "signaling_lost"]);

/** Conexão da mesa aberta pelo convite em rede (a marca `&r=1`); a flag de laboratório sem a marca segue como antes. */
const conviteRede = (conn) => conn?.transport === "rede" && Boolean(conn.convite);

/** A rede do convite ainda está ligando (o servidor de encontro pode estar acordando, ou o Mestre ainda não entrou). */
function networkPending(state) {
  const conn = state.vttConnection;
  return conviteRede(conn) && NETWORK_PENDING.has(conn.status);
}

/**
 * O Mestre não respondeu: a tela sai do "Conectando…". Se a rede desistiu, o "Tentar de novo" é o da conexão (refaz a
 * ligação inteira); senão, o do Fairplay (reenvia o HELLO).
 */
function markHelloGaveUp(state, opts) {
  Object.assign(state, { _helloGaveUpPending: false, fairplayHelloGaveUp: !connectionNeedsRetry(state.vttConnection), syncStatus: "mestre_inacessivel" });
  notifyJoin(state, opts);
}

/**
 * O elo com o Mestre (re)abriu: o jogador se reapresenta a cada abertura, qualquer que seja o `syncStatus`. O reenvio do
 * HELLO pode ter acabado antes, e o Mestre que tocou "Tentar de novo" ou recarregou nasce sem ninguém na mesa (o
 * `HOST_BACK` dele sai antes de o elo reabrir e se perde). O Mestre trata HELLO repetido mandando o estado de novo.
 */
function rejoinOnOpen(state) {
  state._helloGaveUpPending = false;
  if (state.syncStatus === "recusado") return;
  if (state.syncStatus === "mestre_inacessivel") Object.assign(state, { syncStatus: "conectando", fairplayHelloGaveUp: false });
  state.syncPeer?.join();
}

/**
 * Estado da conexão do jogador. Na mesa do convite, a cada vez que o elo com o Mestre abre, o jogador se reapresenta
 * ({@link rejoinOnOpen}); se a rede sai de "ligando" sem abrir (nó fora, elo que não abriu, Mestre ausente além do
 * prazo), a desistência do HELLO guardada vale na hora: ninguém fica em "Conectando…" para sempre. Na flag de
 * laboratório sem a marca, nada disso: só guarda o estado e avisa, como antes.
 */
function playerConnectionListener(state, opts) {
  let wasUp = false;
  return (conn) => {
    state.vttConnection = conn;
    const up = conviteRede(conn) && LINK_UP.has(conn.status);
    if (up && !wasUp) rejoinOnOpen(state);
    wasUp = up;
    if (state._helloGaveUpPending && !up && !networkPending(state)) markHelloGaveUp(state, opts);
    else notifyJoin(state, opts);
  };
}

/** Callbacks do par jogador: estado da mesa, recusa de ops e aviso de que o Mestre não respondeu. */
function playerSyncCallbacks(state, opts) {
  return {
    onUpdate: (camp) => {
      hydrateStateFromCampaign(state, camp);
      state.campaignNotice = "Conectado à Mesa (visão de jogador).";
      Object.assign(state, { fairplayHelloGaveUp: false, _helloGaveUpPending: false, syncStatus: "ao_vivo", tableAccess: "ok" });
      notifyJoin(state, opts, camp);
      state.fairplayDriver?.onUpdate(camp);
    },
    onPending: () => {
      Object.assign(state, { tableAccess: "waiting", syncStatus: "na_porta", campaignNotice: TABLE_WAITING_NOTICE }); // já não é "Conectando…": o Mestre respondeu
      notifyJoin(state, opts);
    },
    onHelloGaveUp: () => {
      // Mesa do convite ainda ligando: guarda a desistência. O HELLO volta quando o elo abrir; se a rede desistir, ela
      // vale. Fora dela (mesma origem, flag de laboratório), vale na hora, como antes.
      if (networkPending(state)) state._helloGaveUpPending = true;
      else markHelloGaveUp(state, opts);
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

/** "Tentar de novo" da rede: fecha o par (e com ele a sinalização) e refaz a entrada pelo mesmo convite. */
function retryPlayerJoin(state, locationHash, opts) {
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  Object.assign(state, { syncPeer: null, fairplayDriver: null, vttConnection: null });
  return attachVttPlayerJoin(state, locationHash, opts);
}

/**
 * Conecta a sessão como jogador P2P em store isolado (sem sobrescrever o IndexedDB do Mestre na mesma origem).
 * @param {object} state Estado da sessão dungeon.
 * @param {string} locationHash `location.hash` com query `gm` e fragmento `#k=` (com a marca `&r=1`, entra pela rede).
 * @param {{ age?: object, store?: object, displayName?: string, onCampaign?: (campaign: object) => void, network?: object, schedule?: Function, cancel?: Function, playerKey?: object }} [opts] `displayName`: nome anunciado ao Mestre (vem da camada de app); `network`: ajustes do transporte (testes); `schedule` e `cancel`: relógio do reenvio do HELLO (testes). `playerKey`: armazenamentos do par da aba (`storage`, `keyStore`; testes).
 * @returns {Promise<{ ok: boolean, error?: string }>} Na entrada, `state._redeRetry` passa a refazê-la ("Tentar de novo" da rede).
 */
export async function attachVttPlayerJoin(state, locationHash, opts = {}) {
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
    tableId: invite.tableId, peerId: keypair.routeId, keypair, initiate: true, rede: invite.rede, ...opts.network,
    onConnection: playerConnectionListener(state, opts),
  });
  if (!chosen) return { ok: false, error: "broadcast_channel_unavailable" };
  stampPlayerJoinState(state, invite, keypair);
  state._redeRetry = () => retryPlayerJoin(state, locationHash, opts);
  wirePlayerSyncPeer(state, invite, opts, chosen.transport);
  return { ok: true };
}