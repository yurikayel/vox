/**
 * @file Notificações de "adicionou você aos contatos" (envelope E2E e lista local no aparelho).
 *
 * Lógica pura e armazenamento local em `vox-added-by-v1`, por conta (regra em `social.js`), sem DOM nem rede.
 * O transporte criptografado fica em `app/contact-notify-flow.js`.
 *
 * @module contact-notify
 */

import { ADDED_BY_KEY, readAccountData, writeAccountData } from "./social.js";

/**
 * Tipo do payload assinado enviado por DM cifrada quando alguém adiciona você aos contatos.
 *
 * @type {string}
 */
export const CONTACT_ADDED_TYPE = "vox-contact-added";

/**
 * Chave em `localStorage` com os avisos recebidos ("Quem adicionou você").
 *
 * @type {string}
 */
export const ADDED_BY_STORAGE_KEY = ADDED_BY_KEY;

const ADDED_BY_MAX = 100;

/**
 * Aparia o texto e corta no máximo de caracteres.
 * @param {*} str Texto
 * @param {number} max Máximo de caracteres
 * @returns {string} Texto cortado.
 */
function clip(str, max) {
  return String(str || "").trim().slice(0, max);
}

/**
 * Lê a lista de quem adicionou a conta; se falhar, devolve lista vazia.
 * @param {Storage|null} storage Armazenamento; um que não seja o do aparelho não tem contas
 * @param {string} [to] Conta que recebeu; sem ela, a ativa
 * @returns {object[]} Lista lida.
 */
function readStoredList(storage, to = "") {
  try {
    const raw = storage === globalThis.localStorage ? readAccountData(ADDED_BY_KEY, to) : storage?.getItem(ADDED_BY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Grava a lista de quem adicionou a conta; se falhar, segue sem gravar.
 * @param {Storage|null} storage Armazenamento
 * @param {object[]} list Lista
 * @param {string} [to] Conta que recebeu; sem ela, a ativa
 */
function writeStoredList(storage, list, to = "") {
  if (storage === globalThis.localStorage) {
    writeAccountData(ADDED_BY_KEY, JSON.stringify(list), to);
    return;
  }
  try {
    storage?.setItem(ADDED_BY_KEY, JSON.stringify(list));
  } catch {}
}

/**
 * Monta o corpo (a assinar com `localAccount.signPayload`) de aviso de novo contato.
 *
 * @param {object} opts Dados do aviso.
 * @param {string} opts.to Rota de quem foi adicionado.
 * @param {string} [opts.displayName=""] Nome visível de quem adicionou.
 * @param {string} [opts.avatarUrl=""] URL de avatar de quem adicionou.
 * @param {number} [opts.now=Date.now()] Timestamp em ms.
 * @returns {object} Payload pronto para assinar.
 */
export function buildContactAddedPayload({ to, displayName = "", avatarUrl = "", now = Date.now() }) {
  return {
    type: CONTACT_ADDED_TYPE,
    to: clip(to, 128),
    displayName: clip(displayName, 80),
    avatarUrl: clip(avatarUrl, 512),
    ts: Number(now) || Date.now(),
  };
}

/**
 * Serializa o payload assinado dentro do envelope DM v2 (`kind: "contact_added"`).
 *
 * @param {object} signed Payload já assinado por `localAccount.signPayload`.
 * @returns {string} JSON para cifrar com `cryptoDm.seal`.
 */
export function serializeContactAddedDm(signed) {
  return JSON.stringify({ __vox_dm_v2: 1, kind: "contact_added", payload: signed });
}

/**
 * Extrai e valida a forma básica do payload `contact_added` de um texto DM decifrado.
 *
 * @param {string} rawText Texto decifrado do envelope.
 * @returns {object|null} Payload assinado, ou `null` se não for aviso de contato.
 */
export function parseContactAddedDm(rawText) {
  const s = String(rawText ?? "");
  if (!s.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(s);
    const p = parsed?.payload;
    if (parsed?.__vox_dm_v2 !== 1 || parsed?.kind !== "contact_added") return null;
    if (!p || p.type !== CONTACT_ADDED_TYPE || !p.author || !p.to || !p.sig || !p.pubKey) return null;
    return p;
  } catch {
    return null;
  }
}

/**
 * Lista avisos ativos ("Quem adicionou você"), do mais recente para o mais antigo.
 *
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 * @returns {Array<{routeId: string, name: string, avatarUrl: string, ts: number}>} Avisos visíveis.
 */
export function listIncomingContactNotices(storage = globalThis.localStorage) {
  return readStoredList(storage)
    .filter((item) => item?.routeId && !item.dismissed)
    .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
}

/**
 * Se esta pessoa já avisou (assinado) que adicionou você aos contatos, mesmo que o aviso tenha sido dispensado.
 * Metade do laço mútuo que os guardiões pedem (spec dos guardiões §12.2).
 * @param {string} routeId Rota da pessoa.
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 * @returns {boolean}
 */
export function hasAddedYou(routeId, storage = globalThis.localStorage) {
  return Boolean(routeId) && readStoredList(storage).some((item) => item?.routeId === routeId);
}

/**
 * Conta a que o aviso foi endereçado.
 * @param {object} signed Payload assinado.
 * @returns {string} `vx_…`, ou "" se foi à carteira ou veio sem destinatário (vale a conta ativa).
 */
function recipientOf(signed) {
  const to = String(signed.to || "");
  return to.startsWith("vx_") ? to : "";
}

/**
 * Registra um aviso verificado de quem adicionou você; ignora cópia repetida ou mais antiga. Fica com a conta a que foi
 * endereçado, mesmo que a pessoa tenha trocado de conta enquanto ele era conferido; endereçado à carteira, com a ativa.
 *
 * @param {object} signed Payload assinado já verificado.
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 * @returns {{added: boolean, entry: object|null}} `added: true` se for novo ou mais recente que o anterior.
 */
export function recordIncomingContactNotice(signed, storage = globalThis.localStorage) {
  const routeId = clip(signed?.author, 128);
  if (!routeId) return { added: false, entry: null };
  const ts = Number(signed?.ts) || Date.now();
  const to = recipientOf(signed);
  const list = readStoredList(storage, to);
  const prev = list.find((item) => item?.routeId === routeId);
  if (prev && ts <= (Number(prev.ts) || 0)) return { added: false, entry: null };

  const entry = {
    routeId,
    name: clip(signed?.displayName || prev?.name, 80),
    avatarUrl: clip(signed?.avatarUrl || prev?.avatarUrl, 512),
    ts,
    dismissed: false,
  };
  const next = [entry, ...list.filter((item) => item?.routeId !== routeId)].slice(0, ADDED_BY_MAX);
  writeStoredList(storage, next, to);
  return { added: true, entry };
}

/**
 * Guarda só a marca de que a pessoa adicionou você, para {@link hasAddedYou}: sem nome nem foto e já dispensada, então não
 * aparece. Quem já está na lista fica como estava; a marca vai ao fim e nunca tira um aviso visível da lista cheia.
 *
 * @param {object} signed Payload assinado já verificado.
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 */
export function markSilentContactNotice(signed, storage = globalThis.localStorage) {
  const routeId = clip(signed?.author, 128);
  const to = recipientOf(signed);
  const list = readStoredList(storage, to);
  if (!routeId || list.some((item) => item?.routeId === routeId)) return;
  const mark = { routeId, name: "", avatarUrl: "", ts: Number(signed.ts) || Date.now(), dismissed: true };
  writeStoredList(storage, [...list, mark].slice(0, ADDED_BY_MAX), to);
}

/**
 * Dispensa um aviso da lista (mantém marca para cópia atrasada do relay não voltar).
 *
 * @param {string} routeId Rota do contato.
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 * @returns {boolean} `true` se encontrou o registro.
 */
export function dismissIncomingContactNotice(routeId, storage = globalThis.localStorage) {
  const id = clip(routeId, 128);
  if (!id) return false;
  const list = readStoredList(storage);
  const idx = list.findIndex((item) => item?.routeId === id);
  if (idx < 0) return false;
  list[idx] = { ...list[idx], dismissed: true };
  writeStoredList(storage, list);
  return true;
}

const ALERTS_KEY = "vox-added-by-alerts-v1";
const ALERTS_PER_HOUR = 3;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Reserva um alerta (toast e notificação do sistema) se ainda couber no limite de 3 por hora.
 * Chave nova não custa nada, então sem o limite qualquer um encheria a tela de alertas; o aviso
 * continua na lista de "Quem adicionou você" mesmo sem alerta.
 *
 * @param {Storage} [storage=globalThis.localStorage] Armazenamento.
 * @param {number} [now=Date.now()] Agora, em ms.
 * @returns {boolean} `true` se pode alertar agora.
 */
export function takeContactAlertSlot(storage = globalThis.localStorage, now = Date.now()) {
  let recent = [];
  try {
    recent = JSON.parse(storage?.getItem(ALERTS_KEY) || "[]").filter((t) => now - Number(t) < HOUR_MS);
  } catch {}
  if (recent.length >= ALERTS_PER_HOUR) return false;
  try {
    storage?.setItem(ALERTS_KEY, JSON.stringify([...recent, now]));
  } catch {}
  return true;
}
