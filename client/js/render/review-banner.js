/** @file PM-69 — "em revisão" e "arquivado" (publicação arquivada por denúncia, ADR-020 §2.1). */

import { escapeHtml } from "./util.js";
import { describeDeadline, describeSkip, manualCasesForCommunity, openCasesForPost } from "../report-review.js";
import { findReason } from "../report.js";

/**
 * Selo compacto "Em revisão" para listas de tópicos.
 * @returns {string}
 */
export function renderInReviewPillHtml() {
  return `<span class="badge-pill community-review-pill" title="Arquivada depois de uma denúncia: só o autor e a moderação veem até a revisão">⏳ Em revisão</span>`;
}

/**
 * Resumo dos casos de revisão abertos, vazio se não há. Quem denuncia conta uma vez por publicação.
 *
 * @param {object[]} cases
 * @returns {string}
 */
function renderCaseSummaryHtml(cases) {
  if (!cases.length) return "";
  const reasons = [...new Set(cases.map((c) => findReason(c.reason)?.label || c.reason))];
  const grave = cases.some((c) => c.grave);
  const graveHtml = grave
    ? `<p class="review-grave"><strong>Motivo grave.</strong> Não baixe, não guarde e não compartilhe o conteúdo. Se for crime, denuncie também às autoridades.</p>`
    : "";
  const people = new Set(cases.map((c, i) => c.reporter || i)).size;
  const count = people === 1 ? "1 denúncia" : `${people} denúncias`;
  return `<p class="review-reasons">${count}: ${escapeHtml(reasons.join("; "))}</p>${graveHtml}`;
}

/**
 * Faixa de revisão para moderadores com os casos do tópico.
 *
 * @param {string} topicId
 * @param {string} communityId
 * @param {object[]} cases
 * @returns {string}
 */
function renderModeratorReviewHtml(topicId, communityId, cases) {
  const attrs = `data-id="${escapeHtml(topicId)}" data-comm="${escapeHtml(communityId)}" data-requires-entry`;
  return `${renderCaseSummaryHtml(cases)}
    <div class="review-actions" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
      <button type="button" class="btn btn-primary btn-sm btn-review-restore" ${attrs}>Volta para todos</button>
      <button type="button" class="btn btn-outline btn-sm btn-review-keep" ${attrs}>Mantém arquivado</button>
    </div>`;
}

/**
 * Denúncia que não arquivou sozinha: motivo, por que ficou para decisão e botões. Nunca diz quem denunciou.
 *
 * @param {string} postId Publicação.
 * @param {string} communityId Comunidade.
 * @param {object[]} cases Casos manuais da publicação.
 * @param {string} [link=""] HTML do link para a publicação, quando a faixa está fora dela.
 * @returns {string}
 */
function renderManualCaseHtml(postId, communityId, cases, link = "") {
  const attrs = `data-id="${escapeHtml(postId)}" data-comm="${escapeHtml(communityId)}" data-requires-entry`;
  const why = [...new Set(cases.map((c) => describeSkip(c.why)).filter(Boolean))].join("; ");
  return `
    <div class="banner-info review-banner" role="status" style="margin:0 0 0.75rem;">
      <strong>Denúncia para você decidir.</strong> A publicação continua no ar${why ? `: ${escapeHtml(why)}` : ""}.
      ${renderCaseSummaryHtml(cases)}
      <div class="review-actions" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        ${link}
        <button type="button" class="btn btn-outline btn-sm btn-review-leave" ${attrs}>Deixar no ar</button>
        ${link ? "" : `<button type="button" class="btn btn-outline btn-sm btn-review-keep" ${attrs}>Arquivar</button>`}
      </div>
    </div>`;
}

/**
 * Denúncias da comunidade que esperam decisão de quem modera, uma faixa por publicação, com link para ela.
 * @param {string} communityId Comunidade.
 * @returns {string} HTML ou `""` se não há nenhuma.
 */
export function renderManualCasesHtml(communityId) {
  const byPost = new Map();
  for (const c of manualCasesForCommunity(communityId)) byPost.set(c.postId, [...(byPost.get(c.postId) || []), c]);
  return [...byPost].map(([postId, cases]) => {
    const href = `#/t/${encodeURIComponent(postId)}?c=${encodeURIComponent(communityId)}`;
    return renderManualCaseHtml(postId, communityId, cases, `<a class="btn btn-primary btn-sm" href="${escapeHtml(href)}">Ver publicação</a>`);
  }).join("");
}

/**
 * Faixa no topo do tópico arquivado por denúncia, ou com denúncia que espera decisão manual; moderador vê ações e motivos.
 * @param {object} topic Tópico com `inReview` e `reviewSince`.
 * @param {object} [options={}]
 * @param {boolean} [options.isMod=false]
 * @param {string} [options.topicId=""]
 * @param {string} [options.communityId=""]
 * @param {number} [options.now=Date.now()]
 * @param {Array<object>|null} [options.cases=null] Denúncias locais (senão abre do índice).
 * @returns {string} HTML ou `""` se não há o que revisar.
 */
export function renderReviewBannerHtml(topic, { isMod = false, topicId = "", communityId = "", now = Date.now(), cases = null } = {}) {
  if (!topic?.inReview) {
    const manual = isMod ? manualCasesForCommunity(communityId).filter((c) => c.postId === topicId) : [];
    return manual.length ? renderManualCaseHtml(topicId, communityId, manual) : "";
  }
  const deadline = topic.reviewSince ? ` Prazo de revisão: ${describeDeadline(topic.reviewSince, now)}.` : "";
  const who = isMod ? "Só o autor e a moderação a veem." : "Só você e a moderação a veem.";
  const modHtml = isMod ? renderModeratorReviewHtml(topicId, communityId, cases || openCasesForPost(topicId)) : "";
  return `
    <div class="banner-info review-banner" role="status" style="margin:0 0 0.75rem;">
      <strong>⏳ Em revisão.</strong> Esta publicação foi arquivada depois de uma denúncia. ${who}${deadline}
      ${modHtml}
    </div>`;
}

/**
 * Card quando a publicação foi arquivada definitivamente pela moderação.
 * @returns {string}
 */
export function renderArchivedTopicShellHtml() {
  return `
    <div class="card empty review-archived" role="status">
      <h2 style="margin-top:0;">Publicação arquivada</h2>
      <p class="desc">A moderação desta comunidade arquivou esta publicação. Ela não aparece e não circula pela rede.</p>
    </div>`;
}
