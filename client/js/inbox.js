/**
 * @file Inbox HTTP do relay — URLs, push/pull de envelopes selados.
 
 * Cliente de Inbox Efêmero do Relay (Fase 4 & T2/V-P08)
 * Envio, busca e exclusão de envelopes cifrados fora do permaweb com TTL.
 * Suporta cascata Primário + Buddy (failover automático sem perda de confiança).*/

/** Chave em `localStorage` (só neste aparelho). @type {string} */
export const RELAY_HTTP_STORAGE_KEY = "vox-relay-http-url";
/** Chave em `localStorage` (só neste aparelho). @type {string} */
export const RELAY_BUDDY_HTTP_STORAGE_KEY = "vox-relay-buddy-http-url";
const DEFAULT_RELAY_HTTP = "http://127.0.0.1:3920";

/**
 * Diz se a página roda em desenvolvimento local (localhost, `*.localhost`, 127.x, `::1`).
 * Sem `location.hostname` (testes em Node) conta como local. Só aí o cliente pode sondar o loopback.
 * @returns {boolean} `true` em origem local; `false` em produção (origem não-local).
 */
export function isLocalDevOrigin() {
  const host = String(globalThis.location?.hostname || "").toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "[::1]") return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}

/**
 * Relay padrão de desenvolvimento: o loopback só existe em origem local; em produção não há padrão.
 * @returns {string} Endereço do loopback, ou texto vazio fora de origem local.
 */
function defaultRelayHttp() {
  return isLocalDevOrigin() ? DEFAULT_RELAY_HTTP : "";
}

/** Normaliza RelayHttpBase.
 * @param {*} [raw] Valor bruto de entrada.
 * @returns {*} Resultado da operação.
 */
export function normalizeRelayHttpBase(raw) {
  if (!raw || !String(raw).trim()) return null;
  let url = String(raw).trim().replace(/\/+$/, "");
  if (/^wss:\/\//i.test(url)) {
    url = url.replace(/^wss:\/\//i, "https://").replace(/:3921$/i, ":3920");
  } else if (/^ws:\/\//i.test(url)) {
    url = url.replace(/^ws:\/\//i, "http://").replace(/:3921$/i, ":3920");
  } else if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`;
  }
  return url.replace(/\/+$/, "");
}

/** Persiste RelayHttpUrl localmente.
 * @param {*} [raw] Valor bruto de entrada.
 */
export function saveRelayHttpUrl(raw) {
  const normalized = normalizeRelayHttpBase(raw);
  if (normalized) {
    localStorage.setItem(RELAY_HTTP_STORAGE_KEY, normalized);
  } else {
    localStorage.removeItem(RELAY_HTTP_STORAGE_KEY);
  }
}

/** Persiste RelayBuddyHttpUrl localmente.
 * @param {*} [raw] Valor bruto de entrada.
 */
export function saveRelayBuddyHttpUrl(raw) {
  const normalized = normalizeRelayHttpBase(raw);
  if (normalized) {
    localStorage.setItem(RELAY_BUDDY_HTTP_STORAGE_KEY, normalized);
  } else {
    localStorage.removeItem(RELAY_BUDDY_HTTP_STORAGE_KEY);
  }
}

/** Obtém RelayBuddyHttpUrl.
 * @returns {*} Resultado da operação.
 */
export function getRelayBuddyHttpUrl() {
  try {
    const raw = localStorage.getItem(RELAY_BUDDY_HTTP_STORAGE_KEY);
    return normalizeRelayHttpBase(raw);
  } catch {}
  return null;
}

/** Obtém RelayHttpUrl: o configurado, ou o loopback só em origem local (texto vazio em produção).
 * @returns {string} Endereço do relay ou texto vazio.
 */
export function getRelayHttpUrl() {
  try {
    const explicit = localStorage.getItem(RELAY_HTTP_STORAGE_KEY);
    const fromExplicit = normalizeRelayHttpBase(explicit);
    if (fromExplicit) return fromExplicit;

    const custom = localStorage.getItem("vox-custom-signaling-url");
    const fromSignaling = normalizeRelayHttpBase(custom);
    if (fromSignaling) return fromSignaling;
  } catch {}
  return defaultRelayHttp();
}

/** Obtém RelayHttpUrls.
 * @param {*} [baseUrl] URL base do relay.
 * @returns {*} Resultado da operação.
 */
export function getRelayHttpUrls(baseUrl = null) {
  if (baseUrl) {
    const normalized = normalizeRelayHttpBase(baseUrl);
    return normalized ? [normalized] : [defaultRelayHttp()].filter(Boolean);
  }
  const primary = getRelayHttpUrl();
  const buddy = getRelayBuddyHttpUrl();
  const list = primary ? [primary] : [];
  if (buddy && buddy !== primary) {
    list.push(buddy);
  }
  return list;
}

/** Operação `pushSealed` do módulo.
 * @param {*} [toAddress] Parâmetro `toAddress`.
 * @param {*} [envelope] Envelope cifrado da DM.
 * @param {*} [baseUrl] URL base do relay.
 * @returns {*} Resultado da operação.
 */
export async function pushSealed(toAddress, envelope, baseUrl = null) {
  if (!toAddress || !envelope) {
    throw new Error("toAddress e envelope são obrigatórios");
  }
  const targets = getRelayHttpUrls(baseUrl);
  let lastErr = null;
  let lastResult = null;

  for (const root of targets) {
    try {
      const url = `${root.replace(/\/+$/, "")}/inbox/${encodeURIComponent(toAddress)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(envelope),
      });
      if (res.ok) {
        lastResult = await res.json();
      } else {
        const text = await res.text().catch(() => "");
        lastErr = new Error(`Falha no envio ao inbox (HTTP ${res.status}): ${text}`);
      }
    } catch (e) {
      lastErr = e;
    }
  }

  if (lastResult) return lastResult;
  throw lastErr || new Error("Falha no envio ao inbox em todos os relays configurados");
}

/** Operação `pullMine` do módulo.
 * @param {*} [myAddress] Endereço do destinatário autenticado.
 * @param {*} [baseUrl] URL base do relay.
 * @returns {*} Resultado da operação.
 */
export async function pullMine(myAddress, baseUrl = null) {
  if (!myAddress) return [];
  const targets = getRelayHttpUrls(baseUrl);
  for (const root of targets) {
    const url = `${root.replace(/\/+$/, "")}/inbox/${encodeURIComponent(myAddress)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data.envelopes)) {
        return data.envelopes;
      }
    } catch {
      continue;
    }
  }
  return [];
}

/** Apaga o envelope já lido. PM-94: envelope novo só sai com a chave de apagar (`cryptoDm.openDeleteToken`). 
 * @param {*} [myAddress] Endereço do destinatário autenticado.
 * @param {*} [messageId] Id da mensagem selada.
 * @param {*} [deleteToken] Token de exclusão do relay.
 * @param {*} [baseUrl] URL base do relay.
 * @returns {*} Resultado da operação.*/
export async function deleteSealed(myAddress, messageId, deleteToken = null, baseUrl = null) {
  if (!myAddress || !messageId) return false;
  const targets = getRelayHttpUrls(baseUrl);
  const headers = deleteToken ? { "X-Vox-Delete-Token": deleteToken } : {};
  let anyOk = false;
  for (const root of targets) {
    const url = `${root.replace(/\/+$/, "")}/inbox/${encodeURIComponent(myAddress)}/${encodeURIComponent(messageId)}`;
    try {
      const res = await fetch(url, { method: "DELETE", headers, signal: AbortSignal.timeout(3000) });
      if (res.ok) anyOk = true;
    } catch {}
  }
  return anyOk;
}
