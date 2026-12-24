/** @file Formatação de textos e URLs de intenção para disparo em redes. */

import {
  buildWhatsAppShareUrl,
  buildTwitterIntentUrl,
  buildBlueskyIntentUrl,
} from "./posse-dispatch.js";

/** Hashtag escrita pela pessoa; âncora de link (`…/a#parte`), entidade HTML e `#` seguido só de números ficam de fora. */
const TAG_RE = /(?<![&\w\u00C0-\u00FF])#(?!\d+(?![\w\u00C0-\u00FF]))[\w\u00C0-\u00FF]+/g;

/** Remove marcações HTML de forma iterativa sem regex multi-caractere.
 * @param {string} [text=""] Texto bruto.
 * @returns {string} Texto limpo em linha única.
 */
export function stripHtmlTags(text = "") {
  const src = String(text || "");
  let out = "";
  let inTag = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "<") inTag = true;
    else if (ch === ">") inTag = false;
    else if (!inTag) out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Corta o texto no limite. Hashtag partida pelo corte sai inteira, para não virar outra que a pessoa não escreveu.
 * @param {string} text Texto.
 * @param {number} max Limite em caracteres, já com as reticências.
 * @returns {string} Texto dentro do limite.
 */
function cutText(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3).replace(/#[\w\u00C0-\u00FF]*$/, "")}…`;
}

/**
 * Separa título, trecho entre aspas e hashtags do post, sem acrescentar palavra nenhuma.
 * @param {{title?: string, body?: string}} post Título e corpo como a pessoa escreveu.
 * @param {number} maxExcerpt Limite do trecho, em caracteres.
 * @returns {{title: string, quote: string, tags: string[]}} Partes do texto; as que faltam vêm vazias.
 */
function postParts({ title, body }, maxExcerpt) {
  const cleanTitle = String(title || "").trim();
  const cleanBody = stripHtmlTags(body);
  const quote = cleanBody && cleanBody !== cleanTitle ? `"${cutText(cleanBody, maxExcerpt)}"` : "";
  return { title: cleanTitle, quote, tags: Array.from(new Set(cleanBody.match(TAG_RE) || [])) };
}

/**
 * Junta o texto, o link e as hashtags que ainda não aparecem no texto, em blocos separados por linha vazia.
 * @param {string} lead Título e trecho.
 * @param {string} url Link do post, ou vazio.
 * @param {string[]} tags Hashtags da pessoa.
 * @param {number} [maxTags=Infinity] Máximo de hashtags no fim.
 * @returns {string} Texto final.
 */
function joinShareText(lead, url, tags, maxTags = Infinity) {
  const shown = new Set(lead.match(TAG_RE) || []);
  const missing = tags.filter((tag) => !shown.has(tag)).slice(0, maxTags);
  return [lead, url, missing.join(" ")].filter(Boolean).join("\n\n");
}

/** Monta o texto para compartilhar com o que a pessoa escreveu: título, trecho, link e as hashtags dela. O app não
 * acrescenta chamado, emoji nem hashtag.
 * @param {object} [options={}] Post e link.
 * @param {string} [options.title] Título.
 * @param {string} [options.body] Corpo (trecho de até 140 caracteres).
 * @param {string} [options.url] Link do post.
 * @returns {string} Texto pronto para enviar.
 */
export function buildExplodeText({ title = "", body = "", url = "" } = {}) {
  const parts = postParts({ title, body }, 140);
  return joinShareText([parts.title, parts.quote].filter(Boolean).join("\n\n"), url, parts.tags);
}

/** Monta URL de compartilhamento no Telegram.
 * @param {string} [text] Texto de entrada.
 * @param {string} [url] URL de destino.
 * @returns {string} URL t.me gerada.
 */
export function buildTelegramShareUrl(text, url) {
  const t = encodeURIComponent(String(text || ""));
  const u = encodeURIComponent(String(url || ""));
  return `https://t.me/share/url?url=${u}&text=${t}`;
}

/** Monta URL de intenção para o Threads.
 * @param {string} [text] Texto de entrada.
 * @param {string} [url] URL de destino.
 * @returns {string} URL threads.net gerada.
 */
export function buildThreadsIntentUrl(text, url) {
  const full = `${String(text || "")}\n${String(url || "")}`.trim();
  return `https://www.threads.net/intent/post?text=${encodeURIComponent(full)}`;
}

/** Monta URL de compartilhamento no Facebook.
 * @param {string} [url] URL de destino.
 * @param {string} [quote=""] Citação para o post.
 * @returns {string} URL facebook.com gerada.
 */
export function buildFacebookShareUrl(url, quote = "") {
  const u = encodeURIComponent(String(url || ""));
  const q = encodeURIComponent(String(quote || ""));
  return `https://www.facebook.com/sharer/sharer.php?u=${u}&quote=${q}`;
}

/** Monta o texto para o X (Twitter), só com as palavras da pessoa. O link vai à parte, no parâmetro `url` da intenção.
 * @param {object} [options={}] Post.
 * @param {string} [options.title] Título.
 * @param {string} [options.body] Corpo (trecho de até 80 caracteres).
 * @returns {string} Título e trecho em até 180 caracteres, mais até 2 hashtags da pessoa.
 */
export function buildTwitterExplodeText({ title = "", body = "" } = {}) {
  const parts = postParts({ title, body }, 80);
  const lead = cutText([parts.title, parts.quote].filter(Boolean).join(" — "), 180);
  return joinShareText(lead, "", parts.tags, 2);
}

/** Monta o texto para o Bluesky, só com as palavras da pessoa.
 * @param {object} [options={}] Post e link.
 * @param {string} [options.title] Título.
 * @param {string} [options.body] Corpo (trecho de até 100 caracteres).
 * @param {string} [options.url] Link do post.
 * @returns {string} Título, trecho, link e até 2 hashtags da pessoa; acima de 280 caracteres, sai o trecho.
 */
export function buildBlueskyExplodeText({ title = "", body = "", url = "" } = {}) {
  const parts = postParts({ title, body }, 100);
  const full = joinShareText([parts.title, parts.quote].filter(Boolean).join(" — "), url, parts.tags, 2);
  if (full.length <= 280) return full;
  return joinShareText(cutText(parts.title || parts.quote, 180), url, parts.tags, 2);
}

/** Resolve URL de intenção web conforme rede selecionada.
 * @param {string} action Identificador da ação/rede.
 * @param {string} text Texto de entrada.
 * @param {string} url URL canônica.
 * @param {object} [post] Post de origem.
 * @returns {string} URL de destino ou vazia.
 */
export function resolveIntentTargetUrl(action, text, url, post) {
  if (action === "whatsapp") return buildWhatsAppShareUrl(text);
  if (action === "twitter") {
    const twText = buildTwitterExplodeText({ title: post?.title, body: post?.body });
    return buildTwitterIntentUrl(twText, url);
  }
  if (action === "bluesky" || action === "bsky") {
    const bskyText = buildBlueskyExplodeText({ title: post?.title, body: post?.body, url });
    return buildBlueskyIntentUrl(bskyText);
  }
  if (action === "telegram") return buildTelegramShareUrl(text, url);
  if (action === "threads") return buildThreadsIntentUrl(text, url);
  if (action === "facebook") return buildFacebookShareUrl(url, text);
  return "";
}

/** Resolve URL de disparo em rajada com hash de auto-submit se suportado.
 * @param {string} action Identificador da ação.
 * @param {string} text Texto de entrada.
 * @param {string} url URL canônica.
 * @param {object} [post] Post de origem.
 * @returns {string} URL de destino com hash ou vazia.
 */
export function resolveBurstTargetUrl(action, text, url, post) {
  if (action === "instagram") return "https://www.instagram.com/#vox-explode=1";
  if (action === "tiktok") return "https://www.tiktok.com/upload#vox-explode=1";
  const base = resolveIntentTargetUrl(action, text, url, post);
  if (!base) return "";
  return base.includes("#") ? base : `${base}#vox-explode=1`;
}

const AUTO_SUBMIT_SELECTORS = [
  '[data-testid="tweetButton"]:not([aria-disabled="true"])',
  '[data-testid="composerPublishBtn"]:not([disabled])',
  'button[aria-label="Publish"]:not([disabled])',
  'button[aria-label="Publicar"]:not([disabled])',
  'div[role="dialog"] div[role="button"]:not([aria-disabled="true"])',
];

/** Tenta acionar clique automático do botão de envio de intenção quando disparado via Vox.
 * @param {object} [doc=globalThis.document] Documento da página.
 * @param {object} [loc=globalThis.location] Objeto de localização.
 * @returns {boolean} Se o clique automático foi disparado.
 */
export function tryAutoSubmitExplodeIntent(doc = globalThis.document, loc = globalThis.location) {
  if (!doc || !loc || !String(loc.hash || "").includes("vox-explode=1")) return false;
  for (const sel of AUTO_SUBMIT_SELECTORS) {
    const btn = doc.querySelector?.(sel);
    if (btn && typeof btn.click === "function") {
      btn.click();
      return true;
    }
  }
  return false;
}
