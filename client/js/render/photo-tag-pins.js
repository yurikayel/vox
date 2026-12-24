/**
 * @file Pins e barra de pessoas marcadas em posts com foto (PM-85).
 */

import { escapeHtml } from "./util.js";
import * as photoTags from "../photo-tags.js";

/**
 * Pins posicionados em percentual sobre a imagem.
 * @param {Array<object>} tags Lista sanitizada de marcas.
 * @param {object} [options={}]
 * @param {boolean} [options.visible=true] Falso adiciona classe `hidden`.
 * @returns {string} HTML dos pins ou `""`.
 */
export function renderPhotoTagPinsHtml(tags, { visible = true } = {}) {
  const list = photoTags.sanitizeTags(tags);
  if (!list.length) return "";
  const hide = visible ? "" : " hidden";
  const pins = list
    .map((t) => {
      const href = t.targetId.startsWith("vx_") ? `#/u/${encodeURIComponent(t.targetId)}` : "#";
      const name = t.label || t.targetId;
      return `<a class="photo-tag-pin" href="${href}" style="left:${t.x}%;top:${t.y}%" data-target="${escapeHtml(t.targetId)}"><span>${escapeHtml(name)}</span></a>`;
    })
    .join("");
  return `<div class="photo-tag-pins"${hide} aria-label="Pessoas marcadas">${pins}</div>`;
}

/**
 * Barra para alternar visibilidade das marcas; avisa quando não verificadas (sigv ≠ 2).
 * @param {object} post Post com id e assinatura.
 * @param {object} [options={}]
 * @param {boolean} [options.isOwn=false] Se o post é do usuário local.
 * @returns {string} HTML da barra ou `""` sem marcas.
 */
export function renderPhotoTagBarHtml(post, { isOwn = false } = {}) {
  const tags = photoTags.listTags(post);
  const n = tags.length;
  if (!n) return "";
  const note = isOwn || post.sigv === 2 ? "" : " · não verificadas";
  return `<div class="photo-tag-bar"><button type="button" class="btn-photo-tag-vis" data-id="${escapeHtml(post.id)}" aria-pressed="true">Marcas (${n})${note}</button></div>`;
}

/**
 * Camada completa: pins + barra de controle.
 * @param {object} post Post com marcas.
 * @param {object} [options={}]
 * @param {boolean} [options.isOwn=false]
 * @returns {string}
 */
export function renderPhotoTagLayerHtml(post, { isOwn = false } = {}) {
  const tags = photoTags.listTags(post);
  return `${renderPhotoTagPinsHtml(tags)}${renderPhotoTagBarHtml(post, { isOwn })}`;
}

/** Proporção (largura / altura) da foto no cartão do feed. */
const CARD_RATIO = 4 / 5;

/**
 * Onde fica, em % da caixa 4:5 do cartão, a área em que as marcas foram feitas. As marcas são % da foto como a pessoa a viu
 * ao marcar (no formato declarado); o cartão corta a foto, então a camada cresce para fora da caixa e a marca não sai do lugar.
 * @param {number} natural Largura / altura da imagem carregada; inválida = caixa inteira.
 * @param {string} declared Formato declarado no post (`original`, `16:9`...).
 * @returns {{width: number, height: number, left: number, top: number}}
 */
export function photoTagLayerRect(natural, declared) {
  let width = 100;
  let height = 100;
  if (natural > 0 && Number.isFinite(natural)) {
    if (natural > CARD_RATIO) width = (100 * natural) / CARD_RATIO;
    else height = (100 * CARD_RATIO) / natural;
    const [w, h] = String(declared || "").split(":").map(Number);
    const seen = w / h || natural;
    if (seen < natural) width *= seen / natural;
    else height *= natural / seen;
  }
  return { width, height, left: (100 - width) / 2, top: (100 - height) / 2 };
}

/**
 * Área das marcas de uma foto do cartão, pela imagem carregada; fora do cartão do feed a foto não é cortada.
 * @param {HTMLElement} frame Moldura `.post-media-hero`.
 * @param {HTMLImageElement|null} img Imagem.
 * @returns {{width: number, height: number, left: number, top: number}}
 */
export function photoTagRectOf(frame, img) {
  if (!frame.closest(".post-card")) return photoTagLayerRect(0, "");
  return photoTagLayerRect(img?.naturalWidth / img?.naturalHeight, frame.dataset.aspect);
}

/**
 * Ajusta a camada de marcas quando a foto do cartão carrega; marca que caiu na parte cortada some (a foto inteira abre ao toque).
 * @param {EventTarget|null} img Alvo do evento `load`.
 * @returns {boolean} `true` se havia camada para ajustar.
 */
export function fitPhotoTagLayer(img) {
  const frame = img?.matches?.(".post-card .post-media-hero-img") ? img.closest(".post-media-hero") : null;
  const layer = frame?.querySelector(".photo-tag-pins");
  if (!layer) return false;
  const rect = photoTagRectOf(frame, img);
  for (const [k, v] of Object.entries(rect)) layer.style[k] = `${v}%`;
  const cut = (pos, start, size) => Math.abs(start + (pos * size) / 100 - 50) > 50;
  layer.querySelectorAll(".photo-tag-pin").forEach((pin) => {
    const out = cut(parseFloat(pin.style.left), rect.left, rect.width) || cut(parseFloat(pin.style.top), rect.top, rect.height);
    pin.style.visibility = out ? "hidden" : "";
  });
  return true;
}
