/**
 * @file Restauração de backup `.voxrpg`: grava o pacote no `VttStore` sem apagar uma versão local mais nova
 * sem confirmação, e guarda o pacote pendente para o botão de confirmar.
 * @module dungeon/dungeon-restore
 */
import { clearNoticeLive } from "./notice-live.js";
import { fileNotice } from "./dungeon-form-values.js";
import { createDungeonSessionState, trackNoticePending } from "./dungeon-state.js";
import { dropSheetDraft } from "./dungeon-persistence-sheet-system.js";
import { dispatchCampaignOp, hydrateStateFromCampaign, leaveRoomUnlessSame, pageEntryType, playerRouteOf, sheetPageOf, STARTER_SHEET_ID } from "./dungeon-sync-bridge.js";
import { currentVttAccount, getDefaultVttStore } from "./vtt-store.js";
import { forgetTabPlayerKey, guestInviteFor } from "./vtt-sync-codec.js";

/**
 * Há onde ler campanhas: store injetado ou IndexedDB no navegador.
 * @param {object} [store] `VttStore` injetado.
 * @returns {boolean} `true` quando dá para ler o disco.
 */
export function canReadCampaigns(store) {
  return Boolean(store || typeof globalThis.indexedDB?.open === "function");
}

async function readStoreSummary(state, store) {
  state.campaigns = await store.listCampaigns();
  state.unclaimedCampaigns = (await store.listUnclaimedCampaigns?.()) || [];
  state.storageUsage = await store.estimateUsage();
}

/**
 * Lista as campanhas do aparelho para quem está numa mesa por convite, sem abrir nenhuma: o Acampamento dele mostra o
 * que o disco tem. Falha de leitura vira aviso e não impede a entrada na mesa.
 * @param {object} state Estado da sessão.
 * @param {object} [store] `VttStore` (o padrão do aparelho se omitido).
 * @returns {Promise<void>} Conclui com a lista no estado (nada muda sem onde ler campanhas).
 */
export async function listCampaignsForGuest(state, store) {
  if (!canReadCampaigns(store)) return;
  try {
    await readStoreSummary(state, store || getDefaultVttStore());
  } catch {
    Object.assign(state, { campaignNotice: "Não foi possível ler as campanhas deste aparelho." });
    state.noticeError = true;
  }
}

/**
 * Atualiza a lista de campanhas, a de campanhas antigas sem conta (só leitura: listar não reivindica), o medidor de
 * disco e o selo de persistência do estado. Abrir ou excluir uma campanha passa por aqui e descarta a restauração
 * pendente (o pacote aberto não fica em claro na memória).
 * @param {object} state Estado da sessão.
 * @param {object} store `VttStore`.
 * @returns {Promise<void>} Conclui com o estado atualizado.
 */
export async function refreshStoreSummary(state, store) {
  dropPendingRestore(state);
  await readStoreSummary(state, store);
  state.persistenceReady = true;
  state.accountRouteId = currentVttAccount();
}

/**
 * Convite guardado na aba que a rota aberta refaz: só o da conta ativa, e nunca por cima de uma campanha própria aberta.
 * @param {object} state Estado da sessão.
 * @param {{tableId?: string}} route Rota aberta.
 * @returns {string} Convite (`#/dungeon/entrar/...`) ou texto vazio.
 */
export function storedInviteFor(state, route) {
  if (state.campaignId && state.joinMode !== "p2p_player") return "";
  return guestInviteFor(route, currentVttAccount());
}

const INVITE_HELD_NOTICE = {
  entrada: "Para entrar na mesa, conclua primeiro a sua entrada: nome e confirmação de idade. Ao terminar, a mesa conecta sozinha.",
  nome: "Para entrar na mesa, escolha primeiro o seu nome. Ao salvar, a mesa conecta sozinha.",
  idade: "Esta conta não pode entrar numa mesa pela faixa de idade. Nada foi conectado.",
};

/**
 * Convite que espera a entrada completa: grava o aviso (o que falta, ou que a faixa de idade não deixa a conta entrar) e
 * redesenha. Com a entrada completa (`why` vazio) tira o aviso de espera e deixa o convite conectar.
 * @param {object} state Estado da sessão.
 * @param {""|"entrada"|"nome"|"idade"|undefined} why Motivo da espera (`entryHold`).
 * @param {() => void} redraw Redesenho da tela.
 * @param {() => void} [askName] Abre o pedido do nome quando é ele que falta.
 * @returns {boolean} `true` se o convite ficou em espera (nada conecta); `false` se pode conectar.
 */
export function holdInvite(state, why, redraw, askName) {
  if (!why) return releaseInviteNotice(state);
  state.campaignNotice = INVITE_HELD_NOTICE[why];
  state.noticeError = why === "idade";
  if (why === "nome") askName?.();
  redraw();
  return true;
}

/**
 * Tira da tela o aviso de espera quando ele já não vale (entrada completa, ou nenhum convite pendente). Só mexe no
 * texto da espera: qualquer outro aviso da mesa fica.
 * @param {object} state Estado da sessão.
 * @returns {false} Sempre `false`: não há entrada pelo convite a tratar.
 */
export function releaseInviteNotice(state) {
  if (Object.values(INVITE_HELD_NOTICE).includes(state.campaignNotice)) {
    state.campaignNotice = "";
    state.noticeError = false;
  }
  return false;
}

/**
 * Decide se a rota deve conectar pelo convite de mesa, ficar em espera pela entrada completa ou seguir como tela local.
 * @param {object} state Estado da sessão.
 * @param {{joinP2p?: boolean, tableId?: string, entryHold?: () => string, askName?: () => void}} viewOpts Opções da tela.
 * @param {() => void} redraw Redesenho da tela.
 * @returns {{connect: boolean, handled: boolean, hash: string}} Decisão e hash do convite quando `connect` é `true`.
 */
export function resolveInviteJoin(state, viewOpts, redraw) {
  const hash = viewOpts.joinP2p ? (typeof location !== "undefined" ? location.hash : "") : storedInviteFor(state, viewOpts);
  if (!hash && !viewOpts.joinP2p) return { connect: false, handled: releaseInviteNotice(state), hash: "" };
  if (holdInvite(state, viewOpts.entryHold?.(), redraw, viewOpts.askName)) return { connect: false, handled: true, hash: "" };
  return { connect: true, handled: true, hash };
}

/**
 * Fecha a tentativa de entrada: espera a lista de campanhas do aparelho e, na falha, guarda o motivo. No convite guardado
 * que falhou, marca o aparelho como lido, para a tela não ficar em "Carregando…"; quem criou ou abriu uma campanha no
 * meio da entrada fica nela, sem erro.
 * @param {object} state Estado da sessão.
 * @param {{ok: boolean, error?: string}} res Resultado de `attachVttPlayerJoin`.
 * @param {{joinP2p?: boolean, store?: object}} route Opções da tela.
 * @param {{listed: Promise<void>, failureText: (code: string) => string}} ctx Leitura das campanhas em andamento e o texto de cada falha.
 * @returns {Promise<{ok: boolean, error?: string}>} O mesmo resultado.
 */
export async function settleGuestJoin(state, res, route, { listed, failureText }) {
  await listed;
  if (res.ok || res.error === "sala_deixada") return res;
  state.rollError = failureText(res.error);
  if (!route.joinP2p && !state.persistenceReady && canReadCampaigns(route.store)) await refreshStoreSummary(state, route.store || getDefaultVttStore());
  return res;
}

/**
 * Diz se a rota pediu uma mesa de verdade: o id padrão da rota sem id (`vila-nova`) não é pedido de mesa nenhuma.
 * @param {string} [tableId] Id de mesa vindo da rota.
 * @returns {boolean} `true` quando há um id próprio.
 */
export function isExplicitTable(tableId) {
  return Boolean(tableId) && tableId !== "vila-nova";
}

/**
 * Compara a mesa pedida pela rota com a campanha aberta, depois da leitura do disco. Sem isto, um id que não existe
 * mostrava a campanha mais recente (ou a já aberta) como se fosse a pedida.
 * @param {object} state Estado da sessão.
 * @param {string} [routeTableId] Id de mesa vindo da rota.
 * @returns {"ok"|"opening"|"missing"} `"opening"`: existe no aparelho e está sendo aberta; `"missing"`: não existe aqui.
 */
export function tableRouteStatus(state, routeTableId) {
  if (state.joinMode === "p2p_player" || !state.persistenceReady || !isExplicitTable(routeTableId)) return "ok";
  if (routeTableId === state.campaignId) return "ok";
  return state.campaigns?.some((c) => c.id === routeTableId) ? "opening" : "missing";
}

/** Marca de que esta versão, em que o endereço decide a ficha, já rodou: na aba (`sessionStorage`) e no aparelho (`localStorage`). */
const SHEET_ADDRESS_KEY = "vox.mesa.endereco-da-ficha";

/** Lê a marca; sem armazenamento, vale como já marcada, para o endereço seguir valendo. */
function hasMark(storage) {
  try { return storage().getItem(SHEET_ADDRESS_KEY) === "1"; } catch { return true; }
}

function setMark(storage) {
  try { storage().setItem(SHEET_ADDRESS_KEY, "1"); } catch { /* sem armazenamento, a marca já vale como posta */ }
}

/** Troca o endereço da ficha na barra, sem criar passo no histórico. */
function showSheetAddress(hash) {
  const { location: loc, history: hist } = globalThis;
  if (!loc?.hash?.startsWith?.("#/dungeon/ficha")) return;
  hist?.replaceState?.(hist.state, "", `${loc.pathname || ""}${loc.search || ""}${hash}`);
}

/**
 * Tira o id `lyra` do endereço que a v7.181 deixou na barra: ela mantinha ali a ficha de exemplo enquanto mostrava, e
 * gravava, a ativa. É herdado quando esta versão ainda não rodou na aba e a página não veio de um link, ou quando ainda
 * não rodou no aparelho; aí vale a ficha ativa guardada. Fora disso, o endereço é um pedido da Lyra. A barra muda antes de
 * a marca ser gravada: recarregar no meio não deixa o endereço antigo valendo como pedido.
 * @param {{charId?: string}} opts Opções da tela a montar; `charId` fica vazio quando o endereço é herdado.
 * @param {object} state Estado da sessão: só a primeira tela da página pode ter endereço herdado.
 * @returns {void}
 */
export function dropInheritedAddress(opts, state) {
  if (state._sheetAddressSeen) return;
  state._sheetAddressSeen = true;
  const stores = [() => globalThis.sessionStorage, () => globalThis.localStorage];
  const [inTab, inDevice] = stores.map(hasMark);
  const inherited = !inTab && (!inDevice || pageEntryType() !== "navigate");
  if (inherited && opts.charId === STARTER_SHEET_ID) {
    opts.charId = "";
    showSheetAddress("#/dungeon/ficha");
  }
  stores.forEach(setMark);
}

/**
 * Barra de endereço igual à ficha na tela (ficha recém-criada, ou a do endereço que não existe): recarregar abre a mesma.
 * @param {{screen?: string, charId?: string}} opts Opções da tela montada; `charId` passa a ser o da ficha mostrada.
 * @param {object} state Estado da sessão.
 * @returns {void}
 */
export function followSheetAddress(opts, state) {
  const { kind, sheetId } = sheetPageOf(state);
  if (opts.screen !== "ficha" || kind !== "full" || !state.campaignDoc || sheetId === opts.charId) return;
  opts.charId = sheetId;
  showSheetAddress(`#/dungeon/ficha/${encodeURIComponent(sheetId)}`);
}

/**
 * Sem onde ler campanhas (navegador sem IndexedDB), a tela para de dizer "carregando": marca uma vez e redesenha.
 * @param {object} state Estado da sessão.
 * @param {() => void} redraw Redesenho da tela.
 * @returns {void}
 */
export function markPersistenceUnavailable(state, redraw) {
  if (state.persistenceUnavailable) return;
  state.persistenceUnavailable = true;
  redraw();
}

/** JSON com chaves ordenadas, para comparar dois estados sem depender da ordem de inserção nem dos carimbos de hora. */
function stableJson(value) {
  const { createdAt: _c, updatedAt: _u, ...content } = value;
  return JSON.stringify(content, (_k, v) => (v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]]))
    : v));
}

/**
 * Diz se restaurar a cópia do arquivo perderia algo desta campanha no aparelho: lamport local maior, ops ainda não
 * consolidadas (o restaurar apaga o log) ou estado diferente com o mesmo lamport.
 * @param {object} store `VttStore`.
 * @param {{ id: string, lamport?: number }} campaign Campanha do pacote.
 * @returns {Promise<{ local: object, reason: "mais_nova"|"ops_pendentes"|"estado_diferente" }|null>} O conflito, ou `null` quando restaurar não perde nada.
 */
export async function restoreConflict(store, campaign) {
  const local = await store.loadCampaign(campaign.id);
  if (!local) return null;
  if (local.lamport > campaign.lamport) return { local, reason: "mais_nova" };
  if (typeof store.countPendingOps === "function" && (await store.countPendingOps(campaign.id)) > 0) return { local, reason: "ops_pendentes" };
  if (local.lamport === campaign.lamport && stableJson(local) !== stableJson(campaign)) return { local, reason: "estado_diferente" };
  return null;
}

const REFUSE_NOTICE = {
  mais_nova: (name) => `Este aparelho já tem "${name}" mais recente que a cópia do arquivo. Nada foi trocado; confirme para substituir pela cópia do arquivo.`,
  ops_pendentes: (name) => `"${name}" tem alterações locais ainda não consolidadas que a cópia do arquivo apagaria. Nada foi trocado; confirme para substituir pela cópia do arquivo.`,
  estado_diferente: (name) => `Este aparelho já tem "${name}" com conteúdo diferente da cópia do arquivo. Nada foi trocado; confirme para substituir pela cópia do arquivo.`,
};

/** Recusa a troca: guarda o pacote com o `lamport` local visto agora (para reconferir no confirmar) e avisa. */
function refuseRestore(state, { unpacked, label }, { local, reason }) {
  const asked = REFUSE_NOTICE[reason](local.name);
  state.pendingRestore = { unpacked, label, seenLamport: local.lamport, asked };
  state.campaignNotice = asked;
  return { ok: false, error: "local_mais_nova", campaignId: local.id };
}

/**
 * Grava o pacote restaurado. Se a campanha local é mais nova, recusa e guarda o pacote em `state.pendingRestore`,
 * a menos que `opts.overwrite` seja `true`.
 * @param {object} state Estado da sessão.
 * @param {{ campaign: object, blobs: Map<string, Uint8Array> }} unpacked Pacote aberto.
 * @param {object} store `VttStore`.
 * @param {string} label Tipo do arquivo (`voxrpg-zip` ou `voxrpg-enc`).
 * @param {{ overwrite?: boolean }} [opts={}] `overwrite` confirma a troca da versão local mais nova.
 * @returns {Promise<{ ok: boolean, kind?: string, campaignId?: string, error?: string }>} Resultado.
 */
export async function saveRestoredPackage(state, unpacked, store, label, opts = {}) {
  const newer = opts.overwrite ? null : await restoreConflict(store, unpacked.campaign);
  if (newer) return refuseRestore(state, { unpacked, label }, newer);
  state.pendingRestore = null;
  for (const bytes of unpacked.blobs.values()) await store.putBlob(bytes);
  const saved = await store.saveCampaign(unpacked.campaign);
  hydrateStateFromCampaign(leaveRoomUnlessSame(state, saved.id), saved);
  dropSheetDraft(state).sheetDrafts = null; // as fichas agora são as do arquivo
  await refreshStoreSummary(state, store);
  state.campaignNotice = `Campanha "${saved.name}" restaurada (${label}).`;
  return { ok: true, kind: label, campaignId: saved.id };
}

/** Id livre para a ficha do arquivo: nem de outra ficha, nem de uma peça que já tem dono. */
function freeSheetId(state, id) {
  const taken = (candidate) => Object.hasOwn(state.campaignDoc?.sheetsById || {}, candidate) || playerRouteOf(state, candidate);
  let n = 2;
  while (taken(`${id.slice(0, 56)}-${n}`)) n += 1;
  return `${id.slice(0, 56)}-${n}`;
}

/**
 * Grava a ficha lida de um `.md`. Se o id é o da ficha de quem joga, nada muda: quem é dono lê e edita tudo o que entrar
 * nela, e o arquivo pode ser um NPC de mesmo nome. A escolha fica em `state.pendingRestore`, para os botões do Acampamento.
 * @param {object} state Estado da sessão.
 * @param {(asNew?: boolean) => { sheet: object, over: boolean, moved: boolean }} read Lê o arquivo por cima do que está guardado agora, ou sozinho com `asNew`.
 * @param {object} store `VttStore`.
 * @param {{ chosen?: boolean, asNew?: boolean }} [choice={}] `chosen`: a pessoa já escolheu; `asNew`: criar outra ficha, só do Mestre.
 * @returns {Promise<{ ok: boolean, kind?: string, campaignId: string, error?: string }>} Resultado da importação.
 */
export async function saveSheetFromFile(state, read, store, { chosen = false, asNew = false } = {}) {
  const { sheet, over, moved, ...said } = read(asNew);
  const player = state.joinMode === "p2p_player" ? "" : playerRouteOf(state, sheet.character_id);
  if (player && !chosen) return askWhoseSheet(state, { read, store, player, id: sheet.character_id });
  if (asNew) sheet.character_id = freeSheetId(state, sheet.character_id);
  await dispatchCampaignOp(state, "SHEET_UPSERT", { sheet, setActive: true }, { store });
  dropSheetDraft(state, sheet.character_id); // o texto antigo não cobre o do arquivo
  const rest = over ? ` A mochila e o que não estava no arquivo ficaram como estavam.` : "";
  const text = fileNotice(said, { seenBy: playerRouteOf(state, sheet.character_id) && "de quem joga com a ficha", howTo: "Para trocar, escreva outro no arquivo e importe de novo." });
  const hid = moved ? " O que virou segredo no arquivo saiu da vista de quem joga." : "";
  state.campaignNotice = `Ficha "${sheet.attributes_lww.name}" importada do Markdown.${rest}${text}${hid}`;
  return { ok: true, kind: "sheet-md", campaignId: state.campaignId };
}

/** Pergunta antes de o arquivo entrar na ficha de quem joga, dizendo de quem ela é. */
function askWhoseSheet(state, { read, store, player, id }) {
  const { campaignId } = state;
  const whose = state.syncPeer?.getPeerNames?.()?.[player] || "outra pessoa da mesa";
  const name = state.campaignDoc.sheetsById?.[id]?.attributes_lww?.name || id;
  const resume = (asNew) => (state.campaignId === campaignId ? saveSheetFromFile(state, read, store, { chosen: true, asNew }) : undefined);
  const asked = `A ficha "${name}" é de ${whose}, que lê e edita o que entrar nela, e o arquivo tem o mesmo id. Nada foi trocado: escolha criar outra ficha, trocar a dela ou não importar.`;
  state.pendingRestore = { resume, whose, name, asked };
  state.campaignNotice = asked;
  return { ok: false, error: "ficha_de_quem_joga", campaignId };
}

/**
 * Descarta a restauração pendente e o pacote aberto que ela guarda (sair da tela, importar arquivo inválido, "Não
 * importar"), com o aviso que pedia a escolha: sem os botões ele não teria o que responder.
 * @param {object} state Estado da sessão.
 * @returns {void}
 */
export function dropPendingRestore(state) {
  if (state.pendingRestore && state.campaignNotice === state.pendingRestore.asked) {
    state.campaignNotice = "";
    clearNoticeLive(); // o leitor de tela também não fica com a pergunta sem os botões
  }
  state.pendingRestore = null;
}

/**
 * Confirma a restauração guardada em `state.pendingRestore`, trocando a versão local pela do arquivo. Reconfere o
 * aparelho: se a campanha local avançou depois da recusa, recusa de novo (o mestre confirmou trocar a versão que viu,
 * não uma mais nova).
 * @param {object} state Estado da sessão.
 * @param {{ store?: object, pick?: string }} opts Opções do controlador (sem `store`, vale o armazenamento padrão do aparelho); `pick`: `new` cria outra ficha em vez de trocar a de quem joga, `skip` não importa.
 * @returns {Promise<object|undefined>} Resultado da gravação, ou `undefined` sem restauração pendente.
 */
export async function confirmPendingRestore(state, opts) {
  const pending = state.pendingRestore;
  if (!pending) return undefined;
  if (opts?.pick === "skip") {
    dropPendingRestore(state);
    state.campaignNotice = "Arquivo não importado. Nada mudou.";
    return undefined;
  }
  if (pending.resume) {
    state.pendingRestore = null;
    return pending.resume(opts?.pick === "new");
  }
  const store = opts?.store || getDefaultVttStore();
  const conflict = await restoreConflict(store, pending.unpacked.campaign);
  if (conflict && conflict.local.lamport > pending.seenLamport) return refuseRestore(state, pending, conflict);
  return saveRestoredPackage(state, pending.unpacked, store, pending.label, { overwrite: true });
}

/**
 * Troca a sessão por uma nova no mesmo objeto, para quem segura a referência (as telas montadas). O acessador de
 * `campaignNotice` é instalado de novo neste objeto: o do estado recém-criado grava no estado descartado, e sem ele o
 * aviso não chega ao leitor de tela nem limpa o erro anterior.
 * @param {object} state Estado da sessão a trocar.
 * @param {object} [keep={}] Campos que valem depois da troca.
 * @returns {object} O mesmo objeto, com a sessão nova.
 */
export function resetSessionInPlace(state, keep = {}) {
  for (const key of Object.keys(state)) delete state[key];
  return trackNoticePending(Object.assign(state, createDungeonSessionState(), keep));
}

/**
 * Esvazia o estado da sessão no lugar (campanhas, campanha aberta, fichas, restauração pendente) e fecha a conexão P2P
 * aberta. Usado quando a conta ativa muda e quem segura o objeto de estado não pode trocá-lo por outro.
 * @param {object} state Estado da sessão.
 * @returns {object} O mesmo objeto, já limpo e marcado com a conta ativa.
 */
export function resetSessionForAccountChange(state) {
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  forgetTabPlayerKey(); // a conta nova não herda o `routeId` de jogador (nem a admissão) de quem usava a aba
  clearNoticeLive();
  return resetSessionInPlace(state, { _onSyncUpdate: state._onSyncUpdate, openSheetId: state.openSheetId, accountRouteId: currentVttAccount() });
}
