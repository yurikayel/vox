/**
 * @file Um post que chega (pela malha ou de um arquivo) perde para o que o aparelho já tem: lápide igual
 * ou mais nova, versão igual ou mais nova, ou o mesmo id de outro autor. Mesma regra para os dois caminhos.
 *
 * Duas regras valem também para a edição (`GOSSIP_UPDATE`) e para a memória central:
 * - id que carrega a rota de quem publica (adesão, saída, voto cívico, cartão de perfil) só vale com essa rota
 *   igual ao `author` ({@link isIdBoundToOtherAuthor});
 * - as regras de uma votação (prazo, quórum, abertura, pauta) não mudam depois de publicadas ({@link changesLockedRules}).
 */

import * as cacheNode from "./cache-node.js";
import { tombstoneAppliesTo } from "./cache-node-tombstones.js";

/**
 * A lápide guardada vale para o item que chega e é igual ou mais nova que ele?
 * @param {object|null} tombstone Lápide guardada para o id.
 * @param {{ author?: string }} item Item que chega.
 * @param {number} incomingTime Horário do item que chega.
 * @returns {boolean}
 */
function tombstoneWins(tombstone, item, incomingTime) {
  return Boolean(tombstone) && tombstoneAppliesTo(tombstone, item) && (tombstone.editedAt || tombstone.ts || 0) >= incomingTime;
}

/** Prefixos de id que terminam com a rota de quem publica: `<prefixo><contexto>_<rota>`. */
const ROUTE_SUFFIX_PREFIXES = Object.freeze(["mem_leave_", "mem_", "civicvote_"]);
/** Fim de id que é uma rota: `_vx_` e os 20 caracteres da rota (`computeRouteId`). Só o fim conta, não o meio. */
const ROUTE_TAIL = /_vx_[A-Za-z0-9_-]{20}$/;
/** Prefixo do cartão de perfil: o id é exatamente `pc_<rota>`. */
const PROFILE_CARD_PREFIX = "pc_";

/**
 * O id (`mem_`, `mem_leave_`, `civicvote_` com a rota no fim; `pc_<rota>`) aponta para outra rota que não o `author`?
 * Ids antigos com carteira no fim seguem valendo, sem proteção contra ocupação.
 * @param {{ id?: string, author?: string }} item Item recebido ou guardado.
 * @returns {boolean} `true` quando o id aponta para outra rota que não o `author`.
 */
export function isIdBoundToOtherAuthor(item) {
  const id = String(item?.id || "");
  const author = String(item?.author || "");
  if (id.startsWith(PROFILE_CARD_PREFIX)) return id !== `${PROFILE_CARD_PREFIX}${author}`;
  if (!ROUTE_SUFFIX_PREFIXES.some((prefix) => id.startsWith(prefix))) return false;
  if (author && id.endsWith(`_${author}`)) return false;
  return !author || ROUTE_TAIL.test(id);
}

/** Número usado pela apuração: só `number` finito vale; o resto conta como "sem valor". */
const asRuleNumber = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Regras que a apuração usa, calculadas como ela (`computeTally`; `buildAssemblyBundleFromPosts` na convocação).
 * @param {object} item Proposta ou convocação.
 * @returns {object} Regras efetivas.
 */
export function effectiveLockedRules(item) {
  const it = item || {};
  const base = { type: it.type || "", communityId: it.communityId || "", avisoKind: it.avisoKind || "" };
  return { ...base, ...(it.type === "governance-proposal" ? proposalRules(it) : convocacaoRules(it)) };
}

/** @param {object} it Proposta. @returns {object} Regras de `computeTally`. */
function proposalRules(it) {
  return { openedAt: Number(it.createdAt || it.ts) || 0, closesAt: asRuleNumber(it.closesAt) || 0, minQuorum: Number(it.minQuorum) || 0 };
}

/** `DEFAULT_DURATION_MS` da ata. */
const DEFAULT_ASSEMBLY_MS = 7_200_000;

/** `cleanText` da ata. */
const cleanRuleText = (value) => String(value ?? "").trim();

/** @param {object} it Convocação. @returns {string[]|string} Títulos da pauta da ata (sem item: o título). */
function agendaOf(it) {
  if (!cleanRuleText(it.assemblyAgenda) && !cleanRuleText(it.ritualRule)) return [];
  if (Array.isArray(it.assemblyAgenda)) return JSON.stringify(it.assemblyAgenda);
  const titles = String(it.assemblyAgenda || "").split(/\r?\n/).map((line) => line.replace(/^\s*[-*\d.)]+\s*/, "").trim()).filter(Boolean);
  return titles.length ? titles : [cleanRuleText(it.title) || "Pauta única"];
}

/** @param {object} it Convocação. @returns {object} Valores da ata, sem importar o módulo dela no boot. */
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

/** @param {object} rules Regras. @returns {string} Chave com número por `String(n)` (Infinity e NaN não viram null). */
const lockedRulesKey = (rules) => JSON.stringify(rules, (_key, value) => (typeof value === "number" ? `n:${String(value)}` : value));

const PROPOSAL_NUMBER_FIELDS = Object.freeze(["createdAt", "closesAt", "minQuorum"]);
const CONVOCACAO_NUMBER_FIELDS = Object.freeze(["eventAt", "assemblyClosesAt", "assemblyQuorumMin", "quorumMin"]);
const DIGITS = /^\d{1,16}$/;

/** @param {unknown} value Campo. @returns {boolean} Ausente, inteiro finito `>= 0` ou dígitos? */
function isRuleNumberOk(value) {
  if (value === undefined || value === null || value === "") return true;
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0;
  return typeof value === "string" && DIGITS.test(value);
}

/** Ausente ou texto. */
const isRuleTextOk = (value) => value === undefined || value === null || typeof value === "string";

/**
 * Proposta ou convocação com número de regra fora de inteiro `>= 0` (ou dígitos), ou pauta e ritual fora de texto?
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function hasMalformedLockedRules(item) {
  if (!hasLockedRules(item)) return false;
  const fields = item.type === "governance-proposal" ? PROPOSAL_NUMBER_FIELDS : CONVOCACAO_NUMBER_FIELDS;
  if (!fields.every((key) => isRuleNumberOk(item[key]))) return true;
  return !isRuleTextOk(item.assemblyAgenda) || !isRuleTextOk(item.ritualRule);
}

/**
 * Recusas que não dependem do guardado (malha, edição e memória central).
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function isRefusedOnArrival(item) {
  return isIdBoundToOtherAuthor(item) || reusesDeletedLockedId(item) || lacksLockedAnchor(item) || hasMalformedLockedRules(item);
}

/**
 * Proposta sem `createdAt` ou convocação sem `eventAt` (a apuração cairia no `ts`, que a edição muda)?
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function lacksLockedAnchor(item) {
  if (item?.type === "governance-proposal") return !(Number(item.createdAt) > 0);
  if (item?.avisoKind === "convocacao") return !(Number(item.eventAt) > 0);
  return false;
}

const LOCKED_DELETED_KEY = "vox-locked-deleted-ids";
const LOCKED_DELETED_MAX = 5000;

/** @returns {string[]} ids apagados que tinham regras travadas. */
function readLockedDeleted() {
  try {
    const list = JSON.parse(localStorage.getItem(LOCKED_DELETED_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Anota o id apagado de proposta ou convocação, que nenhuma conta republica. Acima do teto só sai um id sem lápide.
 * @param {object|null} deleted Item apagado ou recusado por lápide.
 * @param {{ getTombstone: Function }} [store] para testes
 * @returns {Promise<void>}
 */
export async function noteDeletedLockedRules(deleted, store = cacheNode) {
  if (!hasLockedRules(deleted) || !deleted.id) return;
  const list = readLockedDeleted().filter((id) => id !== deleted.id);
  list.push(String(deleted.id));
  if (list.length > LOCKED_DELETED_MAX) await dropOneWithoutTombstone(list, store);
  try {
    localStorage.setItem(LOCKED_DELETED_KEY, JSON.stringify(list));
  } catch {
    /* armazenamento cheio: segue valendo a lápide enquanto ela existir */
  }
}

/** @param {string[]} list Ids (muda no lugar). @param {object} store Lápides. @returns {Promise<void>} Tira o mais antigo sem lápide. */
async function dropOneWithoutTombstone(list, store) {
  for (let i = 0; i < Math.min(list.length - 1, 64); i += 1) {
    if (!(await store.getTombstone(list[i]))) {
      list.splice(i, 1);
      return;
    }
  }
}

/**
 * O item que chega reusa o id de uma proposta ou convocação já apagada (por qualquer autor)?
 * @param {{ id?: string }} item Item que chega.
 * @returns {boolean}
 */
export function reusesDeletedLockedId(item) {
  return Boolean(item?.id) && readLockedDeleted().includes(String(item.id));
}

/**
 * A versão nova faz o item virar, ou deixar de ser, proposta ou convocação?
 * @param {object|null} existing Versão guardada.
 * @param {object} incoming Versão que chega.
 * @returns {boolean}
 */
export function flipsLockedRules(existing, incoming) {
  return Boolean(existing) && hasLockedRules(existing) !== hasLockedRules(incoming);
}

/**
 * O item é proposta de governança ou convocação de assembleia (tem regras que não mudam)?
 * @param {object|null} item Item.
 * @returns {boolean}
 */
export function hasLockedRules(item) {
  return Boolean(item) && (item.type === "governance-proposal" || item.avisoKind === "convocacao");
}

/**
 * A proposta ou convocação que chega reusa o id de uma que o mesmo autor já apagou?
 * @param {object|null} tombstone Lápide guardada para o id.
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function republishesDeletedRules(tombstone, item) {
  return Boolean(tombstone) && tombstoneAppliesTo(tombstone, item) && hasLockedRules(item);
}

/**
 * A versão nova muda as regras efetivas (prazo, quórum, abertura, pauta) de uma votação publicada?
 * @param {object|null} existing Versão guardada.
 * @param {object} incoming Versão que chega.
 * @returns {boolean} `true` quando alguma regra muda.
 */
export function changesLockedRules(existing, incoming) {
  if (!hasLockedRules(existing)) return false;
  return lockedRulesKey(effectiveLockedRules(existing)) !== lockedRulesKey(effectiveLockedRules(incoming));
}

/**
 * O guardado ocupa o id de outra pessoa e o que chega é o dono certo?
 * @param {object} existing Item guardado.
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function reclaimsSquattedId(existing, item) {
  return isIdBoundToOtherAuthor(existing) && !isIdBoundToOtherAuthor(item);
}

/**
 * O post que chega já foi superado pelo que está guardado?
 * @param {{ id: string, ts?: number, editedAt?: number, author?: string }} item
 * @param {{ getTombstone: Function, getLocalPost: Function }} [store] para testes
 * @returns {Promise<boolean>}
 */
export async function isSupersededLocally(item, store = cacheNode) {
  if (isRefusedOnArrival(item)) return true;
  const incomingTime = item.editedAt || item.ts || 0;
  const tombstone = await store.getTombstone(item.id, item.author);
  if (republishesDeletedRules(tombstone, item)) {
    await noteDeletedLockedRules(item, store);
    return true;
  }
  if (tombstoneWins(tombstone, item, incomingTime)) return true;

  return losesToStored(await store.getLocalPost(item.id), item, incomingTime);
}

/**
 * O item que chega perde para a versão guardada?
 * @param {object|null} existing Versão guardada.
 * @param {object} item Item que chega.
 * @param {number} incomingTime Horário do item que chega.
 * @returns {boolean}
 */
function losesToStored(existing, item, incomingTime) {
  if (!existing) return false;
  if (existing.author && item.author && existing.author !== item.author) return !reclaimsSquattedId(existing, item);
  const existingTime = existing.editedAt || existing.ts || 0;
  return existingTime >= incomingTime || changesLockedRules(existing, item) || flipsLockedRules(existing, item);
}
