/**
 * @file Guardiões, parte 3b (spec `docs/specs/guardioes-v0.md` §4–§6): mensagens, mapa da dona e guarda do
 * guardião. Lógica pura e armazenamento local, sem DOM nem rede; o transporte cifrado fica em
 * `app/guardians-flow.js`.
 *
 * - Dona: guarda só o mapa `{splitId, m, n, guardians:[{routeId, x, sentAt, heldAt}]}`, nunca os pedaços.
 * - Guardião: guarda o pedaço assinado, cifrado pela chave do aparelho (`sealJson`), sem tela para ver ou
 *   exportar ("caixa preta"). No máximo 20 donas por conta. Vale o pedaço mais novo pela data que a dona assinou: mensagem
 *   atrasada, repetida ou de divisão revogada não o substitui, em qualquer ordem de chegada.
 * - Trocar nunca deixa um guardião sem nada: ele fica com o pedaço novo ou com o antigo. Só "tirar todos", sair da lista ou parar de guardar esvazia.
 */

import { isPlainRecord, openSealed, ownRecord, readStoredRecord, sealJsonStrict, writeStoredJson } from "./keystore.js";
import { MAX_N, MIN_M, SPLIT_ID_BYTES, splitSecret } from "../shamir-gf256.js";

/** Pedaço da dona para o guardião. */
export const SHARE_TYPE = "vox-guardiao-pedaco";
/** Recibo do guardião para a dona (`released: true` quando ele para de guardar). */
export const RECEIPT_TYPE = "vox-guardiao-recibo";
/** A dona revoga uma divisão antiga. */
export const REVOKE_TYPE = "vox-guardiao-revoga";
/** Padrão do piloto (spec §12.3). */
export const DEFAULT_M = 3;
/** Padrão do piloto (spec §12.3). */
export const DEFAULT_N = 5;
/** Quantas donas um guardião aceita guardar. */
export const MAX_HELD = 20;
/** Chave do `localStorage` com os pedaços que este aparelho guarda (entra na limpeza local). */
export const HELD_STORAGE = "vox-guardian-shares-v1";

/**
 * Chave do `localStorage` com o que cada conta lembra das donas (divisões vistas e revogadas) e o pedaço da segunda conta do
 * aparelho. Fica fora de `HELD_STORAGE` porque a v7.181 descarta dali o que não conhece. Sai na limpeza local pelo prefixo `vox-`.
 */
const MEMORY_STORAGE = "vox-guardian-memory-v1";

/**
 * Quanto a data assinada pode passar do relógio daqui e ainda contar como normal. Cobre com folga o tempo que uma mensagem espera
 * na caixa postal (72 h). Data além disso é absurda: perde para qualquer data normal, então nunca trava uma troca.
 */
export const FUTURE_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;
/** Quantas divisões revogadas, e quantas vivas mas não guardadas, se lembram por dona. */
const MAX_REMEMBERED = 16;
/** Quantas divisões feitas neste aparelho a dona lembra, quantas revogações já enviadas, e quantas um guardião pode acrescentar. */
const MAX_LISTED = 64;
const MAX_SPLIT_ID = 64;
const HELD_LOCK = "vox-guardian-shares-lock";

const TYPES = [SHARE_TYPE, RECEIPT_TYPE, REVOKE_TYPE];
/**
 * Chave do `localStorage` com os guardiões da conta.
 *
 * @param {string} routeId
 * @returns {string}
 */
const ownerMapKey = (routeId) => `vox-guardians-v1:${routeId}`;
/**
 * Codifica bytes em base64url.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
const toB64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/**
 * Apara o texto e o limita a `max` caracteres.
 *
 * @param {*} s
 * @param {number} max
 * @returns {string}
 */
const clip = (s, max) => String(s || "").trim().slice(0, max);

/**
 * Divide o segredo e monta um corpo (a assinar) por guardião.
 * @param {{ secret: Uint8Array, kind: "semente"|"chave", ownerName?: string, guardians: string[], m: number,
 *   now?: number, random?: (buf: Uint8Array) => Uint8Array }} opts
 * @returns {{ splitId: string, m: number, n: number, guardians: string[], bodies: { to: string, x: number, body: object }[] }}
 *   `splitId`, `m`, `n` e `guardians` são da escolha da dona, não saem do segredo; o pedaço `i` vai para `guardians[i]`
 *   com `x = i + 1`.
 */
export function buildShareBodies({ secret, kind, ownerName = "", guardians, m, now = Date.now(), random }) {
  const unique = [...new Set(guardians)];
  if (unique.length !== guardians.length) throw new RangeError("Guardião repetido.");
  const draw = random || ((buf) => crypto.getRandomValues(buf));
  const splitId = toB64url(draw(new Uint8Array(SPLIT_ID_BYTES)));
  const { shares } = splitSecret(secret, { m, n: unique.length, splitId, random: draw });
  const bodies = shares.map((share, i) => ({
    to: unique[i],
    x: i + 1,
    body: {
      type: SHARE_TYPE, v: 0, to: unique[i], ownerName: clip(ownerName, 80), splitId,
      m, n: unique.length, x: i + 1, kind, y: toB64url(share.y), createdAt: now,
    },
  }));
  return { splitId, m, n: unique.length, guardians: unique, bodies };
}

/**
 * Recibo (a assinar) do guardião para a dona. `others`: as outras divisões vivas que ele conhece, para a dona poder revogá-las; a
 * v7.181 não manda o campo, e é assim que a dona sabe com qual versão fala.
 * @param {{ owner: string, splitId: string, x: number, released?: boolean, others?: string[], now?: number }} opts
 * @returns {object}
 */
export function buildReceiptBody({ owner, splitId, x, released = false, others = [], now = Date.now() }) {
  return { type: RECEIPT_TYPE, v: 0, to: owner, splitId, x, released: Boolean(released), heldAt: now, others };
}

/**
 * Revogação (a assinar) de uma divisão antiga.
 * @param {{ to: string, splitId: string, now?: number }} opts
 * @returns {object}
 */
export function buildRevokeBody({ to, splitId, now = Date.now() }) {
  return { type: REVOKE_TYPE, v: 0, to, splitId, ts: now };
}

/**
 * JSON que vai dentro do envelope de DM.
 * @param {object} signed corpo assinado por `localAccount.signPayload`
 * @returns {string}
 */
export function serializeGuardianDm(signed) {
  return JSON.stringify({ __vox_dm_v2: 1, kind: "guardian", payload: signed });
}

/**
 * Corpo assinado de uma mensagem de guardião, ou null se o texto não for uma.
 * @param {string} rawText texto decifrado do envelope
 * @returns {object|null}
 */
export function parseGuardianDm(rawText) {
  const s = String(rawText ?? "");
  if (!s.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(s);
    if (parsed?.__vox_dm_v2 !== 1 || parsed?.kind !== "guardian") return null;
    return isSignedGuardianBody(parsed.payload) ? parsed.payload : null;
  } catch {
    return null;
  }
}

/** Tipo conhecido, versão 0 e os campos de uma mensagem assinada (a assinatura é conferida por quem recebe). */
function isSignedGuardianBody(p) {
  const fields = ["author", "to", "sig", "pubKey", "splitId"];
  return Boolean(p && TYPES.includes(p.type) && p.v === 0 && fields.every((key) => p[key]));
}

/**
 * Pedaço com forma válida (faixas da spec §3 e tamanho do segredo).
 * @param {object} p corpo de `SHARE_TYPE`
 * @returns {boolean}
 */
export function isWellFormedShare(p) {
  return Boolean(p) && hasValidThreshold(p) && secretSizeMatchesKind(p);
}

/** M, N e x dentro das faixas da spec §3. */
function hasValidThreshold({ m, n, x }) {
  const ints = [m, n, x].every(Number.isInteger);
  return ints && m >= MIN_M && n <= MAX_N && m <= n && x >= 1 && x <= n;
}

/** `y` tem o tamanho do segredo: 16 bytes de semente ou 32 da chave. */
function secretSizeMatchesKind({ kind, y }) {
  const bytes = typeof y === "string" ? Math.floor((y.length * 3) / 4) : 0;
  return (kind === "semente" && bytes === 16) || (kind === "chave" && bytes === 32);
}

// ---- Mapa da dona: quem guarda cada pedaço, sem os pedaços. ----

/** Divisão com a forma que o resto do módulo assume; a que estiver corrompida vale como "sem divisão". */
function isValidSplit(map) {
  return Boolean(map) && typeof map.splitId === "string" && map.splitId !== "" && Number.isFinite(map.m) && Number.isFinite(map.n)
    && Array.isArray(map.guardians) && map.guardians.every((g) => isPlainRecord(g) && typeof g.routeId === "string");
}

/**
 * Divisão ativa da dona, ou null (também quando o que está guardado não tem a forma esperada; nada é apagado).
 * @param {string} owner
 * @returns {{ splitId: string, m: number, n: number, guardians: { routeId: string, x: number, sentAt: number, heldAt: number|null }[] }|null}
 */
export function getOwnerSplit(owner) {
  const map = readStoredRecord(ownerMapKey(owner), null);
  return isValidSplit(map) ? map : null;
}

/**
 * Data da próxima divisão: depois da anterior mesmo com o relógio da dona atrasado, porque quem guarda só aceita o mais novo. Se a
 * anterior parece absurda (muito à frente do relógio daqui), os recibos decidem: se o mínimo de guardiões confirmou perto daquela
 * data, atrasado é o relógio daqui; sem essa prova, vale o relógio de agora. Um recibo sozinho não decide.
 * @param {string} owner
 * @param {number} [now]
 * @returns {number}
 */
export function nextSplitTime(owner, now = Date.now()) {
  const { lastSentAt, seenAt } = splitHistory(owner);
  const absurd = lastSentAt > now + FUTURE_LIMIT_MS && seenAt < lastSentAt - FUTURE_LIMIT_MS;
  return absurd ? now : Math.max(now, lastSentAt + 1);
}

/** Data da última divisão e a data que o mínimo de guardiões já alcançou, inclusive de antes de trocar ou tirar todos. */
function splitHistory(owner) {
  const map = readStoredRecord(ownerMapKey(owner));
  const rows = Array.isArray(map.guardians) ? map.guardians : [];
  const confirmed = rows.map((g) => dateOf(g?.heldAt)).sort((a, b) => b - a);
  const supported = dateOf(confirmed[Math.max(MIN_M, dateOf(map.m)) - 1]);
  return {
    lastSentAt: Math.max(dateOf(map.lastSentAt), ...rows.map((g) => dateOf(g?.sentAt))),
    seenAt: Math.max(dateOf(map.seenAt), supported),
  };
}

const samePair = (a, b) => a.to === b.to && a.splitId === b.splitId;
/** Junta pares à lista. O que volta a ser citado conta como ainda por enviar. */
const addPairs = (past, pairs) => [...past.filter((p) => !pairs.some((q) => samePair(p, q))), ...pairs];
const pastOf = (map) => (Array.isArray(map.past) ? map.past : []).filter((p) => isPlainRecord(p) && p.to && isSplitId(p.splitId));

/** Pares guardião e divisão por revogar, contando os da divisão ativa: é o que resta quando ela deixa de valer. */
function pastWithCurrent(owner) {
  const past = pastOf(readStoredRecord(ownerMapKey(owner)));
  const split = getOwnerSplit(owner);
  if (!split) return past;
  const rows = split.guardians.filter((g) => !(g.released && g.modern));
  const told = rows.filter((g) => isSplitId(g.other)).map((g) => ({ to: g.routeId, splitId: g.other }));
  return addPairs(past, [...told, ...rows.map((g) => ({ to: g.routeId, splitId: split.splitId }))]);
}

/**
 * Revogações que já podem sair. De quem está na lista, só depois que confirmou o pedaço novo, e só se a versão dele não apaga às
 * cegas (na v7.181, um pedaço antigo atrasado mais a revogação o deixariam sem nada). De quem saiu, quando a divisão nova já vale.
 * Sem divisão ativa (tirar todos), todas.
 * @param {string} owner
 * @returns {{ to: string, splitId: string }[]}
 */
export function dueRevocations(owner) {
  const past = pastOf(readStoredRecord(ownerMapKey(owner))).filter((p) => !p.sent);
  const split = getOwnerSplit(owner);
  if (!split) return past;
  const { confirmed, m } = countConfirmed(owner);
  return past.filter(({ to }) => {
    const guardian = split.guardians.find((g) => g.routeId === to);
    return guardian ? Boolean(guardian.heldAt && guardian.modern) : confirmed >= m;
  });
}

/**
 * Marca uma revogação que já saiu, para não a repetir a cada recibo. Ela segue na lista porque pode se perder no caminho: tirar todos
 * manda tudo de novo. Só as já enviadas têm teto; a que não saiu fica, por mais trocas que venham depois.
 * @param {string} owner
 * @param {{ to: string, splitId: string }} pair
 * @returns {boolean} se gravou
 */
export function markRevocationSent(owner, pair) {
  const map = readStoredRecord(ownerMapKey(owner));
  const past = pastOf(map).map((p) => (samePair(p, pair) ? { ...p, sent: true } : p));
  const excess = past.filter((p) => p.sent).length - MAX_LISTED;
  let skipped = 0;
  return writeStoredJson(ownerMapKey(owner), { ...map, past: past.filter((p) => !p.sent || ++skipped > excess) });
}

/**
 * O que a tela diz de cada pessoa que não confirmou a divisão ativa, e de quem saiu e ainda pode ter o pedaço antigo.
 * @param {string} owner
 * @returns {{ waiting: string[], outdated: string[], elsewhere: string[], leaving: string[] }} `outdated`: guarda uma divisão
 *   anterior; `elsewhere`: guarda uma que este aparelho não conhece (feita em outro); `leaving`: falta mandar a revogação
 */
export function describeOwnerSplit(owner) {
  const map = readStoredRecord(ownerMapKey(owner));
  const rows = getOwnerSplit(owner)?.guardians || [];
  const past = pastOf(map);
  const known = new Set([...listOf(map.mine), ...past.map((p) => p.splitId)]);
  const pending = rows.filter((g) => !g.heldAt && !g.released);
  const ids = (list) => list.map((g) => g.routeId);
  return {
    waiting: ids(pending.filter((g) => !g.other)),
    outdated: ids(pending.filter((g) => g.other && known.has(g.other))),
    elsewhere: ids(pending.filter((g) => g.other && !known.has(g.other))),
    leaving: [...new Set(past.filter((p) => !p.sent).map((p) => p.to))].filter((to) => !ids(rows).includes(to)),
  };
}

/** Ids das divisões feitas neste aparelho, com a ativa: a feita na v7.181 não se anotou em `mine`. */
function minedBy(owner) {
  const mine = listOf(readStoredRecord(ownerMapKey(owner)).mine);
  const split = getOwnerSplit(owner);
  return split ? withId(mine, split.splitId, MAX_LISTED) : mine;
}

/**
 * Este aparelho já fez alguma divisão desta conta? Sem isso, ele não sabe quem foi escolhido em outro aparelho.
 * @param {string} owner
 * @returns {boolean}
 */
export const hasSplitHistory = (owner) => minedBy(owner).length > 0;

/**
 * Grava a divisão nova; a anterior vai para `past`, à espera da revogação. Só o que a dona escolheu: quem guarda cada `x`, nunca os pedaços.
 * @param {string} owner
 * @param {{ splitId: string, m: number, guardians: string[] }} choice o guardião `i` recebeu `x = i + 1`
 * @param {number} [now] a mesma data assinada nos pedaços
 * @returns {boolean} se gravou (sem espaço no navegador, a divisão anterior segue valendo)
 */
export function recordOwnerSplit(owner, { splitId, m, guardians: chosen }, now = Date.now()) {
  const guardians = chosen.map((routeId, i) => ({ routeId, x: i + 1, sentAt: now, heldAt: null }));
  const { seenAt } = splitHistory(owner);
  const history = { ...(seenAt ? { seenAt } : {}), mine: withId(minedBy(owner), splitId, MAX_LISTED), past: pastWithCurrent(owner) };
  return writeStoredJson(ownerMapKey(owner), { splitId, m, n: chosen.length, guardians, ...history });
}

/**
 * Quantos guardiões confirmaram que guardam o pedaço da divisão ativa.
 * @param {string} owner
 * @returns {{ confirmed: number, m: number, n: number }}
 */
export function countConfirmed(owner) {
  const split = getOwnerSplit(owner);
  if (!split) return { confirmed: 0, m: 0, n: 0 };
  return { confirmed: split.guardians.filter((g) => g.heldAt).length, m: split.m, n: split.n };
}

/**
 * Aplica um recibo já verificado; só conta se veio do guardião que recebeu aquele `x` da divisão ativa. Recibo de outra divisão,
 * mais novo que a confirmação, a desfaz: aquele aparelho guarda outro pedaço (recusou o novo pela data, ou é da v7.181).
 * @param {string} owner
 * @param {object} receipt corpo assinado de `RECEIPT_TYPE`
 * @returns {boolean} se o recibo mudou quem conta (e ficou gravado)
 */
export function applyReceipt(owner, receipt) {
  const map = readStoredRecord(ownerMapKey(owner));
  const split = isValidSplit(map) ? map : null;
  const guardian = split?.guardians.find((g) => g.routeId === receipt.author);
  const past = pastAfter(map, guardian, receipt);
  const applies = receipt.splitId === split?.splitId ? confirmHeld : noteOtherSplit;
  const changed = Boolean(guardian) && applies(guardian, receipt);
  if (changed) guardian.modern = Array.isArray(receipt.others);
  if (!changed && !past) return false;
  return writeStoredJson(ownerMapKey(owner), past ? { ...map, past } : map) && changed;
}

/**
 * A lista de revogações depois deste recibo, ou null se não muda. Quem confirma a divisão ativa, ou saiu e ainda guarda uma feita aqui,
 * conta que outras divisões conhece, e elas também passam a ser revogadas. Quem saiu e soltou não precisa mais da revogação.
 */
function pastAfter(map, guardian, { author, splitId, released, others }) {
  const past = pastOf(map);
  const pair = { to: author, splitId };
  if (released) return !guardian && past.some((p) => samePair(p, pair)) ? past.filter((p) => !samePair(p, pair)) : null;
  if (guardian ? splitId !== map.splitId : !listOf(map.mine).includes(splitId)) return null;
  if (!Array.isArray(others) || past.filter((p) => p.to === author).length >= MAX_LISTED) return null;
  const told = [...listOf(others).slice(-MAX_REMEMBERED), splitId].filter((id) => id !== map.splitId);
  return told.length ? addPairs(past, told.map((id) => ({ to: author, splitId: id }))) : null;
}

/** Recibo da divisão ativa. Quem soltou não volta a contar nela: o recibo de antes pode chegar depois. */
function confirmHeld(guardian, { x, released, heldAt }) {
  if (guardian.x !== x) return false;
  const at = dateOf(heldAt) || Date.now();
  if (!released && (guardian.released || at < dateOf(guardian.otherAt))) return false;
  guardian.heldAt = released ? null : at;
  guardian.confirmedAt = Date.now();
  guardian.other = null;
  if (released) guardian.released = true;
  return true;
}

/**
 * Recibo de outra divisão: só importa se for mais novo que o que já se sabe deste guardião. Confirmação com data à frente do relógio
 * daqui conta pela hora em que chegou, para não esconder este recibo.
 */
function noteOtherSplit(guardian, { heldAt, splitId, released }) {
  const at = dateOf(heldAt);
  const confirmed = Math.min(dateOf(guardian.heldAt), dateOf(guardian.confirmedAt) || Infinity);
  if (!at || at <= Math.max(confirmed, dateOf(guardian.otherAt))) return false;
  guardian.otherAt = at;
  guardian.other = !released && isSplitId(splitId) ? splitId : null;
  guardian.heldAt = null;
  return true;
}

/**
 * Esquece a divisão ativa da dona (parte 3d, tirar todos os guardiões); ficam as datas, para a próxima ser mais nova, e as
 * revogações por mandar, inclusive as da divisão esquecida.
 * @param {string} owner
 */
export function clearOwnerSplit(owner) {
  const history = { ...splitHistory(owner), mine: minedBy(owner), past: pastWithCurrent(owner).map(({ to, splitId }) => ({ to, splitId })) };
  localStorage.removeItem(ownerMapKey(owner));
  if (history.lastSentAt) writeStoredJson(ownerMapKey(owner), history);
}

// ---- Guarda do guardião: caixa preta. ----
// Em `HELD_STORAGE`, por dona, o pedaço, como a v7.181 já gravava. Em `MEMORY_STORAGE`, por `<conta>|<dona>`, o que esta conta lembra
// daquela dona: `revoked`, divisões mortas; `others`, divisões vivas que chegaram e não são a guardada; `since`, data do pedaço que
// a pessoa soltou; `receiptAt`, data do último recibo; e, se a dona já tem em `HELD_STORAGE` o pedaço de outra conta deste aparelho, o pedaço desta (`extra`).

/** Data assinada utilizável, ou 0. */
function dateOf(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const isAbsurd = (date, clock) => date > clock + FUTURE_LIMIT_MS;

/**
 * A data `createdAt`, que chega agora, vale mais que a do pedaço guardado? Data absurda no futuro perde para data normal. A do guardado
 * é julgada pelo relógio de quando ele entrou (`heldAt`): o tempo que passa não a torna normal. Guardado sem data perde sempre.
 */
function isNewer(createdAt, now, entry) {
  if (!entry.createdAt) return true;
  const [incoming, kept] = [isAbsurd(createdAt, now), isAbsurd(entry.createdAt, entry.heldAt)];
  return incoming === kept ? createdAt > entry.createdAt : kept;
}

const memoryKey = (me, owner) => `${me}|${owner}`;
const isEntry = (entry, owner) => isPlainRecord(entry) && entry.owner === owner && isPlainRecord(entry.sealed);

/** Registros bem formados da guarda e da memória; o resto conta como vazio. */
function readHeld() {
  const valid = (key, ok) => Object.fromEntries(Object.entries(readStoredRecord(key)).filter(ok));
  return {
    shares: valid(HELD_STORAGE, ([id, e]) => isEntry(e, id)),
    memory: valid(MEMORY_STORAGE, ([id, e]) => isPlainRecord(e) && id === memoryKey(e.to, e.owner)),
  };
}

/** Pedaços guardados neste aparelho, de todas as contas. */
function heldEntries({ shares, memory }) {
  const extras = Object.values(memory).map((e) => e.extra);
  return [...Object.values(shares), ...extras.filter((e) => isEntry(e, e?.owner))];
}

/** Roda `work` sozinho, nesta aba e entre abas: ler, cifrar e gravar a guarda não pode se cruzar com outra mensagem. */
let heldQueue = Promise.resolve();
function withHeldLock(work) {
  const locks = globalThis.navigator?.locks;
  const turn = heldQueue.then(() => (locks?.request ? locks.request(HELD_LOCK, () => work()) : work()));
  heldQueue = turn.catch(() => {});
  return turn;
}

/** Pedaço guardado aberto, ou null se não há ou não abre neste aparelho. */
const openEntry = async (entry) => (entry ? openSealed(entry.sealed).catch(() => null) : null);

/** Conta e data do pedaço; o guardado até a v7.181 só as tem dentro da cifra. */
async function describeEntry(entry) {
  if (!entry || entry.to) return entry;
  const share = await openEntry(entry);
  return { ...entry, to: share?.to || "", createdAt: dateOf(share?.createdAt) };
}

const listOf = (ids) => (Array.isArray(ids) ? ids.filter(isSplitId) : []);

/** O pedaço que a conta `me` guarda da dona, onde ele fica (`extra`) e o que ela lembra. Sem `me`, qualquer conta. */
async function findSlot(held, owner, me) {
  const stored = ownRecord(held.memory, memoryKey(me, owner)) || {};
  const memory = { since: dateOf(stored.since), revoked: listOf(stored.revoked), others: listOf(stored.others), receiptAt: dateOf(stored.receiptAt) };
  const main = await describeEntry(ownRecord(held.shares, owner));
  if (main && (!me || !main.to || main.to === me)) return { entry: main, extra: false, memory };
  const entry = isEntry(stored.extra, owner) ? stored.extra : null;
  return { entry, extra: Boolean(main || entry), memory };
}

/** Põe em `held` a memória de uma conta, e nela o pedaço que não coube na guarda principal (`extra`). */
function placeMemory(held, owner, me, { entry, extra, memory }) {
  const key = memoryKey(me, owner);
  const kept = { owner, to: me, ...memory, ...(extra && entry ? { extra: entry } : {}) };
  if (memory.since || memory.revoked.length || memory.others.length || memory.receiptAt || kept.extra) held.memory[key] = kept;
  else delete held.memory[key];
}

/** Grava a memória de uma conta e depois o pedaço. Se o pedaço não couber, a memória volta ao que era. */
function saveSlot(held, owner, me, slot) {
  const before = { ...held.memory };
  placeMemory(held, owner, me, slot);
  if (!writeStoredJson(MEMORY_STORAGE, held.memory)) return false;
  if (slot.extra || !slot.entry) return true;
  held.shares[owner] = slot.entry;
  if (writeStoredJson(HELD_STORAGE, held.shares)) return true;
  writeStoredJson(MEMORY_STORAGE, before);
  return false;
}

/** Tira o pedaço, o que abre espaço, e só depois grava a memória. Sem espaço para ela, o pedaço continua apagado. */
function saveDrop(held, owner, me, slot) {
  slot.entry = null;
  if (slot.extra) return saveSlot(held, owner, me, slot);
  delete held.shares[owner];
  if (!writeStoredJson(HELD_STORAGE, held.shares)) return false;
  placeMemory(held, owner, me, slot);
  writeStoredJson(MEMORY_STORAGE, held.memory);
  return true;
}

const without = (ids, id) => ids.filter((known) => known !== id);
const withId = (ids, id, max = MAX_REMEMBERED) => [...without(ids, id), id].slice(-max);
/** O pedaço guardado é de divisão já revogada; só continua aqui porque o que o substitui ainda não entrou. */
const isDoomed = ({ entry, memory }) => Boolean(entry) && memory.revoked.includes(entry.splitId);

const publicEntry = ({ owner, ownerName, splitId, x, heldAt }) => ({ owner, ownerName, splitId, x, heldAt });

/**
 * Quem este aparelho guarda, em todas as contas (sem os pedaços).
 * @returns {{ owner: string, ownerName: string, splitId: string, x: number, heldAt: number }[]}
 */
export function listHeld() {
  return heldEntries(readHeld()).map(publicEntry).sort((a, b) => b.heldAt - a.heldAt);
}

/**
 * Quem a conta `me` guarda (sem os pedaços).
 * @param {string} me
 * @returns {Promise<{ owner: string, ownerName: string, splitId: string, x: number, heldAt: number }[]>}
 */
export async function listHeldBy(me) {
  const entries = await Promise.all(heldEntries(readHeld()).map(describeEntry));
  return entries.filter((e) => !e.to || e.to === me).map(publicEntry).sort((a, b) => b.heldAt - a.heldAt);
}

/**
 * O que vai no próximo recibo para a dona além do pedaço: a data, sempre depois da anterior (se o relógio daqui voltar para trás, ela
 * ainda sabe qual recibo é o último), e as outras divisões vivas.
 * @param {string} owner
 * @param {string} me conta que confirma
 * @param {number} [now]
 * @returns {Promise<{ now: number, others: string[], revoked: string[] }>} `revoked`: o que ficou gravado como revogado
 */
export function nextReceipt(owner, me, now = Date.now()) {
  return withHeldLock(async () => {
    const { memory } = readHeld();
    const key = memoryKey(me, owner);
    const kept = ownRecord(memory, key) || { owner, to: me };
    const receiptAt = Math.max(now, dateOf(kept.receiptAt) + 1);
    writeStoredJson(MEMORY_STORAGE, { ...memory, [key]: { ...kept, receiptAt } });
    return { now: receiptAt, others: listOf(kept.others), revoked: listOf(kept.revoked) };
  });
}

/** O pedaço que chega deve tomar o lugar do que há? Sem nada guardado, ou com um já revogado, qualquer divisão viva serve. */
function shouldTake({ entry, memory }, createdAt, now) {
  if (!entry) return !memory.since || createdAt > memory.since;
  return isDoomed({ entry, memory }) || isNewer(createdAt, now, entry);
}

/** Lembra uma divisão viva que não ficou guardada: enquanto houver uma, a revogação da guardada não esvazia o guardião. */
function rememberOther(slot, splitId) {
  if (splitId !== slot.entry?.splitId && !slot.memory.revoked.includes(splitId)) slot.memory.others = withId(slot.memory.others, splitId);
}

/**
 * Guarda um pedaço já verificado, sempre cifrado pelo aparelho. Recusa o da própria conta, o mais antigo que o guardado, o de
 * divisão revogada, passar de 20 donas e aparelho sem chave do aparelho (o pedaço é de outra pessoa e não fica em claro).
 * @param {object} share corpo assinado de `SHARE_TYPE`; a ordem vem de `createdAt`, assinado pela dona
 * @param {string} me conta que recebeu
 * @param {number} [now]
 * @returns {Promise<boolean>} se este pedaço está guardado (sem espaço para gravar, não está)
 */
export async function storeHeldShare(share, me, now = Date.now()) {
  if (share.author === me) return false;
  return withHeldLock(async () => {
    const held = readHeld();
    const slot = await findSlot(held, share.author, me);
    if (slot.memory.revoked.includes(share.splitId)) return false;
    const current = await openEntry(slot.entry);
    if (current?.splitId === share.splitId && current.x === share.x) return true;
    if (current && !shouldTake(slot, dateOf(share.createdAt), now)) {
      rememberOther(slot, share.splitId);
      saveSlot(held, share.author, me, slot);
      return false;
    }
    if (!slot.entry && !hasRoom(held, slot, share, me)) return false;
    return replaceEntry(held, slot, { share, me, now });
  });
}

/** Cabe uma dona nova nesta conta, e a pessoa não soltou este pedaço (ou um mais novo). */
function hasRoom(held, slot, share, me) {
  return shouldTake(slot, dateOf(share.createdAt), 0) && heldEntries(held).filter((e) => !e.to || e.to === me).length < MAX_HELD;
}

/** Cifra e grava o pedaço novo no lugar do que havia, que passa a ser só uma divisão conhecida. */
async function replaceEntry(held, slot, { share, me, now }) {
  const sealed = await sealJsonStrict(share).catch(() => null);
  if (!sealed) return false;
  const { author: owner, splitId, x } = share;
  const previous = slot.entry?.splitId;
  slot.entry = { owner, ownerName: clip(share.ownerName, 80), splitId, x, heldAt: now, sealed, to: me, createdAt: dateOf(share.createdAt) };
  slot.memory.others = without(slot.memory.others, splitId);
  if (previous) rememberOther(slot, previous);
  return saveSlot(held, owner, me, slot);
}

/**
 * Pedaço guardado de uma dona (para a parte 3c devolver), ou null.
 * @param {string} owner
 * @param {string} [me] conta que devolve; se ela não guarda, vale o de outra conta deste aparelho
 * @returns {Promise<object|null>}
 */
export async function openHeldShare(owner, me = "") {
  const held = readHeld();
  const mine = (await findSlot(held, owner, me)).entry;
  const entry = mine || heldEntries(held).find((e) => e.owner === owner);
  return entry ? openSealed(entry.sealed) : null;
}

/**
 * Apaga o pedaço de uma dona e lembra a divisão, para uma mensagem atrasada não a trazer de volta. Com `splitId` é revogação: marca só
 * aquela divisão, mesmo que o pedaço ainda não tenha chegado, e o pedaço guardado só sai se for dela e não se conhecer outra divisão
 * viva (a troca que ele recusou). Sem `splitId`, sai de qualquer jeito.
 * @param {string} owner
 * @param {string} [splitId]
 * @param {{ me?: string, remember?: boolean }} [opts] `remember: false`: sem pedaço guardado, não anota nada
 * @returns {Promise<{ splitId: string, x: number }|null>} o que foi apagado; null também quando não deu para gravar (o pedaço
 *   continua)
 */
export function dropHeldShare(owner, splitId = "", { me = "", remember = true } = {}) {
  return withHeldLock(async () => {
    const held = readHeld();
    const slot = await findSlot(held, owner, me);
    const { entry } = slot;
    if (!entry && (!isSplitId(splitId) || !remember)) return null;
    slot.memory = splitId ? withRevoked(slot.memory, splitId) : withReleased(slot);
    const dropped = isDoomed(slot) && !slot.memory.others.length ? entry : null;
    if (!dropped) saveSlot(held, owner, me, slot);
    return dropped && saveDrop(held, owner, me || dropped.to, slot) ? { splitId: dropped.splitId, x: dropped.x } : null;
  });
}

const isSplitId = (id) => typeof id === "string" && id !== "" && id.length <= MAX_SPLIT_ID;

/** Memória com mais uma divisão morta. */
function withRevoked(memory, splitId) {
  if (!isSplitId(splitId)) return memory;
  return { ...memory, revoked: withId(memory.revoked, splitId), others: without(memory.others, splitId) };
}

/** Memória de quem parou de guardar: nada do que já chegou volta, só uma escolha mais nova. */
function withReleased({ entry, memory }) {
  const revoked = [...memory.others, entry.splitId].reduce((ids, id) => withId(ids, id), memory.revoked);
  return { ...memory, since: isAbsurd(entry.createdAt, entry.heldAt) ? 0 : entry.createdAt, revoked, others: [] };
}
