/**
 * @file Barra de ações do post, quarentena local e menu de dono.
 *
 * @module render/feed-post-toolbar
 */
import * as mock from "../mock.js";
import * as social from "../social.js";
import { isAllowed } from "../age-gate.js";
import * as mod from "../moderation.js";
import * as i18n from "../i18n-pt-br.js";
import { escapeHtml } from "./util.js";
import { renderRepostBtn } from "./repost-btn.js";
import { commentsPanelId } from "./feed-comments.js";

/**
 * Atributos `disabled`/`title` quando o post está em quarentena local (compartilhar bloqueado).
 * @param {string} postId ID do post.
 * @returns {string} Fragmento HTML de atributos ou `""`.
 */
export function quarantineShareAttrs(postId) {
  if (!mod.isPostQuarantined(postId)) return "";
  return ` disabled aria-disabled="true" title="${escapeHtml(mod.QUARANTINE_HINT)}"`;
}

/**
 * Botão para alternar quarentena local do post.
 * @param {string} postId ID do post.
 * @param {object} [options={}]
 * @param {boolean} [options.asMenuItem=true] Usa `role="menuitem"` no menu overflow.
 * @returns {string} HTML do botão de quarentena.
 */
export function renderQuarantineAction(postId, { asMenuItem = true } = {}) {
  const id = String(postId || "");
  const on = mod.isPostQuarantined(id);
  const label = on ? "Tirar da quarentena local" : mod.QUARANTINE_ACTION_LABEL;
  const role = asMenuItem ? ' role="menuitem"' : "";
  return `<button type="button" class="action-btn btn-quarantine-post${on ? " is-quarantined" : ""}" data-id="${escapeHtml(id)}" title="${escapeHtml(mod.QUARANTINE_HINT)}" aria-label="${escapeHtml(label)}" aria-pressed="${on ? "true" : "false"}"${role}>
    <svg class="action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" x2="19.07" y1="4.93" y2="19.07"/></svg>
    <span class="toolbar-overflow-label">${escapeHtml(label)}</span>
  </button>`;
}

/**
 * Ações Editar/Apagar para publicação própria local (não em replies).
 * @param {object} t Post com `isOwnLocalPost` e `id`.
 * @returns {string} HTML do menu ou `""` se não for dono local.
 */
export function renderPostOwnerMenu(t) {
  if (!t?.isOwnLocalPost || t.type === "reply") return "";
  const syncTip = escapeHtml(i18n.localMutateEditDeleteTooltip);
  const hintId = `post-local-sync-hint-${escapeHtml(t.id)}`;
  return `<div class="post-owner-block">
    <div class="post-owner-menu" role="group" aria-label="Gerenciar publicação">
      <button type="button" class="btn-post-edit btn-text-quiet" data-id="${escapeHtml(t.id)}" title="${syncTip}" aria-describedby="${hintId}">Editar</button>
      <button type="button" class="btn-post-delete btn-text-quiet" data-id="${escapeHtml(t.id)}" title="${syncTip}" aria-describedby="${hintId}">Apagar</button>
      <button type="button" class="post-local-sync-hint" id="${hintId}" title="${syncTip}" aria-label="${syncTip}"><span aria-hidden="true">ⓘ</span></button>
    </div>
  </div>`;
}

/**
 * Barra de ações (curtir, comentar, repostar, compartilhar) de um post texto/github.
 * @param {object} t Post normalizado.
 * @param {string} author Rota do autor.
 * @param {string} authorDisplay Nome exibido.
 * @param {string} authorHandle Handle secundário.
 * @returns {string} HTML da `.post-actions`.
 */
export function renderPostToolbar(t, author, authorDisplay, authorHandle) {
  const baseLikes = Number(t.likesCount) || 0;
  const liked = social.isLiked(t.id);
  const likes = isAllowed("likeCounts") ? social.getLikesCount(t.id, baseLikes) : 0;
  const saved = social.isSaved(t.id);

  return `
    <div class="post-actions insta-actions post-toolbar">
      ${renderToolbarPrimary(t, liked, baseLikes, likes, authorDisplay)}
      <div class="toolbar-secondary">
        ${renderPostMoreMenuTrigger(t, author, authorDisplay, authorHandle)}
        <button class="action-btn btn-save ${saved ? "active" : ""}" data-id="${escapeHtml(t.id)}" aria-label="Salvar post" aria-pressed="${saved}">
          <svg class="action-icon icon-bookmark" width="16" height="16" viewBox="0 0 24 24" fill="${saved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
        </button>
      </div>
    </div>`;
}

/**
 * Botão de comentários do post com a contagem.
 *
 * @param {object} t
 * @param {object} [options={}]
 * @returns {string}
 */
function renderCommentButton(t, { overlay = false } = {}) {
  const n = Number(t.repliesCount) || 0;
  const panelId = commentsPanelId(t.id);
  const overlayCls = overlay ? " overlay-action-btn" : "";
  const label = overlay
    ? `<span class="overlay-action-count count-replies">${n > 0 ? n : ""}</span>`
    : `<span class="action-count count-replies">${n > 0 ? n : ""}</span>`;
  return `<button type="button" class="action-btn btn-comment${overlayCls}" data-id="${escapeHtml(t.id)}" data-comm="${escapeHtml(t.communityId || "")}" aria-expanded="false" aria-controls="${escapeHtml(panelId)}" aria-label="Comentar${n > 0 ? `, ${n} comentários` : ""}">
            <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            ${label}
          </button>`;
}

/**
 * Dados de texto e de autoria que a folha ⋯ lê do gatilho.
 *
 * @param {object} t Post.
 * @param {string} author Rota do autor.
 * @param {string} authorDisplay Nome exibido.
 * @param {string} authorHandle Handle secundário.
 * @returns {Object<string, string>} Atributos `data-*` (sem o prefixo).
 */
function moreMenuTextData(t, author, authorDisplay, authorHandle) {
  return {
    "post-id": t.id,
    "community-id": t.communityId || "",
    "author-route": author,
    "author-name": authorDisplay || "",
    "author-handle": authorHandle || "",
    title: t.title || authorDisplay || "",
    body: t.body || "",
    "external-url": t.externalUrl || "",
    pix: t.contactPix || (author ? mock.getAuthorPixKey(author) : "") || "",
  };
}

/**
 * Marcas de tipo do post que a folha ⋯ lê do gatilho (`"1"` ligado, vazio desligado).
 *
 * @param {object} t Post.
 * @returns {Object<string, string>} Atributos `data-*` (sem o prefixo).
 */
function moreMenuFlagData(t) {
  const flag = (v) => (v ? "1" : "");
  return {
    "has-image": flag(t.image || t.mediaRef?.hash),
    "is-own": flag(t.isOwnLocalPost),
    "can-edit": flag(t.isOwnLocalPost && t.type !== "reply"),
    "is-external": flag(t.isExternal),
  };
}

/**
 * Gatilho do menu ⋯ único do post (abre `#post-more-sheet`). Leva os dados que a folha precisa para montar as ações.
 *
 * @param {object} t Post.
 * @param {string} author Rota do autor.
 * @param {string} authorDisplay Nome exibido.
 * @param {string} [authorHandle=""] Handle secundário.
 * @returns {string} HTML do botão.
 */
export function renderPostMoreMenuTrigger(t, author, authorDisplay, authorHandle = "") {
  const attrs = { ...moreMenuTextData(t, author, authorDisplay, authorHandle), ...moreMenuFlagData(t) };
  const data = Object.entries(attrs).map(([k, v]) => ` data-${k}="${escapeHtml(String(v))}"`).join("");
  const label = escapeHtml(`Mais opções do post${authorDisplay ? ` de ${authorDisplay}` : ""}`);
  return `<button type="button" class="btn-post-more-menu" aria-label="${label}" aria-haspopup="dialog"${data}><span aria-hidden="true">⋯</span></button>`;
}

/**
 * Botão de compartilhar com a contagem.
 *
 * @param {object} t
 * @param {string} authorDisplay
 * @returns {string}
 */
function renderToolbarShareBtn(t, authorDisplay) {
  const baseExplodes = Number(t.explodesCount) || 0;
  const explodes = social.getExplodesCount(t.id, baseExplodes);
  const exploded = social.isExploded(t.id);
  const countSpan = explodes > 0 ? `<span class="action-count count-explodes">${explodes}</span>` : `<span class="action-count count-explodes"></span>`;
  const bodySlice = escapeHtml((t.body || t.title || "").slice(0, 200));

  return `<button class="action-btn btn-share btn-share-post ${exploded ? "exploded" : ""}" data-id="${escapeHtml(t.id)}" data-count="${baseExplodes}" data-title="${escapeHtml(t.title)}" data-author="${escapeHtml(authorDisplay || "")}" data-body="${bodySlice}" data-comm="${escapeHtml(t.communityId || "")}" aria-label="Compartilhar post" title="Compartilhar"${quarantineShareAttrs(t.id)}>
    <svg class="action-icon icon-share" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
    ${countSpan}
  </button>`;
}

/**
 * Ações principais da barra do post (curtir, citar, comentar).
 *
 * @param {object} t
 * @param {boolean} liked
 * @param {number} baseLikes
 * @param {number} likes
 * @param {string} authorDisplay
 * @returns {string}
 */
function renderToolbarPrimary(t, liked, baseLikes, likes, authorDisplay) {
  const quoteBtn = t.isExternal ? `
    <button class="action-btn btn-quote-external" data-id="${escapeHtml(t.id)}" data-title="${escapeHtml(t.title)}" data-author="${escapeHtml(authorDisplay || "")}" data-handle="${escapeHtml(t.authorHandle || "")}" data-body="${escapeHtml((t.body || t.title || "").slice(0, 280))}" data-url="${escapeHtml(t.externalUrl || "")}" aria-label="Citar e debater na Vox" title="💬 Citar e debater na Vox">
      <svg class="action-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      <span class="action-count">Citar</span>
    </button>` : "";

  return `
    <div class="toolbar-primary">
      <button class="action-btn btn-like ${liked ? "active" : ""}" data-id="${escapeHtml(t.id)}" data-count="${baseLikes}" aria-label="Curtir post" aria-pressed="${liked}">
        <svg class="action-icon icon-heart" width="16" height="16" viewBox="0 0 24 24" fill="${liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
        <span class="action-count count-likes">${likes > 0 ? likes : ""}</span>
      </button>
      ${renderCommentButton(t)}
      ${renderRepostBtn(t, { size: 16 })}
      ${renderToolbarShareBtn(t, authorDisplay)}
      ${quoteBtn}
    </div>`;
}