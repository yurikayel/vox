/**
 * @file Compartilhamento POSSE — Web Share, clipboard e URLs canônicas.
 */

import { currentInvite } from "./vox-link.js";
import { friendlyErrorText, resolveToastLiveRegion } from "./honest-errors.js";

/**
 * Baixa um arquivo.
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

/** Tempo mínimo que o aviso fica na tela, em ms (WCAG 2.2.1: dar tempo de ler). @type {number} */
export const TOAST_MIN_VISIBLE_MS = 5000;
/** Tempo mínimo do aviso de atenção, em ms. */
const TOAST_WARNING_MS = 8000;
/** De quanto em quanto tempo um aviso vencido confere se a pessoa ainda está com o mouse, o dedo ou o foco nele. */
const TOAST_HOLD_MS = 1000;
const TOAST_MAX = 3;
const TOAST_GAP_PX = 8;

/**
 * Tempo do aviso: 5 s, ou 8 s se for atenção; texto longo ganha mais, até 12 s. Erro fica até a pessoa fechar.
 * @param {string} message Texto do aviso.
 * @param {string} [type="info"] Tipo do toast.
 * @returns {number} Milissegundos; `Infinity` para erro.
 */
export function toastDurationMs(message, type = "info") {
  if (type === "error") return Infinity;
  const floor = type === "warning" ? TOAST_WARNING_MS : TOAST_MIN_VISIBLE_MS;
  const extra = Math.max(0, String(message ?? "").length - 80) * 40;
  return Math.min(12_000, floor + extra);
}

/** Avisos na tela, do mais novo para o mais velho (o contrário da ordem do documento). */
const toastsOnScreen = () => [...(globalThis.document?.querySelectorAll?.(".vox-toast") ?? [])].reverse();

/**
 * Piso da pilha na conversa: a distância da base até acima do compositor, que muda de altura (resposta, foto) e de lugar
 * (rolagem). O CSS usa o maior entre este piso e a base normal, então a faixa pode abrir ou fechar sem refazer a conta.
 * @param {HTMLElement[]} toasts Avisos na tela, do mais novo para o mais velho.
 * @returns {number} Pixels; 0 sem conversa aberta ou com o compositor fora do caminho.
 */
function composerFloor(toasts) {
  const box = toasts.length ? document.querySelector?.(".dm-composer-stack")?.getBoundingClientRect?.() : null;
  if (!box?.height) return 0;
  toasts[0].style.setProperty("--toast-piso", "0px"); // mede a base normal, sem o piso de antes
  const base = globalThis.innerHeight - parseFloat(getComputedStyle(toasts[0]).bottom);
  const pile = toasts.reduce((sum, t) => sum + t.offsetHeight + TOAST_GAP_PX, 0);
  return box.top < base && box.bottom > base - pile ? globalThis.innerHeight - box.top + TOAST_GAP_PX : 0;
}

/**
 * Empilha os avisos: cada um se afasta a altura dos mais novos, que ficam perto da base (na Mesa, do alto do mapa).
 * `data-level` é o lugar na pilha, 0 para o mais novo.
 */
export function stackToasts() {
  const toasts = toastsOnScreen();
  const floor = composerFloor(toasts);
  let shift = 0;
  toasts.forEach((toast, level) => {
    toast.style.setProperty?.("--toast-shift", `${shift}px`);
    toast.style.setProperty?.("--toast-piso", `${floor}px`);
    toast.setAttribute?.("data-level", String(level));
    shift += toast.offsetHeight + TOAST_GAP_PX;
  });
}
globalThis.addEventListener?.("resize", stackToasts);
globalThis.addEventListener?.("scroll", stackToasts, { passive: true });

/**
 * Põe o aviso no fim do documento, tira a cópia da mesma mensagem e o que passar de três.
 * @param {HTMLElement} toast Aviso já com o texto.
 */
function placeToast(toast) {
  const others = toastsOnScreen();
  document.body.appendChild(toast);
  const sameText = (t) => t.className.includes(toast.className) && t.firstChild?.textContent === toast.firstChild?.textContent;
  others.filter((t, i) => sameText(t) || i >= TOAST_MAX - 1).forEach((t) => t.remove());
}

/**
 * Botão × do aviso.
 * @param {HTMLElement} toast Aviso já com o texto.
 */
function attachToastClose(toast) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "vox-toast-close";
  btn.title = "Fechar aviso";
  btn.setAttribute?.("aria-label", "Fechar aviso");
  toast.appendChild?.(btn);
}

/**
 * Fecha o aviso em qualquer botão dele (×, Desfazer, Recarregar). O foco nunca vai para o aviso sozinho; se a pessoa o
 * levou até lá pelo teclado, ele volta para onde estava.
 * @param {HTMLElement} toast Aviso.
 * @param {() => void} onClosed Chamado uma vez, com o aviso já fora da tela.
 * @returns {() => void} Fecha o aviso; chamar de novo não faz nada.
 */
function makeToastClosable(toast, onClosed) {
  let cameFrom = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const hadFocus = toast.contains?.(document.activeElement);
    toast.remove();
    if (hadFocus) cameFrom?.focus?.();
    onClosed();
  };
  toast.addEventListener?.("focusin", (e) => {
    if (e.relatedTarget && !toast.contains(e.relatedTarget)) cameFrom = e.relatedTarget;
  });
  toast.addEventListener?.("click", (e) => {
    if (e.target.closest?.("button")) close();
  });
  return close;
}

/**
 * Fecha o aviso quando o tempo acaba; com o mouse, o dedo ou o foco em cima, espera a pessoa sair.
 * @param {HTMLElement} toast Aviso.
 * @param {number} ms Tempo até fechar; infinito não fecha.
 * @param {() => void} close Fecha o aviso.
 */
function closeToastLater(toast, ms, close) {
  if (!Number.isFinite(ms)) return;
  setTimeout(() => {
    if (toast.matches?.(":hover, :focus-within")) return closeToastLater(toast, TOAST_HOLD_MS, close);
    toast.classList.remove("visible");
    setTimeout(close, 300);
  }, ms);
}

/**
 * Exibe o aviso flutuante e anuncia o texto numa região `aria-live` (sem mover o foco).
 * @param {string} rawMessage Texto do aviso (erros técnicos crus são traduzidos).
 * @param {string} [type="info"] `error` usa região assertiva; demais tipos são `polite`.
 * @returns {HTMLElement|undefined} O aviso criado, para quem precisa pôr uma ação nele; nada quando não há tela.
 */
export function showToast(rawMessage, type = "info") {
  const message = type === "error" ? friendlyErrorText(rawMessage) : rawMessage;
  if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") return;
  if (typeof document === "undefined") return;

  const region = resolveToastLiveRegion(document, type);
  region.textContent = "";
  const timer = setTimeout(() => {
    region.textContent = message;
  }, 50);
  timer.unref?.();

  const toast = document.createElement("div");
  toast.className = `vox-toast ${type}`;
  toast.textContent = message;
  attachToastClose(toast);
  placeToast(toast);
  const close = makeToastClosable(toast, () => {
    clearTimeout(timer);
    if (region.textContent === message) region.textContent = "";
    stackToasts();
  });

  setTimeout(() => {
    toast.classList.add("visible");
    stackToasts();
  }, 10);
  closeToastLater(toast, toastDurationMs(message, type), close);
  return toast;
}

/**
 * Web Share quando o aparelho tem; senão copia para a área de transferência. Avisa por toast.
 * @param {object} [options={}] Dados do post.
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

/** formatShareBaseUrl.
 * @returns {*} Resultado.
 */
export function formatShareBaseUrl() {
  if (typeof window !== "undefined" && window.location) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return "https://yurikayel.github.io/vox/";
}

/** topicShareUrl.
 * @param {*} [topicId] Id.
 * @returns {*} Resultado.
 */
export function topicShareUrl(topicId) {
  return `${formatShareBaseUrl()}#/t/${encodeURIComponent(topicId)}`;
}

/** connectShareUrl.
 * @param {*} [routeId] Rota.
 * @returns {*} Resultado.
 */
export function connectShareUrl(routeId) {
  return `${formatShareBaseUrl()}#/connect/${encodeURIComponent(routeId)}`;
}

/** PM-82: o próprio link de conexão com o token do convite em uso (vínculo assinado). 
 * @param {*} [routeId] Rota.
 * @returns {*} Resultado da operação.*/
export function inviteShareUrl(routeId) {
  return `${connectShareUrl(routeId)}?convite=${currentInvite().token}`;
}

/** communityShareUrl.
 * @param {*} [communityId] Id da comunidade.
 * @returns {*} Resultado.
 */
export function communityShareUrl(communityId) {
  return `${formatShareBaseUrl()}#/c/${encodeURIComponent(communityId)}`;
}

/** Texto do post: só o que a pessoa escreveu, o nome dela e o endereço.
 * @param {object} [options={}] Dados do post.
 * @returns {*} Resultado.
 */
export function buildTopicShareText({ title, topicId, communityId: _communityId = "", author = "", body = "" }) {
  const base = formatShareBaseUrl().replace(/\/+$/, "");
  const url = `${base}/#/t/${encodeURIComponent(topicId)}`;
  const cleanTitle = (title || "").trim();
  const head = [cleanTitle && `*${cleanTitle}*`, author && `(${author.trim()})`].filter(Boolean).join(" ");
  const cleanBody = (body || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const excerpt = cleanBody.length > 120 ? `${cleanBody.slice(0, 117)}…` : cleanBody;
  return [head, excerpt && excerpt !== cleanTitle ? `"${excerpt}"` : "", url].filter(Boolean).join("\n\n");
}

/** Link do post no WhatsApp.
 * @param {object} [options={}] Dados do post.
 * @returns {*} Resultado.
 */
export function buildWhatsAppShareUrl({ title, topicId, communityId = "", author = "", body = "" }) {
  const text = buildTopicShareText({ title, topicId, communityId, author, body });
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/** shareTopic.
 * @param {object} [options={}] Dados do post.
 * @returns {*} Resultado.
 */
export async function shareTopic({ title, topicId, communityId, author = "", body = "" }) {
  const url = topicShareUrl(topicId);
  const formattedFull = buildTopicShareText({ title, topicId, communityId, author, body });
  return shareOrCopy({ title: `${title} | Vox`, text: formattedFull, url, copyText: formattedFull, copiedToast: SHARE_CLIPBOARD_RICH_TOAST });
}

/** shareCommunity.
 * @param {object} [options={}] Dados do post.
 * @returns {*} Resultado.
 */
export async function shareCommunity({ title, communityId }) {
  const url = communityShareUrl(communityId);
  const text = `Participe da comunidade "${title}" na Vox:`;
  return shareOrCopy({ title: `${title} | Comunidade Vox`, text, url });
}

const LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|\[?::1)|\.local$/;

/**
 * Texto e link público (`#/c/<id>`); localhost ou rede local usa o endereço público. Título em até 80 pontos de código.
 * @param {string} text Texto antes do título.
 * @param {string} title Título.
 * @param {string} id Comunidade.
 * @param {string} [tail=""] Resto da rota.
 * @returns {{text: string, url: string}}
 */
function publicMessage(text, title, id, tail = "") {
  const t = Array.from(String(title || "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "").replace(/\s+/g, " ").trim());
  const loc = globalThis.window?.location;
  const local = !loc || !/^https?:/.test(loc.protocol || "https:") || LOCAL_HOST.test(loc.hostname || "");
  return { text: `${text} "${t.length > 80 ? `${t.slice(0, 79).join("")}…` : t.join("")}" na Vox:`, url: `${local ? "https://yurikayel.github.io/vox/" : formatShareBaseUrl()}#/c/${encodeURIComponent(id)}${tail}` };
}

/**
 * Convite à comunidade.
 * @param {{title: string, communityId: string}} arg0 Título e id.
 * @returns {{text: string, url: string}}
 */
export function communityInviteMessage({ title, communityId }) {
  return publicMessage("Entre na nossa comunidade", title, communityId);
}

/**
 * Chamada para votar.
 * @param {{title: string, communityId: string, proposalId: string}} arg0 Título, comunidade e proposta.
 * @returns {{text: string, url: string}}
 */
export function proposalShareMessage({ title, communityId, proposalId }) {
  return publicMessage("Vote na votação", title, communityId, `/proposal/${encodeURIComponent(proposalId)}`);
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
 * Abre o `wa.me`; com menu do sistema, sem rede ou janela barrada, usa `shareOrCopy`.
 * @param {{text: string, url: string}} message Mensagem pronta.
 * @param {string} [title="Vox"] Título do menu do sistema.
 * @returns {Promise<boolean>} true se saiu (WhatsApp, menu ou cópia); false se cancelou ou falhou.
 */
export async function shareViaWhatsApp(message, title = "Vox") {
  const win = navigator.share || navigator.onLine === false ? null : window.open(whatsAppLink(message), "_blank");
  if (!win) return shareOrCopy({ title, ...message });
  win.opener = null;
  return true;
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

/** shareListing.
 * @param {object} [options={}] Dados do post.
 * @returns {*} Resultado.
 */
export async function shareListing({ title, communityId, priceLabel = "" }) {
  const commPart = communityId ? `#/c/${encodeURIComponent(communityId)}?tab=listings` : "#/";
  const url = `${window.location.origin}${window.location.pathname}${commPart}`;
  const priceText = priceLabel ? ` por ${priceLabel}` : "";
  const text = `Oferta "${title}"${priceText} na Feira da Vox:`;
  return shareOrCopy({ title: `${title} | Feira Vox`, text, url });
}
