/**
 * @file Cartão de publicação no feed (texto, gist, foto, frames Open Frame).
 *
 * @module render/feed-post-item
 */
import * as frames from "../frames.js";
import * as postOwnership from "../post-ownership.js";
import * as gossipRetract from "../gossip-retract-ui.js";
import * as moderation from "../moderation.js";
import { escapeHtml, chaveDaCor, renderPostCorHtml, resolvePostAuthorLabels } from "./util.js";
import { readPostsColoridos } from "../color-mode.js";
import { linkifyPostText, renderPostBodyMarkdown } from "./markdown-body.js";
import { ownRepostText, renderRepostCiteHtml } from "./repost-cite.js";
import { renderCivicBlock, renderCivicPendingNote } from "./civic-block.js";
import { renderPostComments } from "./feed-comments.js";
import { renderPostToolbar } from "./feed-post-toolbar.js";
import { getPostFeedLayout, isRecentPost, postCardLabel, renderPostHeader, renderPostMediaHero } from "./feed-post-media.js";

/** Texto com mais caracteres que isto pode passar de cinco linhas num celular e ganha o botão "mais". */
const CLAMP_MIN_CHARS = 200;
const TAIL_MAX_CHARS = 24;

/**
 * Junta as três últimas palavras com espaço que não quebra, para não sobrar palavra sozinha na última linha. Texto curto,
 * palavra longa, hashtag, endereço e código ficam como estão.
 *
 * @param {string} text Texto bruto.
 * @returns {string}
 */
function joinLastWords(text) {
  const m = text.trimEnd().match(/^([\s\S]*\S\s)(\S+) (\S+) (\S+)$/);
  if (!m) return text;
  const tail = m.slice(2).join("\u00a0");
  return tail.length > TAIL_MAX_CHARS || /[#`]|:\/\//.test(tail) ? text : m[1] + tail;
}

/**
 * Parágrafos do texto do post: linha única, ou título em negrito e corpo.
 *
 * @param {{mode: string, text?: string, title?: string, body?: string}} disp Saída de `formatPostDisplay`.
 * @returns {string}
 */
function renderPostParagraphs(disp) {
  if (disp.mode === "caption" && /\n/.test(disp.text)) return `<div class="post-body post-body-md">${renderPostBodyMarkdown(joinLastWords(disp.text))}</div>`;
  if (disp.mode === "caption") return `<p class="post-body post-caption-only">${linkifyPostText(joinLastWords(disp.text))}</p>`;
  const body = joinLastWords(String(disp.body || ""));
  const title = String(disp.title || "");
  if (title.includes("```")) return `<div class="post-body post-body-md">${renderPostBodyMarkdown(`${title}\n\n${body}`)}</div>`;
  const head = title ? `<p class="post-text-title"><strong>${linkifyPostText(title)}</strong></p>` : "";
  return `<div class="post-body post-body-md">${head}${renderPostBodyMarkdown(body)}</div>`;
}

/**
 * Texto do post. Tocar nele abre a publicação (`app/dom-delegates.js`); texto comprido sai cortado em cinco linhas, com "mais".
 * @param {object} post Publicação com título/corpo.
 * @returns {string} HTML do texto ou `""` se vazio.
 */
export function renderPostTextHtml(post) {
  const disp = postOwnership.formatPostDisplay({ title: post?.title, body: post?.body });
  if (disp.mode === "empty") return "";
  const raw = disp.mode === "caption" ? disp.text : `${disp.title || ""}\n${disp.body || ""}`;
  const long = !raw.includes("```") && (raw.length > CLAMP_MIN_CHARS || raw.split("\n").length > 5);
  const more = long ? '<button type="button" class="post-text-more" aria-expanded="false">mais</button>' : "";
  return `<div class="post-text${long ? " is-clamped" : ""}" data-post-open>${renderPostParagraphs(disp)}</div>${more}`;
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
 * Aviso discreto de borrão local com botão de 1 toque para revelar o conteúdo.
 *
 * @param {string} postId Id da publicação.
 * @returns {string} HTML do banner de borrão local.
 */
export function renderLocalBlurBanner(postId) {
  const safeId = escapeHtml(postId || "");
  return `<div class="post-local-blur-banner" data-local-blur-banner role="note" aria-label="Conteúdo borrado localmente">
    <span class="post-local-blur-text">Conteúdo ocultado só neste aparelho.</span>
    <button type="button" class="btn btn-sm post-local-blur-reveal" data-action="reveal-blurred-post" data-post-id="${safeId}" aria-label="Mostrar conteúdo ocultado localmente">Mostrar conteúdo</button>
  </div>`;
}

/**
 * Classe, atributo e banner de borrão local para o cartão de post. Só o corpo borra (e sai do teclado, com `inert`): o
 * cabeçalho e as ações continuam utilizáveis.
 *
 * @param {object} t Publicação.
 * @returns {{ cls: string, attr: string, banner: string, inert: string }}
 */
function getLocalBlurMarkup(t) {
  if (!moderation.isPostBlurredLocally(t?.id)) {
    return { cls: "", attr: "", banner: "", inert: "" };
  }
  return {
    cls: " is-locally-blurred",
    attr: ' data-locally-blurred="1"',
    banner: renderLocalBlurBanner(t.id),
    inert: " inert",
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
 * Corpo do cartão, na ordem: texto, citação, código, mídia e blocos anexos.
 *
 * @param {object} t Publicação.
 * @param {string} layout Layout de `getPostFeedLayout`.
 * @returns {string}
 */
function renderPostContent(t, layout) {
  const cite = renderRepostCiteHtml(t);
  const text = renderPostTextHtml(cite ? ownRepostText(t) : t);
  const caption = text || cite ? `<div class="post-caption-block">${text}${cite}</div>` : "";
  return `${caption}
        ${layout === "github" ? renderPostGithubGist(t) : ""}
        ${renderPostMediaHero(t)}
        ${renderPostFrame(t)}
        ${renderCivicBlock(t)}
        ${renderCivicPendingNote(t)}`;
}

/**
 * Atributos do `<article>`: nome acessível, estado e posição na lista.
 *
 * @param {object} t Publicação.
 * @param {string} name Nome exibido do autor.
 * @param {{pos?: number, size?: number}} opts Posição (a partir de 1) e total, só dentro de `role="feed"`.
 * @returns {string}
 */
function postCardAttrs(t, name, { pos, size }) {
  const own = t.isOwnLocalPost ? ' data-is-own="true"' : "";
  const place = pos ? ` aria-posinset="${pos}" aria-setsize="${size}"` : "";
  return ` aria-label="${escapeHtml(postCardLabel(t, name))}"${own}${place}`;
}

/**
 * Cartão completo de publicação no feed: um esqueleto só para texto, foto, vídeo, áudio e código do GitHub, na ordem
 * cabeçalho, texto, mídia, ações.
 * @param {object} t Post normalizado.
 * @param {object} [opts={}]
 * @param {boolean} [opts.isPinned] Mostra "fixado" no cabeçalho.
 * @param {boolean} [opts.colorido] Força o ajuste "Posts coloridos"; sem ele, vale o guardado no aparelho.
 * @param {boolean} [opts.recent] A pessoa postou nas últimas 24 h; sem ele, vale a data deste post.
 * @param {number} [opts.pos] Posição na lista com `role="feed"`.
 * @param {number} [opts.size] Total da lista com `role="feed"`.
 * @returns {string} HTML do `<article class="post">` ou `""` se apagado por gossip.
 */
function buildPostCard(t, opts) {
  if (gossipRetract.shouldHideGossipDeletedPost(t)) return "";
  const author = t.author || t.owner || "";
  const labels = resolvePostAuthorLabels(author, t);
  const layout = getPostFeedLayout(t);
  const isPinned = Boolean(opts.isPinned || t.isPinned);
  const blur = getLocalBlurMarkup(t);
  const cor = getCorMarkup(t, opts);
  const cls = `post insta-post post-card post-layout-${layout}${isPinned ? " post-pinned-highlight" : ""}${blur.cls}${cor.cls}`;

  return `
    <article class="${cls}" data-id="${escapeHtml(t.id)}"${cor.attr} data-layout="${layout}"${blur.attr}${postCardAttrs(t, labels.authorDisplay, opts)}>
      ${cor.layer}${renderPostHeader(t, author, labels, { isPinned, recent: opts.recent ?? isRecentPost(t) })}
      <div class="post-content">${blur.banner}<div class="post-content-body"${blur.inert}>${renderPostContent(t, layout)}</div></div>
      ${renderPostToolbar(t, labels.authorDisplay)}
      ${renderPostComments(t.id, t.communityId)}
    </article>`;
}

/**
 * Cartão de publicação para uma lista. O post vem de outras pessoas e fica guardado no aparelho: um que não dá para desenhar
 * (por exemplo, com texto malformado num endereço) sai da lista sozinho, em vez de derrubar os outros a cada abertura.
 * @param {object} t Post normalizado.
 * @param {object} [opts={}] Opções de {@link buildPostCard}.
 * @returns {string} HTML do cartão ou `""`.
 */
export function renderPostItem(t, opts = {}) {
  try {
    return buildPostCard(t, opts);
  } catch (err) {
    console.warn("[feed] cartão que não dá para desenhar:", err?.message);
    return "";
  }
}
