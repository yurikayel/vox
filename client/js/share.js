/**
 * @file Compartilhamento POSSE — Web Share, clipboard e URLs canônicas.
 */

import { currentInvite } from "./vox-link.js";
import { friendlyErrorText, resolveToastLiveRegion } from "./honest-errors.js";

/**
 * Baixa um arquivo; o endereço temporário só sai depois (liberar no clique cancela o download em alguns navegadores).
 * @param {Blob} blob Conteúdo.
 * @param {string} name Nome do arquivo.
 */
export function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** Microcopy EXP-01 — POSSE não publica sozinho em redes fechadas (Meta). 
 * @type {string}*/
export const SHARE_HONEST_LIMITS_SHORT =
  "Você escolhe onde ecoar: Web Share do aparelho, links (WhatsApp, X, Bluesky) ou JSON/CLI. Sem post automático no Facebook ou Instagram.";

/** Microcopy exibida na interface. @type {string} */
export const SHARE_NATIVE_SUCCESS_TOAST = "Compartilhamento aberto no app que você escolheu.";
/** Microcopy exibida na interface. @type {string} */
export const SHARE_CLIPBOARD_SUCCESS_TOAST = "Link copiado — cole onde quiser publicar.";
/** Microcopy exibida na interface. @type {string} */
export const SHARE_CLIPBOARD_RICH_TOAST = "Texto formatado copiado — cole no Zap ou onde quiser.";

/**
 * Botão × do toast: o texto longo não pode ficar preso na tela até o tempo acabar. O toast é só visual (o anúncio sai pela
 * região `aria-live`), então o botão fica fora da árvore de acessibilidade e do foco; o teclado dispensa pelo tempo.
 * @param {HTMLElement} toast Toast já com o texto.
 */
function attachToastClose(toast) {
  if (typeof toast.appendChild !== "function") return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "vox-toast-close";
  btn.tabIndex = -1;
  btn.title = "Fechar aviso"; // o × vem do CSS (::before): assim o texto do toast continua sendo só a mensagem
  btn.setAttribute?.("aria-label", "Fechar aviso");
  btn.addEventListener?.("click", () => toast.remove());
  toast.appendChild(btn);
}

/** Tempo mínimo que o aviso fica na tela, em ms (WCAG 2.2.1: dar tempo de ler). @type {number} */
export const TOAST_MIN_VISIBLE_MS = 5000;

/**
 * Quanto tempo o aviso fica visível: no mínimo {@link TOAST_MIN_VISIBLE_MS}; textos longos e erros ganham mais, até 12 s
 * (cerca de 40 ms por caractere acima de 80).
 * @param {string} message Texto do aviso.
 * @param {string} [type="info"] Tipo do toast; erro fica ao menos 7 s.
 * @returns {number} Milissegundos.
 */
export function toastDurationMs(message, type = "info") {
  const floor = type === "error" ? 7000 : TOAST_MIN_VISIBLE_MS;
  const extra = Math.max(0, String(message ?? "").length - 80) * 40;
  return Math.min(12_000, floor + extra);
}

/**
 * Exibe toast visual e anuncia o texto numa região `aria-live` (sem mover o foco).
 * @param {string} rawMessage Texto do aviso (erros técnicos crus são traduzidos).
 * @param {string} [type="info"] `error` usa região assertiva; demais tipos são `polite`.
 */
export function showToast(rawMessage, type = "info") {
  const message = type === "error" ? friendlyErrorText(rawMessage) : rawMessage;
  if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") return;
  if (typeof document === "undefined") return;
  const existing = document.querySelector(".vox-toast");
  if (existing) existing.remove();

  const region = resolveToastLiveRegion(document, type);
  region.textContent = "";
  const timer = setTimeout(() => {
    region.textContent = message;
  }, 50);
  timer.unref?.();

  const toast = document.createElement("div");
  toast.className = `vox-toast ${type}`;
  toast.setAttribute("aria-hidden", "true");
  toast.textContent = message;
  attachToastClose(toast);
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("visible");
  }, 10);

  setTimeout(() => {
    toast.classList.remove("visible");
    setTimeout(() => toast.remove(), 300);
  }, toastDurationMs(message, type));
}

/**
 * Web Share quando o aparelho tem; senão copia para a área de transferência. Avisa por toast.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {Promise<boolean>} true se abriu o compartilhamento ou copiou; false se cancelou ou falhou.
 */
export async function shareOrCopy({ title, text, url = "", copyText, copiedToast = SHARE_CLIPBOARD_SUCCESS_TOAST, failToast = "Não foi possível copiar o link." }) {
  if (navigator.share) {
    try {
      await navigator.share(url ? { title, text, url } : { title, text });
      showToast(SHARE_NATIVE_SUCCESS_TOAST);
      return true;
    } catch (e) {
      if (e.name === "AbortError") return false;
    }
  }
  try {
    await navigator.clipboard.writeText(copyText ?? (url ? `${text} ${url}` : text));
    showToast(copiedToast);
    return true;
  } catch {
    showToast(failToast, "error");
    return false;
  }
}

/** Operação `formatShareBaseUrl` do módulo.
 * @returns {*} Resultado da operação.
 */
export function formatShareBaseUrl() {
  if (typeof window !== "undefined" && window.location) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return "https://yurikayel.github.io/vox/";
}

/** Operação `topicShareUrl` do módulo.
 * @param {*} [topicId] Parâmetro `topicId`.
 * @returns {*} Resultado da operação.
 */
export function topicShareUrl(topicId) {
  return `${formatShareBaseUrl()}#/t/${encodeURIComponent(topicId)}`;
}

/** Operação `connectShareUrl` do módulo.
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.
 */
export function connectShareUrl(routeId) {
  return `${formatShareBaseUrl()}#/connect/${encodeURIComponent(routeId)}`;
}

/** PM-82: o próprio link de conexão com o token do convite em uso (vínculo assinado). 
 * @param {*} [routeId] Parâmetro `routeId`.
 * @returns {*} Resultado da operação.*/
export function inviteShareUrl(routeId) {
  return `${connectShareUrl(routeId)}?convite=${currentInvite().token}`;
}

/** Operação `communityShareUrl` do módulo.
 * @param {*} [communityId] Id da comunidade.
 * @returns {*} Resultado da operação.
 */
export function communityShareUrl(communityId) {
  return `${formatShareBaseUrl()}#/c/${encodeURIComponent(communityId)}`;
}

/** Monta TopicShareText para uso no cliente.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {*} Resultado da operação.
 */
export function buildTopicShareText({ title, topicId, communityId: _communityId = "", author = "", body = "" }) {
  const base = formatShareBaseUrl().replace(/\/+$/, "");
  const url = `${base}/#/t/${encodeURIComponent(topicId)}`;
  const cleanTitle = (title || "Publicação na Vox").trim();
  const authorTag = author ? ` (${author.trim()})` : "";
  const cleanBody = (body || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const excerpt = cleanBody.length > 120 ? `${cleanBody.slice(0, 117)}…` : cleanBody;
  const excerptBlock = excerpt && excerpt !== cleanTitle ? `\n\n"${excerpt}"` : "";
  return `📢 *${cleanTitle}*${authorTag}${excerptBlock}\n\n👉 Veja e debata na Vox:\n${url}`;
}

/** Monta WhatsAppShareUrl para uso no cliente.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {*} Resultado da operação.
 */
export function buildWhatsAppShareUrl({ title, topicId, communityId = "", author = "", body = "" }) {
  const text = buildTopicShareText({ title, topicId, communityId, author, body });
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/** Operação `shareTopic` do módulo.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {*} Resultado da operação.
 */
export async function shareTopic({ title, topicId, communityId, author = "", body = "" }) {
  const url = topicShareUrl(topicId);
  const formattedFull = buildTopicShareText({ title, topicId, communityId, author, body });
  return shareOrCopy({ title: `${title} | Vox`, text: formattedFull, url, copyText: formattedFull, copiedToast: SHARE_CLIPBOARD_RICH_TOAST });
}

/** Operação `shareCommunity` do módulo.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {*} Resultado da operação.
 */
export async function shareCommunity({ title, communityId }) {
  const url = communityShareUrl(communityId);
  const text = `Participe da comunidade "${title}" na Vox:`;
  return shareOrCopy({ title: `${title} | Comunidade Vox`, text, url });
}

/** Máximo de caracteres do título na mensagem. */
const WHATSAPP_TITLE_MAX = 80;

/**
 * Título numa linha só e curto.
 * @param {string} title Título da comunidade ou da votação.
 * @returns {string}
 */
function shortTitle(title) {
  const t = String(title || "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "").replace(/\s+/g, " ").trim();
  const chars = Array.from(t); // por ponto de código: emoji nunca é cortado ao meio
  return chars.length > WHATSAPP_TITLE_MAX ? `${chars.slice(0, WHATSAPP_TITLE_MAX - 1).join("")}…` : t;
}

/** Endereço público do app. */
const PUBLIC_SHARE_BASE = "https://yurikayel.github.io/vox/";

/**
 * Base do link a mandar: o endereço atual, ou o público se o app roda em localhost, arquivo ou rede local.
 * @returns {string}
 */
function whatsAppShareBase() {
  const loc = typeof window !== "undefined" ? window.location : null;
  const host = String(loc?.hostname || "");
  const local = !loc || !/^https?:/.test(loc.protocol || "https:") || host === "localhost" || host === "[::1]" || host === "::1" || /^(127\.|10\.|192\.168\.)/.test(host) || host.endsWith(".local");
  return local ? PUBLIC_SHARE_BASE : formatShareBaseUrl();
}

/**
 * Link público da comunidade para mandar.
 * @param {string} communityId Id da comunidade.
 * @returns {string}
 */
function communityWhatsAppUrl(communityId) {
  return `${whatsAppShareBase()}#/c/${encodeURIComponent(communityId)}`;
}

/**
 * Link público de uma votação (pauta) da comunidade.
 * @param {string} communityId Id da comunidade.
 * @param {string} proposalId Id da proposta.
 * @returns {string}
 */
export function proposalShareUrl(communityId, proposalId) {
  return `${communityWhatsAppUrl(communityId)}/proposal/${encodeURIComponent(proposalId)}`;
}

/**
 * Mensagem de convite à comunidade: texto curto e link público.
 * @param {{title: string, communityId: string}} arg0 Título e id da comunidade.
 * @returns {{text: string, url: string}}
 */
export function communityInviteMessage({ title, communityId }) {
  return { text: `Entre na nossa comunidade "${shortTitle(title)}" na Vox:`, url: communityWhatsAppUrl(communityId) };
}

/**
 * Mensagem para chamar a votar: texto curto e link público da pauta.
 * @param {{title: string, communityId: string, proposalId: string}} arg0 Título, comunidade e proposta.
 * @returns {{text: string, url: string}}
 */
export function proposalShareMessage({ title, communityId, proposalId }) {
  return { text: `Vote na votação "${shortTitle(title)}" na Vox:`, url: proposalShareUrl(communityId, proposalId) };
}

/**
 * Endereço `wa.me` com a mensagem codificada.
 * @param {{text: string, url: string}} message Mensagem pronta.
 * @returns {string}
 */
export function whatsAppLink({ text, url }) {
  return `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
}

/**
 * Plano B: copia texto e link e avisa.
 * @param {{text: string, url: string}} message Mensagem pronta.
 * @returns {Promise<boolean>} true se copiou.
 */
async function copyWhatsAppMessage({ text, url }) {
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    showToast("Não deu para abrir o WhatsApp. Link copiado: cole na conversa.");
    return true;
  } catch {
    showToast("Não foi possível abrir o WhatsApp nem copiar o link.", "error");
    return false;
  }
}

/**
 * Manda a mensagem pelo menu de compartilhar do aparelho, se houver; senão abre o WhatsApp pelo `wa.me`.
 * Sem rede, janela barrada ou erro: copia o link e avisa. Nunca lança.
 * @param {{text: string, url: string}} message Mensagem pronta.
 * @param {string} [title="Vox"] Título do menu do sistema.
 * @returns {Promise<boolean>} true se saiu (menu, WhatsApp ou cópia); false se cancelou ou falhou.
 */
export async function shareViaWhatsApp(message, title = "Vox") {
  if (navigator.share) {
    try {
      await navigator.share({ title, text: message.text, url: message.url });
      return true;
    } catch (e) {
      if (e?.name === "AbortError") return false;
    }
  }
  if (navigator.onLine === false) return copyWhatsAppMessage(message);
  try {
    const win = window.open(whatsAppLink(message), "_blank");
    if (!win) return copyWhatsAppMessage(message);
    try { win.opener = null; } catch { /* isolada */ }
    return true;
  } catch {
    return copyWhatsAppMessage(message);
  }
}

/**
 * Compartilha link de conexão; com `invite`, ativa fluxo de convite/padrinho.
 * @param {object} [options={}] Rota, nome e modo convite.
 * @returns {Promise<boolean>}
 */
export async function shareConnect({ routeId, displayName = "", invite = false }) {
  const url = invite ? inviteShareUrl(routeId) : connectShareUrl(routeId);
  const who = displayName || routeId.slice(0, 12);
  const text = invite ? `${who} te convida para a Vox:` : `Conecte com ${who} na Vox:`;
  return shareOrCopy({ title: `${who} | Vox`, text, url });
}

/** Operação `shareListing` do módulo.
 * @param {object} [options={}] Dados para montar o compartilhamento.
 * @returns {*} Resultado da operação.
 */
export async function shareListing({ title, communityId, priceLabel = "" }) {
  const commPart = communityId ? `#/c/${encodeURIComponent(communityId)}?tab=listings` : "#/";
  const url = `${window.location.origin}${window.location.pathname}${commPart}`;
  const priceText = priceLabel ? ` por ${priceLabel}` : "";
  const text = `Oferta "${title}"${priceText} na Feira da Vox:`;
  return shareOrCopy({ title: `${title} | Feira Vox`, text, url });
}
