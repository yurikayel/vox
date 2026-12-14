/**
 * @file Sub-redutor `SHEET_CONDITION_SET`: marca ou desmarca uma condição da lista do sistema na ficha, aplicada sobre a
 * ficha que o estado tem na hora. A op leva só `{sheetId, conditionId, on}`, nunca a ficha inteira, então não desfaz
 * uma edição do dono (PV, inventário, testes contra a morte) que chegou antes dela. Vale para o Mestre e para o dono da
 * ficha (`vtt-campaign-reducer.js`). `on` diz o estado final, então repetir a op dá o mesmo resultado.
 * @module dungeon/vtt-sheet-condition
 */
import { migrateLegacySheet } from "./system-migrate.js";
import { sheetConditionState } from "./token-ficha.js";

/** Lista de ids marcados depois da op, na ordem em que foram marcados. */
function nextMarks(marked, conditionId, on) {
  if (!on) return marked.filter((id) => id !== conditionId);
  return marked.includes(conditionId) ? marked : [...marked, conditionId];
}

/**
 * Aplica `SHEET_CONDITION_SET` na ficha alvo (`payload.sheetId` ou a ativa). Ficha que não existe, sistema sem lista de
 * condições ou id fora dessa lista deixam o estado como está.
 * @param {object} state Estado da campanha.
 * @param {{payload?: {sheetId?: string, conditionId?: string, on?: boolean}}} op Operação.
 * @returns {object} Estado com a ficha atualizada, ou o mesmo estado.
 */
export function applySheetConditionSet(state, op) {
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
