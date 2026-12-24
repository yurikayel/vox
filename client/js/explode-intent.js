/** @file Formatação de textos e URLs de intenção para disparo em redes. */

import {
  buildWhatsAppShareUrl,
  buildTwitterIntentUrl,
  buildBlueskyIntentUrl,
} from "./posse-dispatch.js";
import { postTags } from "./hashtags.js";

/** Limite do texto levado ao Bluesky, em grafemas: a rede aceita 300, e a folga é da pessoa que edita antes de publicar. */
const BLUESKY_MAX = 280;
/** Espaço mínimo do texto da pessoa: abaixo disso, sai uma hashtag do fim. */
const MIN_LEAD = 40;

const segmenter = globalThis.Intl?.Segmenter ? new Intl.Segmenter("pt-BR", { granularity: "grapheme" }) : null;

/**
 * Separa o texto em grafemas (o que a pessoa vê como um caractere; emoji composto é um só).
 * @param {string} text Texto.
 * @returns {string[]} Grafemas; sem suporte no navegador, pontos de código.
 */
export function graphemes(text) {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text);
}

/**
 * Fecha um texto cortado com reticências, sem espaço antes. Hashtag partida pelo corte sai inteira, para não virar
 * outra que a pessoa não escreveu.
 * @param {string} text Texto já cortado.
 * @returns {string} Texto com reticências.
 */
export function closeCut(text) {
  return `${text.replace(/#[\w\u00C0-\u00FF]*$/, "").replace(/[\s…]+$/, "")}…`;
}

/** Remove marcações HTML de forma iterativa sem regex multi-caractere. `<3` e `5 > 4` são texto da pessoa e ficam.
 * @param {string} [text=""] Texto bruto.
 * @returns {string} Texto limpo em linha única.
 */
export function stripHtmlTags(text = "") {
  const src = String(text || "");
  let out = "";
  let inTag = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "<" && /[a-z/!]/i.test(src[i + 1] || "")) inTag = true;
    else if (ch === ">" && inTag) inTag = false;
    else if (!inTag) out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Corta o texto no limite, sem partir grafema.
 * @param {string} text Texto.
 * @param {number} max Limite, já com as reticências.
 * @param {(part: string) => number} [sizeOf] Quanto vale cada grafema; o padrão conta unidades UTF-16.
 * @returns {string} Texto dentro do limite.
 */
function cutText(text, max, sizeOf = (part) => part.length) {
  const parts = graphemes(text);
  const sizes = parts.map(sizeOf);
  if (sizes.reduce((sum, size) => sum + size, 0) <= max) return text;
  let used = 0;
  const end = sizes.findIndex((size) => (used += size) > max - 3);
  return closeCut(parts.slice(0, end).join(""));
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
  return { title: cleanTitle, quote, tags: postTags(cleanBody) };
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
  const shown = new Set(postTags(lead));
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

/**
 * Tamanho do texto como o Bluesky conta: em grafemas.
 * @param {string} text Texto.
 * @returns {number} Quantidade de grafemas.
 */
const graphemeCount = (text) => graphemes(text).length;

/**
 * Começo do texto da pessoa que cabe no espaço: o título ou, sem ele, o trecho com as aspas fechadas.
 * @param {{title: string, quote: string}} parts Partes do post.
 * @param {number} room Espaço em grafemas.
 * @returns {string} Texto cortado.
 */
function blueskyLead({ title, quote }, room) {
  if (title || !quote) return cutText(title, room, () => 1);
  return `"${cutText(quote.slice(1, -1), room - 2, () => 1)}"`;
}

/** Monta o texto para o Bluesky, só com as palavras da pessoa. O endereço nunca é cortado: o texto e as hashtags ficam
 * com o espaço que sobra dele.
 * @param {object} [options={}] Post e link.
 * @param {string} [options.title] Título.
 * @param {string} [options.body] Corpo (trecho de até 100 caracteres).
 * @param {string} [options.url] Link do post.
 * @returns {string} Título, trecho, link e até 2 hashtags da pessoa; acima de 280 grafemas, sai o trecho,
 *   depois o fim do título e, se o endereço for muito longo, as hashtags.
 */
export function buildBlueskyExplodeText({ title = "", body = "", url = "" } = {}) {
  const parts = postParts({ title, body }, 100);
  const full = joinShareText([parts.title, parts.quote].filter(Boolean).join(" — "), url, parts.tags, 2);
  if (graphemeCount(full) <= BLUESKY_MAX) return full;
  const longest = [...parts.tags].sort((a, b) => b.length - a.length);
  const wanted = Math.min(MIN_LEAD, graphemeCount(parts.title || parts.quote));
  for (const maxTags of [2, 1, 0]) {
    const room = BLUESKY_MAX - graphemeCount(joinShareText("-", url, longest, maxTags)) + 1;
    if (room >= wanted) return joinShareText(blueskyLead(parts, room), url, parts.tags, maxTags);
  }
  return url;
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
