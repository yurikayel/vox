/**
 * @file PM-80 — sincronização ao conectar: cada lado manda um inventário curto (hash do id + versão)
 * e só pede o que falta. Cliente antigo não responde; depois de LEGACY_FALLBACK_MS vai o envio completo
 * de antes. Spec: docs/specs/sync-inventario-v0.md.
 */

import * as cacheNode from "./cache-node.js";
import * as mediaBlob from "./media-blob.js";
import * as profileDirectory from "./profile-directory.js";

/** Tipo da mensagem de inventário (passo 1: o que este aparelho tem para compartilhar). */
export const SYNC_INV = "SYNC_INV";
/** Tipo da mensagem de pedido (passo 2: o que falta a quem recebeu o inventário). */
export const SYNC_WANT = "SYNC_WANT";
/** Prazo, em ms, para o outro lado responder ao inventário antes de cair no envio completo de cliente antigo. */
export const LEGACY_FALLBACK_MS = 8000;
/** Tetos de itens por conexão (posts, remoções, cartões), iguais ao recorte do envio completo. */
export const SYNC_LIMITS = Object.freeze({ posts: 128, dels: 64, cards: 256 });
/**
 * PM-88: a foto vai ao lado do post, como na fofoca ao vivo. Teto por blob abaixo da mensagem que o canal
 * WebRTC aceita (~256 KiB, sem fatiar); teto por conexão para o inventário continuar poupando bytes.
 * Passou do teto: o post vai sem blob, como antes (quem recebe mostra o marcador).
 */
export const SYNC_BLOB_LIMITS = Object.freeze({ perBlob: 128 * 1024, perConnection: 2 * 1024 * 1024 });

const HASH_RE = /^[A-Za-z0-9_-]{11}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{8,32}$/;
const HASH_CACHE_MAX = 20000;
const hashCache = new Map();

/** Só texto passa: o regex coagiria número ou lista aninhada para texto e aceitaria. */
const isHash = (h) => typeof h === "string" && HASH_RE.test(h);
/**
 * Diz se o valor tem a forma de um nonce.
 * @param {*} n Valor
 * @returns {boolean} `true` se for.
 */
const isNonce = (n) => typeof n === "string" && NONCE_RE.test(n);
/**
 * Diz se o item tem assinatura e chave pública.
 * @param {object} x Item
 * @returns {boolean} `true` se assinado.
 */
const isSigned = (x) => Boolean(x?.sig && x?.pubKey);
/**
 * Versão do item (edição ou criação).
 * @param {object} x Item
 * @returns {number} Horário em ms, ou 0.
 */
const itemVersion = (x) => Number(x?.editedAt || x?.ts || 0);
/**
 * Serializa os campos do cartão de perfil que contam para a comparação.
 * @param {object} c Cartão
 * @returns {string} Texto JSON.
 */
const cardContent = (c) => JSON.stringify([c.name || "", c.avatarUrl || "", c.bio || "", c.handle || "", c.discoverable !== false]);

/**
 * Converte bytes em base64url sem preenchimento.
 * @param {Uint8Array} bytes Bytes
 * @returns {string} Texto em base64url.
 */
function toB64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * 64 bits do SHA-256, em base64url (11 caracteres). Guarda em memória para não refazer a cada conexão.
 * @param {string} text Texto a resumir (id do post, routeId ou conteúdo do cartão).
 * @returns {Promise<string>} Hash curto.
 */
export async function shortHash(text) {
  const key = String(text);
  const cached = hashCache.get(key);
  if (cached) return cached;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = toB64Url(new Uint8Array(digest).slice(0, 8));
  if (hashCache.size >= HASH_CACHE_MAX) hashCache.clear();
  hashCache.set(key, hash);
  return hash;
}

/** Vagas do recorte reservadas ao que forma a comunidade (um quarto das 128): o resto continua por recência. */
export const STRUCTURAL_QUOTA = 32;

/**
 * Põe na frente do recorte, até `STRUCTURAL_QUOTA`, o que forma a comunidade: primeiro os registros `community`, depois
 * as adesões e as atualizações de comunidades que estão no próprio recorte. Quem recebe aceita um número limitado de
 * posts novos por autor (`rate-limit.js`) e o recorte tem teto: a comunidade e as adesões são os posts mais antigos e,
 * indo atrás dos mais novos, eram os primeiros a ficar de fora. O que passa da cota segue pela ordem de recência, de
 * modo que muitas adesões de autores diferentes não expulsam os posts novos.
 * @param {object[]} posts Posts do aparelho, do mais novo ao mais antigo.
 * @returns {object[]} Os mesmos posts, com os estruturais da cota na frente.
 */
function structuralFirst(posts) {
  const signed = (type) => posts.filter((p) => p?.type === type && isSigned(p));
  const communities = signed("community");
  const known = new Set(communities.map((c) => c.communityId));
  const ofKnown = (type) => signed(type).filter((p) => known.has(p.communityId));
  const head = [...communities, ...ofKnown("membership"), ...ofKnown("community_update")].slice(0, STRUCTURAL_QUOTA);
  const taken = new Set(head);
  return [...head, ...posts.filter((p) => !taken.has(p))];
}

/**
 * O mesmo recorte que o envio completo sempre mandou: 128 posts, 64 remoções, 256 cartões. Posts e remoções sem
 * assinatura ficam de fora; cartões sem `routeId` também.
 * @param {{posts?: object[], tombstones?: object[], cards?: object[]}} state Estado do aparelho.
 * @returns {{posts: object[], dels: object[], cards: object[]}} O que pode ser compartilhado nesta conexão.
 */
export function selectShared({ posts = [], tombstones = [], cards = [] }) {
  return {
    posts: structuralFirst(posts).slice(0, SYNC_LIMITS.posts).filter(isSigned),
    dels: tombstones.slice(0, SYNC_LIMITS.dels).filter(isSigned),
    cards: cards.slice(0, SYNC_LIMITS.cards).filter((c) => c?.routeId),
  };
}

/**
 * Indexa itens pelo hash curto da chave, guardando o item e sua versão.
 * @param {object[]} items Itens
 * @param {Function} keyOf Devolve a chave do item
 * @param {Function} versionOf Devolve a versão do item
 * @returns {Promise<Map<string, {item: object, ver: *}>>} Índice por hash.
 */
async function indexBy(items, keyOf, versionOf) {
  const index = new Map();
  for (const item of items) {
    index.set(await shortHash(keyOf(item)), { item, ver: await versionOf(item) });
  }
  return index;
}

/**
 * Índice hash → { item, ver }. Posts e remoções usam o id (mesma chave); cartões, o routeId e o conteúdo.
 * @param {{posts?: object[], dels?: object[], cards?: object[]}} shared Itens a indexar.
 * @returns {Promise<{posts: Map, dels: Map, cards: Map}>} Índices por tipo; a versão de post e remoção é `editedAt`/`ts`, a de cartão é o hash do conteúdo.
 */
export async function buildInventory({ posts = [], dels = [], cards = [] }) {
  return {
    posts: await indexBy(posts, (p) => p.id, itemVersion),
    dels: await indexBy(dels, (t) => t.id, itemVersion),
    cards: await indexBy(cards, (c) => c.routeId, (c) => shortHash(cardContent(c))),
  };
}

/**
 * Lista os pares `[hash, versão]` de um índice.
 * @param {Map<string, object>} index Índice
 * @returns {Array[]} Pares.
 */
const entries = (index) => [...index].map(([hash, { ver }]) => [hash, ver]);

/**
 * Mensagem `SYNC_INV` com os pares `[hash, versão]` do inventário.
 * @param {{posts: Map, dels: Map, cards: Map}} inv Inventário de `buildInventory`.
 * @param {string} nonce Identificador desta conexão, que o pedido devolve em `ackOf`.
 * @param {string} fromPeer Id de quem manda.
 * @returns {object} Mensagem pronta para enviar.
 */
export function inventoryMessage(inv, nonce, fromPeer) {
  return { type: SYNC_INV, v: 1, nonce, posts: entries(inv.posts), dels: entries(inv.dels), cards: entries(inv.cards), fromPeer };
}

/**
 * Diz se a versão é um número não negativo ou um hash válido.
 * @param {*} v Versão
 * @returns {boolean} `true` se válida.
 */
const validVersion = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0) || (typeof v === "string" && HASH_RE.test(v));

/**
 * Valida a lista de pares do inventário (formato e tamanho máximo).
 * @param {*} list Lista recebida
 * @param {number} max Tamanho máximo
 * @returns {Array[]|null} A lista, ou `null` se inválida.
 */
function parseEntries(list, max) {
  if (!Array.isArray(list) || list.length > max) return null;
  const ok = list.every((e) => Array.isArray(e) && e.length === 2 && isHash(e[0]) && validVersion(e[1]));
  return ok ? list : null;
}

/**
 * Inventário recebido, validado; null se malformado ou grande demais.
 * @param {object} msg Mensagem `SYNC_INV` recebida.
 * @returns {{nonce: string, posts: Array, dels: Array, cards: Array}|null} Pares `[hash, versão]` por tipo, ou null.
 */
export function parseInventory(msg) {
  if (msg?.v !== 1 || !isNonce(msg.nonce)) return null;
  const posts = parseEntries(msg.posts, SYNC_LIMITS.posts);
  const dels = parseEntries(msg.dels, SYNC_LIMITS.dels);
  const cards = parseEntries(msg.cards, SYNC_LIMITS.cards);
  return posts && dels && cards ? { nonce: msg.nonce, posts, dels, cards } : null;
}

/**
 * O que pedir: post que não tenho (nem versão igual ou mais nova, nem remoção mais nova), remoção nova, cartão diferente.
 * @param {{posts: Array, dels: Array, cards: Array}} remote Inventário recebido (`parseInventory`).
 * @param {{posts: Map, dels: Map, cards: Map}} local Inventário de tudo o que este aparelho tem.
 * @returns {{posts: string[], dels: string[], cards: string[]}} Hashes a pedir, por tipo.
 */
export function computeWants(remote, local) {
  /**
   * Diz se o índice local não tem o hash naquela versão ou em uma mais nova.
   * @param {Map<string, object>} index Índice local
   * @param {string} hash Hash
   * @param {number} ver Versão
   * @returns {boolean} `true` se falta.
   */
  const lacks = (index, hash, ver) => !(Number(index.get(hash)?.ver) >= ver);
  return {
    posts: remote.posts.filter(([h, v]) => lacks(local.posts, h, v) && lacks(local.dels, h, v)).map(([h]) => h),
    dels: remote.dels.filter(([h, v]) => lacks(local.dels, h, v)).map(([h]) => h),
    cards: remote.cards.filter(([h, c]) => local.cards.get(h)?.ver !== c).map(([h]) => h),
  };
}

/**
 * Valida a lista de hashes pedidos (formato e tamanho máximo).
 * @param {*} list Lista recebida
 * @param {number} max Tamanho máximo
 * @returns {string[]|null} A lista, ou `null` se inválida.
 */
function parseHashes(list, max) {
  return Array.isArray(list) && list.length <= max && list.every(isHash) ? list : null;
}

/**
 * Pedido `SYNC_WANT` recebido, validado: listas de hashes de 11 caracteres dentro de `SYNC_LIMITS`.
 * @param {object} msg Mensagem recebida.
 * @returns {{ackOf: string, posts: string[], dels: string[], cards: string[]}|null} Pedido, ou null se malformado ou grande demais.
 */
export function parseWant(msg) {
  const posts = parseHashes(msg?.posts, SYNC_LIMITS.posts);
  const dels = parseHashes(msg?.dels, SYNC_LIMITS.dels);
  const cards = parseHashes(msg?.cards, SYNC_LIMITS.cards);
  return posts && dels && cards ? { ackOf: String(msg.ackOf || ""), posts, dels, cards } : null;
}

/**
 * Só serve o que está no próprio recorte compartilhado (a mesma exposição do envio completo).
 * @param {{posts: string[], dels: string[], cards: string[]}} want Pedido validado (`parseWant`).
 * @param {{posts: Map, dels: Map, cards: Map}} inv Inventário do recorte compartilhado.
 * @returns {object[]} Mensagens `GOSSIP_DELETE`, `GOSSIP` e `PROFILE_CARD`, remoções primeiro.
 */
export function messagesForWant(want, inv) {
  /**
   * Escolhe os itens do índice pelos hashes pedidos.
   * @param {Map<string, object>} index Índice
   * @param {string[]} hashes Hashes pedidos
   * @returns {object[]} Itens encontrados.
   */
  const pick = (index, hashes) => hashes.map((h) => index.get(h)?.item).filter(Boolean);
  return [
    ...pick(inv.dels, want.dels).map((t) => ({ type: "GOSSIP_DELETE", item: t, tombstone: t })),
    ...pick(inv.posts, want.posts).map((p) => ({ type: "GOSSIP", item: p })),
    ...pick(inv.cards, want.cards).map((c) => ({ type: "PROFILE_CARD", card: c })),
  ];
}

/**
 * Leitor de blob que não encontra nada (padrão sem cache de mídia).
 * @returns {Promise<null>} Sempre `null`.
 */
const noBlob = async () => null;
/** Bytes do blob pelo que de fato viaja (`data`), não pelo `byteLength` declarado. */
const blobBytes = (blob) => Math.ceil(String(blob?.data || "").length * 0.75);

/** Blob que falha ao carregar (registro corrompido) vira "sem blob": o post segue, os outros também. */
async function loadBlobSafely(loadBlob, post) {
  try {
    return await loadBlob(post);
  } catch {
    return null;
  }
}

/**
 * PM-88: põe o blob do `mediaHash` ao lado de cada GOSSIP, dentro de SYNC_BLOB_LIMITS (mais novos primeiro).
 * Blob que não bate com o hash, passa do teto por blob ou estoura o teto da conexão não vai; o post segue sem ele.
 * @param {object[]} messages Mensagens a enviar.
 * @param {(post: object) => Promise<object|null>} [loadBlob] Carrega o blob do post (padrão: nenhum).
 * @returns {Promise<object[]>} As mesmas mensagens, com `blob` nas que couberem.
 */
export async function attachBlobs(messages, loadBlob = noBlob) {
  let budget = SYNC_BLOB_LIMITS.perConnection;
  const out = [];
  for (const m of messages) {
    const hash = m.type === "GOSSIP" ? m.item?.mediaHash : "";
    const blob = hash ? await loadBlobSafely(loadBlob, m.item) : null;
    const size = blobBytes(blob);
    const fits = Boolean(blob) && blob.hash === hash && size <= SYNC_BLOB_LIMITS.perBlob && size <= budget;
    if (fits) budget -= size;
    out.push(fits ? { ...m, blob } : m);
  }
  return out;
}

/**
 * Envio completo de antes, para cliente que não fala inventário; posts com foto levam o blob (PM-88).
 * @param {(msg: object) => void} sendFn Envia uma mensagem ao par.
 * @param {{posts: object[], dels: object[], cards: object[]}} shared Recorte de `selectShared`.
 * @param {string} fromPeer Id de quem manda.
 * @param {(post: object) => Promise<object|null>} [loadBlob] Carrega o blob do post (padrão: nenhum).
 * @returns {Promise<void>} Resolve depois de mandar cartões, remoções e posts.
 */
export async function sendFullState(sendFn, shared, fromPeer, loadBlob = noBlob) {
  for (const card of shared.cards) sendFn({ type: "PROFILE_CARD", card, fromPeer });
  for (const t of shared.dels) sendFn({ type: "GOSSIP_DELETE", item: t, tombstone: t, fromPeer });
  const posts = await attachBlobs(shared.posts.map((item) => ({ type: "GOSSIP", item })), loadBlob);
  for (const m of posts) sendFn({ ...m, fromPeer });
}

/**
 * Gera um nonce aleatório em base64url.
 * @returns {string} Nonce.
 */
const newNonce = () => toB64Url(crypto.getRandomValues(new Uint8Array(9)));

/** Passo 1: arma o prazo do envio completo e manda o inventário desta conexão. */
async function announce(sendFn, deps, pending) {
  const shared = await deps.loadShared();
  const inv = await buildInventory(shared);
  const nonce = newNonce();
  const timer = deps.setTimer(() => {
    pending.delete(nonce);
    return sendFullState(sendFn, shared, deps.fromPeer, deps.loadBlob).catch(() => {});
  }, LEGACY_FALLBACK_MS);
  pending.set(nonce, timer);
  sendFn(inventoryMessage(inv, nonce, deps.fromPeer));
  return nonce;
}

/** Passo 2: compara o inventário recebido com tudo o que o aparelho tem e pede o que falta. */
async function answerInventory(msg, replyFn, deps) {
  const remote = parseInventory(msg);
  if (!remote) return null;
  const wants = computeWants(remote, await buildInventory(await deps.loadAll()));
  replyFn({ type: SYNC_WANT, v: 1, ackOf: remote.nonce, ...wants, fromPeer: deps.fromPeer });
  return wants;
}

/** Passo 3: o pedido, com o nonce do nosso inventário, confirma que o outro lado fala inventário (cancela o prazo) e recebe só o que pediu, uma vez. */
async function serveWant(msg, replyFn, deps, pending) {
  const want = parseWant(msg);
  if (!want) return 0;
  // Sem inventário anunciado nesta conexão (ou já atendido) não há o que servir: o nonce vale uma vez.
  if (!pending.has(want.ackOf)) return 0;
  deps.clearTimer(pending.get(want.ackOf));
  pending.delete(want.ackOf);
  const out = await attachBlobs(messagesForWant(want, await buildInventory(await deps.loadShared())), deps.loadBlob);
  for (const m of out) replyFn({ ...m, fromPeer: deps.fromPeer });
  return out.length;
}

/**
 * `deps`: { fromPeer, loadShared(), loadAll(), loadBlob(post)?, setTimer(fn, ms), clearTimer(id) }.
 * `loadShared` devolve o recorte de selectShared; `loadAll`, tudo o que o aparelho tem (para decidir o que pedir);
 * `loadBlob`, o blob do `mediaHash` do post (ou null).
 * @param {object} deps Dependências (ver acima; `defaultPeerSyncDeps` monta as reais).
 * @returns {{onConnect: Function, onInventory: Function, onWant: Function}} Os três passos da sincronização de uma conexão.
 */
export function createPeerSync(deps) {
  const pending = new Map();
  return {
    onConnect: (sendFn) => announce(sendFn, deps, pending),
    onInventory: (msg, replyFn) => answerInventory(msg, replyFn, deps),
    onWant: (msg, replyFn) => serveWant(msg, replyFn, deps, pending),
  };
}

/**
 * Carrega o estado local a sincronizar (posts, lápides e cartões).
 * @returns {Promise<object>} Posts, lápides e cartões compartilháveis.
 */
async function loadState() {
  const [tombstones, posts] = await Promise.all([cacheNode.getAllTombstones(), cacheNode.getWirePosts()]);
  return { posts, tombstones, cards: profileDirectory.listShareableProfileCards() };
}

/** Blob guardado em memória ou, depois de recarregar, remontado da mídia do registro (`MEDIA_FIELD`). */
async function loadLocalBlob(post) {
  const kept = mediaBlob.defaultBlobStorage.get(post.mediaHash);
  return kept || mediaBlob.blobFromLocalPost(await cacheNode.getLocalPost(post.id));
}

/**
 * Dependências reais de `createPeerSync`: estado do cache local, cartões compartilháveis do diretório, blobs de
 * mídia e os temporizadores do navegador.
 * @param {string} fromPeer Id deste aparelho na malha.
 * @returns {object} Objeto `deps` para `createPeerSync`.
 */
export function defaultPeerSyncDeps(fromPeer) {
  return {
    fromPeer,
    loadBlob: loadLocalBlob,
    loadShared: async () => selectShared(await loadState()),
    loadAll: async () => {
      const s = await loadState();
      return { posts: s.posts.filter((x) => x?.id), dels: s.tombstones.filter((x) => x?.id), cards: s.cards.filter((c) => c?.routeId) };
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  };
}
