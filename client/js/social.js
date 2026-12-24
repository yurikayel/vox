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
/** Dona dos dados guardados sem conta: um `routeId`, ou `NO_OWNER` se a dona saiu deste aparelho. */
const UNOWNED_OWNER_KEY = "vox-unowned-data-owner-v1";
const NO_OWNER = "-";
const ACCOUNT_DATA_KEYS = [
  CONTACTS_KEY, LIKES_KEY, SAVED_KEY, STARS_KEY, WATCHED_KEY, PINNED_KEY, README_KEY, GITHUB_KEY, COMMENT_REACT_KEY,
  EXPLODE_COUNTS_KEY,
];

/** Dona que ainda não coube no armazenamento cheio; vale nesta aba até gravar. */
let ownerNotSaved = "";

/**
 * Conta ativa gravada no aparelho. Lida direto do armazenamento: `identity/` importa a agenda, e importá-lo aqui fecharia um ciclo.
 * @returns {string} `routeId`, ou "" sem conta.
 */
function activeRouteId() {
  try {
    const id = JSON.parse(localStorage.getItem("vox-local-account-v1"))?.routeId;
    return typeof id === "string" ? id : "";
  } catch {
    return "";
  }
}

/**
 * Dona registrada dos dados sem conta.
 * @returns {string} `routeId`, `NO_OWNER`, ou "" se ainda não há.
 */
function unownedDataOwner() {
  return localStorage.getItem(UNOWNED_OWNER_KEY) || ownerNotSaved;
}

/**
 * Entrega à conta ativa os dados guardados sem conta, se ainda não têm dona. Só a primeira vez vale. Roda ao abrir o app
 * e a cada troca de conta, antes de uma segunda conta poder ler qualquer coisa.
 * @returns {string} A dona, ou "" se ainda não há conta.
 */
export function claimUnownedData() {
  try {
    const saved = localStorage.getItem(UNOWNED_OWNER_KEY);
    if (saved) return saved;
    ownerNotSaved = ownerNotSaved || activeRouteId();
    if (!ownerNotSaved) return "";
    localStorage.setItem(UNOWNED_OWNER_KEY, ownerNotSaved);
    const owner = ownerNotSaved;
    ownerNotSaved = "";
    return owner;
  } catch {
    return ownerNotSaved;
  }
}

/**
 * Chave dos dados da conta ativa. Sem conta é a chave antiga; se ela já tem dona, é uma à parte, para não mostrar nem
 * alterar os dados de ninguém.
 * @param {string} base Chave sem conta.
 * @param {string} routeId Conta ativa, ou "".
 * @returns {string}
 */
function accountKey(base, routeId) {
  if (routeId) return `${base}:${routeId}`;
  return unownedDataOwner() ? `${base}:sem-conta` : base;
}

/**
 * Lê um dado da conta ativa.
 * @param {string} base Chave sem conta.
 * @returns {string|null} Texto guardado, ou `null`.
 */
export function readAccountData(base) {
  try {
    const routeId = activeRouteId();
    const own = localStorage.getItem(accountKey(base, routeId));
    if (own !== null || !routeId) return own;
    return claimUnownedData() === routeId ? localStorage.getItem(base) : null;
  } catch {
    return null;
  }
}

/**
 * Grava um dado da conta ativa. Para apagar, grave vazio: sem a chave da conta, a dona voltaria a ler a antiga.
 * @param {string} base Chave sem conta.
 * @param {string} value Texto a guardar.
 * @returns {boolean} `true` se gravou.
 */
export function writeAccountData(base, value) {
  try {
    localStorage.setItem(accountKey(base, activeRouteId()), value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Apaga os dados de uma conta removida do aparelho. A chave antiga fica (pode ter dados de mais de uma conta, de antes
 * da separação), mas deixa de aparecer para qualquer conta; só "apagar tudo do aparelho" a apaga.
 * @param {string} routeId Conta removida.
 * @returns {void}
 */
export function dropAccountData(routeId) {
  if (!routeId) return;
  try {
    for (const base of ACCOUNT_DATA_KEYS) localStorage.removeItem(`${base}:${routeId}`);
    if (unownedDataOwner() === routeId) localStorage.setItem(UNOWNED_OWNER_KEY, NO_OWNER);
  } catch {
    /* armazenamento indisponível: nada a apagar */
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