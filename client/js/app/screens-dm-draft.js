/**
 * @file Rascunho da conversa de DM: resposta citada, cartão de contexto vindo do hash e foto anexada.
 *
 * O rascunho é POR CONVERSA (um por par): o envio lê e limpa só o da conversa em que a pessoa está, e a tela de cada
 * conversa mostra só o dela. Antes era um objeto global, e a foto, a resposta ou o cartão de A saíam na mensagem enviada
 * em B (um vazamento de anexo entre conversas).
 *
 * @module app/screens-dm-draft
 */
import * as share from "../share.js";
import { MEDIA_DENIED_MESSAGE, mediaAllowed } from "../age-gate.js";
import * as dmMsg from "../dm-messenger.js";
import { compressRasterFileToJpegDataUrl } from "../shared/raster-file-to-jpeg.js";
import { isDmThreadOnScreen } from "./dm-thread-view.js";

/** @typedef {{ replyTo: object|null, contextCard: object|null, mediaDataUrl: string }} DmDraft */

/** Rascunho vazio, o que toda conversa sem anexo devolve (congelado: ninguém o altera por engano). */
const EMPTY_DRAFT = Object.freeze({ replyTo: null, contextCard: null, mediaDataUrl: "" });

/** Rascunhos por conversa: endereço do par → resposta citada, cartão de contexto e foto (data URL) a anexar no próximo envio. @type {Map<string, DmDraft>} */
const drafts = new Map();

/**
 * Rascunho da conversa com esse par (vazio se a pessoa não anexou nada).
 *
 * @param {string} peerAddress Par da conversa.
 * @returns {DmDraft}
 */
export function getDmDraft(peerAddress) {
  return drafts.get(peerAddress) ?? EMPTY_DRAFT;
}

/**
 * Fotos anexadas que se perdem se o app recarregar, para o aviso de versão nova (`boot-sw.js`).
 *
 * @param {string} here Hash da conversa já contada na pergunta (vazio se nenhuma).
 * @returns {{what: string, href: string}|null} O que se perde e a conversa a que voltar, ou `null`.
 */
function findUnsentPhotos(here) {
  const hrefs = [...drafts].filter(([, d]) => d.mediaDataUrl).map(([peer]) => `#/dm/${encodeURIComponent(peer)}`).filter((href) => href !== here);
  if (!hrefs.length) return null;
  return { what: hrefs.length > 1 ? `as fotos que anexou em ${hrefs.length} conversas` : "a foto que anexou numa conversa", href: hrefs[0] };
}

/**
 * Muda partes do rascunho da conversa com esse par, sem tocar no das outras; um rascunho que ficou vazio sai do mapa.
 *
 * @param {string} peerAddress Par da conversa.
 * @param {Partial<DmDraft>} patch Partes novas.
 * @returns {void}
 */
export function setDmDraft(peerAddress, patch) {
  const next = { ...getDmDraft(peerAddress), ...patch };
  if (!next.replyTo && !next.contextCard && !next.mediaDataUrl) drafts.delete(peerAddress);
  else drafts.set(peerAddress, next);
  globalThis.voxUpdate?.keepsDraft?.("dm", findUnsentPhotos);
}

/**
 * Tira do rascunho da conversa o que acabou de ser enviado, e só isso: o que a pessoa montou depois (outra resposta, outro
 * cartão, outra foto) fica.
 *
 * @param {string} peerAddress Par da conversa que enviou.
 * @param {DmDraft} sent Rascunho que foi enviado.
 * @returns {void}
 */
export function clearSentDmDraft(peerAddress, sent) {
  const now = getDmDraft(peerAddress);
  setDmDraft(peerAddress, {
    replyTo: now.replyTo === sent.replyTo ? null : now.replyTo,
    contextCard: now.contextCard === sent.contextCard ? null : now.contextCard,
    mediaDataUrl: now.mediaDataUrl === sent.mediaDataUrl ? "" : now.mediaDataUrl,
  });
}

/**
 * Comprime a imagem da conversa para JPEG pequeno.
 *
 * @param {File} file Imagem escolhida.
 * @returns {Promise<string>}
 */
function compressDmImageFile(file) {
  return compressRasterFileToJpegDataUrl(file, { maxEdge: 380, quality: 0.56 });
}

/**
 * Mostra ou esconde a barra de um rascunho, só se a conversa dele é a que está na tela (a foto escolhida em A que termina
 * de comprimir com B aberta não acende a barra de B).
 *
 * @param {string} peerAddress Par do rascunho.
 * @param {string} barId Id da barra.
 * @param {boolean} hidden Se a barra fica escondida.
 * @returns {void}
 */
function showBarIfOnScreen(peerAddress, barId, hidden) {
  const bar = document.getElementById(barId);
  if (bar && isDmThreadOnScreen(peerAddress)) bar.hidden = hidden;
}

/**
 * Liga o campo de anexar imagem à conversa com esse par.
 *
 * @param {string} peerAddress Par da conversa.
 */
function bindDmMediaAttachmentEvents(peerAddress) {
  const fileInput = document.getElementById("dm-media-input");
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!mediaAllowed()) {
      fileInput.value = "";
      share.showToast(MEDIA_DENIED_MESSAGE, "error");
      return;
    }
    try {
      const mediaDataUrl = dmMsg.normalizeMediaDataUrl(await compressDmImageFile(file));
      if (!mediaDataUrl) throw new Error("Imagem excede o limite de 24 KB do envelope E2E.");
      setDmDraft(peerAddress, { mediaDataUrl });
      showBarIfOnScreen(peerAddress, "dm-media-draft-bar", false);
    } catch (err) {
      share.showToast(err.message || "Falha ao comprimir foto.", "error");
    }
  });
  document.getElementById("btn-cancel-dm-media")?.addEventListener("click", () => {
    setDmDraft(peerAddress, { mediaDataUrl: "" });
    showBarIfOnScreen(peerAddress, "dm-media-draft-bar", true);
  });
}

/**
 * Liga rascunho de resposta e cartões de contexto da conversa com esse par.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} peerAddress Par da conversa.
 */
export function bindDmThreadDraftAndCardActions(main, peerAddress) {
  main.querySelectorAll(".btn-dm-reply-msg").forEach((btn) => {
    btn.addEventListener("click", () => {
      const replyTo = { id: btn.dataset.msgId, author: btn.dataset.msgAuthor || "", snippet: btn.dataset.msgSnippet || "" };
      setDmDraft(peerAddress, { replyTo });
      syncDmDraftBars(peerAddress);
      document.getElementById("dm-message-input")?.focus();
    });
  });
  document.getElementById("btn-cancel-dm-reply")?.addEventListener("click", () => {
    setDmDraft(peerAddress, { replyTo: null });
    showBarIfOnScreen(peerAddress, "dm-reply-draft-bar", true);
  });
  document.getElementById("btn-clear-dm-context")?.addEventListener("click", () => {
    setDmDraft(peerAddress, { contextCard: null });
    document.getElementById("dm-context-draft-bar")?.remove();
  });
  bindDmMediaAttachmentEvents(peerAddress);
  syncDmDraftBars(peerAddress);
}

/**
 * Mostra na conversa montada as barras do rascunho DELA (resposta citada e foto) e esconde as que ela não tem: cada montagem
 * nasce com as barras escondidas, e o rascunho de outra conversa nunca aparece aqui. O cartão de contexto é desenhado pela
 * própria conversa a partir do rascunho.
 *
 * @param {string} peerAddress Par da conversa montada.
 * @returns {void}
 */
export function syncDmDraftBars(peerAddress) {
  const { replyTo, mediaDataUrl } = getDmDraft(peerAddress);
  const replyBar = document.getElementById("dm-reply-draft-bar");
  if (replyBar) replyBar.hidden = !replyTo;
  const replyText = document.getElementById("dm-reply-draft-text");
  if (replyText && replyTo) replyText.textContent = `${replyTo.author}: "${replyTo.snippet}"`;
  const mediaBar = document.getElementById("dm-media-draft-bar");
  if (mediaBar) mediaBar.hidden = !mediaDataUrl;
}

/**
 * Consome do hash o cartão de contexto da conversa e limpa a URL.
 *
 * @param {string} peerAddress Endereço do par.
 */
export function consumeHashContextForThread(peerAddress) {
  const fromHash = dmMsg.parseDmContextFromHash(location.hash);
  if (!fromHash) return;
  setDmDraft(peerAddress, { contextCard: fromHash });
  if (typeof history !== "undefined" && typeof history.replaceState === "function") {
    history.replaceState(null, "", `#/dm/${encodeURIComponent(peerAddress)}`);
  }
}
