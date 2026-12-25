/**
 * @file Evolução de nível guiada (E4): marcos imutáveis e ajuste de PV/slots.
 * @module dungeon/vtt-levelup
 */
import { abilityModifier, hasSpellSlots, proficiencyBonus } from "./system-derive.js";
import { getSystemPack } from "./system-pack.js";
import { ensureSheetMeta } from "./vtt-schema.js";

const PRESET_TABLE = Object.freeze({
  libre: { hpGain: 5, slots: {}, profStep: 0 },
  d20_fantasy: { hpGain: 8, slots: { l1: 1 }, profStep: 1 },
  tormenta20: { hpGain: 6, slots: { l1: 1, l2: 0 }, profStep: 1 },
  investigacao: { hpGain: 3, slots: {}, profStep: 0 },
});

/**
 * Bônus de proficiência por nível (d20 simplificado).
 * @param {number} level Nível.
 * @returns {number}
 */
export function proficiencyForLevel(level) {
  return 2 + Math.floor((Math.max(1, Math.trunc(Number(level) || 1)) - 1) / 4);
}

/**
 * Monta plano de subida de nível sem aplicar. Espaços de magia e proficiência só entram no sistema que os tem.
 * @param {object} sheet Ficha CRDT.
 * @param {number} targetLevel Nível alvo.
 * @param {string} [preset="libre"] Preset de campanha.
 * @returns {{ ok: boolean, error?: string, plan?: object }}
 */
export function buildLevelUpPlan(sheet, targetLevel, preset = "libre") {
  const normalized = ensureSheetMeta(sheet);
  const current = Math.max(1, Math.trunc(Number(normalized.attributes_lww?.level) || 1));
  const target = Math.trunc(Number(targetLevel));
  if (target <= current) return { ok: false, error: "O nível alvo deve ser maior que o atual." };
  if (target - current > 1) return { ok: false, error: "Suba um nível por vez no assistente." };
  const table = PRESET_TABLE[preset] || PRESET_TABLE.libre;
  const pack = getSystemPack(normalized.system?.id) || getSystemPack("5e");
  const conMod = abilityModifier(pack, normalized.attributes_lww?.abilities?.con);
  const hpGain = table.hpGain + (preset === "d20_fantasy" ? conMod : 0);
  return {
    ok: true,
    plan: {
      fromLevel: current,
      toLevel: target,
      hpGain: Math.max(1, hpGain),
      slotsDelta: hasSpellSlots(pack) ? { ...table.slots } : {},
      proficiencyBonus: proficiencyBonus(pack, target),
      preset,
      milestoneId: `lvl-${target}-${crypto.randomUUID().slice(0, 8)}`,
    },
  };
}

function pushMilestone(meta, plan, opMeta) {
  const milestones = Array.isArray(meta.level_milestones) ? [...meta.level_milestones] : [];
  if (!milestones.some((m) => m.level === plan.toLevel)) {
    milestones.push({ id: plan.milestoneId, level: plan.toLevel, ts: Number(opMeta.ts) || Date.now(), preset: plan.preset });
  }
  return milestones;
}

/**
 * Sobe o PV máximo pelo ganho do nível. O PV atual sobe junto sem op no livro-razão: a projeção parte do máximo e
 * soma os deltas, então dano já sofrido continua descontado e o ganho entra uma vez só.
 * @param {object} sheet Ficha.
 * @param {object} plan Plano com `hpGain`.
 * @returns {object} Ficha com `pools_base.hp_max` novo.
 */
function withHpGain(sheet, plan) {
  const hpMax = Math.max(1, Number(sheet.pools_base?.hp_max) || 20) + plan.hpGain;
  return { ...sheet, pools_base: { ...sheet.pools_base, hp_max: hpMax } };
}

function withSlotGain(sheet, plan) {
  const slots = sheet.pools_base?.spell_slots_max || {};
  const nextSlots = { ...slots };
  for (const [k, v] of Object.entries(plan.slotsDelta || {})) {
    nextSlots[k] = Math.max(0, (Number(nextSlots[k]) || 0) + Math.trunc(Number(v) || 0));
  }
  return { ...sheet, pools_base: { ...sheet.pools_base, spell_slots_max: nextSlots } };
}

/**
 * Aplica o plano na ficha (marco + PV máximo + espaços + nível). Plano de nível já alcançado é no-op, então reaplicar
 * a mesma op não soma o ganho de novo.
 * @param {object} sheet Ficha.
 * @param {object} plan Plano de `buildLevelUpPlan`.
 * @param {object} [opMeta] Metadados de operação (`ts` do marco).
 * @returns {object} Nova ficha.
 */
export function applyLevelUp(sheet, plan, opMeta = {}) {
  if (!plan?.toLevel) return sheet;
  const base = ensureSheetMeta(sheet);
  if ((Number(base.attributes_lww?.level) || 1) >= plan.toLevel) return base;
  const milestones = pushMilestone(base.sheet_meta, plan, opMeta);
  let next = {
    ...base,
    attributes_lww: { ...base.attributes_lww, level: plan.toLevel },
    sheet_meta: { ...base.sheet_meta, proficiency_bonus: plan.proficiencyBonus || undefined, level_milestones: milestones },
  };
  if (plan.hpGain) next = withHpGain(next, plan);
  return withSlotGain(next, plan);
}