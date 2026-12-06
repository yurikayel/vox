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
import { buildRoomInviteHref, generateVttKeypair } from "./vtt-sync-codec.js";
import { chooseVttTransport } from "./vtt-rede-escolha.js";
import { wireFairplayDriver } from "./vtt-fairplay-wire.js";

const HOST_ELSEWHERE_NOTICE = "Esta mesa já está aberta como Mestre em outra aba deste aparelho. Use aquela aba, ou feche-a e recarregue esta.";
/** Espera pela trava: cobre a aba antiga ainda soltando a trava durante um recarregamento. */
const HOST_LOCK_WAIT_MS = 1500;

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
function acquireHostLock(state, tableId, opts) {
  if (state._hostLockRelease) return Promise.resolve(true);
  const locks = opts.locks !== undefined ? opts.locks : opts.store ? null : globalThis.navigator?.locks;
  return new Promise((resolve) => {
    let late = false;
    const timer = setTimeout(() => { late = true; resolve(false); }, opts.hostLockWaitMs ?? HOST_LOCK_WAIT_MS);
    withWebLock(`vox-vtt-host-${tableId}`, () => {
      clearTimeout(timer);
      if (late) return undefined; // chegou depois do prazo: solta na hora, esta aba já avisou que não é a anfitriã
      resolve(true);
      return new Promise((release) => { state._hostLockRelease = release; });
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

/** Fechar o par solta a trava de anfitrião; `HOST_BACK` chama de volta os jogadores que já estavam na mesa. */
function announceHost(state, transport, roomKey) {
  const peer = state.syncPeer;
  const close = peer.close;
  peer.close = () => { state._hostLockRelease?.(); state._hostLockRelease = null; close(); };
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

async function openHostPeer(state, opts, { pair, tableId, roomKey, store }) {
  if (!(await acquireHostLock(state, tableId, opts))) return markHostElsewhere(state);
  await closeDoorForMinorsBand(state, opts, { pair, tableId, store });
  const transport = await chooseHostTransport(state, opts, { pair, tableId });
  if (!transport) return "none";
  state.syncPeer = createVttSyncPeer({ role: "gm", campaignId: tableId, keypair: pair, store, transport, roomKey, ...hostSyncCallbacks(state, opts) });
  wireFairplayDriver(state, { peer: state.syncPeer, peerId: pair.routeId, store, campaignId: tableId });
  announceHost(state, transport, roomKey);
  return "resumed";
}

/** Grava a sessão do anfitrião com a chave privada reimportada como não extraível (par já retomado não regrava). */
async function saveHostSession(store, tableId, pair, roomKey) {
  if (!pair.privateKey?.extractable || typeof store.saveHostSession !== "function") return;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const privateKey = await crypto.subtle.importKey("jwk", jwk, pair.privateKey.algorithm, false, ["sign"]);
  await store.saveHostSession(tableId, { routeId: pair.routeId, publicJwk: pair.publicJwk, publicKey: pair.publicKey, privateKey, roomKey });
}

/** Há o que retomar: campanha aberta, sem par nem chave na sessão, que não é de jogador e ainda não foi tentada. */
function canResumeHost(state) {
  if (!state.campaignId || state.joinMode === "p2p_player") return false;
  return !state.syncPeer && !state.vttKeypair && state._hostResumeTried !== state.campaignId;
}

/**
 * Liga o par de sincronização do Mestre (e o condutor Fairplay, com a flag) à mesa recém-convidada e guarda a sessão
 * do anfitrião no aparelho, para o recarregamento retomá-la.
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções (`onSyncUpdate`, `network`, `locks`, `hostLockWaitMs` e `minorsBand` para testes).
 * @param {{pair: object, tableId: string, roomKey: string, store: object}} ctx Par de chaves, mesa, chave da sala e store.
 * @returns {Promise<void>} Resolve com o par ligado (ou sem efeito se não há transporte, já existe par ou outra aba é a anfitriã).
 */
export async function wireHostSyncPeer(state, opts, ctx) {
  await saveHostSession(ctx.store, ctx.tableId, ctx.pair, ctx.roomKey);
  await openHostPeer(state, opts, ctx);
}

/**
 * Retoma a sessão do anfitrião da campanha aberta: devolve à sessão o par de chaves, a `roomKey` e o convite gravados
 * e religa o par do Mestre, sem clique. Só vale quando a chave gravada é a que o documento aponta em `gmRouteId`.
 * Quem retoma começa na Visão Mestre, salvo preferência gravada (a "Prévia Jogador" escolhida segue valendo).
 * @param {object} state Estado da sessão, com a campanha já aberta.
 * @param {object} [opts={}] Opções (`store`, `onSyncUpdate`, `network`, `locks`, `hostLockWaitMs`).
 * @param {object} [store] Store já resolvido por quem chama (não altera a regra da trava de `opts.store`).
 * @returns {Promise<"resumed"|"elsewhere"|"none">} `"elsewhere"`: outra aba é a anfitriã; `"none"`: nada a retomar.
 */
export async function resumeHostSession(state, opts = {}, store = opts.store || getDefaultVttStore()) {
  if (!canResumeHost(state)) return "none";
  const tableId = state.campaignId;
  state._hostResumeTried = tableId;
  const saved = typeof store.loadHostSession === "function" ? await store.loadHostSession(tableId) : null;
  if (!saved?.privateKey || saved.routeId !== state.campaignDoc?.gmRouteId) return "none";
  if (!(await acquireHostLock(state, tableId, opts))) return markHostElsewhere(state);
  const { roomKey, ...pair } = saved;
  Object.assign(state, { vttKeypair: pair, roomKey, inviteHref: buildRoomInviteHref({ tableId, gmRouteId: pair.routeId, roomKey }) });
  if (!hasStoredViewerRole()) state.viewerRole = "gm";
  await openHostPeer(state, opts, { pair, tableId, roomKey, store });
  return "resumed";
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
  return state.vttKeypair || generateVttKeypair();
}

/**
 * Encadeia a retomada do anfitrião depois da abertura da campanha (ou sozinha, se a campanha já está aberta).
 * @param {Promise<unknown>|null|undefined} work Abertura em andamento, se houver.
 * @param {object} state Estado da sessão.
 * @param {object} opts Opções da tela (`store`, `onSyncUpdate`).
 * @returns {Promise<unknown>|null} Tarefa a esperar antes de redesenhar, ou `null` quando não há nada a fazer.
 */
export function resumeHostAfter(work, state, opts) {
  if (work) return work.then((res) => resumeHostSession(state, opts).then(() => res));
  return canResumeHost(state) ? resumeHostSession(state, opts) : null;
}
