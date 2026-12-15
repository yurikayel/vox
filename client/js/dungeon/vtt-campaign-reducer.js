/**
 * @file Sub-redutor E4: calendário, inventário, level-up, condições da ficha (`SHEET_CONDITION_SET`), alfinete, visibilidade e remoção de notas.
 * @module dungeon/vtt-campaign-reducer
 */
import { createDefaultCalendar, advanceTime } from "./vtt-calendar.js";
import { applyInventoryMutation, applyCurrencyDelta } from "./vtt-inventory.js";
import { applyLevelUp } from "./vtt-levelup.js";
import { CHECK_OP_HANDLERS } from "./vtt-check-request.js";
import { createNoteDoc } from "./vtt-schema.js";
import { isSheetOwner } from "./vtt-sheet-auth.js";
import { migrateLegacySheet } from "./system-migrate.js";
import { sheetConditionState } from "./token-ficha.js";

/** Lista de ids marcados depois da op, na ordem em que foram marcados. */
function nextMarks(marked, conditionId, on) {
  if (!on) return marked.filter((id) => id !== conditionId);
  return marked.includes(conditionId) ? marked : [...marked, conditionId];
}

/**
 * Aplica `SHEET_CONDITION_SET` na ficha alvo (`payload.sheetId` ou a ativa), sobre a ficha que o estado tem na hora:
 * a op leva só `{sheetId, conditionId, on}`, nunca a ficha inteira, então não desfaz uma edição do dono (PV, inventário,
 * testes contra a morte) que chegou antes dela. `on` diz o estado final, então repetir a op dá o mesmo resultado. Vale
 * para o Mestre e para o dono da ficha. Ficha que não existe, sistema sem lista de condições ou id fora dessa lista
 * deixam o estado como está.
 * @param {object} state Estado da campanha.
 * @param {{payload?: {sheetId?: string, conditionId?: string, on?: boolean}}} op Operação.
 * @returns {object} Estado com a ficha atualizada, ou o mesmo estado.
 */
function applySheetConditionSet(state, op) {
  const sheetId = String(op.payload?.sheetId || state.activeSheetId || "");
  const current = state.sheetsById?.[sheetId];
  const conditionId = String(op.payload?.conditionId || "");
  const linked = sheetConditionState(current);
  if (!linked?.pack.conditions.some((c) => c.id === conditionId)) return state;
  const base = migrateLegacySheet(current);
  const conditions = nextMarks(linked.marked, conditionId, op.payload?.on === true);
  const sheet = { ...base, system_choices: { ...base.system_choices, conditions } };
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: sheet } };
}

function applyCalendarSet(state, op) {
  const calendar = createDefaultCalendar(op.payload?.calendar || {});
  return { ...state, calendar };
}

function applyCalendarAdvance(state, op) {
  const delta = op.payload?.delta || "minutes_10";
  const { calendar, label } = advanceTime(state.calendar || createDefaultCalendar(), delta);
  const entry = {
    id: `cal-${op.opId}`,
    speaker: "Relógio da Campanha",
    badge: "Tempo",
    text: label || formatCalendarAdvance(delta),
    rollNote: "",
    visibility: "public",
    author: op.actor,
    ts: op.ts,
  };
  return {
    ...state,
    calendar,
    chronicle: [...(state.chronicle || []), entry],
  };
}

function formatCalendarAdvance(delta) {
  if (delta === "round") return "+1 rodada";
  if (delta === "minutes_10") return "+10 min";
  if (delta === "short_rest") return "Descanso curto";
  if (delta === "long_rest") return "Descanso longo";
  return "Tempo avançado";
}

function applyInventoryOp(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  if (!current) return state;
  const kind = op.payload?.kind;
  const updated = applyInventoryMutation(current, kind, op.payload || {});
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: updated } };
}

function applyCurrencyOp(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  if (!current) return state;
  const updated = applyCurrencyDelta(current, op.payload?.coins || {}, {
    op_id: op.payload?.deltaOpId || op.opId,
    lamport_clock: op.lamport,
    actor_pubkey: op.actor,
    reason: op.payload?.reason,
  });
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: updated } };
}

function applyLevelUpOp(state, op) {
  const sheetId = op.payload?.sheetId || state.activeSheetId;
  const current = state.sheetsById?.[sheetId];
  if (!current || !op.payload?.plan) return state;
  const updated = applyLevelUp(current, op.payload.plan, { ts: op.ts });
  return { ...state, sheetsById: { ...state.sheetsById, [sheetId]: updated } };
}

function applyNotePin(state, op) {
  const note = state.notesById?.[op.payload?.noteId];
  if (!note) return state;
  const pin = {
    sceneId: String(op.payload?.sceneId || state.activeSceneId || ""),
    floorZ: Math.trunc(Number(op.payload?.floorZ) || 0),
    x: Number(op.payload?.x) || 0,
    y: Number(op.payload?.y) || 0,
  };
  const next = createNoteDoc({ ...note, pin, updatedAt: op.ts });
  return { ...state, notesById: { ...state.notesById, [next.id]: next } };
}

function applyNoteVisibility(state, op) {
  const note = state.notesById?.[op.payload?.noteId];
  if (!note) return state;
  const visibility = ["shared", "gm_only", "player_private"].includes(op.payload?.visibility)
    ? op.payload.visibility
    : note.visibility || "shared";
  const next = createNoteDoc({ ...note, visibility, folder: op.payload?.folder || note.folder, updatedAt: op.ts });
  return { ...state, notesById: { ...state.notesById, [next.id]: next } };
}

/** Apaga a nota (e o alfinete dela no mapa); nota que não existe deixa o estado como está. */
function applyNoteRemove(state, op) {
  const noteId = String(op.payload?.noteId || "");
  if (!state.notesById?.[noteId]) return state;
  const notesById = { ...state.notesById };
  delete notesById[noteId];
  return { ...state, notesById };
}

/** @type {Record<string, (state: object, op: object) => object>} */
export const CAMPAIGN_OP_HANDLERS = {
  CALENDAR_SET: applyCalendarSet,
  CALENDAR_ADVANCE: applyCalendarAdvance,
  INVENTORY_MUTATE: applyInventoryOp,
  CURRENCY_DELTA: applyCurrencyOp,
  LEVEL_UP_APPLY: applyLevelUpOp,
  SHEET_CONDITION_SET: applySheetConditionSet,
  NOTE_PIN: applyNotePin,
  NOTE_VISIBILITY: applyNoteVisibility,
  NOTE_REMOVE: applyNoteRemove,
  ...CHECK_OP_HANDLERS,
};

/** Ops E4 de ficha que o jogador assina só na ficha de que é dono. */
const SHEET_OWNER_OPS = new Set(["INVENTORY_MUTATE", "CURRENCY_DELTA", "LEVEL_UP_APPLY", "SHEET_CONDITION_SET"]);

/**
 * Autorização de ops E4 para jogadores (calendário, alfinete, visibilidade e remoção de nota só GM; inventário, level-up e condição da ficha só o dono dela).
 * @param {object} state Estado.
 * @param {object} op Operação.
 * @param {boolean} isGm Se ator é GM.
 * @returns {boolean}
 */
export function isPlayerAuthorizedForCampaignOp(state, op, isGm) {
  if (isGm) return true;
  const gmOnly = new Set(["CALENDAR_SET", "CALENDAR_ADVANCE", "NOTE_PIN", "NOTE_VISIBILITY", "NOTE_REMOVE", "CHECK_REQUEST", "CHECK_REVEAL"]);
  if (gmOnly.has(op.type)) return false;
  if (SHEET_OWNER_OPS.has(op.type)) {
    const sheetId = op.payload?.sheetId || state.activeSheetId;
    const sheet = state.sheetsById?.[sheetId];
    return Boolean(sheet && isSheetOwner(state, sheetId, op.actor));
  }
  return false;
}
/**
 * Autoriza `NOTE_UPSERT` de jogador: só nota própria e privada, sem segredo do Mestre.
 * Nota nova exige `visibility: "player_private"` e `ownerRouteId === op.actor`; nota existente
 * só é editável pelo dono e permanece `player_private`. Nunca aceita `gmSecretMarkdown`.
 * @param {object} state Estado da campanha.
 * @param {object} op Operação `NOTE_UPSERT` assinada por jogador.
 * @returns {boolean} `true` quando o jogador pode gravar a nota.
 */
export function isPlayerAuthorizedForNoteUpsert(state, op) {
  const incoming = op.payload?.note;
  const actor = String(op.actor || "");
  if (!actor || !incoming || typeof incoming !== "object") return false;
  if (incoming.visibility !== "player_private") return false;
  if (String(incoming.gmSecretMarkdown || "") !== "") return false;
  if (String(incoming.ownerRouteId || actor) !== actor) return false;
  const id = createNoteDoc({ ...incoming }).id;
  const existing = state.notesById?.[id];
  if (!existing) return true;
  return existing.visibility === "player_private" && existing.ownerRouteId === actor;
}
