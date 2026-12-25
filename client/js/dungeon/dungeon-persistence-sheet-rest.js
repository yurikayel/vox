/**
 * @file Persistência de condições, Exaustão, Dados de Vida e descansos na ficha. A condição vai por
 * `SHEET_CONDITION_SET` (só a condição e o estado final, aplicados sobre a ficha atual, a mesma op que o Mestre usa pelo
 * token). As demais ações montam a ficha nova (`system_choices` e, nos descansos, os deltas de PV e espaços de magia
 * no `delta_ledger`) e a gravam de uma vez por `SHEET_UPSERT`, para o efeito ser atômico. A matemática está em
 * `system-rest.js`.
 *
 * @module dungeon/dungeon-persistence-sheet-rest
 */
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { rollDiceFormula } from "./dice-engine.js";
import { applySheetResourceDelta } from "./dungeon-state.js";
import { dispatchSheetOp, sheetNotice } from "./dungeon-persistence-sheet-system.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { migrateLegacySheet } from "./system-migrate.js";
import { getSystemPack } from "./system-pack.js";
import { longRestPlan, normalizeRestChoices, shortRestPlan, spendHitDie, toggleCondition } from "./system-rest.js";
import { ensureSheetMeta } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";

function currentSheet(state) {
  if (!state.sheet) return null;
  const base = migrateLegacySheet(ensureSheetMeta(state.sheet));
  const pack = getSystemPack(base.system?.id);
  return pack ? { base, pack } : null;
}

/** Escolhas com o nível e os atributos vivos da ficha (a fonte única, como em `resolveSheetSystem`). */
function liveChoices(base) {
  const attrs = base.attributes_lww || {};
  return { ...base.system_choices, level: attrs.level ?? base.system_choices?.level, abilities: attrs.abilities ?? base.system_choices?.abilities };
}

function withChoices(base, patch) {
  return { ...base, system_choices: { ...base.system_choices, ...patch } };
}

/** Grava a ficha e só então avisa (`notice`: frases de `sheetNotice`). */
async function commit(state, sheet, opts, notice) {
  const updated = ensureSheetMeta(sheet);
  const res = await dispatchSheetOp(state, "SHEET_UPSERT", { sheet: updated, setActive: true }, { store: opts.store || getDefaultVttStore() });
  if (notice) state.campaignNotice = sheetNotice(state, notice);
  return res;
}

/** Acrescenta os deltas ao `delta_ledger` da ficha dada, pelo mesmo caminho dos botões de PV. */
function withLedger(base, deltas, reason) {
  const holder = { sheet: base };
  for (const d of deltas) applySheetResourceDelta(holder, d.pool, d.delta, reason);
  return holder.sheet;
}

/**
 * Liga ou desliga uma condição da ficha por `SHEET_CONDITION_SET`, sem regravar a ficha inteira: um dano que o Mestre
 * aplicou e ainda não chegou a esta tela continua valendo. No mapa, a condição aparece para toda a mesa.
 * @param {object} state Estado da sessão.
 * @param {string} conditionId Id da condição do pacote.
 * @param {{store?: object}} [opts] Opções.
 * @returns {Promise<object|undefined>} Campanha atualizada (nada sem ficha, sem pacote ou com id fora da lista).
 */
export async function toggleSheetCondition(state, conditionId, opts = {}) {
  const cur = currentSheet(state);
  if (!cur?.pack.conditions?.some((c) => c.id === conditionId)) return undefined;
  const on = toggleCondition(cur.pack, cur.base.system_choices, conditionId).includes(conditionId);
  const payload = { sheetId: cur.base.character_id, conditionId, on };
  return dispatchCampaignOp(state, "SHEET_CONDITION_SET", payload, { store: opts.store || getDefaultVttStore() });
}

/**
 * Sobe ou desce a Exaustão em `step` níveis (limitada a 0..máximo do pacote).
 * @param {object} state Estado da sessão.
 * @param {number} step Passo (+1 ou −1).
 * @param {{store?: object}} [opts] Opções.
 * @returns {Promise<object|undefined>} Campanha atualizada.
 */
export async function stepSheetExhaustion(state, step, opts = {}) {
  const cur = currentSheet(state);
  if (!cur) return undefined;
  const { exhaustion } = normalizeRestChoices(cur.pack, cur.base.system_choices);
  const max = cur.pack.formulas.exhaustion.max;
  return commit(state, withChoices(cur.base, { exhaustion: Math.max(0, Math.min(max, exhaustion + Math.trunc(Number(step) || 0))) }), opts);
}

/**
 * Gasta um Dado de Vida: rola o dado digitado pelo jogador, soma o modificador de CON e cura (PV nunca passam do máximo).
 * @param {object} state Estado da sessão.
 * @param {{store?: object, roll?: number}} [opts] Opções; `roll` fixa o resultado do dado (testes).
 * @returns {Promise<object|undefined>} Campanha atualizada; sem Dado de Vida, avisa em `state.rollError` e não grava.
 */
export async function spendSheetHitDie(state, opts = {}) {
  const cur = currentSheet(state);
  if (!cur) return undefined;
  const choices = liveChoices(cur.base);
  const roll = opts.roll ?? rollDiceFormula(`1d${normalizeRestChoices(cur.pack, choices).hitDie}`).total;
  const out = spendHitDie(cur.pack, choices, roll);
  if (!out.ok) { state.rollError = out.error; return undefined; }
  state.rollError = "";
  const sheet = out.heal > 0 ? withLedger(cur.base, [{ pool: "hp_current", delta: out.heal }], "Dado de Vida") : cur.base;
  const notice = { saved: `Dado de Vida: +${out.heal} de Vida.`, asked: `o Dado de Vida cura ${out.heal}` };
  return commit(state, withChoices(sheet, { hitDiceSpent: out.hitDiceSpent }), opts, notice);
}

/**
 * Descanso longo: PV e espaços de magia ao máximo, Dados de Vida de volta, Exaustão −1 e testes contra a morte zerados.
 * @param {object} state Estado da sessão.
 * @param {{store?: object}} [opts] Opções.
 * @returns {Promise<object|undefined>} Campanha atualizada.
 */
export async function longRestSheet(state, opts = {}) {
  const cur = currentSheet(state);
  if (!cur) return undefined;
  const pools = projectCharacterPools(cur.base.pools_base, cur.base.delta_ledger).pools;
  const plan = longRestPlan(cur.pack, liveChoices(cur.base), { pools, base: cur.base.pools_base });
  const { hitDiceSpent, exhaustion, deathSaves } = plan.choices;
  return commit(state, withChoices(withLedger(cur.base, plan.deltas, "Descanso longo"), { hitDiceSpent, exhaustion, deathSaves }), opts,
    { saved: "Descanso longo concluído.", asked: "o descanso longo vale" });
}

/**
 * Descanso curto: os testes contra a morte zeram só se os PV estão acima de 0 (a cura vem de `spendSheetHitDie`).
 * @param {object} state Estado da sessão.
 * @param {{store?: object}} [opts] Opções.
 * @returns {Promise<object|undefined>} Campanha atualizada.
 */
export async function shortRestSheet(state, opts = {}) {
  const cur = currentSheet(state);
  if (!cur) return undefined;
  const hp = projectCharacterPools(cur.base.pools_base, cur.base.delta_ledger).pools.hp_current;
  return commit(state, withChoices(cur.base, { deathSaves: shortRestPlan(liveChoices(cur.base), hp).deathSaves }), opts,
    { saved: "Descanso curto concluído.", asked: "o descanso curto vale" });
}
