/**
 * @file Modo marcar em foto: long-press, pins e integração com o picker de contato.
 */

import * as share from "../share.js";
import * as photoTags from "../photo-tags.js";
import { photoTagRectOf } from "../render/photo-tag-pins.js";
import { persistPhotoTags } from "./photo-tag-persist.js";
import { attachPhotoTagPicker, openPhotoTagPicker } from "./photo-tag-picker.js";

let taggingId = "";
let wired = false;
let longPressTimer = null;
let startCoords = { x: 0, y: 0 };

/**
 * Acha a moldura da foto do post.
 *
 * @param {string} postId Post.
 * @returns {HTMLElement|null}
 */
function frameOf(postId) {
  return document.querySelector(`.post[data-id="${CSS.escape(postId)}"] .post-media-hero`);
}

/**
 * Entra ou sai do modo de marcar pessoas na foto de um post.
 *
 * @param {string} postId Id do post; vazio desliga o modo.
 * @returns {void}
 */
export function beginTagMode(postId) {
  taggingId = String(postId || "");
  if (taggingId) attachPhotoTagUi();
  document.body.classList.toggle("photo-tagging", Boolean(taggingId));
  document.querySelectorAll(".post-media-hero.photo-tag-mode").forEach((el) => {
    el.classList.remove("photo-tag-mode");
  });
  if (taggingId) {
    frameOf(taggingId)?.classList.add("photo-tag-mode");
    share.showToast(photoTags.TAGS_HINT);
  }
}

/**
 * Converte um clique em porcentagem da imagem inteira (no cartão ela aparece cortada em 4:5).
 *
 * @param {MouseEvent} e Clique.
 * @param {HTMLElement} frame Moldura da foto.
 * @returns {{x: number, y: number}}
 */
function pctFromClick(e, frame) {
  const img = frame.querySelector("img") || frame;
  const r = img.getBoundingClientRect();
  if (!r.width || !r.height) return { x: 50, y: 50 };
  const area = photoTagRectOf(frame, img);
  return {
    x: ((((e.clientX - r.left) / r.width) * 100 - area.left) / area.width) * 100,
    y: ((((e.clientY - r.top) / r.height) * 100 - area.top) / area.height) * 100,
  };
}

/**
 * Alterna visibilidade dos pins de marca na mídia do post.
 *
 * @param {string} postId Id do post.
 * @returns {boolean} `false` quando não há camada de pins.
 */
export function togglePins(postId) {
  const pins = frameOf(postId)?.querySelector(".photo-tag-pins");
  if (!pins) return false;
  pins.hidden = !pins.hidden;
  return true;
}

/**
 * Guarda a marca escolhida e sai do modo de marcar.
 *
 * @param {{postId: string, x: number, y: number, targetId: string, label: string}} options Post, posição e pessoa marcada.
 */
async function onPicked({ postId, x, y, targetId, label }) {
  const next = photoTags.addTag(photoTags.getLocalTags(postId), { x, y, targetId, label });
  await persistPhotoTags(postId, next);
  beginTagMode("");
  share.showToast("Marca guardada neste aparelho.");
}

/**
 * Cancela o toque longo em andamento.
 */
function cancelLongPress() {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

/**
 * Dispara a ação do toque longo na foto do post.
 *
 * @param {string} postId Post.
 * @param {HTMLElement} post Elemento do post.
 */
function triggerLongPress(postId, post) {
  window.__justLongPressed = true;
  setTimeout(() => {
    window.__justLongPressed = false;
  }, 400);

  const isOwn = post?.dataset.isOwn === "true" || post?.classList.contains("post-is-own");
  if (!isOwn) {
    share.showToast("Apenas o autor pode marcar pessoas nesta foto.");
    return;
  }
  beginTagMode(postId);
}

/**
 * Começa a contar o toque longo sobre a foto.
 *
 * @param {PointerEvent} e Evento do ponteiro.
 */
function onPointerDown(e) {
  if (e.button && e.button !== 0) return;
  const hero = e.target.closest(".post-media-hero");
  if (!hero) return;
  if (e.target.closest(".btn-photo-tag-vis, .btn-post-more-menu")) return;
  const post = hero.closest(".post");
  const postId = post?.dataset.id || "";
  if (!postId) return;

  startCoords = { x: e.clientX, y: e.clientY };
  cancelLongPress();
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    triggerLongPress(postId, post);
  }, 500);
}

/**
 * Cancela o toque longo se o dedo se mexeu além do limite.
 *
 * @param {PointerEvent} e Evento do ponteiro.
 */
function onPointerMove(e) {
  if (!longPressTimer) return;
  const dx = Math.abs(e.clientX - startCoords.x);
  const dy = Math.abs(e.clientY - startCoords.y);
  if (dx > 10 || dy > 10) cancelLongPress();
}

/**
 * Ignora o clique que acabou de terminar um toque longo.
 *
 * @param {Event} e Clique na foto.
 * @returns {boolean}
 */
function onHeroClick(e) {
  if (window.__justLongPressed) {
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  const frame = e.target.closest(".post-media-hero");
  const post = e.target.closest(".post");
  const postId = post?.dataset.id || "";
  if (!frame || !postId) return false;
  if (e.target.closest(".btn-photo-tag, .btn-photo-tag-vis, .photo-tag-bar, .btn-post-more-menu")) {
    return false;
  }
  if (taggingId === postId) {
    e.preventDefault();
    e.stopPropagation();
    const xy = pctFromClick(e, frame);
    openPhotoTagPicker(postId, xy.x, xy.y, onPicked);
    return true;
  }
  // When not in tagging mode, allow click to reach lightbox
  return false;
}

/**
 * Liga modo marcar, long-press e botões de foto (uma vez por sessão).
 *
 * @returns {void}
 */
export function attachPhotoTagUi() {
  if (wired) return;
  wired = true;
  attachPhotoTagPicker();

  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerup", cancelLongPress, { passive: true });
  document.addEventListener("pointercancel", cancelLongPress, { passive: true });

  document.addEventListener("contextmenu", (e) => {
    if (window.__justLongPressed && e.target.closest(".post-media-hero")) {
      e.preventDefault();
    }
  });

  document.addEventListener("click", (e) => {
    const vis = e.target.closest(".btn-photo-tag-vis");
    if (vis) {
      e.preventDefault();
      togglePins(vis.dataset.id);
      return;
    }
    const mark = e.target.closest(".btn-photo-tag");
    if (mark) {
      e.preventDefault();
      beginTagMode(mark.dataset.id);
      return;
    }
    onHeroClick(e);
  }, true);
}
