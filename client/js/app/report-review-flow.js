/** @file PM-69 — decisão de quem modera sobre a publicação em revisão: volta para todos ou mantém arquivada. */

import * as review from "../report-review.js";
import * as share from "../share.js";
import * as mod from "../moderation.js";
import * as cacheNode from "../cache-node.js";
import { authorOfPost } from "../report.js";

/** "left" encerra o caso de um post que nunca saiu do ar, sem publicar nada; vale como denúncia rejeitada. "restored" publica `unhide` na malha (e memória central), sem Arweave; "kept" publica `hide`, como o botão "Ocultar da rede". */
const DECISIONS = Object.freeze({
  restored: { action: "unhide", upload: false, toast: "A publicação voltou para todos." },
  left: { action: "", upload: false, toast: "A publicação continua no ar.", closes: "restored" },
  kept: { action: "hide", upload: true, toast: "A publicação fica arquivada." },
});

/** O que a faixa diz depois da decisão. */
const DONE_TEXT = Object.freeze({
  restored: "Revisada: voltou para todos.",
  left: "Revisada: continua no ar.",
  kept: "Revisada: fica arquivada.",
});

/** Botão da faixa e decisão que ele registra. */
const BUTTONS = Object.freeze({ "btn-review-restore": "restored", "btn-review-leave": "left", "btn-review-keep": "kept" });

/**
 * Lê nas ações de moderação como a publicação está agora e acerta os casos abertos dela ({@link review.settleCasesForPost}).
 * @param {{communityId: string, post: object, actions: object[], meta: object, viewer: string}} ctx Dados da comunidade; `post`
 * precisa ao menos do `id`, e `viewer` é a conta que modera.
 * @param {{storage?: Storage, now?: number}} [opts] Armazenamento e hora.
 * @returns {{hidden: boolean, inReview: boolean, returnedAt: number}} `hidden`: oculta de vez; `returnedAt`: última devolução.
 */
export function settleCases({ communityId, post, actions, meta, viewer }, opts) {
  const seen = mod.filterTopicForViewer(post, actions, meta.owner, meta.moderators, viewer);
  const returns = actions.filter((a) => a.action === "unhide" && a.target === post.id && mod.isModerator(a.owner || a.author, meta.owner, meta.moderators));
  const state = { hidden: Boolean(seen.hiddenForOthers), inReview: Boolean(seen.inReview), returnedAt: Math.max(0, ...returns.map((a) => Number(a.ts) || 0)) };
  review.settleCasesForPost(communityId, post.id, state, opts);
  return state;
}

/**
 * Denúncias que esperam decisão manual, para a página da comunidade. Só entram as de publicação que este aparelho conhece ali e
 * que está no ar; a de publicação que ainda vai chegar fica guardada. Caso já decidido em outro aparelho é fechado.
 *
 * @param {{communityId: string, topics: object[], actions: object[], meta: object, viewers: string[]}} ctx Dados já carregados
 * da comunidade; `viewers` são as contas de quem vê (a primeira é a que modera), que não recebem denúncia sobre a própria publicação.
 * @returns {Promise<{postId: string, title: string, cases: object[]}[]>} Uma entrada por publicação; as de membro primeiro.
 */
export async function loadManualCases({ communityId, topics, actions, meta, viewers }) {
  const found = [];
  for (const postId of new Set(review.openCasesForCommunity(communityId).map((c) => c.postId))) {
    const post = topics.find((t) => t.id === postId) || (await cacheNode.getLocalPost(postId).catch(() => null));
    const state = settleCases({ communityId, post: post || { id: postId }, actions, meta, viewer: viewers[0] });
    if (state.hidden || state.inReview || post?.communityId !== communityId || viewers.includes(authorOfPost(post))) continue;
    const cases = review.openCasesForPost(communityId, postId).filter((c) => c.status === "manual" && !c.own);
    if (!cases.length) continue;
    found.push({ postId, title: typeof post.title === "string" ? post.title : "", cases });
  }
  const fromMember = (e) => e.cases.some((c) => !c.weak && c.why !== "not-member");
  return found.sort((x, y) => fromMember(y) - fromMember(x));
}

/** Diz se a publicação está escondida agora, pelas ações de moderação que este aparelho alcança. */
async function isHiddenNow(communityId, postId) {
  const { resolveCommunityMetadata } = await import("./community-metadata.js");
  const [meta, actions, post] = await Promise.all([resolveCommunityMetadata(communityId), mod.fetchModActions(communityId), cacheNode.getLocalPost(postId).catch(() => null)]);
  return Boolean(mod.filterTopicForViewer(post || { id: postId }, actions, meta.owner, meta.moderators).archived);
}

/**
 * Registra decisão de revisão moderativa e propaga hide/unhide na comunidade. "left" é recusado se a publicação foi arquivada
 * depois que a tela abriu: a decisão passa a ser sobre o arquivamento.
 *
 * @param {string} communityId Id da comunidade.
 * @param {string} postId Id da publicação.
 * @param {"restored"|"kept"|"left"} outcome Resultado da revisão.
 * @param {object} [options={}]
 * @param {Function} [options.dispatch] Envio de ação mod; padrão usa tela da comunidade.
 * @param {Storage} [options.storage=globalThis.localStorage] Onde marcar casos resolvidos.
 * @param {number} [options.now=Date.now] Carimbo de tempo.
 * @returns {Promise<object>} Metadados da decisão (`action`, `upload`, `toast`).
 */
export async function decideReview(communityId, postId, outcome, { dispatch, storage = globalThis.localStorage, now = Date.now() } = {}) {
  const decision = DECISIONS[outcome];
  if (!decision || !communityId || !postId) throw new Error("Revisão sem publicação ou comunidade.");
  if (outcome === "left" && (await isHiddenNow(communityId, postId))) throw new Error("Esta publicação já foi arquivada. Abra-a de novo para decidir.");
  if (decision.action) {
    const send = dispatch || (await import("./screens-community.js")).dispatchCommunityModAction;
    const sent = await send(communityId, decision.action, postId, { upload: decision.upload });
    if (sent?.unsigned) throw new Error("Não foi possível assinar a decisão. Tente de novo.");
  }
  review.resolveCasesForPost(communityId, postId, decision.closes || outcome, { storage, now });
  return decision;
}

/**
 * Registra a decisão de revisão do botão clicado e atualiza o aviso na tela.
 *
 * @param {HTMLElement} btn Botão com `data-comm` e `data-id`.
 * @param {string} outcome Resultado escolhido.
 */
async function onReviewClick(btn, outcome) {
  btn.disabled = true;
  try {
    const decision = await decideReview(btn.dataset.comm || "", btn.dataset.id || "", outcome);
    share.showToast(decision.toast);
    const banner = btn.closest(".review-banner");
    if (banner) banner.innerHTML = `<strong>${DONE_TEXT[outcome]}</strong>`;
  } catch (err) {
    btn.disabled = false;
    share.showToast(err.message || "Não foi possível registrar a revisão.", "error");
  }
}

let reviewHandlersWired = false;

/**
 * Liga os botões de decisão na faixa de revisão (delegação no documento).
 *
 * @param {Document} [doc=globalThis.document] Documento que recebe o listener.
 * @returns {void}
 */
export function attachReviewHandlers(doc = globalThis.document) {
  if (reviewHandlersWired || !doc?.addEventListener) return;
  reviewHandlersWired = true;
  doc.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".btn-review-restore, .btn-review-keep, .btn-review-leave");
    if (!btn) return;
    e.preventDefault();
    void onReviewClick(btn, BUTTONS[Object.keys(BUTTONS).find((c) => btn.classList.contains(c))]);
  });
}
