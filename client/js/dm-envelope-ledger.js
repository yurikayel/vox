/**
 * @file Regras locais para envelope de DM sem garantia própria: IDs já aplicados (reação/leitura), para o replay não
 * alternar estado; envelopes retidos na caixa do relay porque este aparelho não pôde aplicá-los (v1 antigo sem prova
 * de remetente); e as contas que só aceitam remetente provado (política 13+).
 *
 * Num envelope v1 antigo o remetente é só declarado: quem monta o envelope escreve o `from` que quiser. A conta adulta
 * comum ainda abre esses envelopes durante a janela de compatibilidade, com a marca "não verificada". Numa conta 13-17,
 * ou na de um responsável com vínculo, isso deixaria um adulto se passar por um contato (o responsável, o próprio
 * adolescente) dentro da conversa verdadeira. Nessas contas só vale envelope com remetente provado: o resto é
 * descartado na entrada e, se já estava guardado, não aparece ({@link requiresSenderProof}). A decisão é toda no
 * aparelho: o relay não sabe a faixa de ninguém e nada aqui a envia.
 *
 * @module dm-envelope-ledger
 * @see client/js/app/dm-wire.js
 * @see docs/product/politica-13-parental.md
 */

import { accessState, minorsFlag } from "./age-gate.js";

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

/**
 * Chaves em que o aparelho de um responsável guarda os vínculos que emitiu (`age-guardian.js` e
 * `app/guardian-link-flow.js`). Lidas pelo nome para não carregar as telas de vínculo no início do app.
 * @type {readonly string[]}
 */
export const GUARDIAN_RECORD_KEYS = Object.freeze(["vox-guardian-wards-v1", "vox-guardian-issued-v1"]);

/**
 * Diz se uma chave de vínculo tem registro. Conteúdo ilegível conta como registro (falha fechada).
 * @param {Storage|null} storage Armazenamento local.
 * @param {string} key Chave.
 * @returns {boolean}
 */
function hasRecord(storage, key) {
  const raw = storage?.getItem(key) ?? null;
  if (raw === null) return false;
  try {
    const list = JSON.parse(raw);
    return !Array.isArray(list) || list.length > 0;
  } catch {
    return true;
  }
}

/**
 * Diz se a conta deste aparelho só pode aplicar DM com remetente provado: com a faixa 13-17 ligada, toda conta que não
 * está no estado de adulto (13-17 com ou sem vínculo válido, ou sem faixa válida) e toda conta adulta com registro de
 * vínculo como responsável. Com a faixa desligada devolve sempre `false`.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Armazenamento, instante e chave de ligação.
 * @returns {boolean}
 */
export function requiresSenderProof({ storage = globalThis.localStorage, now = Date.now(), minorsEnabled = minorsFlag() } = {}) {
  if (!minorsEnabled) return false;
  if (accessState({ storage, now, minorsEnabled }) !== "adulto") return true;
  return GUARDIAN_RECORD_KEYS.some((key) => hasRecord(storage, key));
}

/**
 * Tira da lista as mensagens de remetente não provado quando a conta exige prova. A lista não é alterada.
 * @param {object[]} messages Mensagens guardadas.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Como em {@link requiresSenderProof}.
 * @returns {object[]} As mensagens que a conta pode mostrar.
 */
export function withoutUnproven(messages, opts = {}) {
  return requiresSenderProof(opts) ? messages.filter((m) => !m.unverified) : messages;
}

/**
 * Diz se a chegada de uma DM pode ser anunciada com o nome de quem mandou. Numa conta que exige prova, o que foi
 * descartado na entrada não é anunciado: o aviso mostraria o remetente declarado.
 * @param {boolean|string} handled Resultado de `ingestDecryptedEnvelope`.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Como em {@link requiresSenderProof}.
 * @returns {boolean}
 */
export function shouldAnnounceIncoming(handled, opts = {}) {
  return handled !== false || !requiresSenderProof(opts);
}
