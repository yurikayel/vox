/** @file Formatação de textos e URLs de intenção para disparo em redes. */

import {
  buildWhatsAppShareUrl,
  buildTwitterIntentUrl,
  buildBlueskyIntentUrl,
} from "./posse-dispatch.js";
import { withoutRepeatedTitle } from "./chat-bridge.js";
import { postTags } from "./hashtags.js";

/** Limite do texto levado ao Bluesky, em grafemas: a rede aceita 300, e a folga é da pessoa que edita antes de publicar. */
const BLUESKY_MAX = 280;
/** Limite da publicação direta no Bluesky, em grafemas: o da própria rede. */
const BLUESKY_POST_MAX = 300;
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

/** Marcação HTML inteira a partir de `lastIndex`; `<` sem o `>` dele é texto da pessoa. */
const MARKUP_RE = /<[a-z/!][^<>]*>/iy;

/** Remove marcações HTML inteiras, numa passada. `<3`, `5 > 4` e `a<b` são texto da pessoa e ficam.
 * @param {string} [text=""] Texto bruto.
 * @returns {string} Texto limpo em linha única.
 */
export function stripHtmlTags(text = "") {
  const src = String(text || "");
  let out = "";
  for (let i = 0; i < src.length; i++) {
    MARKUP_RE.lastIndex = i;
    const markup = src[i] === "<" ? MARKUP_RE.exec(src) : null;
    if (markup) i += markup[0].length - 1;
    else out += src[i];
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Fim do corte que não pode encostar nas reticências: links inteiros, com ou sem hashtag partida depois deles. */
const LOOSE_END_RE = /(?:(?:^|\s+)(?:https?:\/\/|www\.)\S+)+(?:\s+#[\w\u00C0-\u00FF]*)?\s*$/i;

/**
 * Recua o corte para antes do link em que ele cairia: link partido, ou colado nas reticências, abre outro endereço.
 * @param {string} text Texto inteiro.
 * @param {number} end Posição do corte.
 * @returns {number} Posição fora de link.
 */
function cutBeforeLink(text, end) {
  const hit = [...text.matchAll(/(?:https?:\/\/|www\.)\S+/gi)].find((m) => m.index < end && end <= m.index + m[0].length);
  return hit ? hit.index : end;
}

/**
 * Corta o texto no limite, sem partir grafema nem link.
 * @param {string} text Texto.
 * @param {number} max Limite, já com as reticências.
 * @param {(part: string) => number} [sizeOf] Quanto vale cada grafema; o padrão conta unidades UTF-16.
 * @returns {string} Texto dentro do limite; vazio se não sobrou nada antes do corte.
 */
function cutText(text, max, sizeOf = (part) => part.length) {
  const parts = graphemes(text);
  const sizes = parts.map(sizeOf);
  if (sizes.reduce((sum, size) => sum + size, 0) <= max) return text;
  let used = 0;
  const end = sizes.findIndex((size) => (used += size) > max - 3);
  const cut = text.slice(0, cutBeforeLink(text, parts.slice(0, end).join("").length));
  const kept = closeCut(cut.replace(LOOSE_END_RE, "")).replace(/\s*—(?: ")?…$/, "…");
  return kept === "…" ? "" : kept;
}

/**
 * Separa título, trecho entre aspas e hashtags do post, sem acrescentar palavra nenhuma.
 * @param {{title?: string, body?: string}} post Título e corpo como a pessoa escreveu.
 * @param {number} maxExcerpt Limite do trecho, em caracteres.
 * @returns {{title: string, quote: string, tags: string[]}} Partes do texto; as que faltam vêm vazias.
 */
function postParts(post, maxExcerpt) {
  const { title, body } = withoutRepeatedTitle(post);
  const excerpt = cutText(stripHtmlTags(body), maxExcerpt);
  return { title, quote: excerpt ? `"${excerpt}"` : "", tags: postTags(stripHtmlTags(post.body)) };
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

/**
 * Texto sem o endereço, para a rede que o recebe num campo próprio.
 * @param {string} text Texto de `buildExplodeText`.
 * @param {string} url Endereço do post.
 * @returns {string} Texto sem o bloco do endereço.
 */
export function textWithoutUrl(text, url) {
  return String(text || "").split("\n\n").filter((block) => block !== url).join("\n\n");
}

/** Monta URL de compartilhamento no Telegram, que recebe o endereço à parte.
 * @param {string} [text] Texto de entrada.
 * @param {string} [url] URL de destino.
 * @returns {string} URL t.me gerada.
 */
export function buildTelegramShareUrl(text, url) {
  const t = encodeURIComponent(textWithoutUrl(text, url));
  const u = encodeURIComponent(String(url || ""));
  return `https://t.me/share/url?url=${u}&text=${t}`;
}

/** Monta URL de intenção para o Threads.
 * @param {string} [text] Texto de entrada.
 * @param {string} [url] URL de destino.
 * @returns {string} URL threads.net gerada.
 */
export function buildThreadsIntentUrl(text, url) {
  const body = String(text || "");
  const full = url && body.split("\n\n").includes(url) ? body : `${body}\n${String(url || "")}`.trim();
  return `https://www.threads.net/intent/post?text=${encodeURIComponent(full)}`;
}

/** Monta URL de compartilhamento no Facebook.
 * @param {string} [url] URL de destino.
 * @param {string} [quote=""] Citação para o post.
 * @returns {string} URL facebook.com gerada.
 */
export function buildFacebookShareUrl(url, quote = "") {
  const u = encodeURIComponent(String(url || ""));
  const q = encodeURIComponent(textWithoutUrl(quote, url));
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
  const excerpt = cutText(quote.slice(1, -1), room - 2, () => 1);
  return excerpt && `"${excerpt}"`;
}

/**
 * Corta o texto da pessoa para caber com o endereço inteiro e as hashtags; se o endereço tomar o espaço, saem hashtags.
 * @param {{url: string, tags: string[], max: number, size: number}} limits Endereço, hashtags, limite e tamanho do texto, em grafemas.
 * @param {(room: number) => string} leadFor Texto cortado para o espaço dado.
 * @returns {string} Texto final.
 */
function fitAroundUrl({ url, tags, max, size }, leadFor) {
  const longest = [...tags].sort((a, b) => b.length - a.length);
  for (const maxTags of [2, 1, 0]) {
    const room = max - graphemeCount(joinShareText("-", url, longest, maxTags)) + 1;
    if (room >= Math.min(MIN_LEAD, size)) return joinShareText(leadFor(room), url, tags, maxTags);
  }
  return url;
}

/**
 * Texto da publicação direta no Bluesky: título, corpo, endereço inteiro e, se o corte as tirar do texto, até 2 hashtags.
 * @param {{title?: string, body?: string, canonicalUrl?: string}} [post={}] Post publicado.
 * @returns {string} Texto com até 300 grafemas.
 */
export function buildBlueskyPostText(post = {}) {
  const { title, body } = withoutRepeatedTitle(post);
  const url = String(post.canonicalUrl || "").trim();
  const text = [title, body].filter(Boolean).join("\n\n");
  const full = [text, url].filter(Boolean).join("\n\n");
  if (graphemeCount(full) <= BLUESKY_POST_MAX) return full;
  const limits = { url, tags: postTags(text), max: BLUESKY_POST_MAX, size: graphemeCount(text) };
  return fitAroundUrl(limits, (room) => cutText(text, room, () => 1));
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
  const limits = { url, tags: parts.tags, max: BLUESKY_MAX, size: graphemeCount(parts.title || parts.quote) };
  return fitAroundUrl(limits, (room) => blueskyLead(parts, room));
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
