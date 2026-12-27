/**
 * @file Diretório de perfis alimentado pela sincronização: cartão da conta ativa e dos autores dos posts,
 * gravado só quando algum campo muda.
 *
 * @module central-memory-directory
 */
import * as localAccount from "./identity/index.js";
import { applyVerifiedProfileCardItem } from "./peers-gossip-profile.js";
import { buildRevokeProfileCard, buildSignedProfileCard, validateProfileCardItem } from "./profile-card.js";
import * as profileDirectory from "./profile-directory.js";
import { hasDeclaredAge, isAllowed } from "./age-gate.js";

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
 * A conta ativa saiu da busca em outro aparelho enquanto outra conta estava aberta neste: desliga a opção aqui também,
 * uma vez só, para a pessoa poder ligá-la de novo. Conta que ainda procura o próprio cartão espera a resposta da rede.
 */
export function honorNotedExit() {
  const me = localAccount.getCachedRouteIdSync();
  const exit = profileDirectory.getSearchExit(me);
  if (!exit || exit.honored || exit.elsewhere || (exit.card && !exit.remote) || profileDirectory.isOwnCardHeld(me)) return;
  localAccount.setMeshDiscoverable(false);
  profileDirectory.saveExits({ ...profileDirectory.readExits(), [me]: { ...exit, honored: true } });
}

/**
 * O cartão visível da conta ativa pode sair deste aparelho? Toda publicação pergunta aqui, para a saída feita em outro
 * aparelho valer antes.
 * @returns {boolean}
 */
export function publishesOwnCard() {
  honorNotedExit();
  return localAccount.getMeshDiscoverable() && isAllowed("discoverable");
}

/**
 * Entrada concluída neste aparelho: pacto aceito e idade confirmada. Antes disso o nome escolhido não sai do aparelho
 * (cartão, anúncio ao servidor de encontro, par recém-conectado), seja qual for a aba, a recarga ou o caminho da entrada.
 * @returns {boolean}
 */
export function pactComplete() {
  return localStorage.getItem("vox-pact-accepted") === "true" && hasDeclaredAge();
}

/**
 * O que a conta ativa manda a um par que acabou de se conectar: o cartão, ou a retirada de quem saiu da busca.
 * @returns {Promise<object|null>} Item assinado, ou `null` se nada pode sair (cartão segurado ou idade).
 */
export async function ownCardForPeers() {
  if (!pactComplete()) return null;
  if (profileDirectory.isOwnCardHeld()) return null;
  if (publishesOwnCard()) return buildSignedProfileCard();
  return localAccount.getMeshDiscoverable() ? null : ensureOwnExit();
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
 * Quem saiu da busca sem ter aqui a retirada assinada (app antigo, ou anotada antes de a conta estar neste aparelho):
 * assina agora, sem pedir nada à pessoa.
 * @returns {Promise<void>}
 */
export async function prepareOwnExit() {
  const me = localAccount.getCachedRouteIdSync();
  if (!me || localAccount.getMeshDiscoverable() || profileDirectory.isOwnCardHeld(me)) return;
  const exit = profileDirectory.getSearchExit(me);
  if (exit?.card || exit?.elsewhere || !localAccount.getDisplayName()) return;
  await ensureOwnExit().catch(() => null); // conta trancada: tenta na próxima sincronização
}

/** Maior data futura que o servidor aceita (`CARD_FUTURE_MS` em `relay/central_memory.py`). */
const CARD_FUTURE_MS = 366 * 864e5;

/**
 * O cartão foi mesmo assinado pela conta? Vencido ainda conta.
 * @param {object} card Cartão ou retirada.
 * @param {string} me Conta.
 * @returns {Promise<boolean>}
 */
async function isSignedBy(card, me) {
  const { ok, reason } = validateProfileCardItem(card);
  return card.routeId === me && (ok || reason === "expired") && localAccount.verifyPayload(card);
}

/**
 * O servidor não confere assinatura: alguém pode ter posto uma entrada falsa, de data futura, no lugar da desta conta,
 * e quem chega depois não a acharia, ou veria quem saiu. Assina de novo, com data maior; vai na próxima sincronização.
 * @param {object[]} profiles Entradas do diretório que o servidor mandou.
 * @returns {Promise<void>}
 */
export async function replaceForgedOwnEntry(profiles) {
  const me = localAccount.getCachedRouteIdSync();
  const kept = profiles.find((p) => p?.routeId === me)?.signedCard;
  const after = Number(kept?.editedAt || 0);
  if (!after || after > Date.now() + CARD_FUTURE_MS || profileDirectory.isOwnCardHeld(me) || ownExitStatus() === "elsewhere") return;
  if ((await isSignedBy(kept, me)) || localAccount.getCachedRouteIdSync() !== me) return;
  if (!localAccount.getMeshDiscoverable()) await ensureOwnExit({ after });
  else if (publishesOwnCard() && !(Number(profileDirectory.getProfileCard(me)?.gossipCardAt) > after)) {
    await applyVerifiedProfileCardItem(await buildSignedProfileCard({ after }));
  }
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
  if (!exit?.card || !kept || keptAt < exit.at || !(await isSignedBy(kept, me)) || localAccount.getCachedRouteIdSync() !== me) return;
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
