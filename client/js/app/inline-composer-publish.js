/**
 * @file Publicação, persistência P2P, permaweb e submissão do formulário inline.
 */
import * as share from "../share.js";
import { uploadTopicToPermaweb } from "../topic-permaweb.js";
import * as localAccount from "../identity/index.js";
import * as peers from "../peers.js";
import * as cacheNode from "../cache-node.js";
import * as wallet from "../wallet.js";
import * as postOwnership from "../post-ownership.js";
import * as mediaBlob from "../media-blob.js";
import * as photoTags from "../photo-tags.js";
import { randomBase36 } from "../shared/html.js";
import { explodeDispatch } from "./lazy-module.js";
import { scheduleCommit } from "../shared/schedule-commit.js";
import {
  analyzePrePublishAdvisory,
  renderLocalAdvisoryBanner,
} from "../shared/local-advisory.js";
import { route } from "./navigation.js";
import * as permanence from "../permanence-notice.js";
import { attachPowIfWanted } from "../new-key-guard.js";
import { signAs } from "./compose-shared.js";
import { assertCanPostTopic } from "./community-channel-flow.js";
import { focusAfterComposePublish } from "../render/compose-chrome.js";
import {
  clearMedia,
  composerIsLive,
  currentDraft,
  syncInlineComposerUi,
  collapseInlineComposer,
} from "./inline-composer-state.js";

/**
 * Anexa a mídia ativa do rascunho ao payload do tópico.
 * @param {object} payload Payload do tópico sendo montado.
 * @param {import("./inline-composer-state.js").ComposerDraft} [draft] Rascunho da montagem que publica (padrão: o do compositor no documento).
 * @returns {void}
 */
export function attachComposerMediaToPayload(payload, draft = currentDraft()) {
  const { media, imageDataUrl, aspectRatio, photoTags: tags } = draft;
  if (media.type === "image" && (imageDataUrl || media.dataUrl)) {
    payload.image = imageDataUrl || media.dataUrl;
    payload.imageAlt = payload.title || "Foto";
    payload.aspectRatio = aspectRatio || "original";
    if (tags.length > 0) {
      payload.photoTags = [...tags];
    }
  } else if (media.type === "audio" && media.dataUrl) {
    payload.audio = media.dataUrl;
  } else if (media.type === "video" && media.dataUrl) {
    payload.video = media.dataUrl;
  }
}

/**
 * Constrói payload de tópico para envio pelo compositor inline.
 * @param {{ title: string, body: string, commSlug: string, draft?: import("./inline-composer-state.js").ComposerDraft }} params Parâmetros do tópico e o rascunho da montagem que publica (padrão: o do compositor no documento).
 * @returns {object} Payload estruturado do tópico.
 */
export function buildInlineTopicPayload({ title, body, commSlug, draft = currentDraft() }) {
  const topicId = "top_" + randomBase36(8);
  const enrichment = localAccount.getProfileEnrichment();
  const myDisplayName = localAccount.getDisplayName() || enrichment?.displayName || "";
  const myAvatar = enrichment?.avatarUrl || "";
  const payload = {
    id: topicId,
    type: "topic",
    communityId: commSlug,
    title: title || "",
    body: body || "",
    authorDisplay: myDisplayName,
    authorAvatar: myAvatar,
  };
  attachComposerMediaToPayload(payload, draft);
  return payload;
}

/**
 * O post não tem por onde sair agora: sem internet, ou a sinalização caiu e nenhum outro aparelho está ligado a este.
 * @returns {boolean}
 */
export function publishStaysLocal() {
  const { signalingDown, remotePeersConnected } = peers.getRtcStatus();
  return globalThis.navigator?.onLine === false || (signalingDown && !remotePeersConnected);
}

/**
 * Aviso de publicação sem conexão. O envio depois só é prometido com a troca entre aparelhos ligada: ao conectar, cada
 * aparelho conta ao outro o que tem e manda o que falta (`peer-sync.js`), e isso só roda com a Vox aberta.
 * @returns {string}
 */
function keptLocalText() {
  const { enabled, webrtcEnabled } = peers.getPeerSettings();
  if (!enabled || !webrtcEnabled) return "Sem conexão agora. O post ficou guardado neste aparelho.";
  return "Sem conexão agora. O post ficou guardado neste aparelho e vai para outros aparelhos quando a conexão voltar, com a Vox aberta.";
}

/**
 * Exibe notificação toast sobre o resultado da publicação entre aparelhos e na permaweb.
 * @param {object} [permawebResult] Resultado do upload para a permaweb.
 * @returns {HTMLElement|undefined} O aviso na tela, que recebe o Desfazer.
 */
export function showPublishToast(permawebResult) {
  if (permawebResult?.success) {
    return share.showToast("Post publicado e guardado para sempre!");
  }
  if (publishStaysLocal()) return share.showToast(keptLocalText(), "warning");
  if (permawebResult?.skipped === permanence.CHOICE_MESH) {
    return share.showToast("Post publicado entre aparelhos. Ele não fica guardado para sempre.");
  }
  if (permawebResult?.skipped === "arweave-disabled") {
    return share.showToast("Post publicado na rede de seguidores!");
  }
  if (wallet.hasWallet()) {
    return share.showToast("Post publicado neste aparelho. Não deu para guardar para sempre agora.", "warning");
  }
  return share.showToast("Post publicado na rede!");
}

/**
 * Assina, persiste e propaga um tópico criado pelo compositor inline.
 *
 * @param {object} payload Campos base do post.
 * @param {string} title Título derivado.
 * @param {string} body Corpo do texto.
 * @param {string} commSlug Slug/id da comunidade.
 * @param {object} [options={}] Opções de propagação.
 * @param {boolean} [options.deferBroadcast=false] Se `true`, deixa o broadcast P2P para o chamador.
 * @param {string} [options.author=""] Conta que escreveu: só ela assina.
 * @returns {Promise<{ signed: object, permaResult: object|null, blob: object|null }>} Post assinado salvo e mídia destacada.
 */
export async function broadcastAndPersistInlineTopic(payload, title, body, commSlug, { deferBroadcast = false, author = "" } = {}) {
  // LAN-14: comunidade com quarentena de chave nova recebe o post com PoW leve.
  const community = (await cacheNode.getLocalCommunities()).find((c) => c.id === commSlug);
  await attachPowIfWanted(payload, community, await localAccount.getRouteId());
  // PM-87: a mídia sai antes da assinatura; o post assinado leva `mediaHash` e o blob viaja ao lado.
  const { detachedPost, mediaBlob: blob } = await mediaBlob.detachMedia(payload);
  const signed = await signAs(author, detachedPost);
  if (blob) await mediaBlob.defaultBlobStorage.put(blob);
  await cacheNode.saveLocalPost(mediaBlob.withLocalMedia(signed, blob));
  if (payload.photoTags?.length) photoTags.setLocalTags(signed.id, payload.photoTags);
  if (!deferBroadcast) peers.broadcastGossip(signed, blob);
  const permaResult = await uploadTopicToPermaweb({ topicId: payload.id, commSlug, title, body, blob, aspectRatio: payload.aspectRatio || "original" });
  return { signed, permaResult, blob };
}

/**
 * Anexa o botão "Desfazer" ao aviso da própria publicação: na tela pode haver outros, mais velhos ou mais novos.
 * @param {HTMLElement|undefined} toast Aviso da publicação.
 * @param {() => void} onUndo Ação de cancelamento ao clicar em Desfazer.
 * @returns {HTMLElement|undefined} O botão, para quem agenda o envio tirá-lo quando não dá mais para desfazer.
 */
function attachUndoButtonToToast(toast, onUndo) {
  if (!toast || typeof toast.appendChild !== "function") return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "vox-toast-undo";
  btn.textContent = "Desfazer";
  btn.style.marginLeft = "0.75rem";
  btn.addEventListener("click", () => {
    onUndo();
    toast.remove?.();
  });
  toast.appendChild(btn);
  return btn;
}

/**
 * Agenda o broadcast P2P com janela para desfazer (o mesmo tempo do aviso) antes de enviar aos pares.
 * @param {{ signed: object, blob: object|null, bodyRaw: string, onSent: () => void }} params Dados da publicação e o que fazer quando já não dá para desfazer.
 * @returns {{ undo: () => void, flush: () => void, isPending: () => boolean }} Controles do agendamento.
 */
function scheduleInlineBroadcast({ signed, blob, bodyRaw, onSent }) {
  return scheduleCommit({
    delayMs: share.TOAST_MIN_VISIBLE_MS,
    onCommit: () => {
      onSent();
      peers.broadcastGossip(signed, blob);
    },
    onUndo: async () => {
      await cacheNode.deleteLocalPost(signed.id);
      const bodyInput = document.getElementById("inline-topic-body");
      if (bodyInput && !bodyInput.value) bodyInput.value = bodyRaw;
      syncInlineComposerUi();
      share.showToast("Publicação desfeita.");
      await route();
    },
  });
}

/**
 * Combina título e corpo do rascunho sem duplicar o título quando já abre o corpo.
 * @param {string|{ title?: string, body?: string }|null} draft Rascunho do compositor.
 * @returns {string} Texto consolidado para inspeção local.
 */
function buildAdvisoryText(draft) {
  if (typeof draft === "string") return draft;
  const title = String(draft?.title || "").trim();
  const body = String(draft?.body || "").trim();
  if (title && body && !body.startsWith(title)) return `${title}\n${body}`;
  return body || title;
}

/**
 * Limpa o slot visual do aviso local preventivo e o marcador de dispensa.
 * @param {HTMLElement|null} slotEl Elemento de slot do aviso.
 * @returns {void}
 */
function clearAdvisorySlot(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = "";
  slotEl.hidden = true;
  slotEl.removeAttribute?.("data-advisory-dismissed");
  if (slotEl.dataset) delete slotEl.dataset.advisoryDismissed;
}

/**
 * Verifica se o usuário já clicou em ignorar o aviso neste slot.
 * @param {HTMLElement|null} slotEl Elemento de slot do aviso.
 * @returns {boolean} Verdadeiro quando o aviso já foi dispensado.
 */
function isAdvisoryDismissed(slotEl) {
  return slotEl?.getAttribute?.("data-advisory-dismissed") === "1"
    || slotEl?.dataset?.advisoryDismissed === "1";
}

/**
 * Conecta os botões de revisar e ignorar renderizados no banner consultivo.
 * @param {HTMLElement} slotEl Elemento que contém o banner.
 * @param {{ onIgnore?: () => void, onReview?: () => void }} [options={}] Callbacks de interação.
 * @returns {void}
 */
function wireAdvisoryBannerActions(slotEl, { onIgnore, onReview } = {}) {
  const ignoreBtn = slotEl.querySelector?.('[data-advisory-action="publish-anyway"]');
  ignoreBtn?.addEventListener?.("click", () => {
    slotEl.setAttribute?.("data-advisory-dismissed", "1");
    if (slotEl.dataset) slotEl.dataset.advisoryDismissed = "1";
    slotEl.innerHTML = "";
    slotEl.hidden = true;
    if (typeof onIgnore === "function") onIgnore();
  });
  const reviewBtn = slotEl.querySelector?.('[data-advisory-action="review"]');
  reviewBtn?.addEventListener?.("click", () => {
    slotEl.innerHTML = "";
    slotEl.hidden = true;
    document.getElementById?.("inline-topic-body")?.focus?.();
    if (typeof onReview === "function") onReview();
  });
}

/**
 * Executa o aviso local preventivo sobre título e corpo do compositor.
 * Nunca bloqueia publicação quando não há slot/interação ou após clique em ignorar (`data-advisory-dismissed`).
 *
 * @param {string|{ title?: string, body?: string }} draft Rascunho do compositor.
 * @param {HTMLElement|null} [slotEl=null] Slot opcional onde o banner consultivo é exibido.
 * @param {{ onIgnore?: () => void, onReview?: () => void }} [options={}] Callbacks dos botões do banner.
 * @returns {{ proceed: boolean, advisoryOnly: true, blocksPublish: false, result: object, dismissed: boolean }}
 * Resultado consultivo indicando se o fluxo deve seguir imediatamente.
 */
export function checkComposerAdvisory(draft, slotEl = null, options = {}) {
  const result = analyzePrePublishAdvisory(buildAdvisoryText(draft));
  if (!result.hasWarnings) {
    clearAdvisorySlot(slotEl);
    return { proceed: true, advisoryOnly: true, blocksPublish: false, result, dismissed: false };
  }
  if (!slotEl) {
    return { proceed: true, advisoryOnly: true, blocksPublish: false, result, dismissed: false };
  }
  if (isAdvisoryDismissed(slotEl)) {
    clearAdvisorySlot(slotEl);
    return { proceed: true, advisoryOnly: true, blocksPublish: false, result, dismissed: true };
  }
  slotEl.innerHTML = renderLocalAdvisoryBanner(result);
  slotEl.hidden = false;
  wireAdvisoryBannerActions(slotEl, options);
  return { proceed: false, advisoryOnly: true, blocksPublish: false, result, dismissed: false };
}

/**
 * Localiza o slot opcional de aviso consultivo associado ao compositor inline.
 * @param {HTMLElement|null} form Formulário do compositor.
 * @returns {HTMLElement|null} Elemento do slot, ou `null` quando ausente.
 */
function resolveAdvisorySlot(form) {
  return document.getElementById?.("inline-composer-advisory")
    || form?.querySelector?.("[data-advisory-slot]")
    || null;
}

/**
 * Lê corpo, slug de comunidade e presença de mídia do compositor inline.
 * @param {import("./inline-composer-state.js").ComposerDraft} draft Rascunho da montagem que publica.
 * @returns {{ bodyRaw: string, commSlug: string, hasMedia: boolean }} Dados atuais do formulário.
 */
function readInlineDraftInputs(draft) {
  const bodyRaw = document.getElementById("inline-topic-body")?.value?.trim() || "";
  const commSlug = document.getElementById("inline-topic-comm")?.value?.trim().toLowerCase() || "geral";
  const hasMedia = Boolean(draft.imageDataUrl || draft.media.dataUrl);
  return { bodyRaw, commSlug, hasMedia };
}

/**
 * O que a tela faz quando a publicação termina: sincroniza e recolhe o compositor, avisa, move o foco e chama o `onPublished`
 * (que redesenha a Ágora ou navega) ou recarrega a página. A publicação demora (assina, grava, sobe) e a pessoa pode ter saído
 * da tela do compositor nesse meio tempo: só uma montagem ainda no documento mexe na tela, move o foco, chama o callback ou
 * recarrega; numa montagem que saiu o post já foi publicado e o toast avisa, e a tela de agora fica como está.
 * A vida da montagem é medida UMA vez, antes do callback: o `onPublished` da Ágora (`showHome`) redesenha a própria tela e
 * troca a raiz `#feed-inline-composer`, e medir depois dele tomaria a montagem que se redesenhou por uma que saiu. Para a
 * pessoa que sai DURANTE a parte assíncrona do callback, vale o endereço: lido depois da parte síncrona (o `onPublished` da
 * criação de tópico é a própria navegação, `location.hash = …`, e ela não é uma saída) e conferido de novo depois do `await`.
 * @param {{ state: object, draft: object, permaResult: object|null, signed: object, onPublished?: Function }} ctx Contexto da publicação.
 * @returns {Promise<{ onScreen: boolean, toast: HTMLElement|undefined }>} Se a pessoa continua na tela do compositor (a folha
 * de ecoar pode abrir ali) e o aviso da publicação.
 */
async function finishPublishOnScreen({ state, draft, permaResult, signed, onPublished }) {
  const live = composerIsLive(state);
  if (live) {
    syncInlineComposerUi(draft);
    collapseInlineComposer();
  }
  const toast = showPublishToast(permaResult);
  if (!live) return { onScreen: false, toast };
  focusAfterComposePublish();
  const running = typeof onPublished === "function" ? onPublished(signed) : location.reload();
  const hashAfterSyncPart = globalThis.location?.hash;
  await running;
  return { onScreen: globalThis.location?.hash === hashAfterSyncPart, toast };
}

/**
 * Abre a folha de ecoar do post que acabou de sair ("Publicar & Ecoar"), se a pessoa ainda está na tela do compositor. A folha
 * prende o foco e abre por cima da tela de agora: com a pessoa já em outra tela (a publicação demorou e ela saiu), abri-la ali
 * seria um diálogo que ela não pediu naquela tela. Nesse caso o post continua publicado e um aviso diz como ecoar depois (o
 * botão Compartilhar do post). O `onScreen` vem de `finishPublishOnScreen`, medido antes do callback.
 * @param {boolean} onScreen Se a pessoa continua na tela do compositor.
 * @param {object} signed Post assinado que acabou de ser publicado.
 * @returns {Promise<void>}
 */
async function openEchoSheetIfOnScreen(onScreen, signed) {
  const { openExplodeSheet } = await explodeDispatch.load();
  if (onScreen) openExplodeSheet(signed);
  else share.showToast("Publicado. Para ecoar depois, toque em Compartilhar no post.");
}

/**
 * Executa publicação de tópico com validação de canal, persistência e reset da UI. Publica só o rascunho da montagem do
 * `state` (`state.draft`); se a tela dela já foi trocada quando a publicação termina, zera o rascunho dela e deixa a tela
 * nova como está.
 * @param {HTMLFormElement} form Elemento do formulário.
 * @param {((signed: object) => Promise<void>|void)|undefined} onPublished Callback pós publicação.
 * @param {object} state Estado do controlador da montagem.
 * @param {boolean} [shouldEcho=false] Se deve abrir a folha de ecoar em seguida.
 * @returns {Promise<void>}
 */
export async function executeInlinePublish(form, onPublished, state, shouldEcho = false) {
  const draft = state?.draft ?? currentDraft();
  const { bodyRaw, commSlug, hasMedia } = readInlineDraftInputs(draft);
  if (!bodyRaw && !hasMedia) return;
  const author = localAccount.getCachedRouteIdSync();
  if (!(await assertCanPostTopic(commSlug))) return;

  const { title, body } = postOwnership.deriveTopicTitleFromBody(bodyRaw);
  const slotEl = resolveAdvisorySlot(form);
  const advisory = checkComposerAdvisory({ title, body }, slotEl, {
    onIgnore: () => { void executeInlinePublish(form, onPublished, state, shouldEcho); },
  });
  if (!advisory.proceed) return;

  const payload = buildInlineTopicPayload({ title, body, commSlug, draft });
  const { signed, permaResult, blob } = await broadcastAndPersistInlineTopic(payload, title, body, commSlug, { deferBroadcast: true, author });

  form.reset();
  clearMedia(state);
  const { onScreen, toast } = await finishPublishOnScreen({ state, draft, permaResult, signed, onPublished });

  let undoBtn;
  const { undo } = scheduleInlineBroadcast({ signed, blob, bodyRaw, onSent: () => undoBtn?.remove?.() });
  if (shouldEcho) await openEchoSheetIfOnScreen(onScreen, signed);
  undoBtn = attachUndoButtonToToast(toast, undo);
}

const SUBMIT_BUTTON_LABELS = { "btn-inline-submit": "Publicar", "btn-inline-echo": "🚀 Publicar & Ecoar" };

/**
 * Atualiza o estado de habilitação e texto dos botões de envio.
 * @param {boolean} isSubmitting Se a publicação está em andamento.
 * @returns {void}
 */
export function updateSubmitButtonsState(isSubmitting) {
  for (const [id, idleLabel] of Object.entries(SUBMIT_BUTTON_LABELS)) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.disabled = isSubmitting;
    btn.textContent = isSubmitting ? "Publicando…" : idleLabel;
  }
}

/**
 * Conecta o evento de submissão do formulário do compositor inline. A trava de "publicando" é da montagem (`state.submitting`):
 * uma publicação que não terminou numa tela já trocada não impede a publicação da tela nova.
 * @param {HTMLFormElement|null} form Formulário do compositor.
 * @param {((signed: object) => Promise<void>|void)|undefined} onPublished Callback pós publicação.
 * @param {object} state Estado do controlador da montagem.
 * @returns {void}
 */
export function bindFormSubmit(form, onPublished, state) {
  let shouldEchoNext = false;
  document.getElementById("btn-inline-echo")?.addEventListener("click", () => {
    shouldEchoNext = true;
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.submitting) return;
    const isEcho = shouldEchoNext;
    shouldEchoNext = false;
    state.submitting = true;
    updateSubmitButtonsState(true);
    try {
      await executeInlinePublish(form, onPublished, state, isEcho);
    } catch (err) {
      share.showToast(`Erro ao publicar: ${err.message}`, "error");
    } finally {
      state.submitting = false;
      if (composerIsLive(state)) updateSubmitButtonsState(false);
    }
  });
}
