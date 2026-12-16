/**
 * @file Menu ⋯ único das publicações (`#post-more-sheet`): folha de baixo com as ações do post (Enviar, Salvar, Estrela,
 * Copiar link, Borrar, Quarentena, Denunciar, e as de autoria no post próprio), a ordem e o que aparece variando por
 * tipo de post e por quem lê (visitante sem conta só vê o que um visitante pode).
 *
 * Uma única folha por página, criada sob demanda; o conteúdo é montado a cada abertura. Enquanto aberta: `role="dialog"`,
 * foco preso, resto da página `inert`, Esc e toque no véu fecham e o foco volta ao botão ⋯.
 *
 * @module app/post-more-menu
 * @see client/js/report.js
 */

import * as share from "../share.js";
import { openQrUrlSheet } from "../qr-url.js";
import * as mod from "../moderation.js";
import {
  renderPostMenuHtml,
  toggleSaveFromMenu,
  toggleBlurPostFromMenu,
  apoiarFromMenu,
  marcarFromMenu,
  ouvirFromMenu,
} from "./post-more-actions.js";
import { getActiveUser, shareTopicUnlessQuarantined, toggleQuarantineById } from "./context.js";
import { createFocusTrap } from "../render/focus-trap.js";

const SHEET_ID = "post-more-sheet";

/**
 * Cria a folha do menu "mais" do post se ainda não existe e devolve a raiz.
 *
 * @returns {HTMLElement}
 */
function ensurePostMoreSheet() {
  let root = document.getElementById(SHEET_ID);
  if (root) return root;
  root = document.createElement("div");
  root.id = SHEET_ID;
  root.className = "post-more-sheet modal-overlay modal-sheet";
  root.hidden = true;
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Mais opções da publicação");
  root.innerHTML = '<div class="post-more-sheet-panel" role="document"></div>';
  document.body.appendChild(root);
  return root;
}

let activeContext = null;
let lastOpener = null;
let wired = false;
/** Diz se a pessoa já entrou (conta e pacto). Sem a ligação do boot, vale como visitante: o menu mostra menos, nunca mais. */
let entryProbe = () => false;
/** Irmãos da folha que receberam `inert` na abertura (só estes voltam ao normal no fechamento). */
let inertSiblings = [];
/** @type {ReturnType<typeof createFocusTrap>|null} */
let sheetTrap = null;

/**
 * Deixa o resto da página `inert` enquanto a folha está aberta (leitor de tela e Tab não saem dela) e desfaz no fechamento.
 *
 * @param {HTMLElement} sheet Raiz da folha.
 * @param {boolean} on Ligar.
 * @returns {void}
 */
function setBackgroundInert(sheet, on) {
  if (on) {
    inertSiblings = [...document.body.children].filter((el) => el !== sheet && el.setAttribute && !el.hasAttribute("inert"));
    inertSiblings.forEach((el) => el.setAttribute("inert", ""));
    return;
  }
  inertSiblings.forEach((el) => el.removeAttribute("inert"));
  inertSiblings = [];
}

/**
 * Abre ou fecha a folha do menu e ajusta os atributos de acessibilidade.
 *
 * @param {HTMLElement} sheet Raiz da folha.
 * @param {boolean} open Aberta.
 */
function setSheetOpen(sheet, open) {
  if (open) {
    sheet.hidden = false;
    sheet.classList.add("is-open");
    sheet.setAttribute("aria-hidden", "false");
    document.body.classList.add("post-more-sheet-open");
    setBackgroundInert(sheet, true);
  } else {
    setBackgroundInert(sheet, false);
    sheet.hidden = true;
    sheet.classList.remove("is-open");
    sheet.setAttribute("aria-hidden", "true");
    document.body.classList.remove("post-more-sheet-open");
  }
}

/**
 * Monta o link permanente do post.
 *
 * @param {string} topicId Identificador do tópico.
 * @returns {string}
 */
function postPermalink(topicId) {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://yurikayel.github.io/vox";
  const path =
    typeof window !== "undefined" && window.location?.pathname ? window.location.pathname : "/vox/";
  return `${origin}${path}#/t/${encodeURIComponent(topicId)}`;
}

/**
 * Fecha o menu, esquece a publicação aberta e devolve o foco a quem abriu. Sem efeito se já está fechado.
 *
 * @returns {void}
 */
export function closePostMoreMenu() {
  const sheet = document.getElementById(SHEET_ID);
  if (!sheet?.classList.contains("is-open")) return;
  setSheetOpen(sheet, false);
  activeContext = null;
  lastOpener = null;
  sheetTrap?.deactivate();
}

/**
 * Abre o menu para uma publicação e põe o foco no primeiro item.
 *
 * @param {{postId: string, communityId?: string, authorRoute?: string, title?: string, entered?: boolean}} ctx Publicação e contexto; sem `postId`, nada acontece. `entered` omitido vale o que o boot ligou.
 * @param {HTMLElement|null} [openerEl] Botão que abriu, para devolver o foco ao fechar.
 * @returns {void}
 */
export function openPostMoreMenu(ctx, openerEl) {
  if (!ctx?.postId) return;
  const sheet = ensurePostMoreSheet();
  activeContext = { entered: entryProbe(), ...ctx };
  lastOpener = openerEl instanceof HTMLElement ? openerEl : null;
  sheet.querySelector(".post-more-sheet-panel").innerHTML = renderPostMenuHtml(activeContext);
  setSheetOpen(sheet, true);
  if (!sheetTrap) sheetTrap = createFocusTrap(sheet);
  sheetTrap.activate({ returnFocus: lastOpener ?? document.activeElement });
  sheet.querySelector(".post-more-sheet-item")?.focus();
}

/**
 * Trata as ações locais da folha (ouvir, salvar, borrar, apoiar, marcar, quarentena); devolve se tratou.
 *
 * @param {string} action Ação escolhida.
 * @param {object} ctx Contexto do post aberto.
 * @returns {boolean}
 */
function onLocalSheetAction(action, ctx) {
  const run = {
    "blur-post": () => toggleBlurPostFromMenu(ctx.postId),
    listen: () => ouvirFromMenu(ctx),
    save: () => toggleSaveFromMenu(ctx.postId),
    zap: () => apoiarFromMenu(ctx),
    tag: () => marcarFromMenu(ctx),
    quarantine: () => toggleQuarantineById(ctx.postId, ctx.card),
  }[action];
  run?.();
  return Boolean(run);
}

/**
 * Copia o link do post para a área de transferência.
 *
 * @param {string} postId Post.
 */
async function copyPostLink(postId) {
  const url = postPermalink(postId);
  try {
    await navigator.clipboard.writeText(url);
    share.showToast("Link copiado!");
  } catch {
    share.showToast("Não foi possível copiar o link.", "error");
  }
}

/**
 * Abre o QR do link do post, exceto se estiver em quarentena.
 *
 * @param {object} ctx Contexto do post aberto.
 */
function handleQrAction(ctx) {
  if (!mod.canEchoPost(ctx.postId)) {
    share.showToast(mod.QUARANTINE_HINT);
    return;
  }
  openQrUrlSheet(share.topicShareUrl(ctx.postId));
}

/**
 * Trata as ações de navegação, envio e cópia de link da folha; devolve se tratou.
 *
 * @param {string} action Ação escolhida.
 * @param {object} ctx Contexto do post aberto.
 * @returns {Promise<boolean>}
 */
async function onNavigationOrShareAction(action, ctx) {
  if (action === "about" && ctx.authorRoute) {
    window.location.hash = `#/u/${encodeURIComponent(ctx.authorRoute)}`;
    return true;
  }
  if (action === "goto") {
    window.location.hash = `#/t/${encodeURIComponent(ctx.postId)}`;
    return true;
  }
  if (action === "share") {
    shareTopicUnlessQuarantined({ title: ctx.title || "Post na Vox", topicId: ctx.postId, author: ctx.authorName || "", body: (ctx.body || "").slice(0, 200), communityId: ctx.communityId || "" });
    return true;
  }
  if (action === "copy-link") {
    await copyPostLink(ctx.postId);
    return true;
  }
  if (action === "qr") {
    handleQrAction(ctx);
    return true;
  }
  return false;
}

const SENT = new Set(["delivered", "queued-relay", "pending-retry"]);

/** PM-83 lote E — com a flag, o pedido vai ao moderador natural de cada parte. Devolve true se mandou. */
async function mediateByNaturalModerators(self, request) {
  const { naturalModLabOn } = await import("./natural-mod-flow.js");
  if (!self || !naturalModLabOn()) return false;
  const { requestMediation } = await import("./mediation-dm.js");
  const sent = (await requestMediation(self, request).catch(() => [])).filter((r) => SENT.has(r.status));
  if (!sent.length) return false;
  share.showToast(`Pedido de mediação enviado a ${sent.length === 1 ? "1 moderador natural" : `${sent.length} moderadores naturais`}, por mensagem cifrada. Nada foi arquivado.`);
  return true;
}

/** Lote 3 — leva à conversa com a moderação da comunidade do post, com o cartão do post. */
async function openMediation(ctx) {
  const [{ resolveModeratorRoute }, { buildMediationDmHash }] = await Promise.all([
    import("./report-flow.js"), import("../report.js"),
  ]);
  const { communityId, moderator } = await resolveModeratorRoute(ctx.postId, ctx.communityId || "");
  const self = await getActiveUser().catch(() => "");
  if (await mediateByNaturalModerators(self, { postId: ctx.postId, communityId, target: ctx.authorRoute || "" })) return;
  if (!moderator || moderator === self) {
    share.showToast(moderator ? "Você modera esta comunidade." : "Esta publicação não tem moderação conhecida no seu aparelho.");
    return;
  }
  location.hash = buildMediationDmHash(moderator, { postId: ctx.postId, communityId });
}

/**
 * Fecha o menu e executa a ação escolhida sobre o post aberto. Itens com classe de tratador global (editar, apagar,
 * estrela, citar, copiar em Markdown) só fecham aqui: o clique segue para o tratador de sempre.
 *
 * @param {string} action Ação escolhida.
 */
async function onSheetAction(action) {
  const ctx = activeContext;
  closePostMoreMenu();
  if (!ctx) return;
  if (onLocalSheetAction(action, ctx)) return;
  if (await onNavigationOrShareAction(action, ctx)) return;
  if (action === "report") {
    const { openReportFlow } = await import("./report-flow.js");
    openReportFlow(ctx);
  } else if (action === "mediation") await openMediation(ctx);
}

/**
 * Texto do post a partir do botão ou do corpo do cartão.
 *
 * @param {HTMLElement} openBtn Botão que abriu o menu.
 * @returns {string}
 */
function extractPostText(openBtn) {
  if (openBtn.dataset.body) return openBtn.dataset.body;
  return openBtn.closest(".post")?.querySelector(".post-body")?.textContent?.trim() || "";
}

/**
 * Lê do botão ⋯ o contexto da publicação.
 *
 * @param {HTMLElement} openBtn Botão gatilho.
 * @returns {object} Contexto para {@link openPostMoreMenu}.
 */
function contextFromTrigger(openBtn) {
  const d = openBtn.dataset;
  return {
    postId: d.postId || "",
    communityId: d.communityId || "",
    authorRoute: d.authorRoute || "",
    authorName: d.authorName || "",
    authorHandle: d.authorHandle || "",
    externalUrl: d.externalUrl || "",
    title: d.title || "",
    body: extractPostText(openBtn),
    isOwn: d.isOwn === "1",
    canEdit: d.canEdit === "1",
    isExternal: d.isExternal === "1",
    hasImage: d.hasImage === "1",
    pix: d.pix || "",
    card: openBtn.closest("article.post"),
  };
}

/**
 * Abre o menu "mais" a partir do botão gatilho.
 *
 * @param {HTMLElement} openBtn Botão gatilho.
 * @param {Event} e Clique.
 */
function handlePostMoreMenuTriggerClick(openBtn, e) {
  e.preventDefault();
  e.stopPropagation();
  openPostMoreMenu(contextFromTrigger(openBtn), openBtn);
}

/**
 * Alterna entre o grupo principal e o "Mais…" da folha e leva o foco ao primeiro item do grupo que ficou à vista.
 *
 * @param {HTMLElement} sheet Raiz da folha.
 * @param {boolean} showMore Mostrar o grupo secundário.
 */
function showSheetGroup(sheet, showMore) {
  sheet.querySelector('[data-group="main"]').hidden = showMore;
  const more = sheet.querySelector('[data-group="more"]');
  more.hidden = !showMore;
  (showMore ? more : sheet.querySelector('[data-group="main"]')).querySelector(".post-more-sheet-item")?.focus();
}

/**
 * Trata o clique no documento: gatilho do menu ou ação dentro da folha.
 *
 * @param {Event} e Clique delegado.
 * @returns {*}
 */
function handlePostMoreMenuDocumentClick(e) {
  const openBtn = e.target.closest(".btn-post-more-menu");
  if (openBtn) return handlePostMoreMenuTriggerClick(openBtn, e);

  const sheet = e.target.closest(`#${SHEET_ID}`);
  if (!sheet?.classList.contains("is-open")) return;
  if (e.target === sheet) {
    e.preventDefault();
    return closePostMoreMenu();
  }
  const item = e.target.closest("[data-action]");
  if (!item) return;
  e.preventDefault();
  const action = item.dataset.action || "cancel";
  if (action === "cancel") return closePostMoreMenu();
  if (action === "more" || action === "back") return showSheetGroup(sheet, action === "more");
  void onSheetAction(action);
}

/**
 * Liga o menu ⋯ (idempotente): cliques no gatilho e na folha, e Esc.
 *
 * @param {{hasEntered?: () => boolean}} [options] `hasEntered` diz se a pessoa já entrou; sem ele, vale visitante.
 * @returns {void}
 */
export function attachPostMoreMenuHandlers({ hasEntered } = {}) {
  if (hasEntered) entryProbe = hasEntered;
  if (wired) return;
  wired = true;
  document.addEventListener("click", handlePostMoreMenuDocumentClick);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.getElementById(SHEET_ID)?.classList.contains("is-open")) {
      e.preventDefault();
      closePostMoreMenu();
    }
  });
}
