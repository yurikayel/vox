/**
 * @file Regras travadas de proposta de governança e convocação de assembleia: o formato aceito na entrada e a conta das
 * regras que a apuração usa. Carregado por `import()` em `post-supersede.js`, só quando chega uma proposta ou convocação,
 * para a conta não pesar no boot.
 *
 * - Números de regra só como inteiro finito `>= 0` ou dígitos (o prazo da proposta só como número); pauta e ritual
 *   só como texto ({@link hasMalformedLockedRules}). Proposta sem `createdAt` e convocação sem `eventAt` não entram
 *   ({@link lacksLockedAnchor}).
 * - A trava compara as regras efetivas ({@link effectiveLockedRules}): proposta como `computeTally`, convocação como
 *   `buildAssemblyBundleFromPosts`, com o título como item único numa assembleia sem pauta.
 *
 * - A lista de ids apagados não perde, acima do teto, um id que ainda tem lápide ({@link noteDeletedId}).
 *
 * @module vote-locked-rules
 */

import { LOCKED_DELETED_KEY, readLockedDeleted } from "./post-supersede.js";

/** Só `number` finito vale; o resto conta como "sem valor" (como em `computeTally`). */
const asRuleNumber = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** `DEFAULT_DURATION_MS` de `assembly-minutes.js`. */
const DEFAULT_ASSEMBLY_MS = 7_200_000;

/** `cleanText` da ata. */
const cleanRuleText = (value) => String(value ?? "").trim();

/**
 * Regras que a apuração usa, calculadas como ela. Campo ausente e o padrão local (`0`, vazio) dão o mesmo valor.
 * @param {object} item Proposta ou convocação.
 * @returns {object} Regras efetivas.
 */
export function effectiveLockedRules(item) {
  const it = item || {};
  const base = { type: it.type || "", communityId: it.communityId || "", avisoKind: it.avisoKind || "" };
  return { ...base, ...(it.type === "governance-proposal" ? proposalRules(it) : convocacaoRules(it)) };
}

/**
 * Regras de `computeTally`.
 * @param {object} it Proposta.
 * @returns {object}
 */
function proposalRules(it) {
  return { openedAt: Number(it.createdAt || it.ts) || 0, closesAt: asRuleNumber(it.closesAt) || 0, minQuorum: Number(it.minQuorum) || 0 };
}

/**
 * Títulos da pauta como `parseAgendaLines` lê. Numa assembleia sem item, o título vira o item único; num aviso de
 * convocação comum (sem pauta nem ritual) não há pauta e o título segue editável.
 * @param {object} it Convocação.
 * @returns {string[]|string}
 */
function agendaOf(it) {
  if (!cleanRuleText(it.assemblyAgenda) && !cleanRuleText(it.ritualRule)) return [];
  if (Array.isArray(it.assemblyAgenda)) return JSON.stringify(it.assemblyAgenda);
  const titles = String(it.assemblyAgenda || "").split(/\r?\n/).map((line) => line.replace(/^\s*[-*\d.)]+\s*/, "").trim()).filter(Boolean);
  return titles.length ? titles : [cleanRuleText(it.title) || "Pauta única"];
}

/**
 * Início, fim, quórum e pauta como `buildAssemblyBundleFromPosts`, mais o ritual.
 * @param {object} it Convocação.
 * @returns {object}
 */
function convocacaoRules(it) {
  const eventAt = Number(it.eventAt || it.ts || 0);
  return {
    eventAt,
    closesAt: Math.max(eventAt, Number(it.assemblyClosesAt || eventAt + DEFAULT_ASSEMBLY_MS)),
    quorum: Number.isInteger(it.assemblyQuorumMin) ? it.assemblyQuorumMin : Number(it.quorumMin || 0),
    agenda: agendaOf(it),
    ritualRule: String(it.ritualRule ?? ""),
  };
}

/**
 * Chave de comparação: número vira `String(n)`, para `Infinity`, `-Infinity` e `NaN` não virarem todos `null`.
 * @param {object} rules Regras efetivas.
 * @returns {string}
 */
const lockedRulesKey = (rules) => JSON.stringify(rules, (_key, value) => (typeof value === "number" ? `n:${String(value)}` : value));

/**
 * As regras efetivas das duas versões diferem?
 * @param {object} existing Versão guardada.
 * @param {object} incoming Versão que chega.
 * @returns {boolean}
 */
export function differsInLockedRules(existing, incoming) {
  return lockedRulesKey(effectiveLockedRules(existing)) !== lockedRulesKey(effectiveLockedRules(incoming));
}

/** Até 15 dígitos: cabe inteiro num `number` sem perder precisão. */
const DIGITS = /^\d{1,15}$/;

/**
 * Número de regra aceito na entrada: ausente, inteiro finito `>= 0` ou dígitos (a apuração lê com `Number`).
 * @param {unknown} value Campo.
 * @param {boolean} [numberOnly] Só `number` (o prazo da proposta, que `computeTally` só lê como número).
 * @returns {boolean}
 */
function isRuleNumberOk(value, numberOnly = false) {
  if (value === undefined || value === null || value === "") return true;
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0;
  return !numberOnly && typeof value === "string" && DIGITS.test(value);
}

/** Pauta e ritual: ausente ou texto. */
const isRuleTextOk = (value) => value === undefined || value === null || typeof value === "string";

/**
 * Proposta ou convocação com regra em formato que a apuração leria diferente da trava?
 * @param {object} item Proposta ou convocação que chega.
 * @returns {boolean}
 */
export function hasMalformedLockedRules(item) {
  if (item.type === "governance-proposal") {
    return !isRuleNumberOk(item.createdAt) || !isRuleNumberOk(item.minQuorum) || !isRuleNumberOk(item.closesAt, true);
  }
  const numbers = [item.eventAt, item.assemblyClosesAt, item.assemblyQuorumMin, item.quorumMin];
  if (!numbers.every((value) => isRuleNumberOk(value))) return true;
  return !isRuleTextOk(item.assemblyAgenda) || !isRuleTextOk(item.ritualRule);
}

/**
 * Proposta sem `createdAt` ou convocação sem `eventAt`? A apuração cairia no `ts`, que a edição muda.
 * @param {object} item Proposta ou convocação que chega.
 * @returns {boolean}
 */
export function lacksLockedAnchor(item) {
  if (item.type === "governance-proposal") return !(Number(item.createdAt) > 0);
  return !(Number(item.eventAt) > 0);
}

const LOCKED_DELETED_MAX = 5000;

/**
 * Anota o id na lista de apagados. Acima do teto só sai um id antigo cuja lápide já não está guardada: inundar de
 * apagamentos não empurra para fora a marca de uma proposta com votos.
 * @param {string} id Id apagado.
 * @param {{ getTombstone: Function }} store Lápides.
 * @returns {Promise<void>}
 */
export async function noteDeletedId(id, store) {
  const list = readLockedDeleted().filter((known) => known !== id);
  list.push(id);
  if (list.length > LOCKED_DELETED_MAX) await dropOneWithoutTombstone(list, store);
  try {
    localStorage.setItem(LOCKED_DELETED_KEY, JSON.stringify(list));
  } catch {
    /* armazenamento cheio: segue valendo a lápide enquanto ela existir */
  }
}

/**
 * Tira da lista o id mais antigo, entre os primeiros, sem lápide guardada.
 * @param {string[]} list Ids em ordem de chegada (muda no lugar).
 * @param {{ getTombstone: Function }} store Lápides.
 * @returns {Promise<void>}
 */
async function dropOneWithoutTombstone(list, store) {
  for (let i = 0; i < Math.min(list.length - 1, 64); i += 1) {
    if (!(await store.getTombstone(list[i]))) {
      list.splice(i, 1);
      return;
    }
  }
}
