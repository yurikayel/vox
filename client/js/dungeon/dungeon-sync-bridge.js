/**
 * @file Ponte unificada de projeção de estado e despacho de operações (`VttOp`) para a Mesa Soberana:
 * sincroniza P2P (`syncPeer.dispatchOp`), persiste em `VttStore` ou reduz em memória preservando `sheet`, `scene`, `initiative`, `calendar` e `notes`.
 *
 * Também guarda a sala da campanha aberta: {@link leaveCampaignRoom} fecha o par, o condutor Fairplay e a trava de
 * anfitrião antes de abrir, criar, restaurar ou excluir outra campanha e avança `state._roomEpoch`. O que estava em
 * andamento na sala deixada guarda um {@link roomToken} e confere {@link stillInRoom} depois de cada `await`; quem só
 * recebe o store (a rolagem pela mesa) recebe um {@link roomBoundStore}, que recusa ler ou gravar fora da sala.
 * @module dungeon/dungeon-sync-bridge
 */
import { formatInWorldDate } from "./vtt-calendar.js";
import { listInventoryItems, totalCarriedWeight } from "./vtt-inventory.js";
import { reduceCampaign } from "./vtt-reducer.js";
import { isSheetOwner, ownSheetIdFor } from "./vtt-sheet-auth.js";
import { createDefaultScene } from "./vtt-scene-schema.js";
import { createCampaign, createVttOp, ensureSheetMeta, sanitizeVttId } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { assertTableWrite, ALWAYS_ALLOWED_OPS } from "./table-age-gate.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";
import { forgetGuestInvite } from "./vtt-sync-codec.js";

/** Chave do `localStorage` com as preferências da Mesa neste aparelho. */
export const DUNGEON_PREFS_KEY = "vox-dungeon-prefs-v1";

/**
 * Lê só o que já está gravado no aparelho, sem completar com padrões (gravar um campo não grava os outros).
 * @returns {object} Objeto gravado; vazio se não há nada ou se o JSON está corrompido.
 */
export function readStoredDungeonPrefs() {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(DUNGEON_PREFS_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Papel de quem abre a própria campanha: Mestre, salvo a Prévia Jogador que a pessoa escolheu e está gravada.
 * @returns {"gm"|"player"} Papel na tela.
 */
export function ownViewerRole() {
  return readStoredDungeonPrefs().viewerRole === "player" ? "player" : "gm";
}

/**
 * Id de uma campanha nova: o nome e um trecho aleatório, para duas mesas nunca nascerem com o mesmo id.
 * @param {string} name Nome da campanha.
 * @returns {string} Id novo.
 */
export function newCampaignId(name) {
  return `${sanitizeVttId(name, "camp").slice(0, 39)}-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Projeta um `VoxCRDTCharacterSheet` para o formato esperado pela UI da Mesa/Grimório.
 * @param {object} rawSheet Ficha CRDT bruta.
 * @param {Array<string>} [fallbackInventory] Inventário legado de fallback.
 * @returns {object} Ficha enriquecida para renderização.
 */
export function buildUiSheetProjection(rawSheet, fallbackInventory) {
  const sheet = ensureSheetMeta(rawSheet);
  const attrs = sheet.attributes_lww || {};
  const ab = attrs.abilities || {};
  const invItems = listInventoryItems(sheet.inventory_orset);
  const inventoryLabels = invItems.length
    ? invItems.map((it) => `${it.label}${it.qty > 1 ? ` ×${it.qty}` : ""}${it.equipped ? " (E)" : ""}`)
    : Array.isArray(sheet.inventory) ? sheet.inventory : fallbackInventory || [];
  return {
    ...sheet,
    char_id: sheet.character_id,
    name: attrs.name || "Aventureiro",
    role_title: attrs.class_name || "Aventureiro",
    attributes: { vitalidade: ab.con ?? 12, astucia: ab.dex ?? 12, sabedoria: ab.wis ?? 12 },
    inventory: inventoryLabels,
    inventoryItems: invItems,
    carryWeight: totalCarriedWeight(sheet.inventory_orset),
  };
}

function pickRecord(map, preferredId) {
  if (!map || typeof map !== "object") return null;
  return map[preferredId] || Object.values(map)[0] || null;
}

/** O d20 à vista na bandeja segue a última rolagem pública; a "Só para o Mestre" (`gm`, `blind`) não aparece ali. */
function syncLastD20(state) {
  const lastRoll = state.rolls[state.rolls.length - 1];
  if (lastRoll?.visibility === "gm" || lastRoll?.visibility === "blind") return;
  const keptD20 = lastRoll?.rolls?.find((d) => d.kept && d.sides === 20);
  if (keptD20 && Number.isFinite(Number(keptD20.value))) state.lastRoll = { dieSides: 20, value: Number(keptD20.value), committed: false };
}

/** Se esta sessão grava na ficha: na mesa de outra pessoa, só na própria; na campanha do aparelho, em todas. */
function canOpenSheet(state, campaign, sheetId) {
  if (!campaign.sheetsById?.[sheetId]) return false;
  return state.joinMode !== "p2p_player" || isSheetOwner(campaign, sheetId, state.vttKeypair?.routeId || state.localActor);
}

/**
 * Id da ficha desta tela, de onde saem todas as gravações: a que a pessoa abriu (`state.openSheetId`, do endereço ou
 * recém-criada). Sem ela, o jogador remoto vê a própria (a ativa é decisão do Mestre) e os demais, a ativa.
 */
function viewerSheetId(state, campaign) {
  if (canOpenSheet(state, campaign, state.openSheetId)) return state.openSheetId;
  if (state.joinMode !== "p2p_player") return campaign.activeSheetId;
  return ownSheetIdFor(campaign, state.vttKeypair?.routeId || state.localActor) || campaign.activeSheetId;
}

/** Guarda o rascunho do Editar da ficha que sai da tela e traz o da que entra. */
function swapSheetDraft(state, sheetId) {
  state.sheetDrafts ||= new Map();
  if (state.sheetEditDraft?.sheetId) state.sheetDrafts.set(state.sheetEditDraft.sheetId, state.sheetEditDraft);
  state.sheetEditDraft = state.sheetDrafts.get(sheetId) || null;
  state.sheetDrafts.delete(sheetId);
}

/**
 * Põe uma ficha na tela. Ao trocar de ficha, sai o que era da anterior: avisos do Editar, link, "importar por cima", erro
 * da ação, assistente de nível e a lista de itens. O texto digitado de cada ficha (`sheetEditDraft`) volta quando ela volta.
 */
function showSheet(state, record) {
  const same = state.sheet?.character_id === record.character_id;
  if (!same) Object.assign(state, { sheetEditIssues: [], voxcharLink: null, voxcharOver: null, actionFormIssue: null, levelUpOpen: false });
  if (!same) swapSheetDraft(state, record.character_id);
  state.sheet = buildUiSheetProjection(record, same ? state.sheet.inventory : undefined);
}

/** Id da ficha de exemplo: toda campanha nova tem uma, então ele não diz de qual campanha é. */
export const STARTER_SHEET_ID = "lyra";

/**
 * Como esta página foi aberta. Duplicar a aba dá `back_forward`; seguir um link, `navigate`.
 * @returns {string} `reload`, `navigate`, `back_forward`, `prerender`, ou vazio quando o navegador não diz.
 */
export function pageEntryType() {
  return globalThis.performance?.getEntriesByType?.("navigation")?.[0]?.type || "";
}

/** Chave do `sessionStorage` com a campanha que esta aba conduz com a sala aberta. */
const HOST_TAB_KEY = "vox.mesa.sala-aberta";

/**
 * Marca (ou, sem id, esquece) a campanha cuja sala do Mestre está aberta nesta aba. A sessão do anfitrião gravada no
 * aparelho não serve para isto: ela fica guardada para sempre, também nas campanhas antigas.
 * @param {string} [campaignId] Campanha conduzida; vazio quando a aba deixa a sala.
 * @returns {void}
 */
export function markHostTab(campaignId = "") {
  try {
    if (campaignId) globalThis.sessionStorage.setItem(HOST_TAB_KEY, campaignId);
    else globalThis.sessionStorage.removeItem(HOST_TAB_KEY);
  } catch { /* sem memória da aba: recarregar segue pelo endereço */ }
}

/**
 * Campanha com a sala aberta nesta aba, para o recarregar voltar a ela. Na aba duplicada a marca é cópia da outra, e
 * num link aberto o endereço é um pedido novo: nos dois casos ela não vale.
 * @param {object[]} [campaigns] Campanhas da conta neste aparelho; a marca de outra conta não vale.
 * @returns {string} Id da campanha, ou vazio.
 */
export function hostTabCampaign(campaigns = []) {
  let id = "";
  if (["navigate", "back_forward"].includes(pageEntryType())) return "";
  try { id = globalThis.sessionStorage.getItem(HOST_TAB_KEY) || ""; } catch { /* sem memória da aba */ }
  return campaigns.some((c) => c.id === id) ? id : "";
}

/**
 * Abre a ficha que o endereço pede. Antes de a campanha chegar, só guarda o pedido. Se a ficha não está na campanha do
 * aparelho, avisa e mantém outra; na mesa de outra pessoa não avisa, para não revelar o que existe lá.
 * @param {object} state Estado da sessão.
 * @param {string} sheetId Id vindo do endereço.
 * @returns {void}
 */
export function openSheetAt(state, sheetId) {
  state.openSheetId = sheetId;
  const doc = state.campaignDoc;
  if (!doc) return;
  const record = pickRecord(doc.sheetsById, viewerSheetId(state, doc));
  if (record && record.character_id !== state.sheet?.character_id) showSheet(state, record);
  if (doc.sheetsById?.[sheetId] || state.joinMode === "p2p_player") return;
  state.openSheetId = "";
  state.campaignNotice = `Essa ficha não está nesta campanha. A tela mostra a de ${state.sheet?.name || "outra pessoa"}.`;
}

/** A campanha que tem a ficha do endereço, se `first` pode ceder a vez; senão, `first`. */
async function findOpenSheet(state, store, first) {
  const id = state.openSheetId;
  if (!first || !id || id === STARTER_SHEET_ID || first.sheetsById?.[id] || first.id === hostTabCampaign(state.campaigns)) return first;
  for (const row of state.campaigns || []) {
    const doc = row.id === first.id ? null : await store.loadCampaign(row.id).catch(() => null);
    if (doc?.sheetsById?.[id]) return doc;
  }
  return first;
}

/**
 * Campanha a abrir ao recarregar: a primeira escolha, ou a que tem a ficha do endereço quando a primeira não a tem. A
 * que está com a sala do Mestre aberta nesta aba não cede: há jogadores esperando nela. Abrir outra apaga a marca da sala.
 * @param {object} state Estado da sessão (`openSheetId`, `campaigns`).
 * @param {object} store `VttStore`.
 * @param {object|null} first Campanha que abriria sem olhar a ficha.
 * @param {boolean} [routed=false] A rota pediu a mesa pelo id: é ela, qualquer que seja a ficha.
 * @returns {Promise<object|null>} Campanha a abrir.
 */
export async function campaignOfOpenSheet(state, store, first, routed = false) {
  const doc = routed ? first : await findOpenSheet(state, store, first);
  if (doc?.id !== hostTabCampaign(state.campaigns)) markHostTab();
  return doc;
}

/** Ainda lendo a campanha, com um endereço que não é o da ficha que a sessão tem agora. */
function isOpeningSheet(state) {
  if (!state.openSheetId || state.openSheetId === state.sheet?.character_id) return false;
  return !state.campaignDoc && !state.persistenceReady && !state.persistenceUnavailable && !state.rollError && !state.noticeError;
}

/**
 * O que a tela da ficha mostra: a ficha inteira (`"full"`), o resumo da ficha de outra pessoa da mesa (`"foreign"`, sem
 * botão que grave) ou a espera da campanha (`"opening"`).
 * @param {object} state Estado da sessão.
 * @returns {{kind: "full"|"foreign"|"opening", sheetId: string}} Tipo de tela e a ficha dela.
 */
export function sheetPageOf(state) {
  const doc = state.campaignDoc;
  const shown = String(state.sheet?.character_id || "");
  if (isOpeningSheet(state)) return { kind: "opening", sheetId: state.openSheetId };
  if (!doc || state.joinMode !== "p2p_player") return { kind: "full", sheetId: shown };
  const sheetId = doc.sheetsById?.[state.openSheetId] ? state.openSheetId : shown;
  return { kind: doc.sheetsById?.[sheetId] && !canOpenSheet(state, doc, sheetId) ? "foreign" : "full", sheetId };
}

/**
 * O formulário de nota do Mestre (rascunho, edição, erro e confirmação de apagar) pertence à campanha aberta: ao trocar
 * de campanha ele volta vazio, para o texto de uma não aparecer nem ser gravado em outra (as notas importadas repetem ids).
 * A ficha escolhida também é da campanha; na primeira campanha da sessão ela fica, porque veio do endereço.
 */
function resetOnCampaignSwitch(state, campaign) {
  if (state.campaignId === campaign.id) return;
  if (state.campaignId) state.openSheetId = "";
  state.noteEditId = "";
  state.noteDraft = null;
  state.noteFormError = "";
  state.notePendingDeleteId = "";
  state.notePendingEditId = "";
}

/**
 * Hidrata o estado de sessão da UI a partir de um `CampaignDoc` completo sem sobrescrever blocos demo W-DRF. Trocar de
 * campanha descarta o formulário de nota da anterior; a mesma campanha redesenhada (uma jogada que chega) o mantém.
 * @param {object} state Estado de sessão do `#/dungeon`.
 * @param {object} campaign Documento `CampaignDoc` carregado ou reduzido.
 * @returns {object} Estado atualizado.
 */
export function hydrateStateFromCampaign(state, campaign) {
  resetOnCampaignSwitch(state, campaign);
  state.campaignId = campaign.id;
  state.campaignDoc = campaign;
  state.tableId = campaign.id;
  state.tableName = campaign.name;
  const activeSheet = pickRecord(campaign.sheetsById, viewerSheetId(state, campaign));
  if (activeSheet) showSheet(state, activeSheet);
  const activeScene = pickRecord(campaign.scenesById, campaign.activeSceneId);
  if (activeScene) state.scene = activeScene;
  if (campaign.initiative) state.initiative = campaign.initiative;
  if (campaign.calendar) state.worldCalendar = campaign.calendar;
  state.worldDateLabel = formatInWorldDate(campaign.calendar);
  if (Array.isArray(campaign.chronicle) && campaign.chronicle.length) state.chronicle = [...campaign.chronicle];
  state.rolls = [...(campaign.rolls || [])];
  state.fairplay = campaign.fairplay;
  state.notes = Object.values(campaign.notesById || {});
  syncLastD20(state);
  return state;
}

/**
 * Constrói um `CampaignDoc` a partir do estado efêmero da sessão quando ainda não há campanha salva. A campanha que nasce
 * aqui ganha id próprio: o id padrão da sessão (`vila-nova`) é igual em todos os aparelhos.
 * @param {object} state Estado da sessão.
 * @returns {object} Documento `CampaignDoc` completo (incluindo cena, iniciativa, calendário e notas).
 */
export function buildCampaignFromSession(state) {
  if (state.campaignDoc) return state.campaignDoc;
  const sheet = ensureSheetMeta(state.sheet || {});
  const scene = state.scene?.floors?.length ? state.scene : createDefaultScene(state.localActor || "local");
  const notesById = Object.fromEntries((state.notes || []).filter((n) => n?.id).map((n) => [n.id, n]));
  return createCampaign({
    id: state.campaignId || newCampaignId(state.tableName || "Mesa Local"),
    name: state.tableName || "Mesa Local",
    gmRouteId: state.vttKeypair?.routeId || "local",
    activeSheetId: sheet.character_id,
    sheetsById: { [sheet.character_id]: sheet },
    activeSceneId: scene.sceneId,
    scenesById: { [scene.sceneId]: scene },
    initiative: createInitiativeState(state.initiative),
    calendar: state.worldCalendar,
    notesById,
    chronicle: state.chronicle || [],
    rolls: state.rolls || [],
    fairplay: state.fairplay,
  });
}

function hydrateEphemeralReduction(state, reduced) {
  const activeSheet = pickRecord(reduced.sheetsById, reduced.activeSheetId);
  if (activeSheet) showSheet(state, activeSheet);
  const activeScene = pickRecord(reduced.scenesById, reduced.activeSceneId);
  if (activeScene) state.scene = activeScene;
  if (reduced.initiative) state.initiative = reduced.initiative;
  if (reduced.calendar) {
    state.worldCalendar = reduced.calendar;
    state.worldDateLabel = formatInWorldDate(reduced.calendar);
  }
  state.chronicle = [...(reduced.chronicle || [])];
  state.rolls = [...(reduced.rolls || [])];
  state.fairplay = reduced.fairplay;
  state.notes = Object.values(reduced.notesById || {});
  syncLastD20(state);
  return reduced;
}

/** Despacha pelo par; a resposta só volta para a tela se a sessão segue na mesma campanha e no mesmo par. */
async function dispatchViaSyncPeer(state, type, payload) {
  const { syncPeer: peer, campaignId } = state;
  const actor = state.vttKeypair?.routeId || state.localActor || "local";
  const res = await peer.dispatchOp({ type, payload, actor });
  const sameRoom = state.syncPeer === peer && state.campaignId === campaignId; // trocou de campanha no meio: a tela é da outra
  if (sameRoom && state.joinMode !== "p2p_player" && res?.id) hydrateStateFromCampaign(state, res);
  return res;
}

/** Store preso a uma sala (rolagem pela mesa, ver `roomBoundStore`): fora dela, a op não vai para a campanha aberta agora. */
function assertStoreRoom(store) {
  if (typeof store?.assertRoom === "function") store.assertRoom();
}

const OP_REFUSED_NOTICE = "Esta ação não foi aplicada: a mesa não reconheceu este aparelho como o Mestre. Gere um novo convite para retomar o controle.";

/**
 * Erro de op recusada pelo documento da campanha (autor sem permissão, mesa pausada ou fase errada).
 * A op tem `opId` novo, então `duplicate: true` do store nunca é repetição: é recusa, e não pode virar sucesso.
 * @returns {Error} Erro com `code: "op_recusada"`.
 */
function refusedOpError() {
  return Object.assign(new Error(OP_REFUSED_NOTICE), { code: "op_recusada" });
}

/**
 * Despacha uma operação `VttOp` pelo caminho adequado: par P2P ativo (`syncPeer`), `VttStore` local ou redutor em memória.
 * Garante propagação integral de `sheet`, `scene`, `initiative`, `calendar`, `notes`, `chronicle` e `rolls`.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} type Tipo da operação (`ROLL_RECORDED`, `TOKEN_MOVE`, `INVENTORY_MUTATE`, etc.).
 * @param {object} payload Carga da operação.
 * @param {{ store?: object, refreshCampaignsList?: boolean }} [opts={}] Opções de store.
 * @returns {Promise<object>} Documento `CampaignDoc` atualizado ou operação enviada ao GM.
 * @throws {Error} `code: "op_recusada"` quando o documento salvo recusa a op; nada é gravado e a tela mostra o erro.
 * @throws {Error} `code: "sala_deixada"` quando `opts.store` é preso a uma sala que a sessão já deixou; nada é gravado.
 */
export async function dispatchCampaignOp(state, type, payload, opts = {}) {
  if (!ALWAYS_ALLOWED_OPS.has(type)) assertTableWrite(opts.ageGate);
  assertStoreRoom(opts.store);
  const before = state.openSheetId;
  const created = type === "SHEET_UPSERT" && payload?.setActive ? payload.sheet?.character_id : "";
  if (created) state.openSheetId = created; // a ficha recém-criada é a que abre, mesmo com outra no endereço
  try {
    return await sendCampaignOp(state, type, payload, opts);
  } catch (err) {
    if (created && state.openSheetId === created) state.openSheetId = before;
    throw err;
  }
}

/** Envia a op já conferida pelo caminho da sessão: par, armazém ou memória. */
async function sendCampaignOp(state, type, payload, opts) {
  if (state.syncPeer && typeof state.syncPeer.dispatchOp === "function") {
    return dispatchViaSyncPeer(state, type, payload);
  }
  const store = opts.store || getDefaultVttStore();
  const op = createVttOp({
    type,
    payload,
    actor: state.vttKeypair?.routeId || state.localActor || "local",
    lamport: (state.campaignDoc?.lamport || 0) + 1,
  });
  const campaignId = state.campaignId;
  if (campaignId) {
    const res = await store.appendOp(campaignId, op);
    if (res.duplicate) throw refusedOpError();
    if (state.campaignId === campaignId) hydrateStateFromCampaign(state, res.campaign); // a op fica na campanha dela; a tela não volta para ela
    if (opts.refreshCampaignsList) state.campaigns = await store.listCampaigns();
    return res.campaign;
  }
  const reduced = reduceCampaign(buildCampaignFromSession(state), op);
  return hydrateEphemeralReduction(state, reduced);
}

/**
 * Campos da sessão que pertencem à sala aberta e não seguem para outra campanha.
 * @returns {object} Valores de sessão sem sala.
 */
function roomlessFields() {
  return {
    syncPeer: null,
    fairplayDriver: null,
    vttKeypair: null,
    roomKey: "",
    inviteHref: "",
    vttConnection: null,
    connectedPeersCount: 0,
    tablePendingPeers: [],
    fairplayPendingPeers: [],
    fairplayPending: {}, // rolagens pela mesa abertas na sala deixada: não aparecem como "rolando com a mesa…" na outra
    fairplayNames: {},
    hostElsewhere: false,
    hostSessionUnsaved: false,
    joinMode: undefined,
    viewerRole: ownViewerRole(), // o papel de jogador é da mesa visitada: não segue para a campanha própria
    syncStatus: undefined,
    tableAccess: undefined,
    _hostResumeTried: "", // voltar a uma campanha deixada tenta de novo retomar a sessão do anfitrião dela
    _hostAwayTable: "", // o Mestre que saiu do subVersus volta a esta sala; outra campanha aberta não volta a ela
    _hostSeat: "", // a aba anfitriã que abriu o próprio convite: só ela volta a ser Mestre pela rota da Mesa
    _heldOps: null, // fila de ações do jogador: fica gravada na sessão da aba e volta quando ele reabre o convite
    heldOpsCount: 0,
    sheetEditIssues: [], // o que ficou digitado na ficha é desta campanha: não aparece na ficha da outra
    sheetEditDraft: null,
    sheetDrafts: null,
  };
}

/**
 * Fecha o que a sala aberta segura agora (par, condutor Fairplay, trava de anfitrião e a nova tentativa de entrega da
 * fila do jogador) e avança `state._roomEpoch`, sem esquecer a sala: a campanha, a chave e o convite ficam. É a parte
 * comum de sair da campanha ({@link leaveCampaignRoom}) e de o Mestre sair do subVersus (ver `pauseHostSync` em
 * `vtt-host-wire.js`), que religa a mesma sala ao voltar.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} O mesmo estado, sem par nem trava.
 */
export function closeRoomLinks(state) {
  state._roomEpoch = (state._roomEpoch || 0) + 1; // antes de fechar: o que estava em andamento já se vê fora da sala
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  state._hostLockRelease?.(); // trava pega sem par ligado (sem transporte) não é solta pelo `close` do par
  state._heldOps?.stopRetry?.(); // a nova tentativa de entrega do jogador não sobrevive à sala
  return Object.assign(state, { _hostLockRelease: null, _hostLockTable: "", syncPeer: null, fairplayDriver: null, connectedPeersCount: 0 });
}

/**
 * Callbacks de um par que só valem enquanto `isCurrent()`: a mensagem que chegou antes de o par fechar termina de ser
 * conferida depois, e não pode pôr a ligação nova ao vivo nem trazer a mesa deixada por cima da campanha aberta.
 * @param {() => boolean} isCurrent Diz se o par ainda é o da sessão.
 * @param {Record<string, Function>} callbacks Callbacks do par.
 * @returns {Record<string, Function>} Os mesmos callbacks, mudos depois que o par deixa a sessão.
 */
export function onlyWhile(isCurrent, callbacks) {
  return Object.fromEntries(Object.entries(callbacks).map(([name, fn]) => [name, (...args) => (isCurrent() ? fn(...args) : undefined)]));
}

/**
 * Fecha a sala da campanha aberta (par, condutor Fairplay e trava de anfitrião) e limpa os campos dela na sessão.
 * A sessão gravada do anfitrião (chave e sala no aparelho) fica: reabrir a campanha retoma a mesma sala. O convite
 * guardado de quem estava como jogador sai: a aba deixou a mesa alheia.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} O mesmo estado, sem sala.
 */
export function leaveCampaignRoom(state) {
  forgetGuestInvite();
  markHostTab();
  return Object.assign(closeRoomLinks(state), roomlessFields());
}

/**
 * Marca da sala aberta agora: a campanha e a quantidade de saídas até aqui.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} [tableId] Mesa que quem chama pretende usar (padrão: a campanha aberta).
 * @returns {{epoch: number, tableId: string}} Marca a conferir com {@link stillInRoom}.
 */
export function roomToken(state, tableId = state.campaignId) {
  return { epoch: state._roomEpoch || 0, tableId };
}

/**
 * A sessão segue na sala da marca? Falso depois de qualquer saída ou com outra campanha aberta.
 * @param {object} state Estado da sessão dungeon.
 * @param {{epoch: number, tableId: string}} token Marca de {@link roomToken}.
 * @returns {boolean} `true` quando ainda é a mesma sala.
 */
export function stillInRoom(state, token) {
  return (state._roomEpoch || 0) === token.epoch && state.campaignId === token.tableId;
}

/**
 * Sai da sala aberta só quando a campanha pedida é outra: reabrir a mesma campanha não derruba a sala dela. O jogador
 * convidado sai sempre: a campanha do disco é aberta como própria, nunca dentro da sala do Mestre.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} nextCampaignId Campanha que vai ser aberta.
 * @returns {object} O mesmo estado.
 */
export function leaveRoomUnlessSame(state, nextCampaignId) {
  const same = state.campaignId === nextCampaignId && state.joinMode !== "p2p_player";
  return same ? state : leaveCampaignRoom(state);
}

const ROOM_LEFT_NOTICE = "A campanha mudou antes de a rolagem pela mesa terminar. Role de novo nesta campanha.";

/**
 * Store preso à sala aberta agora: `loadCampaign` confere a sala antes e depois de ler, e `assertRoom` (conferido por
 * `dispatchCampaignOp`) recusa a op depois de a sessão sair da sala. Os outros métodos são os do store original.
 * @param {object} store Store da mesa.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} Store com `assertRoom`; fora da sala, lança erro com `code: "sala_deixada"`.
 */
export function roomBoundStore(store, state) {
  const room = roomToken(state);
  const assertRoom = () => {
    if (!stillInRoom(state, room)) throw Object.assign(new Error(ROOM_LEFT_NOTICE), { code: "sala_deixada" });
  };
  const loadCampaign = async (id) => {
    assertRoom();
    const doc = await store.loadCampaign(id);
    assertRoom();
    return doc;
  };
  return Object.assign(Object.create(store), { assertRoom, loadCampaign });
}

/**
 * Converte a recusa de {@link roomBoundStore} no resultado de uma rolagem que não aconteceu; outros erros seguem.
 * @param {Error} err Erro da rolagem.
 * @returns {{ok: false, error: string, roomLeft: true}} Rolagem desistida, sem nada gravado.
 * @throws {Error} O próprio `err` quando não é de sala deixada.
 */
export function roomLeftAsResult(err) {
  if (err?.code !== "sala_deixada") throw err;
  return { ok: false, error: err.message, roomLeft: true };
}

/** Rotas que respondem pela ficha: o dono declarado e os donos dos tokens ligados a ela. */
function sheetOwnerRoutes(doc, sheetId) {
  const tokens = Object.values(doc.scenesById || {}).flatMap((scene) => scene?.tokens || []);
  const tokenOwners = tokens.filter((t) => t?.sheetId === sheetId).map((t) => t.ownerRouteId);
  return [doc.sheetsById?.[sheetId]?.owner_pubkey_p256, ...tokenOwners];
}

/**
 * Identidade de quem joga com a ficha: o primeiro dono, declarado ou por token, que não é o Mestre.
 * @param {object} state Estado da sessão.
 * @param {string} sheetId Id da ficha.
 * @returns {string} `routeId` da pessoa, ou vazio quando a ficha é do Mestre ou não tem dono.
 */
export function playerRouteOf(state, sheetId) {
  const doc = state.campaignDoc;
  if (!doc || !sheetId) return "";
  const gmId = String(doc.gmRouteId || state.gmRouteId || "");
  return sheetOwnerRoutes(doc, sheetId).find((id) => id && id !== "local" && id !== gmId) || "";
}
