/**
 * @file Persistência das escolhas do pacote de sistema na ficha: o que o painel Editar grava (`system`,
 * `system_choices`, Deslocamento) e as marcas dos testes contra a morte. Tudo passa por `SHEET_UPSERT`;
 * derivado nenhum é gravado. Também diz a verdade sobre a gravação da ficha: "salva" só depois de gravar, e o motivo e o
 * que fazer quando o aparelho não gravou.
 *
 * @module dungeon/dungeon-persistence-sheet-system
 */
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { markDeathSave, normalizeChoices } from "./system-derive.js";
import { getSystemPack } from "./system-pack.js";
import { validHitDie } from "./system-rest.js";
import { liveTrainedSkills, migrateLegacySheet } from "./system-migrate.js";
import { actionsForSystem, ensureSheetMeta } from "./vtt-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";

/** Motivo e primeiro passo, em português, para o erro da gravação. */
function notSavedReason(err) {
  if (err?.name === "QuotaExceededError") return "O armazenamento deste aparelho está cheio. Libere espaço";
  if (err instanceof DOMException || /IndexedDB|banco local/.test(err?.message)) {
    return "O navegador não deixou gravar. Saia da janela anônima ou permita que o site guarde dados";
  }
  return `${err?.message || "Erro na gravação."} Confira se a campanha ainda está no Acampamento`;
}

/**
 * O que fazer quando a ficha não foi gravada. A recusa da própria mesa já vem explicada em português e com `code` de
 * texto; o erro do navegador (disco cheio, gravação bloqueada) vem técnico, às vezes em inglês, e é trocado aqui.
 * @param {Error} err Erro da gravação.
 * @param {string} retry Como tentar de novo.
 * @returns {Error} Erro com mensagem para a tela (`cause`: o original).
 */
function sheetSaveError(err, retry) {
  if (typeof err?.code === "string") return err;
  return new Error(`A ficha não foi salva. ${notSavedReason(err)} e ${retry}`, { cause: err });
}

/**
 * Despacha uma op de ficha e, se o aparelho não gravou, falha com um texto que a pessoa entende.
 * @param {object} state Estado da sessão.
 * @param {string} type Tipo da op (`SHEET_UPSERT`, `INVENTORY_MUTATE`, `LEVEL_UP_APPLY`, ...).
 * @param {object} payload Carga da op.
 * @param {{store?: object, retry?: string}} [opts] Store e a frase de como tentar de novo.
 * @returns {Promise<object>} O mesmo de `dispatchCampaignOp`.
 * @throws {Error} Ficha não gravada, com o motivo e o que fazer.
 */
export async function dispatchSheetOp(state, type, payload, { store, retry = "tente de novo." } = {}) {
  try {
    return await dispatchCampaignOp(state, type, payload, { store });
  } catch (err) {
    throw sheetSaveError(err, retry);
  }
}

/**
 * Aviso de uma mudança da ficha que deu certo, nos três casos: gravada neste aparelho, à espera do Mestre (jogador na
 * mesa de outra pessoa) ou só nesta tela (sem campanha aberta). Só o primeiro afirma que gravou.
 * @param {object} state Estado da sessão.
 * @param {{saved: string, asked: string, local?: string}} text `saved`: frase de quando gravou; `asked`: o que acontece
 *   quando o Mestre aceitar; `local`: frase sem campanha, se `saved` não servir.
 * @returns {string} Texto para `state.campaignNotice`.
 */
export function sheetNotice(state, { saved, asked, local = saved }) {
  if (state.joinMode === "p2p_player") return `Quando o Mestre aceitar, ${asked}.`;
  if (!state.campaignId && !state.syncPeer) return `${local} Vale só nesta tela: para guardar, crie uma campanha no Acampamento.`;
  return saved;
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
export function inventoryNotice(kind, payload, removedLabel) {
  const added = String(payload?.label ?? "").trim();
  if (kind === "add" && added) return { saved: `Item "${added}" adicionado à mochila.`, asked: `o item "${added}" entra na mochila` };
  if (kind === "remove" && removedLabel) return { saved: `Item "${removedLabel}" removido.`, asked: `o item "${removedLabel}" sai da mochila` };
  return { saved: "Mochila atualizada.", asked: "a mochila muda" };
}

/**
 * Frases do nível confirmado, para `sheetNotice`.
 * @param {{toLevel: number, hpGain: number, proficiencyBonus: number}} plan Plano da subida de nível.
 * @returns {{saved: string, asked: string}} Frases.
 */
export function levelUpNotice(plan) {
  return {
    saved: `Nível ${plan.toLevel} alcançado (+${plan.hpGain} de Vida máxima${plan.proficiencyBonus ? ` · proficiência +${plan.proficiencyBonus}` : ""}).`,
    asked: `o nível ${plan.toLevel} vale`,
  };
}

/**
 * Esquece o que ficou digitado no painel Editar de uma ficha e, se ela está na tela, os avisos dele: a ficha foi trocada
 * por um arquivo ou a pessoa descartou.
 * @param {object} state Estado da sessão.
 * @param {string} [sheetId] Ficha do rascunho (padrão: a da tela).
 * @returns {object} O mesmo estado.
 */
export function dropSheetDraft(state, sheetId = state.sheet?.character_id) {
  state.sheetDrafts?.delete(sheetId);
  if (sheetId !== state.sheet?.character_id) return state;
  return Object.assign(state, { sheetEditDraft: null, sheetEditIssues: [] });
}

/** Guarda o que foi digitado para a ficha dele, que pode já não ser a da tela. */
function keepSheetDraft(state, draft) {
  if (state.sheet?.character_id === draft.sheetId) state.sheetEditDraft = draft;
  else (state.sheetDrafts ||= new Map()).set(draft.sheetId, draft);
}

/**
 * Grava a ficha do painel Editar e avisa o que de fato aconteceu. Sem gravar, o que foi digitado volta para o formulário
 * (`state.sheetEditDraft`), a não ser que a pessoa já tenha aberto outra campanha.
 * @param {object} state Estado da sessão.
 * @param {object} sheet Ficha já com os campos editados.
 * @param {object} patch Campos como foram digitados.
 * @param {object} store Store da mesa.
 * @returns {Promise<object>} Campanha atualizada, ou a op enviada ao Mestre.
 * @throws {Error} Ficha não gravada, com o motivo e o que fazer.
 */
export async function saveSheetEdit(state, sheet, patch, store) {
  const { campaignId } = state;
  try {
    const retry = "toque em Salvar Ficha de novo: o que você digitou continua aqui.";
    const res = await dispatchSheetOp(state, "SHEET_UPSERT", { sheet, setActive: true }, { store, retry });
    const { name } = sheet.attributes_lww;
    state.campaignNotice = sheetNotice(state, { saved: `Ficha salva: "${name}".`, asked: `a ficha "${name}" muda`, local: `A ficha "${name}" mudou.` });
    return res;
  } catch (err) {
    if (state.campaignId === campaignId) keepSheetDraft(state, { ...patch, sheetId: sheet.character_id });
    throw err;
  }
}

const ABILITY_KEYS = Object.freeze(["str", "dex", "con", "int", "wis", "cha"]);

/** Número digitado: só número ou texto não vazio vale; `null`, texto em branco, booleano e lista não são valor (`NaN`). */
function abilityNumber(raw) {
  if (typeof raw === "number") return raw;
  return typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
}

/**
 * Atributos da ficha com os valores editados no painel (FOR–CAR): valor inválido ou ausente mantém o atual,
 * e o resultado fica entre 1 e 30. Com `abilityShift` no patch (Tormenta20), o digitado é o valor do livro.
 * @param {object} [baseAbilities] Atributos vivos da ficha.
 * @param {object} patch Campos do painel Editar (`str`, `dex`, `con`, `int`, `wis`, `cha`).
 * @returns {object} Novo objeto de atributos.
 */
export function mergePatchedAbilities(baseAbilities, patch) {
  const ab = { ...(baseAbilities || {}) };
  for (const key of ABILITY_KEYS) {
    const num = abilityNumber(patch[key]);
    if (Number.isFinite(num)) {
      ab[key] = Math.max(1, Math.min(30, Math.trunc(num) + (patch.abilityShift || 0)));
    }
  }
  return ab;
}

/** Lista vinda do formulário só substitui a atual quando o painel a enviou (array); senão fica como estava. */
function listOr(patchList, current) {
  return Array.isArray(patchList) ? patchList : current;
}

/**
 * `system` e `system_choices` a gravar ao salvar a ficha: sistema escolhido (ou o atual), atributos editados,
 * perícias treinadas relidas das ações vivas, salvaguardas treinadas e especialização (só em perícia treinada).
 * Sistema desconhecido é ignorado.
 * @param {object} base Ficha migrada.
 * @param {object} patch Campos do painel Editar (`system`, `proficientSaves`, `expertSkills`, `hitDie`; Dado de Vida inválido é ignorado).
 * @param {object} abilities Atributos já mesclados.
 * @returns {{system: object, system_choices: object}} Campos a mesclar na ficha.
 */
export function systemFieldsForSave(base, patch, abilities) {
  const pack = getSystemPack(patch.system) || getSystemPack(base.system?.id);
  const prev = base.system_choices || {};
  const trained = pack ? liveTrainedSkills(pack, base) : prev.proficientSkills;
  const next = { ...prev, abilities, proficientSkills: trained };
  next.proficientSaves = listOr(patch.proficientSaves, prev.proficientSaves);
  next.expertSkills = listOr(patch.expertSkills, prev.expertSkills);
  const die = validHitDie(patch.hitDie);
  if (die !== null) next.hitDie = die;
  const choices = pack ? { ...next, ...pickNormalized(pack, next) } : next;
  return { system: pack ? { id: pack.id, version: pack.version } : base.system, system_choices: choices, ...metaForSystem(base, pack) };
}

/** Na troca de sistema, a proficiência guardada era a da regra antiga: sai, e vale a do pacote novo pelo nível. */
function metaForSystem(base, pack) {
  if (!pack || !base.system?.id || pack.id === base.system.id) return {};
  const meta = base.sheet_meta || {};
  return { sheet_meta: { ...meta, proficiency_bonus: undefined, clickable_actions: actionsForSystem(meta.clickable_actions || [], base.system.id, pack.id) } };
}

function pickNormalized(pack, choices) {
  const { proficientSaves, expertSkills } = normalizeChoices(pack, choices);
  return { proficientSaves, expertSkills };
}

/**
 * Deslocamento em pés a gravar em `attributes_lww.speed_ft`; sem valor válido mantém o atual.
 * @param {object} attrs Atributos vivos da ficha.
 * @param {unknown} speedFt Valor do formulário.
 * @returns {object} Atributos com `speed_ft` atualizado (limitado a 0..200).
 */
export function withSpeed(attrs, speedFt) {
  if (speedFt === undefined || speedFt === "" || !Number.isFinite(Number(speedFt))) return attrs;
  return { ...attrs, speed_ft: Math.max(0, Math.min(200, Math.trunc(Number(speedFt)))) };
}

/**
 * Registra uma marca de teste contra a morte (sucesso, falha) ou zera, em `system_choices.deathSaves`.
 * @param {object} state Estado da sessão.
 * @param {"success"|"failure"|"reset"} kind Marca.
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<object|undefined>} Campanha atualizada (nada se não há ficha ou pacote).
 */
export async function markSheetDeathSave(state, kind, opts = {}) {
  if (!state.sheet) return undefined;
  const base = migrateLegacySheet(ensureSheetMeta(state.sheet));
  const pack = getSystemPack(base.system?.id);
  if (!pack) return undefined;
  const deathSaves = markDeathSave(pack, base.system_choices?.deathSaves, kind);
  const updated = ensureSheetMeta({ ...base, system_choices: { ...base.system_choices, deathSaves } });
  return dispatchCampaignOp(state, "SHEET_UPSERT", { sheet: updated, setActive: true }, { store: opts.store || getDefaultVttStore() });
}
