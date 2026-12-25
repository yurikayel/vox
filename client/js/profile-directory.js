/**
 * @file Diretório local de cartões de perfil descobríveis na malha.
 *
 * Resolve nome, avatar e bio: mock, boas-vindas, cartões locais e identidade ativa (V-DIS-06).
 */

import * as mock from "./mock.js";
import * as localAccount from "./identity/index.js";
import { getWelcomeProfile, isWelcomeRouteId } from "./vox-welcome-profile.js";
import { isBeforeGenesisMs, isTestRouteId } from "./genesis.js";
import { getLocalIdentityMeta, hasAnyIdentityMeta, pickIdentityMeta } from "./profile-identity-meta.js";
import { detectSocialAvatarType } from "./account-social-match.js";
import { dedupeAsync } from "./shared/async-dedupe.js";
import { isAllowed } from "./age-gate.js";

const CARDS_KEY = "vox-profile-cards-v1";
/** Contas que voltaram a este aparelho e cujo cartão público ainda não chegou (lista de `routeId`; não sai do aparelho). */
const HELD_KEY = "vox-own-card-held-v1";
/** Quem saiu da busca: `routeId` → `{ at }`; a própria conta guarda também a retirada assinada (`card`) e se ela espera o servidor (`pending`). */
const EXITS_KEY = "vox-search-exits-v1";
const EXITS_MAX = 3000;
const FORBIDDEN_CARD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
let profileMemorySink = null;

/**
 * Diz se o id pode ser chave de cartão (não é nome perigoso).
 * @param {string} id Id
 * @returns {boolean} `true` se for seguro.
 */
function isSafeCardKey(id) {
  return Boolean(id) && !FORBIDDEN_CARD_KEYS.has(id);
}

/** Operação `registerProfileMemorySink` do módulo.
 * @param {*} [fn] Parâmetro `fn`.
 */
export function registerProfileMemorySink(fn) {
  profileMemorySink = typeof fn === "function" ? fn : null;
}

/**
 * Lê do `localStorage` o mapa de cartões.
 * @returns {Map<string, object>} Cartões por id.
 */
function loadCardsMap() {
  try {
    const raw = localStorage.getItem(CARDS_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Map();
    return new Map(Object.entries(parsed).filter(([k]) => isSafeCardKey(k)));
  } catch {
    return new Map();
  }
}

/**
 * Grava no `localStorage` o mapa de cartões.
 * @param {Map<string, object>} cardsMap Cartões por id
 */
function saveCardsMap(cardsMap) {
  try {
    localStorage.setItem(CARDS_KEY, JSON.stringify(Object.fromEntries(cardsMap)));
  } catch {
    /* ignore */
  }
}

/**
 * Normaliza o avatar da Meta (query só quando identifica a conta).
 * @param {URL} url Endereço do avatar
 * @returns {string} Base normalizada.
 */
function normalizeMetaAvatarBase(url) {
  // Links do Facebook identificam a conta por query (?psid=/asid=); sem isso todos colidiriam.
  const base = `${url.origin}${url.pathname}`;
  return url.searchParams.has("psid") || url.searchParams.has("asid") ? `${base}${url.search}` : base;
}

// Provedor pelo host da URL (detectSocialAvatarType), nunca por trecho: "https://x.example/?a=fbcdn.net" fica inteira.
/**
 * Normaliza o avatar de rede social para comparação.
 * @param {string} av Avatar
 * @returns {string} Base normalizada.
 */
function normalizeSocialAvatarBase(av) {
  const clean = String(av || "").trim();
  const type = detectSocialAvatarType(clean);
  if (type === "google") return clean.split("=")[0];
  if (type === "meta") return normalizeMetaAvatarBase(new URL(clean));
  return clean;
}

/** Indica se SameCardIdentity.
 * @param {*} [cardA] Parâmetro `cardA`.
 * @param {*} [cardB] Parâmetro `cardB`.
 * @returns {*} Resultado da operação.
 */
export function isSameCardIdentity(cardA, cardB) {
  if (!cardA || !cardB) return false;
  const isAlias = Boolean(cardA.arweaveAddress && cardB.arweaveAddress && cardA.arweaveAddress === cardB.arweaveAddress);
  if (isAlias) return false;

  const avA = normalizeSocialAvatarBase(cardA.avatarUrl || cardA.avatar || "");
  const avB = normalizeSocialAvatarBase(cardB.avatarUrl || cardB.avatar || "");
  return Boolean(avA && avB && avA === avB);
}

/** Operação `pruneCardsMatchingSocialIdentity` do módulo.
 * @param {object} [options={}] Critérios de identidade social.
 */
export function pruneCardsMatchingSocialIdentity({ canonicalRouteId, displayName, avatarUrl } = {}) {
  const cards = loadCardsMap();
  const target = { name: displayName, avatarUrl };
  let changed = false;
  for (const [id, c] of cards.entries()) {
    if (id !== canonicalRouteId && isSameCardIdentity(c, target)) {
      cards.delete(id);
      changed = true;
    }
  }
  if (changed) saveCardsMap(cards);
}

/**
 * Diz se o cartão é apelido (alias) do mesmo perfil pelo endereço Arweave.
 * @param {object} c Cartão existente
 * @param {string} id Id do cartão novo
 * @param {object} nextCard Cartão novo
 * @returns {boolean} `true` se for apelido.
 */
function isAliasProfileCard(c, id, nextCard) {
  if (c?.arweaveAddress && (c.arweaveAddress === id || c.arweaveAddress === nextCard.arweaveAddress)) {
    return true;
  }
  return Boolean(c?.onChainTxId && nextCard.onChainTxId && c.onChainTxId === nextCard.onChainTxId);
}

/**
 * Remove cartões que conflitam com a identidade do cartão novo.
 * @param {Map<string, object>} cards Cartões
 * @param {string} id Id do cartão novo
 * @param {object} nextCard Cartão novo
 */
function pruneConflictingIdentityCards(cards, id, nextCard) {
  for (const [otherId, c] of Array.from(cards.entries())) {
    if (otherId === id) continue;
    if (!isAliasProfileCard(c, id, nextCard) && isSameCardIdentity(c, nextCard)) {
      cards.delete(otherId);
    }
  }
}

/** Define ProfileCard.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @param {*} [partial] Parâmetro `partial`.
 * @param {object} [options={}] Opções.
 * @param {boolean} [options.fromNetwork=false] Cartão vindo de outro aparelho: não apaga cartões de outras rotas.
 *   A poda por foto igual só junta identidades deste aparelho; vinda da malha, ela deixaria quem copia a foto de
 *   alguém apagar o cartão dessa pessoa.
 */
export function setProfileCard(routeId, partial, { fromNetwork = false } = {}) {
  const id = String(routeId || "").trim();
  if (!isSafeCardKey(id) || isTestRouteId(id)) return;
  const cards = loadCardsMap();
  const prev = cards.get(id) || {};
  const nextCard = { ...prev, ...partial, routeId: id, updatedAt: Date.now() };

  if (!fromNetwork) pruneConflictingIdentityCards(cards, id, nextCard);

  cards.set(id, nextCard);
  saveCardsMap(cards);
  if (partial?.signedCard) clearSearchExit(id, Number(nextCard.gossipCardAt || 0));
  if (profileMemorySink && isShareableCard(nextCard)) profileMemorySink({ type: "PROFILE_CARD", card: toSharedEntry(nextCard) });
}

/** Obtém ProfileCard.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.
 */
export function getProfileCard(routeId) {
  const id = String(routeId || "").trim();
  if (!isSafeCardKey(id)) return null;
  return loadCardsMap().get(id) || null;
}

/** Operação `removeProfileCard` do módulo.
 * @param {*} [routeId] Parâmetro `routeId`.
 */
export function removeProfileCard(routeId) {
  const id = String(routeId || "").trim();
  if (!isSafeCardKey(id)) return;
  const cards = loadCardsMap();
  if (cards.delete(id)) saveCardsMap(cards);
}

/**
 * Apaga deste aparelho os cartões de perfil que a condição apontar (usado pela purga da gênese).
 * @param {(card: object, routeId: string) => boolean} shouldDrop Recebe o cartão e a chave; true apaga.
 * @returns {number} Quantos cartões foram apagados.
 */
export function removeProfileCardsWhere(shouldDrop) {
  const cards = loadCardsMap();
  const before = cards.size;
  for (const [id, c] of Array.from(cards.entries())) {
    if (shouldDrop(c, id)) cards.delete(id);
  }
  const removed = before - cards.size;
  if (removed > 0) saveCardsMap(cards);
  return removed;
}

/**
 * Nome escolhido pela pessoa: não vazio e diferente da própria chave (`vx_…`).
 * @param {{name?: string, routeId?: string}} card Cartão ou entrada do diretório.
 * @returns {boolean} True se o nome foi escolhido.
 */
export function hasChosenCardName(card) {
  const name = String(card?.name || "").trim();
  const id = String(card?.routeId || "");
  return Boolean(name) && !id.startsWith(name) && !/^vx_/i.test(name);
}

/**
 * Nome escolhido no cartão público de uma conta.
 * @param {string} routeId Id de rota (`vx_...`).
 * @returns {string} O nome, ou "" se não há cartão ou ele só traz o id.
 */
export function getChosenCardName(routeId) {
  const card = getProfileCard(routeId);
  return hasChosenCardName(card) ? String(card.name).trim() : "";
}

/**
 * Lê a lista de contas com o cartão segurado.
 * @returns {string[]}
 */
function readHeld() {
  try {
    const list = JSON.parse(localStorage.getItem(HELD_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Quem publica o cartão quando ele é solto, ou `null`. @type {(() => void)|null} */
let releasedSink = null;

/**
 * Registra quem publica o cartão assim que ele deixa de estar segurado.
 * @param {(() => void)|null} fn Chamado sem argumentos.
 * @returns {void}
 */
export function registerOwnCardReleasedSink(fn) {
  releasedSink = fn;
}

/**
 * Segura ou solta o cartão de uma conta que voltou: enquanto o cartão público dela não chega, publicar um novo
 * apagaria a bio, a foto e os outros campos que este aparelho não conhece.
 * @param {string} routeId Id de rota (`vx_...`).
 * @param {boolean} held `true` segura; `false` solta.
 * @returns {void}
 */
export function setOwnCardHeld(routeId, held) {
  const before = readHeld();
  const rest = before.filter((id) => id !== routeId);
  try {
    localStorage.setItem(HELD_KEY, JSON.stringify(held ? [...rest, routeId] : rest));
  } catch {
    /* armazenamento indisponível */
  }
  if (!held && before.includes(routeId)) releasedSink?.();
}

/**
 * Diz se o cartão da conta está segurado neste aparelho.
 * @param {string} [routeId] Id de rota; sem ele, a conta ativa.
 * @returns {boolean}
 */
export function isOwnCardHeld(routeId = localAccount.getCachedRouteIdSync()) {
  return readHeld().includes(routeId);
}

/**
 * Lê as retiradas da busca que este aparelho conhece.
 * `card`: só das contas deste aparelho; `remote`: chegou de outro aparelho com a conta inativa aqui; `honored`: a opção já
 * foi desligada por causa dela.
 * @returns {Record<string, {at: number, card?: object, pending?: boolean, elsewhere?: boolean, remote?: boolean, honored?: boolean}>} Retiradas por conta.
 */
export function readExits() {
  try {
    const exits = JSON.parse(localStorage.getItem(EXITS_KEY) || "{}");
    return exits && typeof exits === "object" && !Array.isArray(exits) ? exits : {};
  } catch {
    return {};
  }
}

/**
 * Grava as retiradas, tirando as de outras pessoas anotadas há mais tempo quando passam do teto.
 * @param {object} exits Retiradas por conta.
 */
export function saveExits(exits) {
  const extra = Object.keys(exits).length - EXITS_MAX;
  if (extra > 0) for (const id of Object.keys(exits).filter((k) => !exits[k].card).slice(0, extra)) delete exits[id];
  try {
    localStorage.setItem(EXITS_KEY, JSON.stringify(exits));
  } catch {
    /* armazenamento indisponível */
  }
}

/**
 * Retirada da busca conhecida de uma conta.
 * @param {string} routeId Id de rota (`vx_...`).
 * @returns {{at: number, card?: object, pending?: boolean, elsewhere?: boolean, remote?: boolean, honored?: boolean}|null}
 */
export function getSearchExit(routeId) {
  const exits = readExits();
  return Object.hasOwn(exits, routeId) ? exits[routeId] : null;
}

/**
 * A pessoa saiu da busca? Os posts dela continuam no feed.
 * @param {string} routeId Id de rota (`vx_...`).
 * @returns {boolean}
 */
export function hasLeftSearch(routeId) {
  return (getSearchExit(routeId) || { elsewhere: true }).elsewhere !== true;
}

/**
 * Anota a retirada assinada e apaga o cartão. A da própria conta fica pendente até um servidor a guardar.
 * @param {object} signed Retirada assinada, já conferida.
 * @param {boolean} [pending=true] `false`: um servidor já a guardou.
 */
export function recordSearchExit(signed, pending = true) {
  const id = String(signed?.routeId || "");
  if (!isSafeCardKey(id)) return;
  removeProfileCard(id);
  const { [id]: _old, ...exits } = readExits();
  const active = id === localAccount.getCachedRouteIdSync();
  const own = active || localAccount.listVaultAccountsSync().some((a) => a.routeId === id);
  saveExits({ ...exits, [id]: { at: Number(signed.editedAt), ...(own && { card: signed, pending }), ...(own && !active && { remote: true }) } });
}

/**
 * Chegou um cartão visível mais novo: a retirada deixa de valer. Se este aparelho segue com a busca desligada, foi outro
 * aparelho da conta que publicou, e isso fica anotado (`elsewhere`) em vez de ser desfeito sozinho.
 * @param {string} id Conta.
 * @param {number} at Data do cartão novo.
 */
function clearSearchExit(id, at) {
  const exits = readExits();
  if (!Object.hasOwn(exits, id)) return;
  if (id === localAccount.getCachedRouteIdSync() && !localAccount.getMeshDiscoverable()) exits[id] = { at, elsewhere: true };
  else delete exits[id];
  saveExits(exits);
}

// Só sai do aparelho cartão com nome escolhido: conta só com a chave é a descartável que suja a rede.
// O próprio cartão também não sai quando a pessoa desligou "aparecer na malha" nem enquanto está segurado.
// Sem assinatura (nome visto num post, conta que acabou de voltar) não sai: quem recebe ignora, mas o servidor de memória
// o guardaria no lugar do assinado, e a bio e a foto da pessoa sumiriam.
/**
 * Diz se o cartão pode ser compartilhado com a malha.
 * @param {object} card Cartão
 * @returns {boolean} `true` se pode.
 */
function isShareableCard(card) {
  if (!card.signedCard || !hasChosenCardName(card) || isOwnCardHeld(card.routeId)) return false;
  return card.routeId !== localAccount.getCachedRouteIdSync() || (localAccount.getMeshDiscoverable() && isAllowed("discoverable"));
}

/**
 * Entrada que viaja: a data assinada vai também no topo, onde o servidor a lê para não trocar o novo pelo velho.
 * @param {object} card Cartão do diretório.
 * @returns {object} Entrada.
 */
const toSharedEntry = (card) => ({ ...card, editedAt: Number(card.signedCard.editedAt) });

/**
 * Cartões que este aparelho manda para a memória central e para a malha, e a retirada da conta ativa, se ela saiu da
 * busca. Conta que voltou e ainda procura o próprio cartão espera: a retirada apagaria a bio e a foto que ela busca.
 * @returns {Array<object>} Entradas que podem sair do aparelho.
 */
export function listShareableProfileCards() {
  const me = localAccount.getCachedRouteIdSync();
  const exit = localAccount.getMeshDiscoverable() || isOwnCardHeld(me) ? null : getSearchExit(me)?.card;
  const cards = listDiscoverableProfileCards().filter(isShareableCard).map(toSharedEntry);
  return exit ? [...cards, { routeId: me, discoverable: false, editedAt: exit.editedAt, signedCard: exit }] : cards;
}

/** Operação `listDiscoverableProfileCards` do módulo.
 * @returns {*} Resultado da operação.
 */
export function listDiscoverableProfileCards() {
  const cards = loadCardsMap();
  const exits = readExits();
  const all = Array.from(cards.values()).filter((c) => {
    if (!c || c.discoverable === false || !c.routeId) return false;
    if (Object.hasOwn(exits, c.routeId) && !exits[c.routeId].elsewhere) return false;
    const ts = c.updatedAt || c.timestamp || c.ts || 0;
    return !isBeforeGenesisMs(ts) && c.routeId !== "vx_WAqxgW" && !isTestRouteId(c.routeId);
  });
  const deduped = [];
  for (const card of all) {
    const existingIdx = deduped.findIndex((ex) => isSameCardIdentity(ex, card));
    if (existingIdx >= 0) {
      if ((card.updatedAt || 0) > (deduped[existingIdx].updatedAt || 0)) {
        deduped[existingIdx] = card;
      }
    } else {
      deduped.push(card);
    }
  }
  return deduped;
}

/** Reset de estado interno para testes.
 */
export function __resetProfileCardsForTests() {
  try {
    localStorage.removeItem(CARDS_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Resolve o nome exibido do perfil.
 * @param {object} args Dados (`id`, `card`, `mockProf`, `myId`, `enrich`)
 * @returns {string} Nome.
 */
function resolveDisplayName({ id, card, mockProf, myId, enrich }) {
  if (myId === id) {
    const selfName = localAccount.getDisplayName();
    if (selfName) return selfName;
    if (enrich?.displayName) return enrich.displayName;
  }
  if (card?.name) return card.name;
  if (enrich?.displayName) return enrich.displayName;
  if (mockProf?.name) return mockProf.name;
  const mockDisp = mock.getAuthorDisplay(id);
  if (mockDisp) return mockDisp;
  return id.slice(0, 12);
}

/**
 * Resolve o avatar do perfil.
 * @param {object} args Dados (`id`, `card`, `enrich`, `mockProf`)
 * @returns {string} Avatar.
 */
function resolveAvatar({ id, card, enrich, mockProf }) {
  if (card?.avatarUrl) return card.avatarUrl;
  if (card?.avatar) return card.avatar;
  if (enrich?.avatarUrl) return enrich.avatarUrl;
  if (mockProf?.avatar) return mockProf.avatar;
  return mock.getAuthorAvatar(id) || "";
}

/**
 * Resolve o handle do perfil.
 * @param {object} args Dados (`id`, `card`, `mockProf`)
 * @returns {string} Handle, ou texto vazio.
 */
function resolveHandle({ id, card, mockProf }) {
  if (card?.handle) return card.handle;
  if (mockProf?.handle) return mockProf.handle;
  return mock.getAuthorHandle(id) || "";
}

/**
 * Resolve a bio do perfil.
 * @param {object} args Dados (`card`, `enrich`, `mockProf`)
 * @returns {string} Bio, ou texto vazio.
 */
function resolveBio({ card, enrich, mockProf }) {
  if (card?.bio) return card.bio;
  if (enrich?.bio) return enrich.bio;
  if (mockProf?.readme) return mockProf.readme.slice(0, 120);
  return "";
}

/**
 * Resolve o texto de apresentação (README) do perfil.
 * @param {object} args Dados (`id`, `mockProf`)
 * @returns {string} Texto, ou vazio.
 */
function resolveReadme({ id, mockProf }) {
  if (mockProf?.readme) return mockProf.readme;
  return mock.getAuthorReadme(id) || "";
}

/**
 * Resolve os metadados de identidade do perfil.
 * @param {object} args Dados (`id`, `card`, `mockProf`, `myId`)
 * @returns {object} Metadados.
 */
function resolveIdentityMeta({ id, card, mockProf, myId }) {
  if (myId && myId === id) {
    const local = getLocalIdentityMeta(id);
    if (hasAnyIdentityMeta(local)) return local;
  }
  return pickIdentityMeta(card, mockProf);
}

/** Operação `resolveProfile` do módulo.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.
 */
export async function resolveProfile(routeId) {
  const id = String(routeId || "").trim();
  if (!id) return { routeId: "", name: "", handle: "", avatar: "", bio: "", pronouns: "", gender: "", orientation: "" };

  if (isWelcomeRouteId(id)) {
    const w = getWelcomeProfile();
    return { routeId: w.routeId, name: w.name, handle: w.handle, avatar: w.avatar, bio: w.bio, readme: w.readme, ...pickIdentityMeta(), isSystem: true };
  }

  const card = getProfileCard(id);
  const mockProf = mock.getMockProfile(id);
  const myId = await localAccount.getRouteId();
  const enrich = myId === id ? localAccount.getProfileEnrichment() : null;
  const ctx = { id, card, mockProf, myId, enrich };

  return {
    routeId: id,
    name: resolveDisplayName(ctx),
    handle: resolveHandle(ctx),
    avatar: resolveAvatar(ctx),
    bio: resolveBio(ctx),
    readme: resolveReadme(ctx),
    ...resolveIdentityMeta(ctx),
  };
}

/** Obtém AuthorDisplaySync.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.
 */
export function getAuthorDisplaySync(routeId) {
  if (isWelcomeRouteId(routeId)) return getWelcomeProfile().name;
  const card = getProfileCard(routeId);
  if (card?.name) return card.name;
  const mockName = mock.getAuthorDisplay(routeId);
  if (mockName) return mockName;
  const myId = localAccount.getCachedRouteIdSync();
  if (myId === routeId) {
    const selfName = localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName || "";
    if (selfName) return selfName;
  }
  if (typeof localAccount.listVaultAccountsSync === "function") {
    const vault = localAccount.listVaultAccountsSync();
    const match = vault.find((v) => v.routeId === routeId);
    if (match?.displayName) return match.displayName;
  }
  return "";
}

/** Obtém AuthorAvatarSync.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.
 */
export function getAuthorAvatarSync(routeId) {
  if (isWelcomeRouteId(routeId)) return getWelcomeProfile().avatar;
  const card = getProfileCard(routeId);
  if (card?.avatarUrl || card?.avatar) return card.avatarUrl || card.avatar;
  const mockAv = mock.getAuthorAvatar(routeId);
  if (mockAv) return mockAv;
  const myId = localAccount.getCachedRouteIdSync();
  if (myId === routeId) {
    const e = localAccount.getProfileEnrichment();
    if (e?.avatarUrl) return e.avatarUrl;
  }
  if (typeof localAccount.listVaultAccountsSync === "function") {
    const vault = localAccount.listVaultAccountsSync();
    const match = vault.find((v) => v.routeId === routeId);
    if (match?.avatarUrl) return match.avatarUrl;
  }
  return "";
}

/**
 * Busca o cartão do perfil na rede e o guarda no diretório local.
 * @param {string} id Id de rota ou endereço
 * @returns {Promise<object|null>} Cartão, ou `null`.
 */
async function loadAndCacheOnChainProfile(id) {
  const isRoute = id.startsWith("vx_");
  const gql = await import("./graphql.js");
  const onChain = await gql.fetchProfileCardOnChain(isRoute ? { routeId: id } : { address: id });
  if (!onChain) return null;

  const cardData = {
    name: onChain.displayName || onChain.name || "",
    bio: onChain.bio || "",
    avatarUrl: onChain.avatarUrl || "",
    ...pickIdentityMeta(onChain),
    arweaveAddress: onChain.owner || "",
    onChainTxId: onChain.txId || "",
    discoverable: onChain.discoverable,
  };

  const key = onChain.routeId || id;
  setProfileCard(key, cardData);
  if (onChain.owner && onChain.routeId) setProfileCard(onChain.owner, cardData);
  return { routeId: key, ...cardData };
}

/** Busca AndCacheOnChainProfile nos gateways configurados (deduplicando chamadas concorrentes).
 * @param {*} [target] Parâmetro `target`.
 * @returns {*} Resultado da operação.
 */
export async function fetchAndCacheOnChainProfile(target) {
  const id = String(target || "").trim();
  if (!id) return null;
  return dedupeAsync(`profile-onchain:${id}`, () => loadAndCacheOnChainProfile(id));
}
