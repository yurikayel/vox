/**
 * @file LAN-16 — comportamentos que antes eram atributos inline (onerror=, onclick=).
 * A CSP proíbe handlers inline; estes listeners delegados fazem o mesmo trabalho.
 *
 * - <img data-fallback-next>: se a imagem falhar, esconde-a e mostra o irmão seguinte (iniciais).
 * - foto do cartão que falhou: aviso no lugar dela, sem o botão de tela cheia.
 * - [data-click-target="seletor"]: clica no primeiro elemento que casar com o seletor.
 * - [data-focus-target="seletor"][data-focus-fallback="#/rota"]: foca o alvo ou navega para a rota.
 * - [data-app-feedback]: abre "Algo errado aqui?", carregando o modal só no clique (fora do boot).
 * - [data-action="reveal-blurred-post"]: remove borrão local persistido e revela o cartão no feed.
 * - .post-text-more: mostra ou recolhe o texto comprido do cartão; o foco num link cortado também o abre.
 * - [data-post-open]: tocar no texto do cartão abre a publicação (pelo teclado, o tempo do cabeçalho é o link), menos com
 *   texto escrito e não enviado na tela.
 * - foto do cartão carregada: a camada de marcas acompanha o corte em 4:5.
 */

import { showToast } from "../share.js";
import * as moderation from "../moderation.js";
import { fitPhotoTagLayer } from "../render/photo-tag-pins.js";
import { IMAGE_ONLY_ALT } from "../render/photo-chrome.js";
import { escapeHtml } from "../shared/html.js";
import { currentDraft } from "./inline-composer-state.js";

/**
 * Troca a foto do cartão que não carregou por um aviso, com a descrição que o autor escreveu. O botão de tela cheia e as
 * marcas de pessoas saem junto, porque não há foto para abrir.
 *
 * @param {HTMLElement} img Elemento `.post-media-hero-img`.
 * @returns {boolean} `true`.
 */
function showBrokenPhoto(img) {
  const frame = img.closest(".post-media-hero");
  const alt = (img.getAttribute("alt") || "").replace(IMAGE_ONLY_ALT, "");
  frame.querySelectorAll(".post-media-lightbox-trigger, .photo-tag-pins, .photo-tag-bar").forEach((el) => el.remove());
  frame.classList.add("is-broken");
  frame.insertAdjacentHTML("afterbegin", `<div class="media-placeholder"><span>A foto não carregou.${alt ? ` ${escapeHtml(alt)}` : ""}</span></div>`);
  return true;
}

/**
 * Imagem que falhou: a foto do cartão vira aviso; o avatar some e mostra as iniciais no irmão seguinte.
 *
 * @param {HTMLElement} img Elemento `img[data-fallback-next]` ou foto do cartão.
 * @returns {boolean} `true` quando tratou o erro.
 */
export function handleImageFallback(img) {
  if (img?.matches?.(".post-card .post-media-hero-img")) return showBrokenPhoto(img);
  if (!img?.matches?.("img[data-fallback-next]")) return false;
  img.style.display = "none";
  if (img.nextElementSibling) img.nextElementSibling.style.display = "flex";
  return true;
}

/**
 * Delega cliques `[data-click-target]` e foco `[data-focus-target]` sem handlers inline.
 *
 * @param {EventTarget} target Alvo do evento de clique.
 * @param {Document} [doc=globalThis.document] Documento para `querySelector`.
 * @param {Location} [loc=globalThis.location] Localização para fallback de hash.
 * @returns {boolean} `true` quando consumiu o clique.
 */
export function handleDelegatedClick(target, doc = globalThis.document, loc = globalThis.location) {
  const clicker = target?.closest?.("[data-click-target]");
  if (clicker) {
    doc.querySelector(clicker.dataset.clickTarget)?.click();
    return true;
  }
  const focuser = target?.closest?.("[data-focus-target]");
  if (!focuser) return false;
  const input = doc.querySelector(focuser.dataset.focusTarget);
  if (input) input.focus();
  else if (focuser.dataset.focusFallback?.startsWith("#/")) loc?.assign?.(focuser.dataset.focusFallback);
  return true;
}

/**
 * "Algo errado aqui?": o modal só é importado no clique, para não pesar na abertura do app.
 *
 * @param {EventTarget} target Alvo do clique.
 * @param {() => Promise<object>} [load] Import dinâmico do fluxo de feedback.
 * @returns {boolean} `true` quando abriu o fluxo.
 */
export function openFeedbackOnClick(target, load = () => import("./feedback-flow.js")) {
  if (!target?.closest?.("[data-app-feedback]")) return false;
  load()
    .then((m) => m.openFeedbackFlow())
    .catch(() => showToast("Não foi possível abrir \"Algo errado aqui?\" agora. Tente de novo com internet.", "error"));
  return true;
}

/**
 * Limpa estado visual e banner de borrão local do cartão do post.
 *
 * @param {HTMLElement|null} card Cartão `.post` mais próximo.
 * @param {HTMLElement} btn Botão acionado.
 * @returns {void}
 */
function clearCardLocalBlur(card, btn) {
  if (!card) {
    btn.closest("[data-local-blur-banner]")?.remove();
    return;
  }
  card.classList.remove("is-locally-blurred");
  card.removeAttribute("data-locally-blurred");
  card.querySelector("[data-local-blur-banner]")?.remove();
  card.querySelector(".post-content-body")?.removeAttribute("inert");
}

/**
 * Revela localmente um post borrado ao clicar em `[data-action="reveal-blurred-post"]`.
 * Remove o estado persistido neste aparelho, a classe/atributo de borrão e o banner do card `.post`.
 *
 * @param {EventTarget} target Alvo do evento de clique.
 * @returns {boolean} `true` quando tratou o clique de revelação.
 */
export function handleRevealBlurredPostClick(target) {
  const btn = target?.closest?.('[data-action="reveal-blurred-post"]');
  if (!btn) return false;
  const card = btn.closest(".post");
  const postId = btn.dataset?.postId || card?.dataset?.id || "";
  if (postId) moderation.unblurPostLocally(postId);
  clearCardLocalBlur(card, btn);
  return true;
}

/**
 * Corta ou abre o texto do cartão e acerta o botão. A rolagem interna volta ao começo: o foco num link cortado a desloca.
 *
 * @param {HTMLElement} text Caixa `.post-text`.
 * @param {boolean} clamped Se o texto fica em cinco linhas.
 * @returns {void}
 */
function setTextClamped(text, clamped) {
  text.classList.toggle("is-clamped", clamped);
  text.scrollTop = 0;
  const btn = text.parentNode.querySelector(".post-text-more");
  if (!btn) return;
  btn.setAttribute("aria-expanded", String(!clamped));
  btn.textContent = clamped ? "mais" : "menos";
}

/**
 * Foco dentro do texto cortado abre o texto, para o link que ficou depois da quinta linha aparecer inteiro.
 *
 * @param {EventTarget} target Elemento que recebeu o foco.
 * @returns {boolean} `true` quando abriu.
 */
export function handlePostTextFocus(target) {
  const text = target?.closest?.(".post-text.is-clamped");
  if (!text) return false;
  setTextClamped(text, false);
  return true;
}

/**
 * "mais" / "menos" do texto comprido do cartão.
 *
 * @param {EventTarget} target Alvo do clique.
 * @returns {boolean} `true` quando tratou o clique.
 */
export function handlePostTextMoreClick(target) {
  const btn = target?.closest?.(".post-text-more");
  if (!btn) return false;
  const text = btn.parentNode.querySelector(".post-text");
  if (text) setTextClamped(text, !text.classList.contains("is-clamped"));
  return true;
}

/**
 * Se há texto escrito e não enviado (compositor ou resposta) ou anexo no compositor: sair da tela o apagaria. A menção que o
 * app preenche na resposta não conta.
 *
 * @param {Document} doc Documento.
 * @returns {boolean}
 */
function hasUnsentText(doc) {
  const written = (f) => Boolean(String(f.value ?? "").trim()) && f.value !== f.defaultValue;
  const draft = currentDraft();
  return Boolean(draft.imageDataUrl || draft.media.dataUrl)
    || [...doc.querySelectorAll("#inline-topic-body, .post-comment-input")].some(written);
}

/**
 * Tocar no texto do cartão abre a publicação. Link, botão e texto selecionado seguem como estão; com texto não enviado na
 * tela, a pessoa fica e recebe um aviso.
 *
 * @param {EventTarget} target Alvo do clique.
 * @param {Location} [loc=globalThis.location] Localização.
 * @param {Selection|null} [selection] Seleção de texto atual.
 * @returns {boolean} `true` quando navegou ou avisou.
 */
export function handlePostTextOpenClick(target, loc = globalThis.location, selection = globalThis.getSelection?.()) {
  const text = target?.closest?.("[data-post-open]");
  if (!text || target.closest("a, button") || String(selection ?? "")) return false;
  const id = text.closest(".post")?.dataset.id;
  if (!id) return false;
  if (hasUnsentText(text.ownerDocument)) {
    showToast("Você tem um texto ou anexo não enviado. Para sair mesmo assim, toque no tempo ao lado do nome.");
    return true;
  }
  loc.hash = `#/t/${encodeURIComponent(id)}`;
  return true;
}

let installed = false;

/**
 * Instala delegação global de imagem, clique e feedback (uma vez por sessão).
 *
 * @param {Document} [doc=globalThis.document] Documento que recebe os listeners.
 * @returns {void}
 */
export function installDomDelegates(doc = globalThis.document) {
  if (installed || !doc?.addEventListener) return;
  installed = true;
  doc.addEventListener("error", (e) => handleImageFallback(e.target), true);
  doc.addEventListener("load", (e) => fitPhotoTagLayer(e.target), true);
  doc.addEventListener("focusin", (e) => handlePostTextFocus(e.target));
  doc.addEventListener("click", (e) => (
    handleRevealBlurredPostClick(e.target)
    || handlePostTextMoreClick(e.target)
    || handlePostTextOpenClick(e.target)
    || openFeedbackOnClick(e.target)
    || handleDelegatedClick(e.target, doc)
  ));
}
