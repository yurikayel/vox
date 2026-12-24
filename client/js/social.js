/**
 * @file Preferências sociais locais (curtidas, estrelas, salvos, acompanhar) em `localStorage`.
 *
 * Métricas locais são privadas deste aparelho e não substituem contadores de rede.
 *
 * Cada conta do aparelho tem os seus dados, na chave `<base>:<routeId>`; a agenda (`contacts.js`) usa as mesmas funções.
 * O que versões antigas (ou quem só lia, sem conta) deixaram na chave sem conta é da primeira conta ativa: em vez de
 * copiar, grava-se uma vez quem é a dona, e só ela lê a chave antiga, até a primeira gravação criar a chave dela. A
 * chave antiga nunca é alterada depois disso, então repetir a abertura, abrir duas abas ou ficar sem espaço não perde nada.
 */

import { mergeContactLists } from "./shared/device-merge.js";

const LIKES_KEY = "vox-liked-posts";
const SAVED_KEY = "vox-saved-posts";
const STARS_KEY = "vox-starred-posts";
const WATCHED_KEY = "vox-watched-profiles";
const PINNED_KEY = "vox-pinned-posts";
const README_KEY = "vox-profile-readme";
const GITHUB_KEY = "vox-profile-github";
const COMMENT_REACT_KEY = "vox-liked-comments";
const EXPLODE_COUNTS_KEY = "vox-explode-counts";

/** Agenda de contatos (`contacts.js`). */
export const CONTACTS_KEY = "vox-contacts-v1";
/** Avisos de "quem adicionou você" (`contact-notify.js`). */
export const ADDED_BY_KEY = "vox-added-by-v1";
/** Contas que podem ler os dados guardados sem conta: `dona|outras que já existiam`, ou `NO_OWNER` se todas saíram. */
const UNOWNED_OWNER_KEY = "vox-unowned-data-owner-v1";
const NO_OWNER = "-";
/** `conta ativa|conta provisória de onde ela veio`: diz de quem são os dados se a provisória sair da lista sozinha. */
const LAST_ACCOUNTS_KEY = "vox-last-accounts-v1";
const TEXT_KEYS = [README_KEY, GITHUB_KEY];
const ACCOUNT_DATA_KEYS = [
  CONTACTS_KEY, ADDED_BY_KEY, LIKES_KEY, SAVED_KEY, STARS_KEY, WATCHED_KEY, PINNED_KEY, COMMENT_REACT_KEY,
  EXPLODE_COUNTS_KEY, ...TEXT_KEYS,
];

/** Donas que ainda não couberam no armazenamento cheio; valem nesta aba até gravar. */
let ownersNotSaved = "";

/**
 * Lê JSON; ilegível ou ausente vira `null`.
 * @param {string|null} text Texto guardado.
 * @returns {*}
 */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Conta ativa gravada no aparelho. Lida direto do armazenamento: `identity/` importa a agenda, e importá-lo aqui fecharia um ciclo.
 * @returns {string} `routeId` (público: hash da chave pública), ou "" sem conta.
 */
function activeRouteId() {
  const id = parseJson(localStorage.getItem("vox-local-account-v1"))?.routeId;
  return typeof id === "string" ? id : "";
}

/**
 * Contas guardadas neste aparelho, por `routeId`.
 * @returns {Record<string, {displayName?: string}>}
 */
function accountsOnDevice() {
  return parseJson(localStorage.getItem("vox-accounts-vault-v1")) || {};
}

/**
 * Contas que podem ler os dados guardados sem conta; a primeira é a dona, a única que os lê agora.
 * @returns {string[]} Vazio se ainda não foram entregues.
 */
function unownedDataOwners() {
  return (localStorage.getItem(UNOWNED_OWNER_KEY) || ownersNotSaved).split("|").filter(Boolean);
}

/**
 * Entrega os dados sem conta à conta ativa, só na primeira vez. As outras contas que já estavam no aparelho ficam anotadas:
 * os dados podem ser delas também, e uma os recebe se a dona for removida. Conta criada depois nunca os recebe.
 * @returns {string} A dona, ou "" se ainda não há conta.
 */
function claimOwner() {
  if (!localStorage.getItem(UNOWNED_OWNER_KEY)) {
    const active = activeRouteId();
    if (!ownersNotSaved && active) {
      ownersNotSaved = [active, ...Object.keys(accountsOnDevice()).filter((id) => id !== active)].join("|");
    }
    try {
      if (ownersNotSaved) localStorage.setItem(UNOWNED_OWNER_KEY, ownersNotSaved);
      ownersNotSaved = "";
    } catch {
      /* armazenamento cheio: tenta de novo na próxima leitura */
    }
  }
  return unownedDataOwners()[0] || "";
}

/**
 * Junta avisos de contato, um por autor; no empate de autor fica o mais novo.
 * @param {object[]} mine Da conta que fica.
 * @param {object[]} other Da outra.
 * @returns {object[]}
 */
function mergeNotices(mine, other) {
  const byAuthor = new Map(mine.map((n) => [n?.routeId, n]));
  for (const n of other) if (!(Number(byAuthor.get(n?.routeId)?.ts) >= Number(n?.ts))) byAuthor.set(n?.routeId, n);
  return [...byAuthor.values()];
}

/**
 * Junta um dado de duas contas sem apagar nada da que fica. Texto (apresentação, GitHub) não se junta: vale o dela.
 * @param {string} base Chave sem conta.
 * @param {string|null} mine Dado da conta que fica.
 * @param {string} other Dado da outra.
 * @returns {string} Dado a guardar.
 */
function mergeData(base, mine, other) {
  if (TEXT_KEYS.includes(base)) return mine ?? other;
  const [a, b] = [parseJson(mine), parseJson(other)];
  if (!a || !b) return a ? mine : other;
  if (base === CONTACTS_KEY) return JSON.stringify(mergeContactLists(a, b));
  if (base === ADDED_BY_KEY) return JSON.stringify(mergeNotices(a, b));
  return JSON.stringify(Array.isArray(a) ? [...new Set([...a, ...b])] : { ...b, ...a });
}

/**
 * Quem lia sem ter entrado usa uma conta provisória, sem nome. Ao entrar na conta de verdade, a provisória pode sair da lista
 * sozinha (`cleanupSupersededIdentity`): os dados dela passam à conta que entrou, juntos com os dela. As chaves da provisória só
 * saem depois de tudo gravado; sem espaço, ficam e a próxima leitura tenta de novo. Texto que perdeu para o da conta que entrou
 * também fica guardado na chave da provisória: não aparece, mas não se apaga sem avisar.
 */
function adoptProvisionalData() {
  const [active, from] = (localStorage.getItem(LAST_ACCOUNTS_KEY) || "").split("|");
  const listed = from ? accountsOnDevice() : {};
  if (!from || listed[from] || !listed[active]) return;
  const owners = unownedDataOwners();
  try {
    for (const base of ACCOUNT_DATA_KEYS) {
      const theirs = localStorage.getItem(`${base}:${from}`) ?? (owners[0] === from ? localStorage.getItem(base) : null);
      const key = `${base}:${active}`;
      if (theirs !== null) localStorage.setItem(key, mergeData(base, localStorage.getItem(key), theirs));
    }
    if (owners.includes(from)) {
      localStorage.setItem(UNOWNED_OWNER_KEY, [...new Set(owners.map((id) => (id === from ? active : id)))].join("|"));
    }
    localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|`);
    for (const base of ACCOUNT_DATA_KEYS) {
      const theirs = `${base}:${from}`;
      const lost = TEXT_KEYS.includes(base) && localStorage.getItem(theirs) !== localStorage.getItem(`${base}:${active}`);
      if (!lost) localStorage.removeItem(theirs);
    }
  } catch {
    /* armazenamento cheio: nada saiu do lugar */
  }
}

/**
 * Acerta de quem são os dados deste aparelho. Roda ao abrir o app e a cada troca de conta, antes de a conta que entra poder
 * ler qualquer coisa: entrega os dados sem dona e anota a conta provisória de onde se veio.
 * @returns {void}
 */
export function claimUnownedData() {
  try {
    adoptProvisionalData();
    claimOwner();
    const active = activeRouteId();
    const before = (localStorage.getItem(LAST_ACCOUNTS_KEY) || "").split("|")[0];
    if (!active || active === before) return;
    const entry = accountsOnDevice()[before];
    const provisional = entry && /^(vx_|$)/.test(entry.displayName || "");
    localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|${provisional ? before : ""}`);
  } catch {
    /* armazenamento indisponível: a próxima leitura tenta de novo */
  }
}

/**
 * Chave dos dados de uma conta. Sem conta é a chave antiga; se ela já tem dona, é uma à parte, para não mostrar nem
 * alterar os dados de ninguém.
 * @param {string} base Chave sem conta.
 * @param {string} routeId Conta, ou "".
 * @returns {string}
 */
function accountKey(base, routeId) {
  if (routeId) return `${base}:${routeId}`;
  return unownedDataOwners().length ? `${base}:sem-conta` : base;
}

/**
 * Lê um dado de uma conta.
 * @param {string} base Chave sem conta.
 * @param {string} [routeId] Conta; sem ela, a ativa.
 * @returns {string|null} Texto guardado, ou `null`.
 */
export function readAccountData(base, routeId = "") {
  try {
    adoptProvisionalData();
    const id = routeId || activeRouteId();
    const own = localStorage.getItem(accountKey(base, id));
    if (own !== null || !id) return own;
    return claimOwner() === id ? localStorage.getItem(base) : null;
  } catch {
    return null;
  }
}

/**
 * Grava um dado de uma conta. Para apagar, grave vazio: sem a chave da conta, a dona voltaria a ler a antiga.
 * @param {string} base Chave sem conta.
 * @param {string} value Texto a guardar.
 * @param {string} [routeId] Conta; sem ela, a ativa.
 * @returns {boolean} `true` se gravou.
 */
export function writeAccountData(base, value, routeId = "") {
  try {
    localStorage.setItem(accountKey(base, routeId || activeRouteId()), value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Apaga os dados de uma conta removida do aparelho. Se ela era a dona dos dados antigos, eles passam a outra conta que já
 * existia quando foram entregues (a ativa, de preferência); sem nenhuma, ficam guardados sem que conta alguma os leia. A chave
 * antiga só sai com "apagar tudo do aparelho".
 * @param {string} routeId Conta removida.
 * @returns {void}
 */
export function dropAccountData(routeId) {
  if (!routeId) return;
  try {
    for (const base of ACCOUNT_DATA_KEYS) localStorage.removeItem(`${base}:${routeId}`);
    const owners = unownedDataOwners();
    const active = activeRouteId();
    const heirs = owners.filter((id) => id !== routeId).sort((a, b) => (b === active) - (a === active));
    if (heirs.length === owners.length) return;
    localStorage.setItem(UNOWNED_OWNER_KEY, heirs.join("|") || NO_OWNER);
    if (owners[0] === routeId && heirs[0]) giveOldDataTo(heirs[0]);
  } catch {
    /* armazenamento indisponível: nada a apagar */
  }
}

/**
 * Junta os dados antigos ao que a nova dona já tinha gravado; onde ela não tem nada, ela lê a chave antiga direto.
 * @param {string} routeId Nova dona.
 */
function giveOldDataTo(routeId) {
  for (const base of ACCOUNT_DATA_KEYS) {
    const mine = localStorage.getItem(`${base}:${routeId}`);
    const old = localStorage.getItem(base);
    if (mine !== null && old !== null) writeAccountData(base, mergeData(base, mine, old), routeId);
  }
}

/**
 * Lê um conjunto de textos da conta ativa.
 * @param {string} key Chave
 * @returns {Set<string>} Conjunto lido, ou vazio.
 */
function loadSet(key) {
  try {
    return new Set(JSON.parse(readAccountData(key) || "[]"));
  } catch {
    return new Set();
  }
}

/**
 * Grava um conjunto de textos da conta ativa.
 * @param {string} key Chave
 * @param {Set<string>} set Conjunto
 */
function saveSet(key, set) {
  writeAccountData(key, JSON.stringify(Array.from(set)));
}

/**
 * Lê um mapa da conta ativa.
 * @param {string} key Chave
 * @returns {object} Mapa lido, ou vazio.
 */
function loadMap(key) {
  try {
    return JSON.parse(readAccountData(key) || "{}");
  } catch {
    return {};
  }
}

/**
 * Grava um mapa da conta ativa.
 * @param {string} key Chave
 * @param {object} map Mapa
 */
function saveMap(key, map) {
  writeAccountData(key, JSON.stringify(map));
}

/* --- Curtidas (Likes ❤️) --- */

/**
 * Indica curtida local no post.
 * @param {string} postId Id do post.
 * @returns {boolean}
 */
export function isLiked(postId) {
  if (!postId) return false;
  return loadSet(LIKES_KEY).has(postId);
}

/**
 * Contagem exibida somando base de rede e curtida local.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {number}
 */
export function getLikesCount(postId, baseCount = 0) {
  const base = Number(baseCount) || 0;
  return isLiked(postId) ? base + 1 : base;
}

/**
 * Alterna curtida local e devolve estado e contagem ajustada.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {{ liked: boolean, count: number }}
 */
export function toggleLike(postId, baseCount = 0) {
  if (!postId) return { liked: false, count: Number(baseCount) || 0 };
  const set = loadSet(LIKES_KEY);
  let liked = false;
  if (set.has(postId)) {
    set.delete(postId);
    liked = false;
  } else {
    set.add(postId);
    liked = true;
  }
  saveSet(LIKES_KEY, set);
  const count = (Number(baseCount) || 0) + (liked ? 1 : 0);
  return { liked, count };
}

/* --- Reações em comentários (♥ local) --- */

/**
 * Indica reação local em comentário.
 * @param {string} commentId Id do comentário.
 * @returns {boolean}
 */
export function isCommentReacted(commentId) {
  if (!commentId) return false;
  return loadSet(COMMENT_REACT_KEY).has(commentId);
}

/**
 * Contagem de reações no comentário com ajuste local.
 * @param {string} commentId Id do comentário.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {number}
 */
export function getCommentReactCount(commentId, baseCount = 0) {
  const base = Number(baseCount) || 0;
  return isCommentReacted(commentId) ? base + 1 : base;
}

/**
 * Alterna reação local no comentário.
 * @param {string} commentId Id do comentário.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {{ reacted: boolean, count: number }}
 */
export function toggleCommentReact(commentId, baseCount = 0) {
  if (!commentId) return { reacted: false, count: Number(baseCount) || 0 };
  const set = loadSet(COMMENT_REACT_KEY);
  let reacted = false;
  if (set.has(commentId)) {
    set.delete(commentId);
    reacted = false;
  } else {
    set.add(commentId);
    reacted = true;
  }
  saveSet(COMMENT_REACT_KEY, set);
  const count = (Number(baseCount) || 0) + (reacted ? 1 : 0);
  return { reacted, count };
}

/* --- Estrelas (Stars ⭐ - GitHub UX) --- */

/**
 * Indica estrela local no post.
 * @param {string} postId Id do post.
 * @returns {boolean}
 */
export function isStarred(postId) {
  if (!postId) return false;
  return loadSet(STARS_KEY).has(postId);
}

/**
 * Contagem de estrelas com ajuste local.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {number}
 */
export function getStarsCount(postId, baseCount = 0) {
  const base = Number(baseCount) || 0;
  return isStarred(postId) ? base + 1 : base;
}

/**
 * Alterna estrela local.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {{ starred: boolean, count: number }}
 */
export function toggleStar(postId, baseCount = 0) {
  if (!postId) return { starred: false, count: Number(baseCount) || 0 };
  const set = loadSet(STARS_KEY);
  let starred = false;
  if (set.has(postId)) {
    set.delete(postId);
    starred = false;
  } else {
    set.add(postId);
    starred = true;
  }
  saveSet(STARS_KEY, set);
  const count = (Number(baseCount) || 0) + (starred ? 1 : 0);
  return { starred, count };
}

/**
 * Ids de posts com estrela local.
 * @returns {string[]}
 */
export function getStarredPostIds() {
  return Array.from(loadSet(STARS_KEY));
}

/* --- Salvos / Favoritos (Bookmarks 🔖) --- */

/**
 * Indica post salvo localmente.
 * @param {string} postId Id do post.
 * @returns {boolean}
 */
export function isSaved(postId) {
  if (!postId) return false;
  return loadSet(SAVED_KEY).has(postId);
}

/**
 * Alterna salvamento local.
 * @param {string} postId Id do post.
 * @returns {boolean} Novo estado `saved`.
 */
export function toggleSave(postId) {
  if (!postId) return false;
  const set = loadSet(SAVED_KEY);
  let saved = false;
  if (set.has(postId)) {
    set.delete(postId);
    saved = false;
  } else {
    set.add(postId);
    saved = true;
  }
  saveSet(SAVED_KEY, set);
  return saved;
}

/**
 * Ids de posts salvos.
 * @returns {string[]}
 */
export function getSavedPostIds() {
  return Array.from(loadSet(SAVED_KEY));
}

/* --- Acompanhar Perfis (Watch 👁️ / Seguindo) --- */

/**
 * Indica acompanhamento local do perfil.
 * @param {string} routeId Rota do perfil.
 * @returns {boolean}
 */
export function isWatching(routeId) {
  if (!routeId) return false;
  return loadSet(WATCHED_KEY).has(routeId);
}

/**
 * Alterna acompanhamento do perfil.
 * @param {string} routeId Rota do perfil.
 * @returns {boolean} Novo estado `watching`.
 */
export function toggleWatch(routeId) {
  if (!routeId) return false;
  const set = loadSet(WATCHED_KEY);
  let watching = false;
  if (set.has(routeId)) {
    set.delete(routeId);
    watching = false;
  } else {
    set.add(routeId);
    watching = true;
  }
  saveSet(WATCHED_KEY, set);
  return watching;
}

/**
 * Rotas de perfis acompanhados.
 * @returns {string[]}
 */
export function getWatchedProfiles() {
  return Array.from(loadSet(WATCHED_KEY));
}

/**
 * Contador de seguidores com +1 local se acompanha o perfil.
 * @param {string} routeId Rota do perfil.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {number}
 */
export function getFollowersCount(routeId, baseCount = 0) {
  const base = Number(baseCount) || 0;
  return isWatching(routeId) ? base + 1 : base;
}

/* --- Posts Fixados (Pinned 📌) --- */

/**
 * Id do post fixado no perfil, se houver.
 * @param {string} routeId Rota do perfil.
 * @returns {string}
 */
export function getPinnedPostId(routeId) {
  if (!routeId) return "";
  const map = loadMap(PINNED_KEY);
  return map[routeId] || "";
}

/**
 * Fixa ou remove fixação de post no perfil.
 * @param {string} routeId Rota do perfil.
 * @param {string} postId Id do post; vazio remove.
 * @returns {boolean}
 */
export function setPinnedPostId(routeId, postId) {
  if (!routeId) return false;
  const map = loadMap(PINNED_KEY);
  if (!postId) {
    delete map[routeId];
  } else {
    map[routeId] = postId;
  }
  saveMap(PINNED_KEY, map);
  return true;
}

/**
 * Indica se o post é o fixado do perfil.
 * @param {string} routeId Rota do perfil.
 * @param {string} postId Id do post.
 * @returns {boolean}
 */
export function isPostPinned(routeId, postId) {
  if (!routeId || !postId) return false;
  return getPinnedPostId(routeId) === postId;
}

/* --- Perfil README & GitHub Link --- */

/**
 * Texto README do perfil da conta ativa, guardado neste aparelho.
 * @returns {string}
 */
export function getLocalReadme() {
  return readAccountData(README_KEY) || "";
}

/**
 * Grava README local do perfil.
 * @param {string} text Markdown ou texto livre.
 * @returns {boolean}
 */
export function setLocalReadme(text) {
  return writeAccountData(README_KEY, String(text || ""));
}

/**
 * Usuário GitHub associado ao perfil da conta ativa neste aparelho.
 * @returns {string}
 */
export function getLocalGithubHandle() {
  return readAccountData(GITHUB_KEY) || "";
}

/**
 * Define ou remove handle GitHub local (sem `@` inicial).
 * @param {string} handle Nome de usuário; vazio remove.
 * @returns {boolean}
 */
export function setLocalGithubHandle(handle) {
  return writeAccountData(GITHUB_KEY, String(handle || "").replace(/^@+/, "").trim());
}

/* --- Disparos EXPLODE! (📢 Métrica Cívica de Alcance) --- */

/**
 * Indica se já houve disparo EXPLODE registrado localmente para o post.
 * @param {string} postId Id do post.
 * @returns {boolean}
 */
export function isExploded(postId) {
  if (!postId) return false;
  const map = loadMap(EXPLODE_COUNTS_KEY);
  return (Number(map[postId]) || 0) > 0;
}

/**
 * Contagem de explodes somando base e registros locais.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {number}
 */
export function getExplodesCount(postId, baseCount = 0) {
  const base = Number(baseCount) || 0;
  if (!postId) return base;
  const map = loadMap(EXPLODE_COUNTS_KEY);
  return base + (Number(map[postId]) || 0);
}

/**
 * Incrementa contador local de EXPLODE para o post.
 * @param {string} postId Id do post.
 * @param {number} [baseCount=0] Contador remoto.
 * @returns {{ count: number, isNew: boolean }}
 */
export function recordExplosion(postId, baseCount = 0) {
  if (!postId) return { count: Number(baseCount) || 0, isNew: false };
  const map = loadMap(EXPLODE_COUNTS_KEY);
  const current = Number(map[postId]) || 0;
  const isNew = current === 0;
  map[postId] = current + 1;
  saveMap(EXPLODE_COUNTS_KEY, map);
  return { count: (Number(baseCount) || 0) + map[postId], isNew };
}