/**
 * @file Conversa de DM: envio cifrado, reações, ações das bolhas, chave manual e painel dividido no desktop.
 *
 * @module app/screens-dm-thread
 */
import { DM_SPLIT_QUERY } from "../breakpoints.js";
import { honestMessage } from "../honest-errors.js";
import * as gql from "../graphql.js";
import * as render from "../render.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import * as peers from "../peers.js";
/** Carrega a cifra com assinatura só no envio, fora do boot. */
const sealDm = async (...args) => (await import("./dm-seal.js")).sealDm(...args);
/** Módulo `render/dm.js` carregado sob demanda (fora do boot estático). */
let dmRenderMod = null;
async function loadDmRender() {
  if (!dmRenderMod) dmRenderMod = await import("../render/dm.js");
  return dmRenderMod;
}
import * as welcomeProfile from "../vox-welcome-profile.js";
import * as dmMsg from "../dm-messenger.js";
import { parseRoute } from "./route-parse.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { ensureOnboardingSideEffects } from "./onboarding-side-effects.js";
import { applyBubbleReaction, dispatchSealedEnvelope } from "./dm-wire.js";
import {
  captureDmThreadView,
  isDmThreadOnScreen,
  isSendingDm,
  lockSendButtonIfSending,
  restoreDmThreadView,
  setActiveDmThread,
  setSendingDm,
} from "./dm-thread-view.js";
import { pollInboxMessages } from "./screens-dm-inbox.js";
import { showDmAccountError } from "./screens-dm-list.js";
import { bindDmThreadDraftAndCardActions, clearSentDmDraft, consumeHashContextForThread, getDmDraft } from "./screens-dm-draft.js";

/**
 * Cifra a mensagem para o par e guarda no aparelho.
 *
 * @param {string} user Rota de quem envia.
 * @param {string} peerAddress Endereço do par.
 * @param {object|null} peerDmPub Chave pública do par.
 * @param {string} text Texto.
 * @param {{ replyTo: object|null, contextCard: object|null, mediaDataUrl: string }} draft Rascunho de quando o envio começou
 * (a pessoa pode ter aberto outra conversa e mexido no rascunho global enquanto a mensagem é cifrada e entregue).
 * @returns {Promise<object>}
 */
async function sealAndPersistOutgoingDm(user, peerAddress, peerDmPub, text, draft) {
  const wirePayload = dmMsg.serializeDmPayload({ text, ...draft });
  const envelope = await sealDm(peerDmPub, wirePayload, { from: user, to: peerAddress });
  const status = await dispatchSealedEnvelope(peerAddress, envelope);
  await cacheNode.saveDmMessage({
    id: envelope.id,
    peerAddress,
    from: user,
    to: peerAddress,
    text,
    ...draft,
    ts: envelope.ts,
    status,
  });
  return status;
}

/**
 * Envia mensagem DM cifrada. A trava e o rascunho (resposta, cartão e foto) são por conversa: enviar para um par não impede
 * enviar para outro, a mensagem leva só o rascunho do par e só ele sai depois, e quando o envio termina a tela só é
 * redesenhada se a conversa ainda é a que está nela (senão ela cobriria a conversa nova e o que a pessoa digitou ali).
 *
 * @param {string} user
 * @param {unknown} peerAddress
 * @param {unknown} peerDmPub
 * @returns {void}
 */
export async function handleSendDmSubmit(user, peerAddress, peerDmPub) {
  if (isSendingDm(peerAddress)) return;
  const input = document.getElementById("dm-message-input");
  const rawText = input?.value.trim() || "";
  const draft = getDmDraft(peerAddress);
  const fallback = draft.contextCard ? `💬 ${draft.contextCard.title}` : draft.mediaDataUrl ? "📷 Foto" : "";
  const text = rawText || fallback;
  if (!text) return;
  setSendingDm(peerAddress, true);

  try {
    const status = await sealAndPersistOutgoingDm(user, peerAddress, peerDmPub, text, draft);
    if (status === "pending-retry") share.showToast(honestMessage("dmNoRelay"));
    if (status === "failed") share.showToast("Não deu para guardar a mensagem neste aparelho (sem espaço). Ela não foi enviada.", "error");
    clearSentDmDraft(peerAddress, draft);
    if (isDmThreadOnScreen(peerAddress)) {
      if (input) input.value = "";
      showDmThread(peerAddress);
    }
  } catch (err) {
    share.showToast(`Erro ao cifrar: ${err.message}`, "error");
  } finally {
    setSendingDm(peerAddress, false);
  }
}

/** Controles de reação de uma bolha: a pílula de quem já reagiu e os botões de reação rápida. */
const REACTION_CONTROLS = ".btn-dm-react-pick, .dm-reaction-pill";

/**
 * Depois do redesenho da tela, devolve o foco ao controle da mesma reação: a pílula, ou o botão de reação rápida
 * da mesma mensagem se a pílula sumiu (reação desfeita). Sem isso o foco cai no `body` (WCAG 2.4.3).
 *
 * @param {string} msgId Mensagem.
 * @param {string} emoji Emoji.
 */
function refocusReaction(msgId, emoji) {
  const same = [...document.querySelectorAll(REACTION_CONTROLS)].filter((b) => b.dataset.msgId === msgId && b.dataset.emoji === emoji);
  const target = same.find((b) => b.classList.contains("dm-reaction-pill")) || same[0];
  target?.focus();
}

/**
 * Diz se a conversa com o par ainda é a tela aberta. Com a cifra lenta, a pessoa pode ter ido ao feed ou a outra
 * conversa antes do redesenho; refocar então roubaria o foco da tela nova.
 *
 * @param {string} peerAddress Endereço do par.
 * @returns {boolean}
 */
function isThreadOpen(peerAddress) {
  const cur = parseRoute();
  return cur.name === "dm-thread" && cur.address === peerAddress;
}

/**
 * Alterna a reação a uma mensagem e avisa o par, se há chave dele.
 *
 * @param {string} user Rota de quem reage.
 * @param {string} peerAddress Endereço do par.
 * @param {object|null} peerDmPub Chave pública do par.
 * @param {string} msgId Mensagem.
 * @param {string} emoji Emoji.
 */
async function handleToggleBubbleReaction(user, peerAddress, peerDmPub, msgId, emoji) {
  if (!msgId || !emoji) return;
  await applyBubbleReaction(peerAddress, user, msgId, emoji);
  if (peerDmPub) {
    try {
      const wire = dmMsg.serializeDmReaction({ targetId: msgId, emoji });
      const env = await sealDm(peerDmPub, wire, { from: user, to: peerAddress });
      await dispatchSealedEnvelope(peerAddress, env);
    } catch {
      share.showToast("A reação ficou só neste aparelho: não deu para enviá-la.", "error");
    }
  }
  await showDmThread(peerAddress);
  if (isThreadOpen(peerAddress)) refocusReaction(msgId, emoji);
}

/**
 * Liga as ações das bolhas da conversa (copiar Pix, reagir e afins).
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} user Rota de quem vê.
 * @param {string} peerAddress Endereço do par.
 * @param {object|null} peerDmPub Chave pública do par.
 */
function bindDmThreadBubbleActions(main, user, peerAddress, peerDmPub) {
  main.querySelectorAll(".btn-dm-copy-pix").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pix = btn.dataset.pix || "";
      if (!pix) return;
      navigator.clipboard.writeText(pix);
      share.showToast("Chave Pix copiada!");
    });
  });

  main.querySelectorAll(REACTION_CONTROLS).forEach((btn) => {
    btn.addEventListener("click", () => {
      handleToggleBubbleReaction(user, peerAddress, peerDmPub, btn.dataset.msgId, btn.dataset.emoji);
    });
  });
}

/**
 * Liga o formulário da conversa (enviar, chave manual).
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} user Rota de quem vê.
 * @param {string} peerAddress Endereço do par.
 * @param {object|null} peerDmPub Chave pública do par.
 */
function bindDmThreadFormEvents(main, user, peerAddress, peerDmPub) {
  document.getElementById("btn-save-manual-dmpub")?.addEventListener("click", async () => {
    // Conta da Vox: o código só vale com a assinatura da própria pessoa (o app copia o código já assinado).
    if (await gql.acceptPastedDmPub(peerAddress, document.getElementById("input-manual-dmpub")?.value)) {
      share.showToast("Código da conversa salvo neste aparelho!");
      showDmThread(peerAddress);
      return;
    }
    share.showToast("Código inválido ou sem a assinatura da pessoa. Peça para ela copiar o código de novo.", "error");
  });

  bindDmThreadDraftAndCardActions(main, peerAddress);
  bindDmThreadBubbleActions(main, user, peerAddress, peerDmPub);

  if (peerDmPub) {
    document.getElementById("form-send-dm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      handleSendDmSubmit(user, peerAddress, peerDmPub);
    });
  }
}

/** Desktop largo: lista de conversas ao lado da conversa aberta (tela de referência "Mensagens desktop"). */
function isDmSplitViewport() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DM_SPLIT_QUERY).matches;
}

/** Desfaz a assinatura de `change` da conversa aberta; há uma só por vez. */
let stopFollowingDmSplit = null;

/**
 * Monta a conversa de novo (a divisão em lista e conversa liga ou desliga) sem a pessoa perder o lugar: texto, foco, cursor e rolagem.
 *
 * @param {string} peerAddress Par da conversa aberta.
 * @returns {Promise<void>}
 */
async function remountDmThread(peerAddress) {
  const view = captureDmThreadView();
  await showDmThread(peerAddress);
  restoreDmThreadView(view);
}

/**
 * Faz a conversa aberta acompanhar a fronteira de `DM_SPLIT_QUERY`: se a largura da janela ou a fonte padrão do navegador
 * mudam com a tela aberta, a divisão liga ou desliga na hora, sem esperar a próxima navegação. A assinatura sai ao trocar de
 * rota (`hashchange`) e é trocada a cada nova montagem da conversa, então não se acumula.
 *
 * @param {string} peerAddress Par da conversa aberta.
 * @returns {void}
 */
function followDmSplit(peerAddress) {
  stopFollowingDmSplit?.();
  stopFollowingDmSplit = null;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function" || typeof window.addEventListener !== "function") return;
  const mq = window.matchMedia(DM_SPLIT_QUERY);
  if (typeof mq?.addEventListener !== "function") return;
  const onChange = () => remountDmThread(peerAddress);
  const stop = () => {
    mq.removeEventListener("change", onChange);
    window.removeEventListener("hashchange", stop);
    if (stopFollowingDmSplit === stop) stopFollowingDmSplit = null;
  };
  mq.addEventListener("change", onChange);
  window.addEventListener("hashchange", stop);
  stopFollowingDmSplit = stop;
}

/**
 * Desenha a lista compacta de conversas ao lado da conversa aberta.
 *
 * @param {HTMLElement} pane Painel da lista.
 * @param {object[]} convs Conversas.
 * @param {string} user Rota de quem vê.
 * @param {string} peerAddress Par da conversa aberta.
 * @param {string} [searchQuery=""] Busca atual.
 */
function renderCompactDmList(pane, convs, user, peerAddress, searchQuery = "") {
  dmRenderMod.renderDmList(pane, convs, user, { compact: true, activePeer: peerAddress, searchQuery });
  const input = pane.querySelector("#dm-search-input");
  input?.addEventListener("input", () => {
    const val = input.value;
    renderCompactDmList(pane, convs, user, peerAddress, val);
    const next = pane.querySelector("#dm-search-input");
    next?.focus();
    next?.setSelectionRange(val.length, val.length);
  });
}

/**
 * Em tela larga divide a tela em lista e conversa; devolve onde desenhar a conversa.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} user Rota de quem vê.
 * @param {string} peerAddress Par da conversa aberta.
 * @returns {Promise<HTMLElement|null>} Onde desenhar a conversa, ou `null` se a rota mudou enquanto a lista carregava.
 */
async function mountDmSplitIfWide(main, user, peerAddress) {
  if (!isDmSplitViewport()) return main;
  const convs = await cacheNode.getDmConversations();
  if (!isThreadOpen(peerAddress)) return null;
  main.innerHTML = `<div class="agora-dm-split"><aside class="agora-dm-list-pane" id="dm-list-pane" aria-label="Conversas"></aside><section class="agora-dm-thread-pane" id="dm-thread-pane"></section></div>`;
  renderCompactDmList(main.querySelector("#dm-list-pane"), convs, user, peerAddress);
  return main.querySelector("#dm-thread-pane");
}

/** Conta as montagens da conversa: a resposta atrasada da caixa de entrada só vale para a montagem que a pediu. */
let threadMountSeq = 0;

/**
 * Puxa a caixa de entrada depois de a conversa já estar na tela e, se chegou mensagem, monta a conversa de novo sem a
 * pessoa perder texto, foco nem rolagem. Não monta nada se a pessoa já abriu outra conversa ou saiu da tela.
 *
 * @param {string} user Rota de quem vê.
 * @param {string} peerAddress Par da conversa aberta.
 * @param {number} mountId Montagem que pediu a caixa de entrada.
 * @returns {Promise<void>}
 */
async function refreshDmThreadFromInbox(user, peerAddress, mountId) {
  const pulled = await pollInboxMessages(user);
  if (!pulled || mountId !== threadMountSeq || !document.getElementById("dm-thread-container")) return;
  const view = captureDmThreadView();
  await mountDmThread(peerAddress, false);
  restoreDmThreadView(view);
}

/**
 * Carrega o que a conversa mostra: mensagens, se o par esta online por WebRTC e a chave de cifra do par.
 *
 * @param {string} peerAddress Endereco do par.
 * @returns {Promise<{ messages: object[], isRtcOnline: boolean, peerDmPub: object|null }>}
 */
async function loadThreadData(peerAddress) {
  const messages = await cacheNode.getDmMessages(peerAddress);
  const isRtcOnline = peers.isAddressConnectedRtc(peerAddress);
  const peerDmPub = await gql.resolveDmPub(peerAddress);
  return { messages, isRtcOnline, peerDmPub };
}

/**
 * Monta fio de conversa com um peer, com o que o aparelho já tem: a caixa de entrada é puxada depois (a rede lenta não
 * deixa a tela em branco). Cada espera (conta, cifra, rede, lista) pode durar mais que a permanência na tela: depois dela,
 * só desenha se a rota ainda é a conversa com este par, para não repintar por cima da tela nova.
 *
 * @param {unknown} peerAddress
 * @returns {void}
 */
export async function showDmThread(peerAddress) {
  await mountDmThread(peerAddress, true);
}

/**
 * Marca a conversa como vista (introdução de boas-vindas, mensagens lidas) e junta o cartão de contexto que veio no endereço.
 *
 * @param {string} peerAddress Par da conversa que vai ser mostrada.
 * @returns {void}
 */
function markThreadSeen(peerAddress) {
  if (welcomeProfile.isWelcomeRouteId(peerAddress)) welcomeProfile.markWelcomeIntroSeen();
  dmMsg.markThreadRead(peerAddress);
  consumeHashContextForThread(peerAddress);
}

/** Refaz a pilha de avisos quando o compositor aparece, muda de altura (resposta, foto) ou sai da tela, para não o cobrirem. */
function keepToastsAboveComposer() {
  const composer = document.querySelector?.(".dm-composer-stack");
  if (composer && globalThis.ResizeObserver) new ResizeObserver(share.stackToasts).observe(composer);
}

/**
 * Desenha a conversa a partir do aparelho e, com `pullInbox`, pede a caixa de entrada em segundo plano.
 *
 * @param {string} peerAddress Par da conversa.
 * @param {boolean} pullInbox Se a caixa de entrada é puxada depois de desenhar.
 * @returns {Promise<void>}
 */
async function mountDmThread(peerAddress, pullInbox) {
  const mountId = ++threadMountSeq;
  setActiveDmThread(peerAddress);
  const user = await getActiveUser();
  if (!isThreadOpen(peerAddress)) return;
  const main = render.renderShell(makeShellProps(user, "dm", "Conversa"));
  if (!user) {
    return showDmAccountError(main, () => mountDmThread(peerAddress, pullInbox));
  }
  await ensureOnboardingSideEffects(user);
  markThreadSeen(peerAddress);

  const [{ messages, isRtcOnline, peerDmPub }, dmRender] = await Promise.all([loadThreadData(peerAddress), loadDmRender()]);
  if (!isThreadOpen(peerAddress)) return;

  const threadTarget = await mountDmSplitIfWide(main, user, peerAddress);
  if (!threadTarget) return;
  dmRender.renderDmThread(threadTarget, peerAddress, messages, user, {
    isRtcOnline,
    hasDmPub: Boolean(peerDmPub),
    pendingContextCard: getDmDraft(peerAddress).contextCard,
  });

  const c = document.getElementById("dm-thread-container");
  if (c) c.scrollTop = c.scrollHeight;
  bindDmThreadFormEvents(main, user, peerAddress, peerDmPub);
  keepToastsAboveComposer();
  lockSendButtonIfSending();
  followDmSplit(peerAddress);
  if (pullInbox) void refreshDmThreadFromInbox(user, peerAddress, mountId);
}
