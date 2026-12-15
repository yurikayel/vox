/**
 * @file Liga o par de sincronização do Mestre ao transporte escolhido (rede com a flag de laboratório, senão
 * `BroadcastChannel`); tirado de `dungeon-scene-actions.js` para o arquivo legado não crescer (SUB-08, fatia 2c).
 *
 * Também guarda e retoma a **sessão do anfitrião**: o par de chaves da mesa e a `roomKey` ficam na linha de meta da
 * campanha (`VttStore.saveHostSession`), fora do documento exportado. Sem isso, recarregar a página deixava o disco
 * apontando `gmRouteId` para uma chave que só existia na memória da aba: o Mestre perdia a autoridade e os convites
 * emitidos morriam. Uma trava entre abas (`vox-vtt-host-<mesa>`) garante um anfitrião por mesa e perfil.
 * @module dungeon/vtt-host-wire
 * @see docs/specs/mesa-rede-v0.md (seção "Sessão do anfitrião")
 */
import { minorsFlag } from "../age-gate.js";
import { withWebLock } from "../shared/lead-tab.js";
import { hasStoredViewerRole, hydrateStateFromCampaign } from "./dungeon-persistence.js";
import { createVttOp } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { createVttSyncPeer } from "./vtt-sync.js";
import { buildRoomInviteHref, generateVttKeypair, signVttOp, verifyVttOpSignature } from "./vtt-sync-codec.js";
import { chooseVttTransport } from "./vtt-rede-escolha.js";
import { wireFairplayDriver } from "./vtt-fairplay-wire.js";

const HOST_ELSEWHERE_NOTICE = "Esta mesa já está aberta como Mestre em outra aba deste aparelho. Use aquela aba, ou feche-a e recarregue esta.";
const HOST_KEY_MISMATCH_NOTICE = "A chave do Mestre guardada neste aparelho não confere com esta mesa. Gere um novo convite para voltar a conduzir; os convites antigos deixam de valer.";
const HOST_KEY_MISSING_NOTICE = "A chave do Mestre desta mesa não está neste aparelho. Gere um novo convite para voltar a conduzir; os convites antigos deixam de valer.";
const HOST_INVITE_NOTICE = "Convite P2P ativo: a mesa sincroniza alterações com abas convidadas.";
const HOST_UNSAVED_NOTICE = "Convite P2P ativo, mas este aparelho não conseguiu guardar a chave do Mestre: se você recarregar a página, vai precisar gerar um novo convite.";
/** Espera pela trava: cobre a aba antiga ainda soltando a trava durante um recarregamento. */
const HOST_LOCK_WAIT_MS = 1500;

/**
 * Época da sincronia da sessão: `leaveDungeonArea` a avança quando a pessoa sai do subVersus. Abertura de par que
 * começou numa época e assenta em outra desiste (ver {@link openHostPeer} e `attachVttPlayerJoin`).
 * @param {{_syncEpoch?: number}} state Estado da sessão.
 * @returns {number} Época atual.
 */
export function syncEpochOf(state) {
  return state._syncEpoch ?? 0;
}

/**
 * Solta a trava de anfitrião da mesa. Com `epoch`, só solta se a trava é da abertura daquela época: uma abertura
 * abandonada não tira a trava de outra mais nova que já a adotou.
 * @param {object} state Estado da sessão.
 * @param {number} [epoch] Época da abertura que solta.
 * @returns {void}
 */
export function releaseHostLock(state, epoch) {
  if (epoch !== undefined && state._hostLockEpoch !== epoch) return;
  state._hostLockRelease?.();
  state._hostLockRelease = null;
}

/** Escolhe o transporte do Mestre (rede com a flag, senão mesma origem) e devolve-o; `null` se nada serve ou o par já existe. */
async function chooseHostTransport(state, opts, { pair, tableId }) {
  const chosen = await chooseVttTransport({
    tableId, peerId: pair.routeId, keypair: pair, initiate: false, ...opts.network,
    onConnection: (conn) => { state.vttConnection = conn; (state._onSyncUpdate || opts.onSyncUpdate)?.(); },
  });
  if (chosen && state.syncPeer) chosen.transport.close?.();
  return chosen && !state.syncPeer ? chosen.transport : null;
}

/**
 * Pega a trava de anfitrião da mesa e a segura até o par fechar. Store injetado (testes, uso embutido) não é
 * compartilhado entre abas, então só trava se `opts.locks` vier; sem a API de travas, segue sem trava.
 * @returns {Promise<boolean>} `false` quando outra aba segura a trava além do prazo.
 */
function acquireHostLock(state, tableId, opts, epoch = syncEpochOf(state)) {
  if (state._hostLockRelease) {
    // A abertura desta época adota a trava já pega; a época da trava não regride, para uma abertura mais velha que
    // chega depois não a soltar com o par da mais nova vivo.
    state._hostLockEpoch = Math.max(state._hostLockEpoch ?? 0, epoch);
    return Promise.resolve(true);
  }
  const locks = opts.locks !== undefined ? opts.locks : opts.store ? null : globalThis.navigator?.locks;
  return new Promise((resolve) => {
    let late = false;
    const timer = setTimeout(() => { late = true; resolve(false); }, opts.hostLockWaitMs ?? HOST_LOCK_WAIT_MS);
    withWebLock(`vox-vtt-host-${tableId}`, () => {
      clearTimeout(timer);
      if (late) return undefined; // chegou depois do prazo: solta na hora, esta aba já avisou que não é a anfitriã
      resolve(true);
      return new Promise((release) => { Object.assign(state, { _hostLockRelease: release, _hostLockEpoch: epoch }); });
    }, { locks }).catch(() => resolve(false));
  });
}

function markHostElsewhere(state) {
  Object.assign(state, { hostElsewhere: true, campaignNotice: HOST_ELSEWHERE_NOTICE, noticeError: true });
  return "elsewhere";
}

/** Callbacks do par do Mestre: estado da mesa, contagem de jogadores e fila do Fairplay. */
function hostSyncCallbacks(state, opts) {
  const notify = (camp) => (state._onSyncUpdate || opts.onSyncUpdate)?.(camp);
  return {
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
}

/**
 * Fechar o par solta a trava de anfitrião; `HOST_BACK` chama de volta os jogadores que já estavam na mesa. A despedida
 * (`farewell`, chamada por `leaveDungeonArea` antes de fechar) manda `HOST_AWAY`: o jogador vê o Mestre ausente e guarda
 * as ações até a volta, em vez de mandá-las a um par que ninguém escuta.
 */
function announceHost(state, transport, roomKey) {
  const peer = state.syncPeer;
  const close = peer.close;
  peer.close = () => { state._hostLockRelease?.(); state._hostLockRelease = null; close(); };
  peer.farewell = () => transport.send("*", { kind: "HOST_AWAY", roomKey });
  try { transport.send("*", { kind: "HOST_BACK", roomKey }); } catch { /* transporte sem difusão: o jogador reenvia o HELLO sozinho */ }
}

/**
 * Mesa aberta com a faixa 13+ ligada no aparelho fica de porta fechada antes de o par do Mestre existir: a admissão
 * manual é gravada no documento (`SAFETY_ADMISSION_SET`), então sobrevive ao F5 e vale também para campanha antiga ou
 * restaurada. Não depende da faixa de quem é o Mestre: o host não sabe a idade de quem entra.
 */
async function closeDoorForMinorsBand(state, opts, { pair, tableId, store }) {
  if (!(opts.minorsBand ?? minorsFlag())) return;
  const doc = await store.loadCampaign(tableId);
  if (!doc || doc.safety?.admission === "manual") return;
  // Op local do Mestre, como as que ele grava sem par ligado: não trafega (os jogadores recebem o estado pelo snapshot).
  const op = createVttOp({ type: "SAFETY_ADMISSION_SET", payload: { admission: "manual" }, actor: pair.routeId, lamport: (doc.lamport || 0) + 1 });
  hydrateStateFromCampaign(state, (await store.appendOp(tableId, op)).campaign);
}

/**
 * A pessoa saiu do subVersus enquanto o par abria: fecha o transporte recém-escolhido. Se uma abertura mais nova já
 * ligou o par, a trava é dela e nada mais muda. Se a pessoa já voltou e a Mesa da mesma mesa está montada
 * (`_onSyncUpdate`), abre de novo na época atual: a volta pode ter achado a sessão ainda sem sala e não religou nada.
 * Senão solta a trava (se é desta abertura) e deixa a mesa pausada, para a volta religar (`resumeDungeonSync`).
 */
function abandonHostOpen(state, opts, ctx, { epoch, transport }) {
  transport?.close?.();
  if (state.syncPeer) return "none";
  if (state._onSyncUpdate && state.campaignId === ctx.tableId) return openHostPeer(state, { ...opts, syncEpoch: undefined }, ctx);
  releaseHostLock(state, epoch);
  state.syncPausedTable = ctx.tableId;
  return "none";
}

/**
 * Assento de sincronia que a sessão tenta segurar: a mesa do par, o papel e a chave e a sala com que ele abre. A saída do
 * subVersus pausa esta mesa (não a campanha que está na tela) e a volta religa com esta chave e esta sala.
 */
function hostSeat({ pair, tableId, roomKey }) {
  return { tableId, role: "gm", pair, roomKey, gmRouteId: pair.routeId };
}

async function openHostPeer(state, opts, ctx) {
  const { pair, tableId, roomKey, store } = ctx;
  const epoch = opts.syncEpoch ?? syncEpochOf(state);
  state.syncSeat = hostSeat(ctx);
  if (!(await acquireHostLock(state, tableId, opts, epoch))) return markHostElsewhere(state);
  await closeDoorForMinorsBand(state, opts, { pair, tableId, store });
  const transport = await chooseHostTransport(state, opts, { pair, tableId });
  if (syncEpochOf(state) !== epoch) return abandonHostOpen(state, opts, ctx, { epoch, transport });
  if (!transport) return "none";
  state.syncPeer = createVttSyncPeer({ role: "gm", campaignId: tableId, keypair: pair, store, transport, roomKey, ...hostSyncCallbacks(state, opts) });
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: pair.routeId, store, campaignId: tableId });
  announceHost(state, transport, roomKey);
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
 * @param {object} opts Opções (`onSyncUpdate`, `network`, `locks`, `hostLockWaitMs` e `minorsBand` para testes; `syncEpoch`, a época de quem pediu).
 * @param {{pair: object, tableId: string, roomKey: string, store: object}} ctx Par de chaves, mesa, chave da sala e store.
 * @returns {Promise<void>} Resolve com o par ligado (ou sem efeito se não há transporte, já existe par ou outra aba é a anfitriã).
 */
export async function wireHostSyncPeer(state, opts, ctx) {
  const syncOpts = { ...opts, syncEpoch: opts.syncEpoch ?? syncEpochOf(state) };
  state.hostSessionUnsaved = !(await saveHostSession(ctx.store, ctx.tableId, ctx.pair, ctx.roomKey));
  await openHostPeer(state, syncOpts, ctx);
}

/**
 * Retoma a sessão do anfitrião da campanha aberta: devolve à sessão o par de chaves, a `roomKey` e o convite gravados
 * e religa o par do Mestre, sem clique. Só vale quando a chave gravada é a que o documento aponta em `gmRouteId` e
 * assina por ele; chave que não confere, ou que não está no aparelho, não é retomada e a tela avisa.
 * Quem retoma começa na Visão Mestre, salvo preferência gravada (a "Prévia Jogador" escolhida segue valendo).
 * @param {object} state Estado da sessão, com a campanha já aberta.
 * @param {object} [opts={}] Opções (`store`, `onSyncUpdate`, `network`, `locks`, `hostLockWaitMs`; `syncEpoch`, a época de quem montou a tela).
 * @param {object} [store] Store já resolvido por quem chama (não altera a regra da trava de `opts.store`).
 * @returns {Promise<"resumed"|"elsewhere"|"none">} `"elsewhere"`: outra aba é a anfitriã; `"none"`: nada a retomar.
 */
export async function resumeHostSession(state, opts = {}, store = opts.store || getDefaultVttStore()) {
  if (!canResumeHost(state)) return "none";
  const syncOpts = { ...opts, syncEpoch: opts.syncEpoch ?? syncEpochOf(state) };
  const tableId = state.campaignId;
  state._hostResumeTried = tableId;
  const saved = typeof store.loadHostSession === "function" ? await store.loadHostSession(tableId) : null;
  const gmRouteId = state.campaignDoc?.gmRouteId;
  if (!saved?.privateKey || saved.routeId !== gmRouteId) return gmRouteId ? markHostKeyProblem(state, HOST_KEY_MISSING_NOTICE) : "none";
  if (!(await keypairMatchesRoute(saved))) return markHostKeyProblem(state, HOST_KEY_MISMATCH_NOTICE);
  if (!(await acquireHostLock(state, tableId, opts, syncOpts.syncEpoch))) return markHostElsewhere(state);
  const { roomKey, ...pair } = saved;
  Object.assign(state, { vttKeypair: pair, roomKey, inviteHref: buildRoomInviteHref({ tableId, gmRouteId: pair.routeId, roomKey }) });
  if (!hasStoredViewerRole()) state.viewerRole = "gm";
  await openHostPeer(state, syncOpts, { pair, tableId, roomKey, store });
  return "resumed";
}

/**
 * Religa o par do Mestre com a chave e a sala do par que fechou quando a pessoa saiu do subVersus (o assento pausado),
 * sem gerar convite: os jogadores recebem o `HOST_BACK` e se reapresentam. A chave e a sala voltam para a sessão.
 * @param {object} state Estado da sessão, com a campanha do assento aberta.
 * @param {object} [opts={}] Opções da tela (`store`, `onSyncUpdate`, `network`, `locks`, `hostLockWaitMs`).
 * @param {{tableId?: string, pair?: object, roomKey?: string}|null} [seat=null] Assento pausado (`state.syncSeat`).
 * @returns {Promise<"resumed"|"elsewhere"|"none">} `"elsewhere"`: outra aba pegou a mesa; `"none"`: nada a religar.
 */
export async function reopenHostSyncPeer(state, opts = {}, seat = null) {
  if (!seat?.pair || !seat.roomKey || !seat.tableId || seat.tableId !== state.campaignId) return "none";
  const { pair, tableId, roomKey } = seat;
  Object.assign(state, { vttKeypair: pair, roomKey, inviteHref: buildRoomInviteHref({ tableId, gmRouteId: pair.routeId, roomKey }) });
  return openHostPeer(state, opts, { pair, tableId, roomKey, store: opts.store || getDefaultVttStore() });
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
 * Encadeia a retomada do anfitrião depois da abertura da campanha (ou sozinha, se a campanha já está aberta).
 * @param {Promise<unknown>|null|undefined} work Abertura em andamento, se houver.
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções da tela (`store`, `onSyncUpdate`). A época da sincronia é a do momento da chamada: se a pessoa
 * sair do subVersus antes de a retomada assentar, o par não liga.
 * @returns {Promise<unknown>|null} Tarefa a esperar antes de redesenhar, ou `null` quando não há nada a fazer.
 */
export function resumeHostAfter(work, state, opts) {
  const syncOpts = { ...opts, syncEpoch: opts.syncEpoch ?? syncEpochOf(state) }; // a época de quem montou a tela
  if (work) return work.then((res) => resumeHostSession(state, syncOpts).then(() => res));
  return canResumeHost(state) ? resumeHostSession(state, syncOpts) : null;
}

/**
 * Aviso do convite recém-gerado: diz também quando a chave do Mestre não pôde ser guardada neste aparelho.
 * @param {object} state Estado da sessão, depois de {@link wireHostSyncPeer}.
 * @returns {string} Texto para `state.campaignNotice`.
 */
export function hostInviteNotice(state) {
  return state.hostSessionUnsaved ? HOST_UNSAVED_NOTICE : HOST_INVITE_NOTICE;
}
