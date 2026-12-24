/**
 * @file Cartão de publicação no feed (texto, gist, foto, frames Open Frame).
 *
 * @module render/feed-post-item
 */
import * as hashtags from "../hashtags.js";
import * as frames from "../frames.js";
import * as postOwnership from "../post-ownership.js";
import * as gossipRetract from "../gossip-retract-ui.js";
import * as moderation from "../moderation.js";
import { escapeHtml, chaveDaCor, renderPostCorHtml, resolvePostAuthorLabels } from "./util.js";
import { readPostsColoridos } from "../color-mode.js";
import { renderPostBodyMarkdown } from "./markdown-body.js";
import { renderRepostCiteHtml } from "./repost-cite.js";
import { renderPhotoHiddenMessageHtml } from "./photo-chrome.js";
import { renderCivicBlock, renderCivicPendingNote } from "./civic-block.js";
import { renderPostComments } from "./feed-comments.js";
import { renderPostToolbar } from "./feed-post-toolbar.js";
import { renderIgToolbar } from "./ig-toolbar.js";
import {
  getPostFeedLayout,
  renderPostMediaHeader,
  renderPostMediaHero,
  renderPostHeaderBlock,
} from "./feed-post-media.js";

/**
 * Corpo textual do post (markdown leve ou legenda única).
 * @param {object} post Publicação com título/corpo.
 * @returns {string} HTML do corpo ou `""` se vazio.
 */
export function renderPostTextHtml(post) {
  const id = post?.id || "";
  const href = id ? `#/t/${encodeURIComponent(id)}` : "#";
  const disp = postOwnership.formatPostDisplay({ title: post?.title, body: post?.body });
  if (disp.mode === "empty") return "";
  if (disp.mode === "caption") {
    const linked = hashtags.linkifyHashtags(escapeHtml(disp.text));
    return `<p class="post-body post-caption-only"><a href="${href}">${linked}</a></p>`;
  }
  const bodyPart = disp.body ? String(disp.body) : "";
  const fullText = disp.title ? `${disp.title}\n\n${bodyPart}`.trim() : bodyPart;
  return `<div class="post-body post-body-md">${renderPostBodyMarkdown(fullText)}</div>`;
}

/**
 * Texto do post já formatado e escapado.
 *
 * @param {object} t
 * @returns {string}
 */
function renderPostText(t) {
  return renderPostTextHtml(t);
}

/**
 * Trecho de código do GitHub Gist anexado ao post, vazio se não há.
 *
 * @param {object} t
 * @returns {string}
 */
function renderPostGithubGist(t) {
  const gist = t.githubGist;
  if (!gist?.lines?.length) return "";
  const label = gist.label || "README / diff";
  const lines = gist.lines.map((line) => escapeHtml(line)).join("\n");
  return `<div class="post-github-gist" role="region" aria-label="${escapeHtml(label)}">
    <div class="post-github-gist-label">${escapeHtml(label)}</div>
    <pre class="post-github-gist-body">${lines}</pre>
  </div>`;
}

/**
 * Conteúdo da enquete em quadro, com barras após o voto.
 *
 * @param {object} state
 * @returns {string}
 */
function renderFramePollContent(state) {
  if (state.userVotedIndex) {
    const bars = state.options
      .map((opt) => {
        const isUser = state.userVotedIndex === opt.index;
        return `<div class="frame-poll-bar-wrapper ${isUser ? "user-choice" : ""}">
          <div class="frame-poll-bar-fill" style="width:${opt.percent}%"></div>
          <div class="frame-poll-bar-label"><span>${escapeHtml(opt.label)} ${isUser ? "✓" : ""}</span> <strong>${opt.percent}% (${opt.count})</strong></div>
        </div>`;
      })
      .join("");
    return `<div class="frame-poll-results">${bars}</div>`;
  }
  return `<p class="frame-prompt">Vote na enquete abaixo para ver os resultados parciais em tempo real:</p>`;
}

/**
 * Conteúdo do abaixo-assinado em quadro.
 *
 * @param {object} state
 * @returns {string}
 */
function renderFramePetitionContent(state) {
  const msg = state.hasSigned
    ? '<p class="frame-signed-msg">✓ Você assinou este abaixo-assinado.</p>'
    : '<p class="frame-prompt">Adicione sua assinatura com 1 clique (identidade criptográfica local):</p>';
  return `
    <div class="frame-petition-box">
      <div class="frame-petition-metric"><strong>${state.signaturesCount}</strong> assinaturas (meta: ${state.goal}) · ${state.percent}%</div>
      <div class="frame-petition-bar"><div class="frame-petition-bar-fill" style="width:${state.percent}%"></div></div>
      ${msg}
    </div>`;
}

/**
 * Conteúdo do quadro de cálculo CLT.
 *
 * @param {object} state
 * @returns {string}
 */
function renderFrameCltContent(state) {
  return `
    <div class="frame-clt-box">
      <h4 class="frame-clt-title">${escapeHtml(state.title)}</h4>
      ${state.result ? `<div class="frame-clt-result">${escapeHtml(state.result)}</div>` : ""}
      <p class="frame-clt-detail">${escapeHtml(state.detail)}</p>
    </div>`;
}

/**
 * Conteúdo dinâmico de Open Frame (enquete, abaixo-assinado ou CLT).
 * @param {object} frame Definição do frame parseado.
 * @param {object|null} state Estado calculado para o visitante.
 * @returns {string} HTML interno do frame ou `""`.
 */
export function renderFrameContentHtml(frame, state) {
  if (!state) return "";
  if (state.kind === "poll") return renderFramePollContent(state);
  if (state.kind === "petition") return renderFramePetitionContent(state);
  if (state.kind === "clt") return renderFrameCltContent(state);
  return "";
}

/**
 * Botões do quadro, com o botão acionado em destaque.
 *
 * @param {object} t
 * @param {object} frame
 * @param {object|undefined} localAction
 * @returns {string}
 */
function renderFrameButtons(t, frame, localAction) {
  const activeIndex = localAction?.buttonIndex || 0;
  return frame.buttons
    .map(
      (b) => `<button type="button" class="btn btn-sm btn-frame-action ${activeIndex === b.index ? "active" : ""}" data-post-id="${escapeHtml(t.id)}" data-index="${b.index}" data-action="${escapeHtml(b.action)}" data-label="${escapeHtml(b.label)}" ${b.target ? `data-target="${escapeHtml(b.target)}"` : ""}>${escapeHtml(b.label)}</button>`
    )
    .join("");
}

/**
 * Cartão Open Frame anexado ao post (mini-app assinado localmente).
 * @param {object} t Post com campo `frame`.
 * @returns {string} HTML do `.vox-frame` ou `""` se inválido.
 */
export function renderPostFrame(t) {
  if (!t.frame) return "";
  const parsed = frames.parseFrame(t.frame);
  if (!parsed.valid) return "";
  const frame = parsed.frame;
  const localAction = frames.getUserFrameAction(t.id);
  const state = frames.getFrameState(frame, [], localAction);

  const imgHtml = frame["of:image"]
    ? `<div class="vox-frame-media"><img class="vox-frame-img" src="${escapeHtml(frame["of:image"])}" alt="${escapeHtml(frame.title || t.title)}" loading="lazy" /></div>`
    : "";

  return `
    <div class="vox-frame" data-post-id="${escapeHtml(t.id)}" data-kind="${escapeHtml(frame.kind)}">
      <div class="vox-frame-badge"><span class="pill pill-frame">⚡ Mini-App · Open Frame</span> <span class="vox-frame-tag">${frame.kind.toUpperCase()}</span></div>
      ${imgHtml}
      <div class="vox-frame-body">
        <div class="vox-frame-content" id="frame-content-${escapeHtml(t.id)}">
          ${renderFrameContentHtml(frame, state)}
        </div>
        <div class="vox-frame-buttons">
          ${renderFrameButtons(t, frame, localAction)}
        </div>
        <div class="vox-frame-footer">
          <small class="meta">Open Frames FOSS · Assinatura ECDSA P-256 local · Sem iframes</small>
        </div>
      </div>
    </div>`;
}

/**
 * Faixa de post fixado, vazia se não está fixado.
 *
 * @param {object} t
 * @param {boolean} isPinned
 * @returns {string}
 */
function renderPostPinnedRibbon(t, isPinned) {
  const isPostPinned = Boolean(isPinned || t.isPinned);
  if (!isPostPinned) return "";
  const dismissBtn = t.id === "vox-official-manifesto-welcome" || t.isDismissable
    ? '<button type="button" class="btn-dismiss-welcome-topic" title="Dispensar este post" aria-label="Dispensar post de boas-vindas" style="margin-left:auto; background:none; border:none; color:inherit; cursor:pointer; font-size:0.9rem; padding:0 4px; opacity:0.8;">✕</button>'
    : "";
  return `<div class="post-pinned-ribbon"><span class="pin-icon">📌</span> <span>${t.isOfficial ? "Bem-vindo à Vox" : "Publicação Fixada"}</span>${dismissBtn}</div>`;
}

/**
 * Aviso discreto de borrão local com botão de 1 toque para revelar o conteúdo.
 *
 * @param {string} postId Id da publicação.
 * @returns {string} HTML do banner de borrão local.
 */
function renderLocalBlurBanner(postId) {
  const safeId = escapeHtml(postId || "");
  return `<div class="post-local-blur-banner" data-local-blur-banner role="note" aria-label="Conteúdo borrado localmente">
    <span class="post-local-blur-text">Conteúdo ocultado só neste aparelho.</span>
    <button type="button" class="btn btn-sm post-local-blur-reveal" data-action="reveal-blurred-post" data-post-id="${safeId}" aria-label="Mostrar conteúdo ocultado localmente">Mostrar conteúdo</button>
  </div>`;
}

/**
 * Classe, atributo e banner de borrão local para o cartão de post.
 *
 * @param {object} t Publicação.
 * @returns {{ cls: string, attr: string, banner: string }}
 */
function getLocalBlurMarkup(t) {
  if (!moderation.isPostBlurredLocally(t?.id)) {
    return { cls: "", attr: "", banner: "" };
  }
  return {
    cls: " is-locally-blurred",
    attr: ' data-locally-blurred="1"',
    banner: renderLocalBlurBanner(t.id),
  };
}

/**
 * Se o ajuste "Posts coloridos" vale para este render: `opts.colorido` manda; sem ele, vale o que a pessoa
 * guardou no aparelho (desligado por padrão). Storage indisponível conta como desligado.
 *
 * @param {{colorido?: boolean}} opts
 * @returns {boolean}
 */
function isPostColorido(opts) {
  if (typeof opts?.colorido === "boolean") return opts.colorido;
  try {
    return readPostsColoridos(globalThis.localStorage);
  } catch {
    return false;
  }
}

/**
 * Camada de cor e classe do cartão, ambas vazias com o ajuste desligado. `attr` traz sempre a chave da cor, para o
 * botão do ajuste pintar o cartão já na tela.
 *
 * @param {object} t Publicação.
 * @param {{colorido?: boolean}} opts
 * @returns {{ cls: string, layer: string, attr: string }}
 */
function getCorMarkup(t, opts) {
  const layer = renderPostCorHtml(t, isPostColorido(opts));
  return { cls: layer ? " post-colorido" : "", layer, attr: ` data-cor-autor="${escapeHtml(chaveDaCor(t))}"` };
}

/**
 * Item de post com foto.
 *
 * @param {object} t
 * @param {string} author
 * @param {object} labels
 * @param {{colorido?: boolean}} opts
 * @returns {string}
 */
function renderPhotoPostItem(t, author, labels, opts) {
  const igHead = renderPostMediaHeader(t, author, labels);
  const igBar = renderIgToolbar(t, labels.authorDisplay);
  const media = renderPostMediaHero(t, "", "");
  const preface = renderPhotoHiddenMessageHtml(t);
  const textHtml = renderPostText(t);
  const captionHtml = textHtml ? `<div class="post-photo-caption post-photo-message"><strong class="post-photo-caption-author">${escapeHtml(labels.authorDisplay)}</strong> ${textHtml}${renderRepostCiteHtml(t)}</div>` : "";
  const comments = renderPostComments(t.id, t.communityId, { prefaceHtml: preface });
  const blur = getLocalBlurMarkup(t);
  const cor = getCorMarkup(t, opts);

  return `
    <article class="post insta-post post-layout-photo post-photo-bleed${blur.cls}${cor.cls}" data-id="${escapeHtml(t.id)}"${cor.attr} data-layout="photo"${t.isOwnLocalPost ? ' data-is-own="true"' : ""}${blur.attr}>
      ${cor.layer}${blur.banner}${igHead}
      ${media}
      ${igBar}
      ${captionHtml}
      ${renderPostFrame(t)}
      ${renderCivicBlock(t)}
      ${renderCivicPendingNote(t)}
      ${comments}
    </article>`;
}

/**
 * Item de post de texto ou de código do GitHub.
 *
 * @param {object} t
 * @param {string} author
 * @param {object} labels
 * @param {string} layout
 * @param {{isPinned?: boolean, colorido?: boolean}} opts
 * @returns {string}
 */
function renderTextOrGithubPostItem(t, author, labels, layout, opts) {
  const isPostPinned = Boolean(opts.isPinned || t.isPinned);
  const pinnedRibbon = renderPostPinnedRibbon(t, opts.isPinned);
  const header = renderPostHeaderBlock(t, author, labels, { photoOverlay: false });
  const caption = `<div class="post-caption-block">${renderPostText(t)}${renderRepostCiteHtml(t)}</div>`;
  const gist = layout === "github" ? renderPostGithubGist(t) : "";
  const toolbar = renderPostToolbar(t, author, labels.authorDisplay, labels.authorHandle);
  const comments = renderPostComments(t.id, t.communityId);
  const blur = getLocalBlurMarkup(t);
  const cor = getCorMarkup(t, opts);

  return `
    <article class="post insta-post post-layout-${layout}${isPostPinned ? " post-pinned-highlight" : ""}${blur.cls}${cor.cls}" data-id="${escapeHtml(t.id)}"${cor.attr} data-layout="${layout}"${blur.attr}>
      ${cor.layer}${blur.banner}${pinnedRibbon}
      ${header}
      ${caption}
      ${gist}
      ${renderPostFrame(t)}
      ${renderCivicBlock(t)}
      ${renderCivicPendingNote(t)}
      ${toolbar}
      ${comments}
    </article>`;
}

/**
 * Cartão completo de publicação no feed (layout foto, texto ou gist GitHub).
 * @param {object} t Post normalizado.
 * @param {object} [opts={}]
 * @param {boolean} [opts.isPinned] Destaca fita de fixado.
 * @param {boolean} [opts.colorido] Força o ajuste "Posts coloridos"; sem ele, vale o guardado no aparelho.
 * @returns {string} HTML do `<article class="post">` ou `""` se apagado por gossip.
 */
export function renderPostItem(t, opts = {}) {
  if (gossipRetract.shouldHideGossipDeletedPost(t)) return "";
  const author = t.author || t.owner || "";
  const labels = resolvePostAuthorLabels(author, {
    authorDisplay: t.authorDisplay,
    authorHandle: t.authorHandle,
    isOwnLocalPost: t.isOwnLocalPost,
  });
  const layout = getPostFeedLayout(t);
  if (layout === "photo") {
    return renderPhotoPostItem(t, author, labels, opts);
  }
  return renderTextOrGithubPostItem(t, author, labels, layout, opts);
}