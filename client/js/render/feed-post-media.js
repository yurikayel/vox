/**
 * @file Cabeçalho único do cartão de post (texto, foto, código e citação) e a mídia de ponta a ponta.
 *
 * @module render/feed-post-media
 */
import { lastTextEditAt } from "../post-ownership.js";
import { isWelcomeRouteId } from "../vox-welcome-profile.js";
import { formatAbsoluteDateTime, formatPostAge } from "../shared/date-format.js";
import { escapeHtml, normalizePostAspect, renderAvatarHtml, formatIsoTimestamp } from "./util.js";
import { renderPhotoTagLayerHtml } from "./photo-tag-pins.js";
import {
  resolvePostImageAltText,
  renderPostImageLightboxTriggerHtml,
} from "./photo-chrome.js";
import { renderPostMoreMenuTrigger } from "./feed-post-toolbar.js";

const DAY_MS = 86400000;
/** Folga para relógio adiantado de outro aparelho. */
const CLOCK_SKEW_MS = 600000;
const EXTERNAL_LINK_ATTRS = 'target="_blank" rel="noopener noreferrer nofollow"';
const OFFICIAL_BADGE = `<svg class="post-head-ok" viewBox="0 0 24 24" width="14" height="14" role="img" aria-label="Conta oficial"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="var(--bg)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PIN_ICON = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 7 4 4H6l4-4z"/></svg>`;

/**
 * Layout visual do cartão: `github`, `photo` ou `text`.
 * @param {object|null} t Post ou tópico.
 * @returns {"github"|"photo"|"text"}
 */
export function getPostFeedLayout(t) {
  if (t?.githubGist?.lines?.length) return "github";
  if (t?.image || t?.video || t?.audio || t?.mediaRef?.hash) return "photo";
  return "text";
}

/**
 * Se o post saiu nas últimas 24 h, pelo relógio deste aparelho. Post de rede externa não conta, nem data no futuro.
 * @param {object} t Post.
 * @param {number} [now] Agora em ms.
 * @returns {boolean}
 */
export function isRecentPost(t, now = Date.now()) {
  const age = now - Number(t?.ts);
  return !t?.isExternal && age < DAY_MS && age > -CLOCK_SKEW_MS;
}

/**
 * Endereço do post na rede de origem, só se for http(s).
 *
 * @param {object} t Post.
 * @returns {string} Endereço, ou `""`.
 */
function externalHref(t) {
  const url = String(t.externalUrl || "");
  return t.isExternal && /^https?:\/\//i.test(url) ? url : "";
}

/**
 * Tempo do post por extenso para leitor de tela: "há 2 h", "em 12 nov", "agora".
 *
 * @param {string} age Saída de `formatPostAge`.
 * @returns {string} Preposição com espaço, ou `""`.
 */
function agePrefix(age) {
  if (!/^\d/.test(age)) return "";
  return /(min|h|d)$/.test(age) ? "há " : "em ";
}

/**
 * Nome acessível do cartão: de quem é e de quando.
 * @param {object} t Post.
 * @param {string} name Nome exibido do autor.
 * @returns {string} Texto sem escape.
 */
export function postCardLabel(t, name) {
  const age = formatPostAge(t.ts);
  return `Publicação de ${name}${age ? `, ${agePrefix(age)}${age}` : ""}`;
}

/**
 * Tempo ao lado do nome, como link para a publicação.
 *
 * @param {object} t Post.
 * @returns {string} HTML ou `""` se o post não tem data.
 */
function renderHeadTime(t) {
  const age = formatPostAge(t.ts);
  if (!age) return "";
  const pre = agePrefix(age);
  const time = `<time datetime="${formatIsoTimestamp(t.ts)}">${pre ? `<span class="sr-only">${pre}</span>` : ""}${age}</time>`;
  return `<span class="post-head-sep" aria-hidden="true">·</span><a class="post-head-time" href="#/t/${encodeURIComponent(t.id)}" title="${escapeHtml(formatAbsoluteDateTime(t.ts))}">${time}</a>`;
}

/**
 * Segunda linha do cabeçalho: fixado, comunidade e editado, só o que existir. Marcar pessoa na foto não conta como edição.
 *
 * @param {object} t Post.
 * @param {boolean} isPinned Fixado nesta lista.
 * @returns {string} HTML ou `""` sem contexto.
 */
function renderHeadContext(t, isPinned) {
  const parts = [
    isPinned && `${PIN_ICON}fixado`,
    t.communityId && t.communityTitle && `em <a href="#/c/${encodeURIComponent(t.communityId)}">${escapeHtml(t.communityTitle)}</a>`,
    lastTextEditAt(t) > 0 && "editado",
  ].filter(Boolean);
  return parts.length ? `<div class="post-head-ctx">${parts.join(" · ")}</div>` : "";
}

/**
 * Avatar e nome com link. O avatar repete o link do nome, então fica fora do teclado e do leitor de tela.
 *
 * @param {object} t Post.
 * @param {{author: string, labels: object, recent?: boolean}} who Quem assina.
 * @returns {{avatar: string, name: string}}
 */
function renderHeadIdentity(t, { author, labels, recent = false }) {
  const ext = externalHref(t);
  const link = ext ? `href="${escapeHtml(ext)}" ${EXTERNAL_LINK_ATTRS}` : `href="#/u/${encodeURIComponent(author)}"`;
  const img = renderAvatarHtml(author, labels.authorDisplay, "", t.authorAvatar);
  const title = labels.routeTitle || labels.authorDisplay;
  return {
    avatar: `<a class="avatar-link post-head-avatar${recent ? " has-recent" : ""}" ${link} aria-hidden="true" tabindex="-1">${img}</a>`,
    name: `<a class="post-head-name" ${link} title="${escapeHtml(title)}"><span>${escapeHtml(labels.authorDisplay)}</span>${recent ? '<span class="sr-only">, post novo</span>' : ""}</a>`,
  };
}

/**
 * Fim do cabeçalho: dispensar (só nas boas-vindas) e o ⋯.
 *
 * @param {object} t Post.
 * @param {string} author Rota do autor.
 * @param {object} labels Rótulos do autor.
 * @returns {string}
 */
function renderHeadEnd(t, author, labels) {
  const dismiss = t.id === "vox-official-manifesto-welcome" || t.isDismissable
    ? '<button type="button" class="btn-dismiss-welcome-topic" aria-label="Dispensar post de boas-vindas"><span aria-hidden="true">✕</span></button>'
    : "";
  return `<div class="post-head-end">${dismiss}${renderPostMoreMenuTrigger(t, author, labels.authorDisplay, labels.authorHandle)}</div>`;
}

/**
 * Cabeçalho único do post: avatar, nome, tempo, contexto e ⋯. O mesmo para texto, foto, código e rede externa.
 * @param {object} t Post.
 * @param {string} author Rota do autor.
 * @param {object} labels Saída de `resolvePostAuthorLabels`.
 * @param {{isPinned?: boolean, recent?: boolean}} [opts={}] `recent`: a pessoa postou nas últimas 24 h (aro no avatar).
 * @returns {string} HTML do `<header class="post-head">`.
 */
export function renderPostHeader(t, author, labels, { isPinned = false, recent = false } = {}) {
  const { avatar, name } = renderHeadIdentity(t, { author, labels, recent: !t.isExternal && recent });
  const ok = !t.isExternal && isWelcomeRouteId(author) ? OFFICIAL_BADGE : "";
  const ext = externalHref(t);
  const pill = ext ? `<a class="post-head-ext" href="${escapeHtml(ext)}" ${EXTERNAL_LINK_ATTRS}>Rede externa <span aria-hidden="true">↗</span></a>` : "";
  return `<header class="post-head">
        ${avatar}
        <div class="post-head-who"><div class="post-head-line">${name}${ok}${renderHeadTime(t)}${pill}</div>${renderHeadContext(t, isPinned)}</div>
        ${renderHeadEnd(t, author, labels)}
      </header>`;
}

/**
 * O mesmo cabeçalho dentro de uma citação. A autoria vem de quem republicou, sem assinatura do original: por isso não leva
 * selo oficial, aro nem ⋯.
 * @param {string} author Autor informado (rota ou nome).
 * @param {object} labels Rótulos resolvidos.
 * @param {string} note Segunda linha.
 * @returns {string}
 */
export function renderCiteHeader(author, labels, note) {
  const who = author.startsWith("vx_")
    ? renderHeadIdentity({}, { author, labels })
    : { avatar: "", name: `<span class="post-head-name"><span>${escapeHtml(labels.authorDisplay)}</span></span>` };
  return `<header class="post-head post-head--cite">${who.avatar}<div class="post-head-who"><div class="post-head-line">${who.name}</div><div class="post-head-ctx">${escapeHtml(note)}</div></div></header>`;
}

/**
 * Vídeo de ponta a ponta, com os controles do navegador.
 *
 * @param {string} videoSrc
 * @returns {string}
 */
function renderVideoHero(videoSrc) {
  return `
    <div class="post-media-container post-media-hero post-media-video-container">
      <span class="badge-pill post-video-badge">Lo-Fi 360p</span>
      <video class="post-media-video" src="${escapeHtml(videoSrc)}" controls playsinline preload="metadata"></video>
    </div>`;
}

/**
 * Áudio em destaque.
 *
 * @param {string} audioSrc
 * @returns {string}
 */
function renderAudioHero(audioSrc) {
  const src = escapeHtml(audioSrc);
  return `
    <div class="post-media-audio-card" style="padding:12px 14px; background:var(--surface-soft); border:1px solid var(--border);">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:1.1rem;">🎙️</span>
          <strong style="font-size:0.85rem;">Recado de Voz</strong>
        </div>
        <span class="badge-pill" style="font-size:0.7rem; padding:2px 6px; background:var(--surface); border:1px solid var(--border);">⚡ Lo-Fi 48k Opus</span>
      </div>
      <audio class="post-media-audio" src="${src}" controls style="width:100%; outline:none; border-radius:4px;"></audio>
    </div>`;
}

/**
 * Imagem em destaque com texto alternativo. O CSS a corta em 4:5; o toque a abre inteira.
 *
 * @param {object} t
 * @param {string} layer
 * @returns {string}
 */
function renderImageHero(t, layer) {
  const aspect = normalizePostAspect(t.aspectRatio);
  return `
    <div class="post-media-container post-media-hero post-aspect-${aspect.replace(":", "-")}" data-aspect="${escapeHtml(aspect)}">
      ${renderPostImageLightboxTriggerHtml(t.image, resolvePostImageAltText(t))}
      ${layer}
    </div>`;
}

/**
 * Espaço de mídia carregada sob demanda pelo hash.
 *
 * @param {object} t
 * @param {string} layer
 * @returns {string}
 */
function renderLazyMediaHero(t, layer) {
  return `
    <div class="post-media-container post-media-hero post-media-lazy" data-media-hash="${escapeHtml(t.mediaRef.hash)}">
      <div class="media-placeholder"><span>Mídia chegando de outro aparelho…</span></div>
      ${layer}
    </div>`;
}

/**
 * Mídia do cartão (foto, vídeo, áudio ou foto que ainda vem de outro aparelho).
 * @param {object} t Post com campos de mídia.
 * @returns {string} HTML do container de mídia ou `""`.
 */
export function renderPostMediaHero(t) {
  if (t?.video) return renderVideoHero(t.video);
  if (t?.audio) return renderAudioHero(t.audio);
  const layer = renderPhotoTagLayerHtml(t, { isOwn: Boolean(t?.isOwnLocalPost) });
  if (t?.image) return renderImageHero(t, layer);
  if (t?.mediaRef?.hash) return renderLazyMediaHero(t, layer);
  return "";
}
