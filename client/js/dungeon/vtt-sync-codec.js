/**
 * @file Primitivas puras de assinatura ECDSA P-256, convites de sala e transferência de blobs
 * em chunks de 16 KiB com verificação SHA-256 para a Mesa Soberana P2P (E2).
 * @module dungeon/vtt-sync-codec
 */
import { sha256Hex } from "../rpg-crypto-table.js";
import { isValidVttId } from "./vtt-schema.js";
import { claimMesaTabLock, holdsMesaTabLock } from "../shared/mesa-tab-lock.js";

/** Tamanho padrão de cada bloco `BLOB_CHUNK` em bytes (16 KiB). */
export const BLOB_CHUNK_BYTES = 16 * 1024;
/** Teto máximo de tamanho de blob aceito pela rede P2P (16 MiB — INV-4). */
export const MAX_SYNC_BLOB_BYTES = 16 * 1024 * 1024;

const ENC = new TextEncoder();
const ECDSA_GEN = { name: "ECDSA", namedCurve: "P-256" };
const ECDSA_SIG = { name: "ECDSA", hash: "SHA-256" };

function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str) {
  const norm = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Gera uma chave de sala aleatória de 24 bytes em base64url (mantida no fragmento `#k=`).
 * @returns {string} Chave de sala segura.
 */
export function generateRoomKey() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(24)));
}

/** Marca do convite de mesa em rede, no fragmento depois da chave: não leva dado pessoal e não vai ao servidor. */
const INVITE_REDE_MARK = "&r=1";

/**
 * Monta o link de convite da mesa P2P mantendo a `roomKey` fora da query string (`#k=`). Com `rede`, o fragmento
 * ganha a marca `&r=1`: quem abre o link entra pela rede (jogadores em outros celulares), sem flag de laboratório.
 * @param {{ tableId: string, gmRouteId: string, roomKey: string, rede?: boolean }} opts Parâmetros da sala.
 * @returns {string} Hash URL de convite.
 * @example buildRoomInviteHref({ tableId: "m1", gmRouteId: "vx_a", roomKey: "k".repeat(16), rede: true }) // "#/dungeon/entrar/m1?gm=vx_a#k=kkkkkkkkkkkkkkkk&r=1"
 */
export function buildRoomInviteHref({ tableId, gmRouteId, roomKey, rede = false }) {
  return `#/dungeon/entrar/${encodeURIComponent(tableId)}?gm=${encodeURIComponent(gmRouteId)}#k=${encodeURIComponent(roomKey)}${rede ? INVITE_REDE_MARK : ""}`;
}

/**
 * Faz parsing estrito de um link de convite `#/dungeon/entrar/:tableId?gm=:gm#k=:roomKey`, com ou sem a marca de
 * rede `&r=1` no fim (link antigo, sem a marca, continua valendo e entra pela mesma origem).
 * @param {string} href URL ou fragmento de convite.
 * @returns {{ tableId: string, gmRouteId: string, roomKey: string, rede: boolean }|null} Dados válidos ou `null`.
 */
export function parseRoomInviteHref(href) {
  const m = String(href || "").match(/#\/dungeon\/entrar\/([^?#]+)\?gm=([^#&]+)#k=([A-Za-z0-9_-]{16,128})(&r=1)?$/);
  if (!m) return null;
  const tableId = decodeURIComponent(m[1]);
  const gmRouteId = decodeURIComponent(m[2]);
  const roomKey = decodeURIComponent(m[3]);
  if (!isValidVttId(tableId) || !gmRouteId.trim()) return null;
  return { tableId, gmRouteId, roomKey, rede: m[4] === INVITE_REDE_MARK };
}

/**
 * Deriva o identificador de rota determinístico (`vx_...`) a partir da chave pública ECDSA P-256 em JWK.
 * @param {object} pubKeyJwk Chave pública JWK (`x`, `y`, `crv: "P-256"`).
 * @returns {Promise<string>} Identificador `vx_<20 hex>`.
 */
export async function deriveRouteIdFromJwk(pubKeyJwk) {
  const canonical = JSON.stringify({ crv: pubKeyJwk?.crv, kty: pubKeyJwk?.kty, x: pubKeyJwk?.x, y: pubKeyJwk?.y });
  const digest = await sha256Hex(ENC.encode(canonical));
  return `vx_${digest.slice(0, 20)}`;
}

/**
 * Gera um par de chaves ECDSA P-256 (WebCrypto) + `routeId` derivado para assinar operações `VttOp`.
 * @param {{ extractable?: boolean }} [opts] `extractable: false` gera a chave privada sem exportação (a pública sempre exporta).
 * @returns {Promise<{ publicKey: CryptoKey, privateKey: CryptoKey, publicJwk: object, routeId: string }>} Par de chaves.
 */
export async function generateVttKeypair({ extractable = true } = {}) {
  const pair = await crypto.subtle.generateKey(ECDSA_GEN, extractable, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const routeId = await deriveRouteIdFromJwk(publicJwk);
  return { publicKey: pair.publicKey, privateKey: pair.privateKey, publicJwk, routeId };
}

/** Chave do `sessionStorage` com o id desta aba como jogador de mesa: só um identificador, nunca material de chave. */
export const PLAYER_TAB_KEY = "vox-vtt-tab";
/** Banco IndexedDB com os pares de jogador por aba (chave privada guardada como `CryptoKey` não extraível). */
export const PLAYER_KEY_DB_NAME = "vox-vtt-player-keys";
/** Par de jogador sem uso há mais que isto (ms) é apagado na próxima entrada em mesa: cobre a aba que foi fechada. */
export const PLAYER_KEY_TTL_MS = 30 * 24 * 3600 * 1000;
/**
 * Chave do `localStorage` com os ids de aba esquecidos pelo "Sair rápido" (só identificadores): a saída não espera o
 * IndexedDB, então o par fica órfão até a próxima abertura do app, que o apaga ({@link sweepForgottenTabKeys}).
 */
export const PLAYER_TAB_FORGET_KEY = "vox-vtt-tab-forget";
/**
 * Chave do `localStorage` com a hora (ms) do último uso de um par de jogador: só um número. Deixa a abertura do app saber,
 * sem abrir o banco, se algum par já passou do prazo ({@link PLAYER_KEY_TTL_MS}) e carregar a faxina só então.
 */
export const PLAYER_KEY_SEEN_KEY = "vox-vtt-keys-seen";
const PLAYER_KEY_STORE = "keys";

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function playerKeyObjectStore(mode) {
  const open = globalThis.indexedDB.open(PLAYER_KEY_DB_NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(PLAYER_KEY_STORE, { keyPath: "id" });
  const db = await idbRequest(open);
  const tx = db.transaction(PLAYER_KEY_STORE, mode);
  tx.oncomplete = () => db.close();
  return tx.objectStore(PLAYER_KEY_STORE);
}

/**
 * Armazém padrão dos pares de jogador por aba, sobre o IndexedDB (que guarda `CryptoKey` sem expor o material).
 * @returns {{get: (id: string) => Promise<object|undefined>, put: (record: object) => Promise<unknown>, deleteWhere: (match: (record: object) => boolean) => Promise<void>}} Armazém.
 */
export function idbPlayerKeyStore() {
  return {
    get: async (id) => idbRequest((await playerKeyObjectStore("readonly")).get(id)),
    put: async (record) => idbRequest((await playerKeyObjectStore("readwrite")).put(record)),
    deleteWhere: async (match) => {
      const store = await playerKeyObjectStore("readwrite");
      for (const record of await idbRequest(store.getAll())) if (match(record)) store.delete(record.id);
    },
  };
}

function markPlayerKeyUse(local, now) {
  try { local?.setItem(PLAYER_KEY_SEEN_KEY, String(now)); } catch { /* sem armazenamento: a faxina por prazo roda na próxima entrada em mesa */ }
}

/**
 * Diz se o último uso anotado de um par de jogador já passou do prazo (a faxina por prazo tem o que apagar).
 * @param {Storage|null|undefined} local `localStorage` do aparelho.
 * @param {number} [now] Hora atual (ms).
 * @returns {boolean} Verdadeiro quando há anotação e ela é mais velha que {@link PLAYER_KEY_TTL_MS}.
 */
export function playerKeysExpired(local = globalThis.localStorage, now = Date.now()) {
  try {
    const seen = Number(local?.getItem(PLAYER_KEY_SEEN_KEY));
    return seen > 0 && now - seen > PLAYER_KEY_TTL_MS;
  } catch {
    return false;
  }
}

function readTabId(storage) {
  try { return storage?.getItem(PLAYER_TAB_KEY) || ""; } catch { return ""; }
}

function newTabId(storage) {
  const id = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  storage.setItem(PLAYER_TAB_KEY, id);
  return id;
}

/**
 * Chave do `localStorage` com o assento de jogador de cada mesa, por conta: `{ "<conta>|<mesa>": { tab, at } }`, só o id
 * da aba que entrou e a hora. A aba nova que abre o mesmo link, com a aba anterior já fechada, retoma aquele id e, com
 * ele, o mesmo par e o mesmo `routeId` ({@link tabPlayerKeypair}).
 */
export const PLAYER_SEAT_KEY = "vox-vtt-assentos";
/** Teto de assentos guardados (os mais recentes ficam). */
const MAX_SEATS = 50;

function readSeats(local) {
  try {
    const map = JSON.parse(local?.getItem(PLAYER_SEAT_KEY) || "{}");
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

/** Grava o mapa de assentos sem os vencidos e sem os que `drop` recusa, até {@link MAX_SEATS}. */
function writeSeats(local, map, { now = Date.now(), drop = () => false } = {}) {
  const keep = Object.entries(map).filter(([, s]) => typeof s?.tab === "string" && !drop(s) && now - (Number(s.at) || 0) <= PLAYER_KEY_TTL_MS);
  keep.sort((a, b) => b[1].at - a[1].at);
  try {
    if (keep.length) local?.setItem(PLAYER_SEAT_KEY, JSON.stringify(Object.fromEntries(keep.slice(0, MAX_SEATS))));
    else local?.removeItem(PLAYER_SEAT_KEY);
  } catch { /* sem armazenamento: a aba nova entra com outro id, como antes */ }
}

/** Aba sem id: retoma o id do assento desta conta e mesa, se a aba que o usava fechou (trava livre) e não foi esquecida. */
async function adoptSeat({ tableId, account, storage, local, locks }) {
  const seat = readSeats(local)[`${account}|${tableId}`];
  if (typeof seat?.tab !== "string" || !seat.tab || readForgottenTabs(local).includes(seat.tab)) return;
  if (holdsMesaTabLock(locks, seat.tab)) return; // esta mesma página ainda usa aquele id: não é aba fechada
  if (await claimMesaTabLock(locks, seat.tab)) storage.setItem(PLAYER_TAB_KEY, seat.tab);
}

/**
 * Aba com id cuja trava está presa por outra aba (a outra tomou o id enquanto esta recarregava): esta larga o id e
 * entra com outro, para duas abas abertas nunca dividirem o mesmo `routeId`. Sem a API de travas, nada muda.
 */
async function dropTabIdInUse(storage, locks) {
  const tabId = readTabId(storage);
  if (!tabId || typeof locks?.request !== "function" || await claimMesaTabLock(locks, tabId)) return;
  storage.removeItem(PLAYER_TAB_KEY);
}

/** Lê o par guardado desta aba para a mesa e a conta; par de outra conta apaga tudo o que a aba guardava. */
async function loadTabPair({ tableId, account, storage, keyStore, now, local }) {
  const tabId = readTabId(storage);
  const saved = tabId ? await keyStore.get(`${tabId}|${tableId}`) : null;
  if (saved && saved.account === account) {
    await keyStore.put({ ...saved, usedAt: now });
    markPlayerKeyUse(local, now);
    return saved;
  }
  if (saved) await forgetTabPlayerKey({ storage, keyStore, local });
  return null;
}

/** Par novo, não extraível, guardado no armazém sob o id da aba (criado agora se a aba ainda não tinha). */
async function newTabPair({ tableId, account, storage, keyStore, now, local }) {
  await sweepForgottenTabKeys({ keyStore, local, now });
  const pair = await generateVttKeypair({ extractable: false });
  await keyStore.put({ ...pair, id: `${readTabId(storage) || newTabId(storage)}|${tableId}`, tableId, account, usedAt: now });
  markPlayerKeyUse(local, now);
  return pair;
}

/**
 * Par de chaves do jogador nesta aba para uma mesa: o mesmo depois de recarregar a página (o `routeId` não muda, então
 * o jogador admitido não volta à fila e o expulso segue expulso). Aba nova sem id retoma o assento da conta nesta mesa
 * ({@link PLAYER_SEAT_KEY}) quando a aba que o usava já fechou: quem fecha a aba e abre o link de novo volta com o mesmo
 * `routeId`. Com a outra aba aberta (a trava dela presa), ou depois do "Sair rápido", entra com outro. A chave privada
 * é gerada **não extraível** e fica no IndexedDB; o `sessionStorage` guarda só o id da aba. O par vale para a conta que o
 * criou. Sem `sessionStorage` ou sem o armazém (modo restrito do navegador), devolve um par só de memória, como antes.
 * @param {{tableId: string, account?: string, storage?: Storage|null, keyStore?: object, now?: number, local?: Storage|null, locks?: object}} opts Mesa, conta ativa, os armazenamentos e as travas entre abas (injetáveis em teste).
 * @returns {Promise<{ publicKey: CryptoKey, privateKey: CryptoKey, publicJwk: object, routeId: string }>} Par de chaves.
 */
export async function tabPlayerKeypair({ tableId, account = "", storage = globalThis.sessionStorage, keyStore, now = Date.now(), local = globalThis.localStorage, locks = globalThis.navigator?.locks }) {
  if (!storage || !(keyStore || globalThis.indexedDB?.open)) return generateVttKeypair();
  const ctx = { tableId, account, storage, keyStore: keyStore || idbPlayerKeyStore(), now, local };
  try {
    await dropTabIdInUse(storage, locks);
    if (!readTabId(storage)) await adoptSeat({ ...ctx, locks });
    const pair = (await loadTabPair(ctx)) || (await newTabPair(ctx));
    const tab = readTabId(storage);
    claimMesaTabLock(locks, tab);
    writeSeats(local, { ...readSeats(local), [`${account}|${tableId}`]: { tab, at: now } }, { now });
    return { publicKey: pair.publicKey, privateKey: pair.privateKey, publicJwk: pair.publicJwk, routeId: pair.routeId };
  } catch {
    return generateVttKeypair();
  }
}

/** Chave do `sessionStorage` com o convite pelo qual esta aba entrou como jogador, o painel aberto e a conta que entrou: `{ href, panel, account }`. */
export const GUEST_INVITE_KEY = "vox-vtt-convite";

function readGuestInvite(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(GUEST_INVITE_KEY) || "null");
    return parseRoomInviteHref(saved?.href) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Guarda na sessão da aba o convite pelo qual ela entrou na mesa como jogador, para o recarregamento numa tela interna
 * voltar à mesma mesa. Devolve o painel guardado com este mesmo convite (o que estava aberto antes de recarregar).
 * @param {string} href Convite (`#/dungeon/entrar/...`).
 * @param {Storage|null} [storage] `sessionStorage` da aba.
 * @param {string} [account] Conta que entrou (`""` sem conta): o convite guardado só vale para ela.
 * @returns {string} Painel aberto antes de recarregar, ou texto vazio.
 */
export function rememberGuestInvite(href, storage = globalThis.sessionStorage, account = "") {
  const saved = readGuestInvite(storage);
  const panel = saved?.href === href && saved.account === account && typeof saved.panel === "string" ? saved.panel : "";
  try { storage?.setItem(GUEST_INVITE_KEY, JSON.stringify({ href, panel, account })); } catch { /* sem armazenamento: recarregar pede o link de novo */ }
  return panel;
}

/**
 * Encerra o convite guardado nesta aba: quem cria, abre, restaura ou conduz outra campanha não é mais convidado, e as
 * rotas sem id de mesa (Grimório, Acampamento) não o levam de volta à mesa alheia.
 * @param {Storage|null} [storage] `sessionStorage` da aba.
 * @returns {void}
 */
export function forgetGuestInvite(storage = globalThis.sessionStorage) {
  try { storage?.removeItem(GUEST_INVITE_KEY); } catch { /* armazenamento indisponível: não há convite guardado */ }
}

/**
 * Jogador que entrou pelo convite: guarda o convite na sessão da aba, reabre o painel que estava aberto antes de
 * recarregar e, ao sair da página (`pagehide`), guarda o painel aberto agora. Um ouvinte só por sessão da Mesa.
 * @param {object} state Estado da sessão (`hudPanel`, `joinMode`, `accountRouteId`).
 * @param {string} href Convite (`#/dungeon/entrar/...`).
 * @param {Storage|null} [storage] `sessionStorage` da aba.
 * @returns {void}
 */
export function rememberGuestView(state, href, storage = globalThis.sessionStorage) {
  const panel = rememberGuestInvite(href, storage, state.accountRouteId || "");
  if (panel && !state.hudPanel) state.hudPanel = panel;
  if (state._guestPanelWatch || typeof globalThis.addEventListener !== "function") return;
  state._guestPanelWatch = true;
  globalThis.addEventListener("pagehide", () => saveGuestPanel(state.joinMode === "p2p_player" ? state.hudPanel : "", storage));
}

/**
 * Guarda o painel aberto (Crônica, Ficha…) junto do convite desta aba; sem convite guardado, nada.
 * @param {string} panel Id do painel aberto, ou vazio.
 * @param {Storage|null} [storage] `sessionStorage` da aba.
 * @returns {void}
 */
export function saveGuestPanel(panel, storage = globalThis.sessionStorage) {
  const saved = readGuestInvite(storage);
  if (!saved) return;
  try { storage.setItem(GUEST_INVITE_KEY, JSON.stringify({ ...saved, panel: String(panel || "") })); } catch { /* sem armazenamento */ }
}

/**
 * Convite pelo qual esta aba entrou como jogador, se a rota aberta é uma tela interna da mesma mesa (Grimório,
 * Acampamento, ou Mapa e Escudo desta mesa). Rota de outra mesa, outra conta, ou aba que nunca entrou por convite: texto vazio.
 * @param {{tableId?: string}} route Rota aberta.
 * @param {string} [account] Conta ativa (`""` sem conta).
 * @param {Storage|null} [storage] `sessionStorage` da aba.
 * @returns {string} Convite (`#/dungeon/entrar/...`) ou texto vazio.
 */
export function guestInviteFor(route, account = "", storage = globalThis.sessionStorage) {
  const saved = readGuestInvite(storage);
  const href = saved?.account === account ? saved.href : "";
  const invite = parseRoomInviteHref(href);
  return invite && (!route?.tableId || route.tableId === invite.tableId) ? href : "";
}

/**
 * Esquece a identidade de jogador desta aba (Sair rápido, troca de conta): tira o id do `sessionStorage` na hora
 * (síncrono, antes de qualquer navegação), junto da fila e do convite guardado, solta os assentos que apontavam para a
 * aba e depois apaga os pares dessa aba do armazém.
 * @param {{storage?: Storage|null, keyStore?: object, local?: Storage|null}} [opts] Armazenamentos (injetáveis em teste).
 * @returns {Promise<void>} Resolve com os pares apagados (falha do armazém não impede o esquecimento do id).
 */
export function forgetTabPlayerKey({ storage = globalThis.sessionStorage, keyStore, local = globalThis.localStorage } = {}) {
  const tabId = readTabId(storage);
  try { [PLAYER_TAB_KEY, "vox-vtt-fila", GUEST_INVITE_KEY].forEach((k) => storage?.removeItem(k)); } catch { /* armazenamento indisponível: não há id a tirar */ } // a fila do jogador (`HELD_OPS_KEY`) vai junto
  if (tabId && local?.getItem?.(PLAYER_SEAT_KEY)) writeSeats(local, readSeats(local), { drop: (s) => s.tab === tabId });
  if (!tabId || !(keyStore || globalThis.indexedDB?.open)) return Promise.resolve();
  return (keyStore || idbPlayerKeyStore()).deleteWhere((r) => String(r.id).startsWith(`${tabId}|`)).catch(() => {});
}

function readForgottenTabs(local) {
  try {
    const ids = JSON.parse(local?.getItem(PLAYER_TAB_FORGET_KEY) || "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && id) : [];
  } catch {
    return [];
  }
}

/**
 * Faxina dos pares de jogador órfãos: apaga do armazém os pares das abas que o "Sair rápido" esqueceu e os que passaram
 * de {@link PLAYER_KEY_TTL_MS} sem uso (aba fechada, app nunca mais aberto em mesa), solta os assentos dessas abas ({@link PLAYER_SEAT_KEY}) e limpa as anotações.
 * Roda na abertura do app e antes de cada entrada em mesa. Se o armazém falhar, as anotações ficam para a próxima vez.
 * @param {{local?: Storage|null, keyStore?: object, now?: number}} [opts] `localStorage`, armazém e hora (injetáveis em teste).
 * @returns {Promise<number>} Quantas abas esquecidas foram tratadas (0 quando não havia nada ou o armazém falhou).
 */
export async function sweepForgottenTabKeys({ local = globalThis.localStorage, keyStore, now = Date.now() } = {}) {
  const ids = readForgottenTabs(local);
  const expired = playerKeysExpired(local, now);
  if (!(ids.length || expired) || !(keyStore || globalThis.indexedDB?.open)) return 0;
  try {
    await (keyStore || idbPlayerKeyStore()).deleteWhere((r) => ids.some((id) => String(r.id).startsWith(`${id}|`)) || now - (Number(r.usedAt) || 0) > PLAYER_KEY_TTL_MS);
    writeSeats(local, readSeats(local), { now, drop: (s) => ids.includes(s.tab) });
    local.removeItem(PLAYER_TAB_FORGET_KEY);
    if (expired) local.removeItem(PLAYER_KEY_SEEN_KEY);
    return ids.length;
  } catch {
    return 0;
  }
}

function canonicalOpBytes(op) {
  return ENC.encode(JSON.stringify({
    opId: op.opId,
    type: op.type,
    payload: op.payload,
    actor: op.actor,
    lamport: op.lamport,
    ts: op.ts,
  }));
}

/**
 * Assina um `VttOp` com ECDSA P-256 vinculando `actor` ao `routeId` da chave pública (INV-7).
 * @param {object} op Operação `VttOp`.
 * @param {{ privateKey: CryptoKey, publicJwk: object, routeId: string }} keypair Par de chaves do autor.
 * @returns {Promise<object>} Operação assinada com `actor`, `pubKeyJwk` e `sig`.
 */
export async function signVttOp(op, keypair) {
  const signed = { ...op, actor: keypair.routeId };
  const rawSig = await crypto.subtle.sign(ECDSA_SIG, keypair.privateKey, canonicalOpBytes(signed));
  return { ...signed, pubKeyJwk: keypair.publicJwk, sig: bytesToBase64Url(new Uint8Array(rawSig)) };
}

/**
 * Verifica a assinatura ECDSA P-256 de um `VttOp` e confirma que `actor` coincide com a chave pública.
 * @param {object} op Operação assinada.
 * @returns {Promise<boolean>} `true` apenas se assinatura e identidade forem íntegras.
 */
export async function verifyVttOpSignature(op) {
  if (!op?.sig || !op?.pubKeyJwk || !op?.actor) return false;
  try {
    const derived = await deriveRouteIdFromJwk(op.pubKeyJwk);
    if (derived !== op.actor) return false;
    const pubKey = await crypto.subtle.importKey("jwk", op.pubKeyJwk, ECDSA_GEN, false, ["verify"]);
    return await crypto.subtle.verify(ECDSA_SIG, pubKey, base64UrlToBytes(op.sig), canonicalOpBytes(op));
  } catch {
    return false;
  }
}

/**
 * Divide um blob binário em mensagens `BLOB_CHUNK` de até 16 KiB para envio sobre WebRTC DataChannels.
 * @param {string} sha256 Digest SHA-256 hexadecimal esperado do blob completo.
 * @param {Uint8Array} bytes Conteúdo binário.
 * @param {number} [chunkSize=BLOB_CHUNK_BYTES] Tamanho máximo por bloco.
 * @returns {Array<object>} Lista ordenada de envelopes `BLOB_CHUNK`.
 */
export function splitBlobIntoChunks(sha256, bytes, chunkSize = BLOB_CHUNK_BYTES) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length > MAX_SYNC_BLOB_BYTES) throw new Error("Blob excede o limite de 16 MiB.");
  const step = Math.max(256, Math.trunc(Number(chunkSize) || BLOB_CHUNK_BYTES));
  const total = Math.max(1, Math.ceil(data.length / step));
  const out = [];
  for (let idx = 0; idx < total; idx += 1) {
    const slice = data.subarray(idx * step, Math.min(data.length, (idx + 1) * step));
    out.push({ kind: "BLOB_CHUNK", sha256, idx, total, dataB64: bytesToBase64Url(slice) });
  }
  return out;
}

function concatBlobChunks(chunks) {
  const size = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function parseChunkMeta(chunk) {
  const hash = String(chunk?.sha256 || "");
  const idx = Math.trunc(Number(chunk?.idx));
  const total = Math.trunc(Number(chunk?.total));
  const valid = Boolean(hash) && idx >= 0 && total >= 1 && idx < total && total <= 2048;
  return { valid, hash, idx, total };
}

async function finalizeAssembledBlob(hash, chunks) {
  const bytes = concatBlobChunks(chunks);
  const actual = await sha256Hex(bytes);
  if (actual !== hash) return { complete: false, error: "Hash SHA-256 do blob recebido não confere." };
  return { complete: true, sha256: hash, bytes };
}

/**
 * Cria um montador incremental de `BLOB_CHUNK` que valida limites e confere SHA-256 ao concluir.
 * @returns {{ pushChunk: (chunk: object) => Promise<{ complete: boolean, sha256?: string, bytes?: Uint8Array, error?: string }> }} Montador seguro.
 */
export function createBlobAssembler() {
  const pending = new Map();
  /**
   * Recebe um pedaço de blob, valida limites e devolve o blob completo quando o último chega.
   *
   * @param {object} chunk Mensagem `BLOB_CHUNK`.
   * @returns {Promise<{ complete: boolean, sha256?: string, bytes?: Uint8Array, error?: string }>} Estado da montagem.
   */
  async function pushChunk(chunk) {
    const meta = parseChunkMeta(chunk);
    if (!meta.valid) return { complete: false, error: "Chunk de blob inválido." };
    const part = base64UrlToBytes(chunk.dataB64);
    const entry = pending.get(meta.hash) || { total: meta.total, received: 0, totalBytes: 0, chunks: new Array(meta.total) };
    if (entry.total !== meta.total) return { complete: false, error: "Total de chunks divergente." };
    if (!entry.chunks[meta.idx]) {
      entry.totalBytes += part.length;
      if (entry.totalBytes > MAX_SYNC_BLOB_BYTES) {
        pending.delete(meta.hash);
        return { complete: false, error: "Blob excede o limite máximo de 16 MiB." };
      }
      entry.chunks[meta.idx] = part;
      entry.received += 1;
      pending.set(meta.hash, entry);
    }
    if (entry.received < entry.total) return { complete: false };
    pending.delete(meta.hash);
    return finalizeAssembledBlob(meta.hash, entry.chunks);
  }
  return { pushChunk };
}
