/**
 * @file Entrada P2P do jogador via convite `#/dungeon/entrar/:id?gm=...#k=...` (BroadcastChannel na mesma origem; rede
 * quando o link traz a marca `&r=1` de "Jogadores em outros celulares", ou com a flag de laboratório).
 *
 * Presença do Mestre: quando o Mestre sai da mesa (`HOST_AWAY`: foi à Praça, fechou a aba; ou o elo com ele caiu), o
 * jogador fica em `mestre_ausente` e continua jogando. Cada ação dele (menos as do Fairplay, que têm trilha própria) entra
 * numa fila guardada na sessão da aba (`sessionStorage`, {@link HELD_OPS_KEY}) com um id que ordena como foi feita; a op
 * só sai da fila depois que o envio deu certo com o Mestre ao vivo, e volta para a fila se o Mestre sair no meio da
 * entrega. A op entregue segue guardada (e contada como esperando) até um estado do Mestre trazê-la no `appliedOpIds`
 * (a rolagem cega, que nunca volta ao autor, vale como confirmada quando a entrega dá certo);
 * a entrega interrompida com o Mestre ao vivo tenta de novo com espera crescente. O Mestre ignora a op repetida pelo id,
 * então ela vale uma vez só.
 *
 * Cair e voltar: a entrada guarda o convite na sessão da aba (recarregar numa tela interna volta à mesma mesa, ver
 * `guestInviteFor`), a mesa do convite que cai depois de ligada refaz a entrada sozinha (`redeReturnFor`) sem limpar a
 * cena, e a queda da própria conexão não é anunciada como saída do Mestre ({@link LINK_LOST_NOTICE}).
 * @module dungeon/dungeon-vtt-join
 */
import { hydrateStateFromCampaign } from "./dungeon-persistence.js";
import { onlyWhile, roomToken, stillInRoom } from "./dungeon-sync-bridge.js";
import { createMemoryVttBackend, createVttStore, currentVttAccount } from "./vtt-store.js";
import { createVttSyncPeer } from "./vtt-sync.js";
import { chooseVttTransport, connectionNeedsRetry, loadRtcVttTransport, loadVttSignalingClient, redeReturnFor, renderVttConnection } from "./vtt-rede-escolha.js";
import { parseRoomInviteHref, rememberGuestView, tabPlayerKeypair } from "./vtt-sync-codec.js";
import { wireFairplayDriver } from "./vtt-fairplay-wire.js";
import { tableWriteBlock } from "./table-age-gate.js";
import { minorTableGate } from "./mesa-e1-menor.js";
import { createDefaultScene } from "./vtt-scene-schema.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";

export { loadRtcVttTransport, loadVttSignalingClient };

/**
 * Texto de aviso para cada código de falha da entrada pelo convite.
 * @param {string} [code] Código de erro de {@link attachVttPlayerJoin}.
 * @returns {string} Mensagem para o jogador.
 */
export function joinFailureRollMessage(code) {
  if (code === "broadcast_channel_unavailable") {
    return "Este convite precisa de duas abas abertas no mesmo navegador, e este navegador não deixa.";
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
/** Aviso ao jogador quando o Mestre sai da mesa (foi à Praça, fechou a aba, caiu a conexão). */
export const HOST_AWAY_NOTICE = "O Mestre saiu da mesa. Suas ações ficam guardadas e chegam quando ele voltar.";
/** Aviso ao jogador quando a conexão dele com a mesa cai (troca de Wi-Fi para 4G, sinal fraco): a mesa tenta voltar sozinha. */
export const LINK_LOST_NOTICE = "A sua conexão com a mesa caiu. Suas ações ficam guardadas e chegam quando ela voltar.";
/**
 * Chave do `sessionStorage` (a sessão da aba, a mesma do id de jogador em `vtt-sync-codec.js`) com as ações guardadas por
 * mesa: `{ [tableId]: { routeId, ops } }`. Cada op guarda só id, tipo e carga: a assinatura é refeita a cada envio.
 * O "Sair rápido" apaga a chave junto com o id da aba (`forgetTabPlayerKey`).
 */
export const HELD_OPS_KEY = "vox-vtt-fila";
/** Primeira espera (ms) da nova tentativa de entrega interrompida com o Mestre ao vivo; dobra a cada falha seguida. */
const RETRY_BASE_MS = 500;
/** Teto (ms) da espera entre tentativas de entrega. */
const RETRY_MAX_MS = 30000;

/** @param {object} state @param {object} invite @param {object} keypair */
function stampPlayerJoinState(state, invite, keypair) {
  const rejoin = state.joinMode === "p2p_player" && state.campaignId === invite.tableId && state.campaignDoc?.id === invite.tableId;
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
  if (rejoin) return void Object.assign(state, { syncStatus: "conectando", _helloGaveUpPending: false }); // a mesma mesa segue na tela até o estado do Mestre chegar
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
  if (state.syncStatus === "mestre_inacessivel" || state.syncStatus === "mestre_ausente") Object.assign(state, { syncStatus: "conectando", fairplayHelloGaveUp: false });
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
    if (wasUp && !up && state.syncStatus === "ao_vivo") markHostAway(state, conn.reconnecting ? LINK_LOST_NOTICE : HOST_AWAY_NOTICE); // o elo caiu: o que vier fica guardado
    wasUp = up;
    if (state._helloGaveUpPending && !up && !networkPending(state)) markHelloGaveUp(state, opts);
    else notifyJoin(state, opts);
  };
}

/** O estado do Mestre chegou: o jogador está ao vivo na mesa. */
function markLive(state) {
  state.campaignNotice = "Conectado à Mesa (visão de jogador).";
  Object.assign(state, { fairplayHelloGaveUp: false, _helloGaveUpPending: false, syncStatus: "ao_vivo", tableAccess: "ok" });
}

/**
 * O Mestre saiu da mesa (`HOST_AWAY` ou o elo com ele caiu; `notice` diz qual, quando a queda é da própria conexão):
 * o jogador segue jogando e o que fizer fica guardado. As ops
 * entregues e ainda sem confirmação voltam para a frente da fila: se o Mestre saiu antes de gravá-las, chegam na volta.
 * Quem espera na porta ou foi recusado não muda de estado.
 */
function markHostAway(state, notice = HOST_AWAY_NOTICE) {
  if (state.syncStatus === "recusado" || state.syncStatus === "na_porta") return;
  Object.assign(state, { syncStatus: "mestre_ausente", campaignNotice: notice });
  const hold = state._heldOps;
  if (!hold) return;
  hold.cut = true;
  hold.stopRetry(); // a volta do Mestre recomeça a entrega
  requeueSent(hold);
  saveHold(state, hold);
}

/** As ops entregues e ainda sem confirmação voltam para a frente da fila, na ordem: o Mestre ignora a repetida pelo id. */
function requeueSent(hold) {
  Object.assign(hold, { ops: [...hold.sent, ...hold.ops], sent: [] });
}

/** Callbacks do par jogador: estado da mesa, recusa de ops e aviso de que o Mestre não respondeu. */
function playerSyncCallbacks(state, opts) {
  return {
    onUpdate: (camp) => {
      hydrateStateFromCampaign(state, camp);
      const back = state.syncStatus !== "ao_vivo" && state.syncStatus !== "mestre_ausente"; // o Mestre confirmou que voltou
      if (state.syncStatus !== "mestre_ausente") markLive(state); // op que chegou depois do aviso de saída não traz o Mestre de volta
      settleHeldOps(state, camp, back);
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
      dropHeldOp(state, msg?.opId); // recusada não volta a ser enviada
      if (msg?.reason === "revoked" && msg.scope === "table") Object.assign(state, { tableAccess: "refused", syncStatus: "recusado", campaignNotice: TABLE_REFUSED_NOTICE });
      state.fairplayDriver?.onRejected(msg);
      if (state.tableAccess === "refused") notifyJoin(state, opts);
    },
  };
}

/**
 * Avisos de presença do Mestre desta mesa: `HOST_AWAY` (saiu; as ações ficam guardadas) e `HOST_BACK` (voltou com a
 * mesma chave: o jogador se reapresenta para voltar a receber). Aviso de outro par ou de outra sala é ignorado.
 */
function hostPresenceListener(state, invite, opts) {
  return (msg) => {
    if (msg?.from !== invite.gmRouteId || msg.roomKey !== invite.roomKey) return;
    if (msg.kind === "HOST_AWAY") {
      markHostAway(state);
      notifyJoin(state, opts);
    }
    if (msg.kind === "HOST_BACK") {
      state.syncStatus = "conectando";
      state.syncPeer?.join();
    }
  };
}

/** @param {object} state @param {object} invite @param {object} opts */
function wirePlayerSyncPeer(state, invite, opts, transport) {
  if (state.syncPeer?.close) state.syncPeer.close();
  const store = createGuestStore(opts);
  const hold = createHold(state, invite, opts);
  const peer = createVttSyncPeer({
    role: "player",
    campaignId: invite.tableId,
    keypair: state.vttKeypair,
    store,
    transport: watchActionSends(transport, hold),
    roomKey: invite.roomKey,
    gmRouteId: invite.gmRouteId,
    displayName: opts.displayName,
    schedule: opts.schedule,
    cancel: opts.cancel,
    ...onlyWhile(() => state.syncPeer === peer, playerSyncCallbacks(state, opts)),
  });
  holdPlayerOps(Object.assign(state, { syncPeer: peer }), hold);
  transport.onMessage(hostPresenceListener(state, invite, opts));
  state.syncPeer.join();
  const onStatus = (status) => {
    state.fairplayAccess = status;
    notifyJoin(state, opts);
  };
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: state.vttKeypair.routeId, store, campaignId: invite.tableId, onStatus });
}

let heldSeq = 0;

/** Id de op que ordena como foi feita (hora, sequência): com o mesmo `lamport`, o Mestre grava na ordem do jogador. */
function nextHeldOpId() {
  heldSeq = (heldSeq + 1) % 1679616;
  const rand = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(7, "0");
  return `op-${Date.now().toString(36).padStart(9, "0")}${heldSeq.toString(36).padStart(4, "0")}-${rand}`;
}

/** Armazenamento da fila: o da sessão da aba, ou o injetado em `opts.playerKey.storage` (testes); `null` deixa só na memória. */
function heldStorage(opts) {
  return opts.playerKey && "storage" in opts.playerKey ? opts.playerKey.storage : globalThis.sessionStorage;
}

/** Mapa das filas por mesa gravado na sessão da aba; ilegível vale vazio. */
function readHeldMap(storage) {
  try {
    const map = JSON.parse(storage?.getItem(HELD_OPS_KEY) || "{}");
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

const isHeldEntry = (e) => typeof e?.opId === "string" && typeof e.type === "string" && Boolean(e.payload) && typeof e.payload === "object";

/** Fila gravada desta mesa e deste jogador (o `routeId` da aba); de outra conta ou mesa, nada. */
function readHeldOps(storage, meta) {
  const saved = readHeldMap(storage)[meta.tableId];
  return saved?.routeId === meta.routeId && Array.isArray(saved.ops) ? saved.ops.filter(isHeldEntry) : [];
}

/** Ações que esperam o Mestre: as da fila e as entregues que ele ainda não confirmou (podem ter se perdido com a aba dele). */
const heldCount = (hold) => hold.sent.length + hold.ops.length;

/** Grava a fila (entregues sem confirmação primeiro, na ordem) e atualiza a contagem da tela. */
function saveHold(state, hold) {
  const map = readHeldMap(hold.storage);
  const ops = [...hold.sent, ...hold.ops];
  if (ops.length) map[hold.meta.tableId] = { routeId: hold.meta.routeId, ops };
  else delete map[hold.meta.tableId];
  try {
    if (Object.keys(map).length) hold.storage?.setItem(HELD_OPS_KEY, JSON.stringify(map));
    else hold.storage?.removeItem(HELD_OPS_KEY);
  } catch { /* sessão cheia ou bloqueada: a fila segue na memória da aba */ }
  if (state._heldOps === hold) state.heldOpsCount = heldCount(hold);
}

/**
 * Fila do jogador nesta entrada: a da entrada anterior na mesma mesa (Tentar de novo) ou a gravada na sessão (F5). O
 * relógio da nova tentativa é o de `opts.schedule`/`opts.cancel` (testes) ou o do navegador.
 */
function createHold(state, invite, opts) {
  const meta = { tableId: invite.tableId, routeId: state.vttKeypair.routeId };
  const prev = state._heldOps;
  prev?.stopRetry();
  const same = prev?.meta.tableId === meta.tableId && prev.meta.routeId === meta.routeId;
  const storage = heldStorage(opts);
  const ops = same ? [...prev.sent, ...prev.ops] : readHeldOps(storage, meta);
  const clock = { schedule: opts.schedule || ((fn, ms) => setTimeout(fn, ms)), cancel: opts.cancel || ((t) => clearTimeout(t)) };
  const hold = { storage, meta, ops, sent: [], sendOk: new Map(), cut: false, chain: Promise.resolve(), room: roomToken(state), notify: () => notifyJoin(state, opts), send: null };
  return Object.assign(hold, { clock, retry: null, tries: 0, stopRetry: () => stopRetry(hold) });
}

/** Cancela a nova tentativa agendada (o Mestre saiu, a sala fechou ou a entrada foi refeita). */
function stopRetry(hold) {
  if (hold.retry !== null) hold.clock.cancel(hold.retry);
  hold.retry = null;
}

/**
 * Entrega interrompida com o Mestre ao vivo (envio que lançou ou que o canal não levou): agenda outra, com espera que
 * dobra a cada falha seguida até {@link RETRY_MAX_MS}. Sem isso a op ficaria parada até a próxima ação ou estado.
 */
function retryLater(state, hold) {
  if (hold.cut || !canDeliver(state, hold) || !hold.ops.length) return; // o Mestre saiu: a volta dele recomeça a entrega
  stopRetry(hold);
  const ms = Math.min(RETRY_BASE_MS * 2 ** hold.tries, RETRY_MAX_MS);
  hold.tries += 1;
  hold.retry = hold.clock.schedule(() => {
    hold.retry = null;
    flushHeldOps(state, hold);
  }, ms);
}

/** Transporte que anota se cada `ACTION_OP` saiu (o RTC devolve `false` quando não entrega); o resto passa como está. */
function watchActionSends(transport, hold) {
  return Object.assign(Object.create(transport), {
    send: (to, msg) => {
      const ok = transport.send(to, msg);
      if (msg?.kind === "ACTION_OP") hold.sendOk.set(msg.op?.opId, ok !== false);
      return ok;
    },
  });
}

/** Toda ação do jogador passa pela fila; as do Fairplay seguem direto (têm prazo e reenvio próprios). */
function holdPlayerOps(state, hold) {
  const peer = state.syncPeer;
  const send = peer.dispatchOp;
  hold.send = (entry) => send({ type: entry.type, payload: entry.payload, opId: entry.opId });
  peer.dispatchOp = (rawOp) => (String(rawOp?.type).startsWith("FAIRPLAY_") ? send(rawOp) : holdOp(state, hold, rawOp));
  Object.assign(state, { _heldOps: hold, heldOpsCount: heldCount(hold) });
}

/** Guarda a op na fila (gravada antes de qualquer envio) e tenta entregar; resolve com a op guardada. */
function holdOp(state, hold, rawOp) {
  const entry = { opId: nextHeldOpId(), type: String(rawOp.type), payload: rawOp.payload || {} };
  hold.ops.push(entry);
  saveHold(state, hold);
  hold.notify();
  return flushHeldOps(state, hold).then(() => entry);
}

/** Entrega a fila em ordem, uma entrega por vez; quem chama de novo enquanto entrega espera a vez. */
function flushHeldOps(state, hold) {
  hold.chain = hold.chain.then(() => drainHeldOps(state, hold)).catch(() => {});
  return hold.chain;
}

/** Só entrega com o Mestre ao vivo, na mesma sala e na fila desta entrada. */
const canDeliver = (state, hold) => state._heldOps === hold && state.syncStatus === "ao_vivo" && stillInRoom(state, hold.room);

async function drainHeldOps(state, hold) {
  hold.cut = false;
  while (hold.ops.length && canDeliver(state, hold)) {
    if (!(await deliverFirst(state, hold))) return retryLater(state, hold);
  }
  return undefined;
}

/**
 * A op volta ao autor com o id dela (`COMMIT_OP` ou estado do Mestre)? A rolagem cega não volta a nenhum jogador, nem
 * ao autor: entregue com o Mestre ao vivo, ela vale como confirmada, senão ficaria contada como esperando para sempre.
 */
function echoesBack(entry) {
  const p = entry.payload;
  const roll = entry.type === "ROLL_RECORDED" || entry.type === "CHRONICLE_APPEND";
  return !(roll && (p.rollResult?.visibility || p.visibility) === "blind");
}

/**
 * Entrega a primeira op da fila. Ela só sai da fila se o envio deu certo e o Mestre não saiu no meio; senão fica, e a
 * entrega para. Reenviar uma op que já tinha chegado não pesa: o Mestre a ignora pelo id.
 * @returns {Promise<boolean>} `true` quando a entrega pode seguir para a próxima.
 */
async function deliverFirst(state, hold) {
  const entry = hold.ops[0];
  hold.sendOk.delete(entry.opId);
  try {
    await hold.send(entry);
  } catch {
    return false; // o envio falhou: a op fica na fila
  }
  if (!hold.ops.includes(entry)) return true; // o Mestre já confirmou enquanto ela saía
  if (hold.sendOk.get(entry.opId) !== true || hold.cut || !canDeliver(state, hold)) return false;
  hold.ops = hold.ops.filter((e) => e !== entry);
  if (echoesBack(entry)) hold.sent = [...hold.sent, entry]; // sem teto: só um estado do Mestre com o id dela a tira daqui
  hold.tries = 0;
  stopRetry(hold);
  saveHold(state, hold);
  hold.notify();
  return true;
}

/**
 * Estado do Mestre chegou: tira da fila o que ele já gravou (pelo id) e entrega o resto, se estiver ao vivo. Na volta do
 * Mestre (`back`: o primeiro estado depois de "conectando"), o que foi entregue e ele não gravou volta para a frente da
 * fila: a aba dele pode ter morrido sem avisar a saída, e o envio que "deu certo" se perdeu com ela.
 */
function settleHeldOps(state, camp, back = false) {
  const hold = state._heldOps;
  if (!hold) return;
  const applied = new Set(camp?.appliedOpIds || []);
  const keep = (e) => !applied.has(e.opId);
  const requeue = back && hold.sent.some(keep);
  if (requeue || !hold.ops.every(keep) || !hold.sent.every(keep)) {
    Object.assign(hold, { ops: hold.ops.filter(keep), sent: hold.sent.filter(keep) });
    if (requeue) requeueSent(hold);
    saveHold(state, hold);
  }
  if (hold.ops.length) flushHeldOps(state, hold);
}

/** Op recusada pelo Mestre sai da fila: reenviá-la teria a mesma resposta. */
function dropHeldOp(state, opId) {
  const hold = state._heldOps;
  if (!hold || !opId) return;
  Object.assign(hold, { ops: hold.ops.filter((e) => e.opId !== opId), sent: hold.sent.filter((e) => e.opId !== opId) });
  saveHold(state, hold);
}

/**
 * Bloco de estado da conexão do jogador: o da rede ({@link renderVttConnection}) e, na mesa do convite, a ausência do
 * Mestre e quantas ações esperam por ele. O anúncio do aviso de saída é o da região viva dos avisos (`campaignNotice`).
 * @param {object} state Estado da sessão (`joinMode`, `syncStatus`, `heldOpsCount`).
 * @returns {string} HTML.
 */
export function renderPlayerConnection(state) {
  const base = renderVttConnection(state);
  if (state?.joinMode !== "p2p_player") return base;
  const n = Number(state.heldOpsCount) || 0;
  const away = state.syncStatus === "mestre_ausente" && !state.vttConnection?.reconnecting ? HOST_AWAY_NOTICE : ""; // a queda da própria conexão já tem o texto dela
  const waiting = n ? `${n} ${n === 1 ? "ação esperando" : "ações esperando"} o Mestre.` : "";
  const text = [away, waiting].filter(Boolean).join(" ");
  return text ? `${base}<p class="dungeon-vtt-connection is-mestre-ausente" data-held-ops="${n}">${text}</p>` : base;
}

/**
 * Par de chaves do jogador nesta entrada. O par vive na aba (chave não extraível no IndexedDB): recarregar mantém o
 * `routeId`; aba nova nasce com outro. O par que a sessão tem só é reaproveitado se ela já é de jogador: a chave de Mestre
 * de quem conduz (esta mesa ou outra) nunca vira identidade de jogador. A aba anfitriã que abre o próprio convite ganha a
 * marca da sala dela (`hostSeat`), e só ela volta a ser Mestre pela rota da Mesa.
 */
async function playerKeyFor(state, invite, opts) {
  const isPlayer = state.joinMode === "p2p_player";
  const hostSeat = !isPlayer && state.vttKeypair?.routeId === invite.gmRouteId ? invite.tableId : "";
  const own = isPlayer && state.vttKeypair?.routeId !== invite.gmRouteId ? state.vttKeypair : null;
  const keypair = own || await tabPlayerKeypair({ tableId: invite.tableId, account: currentVttAccount(), ...opts.playerKey });
  return { keypair, hostSeat };
}

/** "Tentar de novo" da rede: fecha o par (e com ele a sinalização) e refaz a entrada pelo mesmo convite. */
function retryPlayerJoin(state, locationHash, opts) {
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  Object.assign(state, { syncPeer: null, fairplayDriver: null, vttConnection: null });
  return attachVttPlayerJoin(state, locationHash, opts);
}

/**
 * Liga o transporte do jogador e confere se a sessão ainda quer esta entrada: quem criou ou abriu uma campanha enquanto a
 * rede ligava fica nela (`sala_deixada`), o transporte é fechado e os avisos dele não chegam mais à tela, que é da outra mesa.
 */
async function openPlayerTransport(state, { invite, keypair, epoch, retry }, opts) {
  const here = () => epoch === (state._roomEpoch || 0);
  const chosen = await chooseVttTransport({
    tableId: invite.tableId, peerId: keypair.routeId, keypair, initiate: true, rede: invite.rede, ...opts.network,
    ...onlyWhile(here, { onConnection: playerConnectionListener(state, opts) }), reconnect: redeReturnFor(state, invite.tableId, { ...opts, run: retry }),
  });
  if (here()) return chosen ? { transport: chosen.transport } : { error: "broadcast_channel_unavailable" };
  chosen?.transport.close?.();
  return { error: "sala_deixada" };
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
  const epoch = state._roomEpoch || 0;
  const { keypair, hostSeat } = await playerKeyFor(state, invite, opts);
  const retry = () => retryPlayerJoin(state, locationHash, opts);
  const { transport, error } = await openPlayerTransport(state, { invite, keypair, epoch, retry }, opts);
  if (error) return { ok: false, error };
  stampPlayerJoinState(state, invite, keypair);
  Object.assign(state, { _hostSeat: hostSeat || state._hostSeat || "", _redeRetry: retry });
  if (!hostSeat) rememberGuestView(state, locationHash, heldStorage(opts)); // a aba anfitriã que abriu o próprio convite volta como Mestre
  wirePlayerSyncPeer(state, invite, opts, transport);
  return { ok: true };
}