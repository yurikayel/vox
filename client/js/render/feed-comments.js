/**
 * @file Comentários em fio, o campo de escrever (desenho e estado visual) e formatação Markdown para compartilhamento.
 *
 * @module render/feed-comments
 */
import * as social from "../social.js";
import * as hashtags from "../hashtags.js";
import { escapeHtml, formatIsoTimestamp, resolvePostAuthorLabels, renderAvatarHtml } from "./util.js";
import { flattenReplyThread } from "../reply-thread.js";
import { formatPostAge, formatPtBrDateTimeFull } from "../shared/date-format.js";

/** Limite de letras de um comentário. */
const COMMENT_MAX = 500;
/** Letras a partir das quais o contador aparece (90% do limite). */
const COUNT_FROM = COMMENT_MAX * 0.9;
/** Quantos comentários cada toque em "Ver os outros" mostra. */
const MORE_STEP = 20;
/** Comentários à vista ao abrir; o resto vem por "Ver os outros". */
const FIRST_COMMENTS = 4;
/** Traço (24×24) do coração, o mesmo na barra do post e no comentário. */
export const HEART_PATH = "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z";

/**
 * Copia o post como citação Markdown para compartilhar fora da Vox.
 * @param {object|null} post Publicação com `id`, título, corpo e autor.
 * @returns {string} Bloco Markdown ou `""` se `post` for nulo.
 */
export function formatPostMarkdown(post) {
  if (!post) return "";
  const author = post.author || post.owner || "";
  const { authorDisplay, authorHandle } = resolvePostAuthorLabels(author, {
    authorDisplay: post.authorDisplay,
    authorHandle: post.authorHandle,
    isOwnLocalPost: post.isOwnLocalPost,
  });
  const title = post.title ? `> **${post.title}**\n>\n` : "";
  const body = post.body || "";
  const host = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://yurikayel.github.io/vox";
  const url = `${host}/#/t/${encodeURIComponent(post.id)}`;
  return `> **${authorDisplay}** (@${authorHandle}) · *Vox*\n>\n${title}> ${body}\n>\n> Ver na Vox: ${url}`;
}

/**
 * ID estável do painel de comentários para `aria-controls`.
 * @param {string} topicId ID do tópico.
 * @returns {string} Identificador DOM sanitizado.
 */
export function commentsPanelId(topicId) {
  return `post-comments-${String(topicId || "").replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/**
 * Só texto passa: campo de outro tipo, vindo de fora, vira vazio.
 * @param {unknown} v Valor recebido.
 * @returns {string}
 */
function asText(v) {
  return typeof v === "string" ? v : "";
}

/**
 * Hora do comentário: curta para os olhos (`2 h`, `3 d`, `12 nov`), por extenso para leitor de tela.
 * @param {unknown} ts Instantâneo em ms.
 * @returns {string} HTML de `<time>`, ou `""` sem data válida.
 */
export function renderCommentTime(ts) {
  const age = formatPostAge(ts);
  if (!age) return "";
  const full = escapeHtml(formatPtBrDateTimeFull(ts));
  return `<time class="post-comment-time" datetime="${formatIsoTimestamp(ts)}" title="${full}"><span aria-hidden="true">${age}</span><span class="sr-only">${full}</span></time>`;
}

/**
 * Botão "Responder" de um comentário. Não abre outro campo: aponta o campo do post para esta pessoa.
 * @param {string} commentId Comentário a responder.
 * @param {string} name Nome exibido de quem escreveu.
 * @param {string} [cls=""] Classe extra.
 * @returns {string}
 */
export function renderCommentReplyBtn(commentId, name, cls = "") {
  return `<button type="button" class="post-comment-action btn-comment-reply${cls ? ` ${cls}` : ""}" data-comment-id="${escapeHtml(commentId)}" data-name="${escapeHtml(name)}" aria-label="Responder a ${escapeHtml(name)}">Responder</button>`;
}

/**
 * Botão de curtir o comentário com a contagem atual (zero não aparece).
 *
 * @param {object} r
 * @returns {string}
 */
function renderCommentReactBtn(r) {
  const base = Number(r.reactionsCount) || 0;
  const reacted = social.isCommentReacted(r.id);
  const count = social.getCommentReactCount(r.id, base);
  return `<button type="button" class="post-comment-action btn-comment-react${reacted ? " active" : ""}" data-id="${escapeHtml(r.id)}" data-count="${base}" aria-pressed="${reacted}"><svg class="icon-heart" width="13" height="13" viewBox="0 0 24 24" fill="${reacted ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${HEART_PATH}"/></svg><span class="sr-only">Curtir comentário</span> <span class="action-count count-comment-reacts"${count > 0 ? "" : " hidden"}>${count > 0 ? count : ""}</span></button>`;
}

/**
 * HTML de um comentário, com as respostas dele num recuo só.
 * @param {object} r Comentário ou resposta.
 * @param {string} topicId Tópico; sem ele não há "Responder".
 * @param {string} nestedHtml Respostas já desenhadas.
 * @returns {string}
 */
function inlineReplyHtml(r, topicId, nestedHtml) {
  const author = asText(r.author) || asText(r.owner);
  const { authorDisplay: name } = resolvePostAuthorLabels(author, {
    authorDisplay: asText(r.authorDisplay),
    authorHandle: asText(r.authorHandle),
    isOwnLocalPost: r.isOwnLocalPost,
  });
  const href = `#/u/${encodeURIComponent(author)}`;
  const id = escapeHtml(r.id);
  const time = renderCommentTime(r.ts);
  return `
    <li class="post-comment-item" id="inline-reply-${id}" data-comment-id="${id}" role="listitem">
      <a class="avatar-link" href="${href}" tabindex="-1" aria-hidden="true">${renderAvatarHtml(author, name, "sm", asText(r.authorAvatar))}</a>
      <div class="post-comment-body">
        <div class="post-comment-meta"><a class="post-author" href="${href}">${escapeHtml(name)}</a>${time ? `<span class="post-comment-sep" aria-hidden="true">·</span>${time}` : ""}</div>
        <p class="reply-body">${hashtags.linkifyHashtags(escapeHtml(asText(r.body)))}</p>
        <div class="post-comment-actions">${renderCommentReactBtn(r)}${topicId ? renderCommentReplyBtn(r.id, name) : ""}</div>
        ${nestedHtml}
      </div>
    </li>`;
}

/**
 * Um comentário da lista. Se o dado de fora não serve, devolve vazio e a lista segue sem ele.
 * @param {object} r Comentário ou resposta.
 * @param {object} [options={}]
 * @param {string} [options.topicId=""] Tópico; sem ele não há "Responder".
 * @param {string} [options.nestedHtml=""] Respostas já desenhadas.
 * @returns {string} HTML de `<li class="post-comment-item">`, ou `""`.
 */
export function renderInlineReplyItem(r, { topicId = "", nestedHtml = "" } = {}) {
  try {
    return inlineReplyHtml(r, topicId, nestedHtml);
  } catch {
    return "";
  }
}

/**
 * Texto do link que mostra mais comentários.
 * @param {number} hiddenCount Quantos ainda estão ocultos.
 * @returns {string}
 */
function moreCommentsLabel(hiddenCount) {
  return hiddenCount === 1 ? "Ver mais 1 comentário" : `Ver os outros ${hiddenCount} comentários`;
}

/**
 * Lista de comentários em fio: mais antigos primeiro, um recuo só, quatro à vista.
 * @param {object[]} [replies=[]] Respostas brutas.
 * @param {object} [options={}]
 * @param {string} [options.topicId=""] ID do tópico.
 * @returns {string} HTML da área `.post-comments-feed`.
 */
export function renderCommentList(replies = [], { topicId = "" } = {}) {
  const threads = [];
  for (const { reply, depth } of flattenReplyThread(replies)) {
    if (depth && threads.length) threads.at(-1).kids.push(reply);
    else threads.push({ top: reply, kids: [] });
  }
  let count = 0;
  const draw = (r, nestedHtml = "", at = count) => {
    const html = renderInlineReplyItem(r, { topicId, nestedHtml });
    return at < FIRST_COMMENTS ? html : html.replace('<li class="post-comment-item"', "$& hidden");
  };
  const items = threads.map(({ top, kids }) => {
    const topAt = count++;
    const nested = kids.map((k) => draw(k, "", count++)).join("");
    return draw(top, nested && `<ul class="post-comment-nested-list" role="list">${nested}</ul>`, topAt) || nested;
  }).join("");
  if (!items) return `<div class="post-comments-feed"><p class="post-comments-empty">Nenhum comentário ainda.</p></div>`;
  const rest = count - FIRST_COMMENTS;
  const more = rest > 0 ? `<button type="button" class="btn-comments-more">${moreCommentsLabel(rest)}</button>` : "";
  return `<div class="post-comments-feed"><ul class="post-comment-list" role="list">${items}</ul>${more}</div>`;
}

/**
 * O campo de comentário do post: um só, que também responde a um comentário quando a pessoa toca em "Responder".
 *
 * @param {string} topicId Tópico.
 * @param {string} commId Comunidade (pode ser vazia).
 * @param {object} [options={}]
 * @param {boolean} [options.collapsed=false] Nasce fechado (tela do tópico).
 * @returns {string} HTML do `<form>`.
 */
export function renderCommentComposer(topicId, commId, { collapsed = false } = {}) {
  const id = `${commentsPanelId(topicId)}-form`;
  const close = collapsed ? `<button type="button" class="post-comment-link btn-topic-reply-close">Fechar</button>` : "";
  return `
    <form class="post-comment-composer" id="${id}" data-topic="${escapeHtml(topicId)}" data-comm="${escapeHtml(commId || "")}" novalidate${collapsed ? " hidden" : ""}>
      <p class="post-comment-target" hidden>Respondendo a <strong class="post-comment-target-name"></strong> · <button type="button" class="post-comment-link btn-comment-reply-cancel" aria-label="Cancelar resposta a esta pessoa">cancelar</button></p>
      <div class="post-comment-write">
        <span class="post-comment-me" aria-hidden="true" hidden></span>
        <textarea class="post-comment-input" rows="1" maxlength="${COMMENT_MAX}" placeholder="Escreva um comentário" aria-label="Escreva um comentário" aria-describedby="${id}-erro"></textarea>
        <button type="submit" class="post-comment-link btn-inline-reply" disabled>Publicar</button>
      </div>
      <p class="post-comment-count" aria-hidden="true" hidden></p>${close}
      <p class="post-comment-error" id="${id}-erro" role="alert" hidden></p>
      <span class="sr-only post-comment-limit" role="status"></span>
    </form>`;
}

/**
 * Painel de comentários do cartão (fora do hero de mídia, nunca sobre a foto).
 * @param {string} topicId ID do tópico.
 * @param {string} [commId=""] Comunidade associada.
 * @param {object} [options={}]
 * @param {object[]} [options.replies=[]] Respostas a listar.
 * @param {boolean} [options.expanded=false] Se o painel abre expandido.
 * @param {string} [options.prefaceHtml=""] Aviso antes da lista (ex.: foto oculta).
 * @returns {string} HTML do container `.post-comments`.
 */
export function renderPostComments(topicId, commId = "", { replies = [], expanded = false, prefaceHtml = "" } = {}) {
  const panelId = commentsPanelId(topicId);
  const openCls = expanded ? " is-open" : "";
  const hid = expanded ? "" : " hidden";
  return `<div class="post-comments post-comments-surface${openCls}" id="${escapeHtml(panelId)}"${hid} role="region" aria-label="Comentários" data-topic="${escapeHtml(topicId)}" data-comm="${escapeHtml(commId)}">${prefaceHtml}${renderCommentList(replies, { topicId })}${renderCommentComposer(topicId, commId)}</div>`;
}

/**
 * Acerta o nome da região ("Comentários, 12") e o link "Ver os outros" com o que está na lista.
 *
 * @param {HTMLElement} panel Painel de comentários.
 * @returns {void}
 */
export function syncPanelCount(panel) {
  const items = [...panel.querySelectorAll(".post-comment-item")];
  panel.setAttribute("aria-label", items.length ? `Comentários, ${items.length}` : "Comentários");
  const more = panel.querySelector(".btn-comments-more");
  const hidden = items.filter((i) => i.hidden).length;
  if (more && hidden) more.textContent = moreCommentsLabel(hidden);
  else more?.remove();
}

/**
 * Mostra mais comentários. Se o link some, o foco vai para o primeiro que apareceu.
 *
 * @param {HTMLElement} btn Link "Ver os outros".
 * @returns {void}
 */
export function showMoreComments(btn) {
  const panel = btn.closest(".post-comments");
  const next = [...panel.querySelectorAll(".post-comment-item")].filter((i) => i.hidden).slice(0, MORE_STEP);
  next.forEach((item) => { item.hidden = false; });
  syncPanelCount(panel);
  if (panel.contains(btn) || !next.length) return;
  next[0].setAttribute("tabindex", "-1");
  next[0].focus();
}

/**
 * Insere uma resposta na lista do painel, sem tocar no campo de escrever. A que já está na lista não entra de novo; sem o
 * pai à mão, entra no fim.
 *
 * @param {HTMLElement} panel Painel de comentários.
 * @param {object} reply Resposta a inserir.
 * @returns {void}
 */
export function appendInlineReply(panel, reply) {
  const items = [...panel.querySelectorAll(".post-comment-item")]; // comparar o id, e não montar seletor com ele: vem de fora
  if (items.some((i) => i.dataset.commentId === reply.id)) return;
  const html = renderInlineReplyItem(reply, { topicId: panel.dataset.topic || "" });
  if (!html) return;
  const parent = items.find((i) => i.dataset.commentId === reply.parentId);
  if (parent) {
    appendUnderThread(parent, html);
  } else {
    const feed = panel.querySelector(".post-comments-feed");
    if (feed && !panel.querySelector(".post-comment-list")) feed.innerHTML = `<ul class="post-comment-list" role="list"></ul>`;
    panel.querySelector(".post-comment-list")?.insertAdjacentHTML("beforeend", html);
  }
  syncPanelCount(panel);
}

/**
 * Põe a resposta no fim do fio do comentário (um recuo só).
 *
 * @param {HTMLElement} parent Comentário respondido.
 * @param {string} html Resposta desenhada.
 * @returns {void}
 */
function appendUnderThread(parent, html) {
  const own = parent.closest(".post-comment-nested-list");
  if (own) {
    own.insertAdjacentHTML("beforeend", html);
    return;
  }
  const nested = parent.querySelector(".post-comment-nested-list");
  if (nested) nested.insertAdjacentHTML("beforeend", html);
  else parent.querySelector(".post-comment-body")?.insertAdjacentHTML("beforeend", `<ul class="post-comment-nested-list" role="list">${html}</ul>`);
}

/**
 * Campo de texto do formulário de comentário.
 *
 * @param {HTMLFormElement} form Formulário.
 * @returns {HTMLTextAreaElement}
 */
export function fieldOf(form) {
  return form.querySelector(".post-comment-input");
}

/**
 * Atualiza em volta do campo (contador, aviso do limite e botão), sem escrever nele: cursor e acento em composição ficam.
 *
 * @param {HTMLFormElement} form Campo de comentário.
 * @returns {void}
 */
export function syncComposer(form) {
  const { value } = fieldOf(form);
  const btn = form.querySelector(".btn-inline-reply");
  btn.disabled = form.dataset.busy === "1" || form.dataset.gone === "1" || !value.trim();
  btn.textContent = form.dataset.busy === "1" ? "Publicando…" : "Publicar";
  const count = form.querySelector(".post-comment-count");
  count.hidden = value.length < COUNT_FROM;
  count.textContent = `${value.length} / ${COMMENT_MAX}`;
  const full = value.length >= COMMENT_MAX;
  count.classList.toggle("is-full", full);
  const near = count.hidden ? "" : `Perto do limite de ${COMMENT_MAX} letras.`;
  const notice = full ? `Limite de ${COMMENT_MAX} letras atingido.` : near;
  const live = form.querySelector(".post-comment-limit");
  if (live.textContent !== notice) live.textContent = notice; // só na mudança: não fala a cada tecla
}

/**
 * Aponta o campo para um comentário, ou para o post quando `parentId` é vazio.
 *
 * @param {HTMLFormElement} form Campo de comentário.
 * @param {string} parentId Comentário respondido.
 * @param {string} name Nome de quem escreveu.
 * @returns {void}
 */
export function setReplyTarget(form, parentId, name) {
  form.dataset.parent = parentId;
  form.dataset.parentName = name;
  form.querySelector(".post-comment-target").hidden = !parentId;
  form.querySelector(".post-comment-target-name").textContent = name;
  fieldOf(form).setAttribute("aria-label", parentId ? `Responder a ${name}` : "Escreva um comentário");
}

/**
 * Mostra ou limpa o erro junto do campo.
 *
 * @param {HTMLFormElement} form Campo de comentário.
 * @param {string} message Texto; vazio esconde.
 * @returns {void}
 */
export function setComposerError(form, message) {
  const el = form.querySelector(".post-comment-error");
  el.hidden = !message;
  if (el.textContent !== message) el.textContent = message;
  if (message) fieldOf(form).setAttribute("aria-invalid", "true");
  else fieldOf(form).removeAttribute("aria-invalid");
}

/** Campos de comentário à vista: painel aberto num cartão ou campo aberto na tela do tópico. */
const OPEN_FIELDS = ".post-comments.is-open .post-comment-input, .topic-composer .post-comment-composer:not([hidden]) .post-comment-input";

/**
 * Campo em que há alguém escrevendo: o que tem o foco ou o que está à vista com texto não enviado.
 *
 * @returns {HTMLFormElement|null}
 */
function writingForm() {
  const focused = document.activeElement?.closest?.(".post-comment-composer");
  if (focused) return focused;
  const field = [...(document.querySelectorAll(OPEN_FIELDS) || [])].find((f) => String(f.value ?? "").trim());
  return field?.closest(".post-comment-composer") || null;
}

/**
 * Há alguém escrevendo um comentário. A tela que seria redesenhada por uma novidade da rede espera.
 *
 * @returns {boolean}
 */
export function isWritingComment() {
  return Boolean(writingForm());
}

/** Quem espera a pessoa terminar de escrever. @type {() => void} */
let writingListener = () => {};

/**
 * Registra quem quer saber que a pessoa pode ter terminado de escrever (saiu do campo, fechou o painel, publicou).
 *
 * @param {() => void} fn Confere {@link isWritingComment} por conta própria.
 * @returns {void}
 */
export function onWritingMayEnd(fn) {
  writingListener = fn;
}

/**
 * Avisa que a pessoa pode ter terminado de escrever.
 *
 * @returns {void}
 */
export function writingMayEnd() {
  writingListener();
}

/**
 * Autor do cartão, pelo primeiro link de perfil do cabeçalho.
 *
 * @param {HTMLElement} card Cartão ou publicação do tópico.
 * @returns {string} Rota, ou vazio se o cartão não tem link de perfil.
 */
function cardAuthor(card) {
  const link = [...card.querySelectorAll("a")].find((a) => a.getAttribute("href")?.startsWith("#/u/"));
  try {
    return decodeURIComponent(link?.getAttribute("href").slice(4) || "");
  } catch {
    return "";
  }
}

/**
 * Publicações à vista, com o autor e o campo de quem escreve nelas (quando há).
 *
 * @returns {Array<{id: string, author: string, card: HTMLElement, form: HTMLFormElement|null}>}
 */
export function cardsOnScreen() {
  const writing = writingForm();
  const cards = [...document.querySelectorAll("article[data-id]")].map((card) => ({ id: card.dataset.id, author: cardAuthor(card), card, form: writing && card.contains(writing) ? writing : null }));
  const root = document.querySelector("article.topic-root");
  if (root && writing?.closest(".topic-composer")) cards.push({ id: writing.dataset.topic, author: cardAuthor(root), card: root, form: writing });
  return cards;
}

/**
 * Tira da tela uma publicação apagada ou bloqueada. Onde a pessoa escreve entra um aviso no lugar da publicação, e o campo
 * fica intocado, com o texto dela.
 *
 * @param {{card: HTMLElement, form: HTMLFormElement|null}} item Item de {@link cardsOnScreen}.
 * @returns {void}
 */
export function retractCard({ card, form }) {
  if (!form) {
    card.remove();
    return;
  }
  if (form.dataset.gone === "1") return;
  form.dataset.gone = "1";
  for (const part of [...card.children]) if (!part.contains(form)) part.remove();
  card.insertAdjacentHTML("afterbegin", `<p class="post-comment-gone" role="status">Este post não está mais disponível. Não dá para comentar nele, mas seu texto continua no campo para você copiar.</p>`);
  syncComposer(form);
}
