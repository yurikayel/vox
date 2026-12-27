/**
 * @file Liga o par de sincronização do Mestre ao transporte escolhido (rede com "Jogadores em outros celulares" marcado
 * ou com a flag de laboratório, senão `BroadcastChannel`); tirado de `dungeon-scene-actions.js` para o arquivo legado
 * não crescer (SUB-08, fatia 2c). A preferência de rede fica gravada por mesa no aparelho e volta com a sessão.
 *
 * Também guarda e retoma a **sessão do anfitrião**: o par de chaves da mesa e a `roomKey` ficam na linha de meta da
 * campanha (`VttStore.saveHostSession`), fora do documento exportado. Sem isso, recarregar a página deixava o disco
 * apontando `gmRouteId` para uma chave que só existia na memória da aba: o Mestre perdia a autoridade e os convites
 * emitidos morriam. Uma trava entre abas (`vox-vtt-host-<mesa>`) garante um anfitrião por mesa e perfil.
 *
 * Trocar de campanha no meio da retomada não pode gravar a sala anterior na sessão da nova: cada passo guarda a marca
 * da sala (`roomToken`) e confere `stillInRoom` depois de cada `await`; se a sala mudou, solta o que pegou e desiste.
 * @module dungeon/vtt-host-wire
 * @see docs/specs/mesa-rede-v0.md (seção "Sessão do anfitrião")
 */
import { minorsFlag } from "../age-gate.js";
import { withWebLock } from "../shared/lead-tab.js";
import { buildCampaignFromSession, hasStoredViewerRole, hydrateStateFromCampaign } from "./dungeon-persistence.js";
import { createVttOp } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { createVttSyncPeer } from "./vtt-sync.js";
import { buildRoomInviteHref, forgetGuestInvite, generateVttKeypair, signVttOp, verifyVttOpSignature } from "./vtt-sync-codec.js";
import { chooseVttTransport, readMesaRedeConvite, saveMesaRedeConvite } from "./vtt-rede-escolha.js";
import { sanitizeDisplayName } from "./vtt-fairplay-nome.js";
import { wireFairplayDriver } from "./vtt-fairplay-wire.js";
import { closeRoomLinks, leaveCampaignRoom, markHostTab, roomToken, stillInRoom } from "./dungeon-sync-bridge.js";

const HOST_ELSEWHERE_NOTICE = "Esta mesa já está aberta como Mestre em outra aba deste aparelho. Use aquela aba, ou feche-a e recarregue esta.";
const HOST_KEY_MISMATCH_NOTICE = "A chave do Mestre guardada neste aparelho não confere com esta mesa. Gere um novo convite para voltar a conduzir; os convites antigos deixam de valer.";
const HOST_KEY_MISSING_NOTICE = "A chave do Mestre desta mesa não está neste aparelho. Gere um novo convite para voltar a conduzir; os convites antigos deixam de valer.";
const HOST_INVITE_NOTICE = "Convite ativo: as mudanças da mesa aparecem nas abas convidadas.";
const HOST_INVITE_REDE_NOTICE = "Convite ativo: cada jogador entra pelo link no próprio celular. A mesa liga pela internet.";
const HOST_UNSAVED_NOTICE = "Convite ativo, mas este aparelho não conseguiu guardar a chave do Mestre: se você recarregar a página, vai precisar gerar um novo convite.";
/** `gmRouteId` da campanha que nunca teve convite: não há chave do Mestre para faltar. */
const NEVER_INVITED_ROUTE = "local";
/** Espera pela trava: cobre a aba antiga ainda soltando a trava durante um recarregamento. */
const HOST_LOCK_WAIT_MS = 1500;

/** Escolhe o transporte do Mestre (rede com a preferência da mesa ou a flag, senão mesma origem) e devolve-o; `null` se nada serve ou o par já existe. */
async function chooseHostTransport(state, opts, { pair, tableId }) {
  const chosen = await chooseVttTransport({
    tableId, peerId: pair.routeId, keypair: pair, initiate: false, rede: Boolean(state.mesaRede), ...opts.network,
    onConnection: (conn) => { state.vttConnection = conn; (state._onSyncUpdate || opts.onSyncUpdate)?.(); },
  });
  if (chosen && state.syncPeer) chosen.transport.close?.();
  return chosen && !state.syncPeer ? chosen.transport : null;
}

/**
 * Pega a trava de anfitrião da mesa e a segura até o par fechar (ou a sessão sair da sala). Store injetado (testes,
 * uso embutido) não é compartilhado entre abas, então só trava se `opts.locks` vier; sem a API de travas, segue sem
 * trava. A trava que chega depois de a sessão sair da sala é solta na hora: não fica presa na campanha nova.
 * @returns {Promise<"held"|"elsewhere"|"left">} `"elsewhere"`: outra aba segura a trava além do prazo; `"left"`: a sala mudou.
 */
function acquireHostLock(state, room, opts) {
  if (state._hostLockRelease && state._hostLockTable === room.tableId) return Promise.resolve("held");
  const locks = opts.locks !== undefined ? opts.locks : opts.store ? null : globalThis.navigator?.locks;
  return new Promise((resolve) => {
    let late = false;
    const timer = setTimeout(() => { late = true; resolve("elsewhere"); }, opts.hostLockWaitMs ?? HOST_LOCK_WAIT_MS);
    withWebLock(`vox-vtt-host-${room.tableId}`, () => {
      clearTimeout(timer);
      if (late) return undefined; // chegou depois do prazo: solta na hora, esta aba já avisou que não é a anfitriã
      if (!stillInRoom(state, room)) { // a sessão trocou de campanha com o pedido pendente: solta na hora
        resolve("left");
        return undefined;
      }
      resolve("held");
      return new Promise((release) => { Object.assign(state, { _hostLockRelease: release, _hostLockTable: room.tableId }); });
    }, { locks }).catch(() => resolve("elsewhere"));
  });
}

/** O que fazer depois do pedido da trava: `null` segue; `"none"` quando a sala mudou; `"elsewhere"` quando outra aba é a anfitriã. */
function afterHostLock(state, room, got) {
  if (got === "left" || !stillInRoom(state, room)) return "none";
  return got === "held" ? null : markHostElsewhere(state);
}

function markHostElsewhere(state) {
  Object.assign(state, { hostElsewhere: true, campaignNotice: HOST_ELSEWHERE_NOTICE, noticeError: true });
  return "elsewhere";
}

/** Callbacks do par do Mestre: estado da mesa, contagem de jogadores e fila do Fairplay; fora da sala, não mexem na sessão. */
function hostSyncCallbacks(state, opts, room) {
  const notify = (camp) => (state._onSyncUpdate || opts.onSyncUpdate)?.(camp);
  const inRoom = (fn) => (...args) => (stillInRoom(state, room) ? fn(...args) : undefined);
  const callbacks = {
    onUpdate: (camp) => {
      hydrateStateFromCampaign(state, camp);
      notify(camp);
      state.fairplayDriver?.onUpdate(camp);
    },
    onPeerCountChange: (count) => {
      state.connectedPeersCount = count;
      notify();
    },
    onFairplayAccessChange: () => {
      state.tablePendingPeers = state.syncPeer?.getPendingTablePeers?.() || [];
      state.fairplayPendingPeers = state.syncPeer?.getPendingFairplayPeers() || [];
      state.fairplayNames = state.syncPeer?.getPeerNames?.() || {};
      notify();
    },
  };
  return Object.fromEntries(Object.entries(callbacks).map(([name, fn]) => [name, inRoom(fn)]));
}

/** Pares de sincronização abertos por esta aba como anfitriã: só eles avisam a saída e voltam com o Mestre. */
const HOST_PEERS = new WeakSet();

/** Difunde um aviso do anfitrião na sala; transporte sem difusão segue sem aviso (o jogador cai no reenvio do HELLO). */
function broadcastHostNotice(transport, kind, roomKey) {
  try { transport.send("*", { kind, roomKey }); } catch { /* transporte sem difusão */ }
}

/**
 * Liga `hide` ao `pagehide` da aba (fechar a aba, sair do app ou ir para o cache de voltar) e `back` ao `pageshow` da
 * página que volta desse cache (`persisted`): o par seguiu aberto, mas os jogadores já leram a saída. Devolve quem
 * desliga os dois; fora do navegador, nada.
 */
function onPageLifecycle(hide, back) {
  const target = globalThis;
  if (typeof target.addEventListener !== "function") return () => {};
  const show = (event) => { if (event?.persisted) back(); };
  target.addEventListener("pagehide", hide);
  target.addEventListener("pageshow", show);
  return () => {
    target.removeEventListener?.("pagehide", hide);
    target.removeEventListener?.("pageshow", show);
  };
}

/**
 * Fechar o par avisa os jogadores (`HOST_AWAY`: o Mestre saiu da mesa e o que eles fizerem fica guardado até ele
 * voltar), também quando a aba fecha (e `HOST_BACK` quando ela volta do cache de voltar), e solta a trava de anfitrião desta mesa (a que estava pega quando o par nasceu,
 * não a de outra campanha aberta depois); `HOST_BACK` chama de volta os jogadores que já estavam na mesa.
 */
function announceHost(state, transport, roomKey) {
  const peer = state.syncPeer;
  const close = peer.close;
  const release = state._hostLockRelease;
  const away = () => broadcastHostNotice(transport, "HOST_AWAY", roomKey);
  const offPageHide = onPageLifecycle(away, () => broadcastHostNotice(transport, "HOST_BACK", roomKey));
  peer.close = () => {
    offPageHide();
    away();
    release?.();
    if (state._hostLockRelease === release) Object.assign(state, { _hostLockRelease: null, _hostLockTable: "" });
    close();
  };
  HOST_PEERS.add(peer);
  broadcastHostNotice(transport, "HOST_BACK", roomKey);
}

/**
 * O Mestre saiu do subVersus (foi à Praça): fecha a sincronia com o aviso de saída (`HOST_AWAY`) e guarda a sala para
 * religá-la ao voltar ({@link resumeHostAfter}). Só a aba que abriu o par como anfitriã faz isso; a aba de jogador
 * segue na mesa como estava.
 * @param {object} state Estado da sessão.
 * @returns {boolean} `true` quando a sincronia do Mestre foi fechada.
 */
export function pauseHostSync(state) {
  if (!state || !HOST_PEERS.has(state.syncPeer)) return false;
  const tableId = state.campaignId;
  closeRoomLinks(state);
  Object.assign(state, { vttConnection: null, tablePendingPeers: [], fairplayPendingPeers: [], _hostAwayTable: tableId });
  return true;
}

/** O Mestre desta aba saiu do subVersus com esta campanha aberta e ainda tem a chave: volta a abrir a mesma sala. */
function hostAwayHere(state) {
  if (!state._hostAwayTable || state._hostAwayTable !== state.campaignId) return false;
  return !state.syncPeer && Boolean(state.vttKeypair) && state.joinMode !== "p2p_player";
}

/** Religa a sala que o Mestre deixou ao sair do subVersus, com a mesma chave e o mesmo convite: os jogadores voltam sozinhos. */
function reopenHostSync(state, opts) {
  const tableId = state._hostAwayTable;
  state._hostAwayTable = "";
  const store = opts.store || getDefaultVttStore();
  return openHostPeer(state, opts, { pair: state.vttKeypair, tableId, roomKey: state.roomKey, store });
}

/**
 * A rota da Mesa desta campanha na aba anfitriã que abriu o próprio convite (está na sala como convidada) sai da sala de
 * convidado, para a tela abrir a campanha do disco e retomar a sessão de anfitrião. Aba de jogador no mesmo perfil não
 * tem a marca (`_hostSeat`) e segue na sala dela, gravando só pelo par.
 * @param {object} state Estado da sessão.
 * @param {string} tableId Mesa da rota.
 * @returns {boolean} `true` quando a aba deixou a sala de convidado.
 */
export function leaveGuestSeatFor(state, tableId) {
  if (state.joinMode !== "p2p_player" || !tableId || state._hostSeat !== tableId) return false;
  leaveCampaignRoom(state);
  return true;
}

/**
 * Mesa aberta com a faixa 13+ ligada no aparelho fica de porta fechada antes de o par do Mestre existir: a admissão
 * manual é gravada no documento (`SAFETY_ADMISSION_SET`), então sobrevive ao F5 e vale também para campanha antiga ou
 * restaurada. Não depende da faixa de quem é o Mestre: o host não sabe a idade de quem entra.
 */
async function closeDoorForMinorsBand(state, opts, { pair, store, room }) {
  if (!(opts.minorsBand ?? minorsFlag())) return;
  const doc = await store.loadCampaign(room.tableId);
  if (!doc || doc.safety?.admission === "manual") return;
  // Op local do Mestre, como as que ele grava sem par ligado: não trafega (os jogadores recebem o estado pelo snapshot).
  const op = createVttOp({ type: "SAFETY_ADMISSION_SET", payload: { admission: "manual" }, actor: pair.routeId, lamport: (doc.lamport || 0) + 1 });
  const saved = await store.appendOp(room.tableId, op);
  if (stillInRoom(state, room)) hydrateStateFromCampaign(state, saved.campaign); // a porta fecha em A mesmo depois da troca; só a tela não volta para A
}

/** Quantos nomes o Mestre lembra; passou disso, esquece o mais antigo. */
const MAX_KNOWN_NAMES = 200;

/**
 * Transporte do Mestre que lembra o nome de cada pessoa. O aparelho de quem joga também manda `HELLO_SYNC` só para pedir
 * o estado de novo, sem nome, e o par trocaria o nome dela por vazio: ela sumiria da lista de silenciar e expulsar.
 */
function rememberingNames(transport, roomKey) {
  const names = new Map();
  const named = (msg) => {
    if (msg?.kind !== "HELLO_SYNC" || msg.roomKey !== roomKey || !msg.from) return msg;
    const name = sanitizeDisplayName(msg.name) || names.get(msg.from);
    if (!name) return msg;
    names.delete(msg.from);
    names.set(msg.from, name);
    if (names.size > MAX_KNOWN_NAMES) names.delete(names.keys().next().value);
    return { ...msg, name };
  };
  return {
    peerId: transport.peerId,
    send: (to, msg) => transport.send(to, msg),
    onMessage: (fn) => transport.onMessage((msg) => fn(named(msg))),
    close: () => transport.close?.(),
  };
}

async function openHostPeer(state, opts, { pair, tableId, roomKey, store }) {
  const room = roomToken(state, tableId);
  const stop = afterHostLock(state, room, await acquireHostLock(state, room, opts));
  if (stop) return stop;
  await closeDoorForMinorsBand(state, opts, { pair, store, room });
  const transport = await chooseHostTransport(state, opts, { pair, tableId });
  if (transport && !stillInRoom(state, room)) transport.close?.(); // a sessão saiu da sala enquanto o transporte nascia
  if (!transport || !stillInRoom(state, room)) return "none";
  state.syncPeer = createVttSyncPeer({ role: "gm", campaignId: tableId, keypair: pair, store, transport: rememberingNames(transport, roomKey), roomKey, ...hostSyncCallbacks(state, opts, room) });
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: pair.routeId, store, campaignId: tableId });
  announceHost(state, transport, roomKey);
  markHostTab(tableId);
  forgetGuestInvite(); // quem conduz uma mesa não volta à mesa do convite guardado na aba
  return "resumed";
}

/** Grava a sessão do anfitrião e diz se ficou gravada; a chave privada já nasce não extraível (`hostKeypairFor`) e a extraível não é gravada. */
async function saveHostSession(store, tableId, pair, roomKey) {
  if (pair.privateKey?.extractable !== false || typeof store.saveHostSession !== "function") return false;
  return store.saveHostSession(tableId, { routeId: pair.routeId, publicJwk: pair.publicJwk, publicKey: pair.publicKey, privateKey: pair.privateKey, roomKey });
}

/** A chave guardada é a da mesa? A pública tem de derivar o `routeId` e a privada tem de assinar o que ela verifica. */
async function keypairMatchesRoute(pair) {
  try {
    return await verifyVttOpSignature(await signVttOp({ opId: "host-key-check", type: "HOST_KEY_CHECK", payload: {}, lamport: 0, ts: 0 }, pair));
  } catch {
    return false;
  }
}

/**
 * Confere a sessão gravada contra o `gmRouteId` do documento aberto (lido antes de qualquer `await`).
 * @returns {Promise<string|null>} `""` quando a chave confere; o aviso do problema; `null` quando não há o que retomar
 *   (campanha sem Mestre gravado, ou que nunca teve convite).
 */
async function savedKeyNotice(saved, gmRouteId) {
  if (!gmRouteId || gmRouteId === NEVER_INVITED_ROUTE) return null;
  if (!saved?.privateKey || saved.routeId !== gmRouteId) return HOST_KEY_MISSING_NOTICE;
  return (await keypairMatchesRoute(saved)) ? "" : HOST_KEY_MISMATCH_NOTICE;
}

/** Sessão não retomada por causa da chave: a tela diz o motivo (`notice`) e o Mestre volta a conduzir com um convite novo. */
function markHostKeyProblem(state, notice) {
  Object.assign(state, { campaignNotice: notice, noticeError: true });
  return "none";
}

/** Há o que retomar: campanha aberta, sem par nem chave na sessão, que não é de jogador e ainda não foi tentada. */
function canResumeHost(state) {
  if (!state.campaignId || state.joinMode === "p2p_player") return false;
  return !state.syncPeer && !state.vttKeypair && state._hostResumeTried !== state.campaignId;
}

/**
 * Liga o par de sincronização do Mestre (e o condutor Fairplay, com a flag) à mesa recém-convidada e guarda a sessão
 * do anfitrião no aparelho, para o recarregamento retomá-la. Se a chave não pôde ser guardada, a mesa segue nesta aba e
 * `state.hostSessionUnsaved` fica `true` (ver {@link hostInviteNotice}).
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções (`onSyncUpdate`, `network`, `locks`, `hostLockWaitMs` e `minorsBand` para testes).
 * @param {{pair: object, tableId: string, roomKey: string, store: object}} ctx Par de chaves, mesa, chave da sala e store.
 * @returns {Promise<void>} Resolve com o par ligado (ou sem efeito se não há transporte, já existe par ou outra aba é a anfitriã).
 */
export async function wireHostSyncPeer(state, opts, ctx) {
  const room = roomToken(state, ctx.tableId);
  saveMesaRedeConvite(ctx.tableId, Boolean(state.mesaRede));
  const saved = await saveHostSession(ctx.store, ctx.tableId, ctx.pair, ctx.roomKey);
  if (!stillInRoom(state, room)) return; // trocou de campanha enquanto gravava: nem o aviso nem o par vão para a outra
  state.hostSessionUnsaved = !saved;
  await openHostPeer(state, opts, ctx);
}

/**
 * Campanha com o Mestre na rota nova. O que estava em nome da rota antiga dele (fichas e tokens) passa junto: sem isso, a
 * rota que ficou para trás pareceria a de alguém que joga.
 */
function withGmRoute(doc, gmRouteId) {
  const old = doc.gmRouteId;
  if (!old || old === NEVER_INVITED_ROUTE) return { ...doc, gmRouteId };
  const mapValues = (map, fn) => Object.fromEntries(Object.entries(map || {}).map(([k, v]) => [k, fn(v)]));
  const token = (t) => (t.ownerRouteId === old ? { ...t, ownerRouteId: gmRouteId } : t);
  return {
    ...doc,
    gmRouteId,
    sheetsById: mapValues(doc.sheetsById, (s) => (s?.owner_pubkey_p256 === old ? { ...s, owner_pubkey_p256: gmRouteId } : s)),
    scenesById: mapValues(doc.scenesById, (sc) => ({ ...sc, tokens: (sc.tokens || []).map(token) })),
  };
}

/**
 * Garante a campanha do convite gravada com `gmRouteId` apontando para o par do Mestre (ou cria uma a partir da sessão,
 * quando não há campanha aberta). Confere a sala depois de cada `await`: se a sessão trocou de campanha, desiste sem
 * regravar a campanha aberta agora e sem hidratar a anterior por cima dela.
 * @param {object} state Estado da sessão.
 * @param {object} pair Par de chaves do Mestre.
 * @param {object} store Store da mesa.
 * @param {{epoch: number, tableId: string}} room Marca da sala em que o convite foi pedido.
 * @returns {Promise<string>} Mesa do convite; `""` quando a sessão saiu da sala.
 */
export async function persistCampaignForHost(state, pair, store, room) {
  const cur = room.tableId ? await store.loadCampaign(room.tableId) : null;
  if (!stillInRoom(state, room)) return "";
  if (cur?.gmRouteId === pair.routeId) return room.tableId;
  const saved = await store.saveCampaign(withGmRoute(cur || buildCampaignFromSession(state), pair.routeId));
  if (!stillInRoom(state, room)) return "";
  hydrateStateFromCampaign(state, saved);
  return saved.id;
}

/**
 * Retoma a sessão do anfitrião da campanha aberta: devolve à sessão o par de chaves, a `roomKey`, a preferência de rede
 * da mesa e o convite gravados e religa o par do Mestre, sem clique. Só vale quando a chave gravada é a que o documento
 * aponta em `gmRouteId` e assina por ele; chave que não confere, ou que não está no aparelho, não é retomada e a tela avisa.
 * Quem retoma começa na Visão Mestre, salvo preferência gravada (a "Prévia Jogador" escolhida segue valendo).
 * @param {object} state Estado da sessão, com a campanha já aberta.
 * @param {object} [opts={}] Opções (`store`, `onSyncUpdate`, `network`, `locks`, `hostLockWaitMs`).
 * @param {object} [store] Store já resolvido por quem chama (não altera a regra da trava de `opts.store`).
 * @returns {Promise<"resumed"|"elsewhere"|"none">} `"elsewhere"`: outra aba é a anfitriã; `"none"`: nada a retomar.
 */
export async function resumeHostSession(state, opts = {}, store = opts.store || getDefaultVttStore()) {
  if (!canResumeHost(state)) return "none";
  const room = roomToken(state);
  const { tableId } = room;
  const gmRouteId = state.campaignDoc?.gmRouteId;
  state._hostResumeTried = tableId;
  const saved = typeof store.loadHostSession === "function" ? await store.loadHostSession(tableId) : null;
  const notice = await savedKeyNotice(saved, gmRouteId);
  if (notice === null || !stillInRoom(state, room)) return "none"; // trocou de campanha no meio: nem aviso nem chave vão para a outra
  if (notice) return markHostKeyProblem(state, notice);
  const stop = afterHostLock(state, room, await acquireHostLock(state, room, opts));
  if (stop) return stop;
  const { roomKey, ...pair } = saved;
  const rede = readMesaRedeConvite(tableId);
  Object.assign(state, { vttKeypair: pair, roomKey, mesaRede: rede, inviteHref: buildRoomInviteHref({ tableId, gmRouteId: pair.routeId, roomKey, rede }) });
  if (!hasStoredViewerRole()) state.viewerRole = "gm";
  await openHostPeer(state, opts, { pair, tableId, roomKey, store });
  return stillInRoom(state, room) ? "resumed" : "none";
}

/**
 * Par de chaves do Mestre para o convite: o já carregado, o retomado do aparelho, ou um novo na primeira vez.
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções de {@link resumeHostSession}.
 * @param {object} store Store da mesa.
 * @returns {Promise<object>} Par de chaves (`privateKey`, `publicJwk`, `routeId`).
 * @throws {Error} Quando outra aba deste aparelho já é a anfitriã: gerar outro par mataria os convites dela.
 */
export async function hostKeypairFor(state, opts, store) {
  if (!state.vttKeypair) await resumeHostSession(state, opts, store);
  if (state.hostElsewhere) throw new Error(HOST_ELSEWHERE_NOTICE);
  return state.vttKeypair || generateVttKeypair({ extractable: false });
}

/**
 * Encadeia a retomada do anfitrião depois da abertura da campanha (ou sozinha, se a campanha já está aberta). O Mestre
 * que volta ao subVersus com a mesma campanha religa a sala que fechou ao sair ({@link pauseHostSync}).
 * @param {Promise<unknown>|null|undefined} work Abertura em andamento, se houver.
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções da tela (`store`, `onSyncUpdate`).
 * @returns {Promise<unknown>|null} Tarefa a esperar antes de redesenhar, ou `null` quando não há nada a fazer.
 */
export function resumeHostAfter(work, state, opts) {
  if (work) return work.then((res) => resumeHostSession(state, opts).then(() => res));
  if (hostAwayHere(state)) return reopenHostSync(state, opts);
  return canResumeHost(state) ? resumeHostSession(state, opts) : null;
}

/**
 * Aviso do convite recém-gerado: diz também quando a chave do Mestre não pôde ser guardada neste aparelho, e se a mesa
 * é para jogadores em outros celulares.
 * @param {object} state Estado da sessão, depois de {@link wireHostSyncPeer}.
 * @returns {string} Texto para `state.campaignNotice`.
 */
export function hostInviteNotice(state) {
  if (state.hostSessionUnsaved) return HOST_UNSAVED_NOTICE;
  return state.mesaRede ? HOST_INVITE_REDE_NOTICE : HOST_INVITE_NOTICE;
}
