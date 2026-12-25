/**
 * @file Página de tópico único: hero de mídia, corpo, respostas e moderação.
 *
 * Reutiliza cartões de feed e selos de revisão/arquivo; roteamento fica no controller da rota `#/t/…`.
 *
 * @module render/topic
 */
import * as mock from "../mock.js";
import * as social from "../social.js";
import { isAllowed } from "../age-gate.js";
import * as hashtags from "../hashtags.js";
import * as postOwnership from "../post-ownership.js";
import * as gossipRetract from "../gossip-retract-ui.js";
import {
  escapeHtml,
  normalizePostAspect,
  resolvePostAuthorLabels,
  renderPostAuthorMetaLines,
  renderAvatarHtml,
  formatTimeAgo,
  renderReportMenuItem,
  renderAgoraBreadcrumbHtml,
} from "./util.js";
import { renderPostOwnerMenu, renderQuarantineAction, quarantineShareAttrs } from "./feed.js";
import { commentsPanelId, renderCommentComposer, renderCommentReplyBtn, renderCommentTime } from "./feed-comments.js";
import { renderPhotoTagLayerHtml } from "./photo-tag-pins.js";
import { renderRepostCiteHtml } from "./repost-cite.js";
import { renderRepostBtn } from "./repost-btn.js";
import * as mod from "../moderation.js";
import { renderPostBodyMarkdown } from "./markdown-body.js";
import { renderNotaryBadgeHtml } from "../perma-notary.js";
import { flattenReplyThread } from "../reply-thread.js";
import { renderReviewBannerHtml, renderArchivedTopicShellHtml } from "./review-banner.js";
import { renderChannelHiddenTopicShellHtml } from "./channel-bar.js";

/**
 * Rótulo acessível do botão de compartilhar conforme o post pode ser ecoado.
 *
 * @param {string} topicId
 * @returns {string}
 */
function shareTopicAria(topicId) {
  if (mod.canEchoPost(topicId)) return "Compartilhar post";
  return `Compartilhar desativado. ${mod.QUARANTINE_HINT}`;
}

/**
 * Corpo do tópico na página de detalhe (título + markdown + selo notário).
 * @param {string} topicId ID do tópico (para contexto futuro).
 * @param {string} title Título bruto.
 * @param {string} bodyText Corpo em markdown.
 * @param {object|null} [notaryRecord=null] Registro ANS-104 para badge.
 * @returns {string}
 */
export function renderTopicDetailText(topicId, title, bodyText, notaryRecord = null) {
  const disp = postOwnership.formatPostDisplay({ title, body: bodyText });
  if (disp.mode === "empty") return "";
  const plain = disp.mode === "caption" && (disp.text.length > 120 || disp.text.includes("\n")); // um parágrafo só: sem <h1> gigante
  const heading = plain ? "" : disp.title || disp.text;
  const titleHtml = heading ? `<h1 class="topic-detail-title">${escapeHtml(heading)}</h1>` : '<h1 class="sr-only">Publicação</h1>';
  const fullText = plain ? disp.text : disp.body;
  const notaryHtml = notaryRecord ? renderNotaryBadgeHtml(notaryRecord) : "";
  return `<div class="post-body post-body-md post-topic-detail">${titleHtml}${fullText ? renderPostBodyMarkdown(fullText) : ""}${notaryHtml}</div>`;
}

/**
 * Player de vídeo do tópico.
 *
 * @param {string} v
 * @returns {string}
 */
function renderTopicVideoHtml(v) {
  return `<div class="post-media-container post-media-hero post-media-video-container" style="background:#000; border-radius:var(--radius-sm); overflow:hidden; margin-bottom:12px;"><video class="post-media-video" src="${escapeHtml(v)}" controls playsinline style="width:100%; max-height:480px; display:block;"></video></div>`;
}

/**
 * Cartão de áudio do tópico.
 *
 * @param {string} a
 * @returns {string}
 */
function renderTopicAudioHtml(a) {
  return `<div class="post-media-audio-card" style="margin:10px 0 14px; padding:12px 14px; background:var(--surface-soft); border-radius:var(--radius-sm); border:1px solid var(--border);"><div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;"><span style="font-size:1.1rem;">🎙️</span><strong style="font-size:0.85rem;">Recado de Voz</strong> <span class="badge-pill" style="font-size:0.7rem; padding:2px 6px;">Lo-Fi 48k</span></div><audio class="post-media-audio" src="${escapeHtml(a)}" controls style="width:100%;"></audio></div>`;
}

/**
 * Imagem do tópico com texto alternativo.
 *
 * @param {string} img
 * @param {object} topic
 * @param {object} topicData
 * @returns {string}
 */
function renderTopicImageHtml(img, topic, topicData) {
  const imgAlt = topic?.imageAlt || topicData?.imageAlt || topic?.title || "Foto da publicação";
  const aspect = normalizePostAspect(topic?.aspectRatio);
  const aspectClass = `post-aspect-${aspect.replace(":", "-")}`;
  const pinsHtml = renderPhotoTagLayerHtml(topic || topicData || {}, { isOwn: Boolean(topic?.isOwnLocalPost) });
  return `<div class="post-media-container post-media-hero ${aspectClass}" data-aspect="${escapeHtml(aspect)}"><button type="button" class="post-media-lightbox-trigger" aria-label="Ver imagem em tela cheia" data-media-src="${escapeHtml(img)}" data-media-alt="${escapeHtml(imgAlt)}"><img class="post-media post-media-hero-img" src="${escapeHtml(img)}" alt="${escapeHtml(imgAlt)}" /></button>${pinsHtml}</div>`;
}

/**
 * Mídia em destaque do tópico (vídeo, áudio ou imagem).
 *
 * @param {object} topic
 * @param {object} topicData
 * @returns {string}
 */
function renderTopicMediaHero(topic, topicData) {
  const v = topic?.video || topicData?.video;
  if (v) return renderTopicVideoVideo(v);
  const a = topic?.audio || topicData?.audio;
  if (a) return renderTopicAudioHtml(a);
  const img = topic?.image || topicData?.image;
  if (img) return renderTopicImageHtml(img, topic, topicData);
  return "";
}

/**
 * Alias de `renderTopicVideoHtml`.
 *
 * @param {string} v
 * @returns {string}
 */
function renderTopicVideoVideo(v) {
  return renderTopicVideoHtml(v);
}

/**
 * Botão de Pix (zap) do tópico quando o autor tem chave.
 *
 * @param {string} topicId
 * @param {object} topic
 * @param {string} author
 * @param {string} authorDisplay
 * @returns {string}
 */
function renderTopicZapButton(topicId, topic, author, authorDisplay) {
  const pix = topic?.contactPix || (author ? mock.getAuthorPixKey(author) : "") || "";
  if (pix) {
    return `<button class="action-btn btn-zap-post" data-id="${escapeHtml(topicId)}" data-author="${escapeHtml(author)}" data-author-name="${escapeHtml(authorDisplay)}" data-pix="${escapeHtml(pix)}" data-title="${escapeHtml(topic?.title || "")}" role="menuitem" aria-label="Apoiar com Pix Zap" title="Apoiar com Pix Zap">
      <svg class="action-icon icon-zap" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
      <span class="action-label zap-label" style="font-size:0.75rem; font-weight:600; margin-left:2px;">Apoiar</span>
    </button>`;
  }
  return `<button class="action-btn btn-zap-post disabled" disabled role="menuitem" aria-label="Autor sem Pix informado" title="Autor sem chave Pix informada" style="opacity:0.35; cursor:not-allowed;">
    <svg class="action-icon icon-zap" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
  </button>`;
}

/**
 * Botão de curtir com a contagem.
 *
 * @param {string} topicId
 * @param {object} topic
 * @returns {string}
 */
function renderTopicLikeButton(topicId, topic) {
  const baseLikes = Number(topic?.likesCount) || 0;
  const liked = social.isLiked(topicId);
  const curLikes = isAllowed("likeCounts") ? social.getLikesCount(topicId, baseLikes) : 0;
  return `<button class="action-btn btn-like ${liked ? "active" : ""}" data-id="${escapeHtml(topicId)}" data-count="${baseLikes}" aria-label="Curtir post" aria-pressed="${liked}">
    <svg class="action-icon icon-heart" width="18" height="18" viewBox="0 0 24 24" fill="${liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
    <span class="action-count count-likes">${curLikes > 0 ? curLikes : ""}</span>
  </button>`;
}

/**
 * Botão de favoritar com a contagem.
 *
 * @param {string} topicId
 * @param {object} topic
 * @returns {string}
 */
function renderTopicStarButton(topicId, topic) {
  const baseStars = Number(topic?.starsCount) || 0;
  const starred = social.isStarred(topicId);
  const curStars = social.getStarsCount(topicId, baseStars);
  return `<button class="action-btn btn-star ${starred ? "active" : ""}" data-id="${escapeHtml(topicId)}" data-count="${baseStars}" role="menuitemcheckbox" aria-checked="${starred}" aria-label="Dar estrela ao post">
    <svg class="action-icon icon-star" width="18" height="18" viewBox="0 0 24 24" fill="${starred ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
    <span class="action-count count-stars">${curStars > 0 ? curStars : ""}</span>
  </button>`;
}

/**
 * Ações de curtir, favoritar e reagir.
 *
 * @param {string} topicId
 * @param {object} topic
 * @param {string} author
 * @returns {string}
 */
function renderTopicFeedbackActions(topicId, topic, author) {
  const likeBtn = renderTopicLikeButton(topicId, topic);
  const locked = topic?.isLocked ? ' disabled title="Discussão encerrada"' : "";
  const commentBtn = `<button type="button" class="action-btn btn-comment" data-id="${escapeHtml(topicId)}" data-comm="${escapeHtml(topic?.communityId || "")}" aria-label="Comentar"${locked}>
    <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
  </button>`;
  const repostBtn = renderRepostBtn({ ...(topic || {}), id: topicId, title: topic?.title || "", author }, { size: 18 });
  return `${likeBtn}${commentBtn}${repostBtn}`;
}

/**
 * Ações de moderação do tópico, vazias para quem não modera.
 *
 * @param {boolean} isMod
 * @param {string} topicId
 * @param {object} topic
 * @returns {string}
 */
function renderTopicModActions(isMod, topicId, topic) {
  if (!isMod) return "";
  const isPinned = Boolean(topic?.isPinned);
  const pinAction = isPinned ? "unpin" : "pin";
  const pinText = isPinned ? "Desafixar tópico" : "Fixar no topo";
  const pinBtn = `<button type="button" class="action-btn btn-mod-action" data-action="${pinAction}" data-id="${escapeHtml(topicId)}" role="menuitem" aria-label="${pinText}">
    <span aria-hidden="true">📌</span>
    <span class="toolbar-overflow-label">${pinText}</span>
  </button>`;

  const isLocked = Boolean(topic?.isLocked);
  const lockAction = isLocked ? "unlock" : "lock";
  const lockText = isLocked ? "Reabrir debate" : "Trancar debate";
  const lockBtn = `<button type="button" class="action-btn btn-mod-action" data-action="${lockAction}" data-id="${escapeHtml(topicId)}" role="menuitem" aria-label="${lockText}">
    <span aria-hidden="true">🔒</span>
    <span class="toolbar-overflow-label">${lockText}</span>
  </button>`;

  const hideBtn = `<button type="button" class="action-btn btn-mod-hide" data-id="${escapeHtml(topicId)}" data-type="topic" role="menuitem" aria-label="Ocultar da rede">
    <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
    <span class="toolbar-overflow-label">Ocultar da rede</span>
  </button>`;

  return `${pinBtn}${lockBtn}${hideBtn}`;
}

/**
 * Menu de ações extras do tópico.
 *
 * @param {object} options
 * @returns {string}
 */
function renderTopicOverflowMenu({ topicId, topic, author, authorDisplay, authorHandle, bodyText, isMod }) {
  const zapBtn = renderTopicZapButton(topicId, topic, author, authorDisplay);
  const starBtn = renderTopicStarButton(topicId, topic);
  const copyMdBtn = `<button type="button" class="action-btn btn-copy-md" data-id="${escapeHtml(topicId)}" data-title="${escapeHtml(topic?.title || "")}" data-body="${escapeHtml(bodyText)}" data-author="${escapeHtml(authorDisplay)}" data-handle="${escapeHtml(authorHandle)}" role="menuitem" aria-label="Copiar post como Markdown">
    <svg class="action-icon icon-copy" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
    <span class="toolbar-overflow-label">Copiar .md</span>
  </button>`;
  const quarAction = renderQuarantineAction(topicId, { asMenuItem: true });
  const modBtns = renderTopicModActions(isMod, topicId, topic);

  return `<details class="toolbar-overflow">
    <summary class="action-btn btn-toolbar-more" aria-label="Mais opções do post"><span aria-hidden="true">⋯</span></summary>
    <div class="toolbar-overflow-menu" role="menu">
      ${zapBtn}
      ${starBtn}
      ${copyMdBtn}
      ${quarAction}
      ${renderReportMenuItem(topicId, author, topic?.communityId || "")}
      ${modBtns}
    </div>
  </details>`;
}

/**
 * Ações de distribuir (salvar, compartilhar, ecoar).
 *
 * @param {string} topicId
 * @param {object} topic
 * @param {string} authorDisplay
 * @param {string} commId
 * @returns {string}
 */
function renderTopicDistributeActions(topicId, topic, authorDisplay, commId) {
  const saved = social.isSaved(topicId);
  const baseExpl = Number(topic?.explodesCount) || 0;
  const curExpl = social.getExplodesCount(topicId, baseExpl);
  const expl = social.isExploded(topicId);
  const countSpan = curExpl > 0
    ? `<span class="action-count count-explodes" title="${curExpl} disparos" aria-label="${curExpl} disparos"><span class="sr-only">${curExpl} disparos</span><span aria-hidden="true">${curExpl}</span></span>`
    : `<span class="action-count count-explodes"></span>`;

  const shareBtn = `<button id="btn-share-topic" class="action-btn btn-share btn-share-post ${expl ? "exploded" : ""}" data-id="${escapeHtml(topicId)}" data-count="${baseExpl}" data-title="${escapeHtml(topic?.title || "")}" data-author="${escapeHtml(authorDisplay || "")}" data-body="${escapeHtml(hashtags.shareBody(topic?.body))}" data-comm="${escapeHtml(commId || "")}" aria-label="${escapeHtml(shareTopicAria(topicId))}" title="Compartilhar"${quarantineShareAttrs(topicId)}>
    <svg class="action-icon icon-share" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>${countSpan}
  </button>`;
  const saveBtn = `<button class="action-btn btn-save ${saved ? "active" : ""}" data-id="${escapeHtml(topicId)}" aria-label="Salvar post" aria-pressed="${saved}">
    <svg class="action-icon icon-bookmark" width="18" height="18" viewBox="0 0 24 24" fill="${saved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
  </button>`;

  return `${shareBtn}${saveBtn}`;
}

/**
 * Barra de ações do tópico.
 *
 * @param {object} options
 * @returns {string}
 */
function renderTopicToolbar({ topicId, topic, author, authorDisplay, authorHandle, bodyText, commId, isMod }) {
  const fb = renderTopicFeedbackActions(topicId, topic, author);
  const dist = renderTopicDistributeActions(topicId, topic, authorDisplay, commId);
  const overflow = renderTopicOverflowMenu({ topicId, topic, author, authorDisplay, authorHandle, bodyText, isMod });

  return `<div class="post-actions insta-actions post-toolbar" style="margin-top:12px; padding-top:8px;">
    <div class="toolbar-primary">${fb}${dist}</div>
    <div class="toolbar-secondary">${overflow}</div>
  </div>`;
}

/**
 * Cabeçalho do tópico com autor, selos e hora.
 *
 * @param {string} author
 * @param {object} labels
 * @param {object} topic
 * @param {number} topicTs
 * @returns {string}
 */
function renderTopicHeader(author, labels, topic, topicTs) {
  const { authorDisplay } = labels;
  const originBadge = topic?.isLocalP2p
    ? `<span class="badge-pill p2p-pill">Entre aparelhos</span>`
    : `<span class="badge-pill permanent-pill" title="Leitura por espelho ou gateway — não implica gravação automática no Arweave">Via gateway</span>`;
  const timeLabel = formatTimeAgo(topicTs);
  const metaLines = renderPostAuthorMetaLines(author, labels, timeLabel, { ts: topicTs });
  const ownerMenu = renderPostOwnerMenu(topic);

  return `
    <div class="post-header post-header-inline">
      <div class="post-header-user">
        <a class="avatar-link" href="#/u/${encodeURIComponent(author)}">${renderAvatarHtml(author, authorDisplay, "", topic?.authorAvatar)}</a>
        ${metaLines}
      </div>
      <div class="post-header-aside">
        <div class="post-header-tags">${originBadge}</div>
        ${ownerMenu}
      </div>
    </div>`;
}

/**
 * Linha de uma resposta, com recuo pela profundidade. Dado de fora que não serve devolve vazio: a lista segue sem ela.
 *
 * @param {object} r
 * @param {boolean} isMod
 * @param {object} [options={}]
 * @returns {string}
 */
function renderTopicReplyRow(r, isMod, options = {}) {
  try {
    return topicReplyRowHtml(r, isMod, options);
  } catch {
    return "";
  }
}

/**
 * HTML da linha de uma resposta.
 *
 * @param {object} r
 * @param {boolean} isMod
 * @param {object} options
 * @returns {string}
 */
function topicReplyRowHtml(r, isMod, { depth = 0, topicId = "", isLocked = false }) {
  const text = (v) => (typeof v === "string" ? v : "");
  const rAuthor = text(r.author) || text(r.owner);
  const { authorDisplay: name } = resolvePostAuthorLabels(rAuthor, { authorDisplay: text(r.authorDisplay), isOwnLocalPost: r.isOwnLocalPost });
  const time = renderCommentTime(r.ts);
  const rBadge = r.isLocalP2p
    ? `<span class="badge-pill p2p-pill">Entre aparelhos</span>`
    : `<span class="badge-pill permanent-pill" title="Leitura por espelho ou gateway — não implica gravação automática no Arweave">Via gateway</span>`;
  const modBtn = isMod ? `<button class="btn btn-sm btn-danger btn-mod-hide" data-id="${escapeHtml(r.id)}" data-type="reply" aria-label="Ocultar resposta da rede" title="Ocultar resposta da rede"><span aria-hidden="true">🛡️</span></button>` : "";
  const replyBtn = topicId && !isLocked ? renderCommentReplyBtn(r.id, name, "btn-reply-to-reply") : "";
  // Até 4 níveis de recuo, cada um com a sua linha-guia (tela 6 do guia de design); daí para baixo fica no 4º.
  const level = Math.min(depth, 4);

  return `
    <div class="reply-item reply" id="reply-${escapeHtml(r.id)}" data-depth="${depth}" style="--reply-depth:${level};">
      <a class="avatar-link" href="#/u/${encodeURIComponent(rAuthor)}">${renderAvatarHtml(rAuthor, name, "", text(r.authorAvatar))}</a>
      <div class="post-content">
        <div class="reply-header" style="display:flex; justify-content:space-between; align-items:center;">
          <div class="post-comment-meta">
            <a class="post-author" href="#/u/${encodeURIComponent(rAuthor)}">${escapeHtml(name)}</a>
            ${time ? `<span class="post-comment-sep" aria-hidden="true">·</span>${time}` : ""}
            ${rBadge}
          </div>
          ${modBtn}
        </div>
        <p class="reply-body">${hashtags.linkifyHashtags(escapeHtml(text(r.body) || "(carregando conteúdo...)"))}</p>
        ${replyBtn}
      </div>
    </div>`;
}

/**
 * Põe a resposta publicada na tela do tópico, logo abaixo do fio de quem foi respondido, e acerta a contagem.
 *
 * @param {HTMLElement} root Bloco `.topic-comments`.
 * @param {object} reply Resposta publicada.
 * @returns {void}
 */
export function insertTopicReply(root, reply) {
  const rows = [...root.querySelectorAll(".reply-item")];
  if (rows.some((r) => r.id === `reply-${reply.id}`)) return;
  let at = reply.parentId ? rows.findIndex((r) => r.id === `reply-${reply.parentId}`) : -1;
  const parentDepth = at < 0 ? -1 : Number(rows[at].dataset.depth);
  const html = renderTopicReplyRow({ ...reply, isLocalP2p: true }, false, { depth: Math.min(parentDepth + 1, 4), topicId: reply.replyTo });
  if (at < 0) {
    const empty = root.querySelector(".empty");
    if (empty) empty.outerHTML = `<div class="thread-replies"></div>`;
    root.querySelector(".thread-replies")?.insertAdjacentHTML("beforeend", html);
  } else {
    while (rows[at + 1] && Number(rows[at + 1].dataset.depth) > parentDepth) at += 1;
    rows[at].insertAdjacentHTML("afterend", html);
  }
  const title = root.querySelector(".agora-thread-divider");
  if (title) title.textContent = `Respostas (${rows.length + 1})`;
}

/**
 * Bloco de respostas: título com a contagem, aviso de encerrado e a lista. O campo de escrever fica fora dele, para a lista
 * poder ser trocada sem tocar no texto em escrita.
 *
 * @param {string} topicId
 * @param {object[]} replies
 * @param {boolean} isMod
 * @param {boolean} [isLocked=false]
 * @returns {string}
 */
function renderTopicRepliesBlock(topicId, replies, isMod, isLocked = false) {
  const lockPill = isLocked ? `<span class="badge-pill community-locked-pill" title="Discussão encerrada">🔒 Encerrado</span>` : "";
  const actionBar = `
    <div class="actions-bar agora-thread-bar">
      <h2 class="section-title agora-thread-divider">Respostas (${replies.length})</h2>
      ${lockPill}
    </div>`;
  const lockNotice = isLocked
    ? `<div class="community-locked-notice" style="padding:0.75rem 1rem; margin-bottom:1rem; text-align:center;"><p class="meta" style="margin:0;">🔒 Esta discussão foi encerrada pela moderação. Não recebe novas respostas.</p></div>`
    : "";
  const rows = flattenReplyThread(replies)
    .map(({ reply, depth }) => renderTopicReplyRow(reply, isMod, { depth, topicId, isLocked }))
    .join("");
  const empty = `<div class="empty empty-seamless"><p>${isLocked ? "Nenhuma resposta antes do encerramento." : "Sem respostas ainda. Inicie o debate!"}</p></div>`;
  return `<div class="topic-replies">${actionBar}${lockNotice}${rows ? `<div class="thread-replies">${rows}</div>` : empty}</div>`;
}

/**
 * Trilha de navegação do tópico: Comunidades › nome da comunidade › Tópico.
 * Sem comunidade (post solto), volta para a Ágora.
 * @param {string} commId Id da comunidade do tópico (vazio para post solto).
 * @param {string} commTitle Nome da comunidade, quando o aparelho conhece.
 * @returns {string} HTML do `<nav>` com a trilha.
 */
function renderTopicBreadcrumbHtml(commId, commTitle) {
  if (!commId) return renderAgoraBreadcrumbHtml([{ label: "← Voltar ao início", href: "#/" }]);
  return renderAgoraBreadcrumbHtml([
    { label: "Comunidades", href: "#/communities" },
    { label: commTitle || commId, href: `#/c/${encodeURIComponent(commId)}` },
    { label: "Tópico" },
  ]);
}

/**
 * Faixa "Responder" no pé do tópico e o campo que ela abre no lugar, sem trocar de tela. Some quando o tópico está encerrado.
 * @param {string} topicId Id do tópico.
 * @param {string} commId Id da comunidade.
 * @param {boolean} isLocked Se a moderação encerrou a discussão.
 * @returns {string} HTML da faixa e do campo fechado, ou vazio.
 */
function renderTopicReplyDockHtml(topicId, commId, isLocked) {
  if (!topicId || isLocked) return "";
  return `<div class="topic-composer">
      <div class="agora-reply-dock">
        <span class="agora-reply-dock-field">Responda sem sair desta tela.</span>
        <button type="button" class="agora-reply-dock-btn btn-topic-reply" aria-expanded="false" aria-controls="${commentsPanelId(topicId)}-form">Responder</button>
      </div>
      ${renderCommentComposer(topicId, commId, { collapsed: true })}
    </div>`;
}

/**
 * Reúne autor, textos e mídia usados na tela do tópico.
 *
 * @param {object} topic
 * @param {object} topicData
 * @param {string} communityId
 * @returns {object}
 */
function extractTopicViewContext(topic, topicData, communityId) {
  const t = topic || {};
  const d = topicData || {};
  const commId = communityId || t.communityId || "";
  const bodyText = d.body ?? t.body ?? "";
  const author = t.author || t.owner || "";
  const labels = resolvePostAuthorLabels(author, { authorDisplay: t.authorDisplay, isOwnLocalPost: t.isOwnLocalPost });
  const topicTs = t.ts || d.ts;
  const notary = t.notaryRecord || d.notaryRecord || null;
  return { commId, bodyText, author, labels, topicTs, notary };
}

/** Tópico apagado pelo autor (gossip), arquivado pela moderação ou fora do canal (PM-81): no lugar do conteúdo, só o aviso. */
function renderTopicUnavailableHtml(topic) {
  if (gossipRetract.shouldHideGossipDeletedPost(topic)) return gossipRetract.renderGossipDeletedTopicShellHtml();
  if (topic?.archived) return renderArchivedTopicShellHtml();
  if (topic?.channelHidden) return renderChannelHiddenTopicShellHtml();
  return "";
}

/**
 * Monta a tela de detalhe do tópico (breadcrumb, conteúdo ou indisponível, respostas achatadas).
 * @param {HTMLElement} main Container `#app-main`.
 * @param {string} topicId ID do tópico na URL.
 * @param {object} topic Metadados do post (autor, mídia, flags de moderação).
 * @param {object[]} replies Lista de respostas para a thread.
 * @param {object} [options={}]
 * @param {object|null} [options.topicData=null] Corpo estendido quando separado do índice.
 * @param {boolean} [options.isMod=false] Exibe ações de moderador.
 * @param {string} [options.communityId=""] Círculo de origem para breadcrumb.
 * @param {string} [options.communityTitle=""] Nome legível do círculo.
 * @returns {void}
 */
export function renderTopic(main, topicId, topic, replies, { topicData = null, isMod = false, communityId = "", communityTitle = "" } = {}) {
  const ctx = extractTopicViewContext(topic, topicData, communityId);
  const backLink = renderTopicBreadcrumbHtml(ctx.commId, communityTitle);
  const unavailable = renderTopicUnavailableHtml(topic);
  if (unavailable) {
    main.innerHTML = `${backLink}${unavailable}`;
    return;
  }

  const headerHtml = renderTopicHeader(ctx.author, ctx.labels, topic, ctx.topicTs);
  const mediaHtml = renderTopicMediaHero(topic, topicData);
  const citeHtml = renderRepostCiteHtml(topic || {});
  const detailHtml = renderTopicDetailText(topicId, topic?.title || "", ctx.bodyText, ctx.notary);
  const toolbarHtml = renderTopicToolbar({ topicId, topic, author: ctx.author, authorDisplay: ctx.labels.authorDisplay, authorHandle: ctx.labels.authorHandle, bodyText: ctx.bodyText, commId: ctx.commId, isMod });
  const isLocked = Boolean(topic?.isLocked);
  const repliesHtml = renderTopicRepliesBlock(topicId, replies, isMod, isLocked);

  main.innerHTML = `
    ${backLink}
    <article class="topic-root insta-topic-root agora-stele agora-thread-root">
      ${renderReviewBannerHtml(topic, { isMod, topicId, communityId: ctx.commId })}
      ${headerHtml}
      ${mediaHtml}
      ${detailHtml}
      ${toolbarHtml}
      ${citeHtml}
    </article>
    <div class="topic-comments">
      ${repliesHtml}
      ${renderTopicReplyDockHtml(topicId, ctx.commId, isLocked)}
    </div>`;
}
