/**
 * @file Citação de republicação (sem impulsionar o original).
 *
 * Só aparece quando o post referencia um `originalId` via repost-draft.
 */

import { escapeHtml, resolvePostAuthorLabels } from "./util.js";
import { renderCiteHeader } from "./feed-post-media.js";
import { getOriginalId } from "../repost-draft.js";

/** Começo automático do corpo de uma republicação (`buildRepostDraft`). */
const AUTO_LEAD = /^Republicação de [^\n]*\n#\/t\/\S+\s*/;

/**
 * Texto que a própria pessoa escreveu numa republicação, sem o começo automático nem o trecho citado (a citação já os mostra).
 * @param {object} post Post republicado.
 * @returns {{title: string, body: string}} Os dois vazios se ela não escreveu nada.
 */
export function ownRepostText(post) {
  const rest = String(post.body || "").replace(AUTO_LEAD, "").trim();
  const excerpt = String(post.excerpt || "").trim();
  const own = excerpt && rest.startsWith(excerpt) ? rest.slice(excerpt.length).trim() : rest;
  const title = String(post.title || "");
  return { title: /^Republicação( de |$)/.test(title) ? "" : title, body: own };
}

/**
 * Bloco `<blockquote>` ligando à publicação original com trecho ou ID.
 * @param {object} post Post republicado (excerpt, originalAuthor, id).
 * @returns {string} HTML da citação ou `""` se não for republicação.
 */
export function renderRepostCiteHtml(post) {
  const originalId = getOriginalId(post);
  if (!originalId) return "";
  const author = String(post.originalAuthor || "");
  const labels = author.startsWith("vx_") ? resolvePostAuthorLabels(author) : { authorDisplay: author || "Publicação original" };
  return `<blockquote class="repost-cite">
    ${renderCiteHeader(author, labels, "Republicação · sem impulsionar")}
    <a class="repost-cite-link" href="#/t/${encodeURIComponent(originalId)}">${escapeHtml(post.excerpt || originalId)}</a>
  </blockquote>`;
}
