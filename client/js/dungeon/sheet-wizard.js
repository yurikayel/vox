/**
 * @file Núcleo do assistente de criar ficha (docs/specs/assistente-ficha-v0.md): estado do rascunho em memória,
 * validação por passo e gravação num único `SHEET_UPSERT`. Nada é gravado antes do resumo. Reaproveita as
 * validações do painel Editar e o mesmo caminho do import `.voxchar` (`checkVoxchar` + `buildImportedSheet`).
 * Pergunta o sistema: 5e e Tormenta20, cada um com os seus passos e campos (`WIZARD_SYSTEMS`). Só entra sistema que a
 * ficha rola de verdade (`listPlayableSystemIds`); GURPS fica fora até a ficha rolar 3d6.
 * Carregado sob demanda (`import()`), fora do precache.
 *
 * @module dungeon/sheet-wizard
 */
import { validateSheetEdit } from "./sheet-edit-validate.js";
import { checkVoxchar, VOXCHAR_FORMAT, VOXCHAR_LIMITS } from "./voxchar-check.js";
import { buildImportedSheet, freshSheet } from "./voxchar.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { DEFAULT_HIT_DIE, validHitDie } from "./system-rest.js";
import { getSystemPack, listPlayableSystemIds } from "./system-pack.js";
import { RESERVE_CAP } from "./sheet-reserves.js";
import { poolKeys } from "./voxchar-pools.js";
import { ensureSheetMeta } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";

/** Sistema padrão do assistente (quando nada foi escolhido ou o escolhido não é oferecido). */
export const WIZARD_SYSTEM_ID = "5e";

const STEP_TITLES = { who: "Quem é", abilities: "Atributos", skills: "Perícias", saves: "Salvaguardas", defense: "Defesa e movimento", items: "Equipamento", summary: "Resumo" };

/**
 * Passos e nomes de cada sistema do assistente. `expertise`: tem especialização em perícia; `pools`: pergunta os
 * máximos de PV e das reservas do pacote (PM); `derivedExtras`: o resumo mostra proficiência e percepção passiva;
 * `abilityBonus`: o passo Atributos pede o valor do livro (o bônus, 0 = média) e grava bônus + base do pacote.
 * @type {Readonly<Object<string, {label: string, steps: string[], ancestry: string, defenseTitle?: string, expertise: boolean, pools: boolean, derivedExtras: boolean, abilityBonus: boolean}>>}
 */
export const WIZARD_SYSTEMS = Object.freeze({
  "5e": Object.freeze({ label: "5e", steps: Object.freeze(["who", "abilities", "skills", "saves", "defense", "items", "summary"]), ancestry: "Ancestralidade", expertise: true, pools: false, derivedExtras: true, abilityBonus: false }),
  t20: Object.freeze({ label: "Tormenta20", steps: Object.freeze(["who", "abilities", "skills", "defense", "items", "summary"]), ancestry: "Raça", defenseTitle: "Defesa, Vida e PM", expertise: false, pools: true, derivedExtras: false, abilityBonus: true }),
});

/** Faixa do valor do livro nos sistemas que pedem o bônus do atributo (Tormenta20). */
export const WIZARD_BONUS_RANGE = Object.freeze({ min: -5, max: 10 });

/** Limite de texto de nome, classe e ancestralidade. */
export const WIZARD_TEXT_MAX = 60;

const ENC = new TextEncoder();
const ABILITY_IDS = ["str", "dex", "con", "int", "wis", "cha"];
const STEP_FIELDS = {
  who: ["sheetName", "className", "ancestry"],
  abilities: ["str", "dex", "con", "int", "wis", "cha"],
  skills: ["skill", "expertSkill"],
  saves: ["saveProf"],
  defense: ["armorClass", "speedFt", "hitDie", "hp_max", "mp_max"],
  items: ["item"],
};

/**
 * Sistemas oferecidos pelo assistente, na ordem: os que têm passos aqui e que a ficha rola de verdade.
 * @returns {string[]} Ids (hoje `5e` e `t20`).
 */
export function wizardSystemIds() {
  return listPlayableSystemIds().filter((id) => Object.hasOwn(WIZARD_SYSTEMS, id));
}

/**
 * Sistema válido para o assistente: o pedido, se é oferecido; senão o padrão. Valor forjado (ex.: GURPS) vira 5e.
 * @param {unknown} id Id pedido.
 * @returns {string} Id oferecido.
 */
export function pickWizardSystem(id) {
  return wizardSystemIds().includes(String(id)) ? String(id) : WIZARD_SYSTEM_ID;
}

/**
 * Configuração do sistema do assistente (passos e nomes).
 * @param {unknown} id Id do sistema.
 * @returns {object} Entrada de `WIZARD_SYSTEMS` (a do padrão se o id não é oferecido).
 */
export function wizardSystem(id) {
  return WIZARD_SYSTEMS[pickWizardSystem(id)];
}

/**
 * Títulos dos passos do Guiado de um sistema, na ordem.
 * @param {unknown} id Id do sistema.
 * @returns {string[]} Títulos ("Quem é", "Atributos"…).
 */
export function wizardSteps(id) {
  const sys = wizardSystem(id);
  return sys.steps.map((key) => (key === "defense" && sys.defenseTitle) || STEP_TITLES[key]);
}

/** Passos do Guiado da 5e, na ordem (compatibilidade: o assistente começa na 5e). */
export const WIZARD_STEPS = Object.freeze(wizardSteps(WIZARD_SYSTEM_ID));

/**
 * Chave do passo (`who`, `abilities`, `skills`, `saves`, `defense`, `items`, `summary`) pelo número, no sistema dado.
 * @param {unknown} id Id do sistema.
 * @param {number} step Passo, a partir de 1.
 * @returns {string} Chave, ou vazio fora da lista.
 */
export function stepKey(id, step) {
  return wizardSystem(id).steps[step - 1] || "";
}

function defaultPools(pack) {
  return Object.fromEntries(poolKeys(pack).map(({ key }) => [key, key === "hp_max" ? 20 : 0]));
}

/**
 * Rascunho novo do Guiado, com os padrões do sistema.
 * @param {string} [systemId] Sistema da ficha; não oferecido vira o padrão.
 * @returns {object} Rascunho (`systemId`, `name`, `abilities`, `items`, `pools`…), só em memória.
 */
export function createDraft(systemId = WIZARD_SYSTEM_ID) {
  const id = pickWizardSystem(systemId);
  return {
    systemId: id, name: "", class_name: "", ancestry: "",
    abilities: Object.fromEntries(ABILITY_IDS.map((k) => [k, WIZARD_SYSTEMS[id].abilityBonus ? 0 : 10])),
    proficientSkills: [], expertSkills: [], proficientSaves: [],
    armor_class: 10, speed_ft: 30, hitDie: String(DEFAULT_HIT_DIE), items: [],
    pools: WIZARD_SYSTEMS[id].pools ? defaultPools(getSystemPack(id)) : {},
  };
}

/**
 * Estado inicial do assistente (`state.sheetWizard`).
 * @returns {{mode: string, step: number, draft: object, issues: Array, confirmCancel: boolean}} Estado, sem modo escolhido.
 */
export function createWizard() {
  return { mode: "", step: 1, draft: createDraft(), issues: [], confirmCancel: false };
}

function textIssues(draft) {
  const too = (field, label, v) => (String(v ?? "").length > WIZARD_TEXT_MAX ? { field, message: `${label}: no máximo ${WIZARD_TEXT_MAX} caracteres (tem ${String(v).length}).` } : null);
  const ancestry = wizardSystem(draft.systemId).ancestry;
  return [too("sheetName", "Nome", draft.name), too("className", "Classe / Título", draft.class_name), too("ancestry", ancestry, draft.ancestry)].filter(Boolean);
}

/** Máximos de PV e reservas do rascunho: inteiros; PV de 1 e reserva de 0 até `RESERVE_CAP`. */
function poolIssues(draft, pack) {
  if (!wizardSystem(draft.systemId).pools) return [];
  return poolKeys(pack).flatMap(({ key, label }) => {
    const min = key === "hp_max" ? 1 : 0;
    const n = Number(draft.pools?.[key]);
    const ok = String(draft.pools?.[key] ?? "").trim() !== "" && Number.isInteger(n) && n >= min && n <= RESERVE_CAP;
    return ok ? [] : [{ field: key, message: `${label}: use um número inteiro entre ${min} e ${RESERVE_CAP}.` }];
  });
}

/** Troca o nome genérico "CA" pelo do sistema (Defesa, no Tormenta20) nos avisos que vêm do painel Editar. */
function withSystemNames(issues, pack) {
  const ac = pack.labels?.armorClass || "CA";
  return issues.map((i) => (i.field === "armorClass" ? { ...i, message: i.message.replace(/^CA:/, `${ac}:`) } : i));
}

function itemIssues(items, pack) {
  const kinds = pack.formulas.armor?.kinds || {};
  return items.flatMap((it, i) => {
    const at = `Item ${i + 1}`;
    const qty = Number(it.qty);
    const w = Number(it.weightLb);
    return [
      !String(it.label ?? "").trim() || String(it.label).length > 80 ? `${at}: o nome é obrigatório e vai até 80 caracteres.` : null,
      !Number.isInteger(qty) || qty < 1 || qty > VOXCHAR_LIMITS.qty ? `${at}: quantidade deve ser um inteiro de 1 a ${VOXCHAR_LIMITS.qty}.` : null,
      !Number.isFinite(w) || w < 0 || w > VOXCHAR_LIMITS.weight ? `${at}: peso deve ficar entre 0 e ${VOXCHAR_LIMITS.weight} lb.` : null,
      it.armorKind && !kinds[it.armorKind] ? `${at}: tipo de armadura desconhecido neste sistema.` : null,
    ].filter(Boolean).map((message) => ({ field: "item", message }));
  });
}

function listIssues(draft, pack) {
  const skills = new Set(pack.skills.map((s) => s.id));
  return draft.proficientSkills.filter((id) => !skills.has(id)).map((id) => ({ field: "skill", message: `Perícia: "${id}" não existe neste sistema.` }));
}

/** Valor do livro de cada atributo (sistemas com `abilityBonus`): inteiro de -5 a +10, nunca em branco. */
function bonusIssues(draft, pack) {
  if (!wizardSystem(draft.systemId).abilityBonus) return [];
  const { min, max } = WIZARD_BONUS_RANGE;
  return pack.abilities.flatMap(({ id, label }) => {
    const raw = String(draft.abilities?.[id] ?? "").trim();
    const ok = raw !== "" && Number.isInteger(Number(raw)) && Number(raw) >= min && Number(raw) <= max;
    return ok ? [] : [{ field: id, message: `${label || id}: use o valor do livro, um número inteiro de ${min} a +${max} (0 é a média).` }];
  });
}

/**
 * Valores guardados dos atributos do rascunho, em número: o digitado, ou bônus + base do pacote quando o sistema pede o
 * valor do livro (no Tormenta20, 2 vira 12).
 * @param {object} draft Rascunho.
 * @param {object} pack Pacote de sistema.
 * @returns {Object<string, number>} Atributos (`str`…`cha`).
 */
export function draftAbilityScores(draft, pack) {
  const shift = wizardSystem(draft.systemId).abilityBonus ? pack.formulas.modifier.base : 0;
  return Object.fromEntries(Object.entries(draft.abilities).map(([k, v]) => [k, Number(v) + shift]));
}

function newRuleIssues(draft) {
  const hitDie = validHitDie(draft.hitDie) === null ? [{ field: "hitDie", message: "Dado de Vida: use d4, d6, d8, d10 ou d12." }] : [];
  return [...textIssues(draft), ...hitDie];
}

function editPatch(draft, pack) {
  const speed = pack.formulas.speed ? { speedFt: draft.speed_ft } : {};
  const abilities = wizardSystem(draft.systemId).abilityBonus ? {} : draft.abilities;
  return { name: draft.name, armor_class: draft.armor_class, ...speed, proficientSaves: draft.proficientSaves, expertSkills: draft.expertSkills, ...abilities };
}

/**
 * Valida os campos de um passo: as regras do painel Editar mais as regras novas do assistente, no sistema do rascunho.
 * @param {number} step Passo, a partir de 1 (a ordem depende do sistema; veja `wizardSteps`).
 * @param {object} draft Rascunho (`draft.systemId` diz o sistema; sem ele, 5e).
 * @returns {Array<{field: string, message: string}>} Avisos do passo (vazio = pode avançar).
 */
export function validateStep(step, draft) {
  const pack = getSystemPack(pickWizardSystem(draft.systemId));
  const fields = STEP_FIELDS[stepKey(draft.systemId, step)] || [];
  const base = validateSheetEdit(editPatch(draft, pack), { pack, trainedSkills: draft.proficientSkills }).issues;
  const extra = [...newRuleIssues(draft), ...listIssues(draft, pack), ...itemIssues(draft.items, pack), ...poolIssues(draft, pack), ...bonusIssues(draft, pack)];
  return withSystemNames([...base, ...extra], pack).filter((i) => fields.includes(i.field));
}

/**
 * Primeiro passo antes do resumo com aviso, para voltar a ele quando o resumo revalida.
 * @param {object} draft Rascunho.
 * @returns {{step: number, issues: Array}|null} Passo e avisos, ou `null` se o rascunho está válido.
 */
export function firstInvalidStep(draft) {
  const last = wizardSystem(draft.systemId).steps.length - 1;
  for (let step = 1; step <= last; step += 1) {
    const issues = validateStep(step, draft);
    if (issues.length) return { step, issues };
  }
  return null;
}

function itemsToOrset(items) {
  return Object.fromEntries(items.map((it, i) => [`w${i}`, {
    id: `w${i}`, label: String(it.label).trim(), qty: Number(it.qty), weightLb: Number(it.weightLb),
    ...(it.armorKind ? { armor: { kind: it.armorKind, ac: Math.trunc(Number(it.armorAc) || 0) } } : {}),
  }]));
}

/**
 * Converte o rascunho num documento no formato `.voxchar`, para passar pelo mesmo `checkVoxchar` do import. O que vem
 * do formulário chega como texto; atributos, CA e Deslocamento viram número aqui (o valor do livro do Tormenta20 vira
 * bônus + 10, o valor guardado).
 * @param {object} draft Rascunho validado.
 * @param {object} pack Pacote de sistema.
 * @returns {object} Documento `.voxchar` (sem identidade, sem estado de jogo).
 */
export function draftToDoc(draft, pack) {
  const speed = pack.formulas.speed ? Number(draft.speed_ft) : undefined;
  const abilities = draftAbilityScores(draft, pack);
  const attrs = { name: draft.name.trim(), ancestry: draft.ancestry.trim(), class_name: draft.class_name.trim(), level: 1, armor_class: Number(draft.armor_class), speed_ft: speed, abilities };
  const hitDie = pack.formulas.hitDice ? validHitDie(draft.hitDie) : undefined;
  const choices = { level: 1, abilities: { ...abilities }, proficientSkills: draft.proficientSkills, expertSkills: draft.expertSkills, proficientSaves: draft.proficientSaves, speedFt: speed, hitDie };
  return {
    kind: "voxchar", format: VOXCHAR_FORMAT, system: { id: pack.id, version: pack.version }, exportedAt: new Date().toISOString(),
    sheet: { attributes_lww: attrs, system_choices: choices, inventory_orset: itemsToOrset(draft.items), sheet_meta: {}, ...draftPools(draft) },
  };
}

/** Máximos de PV e reservas do rascunho como `pools_base` do `.voxchar` (só no sistema que os pergunta). */
function draftPools(draft) {
  if (!wizardSystem(draft.systemId).pools) return {};
  return { pools_base: Object.fromEntries(Object.entries(draft.pools || {}).map(([k, v]) => [k, Number(v)])) };
}

async function upsert(state, sheet, opts) {
  await dispatchCampaignOp(state, "SHEET_UPSERT", { sheet, setActive: true }, { store: opts.store || getDefaultVttStore() });
  state.campaignNotice = `Ficha "${sheet.attributes_lww.name}" criada. Ajuste o resto em Editar Dados da Ficha.`;
}

/**
 * Grava a ficha do Guiado num único `SHEET_UPSERT`, depois de revalidar tudo com o mesmo `checkVoxchar` do import.
 * @param {object} state Estado da sessão.
 * @param {object} draft Rascunho.
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<{ok: boolean, step?: number, issues?: Array}>} Resultado; em recusa, o passo e os avisos.
 */
export async function finishGuided(state, draft, opts = {}) {
  const bad = firstInvalidStep(draft);
  if (bad) return { ok: false, ...bad };
  const pack = getSystemPack(pickWizardSystem(draft.systemId));
  const checked = checkVoxchar(ENC.encode(JSON.stringify(draftToDoc(draft, pack))));
  if (!checked.ok) return { ok: false, step: 7, issues: checked.issues.map((message) => ({ field: "resumo", message })) };
  await upsert(state, buildImportedSheet(state, checked.doc, checked.pack), opts);
  return { ok: true };
}

/**
 * Grava a ficha do Rápido: só o nome; o resto vem dos padrões da ficha nova (`createCharacterSheetDoc`).
 * @param {object} state Estado da sessão.
 * @param {string} name Nome digitado.
 * @param {{store?: object, systemId?: string}} [opts] Opções (`store`; `systemId`, que vira 5e se não for oferecido).
 * @returns {Promise<{ok: boolean, issues?: Array}>} Resultado; nome inválido não grava nada.
 */
export async function finishQuick(state, name, opts = {}) {
  const draft = { ...createDraft(opts.systemId), name };
  const issues = [...validateSheetEdit({ name }).issues.filter((i) => i.field === "sheetName"), ...textIssues(draft).filter((i) => i.field === "sheetName")];
  if (issues.length) return { ok: false, issues };
  const pack = getSystemPack(draft.systemId);
  const fresh = freshSheet(state);
  const sheet = ensureSheetMeta({ ...fresh, attributes_lww: { ...fresh.attributes_lww, name: name.trim() }, system: { id: pack.id, version: pack.version } });
  await upsert(state, sheet, opts);
  return { ok: true };
}
