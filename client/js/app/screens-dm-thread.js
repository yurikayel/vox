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
import * as cryptoDm from "../crypto-dm.js";
import * as welcomeProfile from "../vox-welcome-profile.js";
import * as dmMsg from "../dm-messenger.js";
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
import { bindDmThreadDraftAndCardActions, consumeHashContextForThread, dmDraft } from "./screens-dm-draft.js";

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
  const envelope = await cryptoDm.seal(peerDmPub, wirePayload, { from: user, to: peerAddress });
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
 * Tira do rascunho global o que acabou de ser enviado, e só isso: se a pessoa abriu outra conversa e já tem ali outra
 * resposta, cartão ou foto, esse rascunho fica.
 *
 * @param {{ replyTo: object|null, contextCard: object|null, mediaDataUrl: string }} sent Rascunho que foi enviado.
 * @returns {void}
 */
function clearSentDraft(sent) {
  if (dmDraft.activeReplyDraft === sent.replyTo) dmDraft.activeReplyDraft = null;
  if (dmDraft.pendingContextDraft === sent.contextCard) dmDraft.pendingContextDraft = null;
  if (dmDraft.activeMediaDraft === sent.mediaDataUrl) dmDraft.activeMediaDraft = "";
}

/**
 * Envia mensagem DM cifrada. A trava é por conversa: enviar para um par não impede enviar para outro, e quando o envio
 * termina a tela só é redesenhada se a conversa ainda é a que está nela (senão ela cobriria a conversa nova e o que a
 * pessoa digitou ali).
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
  const draft = { replyTo: dmDraft.activeReplyDraft, contextCard: dmDraft.pendingContextDraft, mediaDataUrl: dmDraft.activeMediaDraft };
  const fallback = draft.contextCard ? `💬 ${draft.contextCard.title}` : draft.mediaDataUrl ? "📷 Foto" : "";
  const text = rawText || fallback;
  if (!text) return;
  setSendingDm(peerAddress, true);

  try {
    const status = await sealAndPersistOutgoingDm(user, peerAddress, peerDmPub, text, draft);
    if (status === "pending-retry") share.showToast(honestMessage("dmNoRelay"));
    if (status === "failed") share.showToast("Não deu para guardar a mensagem neste aparelho (sem espaço). Ela não foi enviada.", "error");
    clearSentDraft(draft);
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
      const env = await cryptoDm.seal(peerDmPub, wire, { from: user, to: peerAddress });
      await dispatchSealedEnvelope(peerAddress, env);
    } catch {
      share.showToast("A reação ficou só neste aparelho: não deu para enviá-la.", "error");
    }
  }
  showDmThread(peerAddress);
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

  main.querySelectorAll(".btn-dm-react-pick, .dm-reaction-pill").forEach((btn) => {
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
  document.getElementById("btn-save-manual-dmpub")?.addEventListener("click", () => {
    try {
      const parsed = JSON.parse(document.getElementById("input-manual-dmpub")?.value.trim());
      gql.cacheUserDmPub(peerAddress, parsed);
      share.showToast("Chave Dm-Pub salva localmente!");
      showDmThread(peerAddress);
    } catch {
      share.showToast("JSON inválido.", "error");
    }
  });

  bindDmThreadDraftAndCardActions(main);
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
  render.renderDmList(pane, convs, user, { compact: true, activePeer: peerAddress, searchQuery });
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
 * @returns {Promise<HTMLElement>}
 */
async function mountDmSplitIfWide(main, user, peerAddress) {
  if (!isDmSplitViewport()) return main;
  main.innerHTML = `<div class="agora-dm-split"><aside class="agora-dm-list-pane" id="dm-list-pane" aria-label="Conversas"></aside><section class="agora-dm-thread-pane" id="dm-thread-pane"></section></div>`;
  const convs = await cacheNode.getDmConversations();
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
 * Monta fio de conversa com um peer, com o que o aparelho já tem: a caixa de entrada é puxada depois (a rede lenta não
 * deixa a tela em branco).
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
  const main = render.renderShell(makeShellProps(user, "dm", "Conversa"));
  if (!user) {
    main.innerHTML = `<div class="card"><h2>Conversa Direta</h2><div class="error">Não foi possível carregar sua conta local.</div></div>`;
    return;
  }
  await ensureOnboardingSideEffects(user);
  markThreadSeen(peerAddress);

  const messages = await cacheNode.getDmMessages(peerAddress);
  const isRtcOnline = peers.isAddressConnectedRtc(peerAddress);
  const peerDmPub =
    gql.getCachedUserDmPub(peerAddress) ||
    peers.getPeerDmPub(peerAddress) ||
    (await gql.fetchUserDmPub(peerAddress));

  const threadTarget = await mountDmSplitIfWide(main, user, peerAddress);
  render.renderDmThread(threadTarget, peerAddress, messages, user, {
    isRtcOnline,
    hasDmPub: Boolean(peerDmPub),
    pendingContextCard: dmDraft.pendingContextDraft,
  });

  const c = document.getElementById("dm-thread-container");
  if (c) c.scrollTop = c.scrollHeight;
  bindDmThreadFormEvents(main, user, peerAddress, peerDmPub);
  lockSendButtonIfSending();
  followDmSplit(peerAddress);
  if (pullInbox) void refreshDmThreadFromInbox(user, peerAddress, mountId);
}
