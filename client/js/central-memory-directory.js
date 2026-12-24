/**
 * @file Diretório de perfis alimentado pela sincronização: cartão da conta ativa e dos autores dos posts,
 * gravado só quando algum campo muda.
 *
 * @module central-memory-directory
 */
import * as localAccount from "./identity/index.js";
import { buildRevokeProfileCard } from "./profile-card.js";
import * as profileDirectory from "./profile-directory.js";
import { isAllowed } from "./age-gate.js";

/**
 * Converte um valor em texto aparado.
 * @param {*} val Valor
 * @returns {string} Texto aparado.
 */
function cleanStr(val) {
  return val ? String(val).trim() : "";
}

/**
 * Diz se o novo valor existe e difere do anterior.
 * @param {string} nextVal Valor novo
 * @param {string} prevVal Valor anterior
 * @returns {boolean} `true` se mudou.
 */
function hasFieldDiff(nextVal, prevVal) {
  return Boolean(nextVal && nextVal !== prevVal);
}

/**
 * Diz se o cartão do diretório mudaria com os novos campos.
 * @param {object|null} existing Cartão atual
 * @param {string} cleanName Nome
 * @param {string} cleanAvatar Avatar
 * @param {string} cleanBio Bio
 * @returns {boolean} `true` se há mudança.
 */
function hasCardChanges(existing, cleanName, cleanAvatar, cleanBio) {
  if (!existing) return true;
  if (hasFieldDiff(cleanName, existing.name)) return true;
  if (hasFieldDiff(cleanAvatar, existing.avatarUrl)) return true;
  return hasFieldDiff(cleanBio, existing.bio);
}

/**
 * Escolhe o valor novo ou mantém o existente.
 * @param {string} cleanVal Valor novo
 * @param {string} existingVal Valor atual
 * @returns {string} Valor escolhido.
 */
function mergeCardField(cleanVal, existingVal) {
  return cleanVal ? cleanVal : cleanStr(existingVal);
}

/**
 * Cria ou atualiza o cartão do diretório de perfis, se houver mudança.
 * @param {string} routeId Id de rota (`vx_...`)
 * @param {string} name Nome
 * @param {string} [avatarUrl=""] Avatar
 * @param {string} [bio=""] Bio
 */
function upsertDirectoryCardIfNeeded(routeId, name, avatarUrl = "", bio = "") {
  const id = cleanStr(routeId);
  if (!id.startsWith("vx_")) return;
  const existing = profileDirectory.getProfileCard(id);
  const cleanName = cleanStr(name);
  const cleanAvatar = cleanStr(avatarUrl);
  const cleanBio = cleanStr(bio);
  if (!hasCardChanges(existing, cleanName, cleanAvatar, cleanBio)) return;
  const ex = existing ? existing : {};
  profileDirectory.setProfileCard(id, {
    name: mergeCardField(cleanName, ex.name),
    avatarUrl: mergeCardField(cleanAvatar, ex.avatarUrl),
    bio: mergeCardField(cleanBio, ex.bio),
    discoverable: true,
  });
}

// Só a conta ativa, com nome e visível na malha. As outras contas do cofre não saem daqui: publicá-las
// juntas contaria a quem lê que são da mesma pessoa.
/**
 * Sincroniza o cartão da conta ativa com o diretório de perfis.
 */
function syncActiveAccountCard() {
  const myId = localAccount.getCachedRouteIdSync();
  if (!myId || !(localAccount.getMeshDiscoverable() && isAllowed("discoverable"))) return;
  const enrichObj = localAccount.getProfileEnrichment() || {};
  const myName = localAccount.getDisplayName() || enrichObj.displayName;
  if (profileDirectory.hasChosenCardName({ name: myName, routeId: myId })) {
    upsertDirectoryCardIfNeeded(myId, myName, enrichObj.avatarUrl, enrichObj.bio);
  }
}

/** Evento da janela: um servidor confirmou que a conta ativa saiu da busca. @type {string} */
export const SEARCH_EXIT_EVENT = "vox-search-exit";

/**
 * Situação da conta ativa: `""` na busca; `pending` saiu, mas nenhum servidor confirmou; `left` fora, confirmado;
 * `elsewhere` fora neste aparelho, mas outro aparelho da conta publicou o cartão depois.
 * @returns {""|"pending"|"left"|"elsewhere"}
 */
export function ownExitStatus() {
  if (localAccount.getMeshDiscoverable()) return "";
  const own = profileDirectory.getSearchExit(localAccount.getCachedRouteIdSync());
  if (own?.elsewhere) return "elsewhere";
  return own?.card && !own.pending ? "left" : "pending";
}

/**
 * Retirada assinada da conta ativa, que está fora da busca: a que já existe ou uma nova.
 * @param {{ after?: number }} [opts] `after`: data que a retirada precisa vencer (o servidor tem um cartão desta data).
 * @returns {Promise<object>} Retirada assinada.
 */
export async function ensureOwnExit({ after = 0 } = {}) {
  const known = profileDirectory.getSearchExit(localAccount.getCachedRouteIdSync())?.card;
  if (known && known.editedAt > after) return known;
  const signed = await buildRevokeProfileCard({ after });
  profileDirectory.recordSearchExit(signed);
  return signed;
}

/**
 * Quem saiu da busca antes de a retirada ir ao servidor não tem nenhuma anotada: assina agora, sem pedir nada à pessoa.
 * @returns {Promise<void>}
 */
export async function prepareOwnExit() {
  const me = localAccount.getCachedRouteIdSync();
  if (!me || localAccount.getMeshDiscoverable() || profileDirectory.isOwnCardHeld(me)) return;
  if (profileDirectory.getSearchExit(me) || !localAccount.getDisplayName()) return;
  await ensureOwnExit().catch(() => null); // conta trancada: tenta na próxima sincronização
}

/**
 * Um servidor respondeu com tudo o que tem: a retirada só conta como recebida se ele a guardou. Se ele guarda um cartão
 * mais novo desta conta, assina outra retirada, com data maior, para a próxima sincronização.
 * @param {object[]} profiles Entradas do diretório que o servidor mandou.
 * @returns {Promise<void>}
 */
export async function confirmOwnExit(profiles) {
  const me = localAccount.getCachedRouteIdSync();
  if (ownExitStatus() !== "pending" || profileDirectory.isOwnCardHeld(me)) return;
  const exit = profileDirectory.getSearchExit(me);
  const kept = profiles.find((p) => p?.routeId === me)?.signedCard;
  const keptAt = Number(kept?.editedAt || 0);
  if (!exit?.card || keptAt < exit.at) return;
  if (kept.discoverable === false) {
    profileDirectory.recordSearchExit(kept, false);
    if (typeof dispatchEvent === "function") dispatchEvent(new Event(SEARCH_EXIT_EVENT));
  }
  else await ensureOwnExit({ after: keptAt });
}

/**
 * Atualiza o cartão do autor de um post no diretório.
 * @param {object} post Post
 */
export function upsertAuthorCard(post) {
  if (post) upsertDirectoryCardIfNeeded(post.author || post.owner, post.authorDisplay, post.authorAvatar, "");
}

/**
 * Sincroniza as contas locais e os autores dos posts com o diretório de perfis.
 * @param {object[]} allPosts Posts
 */
export function syncLocalAccountsToProfileDirectory(allPosts) {
  syncActiveAccountCard();
  for (const post of Array.isArray(allPosts) ? allPosts : []) upsertAuthorCard(post);
}
