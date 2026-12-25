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
 * Faixa do tópico no ar com denúncia que não arquivou sozinha: motivo, por que ficou para decisão e botões. Nunca diz quem denunciou.
 *
 * @param {string} postId Publicação.
 * @param {string} communityId Comunidade.
 * @param {object[]} cases Casos manuais da publicação.
 * @returns {string}
 */
function renderManualCaseHtml(postId, communityId, cases) {
  const attrs = `data-id="${escapeHtml(postId)}" data-comm="${escapeHtml(communityId)}" data-requires-entry`;
  const why = [...new Set(cases.map((c) => describeSkip(c.why)).filter(Boolean))].join("; ");
  return `
    <div class="banner-info review-banner" role="status" style="margin:0 0 0.75rem;">
      <strong>Denúncia para você decidir.</strong> A publicação continua no ar${why ? `: ${escapeHtml(why)}` : ""}.
      ${renderCaseSummaryHtml(cases)}
      <div class="review-actions" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm btn-review-leave" ${attrs}>Deixar no ar</button>
        <button type="button" class="btn btn-outline btn-sm btn-review-keep" ${attrs}>Arquivar</button>
      </div>
    </div>`;
}

/** Quantas publicações denunciadas a página da comunidade mostra de uma vez. */
const MANUAL_SHOWN = 3;

/**
 * Publicações visíveis na lista: cada conta que denunciou garante no máximo um lugar, para uma sozinha não esconder as outras.
 * @param {{cases: object[]}[]} entries Todas, já em ordem.
 * @returns {object[]} Até três.
 */
function pickShown(entries) {
  const used = new Set();
  return entries.filter(({ cases }) => {
    const who = cases.find((c) => !used.has(c.reporter));
    if (!who || used.size >= MANUAL_SHOWN) return false;
    used.add(who.reporter);
    return true;
  });
}

/**
 * Lista curta das publicações com denúncia para decidir, na página da comunidade. A decisão é tomada dentro da publicação.
 * @param {string} communityId Comunidade.
 * @param {{postId: string, title: string, cases: object[]}[]} [entries=[]] Resultado de `loadManualCases`.
 * @returns {string} HTML ou `""` se não há nenhuma.
 */
export function renderManualCasesHtml(communityId, entries = []) {
  if (!entries.length) return "";
  const shown = pickShown(entries);
  const items = shown.map(({ postId, title, cases }) => {
    const href = `#/t/${encodeURIComponent(postId)}?c=${encodeURIComponent(communityId)}`;
    return `<li style="overflow-wrap:anywhere;"><a href="${escapeHtml(href)}">${escapeHtml(title.length > 80 ? `${title.slice(0, 79).trimEnd()}…` : title || "Ver publicação")}</a>${renderCaseSummaryHtml(cases)}</li>`;
  }).join("");
  const more = entries.length - shown.length;
  return `
    <div class="banner-info review-manual" role="status" style="margin:0 0 0.75rem;">
      <strong>Denúncias para você decidir</strong>
      <ul style="margin:0.5rem 0 0; padding-left:1.25rem;">${items}</ul>
      ${more > 0 ? `<p class="meta" style="margin:0.5rem 0 0;">e mais ${more}, que aparecem conforme você decide estas.</p>` : ""}
    </div>`;
}

/**
 * Faixa de decisão de um tópico no ar. Vazia se ele está oculto para os outros ou é da própria pessoa.
 *
 * @param {object|null} topic Tópico aberto.
 * @param {string} topicId Id do tópico.
 * @param {string} communityId Comunidade.
 * @returns {string}
 */
function renderLiveTopicCasesHtml(topic, topicId, communityId) {
  if (!topic || topic.hiddenForOthers || topic.isOwnLocalPost) return "";
  const cases = manualCasesForCommunity(communityId).filter((c) => c.postId === topicId);
  return cases.length ? renderManualCaseHtml(topicId, communityId, cases) : "";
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
  if (!topic?.inReview) return isMod ? renderLiveTopicCasesHtml(topic, topicId, communityId) : "";
  const deadline = topic.reviewSince ? ` Prazo de revisão: ${describeDeadline(topic.reviewSince, now)}.` : "";
  const who = isMod ? "Só o autor e a moderação a veem." : "Só você e a moderação a veem.";
  const modHtml = isMod ? renderModeratorReviewHtml(topicId, communityId, cases || openCasesForPost(communityId, topicId)) : "";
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
