/**
 * @file Preferências sociais locais (curtidas, estrelas, salvos, acompanhar) em `localStorage`.
 *
 * Métricas locais são privadas deste aparelho e não substituem contadores de rede.
 *
 * Cada conta tem os seus dados em `<base>:<routeId>`; a agenda (`contacts.js`) usa as mesmas funções. O que havia sem conta não se
 * copia: grava-se quem é a dona, e só ela lê a chave antiga, que não muda mais. Regras: docs/IDENTITY.md, "Dados sociais por conta".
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
/** Contas bloqueadas (`moderation.js`). */
export const BLOCKED_KEY = "vox-moderation-blocked-v1";
/** Contas que podem ler os dados guardados sem conta: `dona|outras que já existiam`, ou `NO_OWNER` se todas saíram. */
const UNOWNED_OWNER_KEY = "vox-unowned-data-owner-v1";
const NO_OWNER = "-";
/**
 * `ativa|conta sem nome de onde se veio|estado`. Vazio: junta se ela sair da lista; `volta`: junta já; `duvida`: não junta;
 * `aviso`: não junta e falta avisar.
 */
const LAST_ACCOUNTS_KEY = "vox-last-accounts-v1";
const TEXT_KEYS = [README_KEY, GITHUB_KEY];
const ACCOUNT_DATA_KEYS = [
  CONTACTS_KEY, ADDED_BY_KEY, BLOCKED_KEY, LIKES_KEY, SAVED_KEY, STARS_KEY, WATCHED_KEY, PINNED_KEY, COMMENT_REACT_KEY,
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

/** Extrai apenas o identificador público de rota, evitando repassar qualquer dado inesperado do cofre. */
const safeRouteId = (value) => /^[\w-]{1,64}$/.exec(String(value || ""))?.[0] || "";

/**
 * Conta ativa. Lida direto do armazenamento: importar `identity/` aqui fecharia um ciclo.
 * @returns {string} `routeId` (público: hash da chave pública), ou "" sem conta.
 */
export function activeRouteId() {
  return safeRouteId(parseJson(localStorage.getItem("vox-local-account-v1"))?.routeId);
}

/**
 * Contas guardadas neste aparelho, por `routeId`.
 * @returns {Record<string, {displayName?: string}>}
 */
export function accountsOnDevice() {
  return parseJson(localStorage.getItem("vox-accounts-vault-v1")) || {};
}

/**
 * Identificadores públicos (`routeId`) das contas guardadas neste aparelho, validados.
 * @returns {string[]}
 */
export function knownDeviceRouteIds() {
  return Object.keys(accountsOnDevice()).map(safeRouteId).filter(Boolean);
}

/**
 * Contas que podem ler os dados guardados sem conta; a primeira é a dona, a única que os lê agora.
 * @returns {string[]} Vazio se ainda não foram entregues.
 */
function unownedDataOwners() {
  return (localStorage.getItem(UNOWNED_OWNER_KEY) || ownersNotSaved).split("|").filter(Boolean);
}

/**
 * Entrega os dados sem conta à conta ativa, uma vez, e anota as outras que já existiam: só elas podem herdá-los.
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
 * Junta avisos de contato ou bloqueios, um por conta; no empate fica o mais novo.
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
 * Junta um dado de duas contas. Texto não se junta: vale o da conta que fica.
 * @param {string} base Chave sem conta.
 * @param {string|null} mine Dado da conta que fica.
 * @param {string} other Dado da outra.
 * @returns {string} Dado a guardar.
 */
export function mergeData(base, mine, other) {
  if (TEXT_KEYS.includes(base)) return mine ?? other;
  const [a, b] = [parseJson(mine), parseJson(other)];
  if (!a || !b) return a ? mine : other;
  if (base === CONTACTS_KEY) return JSON.stringify(mergeContactLists(a, b));
  if (base === ADDED_BY_KEY || base === BLOCKED_KEY) return JSON.stringify(mergeNotices(a, b));
  return JSON.stringify(Array.isArray(a) ? [...new Set([...a, ...b])] : { ...b, ...a });
}

/**
 * De onde se veio na última troca de conta (`LAST_ACCOUNTS_KEY`).
 * @returns {string[]} Conta ativa, conta sem nome anterior e estado.
 */
function lastAccounts() {
  return (localStorage.getItem(LAST_ACCOUNTS_KEY) || "").split("|");
}

/**
 * O que uma conta lê hoje: a chave dela ou, se é a dona e ainda não regravou, a antiga.
 * @param {string} base Chave sem conta.
 * @param {string} routeId Conta.
 * @returns {string|null}
 */
function visibleData(base, routeId) {
  return localStorage.getItem(`${base}:${routeId}`) ?? (unownedDataOwners()[0] === routeId ? localStorage.getItem(base) : null);
}

/**
 * Tira as chaves da provisória que saiu da lista. Texto que não valeu fica guardado.
 * @param {string} from Conta provisória.
 * @param {string} active Conta que entrou.
 */
function dropJoinedData(from, active) {
  for (const base of ACCOUNT_DATA_KEYS) {
    const theirs = `${base}:${from}`;
    const lost = TEXT_KEYS.includes(base) && localStorage.getItem(theirs) !== localStorage.getItem(`${base}:${active}`);
    if (!lost) localStorage.removeItem(theirs);
  }
}

/**
 * Junta os dados da conta provisória aos da que entrou. Se a provisória segue na lista, fica com a cópia dela. Sem espaço, a
 * próxima leitura tenta de novo.
 */
function adoptProvisionalData() {
  const [active, from, state] = lastAccounts();
  const listed = from ? accountsOnDevice() : {};
  if (!from || !listed[active] || (listed[from] ? state !== "volta" : state === "duvida" || state === "aviso")) return;
  const owners = unownedDataOwners();
  try {
    for (const base of ACCOUNT_DATA_KEYS) {
      const theirs = visibleData(base, from);
      if (theirs !== null) localStorage.setItem(`${base}:${active}`, mergeData(base, visibleData(base, active), theirs));
    }
    if (owners.includes(from)) {
      // Quem entrou já tem a cópia: herdar os antigos depois traria de volta o que apagou.
      const left = listed[from] ? owners.filter((id) => id !== active || owners[0] !== from) : owners.map((id) => (id === from ? active : id));
      localStorage.setItem(UNOWNED_OWNER_KEY, [...new Set(left)].join("|"));
    }
    localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|`);
    if (!listed[from]) dropJoinedData(from, active);
  } catch {
    /* armazenamento cheio: nada saiu do lugar */
  }
}

/**
 * A conta sem nome nasceu aqui só para ler? Qualquer sinal de dona nega: saída registrada, chave travada, outra conta na lista (a
 * que está entrando só vai para ela depois) ou aparelho em que já se entrou ou trocou de conta (`vox-discoverable-mesh-v1`).
 * @param {string} routeId Conta.
 * @param {Record<string, {privateJwk?: object}>} listed Contas do aparelho.
 * @returns {boolean}
 */
function isProvisional(routeId, listed) {
  const exits = parseJson(localStorage.getItem(`vox-account-exits-v1:${routeId}`)) || {};
  return !Object.keys(exits).length && Object.keys(listed).length === 1 && !listed[routeId].privateJwk?.locked && localStorage.getItem("vox-discoverable-mesh-v1") === null;
}

/**
 * Anota de que conta se veio, se ela não tem nome, login vinculado nem Pix.
 * @param {string} routeId Conta de onde se veio.
 * @returns {string} Trecho de `LAST_ACCOUNTS_KEY` depois da conta ativa.
 */
function cameFrom(routeId) {
  const listed = accountsOnDevice();
  const entry = listed[routeId];
  if (!entry || !/^(vx_|$)/.test(entry.displayName || "") || entry.pixKey || entry.enrichment?.oauthProvider) return "";
  return isProvisional(routeId, listed) ? routeId : `${routeId}|duvida`;
}

/**
 * Roda a volta a uma conta e traz os dados da provisória que estava aberta. Se a conta sem nome pode ser de alguém, nada se
 * junta, e `takeLeftBehind` diz que falta avisar.
 * @template T
 * @param {() => Promise<T>} restore Restauração.
 * @param {(routeId: string) => Promise<boolean>} hasOwnContent A conta tem post ou conversa neste aparelho?
 * @returns {Promise<T>} O que a restauração devolveu.
 */
export async function bringProvisionalData(restore, hasOwnContent) {
  const before = activeRouteId();
  const result = await restore();
  claimUnownedData();
  try {
    const [active, from, state] = lastAccounts();
    if (!from || from !== before || active !== activeRouteId()) return result;
    const join = !state && !(await hasOwnContent(from));
    const leftBehind = ACCOUNT_DATA_KEYS.some((base) => visibleData(base, from)?.length > 2);
    localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|${from}|${join ? "volta" : leftBehind ? "aviso" : "duvida"}`);
    adoptProvisionalData();
  } catch {
    /* armazenamento indisponível: os dados seguem na conta sem nome */
  }
  return result;
}

/**
 * Falta avisar que os dados ficaram na conta sem nome? Responde uma vez só.
 * @returns {"listed"|"gone"|""} `listed`: a conta sem nome está na lista do Perfil; `gone`: saiu dela; "": nada a avisar.
 */
export function takeLeftBehind() {
  try {
    const [active, from, state] = lastAccounts();
    if (state !== "aviso") return "";
    localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|${from}|duvida`);
    return accountsOnDevice()[from] ? "listed" : "gone";
  } catch {
    return "";
  }
}

/**
 * Entrega os dados sem dona e anota de que conta se veio. Roda ao abrir e a cada troca, antes de a conta que entra ler algo.
 * @returns {void}
 */
export function claimUnownedData() {
  try {
    adoptProvisionalData();
    claimOwner();
    const active = activeRouteId();
    const before = lastAccounts()[0];
    if (active && active !== before) localStorage.setItem(LAST_ACCOUNTS_KEY, `${active}|${cameFrom(before)}`);
  } catch {
    /* armazenamento indisponível: a próxima leitura tenta de novo */
  }
}

/**
 * Chave dos dados de uma conta. Sem conta é a antiga ou, se ela já tem dona, uma à parte.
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
 * Contas que ficam com o que está na chave sem conta. Na primeira vez, todas: não se sabe qual gravou. Depois, só uma aba
 * ainda na versão anterior grava ali: vale para a última conta ativa vista e a ativa agora, menos conta criada desde então.
 * @param {{last: string, known: string[]}|null} seen Contas da última leitura, ou `null` antes da primeira passagem.
 * @param {string} active Conta ativa.
 * @param {string[]} ids Contas do aparelho.
 * @returns {string[]}
 */
export function sharedDataHeirs(seen, active, ids) {
  if (!seen) return ids;
  const heirs = ids.filter((id) => (id === seen.last || id === active) && seen.known?.includes(id));
  return heirs.length ? heirs : [active];
}

/**
 * Apaga os dados de uma conta removida. Se era a dona dos antigos, eles passam a outra que já existia; a chave antiga fica.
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
 * Põe o id no conjunto guardado ou, se já está, tira.
 * @param {string} key Chave sem conta.
 * @param {string} id Post, comentário ou perfil.
 * @returns {boolean} `true` se passou a estar.
 */
function toggleInSet(key, id) {
  const set = loadSet(key);
  const added = !set.delete(id);
  if (added) set.add(id);
  saveSet(key, set);
  return added;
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
  const liked = toggleInSet(LIKES_KEY, postId);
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
  const reacted = toggleInSet(COMMENT_REACT_KEY, commentId);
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
  const starred = toggleInSet(STARS_KEY, postId);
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
  return toggleInSet(SAVED_KEY, postId);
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
  return toggleInSet(WATCHED_KEY, routeId);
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