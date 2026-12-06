/**
 * @file IDs de envelope DM já aplicados (reação/leitura) — evita replay que alterna estado — e de envelopes retidos
 * na caixa do relay porque este aparelho não pôde aplicá-los (v1 antigo sem prova de remetente).
 *
 * @module dm-envelope-ledger
 */

/** Chave em `localStorage` (só neste aparelho). @type {string} */
export const DM_SEEN_ENVELOPE_STORAGE_KEY = "vox-dm-seen-envelope-ids-v1";

/** @type {number} */
const MAX_SEEN_IDS = 2048;

/**
 * @param {Storage} storage
 * @returns {Set<string>}
 */
function loadSeenSet(storage) {
  try {
    const raw = JSON.parse(storage.getItem(DM_SEEN_ENVELOPE_STORAGE_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x) : []);
  } catch {
    return new Set();
  }
}

/**
 * @param {string} id
 * @param {Storage} [storage]
 * @returns {boolean}
 */
export function isSeenDmEnvelopeId(id, storage = globalThis.localStorage) {
  const key = String(id || "").trim();
  if (!key || !storage) return false;
  return loadSeenSet(storage).has(key);
}

/**
 * @param {string} id
 * @param {Storage} [storage]
 * @returns {void}
 */
export function markSeenDmEnvelopeId(id, storage = globalThis.localStorage) {
  const key = String(id || "").trim();
  if (!key || !storage) return;
  const set = loadSeenSet(storage);
  if (set.has(key)) return;
  set.add(key);
  const arr = [...set];
  while (arr.length > MAX_SEEN_IDS) arr.shift();
  storage.setItem(DM_SEEN_ENVELOPE_STORAGE_KEY, JSON.stringify(arr));
}
/** Chave em `localStorage` dos envelopes retidos na caixa do relay (id -> instante em que foi visto pela primeira vez). @type {string} */
export const DM_HELD_ENVELOPE_STORAGE_KEY = "vox-dm-held-envelope-ids-v1";

/** Quantos envelopes ficam retidos ao mesmo tempo; o excedente é apagado para a caixa não entupir. @type {number} */
export const MAX_HELD_ENVELOPES = 32;

/** Por quanto tempo um envelope fica retido: 72 h, o mesmo prazo em que o relay o guarda. @type {number} */
export const HELD_ENVELOPE_MS = 72 * 60 * 60 * 1000;

/**
 * Lê o registro dos retidos. Quem venceu fica anotado por mais um prazo, para não voltar a ser retido como novo se o relay o servir de novo.
 * @param {Storage} storage Armazenamento local.
 * @param {number} now Instante em ms.
 * @returns {Record<string, number>} Mapa id -> primeiro instante visto.
 */
function loadHeld(storage, now) {
  try {
    const raw = JSON.parse(storage.getItem(DM_HELD_ENVELOPE_STORAGE_KEY) || "{}");
    const recent = Object.entries(raw && typeof raw === "object" ? raw : {}).filter(([, ts]) => Number.isFinite(ts) && now - ts <= 2 * HELD_ENVELOPE_MS);
    return Object.fromEntries(recent);
  } catch {
    return {};
  }
}

/**
 * Decide se um envelope que este aparelho não pôde aplicar continua na caixa do relay.
 * Fica até {@link HELD_ENVELOPE_MS} depois da primeira vez em que foi visto, e no máximo {@link MAX_HELD_ENVELOPES} ao mesmo tempo.
 * @param {string} id Id do envelope.
 * @param {{storage?: Storage, now?: number}} [opts] Armazenamento e instante.
 * @returns {{keep: boolean, isNew: boolean}} `keep`: não apagar do relay; `isNew`: primeira vez que este aparelho o retém.
 */
export function holdDmEnvelope(id, { storage = globalThis.localStorage, now = Date.now() } = {}) {
  const key = String(id || "").trim();
  if (!key || !storage) return { keep: false, isNew: false };
  const held = loadHeld(storage, now);
  const live = (ts) => now - ts <= HELD_ENVELOPE_MS;
  if (key in held) return { keep: live(held[key]), isNew: false };
  if (Object.values(held).filter(live).length >= MAX_HELD_ENVELOPES) return { keep: false, isNew: false };
  held[key] = now;
  try {
    storage.setItem(DM_HELD_ENVELOPE_STORAGE_KEY, JSON.stringify(held));
  } catch {
    return { keep: false, isNew: false };
  }
  return { keep: true, isNew: true };
}
