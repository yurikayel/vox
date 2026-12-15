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
 * O id do item diz que ele é de outra pessoa? Adesão (`mem_<comunidade>_<rota>`), saída
 * (`mem_leave_<comunidade>_<rota>`), voto cívico (`civicvote_<post>_<rota>`) e cartão (`pc_<rota>`) levam a rota de
 * quem publica; com outra rota, quem publicou primeiro ocuparia o id da pessoa.
 *
 * Formato antigo: adesão e saída gravadas com o endereço da carteira no fim (`mem_<comunidade>_<carteira>`) seguem
 * valendo, porque não levam rota `vx_` nenhuma. Esse formato não é protegido contra ocupação (risco aceito, só para
 * registros antigos); os ids novos levam a rota.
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

/** Campos que fixam as regras de uma votação ou assembleia. */
export const LOCKED_RULE_FIELDS = Object.freeze([
  "type", "communityId", "createdAt", "closesAt", "minQuorum", "avisoKind", "eventAt", "assemblyClosesAt",
  "assemblyQuorumMin", "assemblyAgenda",
]);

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
 * Anota que o id de uma proposta ou convocação foi apagado. A lápide some quando o mesmo id é publicado de novo, então
 * a marca fica à parte: nenhuma conta publica de novo esse id, com ou sem regras.
 * @param {object|null} deleted Item guardado que a lápide apaga.
 * @returns {void}
 */
export function noteDeletedLockedRules(deleted) {
  if (!hasLockedRules(deleted) || !deleted.id) return;
  const list = readLockedDeleted().filter((id) => id !== deleted.id);
  list.push(String(deleted.id));
  try {
    localStorage.setItem(LOCKED_DELETED_KEY, JSON.stringify(list.slice(-LOCKED_DELETED_MAX)));
  } catch {
    /* armazenamento cheio: segue valendo a lápide enquanto ela existir */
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
 * A versão nova faz o item virar, ou deixar de ser, proposta ou convocação? Nos dois sentidos as regras ficariam sem
 * versão travada para comparar (um aviso vira convocação já vencida, uma proposta vira post e volta com regras novas).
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
 * A proposta ou convocação que chega reusa o id de uma que o mesmo autor já apagou? Apagar e publicar de novo com o
 * mesmo id trocaria as regras sem deixar versão guardada para comparar; os votos já dados seguem apontando para o id.
 * @param {object|null} tombstone Lápide guardada para o id.
 * @param {object} item Item que chega.
 * @returns {boolean}
 */
export function republishesDeletedRules(tombstone, item) {
  return Boolean(tombstone) && tombstoneAppliesTo(tombstone, item) && hasLockedRules(item);
}

/**
 * A versão nova muda as regras de uma votação já publicada? Proposta de governança e convocação de assembleia podem
 * ter o texto editado, mas prazo, quórum, abertura e pauta ficam como foram publicados: mudá-los depois dos votos
 * mudaria o resultado.
 * @param {object|null} existing Versão guardada.
 * @param {object} incoming Versão que chega.
 * @returns {boolean} `true` quando alguma regra muda.
 */
export function changesLockedRules(existing, incoming) {
  if (!hasLockedRules(existing)) return false;
  return LOCKED_RULE_FIELDS.some((field) => JSON.stringify(existing[field]) !== JSON.stringify(incoming?.[field]));
}

/**
 * O que está guardado perde o id para o item que chega de outro autor? Só quando o guardado ocupa o id de outra
 * pessoa e o que chega é o dono certo do id.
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
  if (isIdBoundToOtherAuthor(item) || reusesDeletedLockedId(item)) return true;
  const incomingTime = item.editedAt || item.ts || 0;
  const tombstone = await store.getTombstone(item.id, item.author);
  if (tombstoneWins(tombstone, item, incomingTime) || republishesDeletedRules(tombstone, item)) return true;

  return losesToStored(await store.getLocalPost(item.id), item, incomingTime);
}

/**
 * O item que chega perde para a versão guardada? Outro autor só ganha retomando um id ocupado; o mesmo autor precisa
 * de versão mais nova que não mexa nas regras travadas.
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
