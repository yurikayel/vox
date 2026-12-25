/**
 * @file Fachada de persistência, rolagem por fórmula, notas, ficha e backup/importação da Mesa Soberana (E1 + E4).
 * Conecta `dungeon-sync-bridge.js`, `vtt-store.js` e `dice-engine.js` ao estado de sessão do `#/dungeon` sem acoplamento
 * circular com `dungeon-state.js`; `vtt-portable.js` e `obsidian-bridge.js` chegam por `import()` só ao exportar ou importar.
 * @module dungeon/dungeon-persistence
 */
import { asGmRoll, parseDiceCommand, rollDiceFormula } from "./dice-engine.js";
import {
  DUNGEON_PREFS_KEY,
  buildCampaignFromSession,
  dispatchCampaignOp,
  hydrateStateFromCampaign,
  leaveCampaignRoom,
  leaveRoomUnlessSame,
  newCampaignId,
  ownViewerRole,
  readStoredDungeonPrefs,
  roomBoundStore,
  roomLeftAsResult,
} from "./dungeon-sync-bridge.js";
import { formatInWorldDate } from "./vtt-calendar.js";
import { buildLevelUpPlan } from "./vtt-levelup.js";
import { createCampaign, ensureSheetMeta } from "./vtt-schema.js";
import { dropPendingRestore, isExplicitTable, refreshStoreSummary, saveRestoredPackage } from "./dungeon-restore.js";
import { boardReach, hideBeforeUpsert } from "./screen-notes.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { forgetGuestInvite } from "./vtt-sync-codec.js";
import { tryStartFairplayRoll } from "./vtt-fairplay-roll-flow.js";
import { migrateLegacySheet } from "./system-migrate.js";
import { dispatchSheetOp, mergePatchedAbilities, saveSheetEdit, sheetNotice, systemFieldsForSave, withSpeed } from "./dungeon-persistence-sheet-system.js";

export { buildCampaignFromSession, hydrateStateFromCampaign };

/** Ponte Markdown/Canvas, sob demanda: só exportar a crônica e importar `.md`/`.canvas` a usam (abrir a mesa não a baixa). */
const loadBridge = () => import("./obsidian-bridge.js");
/** Pacote portátil `.voxrpg`, sob demanda: só o backup e a restauração o usam. */
const loadPortable = () => import("./vtt-portable.js");
const ENC = new TextEncoder();
const DEC = new TextDecoder();

/**
 * Inicializa a persistência local da aba, carrega lista de campanhas, medidor de disco e restaura a mais recente.
 * @param {object} state Estado da sessão.
 * @param {object} [store] Instância de `VttStore` (usa o store padrão se omitido).
 * @param {string} [routeTableId] Id de mesa pedido pela rota; se não existe neste aparelho, nenhuma campanha é aberta.
 * @returns {Promise<object>} Estado hidratado.
 */
export async function bootstrapDungeonPersistence(state, store = getDefaultVttStore(), routeTableId = "") {
  await refreshStoreSummary(state, store);
  const routed = state.campaigns.some((c) => c.id === routeTableId) ? routeTableId : "";
  // Rota que pede uma mesa abre essa mesa ou nenhuma; só a rota sem id (ou com o id padrão) cai na mais recente.
  const targetId = routed || (isExplicitTable(routeTableId) ? "" : state.campaignId || state.campaigns[0]?.id || "");
  if (targetId) {
    const loaded = await store.loadCampaign(targetId);
    if (loaded && state.joinMode !== "p2p_player") { // quem entrou por convite durante a leitura segue na mesa do convite
      Object.assign(hydrateStateFromCampaign(state, loaded), { viewerRole: ownViewerRole() });
      forgetGuestInvite(); // a campanha própria está aberta: a aba não volta mais à mesa alheia
    }
  }
  return state;
}

/**
 * Cria uma nova campanha local no `VttStore`, ativa-a na sessão e solicita armazenamento persistente na primeira campanha.
 * @param {object} state Estado da sessão.
 * @param {string} name Nome da campanha.
 * @param {object} [opts={}] Opções (`system`, `store`).
 * @returns {Promise<object>} `CampaignDoc` salvo.
 */
export async function createAndSelectCampaign(state, name, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const cleanName = String(name || "").trim() || "Nova Campanha";
  const system = String(opts.system || "d20_fantasy").trim() || "d20_fantasy";
  const doc = createCampaign({
    id: newCampaignId(cleanName),
    name: cleanName,
    system,
    dungeonPrefs: { preset: system },
    chronicle: [
      {
        id: "turn-inicio",
        speaker: "Mesa Soberana",
        badge: "Início",
        text: `Campanha "${cleanName}" criada neste aparelho. Dados, ficha e crônica são salvos localmente.`,
        rollNote: "Local-first",
      },
    ],
  });
  const saved = await store.saveCampaign(doc);
  hydrateStateFromCampaign(leaveCampaignRoom(state), saved);
  await refreshStoreSummary(state, store);
  state.campaignNotice = `Campanha "${saved.name}" salva neste aparelho.`;
  return saved;
}

/**
 * Abre uma campanha já salva no `VttStore` e hidrata a sessão ativa.
 * @param {object} state Estado da sessão.
 * @param {string} campaignId Identificador da campanha.
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<object|null>} Campanha aberta ou `null`.
 */
export async function openSavedCampaign(state, campaignId, store = getDefaultVttStore()) {
  const loaded = await store.loadCampaign(campaignId);
  if (!loaded) {
    state.campaignNotice = "Campanha não encontrada no armazenamento local.";
    return null;
  }
  hydrateStateFromCampaign(leaveRoomUnlessSame(state, campaignId), loaded);
  await refreshStoreSummary(state, store);
  state.campaignNotice = `Campanha "${loaded.name}" aberta.`;
  return loaded;
}

/**
 * Avalia uma fórmula de dados (`/roll`, `/gmroll`, `2d20kh1+@for`), registra na crônica e persiste/sincroniza.
 * O chip `state.rollSecret` ("Só para o Mestre") vale para esta rolagem, qualquer que seja (teste, ataque, dano, fórmula):
 * ligado, a rolagem sai com `visibility: "gm"` e o chip desliga, de modo que quem gasta o chip é sempre uma rolagem secreta.
 * `opts.secret` manda no chip: `true` força o Mestre, `false` rola pública e ignora o chip (que também desliga, como no
 * painel do HUD, onde ele não aparece).
 * @param {object} state Estado da sessão.
 * @param {string} rawInput Comando ou fórmula de dados.
 * @param {object} [opts={}] Opções (`mode`, `randomBytesFn`, `store`, `requestId` do pedido de teste, `secret`).
 * @returns {Promise<object>} Resultado de `rollDiceFormula`; `{ok: false, roomLeft: true}` quando a sessão trocou de
 * campanha antes de a rolagem pela mesa abrir (nada é gravado na campanha aberta agora).
 */
export async function recordFormulaRoll(state, rawInput, opts = {}) {
  const chip = Boolean(state.rollSecret);
  const secret = opts.secret ?? chip;
  state.rollSecret = false;
  const input = secret ? asGmRoll(rawInput) : rawInput;
  const store = opts.store || getDefaultVttStore();
  const mode = opts.mode || state.rollMode || "normal";
  const viaTable = await tryStartFairplayRoll(state, input, { ...opts, store: roomBoundStore(store, state), mode }).catch(roomLeftAsResult); // a rolagem pela mesa só grava na sala em que foi pedida
  if (viaTable) return viaTable;
  const result = rollDiceFormula(input, { sheet: state.sheet, mode, randomBytesFn: opts.randomBytesFn });
  if (!result.ok) {
    state.rollSecret = chip; // fórmula inválida não é rolagem: o chip continua armado para a próxima
    state.rollError = result.error;
    return result;
  }
  state.rollError = "";
  state.lastFormulaRoll = result;
  await dispatchCampaignOp(state, "ROLL_RECORDED", { speaker: state.sheet?.name || "Aventureiro", rollResult: opts.requestId ? { ...result, requestId: opts.requestId } : result }, { store, refreshCampaignsList: true });
  return result;
}

/**
 * Rola uma ação clicável da ficha (`sheet_meta.clickable_actions`), incluindo dano quando definido.
 * @param {object} state Estado da sessão.
 * @param {string} actionId Identificador da ação clicável.
 * @param {object} [opts={}] Opções (`mode`, `randomBytesFn`, `store`).
 * @returns {Promise<{ ok: boolean, attack?: object, damage?: object|null, error?: string }>} Resultado completo.
 */
export async function recordSheetActionRoll(state, actionId, opts = {}) {
  const actions = state.sheet?.sheet_meta?.clickable_actions || [];
  const action = actions.find((a) => a.id === actionId);
  if (!action) {
    state.rollError = "Ação clicável não encontrada na ficha.";
    return { ok: false, error: state.rollError };
  }
  const secret = opts.secret ?? Boolean(state.rollSecret); // o chip vale para o ataque e para o dano, que é a segunda rolagem
  const attack = await recordFormulaRoll(state, `${action.roll} # ${action.label}`, { ...opts, secret });
  if (!attack.ok) return { ok: false, attack, error: attack.error };
  const damage = action.damage
    ? await recordFormulaRoll(state, `${action.damage} # Dano: ${action.label}`, { ...opts, mode: "normal", secret })
    : null;
  return { ok: true, attack, damage };
}

/**
 * Persiste uma alteração CRDT de recurso (`hp_current`, `currency_gp`, `spell_slot_l1`) quando há campanha ativa ou P2P.
 * @param {object} state Estado da sessão.
 * @param {string} poolKey Chave do pool.
 * @param {number} delta Valor da variação.
 * @param {string} reason Motivo da movimentação.
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<object|null>} Campanha atualizada ou `null` fora de campanha salva.
 */
export async function persistSheetDeltaIfActive(state, poolKey, delta, reason, store = getDefaultVttStore()) {
  if (!state.campaignId && !state.syncPeer) return null;
  const targetPool = poolKey === "coins" ? "currency_gp" : poolKey;
  return dispatchCampaignOp(state, "SHEET_DELTA", { sheetId: state.sheet?.character_id, target_pool: targetPool, delta, reason }, { store });
}

/** Falha da validação da ação: a mensagem e quais campos do formulário (`label`, `roll`, `damage`) estão inválidos. */
const refuse = (error, fields) => ({ ok: false, error, fields });

/** Confere uma fórmula de dados: `null` se vale, ou a falha apontando o campo `field`. */
function checkFormula(text, field) {
  try {
    parseDiceCommand(text);
    return null;
  } catch (err) {
    return refuse(err?.message || "Fórmula inválida para a ação.", [field]);
  }
}

function validateCustomAction(action) {
  const text = (key) => String(action?.[key] || "").trim();
  const [label, roll, damage] = [text("label"), text("roll"), text("damage")];
  if (!label || !roll) return refuse("Informe nome e fórmula da ação (ex.: Arco Longo · 1d20+@des).", ["label", "roll"].filter((key) => !text(key)));
  const bad = checkFormula(roll, "roll") ?? (damage ? checkFormula(damage, "damage") : null);
  return bad ?? { ok: true, action: { label, roll, damage, tag: action?.tag || "acao" } };
}

/**
 * Adiciona ou atualiza uma ação clicável customizada na ficha ativa (`SHEET_ACTION_UPSERT`), validando a fórmula antes.
 * @param {object} state Estado da sessão.
 * @param {{ label: string, roll: string, damage?: string, tag?: string }} action Dados da ação.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<{ ok: boolean, error?: string }>} Resultado da operação.
 */
export async function addCustomSheetAction(state, action, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const check = validateCustomAction(action);
  if (!check.ok) {
    state.actionFormIssue = { message: check.error, fields: check.fields };
    return check;
  }
  state.actionFormIssue = null;
  state.rollError = "";
  await dispatchSheetOp(state, "SHEET_ACTION_UPSERT", { sheetId: state.sheet?.character_id, action: check.action }, { store });
  const { label } = check.action;
  state.campaignNotice = sheetNotice(state, { saved: `Ação "${label}" adicionada à ficha.`, asked: `a ação "${label}" entra na ficha` });
  return { ok: true };
}

/**
 * Remove uma ação clicável customizada da ficha ativa (`SHEET_ACTION_REMOVE`).
 * @param {object} state Estado da sessão.
 * @param {string} actionId Identificador da ação.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Estado reduzido.
 */
export async function removeCustomSheetAction(state, actionId, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const label = (state.sheet?.sheet_meta?.clickable_actions || []).find((a) => a.id === actionId)?.label;
  const res = await dispatchSheetOp(state, "SHEET_ACTION_REMOVE", { sheetId: state.sheet?.character_id, actionId }, { store });
  if (label) state.campaignNotice = sheetNotice(state, { saved: `Ação "${label}" removida.`, asked: `a ação "${label}" sai da ficha` });
  return res;
}

/**
 * Atualiza dados básicos da ficha ativa (nome, classe, CA e atributos FOR–CAR) via `SHEET_UPSERT`.
 * @param {object} state Estado da sessão.
 * @param {object} patch Campos editados na UI.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Campanha ou ficha atualizada.
 * @throws {Error} Se não gravou: a mensagem diz o motivo e o que fazer, e `patch` fica em `state.sheetEditDraft`.
 */
export async function updateSheetBasicInfo(state, patch = {}, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const base = migrateLegacySheet(ensureSheetMeta(state.sheet || {}));
  const attrs = base.attributes_lww || {};
  const nextName = String(patch.name || attrs.name || "Aventureiro").trim().slice(0, 60);
  const nextClass = String(patch.class_name || attrs.class_name || "Aventureiro").trim().slice(0, 60);
  const nextAc = Math.max(1, Math.min(40, Math.trunc(Number(patch.armor_class) || attrs.armor_class || 10)));
  const abilities = mergePatchedAbilities(attrs.abilities, patch);
  const updated = ensureSheetMeta({
    ...base,
    ...systemFieldsForSave(base, patch, abilities),
    attributes_lww: withSpeed({ ...attrs, name: nextName, class_name: nextClass, armor_class: nextAc, abilities }, patch.speedFt),
  });
  return saveSheetEdit(state, updated, patch, store);
}

/**
 * Exclui uma campanha salva do `VttStore` e atualiza a sessão ativa (abrindo a próxima restante, se houver).
 * @param {object} state Estado da sessão.
 * @param {string} campaignId Identificador da campanha a excluir.
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<void>} Concluído após atualizar o estado.
 */
export async function deleteSavedCampaign(state, campaignId, store = getDefaultVttStore()) {
  const isOpen = state.campaignId === campaignId;
  if (isOpen) Object.assign(leaveCampaignRoom(state), { campaignId: "", campaignDoc: null }); // fecha a sala antes de apagar: o par não grava mais nela
  await store.deleteCampaign(campaignId);
  state.pendingDeleteId = "";
  await refreshStoreSummary(state, store);
  const next = isOpen && state.campaigns[0]?.id ? await store.loadCampaign(state.campaigns[0].id) : null;
  if (next && !state.campaignId) hydrateStateFromCampaign(state, next); // outra campanha aberta no meio da exclusão fica na tela
  state.campaignNotice = `Campanha "${campaignId}" removida deste aparelho.`;
}

/**
 * Traz para a conta ativa uma campanha antiga sem conta (gravada antes de a Mesa separar as campanhas por conta). Só
 * roda depois da confirmação na tela; se outra conta a levou nesse meio-tempo, nada muda e o aviso diz isso.
 * @param {object} state Estado da sessão.
 * @param {string} campaignId Identificador da campanha a trazer.
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<boolean>} `true` quando a campanha passou a ser da conta ativa.
 */
export async function claimLegacyCampaign(state, campaignId, store = getDefaultVttStore()) {
  const name = state.unclaimedCampaigns?.find((c) => c.id === campaignId)?.name || campaignId;
  const claimed = await store.claimCampaign(campaignId);
  state.pendingClaimId = "";
  await refreshStoreSummary(state, store);
  state.campaignNotice = claimed
    ? `Campanha "${name}" agora é desta conta.`
    : `A campanha "${name}" já está em outra conta deste aparelho. Nada foi alterado.`;
  return claimed;
}

/**
 * Persiste as entradas de crônica recém-adicionadas (a frase da Mesa, em `submitTableAction`) e os deltas de ficha
 * dados, quando há campanha ativa.
 * @param {object} state Estado da sessão.
 * @param {Array<object>} newEntries Entradas de crônica geradas no turno.
 * @param {Array<object>} newDeltas Operações de `delta_ledger` geradas no turno.
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<void>} Concluído após persistir as operações.
 */
export async function persistTableTurnIfActive(state, newEntries, newDeltas = [], store = getDefaultVttStore()) {
  if (!state.campaignId && !state.syncPeer) return;
  for (const entry of newEntries || []) {
    await dispatchCampaignOp(state, "CHRONICLE_APPEND", { speaker: entry.speaker, badge: entry.badge, text: entry.text, rollNote: entry.rollNote }, { store });
  }
  for (const op of newDeltas || []) {
    await dispatchCampaignOp(state, "SHEET_DELTA", { sheetId: state.sheet?.character_id, deltaOpId: op.op_id, target_pool: op.target_pool, delta: op.delta, reason: op.reason }, { store });
  }
}

/**
 * Persiste uma rolagem simples da Bandeja D20 quando há campanha salva ativa.
 * @param {object} state Estado da sessão.
 * @param {number} value Valor sorteado (`1..20`).
 * @param {object} [store] Instância de `VttStore`.
 * @returns {Promise<void>} Concluído após persistir a rolagem.
 */
export async function persistD20RollIfActive(state, value, store = getDefaultVttStore()) {
  if (!state.campaignId && !state.syncPeer) return;
  const rollResult = { formula: "1d20", resolvedFormula: "1d20", label: "Bandeja D20", visibility: "public", rolls: [{ sides: 20, value, kept: true, exploded: false }], total: value, crits: value === 20 ? 1 : 0, fumbles: value === 1 ? 1 : 0 };
  await dispatchCampaignOp(state, "ROLL_RECORDED", { speaker: state.sheet?.name || "Aventureiro", rollResult }, { store });
}

/**
 * Exporta a campanha ativa em `.voxrpg.zip`, `.voxrpg.enc` (cifrado via Senha Soberana) ou crônica `.md` (Obsidian).
 * Os formatos `zip` e `enc` levam só os blobs referenciados pela campanha (mapas dos pisos e avatares dos tokens).
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`format`: `"zip"|"enc"|"md"`, `passphrase`, `includeGmSecrets`, `store`).
 * @returns {Promise<{ filename: string, bytes: Uint8Array, mime: string }>} Artefato pronto para download.
 */
export async function exportCampaignBackup(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const doc = state.campaignId ? (await store.loadCampaign(state.campaignId)) || buildCampaignFromSession(state) : buildCampaignFromSession(state);
  const format = opts.format || "zip";
  if (format === "md") {
    const { chronicleToMarkdown } = await loadBridge();
    const md = chronicleToMarkdown(doc, { includePrivate: opts.includeGmSecrets !== false });
    return { filename: `${doc.id}-cronica.md`, bytes: ENC.encode(md), mime: "text/markdown;charset=utf-8" };
  }
  const { packEncryptedVoxRpg, packVoxRpg, referencedBlobHashes } = await loadPortable();
  const blobs = await store.getBlobsMap(referencedBlobHashes(doc));
  if (format === "enc") {
    const json = await packEncryptedVoxRpg(doc, opts.passphrase, blobs);
    return { filename: `${doc.id}.voxrpg.enc`, bytes: ENC.encode(json), mime: "application/json;charset=utf-8" };
  }
  const zipBytes = await packVoxRpg(doc, blobs, { includeGmSecrets: opts.includeGmSecrets !== false });
  return { filename: `${doc.id}.voxrpg.zip`, bytes: zipBytes, mime: "application/zip" };
}

/** Nota de arquivo: por cima de uma que a mesa via, o aparelho do jogador é avisado antes. */
async function upsertImportedNote(state, note, store) {
  await hideBeforeUpsert(state, state.campaignDoc?.notesById?.[note.id], note.visibility, store);
  await upsertCampaignNote(state, note, store);
}

async function importMarkdownIntoCampaign(state, text, fileName, store) {
  if (!state.campaignId) await createAndSelectCampaign(state, state.tableName || "Campanha Importada", { store });
  const { markdownToNote, markdownToSheet, splitFrontmatter } = await loadBridge();
  const { data } = splitFrontmatter(text);
  const isSheet = data.tipo === "ficha" || data.tipo === "npc" || data.vox_tipo === "ficha" || Boolean(data.atributos) || Boolean(data.abilities);
  if (isSheet) {
    const sheet = markdownToSheet(text, { campaign_id: state.campaignId, name: fileName.replace(/\.md$/i, "") });
    await dispatchCampaignOp(state, "SHEET_UPSERT", { sheet, setActive: true }, { store });
    state.campaignNotice = `Ficha "${sheet.attributes_lww.name}" importada do Markdown.`;
    return { ok: true, kind: "sheet-md", campaignId: state.campaignId };
  }
  const note = markdownToNote(text, { title: fileName.replace(/\.md$/i, "") });
  await upsertImportedNote(state, note, store);
  state.campaignNotice = `Nota "${note.title}" importada do Markdown.`;
  return { ok: true, kind: "note-md", campaignId: state.campaignId };
}

/**
 * Importa arquivo `.voxrpg.zip`, backup cifrado `.voxrpg.enc`, nota/ficha `.md` ou quadro `.canvas` (Obsidian) para o `VttStore`.
 * @param {object} state Estado da sessão.
 * @param {{ name?: string, bytes: Uint8Array|string }} fileSpec Arquivo selecionado pelo usuário.
 * @param {object} [opts={}] Opções (`passphrase`, `store`, `overwrite`: confirma trocar uma campanha local mais nova pela cópia do arquivo).
 * @returns {Promise<{ ok: boolean, kind?: string, campaignId?: string, error?: string }>} Resultado da importação (`error: "local_mais_nova"` quando recusou).
 */
export async function importCampaignFile(state, fileSpec, opts = {}) {
  dropPendingRestore(state);
  const store = opts.store || getDefaultVttStore();
  const name = String(fileSpec?.name || "").trim();
  const rawBytes = fileSpec?.bytes instanceof Uint8Array ? fileSpec.bytes : ENC.encode(String(fileSpec?.bytes ?? ""));
  if (/\.canvas$/i.test(name)) {
    const note = (await loadBridge()).canvasToNote(DEC.decode(rawBytes), name.replace(/\.canvas$/i, ""));
    if (!state.campaignId) await createAndSelectCampaign(state, state.tableName || "Campanha Importada", { store });
    await upsertImportedNote(state, note, store);
    state.campaignNotice = `Quadro Obsidian "${note.title}" importado. Só você vê. ${boardReach(note)}`.trim();
    return { ok: true, kind: "canvas", campaignId: state.campaignId };
  }
  if (/\.md$/i.test(name)) return importMarkdownIntoCampaign(state, DEC.decode(rawBytes), name, store);
  const { unpackEncryptedVoxRpg, unpackVoxRpg } = await loadPortable();
  if (/\.enc$/i.test(name) || rawBytes[0] === 0x7b) {
    const unpacked = await unpackEncryptedVoxRpg(DEC.decode(rawBytes), opts.passphrase);
    return saveRestoredPackage(state, unpacked, store, "voxrpg-enc", opts);
  }
  const unpacked = await unpackVoxRpg(rawBytes);
  return saveRestoredPackage(state, unpacked, store, "voxrpg-zip", opts);
}

/**
 * Lê preferências locais da Mesa (dados 3D, papel visual, roteiro da primeira mesa dispensado e "Quem fala") do
 * `localStorage`. `actionAuthor` vazio quer dizer que o Mestre ainda não escolheu.
 * @returns {{ dice3d: boolean, viewerRole: "gm"|"player", firstTableDismissed: boolean, actionAuthor: ""|"gm"|"sheet", actionAuthorSheetId: string }}
 */
export function loadDungeonPrefs() {
  const parsed = readStoredDungeonPrefs();
  const author = ["gm", "sheet"].includes(parsed.actionAuthor) ? parsed.actionAuthor : "";
  const role = parsed.viewerRole === "player" ? "player" : "gm";
  return { dice3d: parsed.dice3d !== false, viewerRole: role, firstTableDismissed: parsed.firstTableDismissed === true, actionAuthor: author, actionAuthorSheetId: String(parsed.actionAuthorSheetId || "") };
}

/**
 * Salva preferências locais da Mesa no `localStorage`.
 * @param {object} prefs Preferências parciais.
 */
export function saveDungeonPrefs(prefs = {}) {
  const next = { ...readStoredDungeonPrefs(), ...prefs };
  globalThis.localStorage?.setItem(DUNGEON_PREFS_KEY, JSON.stringify(next));
}

/**
 * Liga ou desliga os dados 3D na sessão e grava só essa preferência, sem tocar no papel visual.
 * @param {{ dice3dEnabled: boolean }} state Estado da sessão.
 */
export function toggleDice3dPref(state) {
  state.dice3dEnabled = !state.dice3dEnabled;
  saveDungeonPrefs({ dice3d: state.dice3dEnabled });
}

/**
 * Dispensa o roteiro "Primeira mesa" na sessão e grava só essa preferência, sem tocar no papel visual.
 * @param {{ dungeonPrefs?: object }} state Estado da sessão.
 */
export function dismissFirstTablePref(state) {
  state.dungeonPrefs = { ...state.dungeonPrefs, firstTableDismissed: true };
  saveDungeonPrefs({ firstTableDismissed: true });
}

/**
 * Guarda a escolha de "Quem fala" na sessão e nas prefs da Mesa, com a ficha ativa no momento da escolha, para o
 * seletor não voltar sozinho para a ficha quando a tela redesenha nem depois do F5.
 * @param {object} state Estado da sessão.
 * @param {string} value `"gm"` para o Mestre; qualquer outro valor é a ficha.
 * @returns {void}
 */
export function chooseActionAuthor(state, value) {
  state.actionAuthor = value === "gm" ? "gm" : "sheet";
  state.actionAuthorSheetId = String(state.sheet?.character_id || "");
  saveDungeonPrefs({ actionAuthor: state.actionAuthor, actionAuthorSheetId: state.actionAuthorSheetId });
}

/**
 * Troca do seletor "Quem fala" na Mesa: guarda a escolha (ver `chooseActionAuthor`).
 * @param {object} state Estado da sessão.
 * @param {EventTarget|null} target Campo alterado.
 * @returns {boolean} `true` quando o campo era o seletor "Quem fala" (o evento já foi tratado).
 */
export function syncActionAuthor(state, target) {
  if (target?.name !== "actionAuthor") return false;
  chooseActionAuthor(state, target.value);
  return true;
}

/** Ações de clique (`data-dungeon`) que só mexem nas preferências do aparelho. */
export const PREF_ACTION_HANDLERS = Object.freeze({
  "toggle-dice3d": toggleDice3dPref,
  "dismiss-first-table": dismissFirstTablePref,
});

/**
 * Indica se o papel visual (mestre ou jogador) já foi gravado no aparelho.
 * @returns {boolean}
 */
export function hasStoredViewerRole() {
  return "viewerRole" in readStoredDungeonPrefs();
}

/**
 * Avança o relógio de campanha (`CALENDAR_ADVANCE`) e atualiza `worldDateLabel`.
 * @param {object} state Sessão.
 * @param {string} delta Atalho de tempo.
 * @param {object} [store] Store.
 * @returns {Promise<object>} Campanha atualizada após `CALENDAR_ADVANCE`.
 */
export async function advanceCampaignCalendar(state, delta, store = getDefaultVttStore()) {
  const reduced = await dispatchCampaignOp(state, "CALENDAR_ADVANCE", { delta }, { store });
  if (reduced?.calendar) {
    state.worldCalendar = reduced.calendar;
    state.worldDateLabel = formatInWorldDate(reduced.calendar);
  }
  return reduced;
}

/**
 * Muta o inventário OR-Set da ficha ativa (`add`, `remove`, `toggle_equip`, `set_qty`, `adjust_qty`, `place`, `organize`).
 * @param {object} state Sessão.
 * @param {string} kind Tipo da mutação.
 * @param {object} payload Dados do item.
 * @param {object} [store] Store.
 * @returns {Promise<object>} Campanha atualizada após `INVENTORY_MUTATE`.
 */
export async function mutateSheetInventory(state, kind, payload, store = getDefaultVttStore()) {
  const removed = kind === "remove" ? (state.sheet?.inventoryItems || []).find((it) => it.id === payload.itemId)?.label : "";
  const res = await dispatchSheetOp(state, "INVENTORY_MUTATE", { sheetId: state.sheet?.character_id, kind, ...payload }, { store });
  state.campaignNotice = sheetNotice(state, inventoryNotice(kind, payload, removed));
  return res;
}

/**
 * Texto do aviso depois de mexer na mochila: diz qual item entrou ou saiu; as demais mudanças (equipar, quantidade,
 * posição), uma remoção cujo item não foi achado e uma inclusão sem rótulo (o item sem nome não entra na mochila)
 * ficam no aviso genérico, nunca com um nome vazio ou inventado.
 * @param {string} kind Tipo da mutação (`add`, `remove`, `toggle_equip`, ...).
 * @param {{label?: string}} payload Dados do item (o rótulo vale só no `add`).
 * @param {string|undefined} removedLabel Rótulo do item removido, lido antes da mutação (só no `remove`).
 * @returns {{saved: string, asked: string}} Frases para `sheetNotice`.
 */
function inventoryNotice(kind, payload, removedLabel) {
  const added = String(payload?.label ?? "").trim();
  if (kind === "add" && added) return { saved: `Item "${added}" adicionado à mochila.`, asked: `o item "${added}" entra na mochila` };
  if (kind === "remove" && removedLabel) return { saved: `Item "${removedLabel}" removido.`, asked: `o item "${removedLabel}" sai da mochila` };
  return { saved: "Mochila atualizada.", asked: "a mochila muda" };
}

/** Frases do nível confirmado, para `sheetNotice`. */
function levelUpNotice(plan) {
  return {
    saved: `Nível ${plan.toLevel} alcançado (+${plan.hpGain} de Vida máxima · proficiência +${plan.proficiencyBonus}).`,
    asked: `o nível ${plan.toLevel} vale`,
  };
}

/**
 * Aplica subida de nível guiada na ficha ativa com o preset escolhido.
 * @param {object} state Sessão.
 * @param {object} [store] Store.
 * @param {string} [presetOverride] Preset opcional (`libre`, `d20_fantasy`, `tormenta20`, `investigacao`).
 * @returns {Promise<{ ok: boolean, error?: string }>} Resultado do assistente.
 */
export async function applySheetLevelUp(state, store = getDefaultVttStore(), presetOverride = "") {
  const preset = presetOverride || state.levelUpPreset || state.campaignDoc?.dungeonPrefs?.preset || state.campaignDoc?.system || "libre";
  const level = (Number(state.sheet?.attributes_lww?.level) || 1) + 1;
  const plan = buildLevelUpPlan(state.sheet, level, preset);
  if (!plan.ok) {
    state.rollError = plan.error;
    return plan;
  }
  state.rollError = "";
  await dispatchSheetOp(state, "LEVEL_UP_APPLY", { sheetId: state.sheet?.character_id, plan: plan.plan }, { store });
  state.levelUpOpen = false;
  state.campaignNotice = sheetNotice(state, levelUpNotice(plan.plan));
  return { ok: true };
}

/**
 * Cria ou atualiza nota com opcional canvas JSON.
 * @param {object} state Sessão.
 * @param {object} note `NoteDoc` parcial.
 * @param {object} [store] Store.
 * @returns {Promise<void>} Concluído após `NOTE_UPSERT`.
 */
export async function upsertCampaignNote(state, note, store = getDefaultVttStore()) {
  await dispatchCampaignOp(state, "NOTE_UPSERT", { note }, { store });
  if (state.campaignDoc?.notesById) state.notes = Object.values(state.campaignDoc.notesById);
}

/**
 * Alterna visibilidade de uma nota/handout (`shared` ↔ `gm_only`) via `NOTE_VISIBILITY`.
 * @param {object} state Sessão.
 * @param {string} noteId Identificador da nota.
 * @param {"shared"|"gm_only"} visibility Nova visibilidade.
 * @param {object} [store] Store.
 * @returns {Promise<object>} Campanha atualizada.
 */
export async function updateNoteVisibility(state, noteId, visibility, store = getDefaultVttStore()) {
  const res = await dispatchCampaignOp(state, "NOTE_VISIBILITY", { noteId, visibility }, { store });
  state.campaignNotice = visibility === "shared" ? "Handout compartilhado com a mesa." : "Nota recolhida para a Camada do Mestre.";
  return res;
}

/**
 * Fixa uma nota como alfinete no mapa da cena ativa (`NOTE_PIN`).
 * @param {object} state Sessão.
 * @param {string} noteId Identificador da nota.
 * @param {{ x?: number, y?: number }} [pos={}] Coordenada em células.
 * @param {object} [store] Store.
 * @returns {Promise<object>} Campanha atualizada.
 */
export async function pinNoteToScene(state, noteId, pos = {}, store = getDefaultVttStore()) {
  const sceneId = state.scene?.sceneId || state.campaignDoc?.activeSceneId || "sc-cripta";
  const floorZ = state.scene?.activeFloorZ ?? 0;
  const res = await dispatchCampaignOp(state, "NOTE_PIN", { noteId, sceneId, floorZ, x: pos.x ?? 3, y: pos.y ?? 2 }, { store });
  state.campaignNotice = "Nota fixada como alfinete no mapa ativo.";
  return res;
}
