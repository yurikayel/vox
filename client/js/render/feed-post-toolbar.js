/**
 * @file Barra de ações do post, quarentena local e menu de dono.
 *
 * @module render/feed-post-toolbar
 */
import * as mock from "../mock.js";
import * as social from "../social.js";
import { isAllowed } from "../age-gate.js";
import { shareBody } from "../hashtags.js";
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

/** Traços (24×24) dos ícones da barra; o ícone é desenhado a 13 px, traço de 2. */
const BAR_PATHS = {
  heart: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z",
  comment: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  share: "M22 3 9.2 10.1M22 3l-7 18-4.6-9.6L2 8.9z",
  save: "m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z",
};

/**
 * Ícone da barra: 13 px, decorativo (o nome vem do texto oculto do botão), cheio quando o estado está ligado.
 *
 * @param {keyof typeof BAR_PATHS} name Desenho.
 * @param {string} cls Classe extra do ícone.
 * @param {boolean} [filled=false] Preenche o desenho.
 * @returns {string} HTML do `<svg>`.
 */
function barIcon(name, cls, filled = false) {
  return `<svg class="action-icon ${cls}" width="13" height="13" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${BAR_PATHS[name]}"/></svg>`;
}

/**
 * Miolo de um botão da barra: ícone, nome em texto oculto e, se houver, o número (que o JS atualiza sozinho).
 *
 * @param {string} icon HTML do ícone.
 * @param {string} name Nome acessível.
 * @param {string} [countCls=""] Classe do contador; vazia = botão sem número.
 * @param {number|string} [count=0] Número a mostrar (zero não aparece).
 * @returns {string}
 */
function barInner(icon, name, countCls = "", count = 0) {
  const n = countCls ? `<span class="action-count ${countCls}">${Number(count) > 0 ? count : ""}</span>` : "";
  return `${icon}<span class="sr-only">${escapeHtml(name)}</span> ${n}`;
}

/**
 * Linha de aviso sob a barra quando o post está em quarentena local (Enviar e Republicar desativados).
 *
 * @param {string} postId ID do post.
 * @returns {string} HTML ou `""`.
 */
function renderQuarantineNote(postId) {
  if (!mod.isPostQuarantined(postId)) return "";
  return `<p class="post-bar-note" role="note">Em quarentena aqui: não dá para enviar nem republicar.</p>`;
}

/**
 * Barra de ações única do cartão (texto, foto e tópico): Curtir, Comentar, Republicar e Enviar em colunas fixas e, no
 * fim, o ⋯ (quando `withMore`) e Salvar. Citar, Pix, estrela e denúncia ficam na folha ⋯.
 *
 * @param {object} t Post normalizado.
 * @param {string} author Rota do autor.
 * @param {string} authorDisplay Nome exibido.
 * @param {string} authorHandle Handle secundário.
 * @param {{withMore?: boolean, photo?: boolean}} [opts={}] `withMore`: inclui o gatilho ⋯ (o cabeçalho da foto já tem o seu); `photo`: mantém o gancho `post-ig-toolbar` do layout foto.
 * @returns {string} HTML da barra e, em quarentena, da linha de aviso.
 */
export function renderPostToolbar(t, author, authorDisplay, authorHandle, { withMore = true, photo = false } = {}) {
  const baseLikes = Number(t.likesCount) || 0;
  const liked = social.isLiked(t.id);
  const likes = isAllowed("likeCounts") ? social.getLikesCount(t.id, baseLikes) : 0;
  const saved = social.isSaved(t.id);
  const id = escapeHtml(t.id);
  const more = withMore ? renderPostMoreMenuTrigger(t, author, authorDisplay, authorHandle) : "";

  return `
    <div class="post-actions post-bar ${photo ? "post-ig-toolbar" : "post-toolbar"}" role="toolbar" aria-label="Ações da publicação">
      <button type="button" class="action-btn btn-like${liked ? " active" : ""}" data-id="${id}" data-count="${baseLikes}" aria-pressed="${liked}">${barInner(barIcon("heart", "icon-heart", liked), "Curtir", "count-likes", likes)}</button>
      ${renderCommentButton(t)}
      ${renderRepostBtn(t, { size: 13 })}
      ${renderToolbarShareBtn(t, authorDisplay)}
      <div class="post-bar-end">
        ${more}
        <button type="button" class="action-btn btn-save${saved ? " active" : ""}" data-id="${id}" aria-pressed="${saved}">${barInner(barIcon("save", "icon-bookmark", saved), "Salvar")}</button>
      </div>
    </div>${renderQuarantineNote(t.id)}`;
}

/**
 * Botão de comentários do post com a contagem.
 *
 * @param {object} t Post.
 * @returns {string}
 */
function renderCommentButton(t) {
  const n = Number(t.repliesCount) || 0;
  const panelId = commentsPanelId(t.id);
  return `<button type="button" class="action-btn btn-comment" data-id="${escapeHtml(t.id)}" data-comm="${escapeHtml(t.communityId || "")}" aria-expanded="false" aria-controls="${escapeHtml(panelId)}">${barInner(barIcon("comment", "icon-comment"), "Comentar", "count-replies", n)}</button>`;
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
 * Botão Enviar com a contagem de disparos; desativado em quarentena.
 *
 * @param {object} t Post.
 * @param {string} authorDisplay Nome exibido.
 * @returns {string}
 */
function renderToolbarShareBtn(t, authorDisplay) {
  const baseExplodes = Number(t.explodesCount) || 0;
  const explodes = social.getExplodesCount(t.id, baseExplodes);
  const exploded = social.isExploded(t.id);
  const bodySlice = escapeHtml(shareBody(t.body));

  return `<button type="button" class="action-btn btn-share btn-share-post${exploded ? " exploded" : ""}" data-id="${escapeHtml(t.id)}" data-count="${baseExplodes}" data-title="${escapeHtml(t.title)}" data-author="${escapeHtml(authorDisplay || "")}" data-body="${bodySlice}" data-comm="${escapeHtml(t.communityId || "")}"${quarantineShareAttrs(t.id)}>${barInner(barIcon("share", "icon-share"), "Enviar", "count-explodes", explodes)}</button>`;
}
