/**
 * @file Comentários nos cartões e na tela do tópico: painel, campo único, rascunho por post e envio.
 * @module app/compose-inline-replies
 */

import * as render from "../render.js";
import * as mock from "../mock.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import * as localAccount from "../identity/index.js";
import { appendInlineReply, fieldOf, setComposerError, setReplyTarget, syncComposer, syncPanelCount, writingMayEnd } from "../render/feed-comments.js";

export { appendInlineReply, showMoreComments } from "../render/feed-comments.js";

/** Comentário começado e não enviado, por conta e post. Vive na memória: sobrevive a trocar de tela, não a fechar o app. @type {Map<string, {text: string, parentId: string, name: string, href: string}>} */
const drafts = new Map();
/** Botão que abriu o campo do tópico, para devolver o foco. @type {WeakMap<object, HTMLElement>} */
const openers = new WeakMap();

/** Rascunhos em envio. Fora do campo, porque quem sai e volta encontra outro campo com o mesmo texto. @type {Set<string>} */
const sending = new Set();

const activeAccount = () => localAccount.getCachedRouteIdSync() || "";
/** O texto é da conta que abriu o campo, mesmo que a ativa mude com ele na tela. */
const draftKey = (form) => `${(form.dataset.account ||= activeAccount())}|${form.dataset.topic}`;
const formNear = (el) => el?.closest(".post-comments, .topic-comments")?.querySelector(".post-comment-composer") || null;

/**
 * Carrega respostas inline de um post (cache local P2P + mock deduplicado).
 * @param {string} topicId ID do tópico.
 * @returns {Promise<object[]>} Lista consolidada de respostas.
 */
export async function loadInlineReplies(topicId) {
  const local = await cacheNode.getLocalPosts({ type: "reply", replyTo: topicId }).catch(() => []);
  const myId = localAccount.getCachedRouteIdSync();
  const myName = localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName || "";
  const seen = new Set();
  const out = [];
  for (const r of local) {
    seen.add(r.id);
    const isOwn = Boolean(myId && r.author === myId);
    out.push({
      ...r,
      isLocalP2p: true,
      isOwnLocalPost: isOwn,
      authorDisplay: r.authorDisplay || (isOwn ? myName : ""),
    });
  }
  for (const r of mock.mockReplies(topicId).items) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

/**
 * Abre ou fecha painel de comentários de um post.
 * @param {HTMLElement} btn Botão acionador.
 * @param {HTMLElement} panel Painel de comentários.
 * @param {boolean} open Estado desejado.
 * @returns {void}
 */
export function setCommentOpen(btn, panel, open) {
  panel.hidden = !open;
  panel.classList.toggle("is-open", open);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  btn.classList.toggle("active", open);
  if (!open) writingMayEnd();
}

/**
 * Fecha outros painéis de comentário abertos na página.
 * @param {HTMLElement} keep Painel que deve permanecer aberto.
 * @returns {void}
 */
export function closeOtherCommentPanels(keep) {
  document.querySelectorAll(".post-comments.is-open").forEach((panel) => {
    if (panel === keep) return;
    const article = panel.closest("article");
    const otherBtn = article?.querySelector(".btn-comment");
    if (otherBtn) setCommentOpen(otherBtn, panel, false);
  });
}

/**
 * Preenche feed de comentários no painel.
 * @param {HTMLElement} panel Painel de comentários.
 * @param {object[]} replies Respostas a renderizar.
 * @returns {void}
 */
export function fillCommentFeed(panel, replies) {
  const slot = panel.querySelector(".post-comments-feed");
  if (slot) {
    slot.outerHTML = render.renderCommentList(replies, {
      topicId: panel.dataset.topic || "",
    });
  }
  panel.dataset.loaded = "1";
  syncPanelCount(panel);
}

/**
 * Alterna painel de comentários e carrega respostas sob demanda.
 * @param {HTMLElement} btn Botão de comentários do artigo.
 * @returns {Promise<void>}
 */
export async function togglePostComments(btn) {
  const article = btn.closest("article");
  const panel = article?.querySelector(".post-comments");
  if (!panel) {
    openTopicComposer(btn);
    return;
  }
  const opening = panel.hasAttribute("hidden");
  if (!opening) {
    setCommentOpen(btn, panel, false);
    return;
  }
  closeOtherCommentPanels(panel);
  setCommentOpen(btn, panel, true);
  prepareComposer(panel.querySelector(".post-comment-composer"));
  panel.querySelector(".post-comment-input")?.focus(); // antes da lista: quando ela chega, a pessoa já pode estar escrevendo
  if (panel.dataset.loaded === "1") return;
  const slot = panel.querySelector(".post-comments-feed");
  if (slot) slot.innerHTML = `<p class="post-comments-empty">Carregando comentários…</p>`;
  const replies = await loadInlineReplies(panel.dataset.topic);
  fillCommentFeed(panel, replies);
  const countEls = article.querySelectorAll(".count-replies");
  for (const el of countEls) {
    el.textContent = replies.length > 0 ? String(replies.length) : "";
  }
}

/** Guarda o que a pessoa escreveu, com quem ela responde. Campo vazio apaga o guardado. */
function saveDraft(form) {
  const text = fieldOf(form).value;
  const key = draftKey(form);
  if (text.trim()) drafts.set(key, { text, parentId: form.dataset.parent || "", name: form.dataset.parentName || "", href: globalThis.location?.hash || "#/" });
  else drafts.delete(key);
  globalThis.voxUpdate?.keepsDraft?.("comentario", findKeptComment);
}

/** Comentários não enviados que "Atualizar" apagaria, fora os da tela `here`. O de outra conta só é contado: nem texto, nem nome, nem lugar. */
function findKeptComment(here) {
  const of = (account) => [...drafts].filter(([key]) => key.startsWith(`${account}|`)).map(([, draft]) => draft);
  const me = activeAccount();
  const mine = of(me).find((draft) => draft.href !== here);
  const other = localAccount.listVaultAccountsSync().some(({ routeId }) => routeId !== me && of(routeId).length);
  const what = [mine && "o comentário que estava escrevendo", other && "um comentário de outra conta deste aparelho"].filter(Boolean).join(" e ");
  return what ? { what, href: mine?.href || globalThis.location?.hash || "#/" } : null;
}

/**
 * Reage a cada letra: guarda o texto e atualiza o contador e o botão.
 * @param {HTMLFormElement} form Campo de comentário.
 * @returns {void}
 */
export function onCommentInput(form) {
  saveDraft(form);
  setComposerError(form, "");
  syncComposer(form);
}

/** Prepara o campo ao abrir: tira o que outra conta deixou nele e põe a foto de quem escreve e o texto guardado deste post. */
function prepareComposer(form) {
  if (!form) return;
  const me = activeAccount();
  const slot = form.querySelector(".post-comment-me");
  if (form.dataset.account && form.dataset.account !== me) {
    fieldOf(form).value = form.dataset.account = "";
    setReplyTarget(form, "", "");
    setComposerError(form, "");
    slot.hidden = true;
  }
  if (me && slot.hidden) {
    slot.innerHTML = render.renderAvatarHtml(me, localAccount.getDisplayName() || "", "sm", localAccount.getProfileEnrichment()?.avatarUrl || "");
    slot.hidden = false;
  }
  const key = draftKey(form);
  const draft = drafts.get(key);
  if (draft && !fieldOf(form).value) {
    fieldOf(form).value = draft.text;
    setReplyTarget(form, draft.parentId, draft.name);
  }
  form.dataset.busy = sending.has(key) ? "1" : "";
  syncComposer(form);
}

/**
 * Abre o campo da tela do tópico no lugar da faixa "Responder" e leva o foco a ele.
 * @param {HTMLElement} opener Botão tocado; recebe o foco de volta ao fechar.
 * @returns {void}
 */
export function openTopicComposer(opener) {
  const box = globalThis.document?.querySelector(".topic-composer");
  const form = box?.querySelector(".post-comment-composer");
  if (!form) return;
  openers.set(form, opener);
  form.hidden = false;
  box.querySelector(".agora-reply-dock").hidden = true;
  prepareComposer(form);
  fieldOf(form).focus();
}

/**
 * Fecha o campo da tela do tópico. O texto fica guardado e o foco volta a quem abriu.
 * @param {HTMLFormElement} form Campo de comentário.
 * @returns {boolean} `false` se o campo não é o do tópico.
 */
export function closeTopicComposer(form) {
  const box = form.closest(".topic-composer");
  if (!box) return false;
  form.hidden = true;
  box.querySelector(".agora-reply-dock").hidden = false;
  const opener = openers.get(form);
  (opener?.isConnected ? opener : box.querySelector(".btn-topic-reply")).focus();
  writingMayEnd();
  return true;
}

/**
 * "Responder" de um comentário: usa o campo do post, mantendo o que já estava escrito.
 * @param {HTMLElement} btn Botão "Responder".
 * @returns {void}
 */
export function startReply(btn) {
  const form = formNear(btn);
  if (!form) return;
  if (form.closest(".topic-composer")) openTopicComposer(btn);
  else prepareComposer(form);
  setReplyTarget(form, btn.dataset.commentId, btn.dataset.name);
  saveDraft(form);
  fieldOf(form).focus();
}

/**
 * Deixa de responder a um comentário: o texto fica e passa a valer para o post.
 * @param {HTMLFormElement} form Campo de comentário.
 * @returns {boolean} `false` se não havia ninguém sendo respondido.
 */
export function cancelReply(form) {
  if (!form.dataset.parent) return false;
  setReplyTarget(form, "", "");
  saveDraft(form);
  fieldOf(form).focus();
  return true;
}

/**
 * Atualiza contador de respostas na UI do artigo.
 * @param {HTMLElement} article Elemento `<article>` do post.
 * @returns {void}
 */
export function bumpReplyCount(article) {
  if (!article) return;
  for (const el of article.querySelectorAll(".count-replies")) el.textContent = String((Number(el.textContent) || 0) + 1);
  for (const btn of article.querySelectorAll(".btn-comment")) {
    const n = Number(btn.querySelector(".count-replies")?.textContent) || 0;
    btn.setAttribute("aria-label", `Comentar${n > 0 ? `, ${n} comentários` : ""}`);
  }
}

/** Campo deste rascunho que está na tela agora: a lista pode ter sido redesenhada durante o envio. */
const liveForm = (key, form) => [...document.querySelectorAll(".post-comment-composer")].find((f) => draftKey(f) === key) || form;

/** Insere a resposta na página de tópico carregando `render/topic.js` sob demanda (PM-01). */
async function appendTopicReply(root, reply) {
  const { insertTopicReply } = await import("../render/topic.js");
  insertTopicReply(root, reply);
}

/** Põe a resposta publicada na lista e limpa o campo, menos o que a pessoa escreveu durante o envio. */
async function settleSentReply(form, sentText, key, signed) {
  if (drafts.get(key)?.text === sentText) drafts.delete(key);
  if (fieldOf(form).value === sentText) {
    fieldOf(form).value = "";
    setReplyTarget(form, "", "");
  }
  const myName = localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName || "";
  const reply = { ...signed, isOwnLocalPost: true, authorDisplay: signed.authorDisplay || myName };
  const panel = form.closest(".post-comments");
  if (panel) {
    appendInlineReply(panel, reply);
    bumpReplyCount(form.closest("article"));
    return;
  }
  const root = form.closest(".topic-comments");
  if (root) await appendTopicReply(root, reply);
}

/** Envia a resposta via `compose-shared.js` (sob demanda) e reflete o resultado na tela. */
async function sendInlineReply(form, { text, key, topic, comm, parent, account }) {
  try {
    const { persistLocalReply, publishStaysLocal, showKeptLocalToast } = await import("./compose-shared.js");
    const signed = await persistLocalReply(topic, comm || "", text.trim(), { parentId: parent || "", author: account });
    await settleSentReply(liveForm(key, form), text, key, signed);
    if (publishStaysLocal()) showKeptLocalToast("O comentário ficou guardado");
    else share.showToast("Comentário publicado.");
  } catch (err) {
    const live = liveForm(key, form);
    if (live.isConnected && !live.closest("[hidden]")) setComposerError(live, `Não foi publicado. Seu texto continua aqui. Motivo: ${err.message}`);
    else share.showToast("Seu comentário não foi publicado. O texto está guardado no campo de comentário daquele post.", "error");
  }
}

/**
 * Publica o comentário do campo, sempre pela conta que o abriu. Se falhar, o texto fica e o motivo aparece junto dele.
 * @param {HTMLFormElement} form Campo de comentário.
 * @returns {Promise<void>}
 */
export async function onInlineReplySubmit(form) {
  const text = fieldOf(form).value;
  const key = draftKey(form);
  if (!text.trim() || sending.has(key) || form.dataset.gone === "1") return;
  const { topic, comm, parent, account } = form.dataset;
  if (account !== activeAccount()) {
    setComposerError(form, "Não foi publicado: este texto é de outra conta deste aparelho. Ele volta quando você entrar nela.");
    return;
  }
  sending.add(key);
  form.dataset.busy = "1";
  setComposerError(form, "");
  syncComposer(form);
  await sendInlineReply(form, { text, key, topic, comm, parent, account });
  sending.delete(key);
  const live = liveForm(key, form);
  live.dataset.busy = "";
  syncComposer(live);
  // O botão desligado durante o envio solta o foco: devolve ao campo, sem tirar de quem já foi para outro lugar.
  if (!document.activeElement || document.activeElement === document.body) fieldOf(live).focus();
  writingMayEnd();
}
