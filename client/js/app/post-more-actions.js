/**
 * @file Menu ⋯ da publicação: o catálogo único de ações (ordem e visibilidade por tipo de post e por quem lê) e as
 * ações locais da folha (borrar, apoiar com Pix, marcar em foto e ouvir).
 *
 * @module app/post-more-actions
 */

import * as social from "../social.js";
import * as share from "../share.js";
import * as moderation from "../moderation.js";
import { isSpeakingPost, togglePostSpeech } from "../shared/post-speech.js";
import { renderLocalBlurBanner } from "../render/feed-post-item.js";
import { beginTagMode } from "./photo-tag-ui.js";
import { openZapModal } from "./zap-modal.js";
import { escapeHtml } from "../shared/html.js";
import { isWelcomeRouteId } from "../vox-welcome-profile.js";

/** Traços (24×24, sem preenchimento) dos ícones da folha ⋯, pela ação. */
const ICON_PATHS = {
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  quote: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z",
  zap: "M13 2L3 14h9l-1 8 10-12h-9z",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  blur: "M9.9 9.9a3 3 0 1 0 4.2 4.2M10.7 5.1A10.4 10.4 0 0 1 12 5c7 0 10 7 10 7a13 13 0 0 1-1.7 2.7M6.6 6.6A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20",
  ban: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM4.9 4.9l14.2 14.2",
  trash: "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  report: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7",
  copy: "M8 2h8v4H8zM16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2",
  listen: "M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v7M14 20h3",
  about: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  goto: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3",
  mediation: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  tag: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  back: "M19 12H5M12 19l-7-7 7-7",
  close: "M18 6L6 18M6 6l12 12",
};

/**
 * Ícone de traço da folha ⋯ (decorativo: o nome acessível vem do texto do item).
 *
 * @param {string} name Chave de {@link ICON_PATHS}.
 * @returns {string} HTML do `<svg>`.
 */
function icon(name) {
  return `<svg class="post-more-sheet-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${escapeHtml(ICON_PATHS[name] ?? "")}"/></svg>`;
}

/** Dados do item de citar: o que o tratador de citação do feed lê. */
function quoteData(c) {
  return { id: c.postId, title: c.title, author: c.authorName, handle: c.authorHandle, body: (c.body || c.title || "").slice(0, 280), url: c.externalUrl };
}

/** Dados do item de copiar em Markdown: o que o tratador de cópia lê. */
function copyMdData(c) {
  return { id: c.postId, title: c.title, body: c.body, author: c.authorName, handle: c.authorHandle };
}

/** Dados do item que o tratador global localiza só pelo id do post. */
const idData = (c) => ({ id: c.postId });

/** Seguir vale para outra pessoa da Vox: nem a própria conta, nem rede externa, nem a conta oficial. */
const canFollow = (c) => Boolean(c.authorRoute) && !c.isOwn && !c.isExternal && !isWelcomeRouteId(c.authorRoute);

/**
 * Cada item do menu: ação, grupo, rótulo e quando aparece. Com `cls` e `data`, o item leva a classe e os dados que o
 * tratador global da ação já lê (e que o portão de quem não entrou vigia).
 */
const CATALOG = [
  { action: "edit", group: "main", label: () => "Editar", when: (c) => c.canEdit && c.entered, cls: "btn-post-edit", data: idData },
  { action: "quote", group: "main", label: () => "Citar e debater na Vox", when: (c) => c.isExternal && c.entered && !c.isOwn, cls: "btn-quote-external", data: quoteData },
  { action: "star", group: "main", label: (c) => (social.isStarred(c.postId) ? "Tirar a estrela" : "Dar estrela"), when: (c) => c.entered, cls: "btn-star", data: (c) => ({ id: c.postId, count: "0" }) },
  { action: "follow", icon: "about", group: "main", label: (c) => (social.isWatching(c.authorRoute) ? "Deixar de seguir" : "Seguir"), when: canFollow, cls: "btn-watch-profile", data: (c) => ({ route: c.authorRoute }) },
  { action: "zap", group: "main", label: () => "Apoiar com Pix", when: (c) => Boolean(c.pix) && !c.isOwn && !c.isExternal },
  { action: "copy-link", icon: "link", group: "main", label: () => "Copiar link" },
  { action: "blur-post", icon: "blur", group: "main", label: (c) => (moderation.isPostBlurredLocally(c.postId) ? "Mostrar novamente" : "Borrar só aqui") },
  { action: "quarantine", icon: "ban", group: "main", label: (c) => (moderation.isPostQuarantined(c.postId) ? "Tirar da quarentena local" : moderation.QUARANTINE_ACTION_LABEL) },
  { action: "delete", icon: "trash", group: "main", label: () => "Apagar", when: (c) => c.canEdit && c.entered, cls: "btn-post-delete", danger: true, data: idData },
  { action: "report", group: "main", label: () => "Denunciar", when: (c) => !c.isOwn, danger: true },
  { action: "copy-md", icon: "copy", group: "more", label: () => "Copiar como Markdown", cls: "btn-copy-md", data: copyMdData },
  { action: "listen", group: "more", label: (c) => (isSpeakingPost(c.postId) ? "Parar leitura" : "Ouvir post") },
  { action: "qr", group: "more", label: () => "QR deste link" },
  { action: "about", group: "more", label: () => "Sobre esta conta", when: (c) => Boolean(c.authorRoute) },
  { action: "goto", group: "more", label: () => "Ir para a publicação" },
  { action: "mediation", group: "more", label: () => "Pedir mediação", when: (c) => !c.isOwn && c.entered },
  { action: "tag", group: "more", label: () => "Marcar pessoas", when: (c) => c.isOwn && c.hasImage },
];

/**
 * Itens do menu ⋯ para esta publicação e este leitor, na ordem em que aparecem. Quem ainda não entrou (visitante) não
 * vê o que escreve ou precisa de conta (estrela, citar, editar, apagar, mediação).
 *
 * @param {object} ctx Contexto: `postId`, `isOwn`, `canEdit`, `isExternal`, `hasImage`, `pix`, `authorRoute`, `entered` e textos.
 * @returns {Array<{action: string, group: "main"|"more", icon: string, label: string, cls: string, danger: boolean, data: object}>}
 */
export function postMenuItems(ctx) {
  return CATALOG.filter((i) => !i.when || i.when(ctx)).map((i) => ({
    action: i.action,
    group: i.group,
    icon: i.icon || i.action,
    label: i.label(ctx),
    cls: i.cls || "",
    danger: Boolean(i.danger),
    data: i.data ? i.data(ctx) : {},
  }));
}

/**
 * HTML de um item: botão com alvo de 44 px, ícone e texto; mantém a classe do tratador global, se houver.
 *
 * @param {ReturnType<typeof postMenuItems>[number]} it Item.
 * @returns {string}
 */
function itemHtml(it) {
  const data = Object.entries(it.data).map(([k, v]) => ` data-${k}="${escapeHtml(String(v ?? ""))}"`).join("");
  const cls = `post-more-sheet-item${it.danger ? " post-more-sheet-item--destructive" : ""}${it.cls ? ` ${it.cls}` : ""}`;
  return `<button type="button" class="${escapeHtml(cls)}" data-action="${escapeHtml(it.action)}"${data}>${icon(it.icon)}<span>${escapeHtml(it.label)}</span></button>`;
}

/**
 * Botão de navegação interna da folha ("Mais…" e "Voltar").
 *
 * @param {"more"|"back"} action Ação.
 * @param {string} text Texto visível.
 * @returns {string}
 */
function navItemHtml(action, text) {
  return `<button type="button" class="post-more-sheet-item" data-action="${escapeHtml(action)}">${icon(action)}<span>${text}</span></button>`;
}

/**
 * Conteúdo da folha ⋯: cabeçalho com Fechar, o grupo principal (com "Mais…") e o grupo secundário, escondido.
 *
 * @param {object} ctx Contexto da publicação (ver {@link postMenuItems}).
 * @returns {string} HTML interno do painel.
 */
export function renderPostMenuHtml(ctx) {
  const items = postMenuItems(ctx);
  const of = (g) => items.filter((i) => i.group === g).map(itemHtml).join("");
  return `<div class="post-more-sheet-head"><span class="post-more-sheet-title">Opções</span><button type="button" class="post-more-sheet-close" data-action="cancel" aria-label="Fechar">${icon("close")}</button></div>
    <div class="post-more-sheet-group" data-group="main">${of("main")}${navItemHtml("more", "Mais…")}</div>
    <div class="post-more-sheet-group" data-group="more" hidden>${navItemHtml("back", "Voltar")}${of("more")}</div>`;
}
/**
 * Localiza o cartão `.post` correspondente ao `postId` no DOM atual.
 *
 * @param {string} postId Id do post.
 * @returns {HTMLElement|null} Elemento do cartão ou `null` quando indisponível.
 */
function findPostCard(postId) {
  if (!postId || typeof document === "undefined") return null;
  const target = document.querySelector?.(`[data-post-id="${postId}"], [data-id="${postId}"]`);
  return target?.closest?.(".post") || target || null;
}

/**
 * Aplica ou remove o borrão local no cartão já na tela: classe, atributo, `inert` do corpo e a faixa com o botão de mostrar.
 *
 * @param {string} postId Id do post.
 * @param {boolean} blurred Se o borrão local deve ficar ativo.
 * @returns {boolean} `true` se o cartão foi encontrado e atualizado.
 */
export function applyLocalBlurStateToCard(postId, blurred) {
  const card = findPostCard(postId);
  if (!card) return false;
  card.classList?.toggle?.("is-locally-blurred", Boolean(blurred));
  if (blurred) {
    card.setAttribute?.("data-locally-blurred", "true");
  } else {
    card.removeAttribute?.("data-locally-blurred");
  }
  const body = card.querySelector?.(".post-content-body");
  card.querySelector?.("[data-local-blur-banner]")?.remove();
  if (body) {
    body.inert = Boolean(blurred);
    if (blurred) body.parentNode.insertAdjacentHTML("afterbegin", renderLocalBlurBanner(postId));
  }
  return true;
}

/**
 * Ação local de 1 toque para borrar/ocultar ou revelar um post apenas neste aparelho (sem tocar servidor/relay).
 *
 * @param {string} postId Id do post.
 * @param {"blur-post"|"unblur-post"|""} [action=""] Ação explícita ou alternância automática.
 * @returns {{ ok: boolean, blurred: boolean, localOnly: true }} Resultado da operação local.
 */
export function toggleBlurPostFromMenu(postId, action = "") {
  if (!postId) return { ok: false, blurred: false, localOnly: true };
  const shouldUnblur = action === "unblur-post"
    || (!action && moderation.isPostBlurredLocally(postId));
  const ok = shouldUnblur
    ? moderation.unblurPostLocally(postId)
    : moderation.blurPostLocally(postId);
  const blurred = !shouldUnblur;
  applyLocalBlurStateToCard(postId, blurred);
  share.showToast(
    blurred
      ? "Post borrado/oculto só neste aparelho."
      : "Borrão local removido deste aparelho."
  );
  return { ok, blurred, localOnly: true };
}

/**
 * Abre modal Pix para apoiar o autor quando há chave no contexto.
 *
 * @param {object} ctx Deve incluir `pix` e metadados de exibição.
 * @returns {void}
 */
export function apoiarFromMenu(ctx) {
  if (!ctx.pix) {
    share.showToast("Autor sem chave Pix informada.");
    return;
  }
  openZapModal({ pixKey: ctx.pix, authorName: ctx.title || "Autor", title: ctx.title || "" });
}

/**
 * Entra no modo marcar pessoas quando o post é próprio e tem imagem.
 *
 * @param {object} ctx Contexto com `postId`, `isOwn`, `hasImage`.
 * @returns {void}
 */
export function marcarFromMenu(ctx) {
  if (!ctx.isOwn || !ctx.hasImage) return;
  beginTagMode(ctx.postId);
}

/**
 * Extrai título e corpo a partir do contexto ou busca no DOM da publicação.
 *
 * @param {object} ctx Contexto com `postId`, `title` e opcionalmente `body`.
 * @returns {{ title: string, body: string }} Textos resolvidos.
 */
function resolveContextText(ctx) {
  const title = ctx.title || "";
  let body = ctx.body || "";
  if (!body && typeof document !== "undefined") {
    const el = document.querySelector(`[data-post-id="${ctx.postId}"], [data-id="${ctx.postId}"]`);
    const card = el?.closest(".post");
    const copyBtn = card?.querySelector(".btn-copy-md");
    body = copyBtn?.dataset.body || card?.querySelector(".post-body")?.textContent?.trim() || "";
  }
  return { title, body };
}

/**
 * Alterna a leitura em voz alta do post a partir do menu e emite toast com o status.
 *
 * @param {object} ctx Contexto com `postId`, `title` e opcionalmente `body`.
 * @returns {boolean} `true` se a ação foi executada com sucesso.
 */
export function ouvirFromMenu(ctx) {
  if (!ctx?.postId) return false;
  const { title, body } = resolveContextText(ctx);
  const result = togglePostSpeech({ postId: ctx.postId, title, body });
  if (!result.ok) {
    if (result.reason === "unsupported") {
      share.showToast("Leitura em voz alta não suportada neste aparelho.", "error");
    } else if (result.reason === "empty") {
      share.showToast("Publicação sem texto para leitura.", "info");
    } else {
      share.showToast("Não foi possível iniciar a leitura.", "error");
    }
    return false;
  }
  share.showToast(result.speaking ? "Lendo publicação em voz alta…" : "Leitura interrompida.");
  return true;
}
