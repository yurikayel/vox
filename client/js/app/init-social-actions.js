/** @file Global delegated event listeners for social feedback and comment interactions. */
import * as share from "../share.js";
import * as render from "../render.js";
import * as social from "../social.js";
import { warnDataLeftBehindSoon } from "../email-kit.js";
import { isAllowed } from "../age-gate.js";
import { onActiveAccountChange } from "../identity/index.js";
import { route } from "./navigation.js";
import {
  togglePostComments,
  openTopicComposer,
  closeTopicComposer,
  startReply,
  cancelReply,
  showMoreComments,
  onCommentInput,
  onInlineReplySubmit,
} from "./compose-inline-replies.js"; // não a fachada screens-compose.js: ela traria as telas de compor para o boot (PM-01)
import { writingMayEnd } from "../render/feed-comments.js";

/**
 * Executa uma ação de clique carregando o módulo sob demanda; falha ao importar exibe aviso.
 *
 * @param {() => Promise<unknown>} load Carregamento e execução sob demanda.
 * @param {string} errorMsg Mensagem exibida em caso de falha.
 * @returns {void}
 */
function runLazyClick(load, errorMsg) {
  void load().catch(() => share.showToast(errorMsg, "error"));
}

/**
 * Há modal aberto (o do Pix não move o foco: ele continua no menu atrás do overlay). Os diálogos fixos do shell (a
 * visualização de imagem e a gaveta de identidade) ficam no DOM com `hidden` e não contam.
 */
function isModalOpen() {
  return Boolean(document.querySelector('[aria-modal="true"]:not([hidden]), .modal-overlay:not([hidden])'));
}

/**
 * Esc fecha o menu ⋯ (`<details class="toolbar-overflow">`) em que está o foco e devolve o foco ao `<summary>`.
 * Não age se outro ouvinte já tratou o Esc ou se há modal aberto: o Esc é do modal, não da página atrás dele.
 *
 * @param {KeyboardEvent} e
 */
export function closeOverflowMenuOnEscape(e) {
  if (e.key !== "Escape" || e.defaultPrevented || isModalOpen()) return;
  const menu = e.target?.closest?.("details.toolbar-overflow[open]");
  if (!menu) return;
  menu.removeAttribute("open");
  menu.querySelector("summary")?.focus();
  e.preventDefault();
}

/**
 * Esc no campo de comentário: deixa de responder a alguém ou, na tela do tópico, fecha o campo. O Esc que encerra a
 * composição de um acento é do teclado, não da tela.
 *
 * @param {KeyboardEvent} e
 */
export function closeCommentOnEscape(e) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || isModalOpen()) return;
  const form = e.target?.closest?.(".post-comment-composer");
  if (form && (closeTopicComposer(form) || cancelReply(form))) e.preventDefault();
}

/**
 * Alterna a reação a um comentário e atualiza o botão.
 *
 * @param {HTMLElement} btn
 */
function handleCommentReactClick(btn) {
  const commentId = btn.dataset.id;
  const baseCount = btn.dataset.count || 0;
  const res = social.toggleCommentReact(commentId, baseCount);
  btn.classList.toggle("active", res.reacted);
  btn.setAttribute("aria-pressed", res.reacted ? "true" : "false");
  btn.querySelector(".icon-heart")?.setAttribute("fill", res.reacted ? "currentColor" : "none");
  const countEl = btn.querySelector(".count-comment-reacts");
  if (countEl) {
    if (res.count > 0) {
      countEl.textContent = String(res.count);
      countEl.hidden = false;
    } else {
      countEl.textContent = "";
      countEl.hidden = true;
    }
  }
}

/** O que cada botão dos comentários faz, por classe. @type {Array<[string, (btn: HTMLElement) => unknown]>} */
const COMMENT_CLICKS = [
  [".btn-comment", togglePostComments],
  [".btn-comment-react", handleCommentReactClick],
  [".btn-comment-reply-cancel", (btn) => cancelReply(btn.closest(".post-comment-composer"))],
  [".btn-comment-reply", startReply],
  [".btn-comments-more", showMoreComments],
  [".btn-topic-reply", openTopicComposer],
  [".btn-topic-reply-close", (btn) => closeTopicComposer(btn.closest(".post-comment-composer"))],
];

/**
 * Marca o botão de alternância como ligado ou desligado: `aria-checked` no item de menu, `aria-pressed` nos demais.
 *
 * @param {HTMLElement} btn
 * @param {boolean} on
 */
function setToggleState(btn, on) {
  const attr = btn.getAttribute("role") === "menuitemcheckbox" ? "aria-checked" : "aria-pressed";
  btn.setAttribute(attr, on ? "true" : "false");
}

/**
 * Alterna a curtida do post e atualiza o botão.
 *
 * @param {HTMLElement} btn
 */
function handleLikeClick(btn) {
  const postId = btn.dataset.id;
  const baseCount = btn.dataset.count || 0;
  const res = social.toggleLike(postId, baseCount);
  btn.classList.toggle("active", res.liked);
  setToggleState(btn, res.liked);
  const icon = btn.querySelector(".icon-heart");
  if (icon) icon.setAttribute("fill", res.liked ? "currentColor" : "none");
  const countLabel = btn.querySelector(".count-likes");
  if (countLabel) countLabel.textContent = res.count > 0 && isAllowed("likeCounts") ? res.count : "";
}

/**
 * Alterna a estrela do post e atualiza o botão.
 *
 * @param {HTMLElement} btn
 */
function handleStarClick(btn) {
  const postId = btn.dataset.id;
  const baseCount = btn.dataset.count || 0;
  const res = social.toggleStar(postId, baseCount);
  btn.classList.toggle("active", res.starred);
  setToggleState(btn, res.starred);
  const icon = btn.querySelector(".icon-star");
  if (icon) icon.setAttribute("fill", res.starred ? "currentColor" : "none");
  const countLabel = btn.querySelector(".count-stars");
  if (countLabel) countLabel.textContent = res.count > 0 ? res.count : "";
  share.showToast(res.starred ? "Estrela adicionada ⭐ (nos seus Estrelados)!" : "Estrela removida.");
}

/**
 * Alterna o item salvo do post e atualiza o botão.
 *
 * @param {HTMLElement} btn
 */
function handleSaveClick(btn) {
  const postId = btn.dataset.id;
  const saved = social.toggleSave(postId);
  btn.classList.toggle("active", saved);
  setToggleState(btn, saved);
  const icon = btn.querySelector(".icon-bookmark");
  if (icon) icon.setAttribute("fill", saved ? "currentColor" : "none");
  share.showToast(saved ? "Post salvo nos seus favoritos!" : "Post removido dos favoritos.");
}

/**
 * Copia o post em Markdown para a área de transferência.
 *
 * @param {HTMLElement} btn
 */
function handleCopyMdClick(btn) {
  const mdText = render.formatPostMarkdown({
    id: btn.dataset.id,
    title: btn.dataset.title || "",
    body: btn.dataset.body || "",
    authorDisplay: btn.dataset.author || "",
    authorHandle: btn.dataset.handle || "",
  });
  if (navigator.clipboard) {
    navigator.clipboard.writeText(mdText).then(() => {
      share.showToast("Post copiado em Markdown! 📋");
    }).catch(() => {
      share.showToast("Erro ao copiar.", "error");
    });
  }
}

/**
 * Alterna o acompanhamento de uma pessoa e atualiza o botão.
 *
 * @param {HTMLElement} btn
 */
function handleWatchClick(btn) {
  const routeId = btn.dataset.route;
  const watching = social.toggleWatch(routeId);
  const kind = btn.classList.contains("profile-grid-btn") ? "profile-grid-btn" : "btn";
  btn.classList.toggle(`${kind}-primary`, !watching);
  btn.classList.toggle(`${kind}-outline`, watching);
  btn.classList.toggle("is-following", watching);
  btn.setAttribute("aria-pressed", String(watching));
  btn.textContent = watching ? "Seguindo" : "Seguir";
  share.showToast(watching ? "Agora você acompanha este autor no feed Seguindo!" : "Deixou de acompanhar este autor.");
}

/**
 * Despacha cliques das ações do post (editar, excluir e afins).
 *
 * @param {Event} e Clique delegado.
 * @returns {boolean}
 */
function dispatchPostActionClicks(e) {
  const btnEdit = e.target.closest(".btn-post-edit");
  if (btnEdit) {
    e.preventDefault();
    runLazyClick(() => import("./init-post-mutation.js").then((m) => m.openPostEditModal(btnEdit.dataset.id)), "Não foi possível abrir o editor.");
    return true;
  }

  const btnDel = e.target.closest(".btn-post-delete");
  if (btnDel) {
    e.preventDefault();
    runLazyClick(() => import("./init-post-mutation.js").then((m) => m.handleDeletePost(btnDel.dataset.id)), "Não foi possível apagar o post.");
    return true;
  }

  const btnFrame = e.target.closest(".btn-frame-action:not([disabled])");
  if (btnFrame) {
    e.preventDefault();
    runLazyClick(() => import("./init-frame-actions.js").then((m) => m.handleFrameActionClick(btnFrame)), "Não foi possível executar a ação.");
    return true;
  }

  for (const [sel, act] of COMMENT_CLICKS) {
    const btn = e.target.closest(sel);
    if (btn) { e.preventDefault(); void act(btn); return true; }
  }

  return false;
}

/**
 * Carrega `action-runner.js` e `repost-ui.js` sob demanda ao republicar um post.
 *
 * @param {HTMLElement} btnRepost Botão `.btn-repost` acionado.
 * @returns {Promise<void>}
 */
async function runRepostLazyClick(btnRepost) {
  const [{ runButtonAction }, { handleRepostClick }] = await Promise.all([
    import("./action-runner.js"),
    import("./repost-ui.js"),
  ]);
  await runButtonAction(btnRepost, async () => {
    const res = await handleRepostClick(btnRepost);
    if (res?.ok) void route();
  });
}

/**
 * Despacha cliques de reação e apoio (zap, curtida e afins).
 *
 * @param {Event} e Clique delegado.
 * @returns {boolean}
 */
function dispatchSocialFeedbackClicks(e) {
  const btnZap = e.target.closest(".btn-zap-post:not(.disabled), .btn-zap-profile");
  if (btnZap) {
    e.preventDefault();
    const zapOpts = { pixKey: btnZap.dataset.pix, authorName: btnZap.dataset.authorName || "Autor", title: btnZap.dataset.title || "" };
    runLazyClick(() => import("./zap-modal.js").then((m) => m.openZapModal(zapOpts)), "Não foi possível abrir o Pix.");
    return true;
  }

  const btnRepost = e.target.closest(".btn-repost");
  if (btnRepost) {
    e.preventDefault();
    runLazyClick(() => runRepostLazyClick(btnRepost), "Não foi possível republicar agora.");
    return true;
  }

  const btnLike = e.target.closest(".btn-like");
  if (btnLike) { e.preventDefault(); handleLikeClick(btnLike); return true; }

  const btnStar = e.target.closest(".btn-star");
  if (btnStar) { e.preventDefault(); handleStarClick(btnStar); return true; }

  const btnSave = e.target.closest(".btn-save");
  if (btnSave) { e.preventDefault(); handleSaveClick(btnSave); return true; }

  const btnCopyMd = e.target.closest(".btn-copy-md");
  if (btnCopyMd) { e.preventDefault(); handleCopyMdClick(btnCopyMd); return true; }

  const btnWatch = e.target.closest(".btn-watch-profile");
  if (btnWatch) { e.preventDefault(); handleWatchClick(btnWatch); return true; }

  return false;
}

/**
 * Liga cliques sociais globais (curtir, compartilhar, comentários inline, etc.) e, antes, entrega à conta ativa o que o
 * aparelho guardava sem conta: agora, se já há conta, ou assim que a primeira nascer, antes de uma segunda poder ler.
 *
 * @returns {void}
 */
export function initSocialInteractions() {
  social.claimUnownedData();
  onActiveAccountChange(social.claimUnownedData);
  warnDataLeftBehindSoon();
  document.addEventListener("click", (e) => {
    if (dispatchPostActionClicks(e)) return;
    dispatchSocialFeedbackClicks(e);
  });

  document.addEventListener("keydown", closeOverflowMenuOnEscape);

  document.addEventListener("keydown", closeCommentOnEscape);

  document.addEventListener("input", (e) => {
    const form = e.target.closest?.(".post-comment-composer");
    if (form) onCommentInput(form);
  });

  document.addEventListener("focusout", (e) => {
    if (e.target.closest?.(".post-comment-composer, #form-inline-topic, [data-assembly-form]")) writingMayEnd();
  });

  document.addEventListener("submit", (e) => {
    const form = e.target.closest(".post-comment-composer");
    if (form) {
      e.preventDefault();
      void onInlineReplySubmit(form);
    }
  });
}
