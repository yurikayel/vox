/**
 * @file Fachada do compositor inline do feed: expansão, mídia leve para a malha, comunidade, rascunho do texto e publicação.
 */
import * as share from "../share.js";
import { TAB_SYNC_CHANNEL, getCachedRouteIdSync, onActiveAccountChange } from "../identity/index.js";
import {
  syncInlineComposerUi,
  collapseInlineComposer,
  populateCommunityDatalist,
  expandInlineComposer,
  clearMedia,
  bindComposerDraft,
  accountOnDevice,
  composerIsLive,
  draftOnlyInTab,
  dropDraftsOfGoneAccounts,
  forgetDraftsInTab,
  forgetTabDraft,
  listTabDrafts,
  onForgetDrafts,
  onPublishUndone,
  POST_DRAFTS_KEY,
  readPostDrafts,
  setPreviewVisible,
  writePostDraft,
} from "./inline-composer-state.js";
import {
  createVoiceRecordMachine,
  createComposerControllerState,
  bindVoiceButtons,
} from "./inline-composer-voice.js";
import {
  bindMediaFileInputs,
  bindFilterAndAspectBars,
  bindEditPanels,
} from "./inline-composer-media.js";
import { bindPhotoTagging } from "./inline-composer-tags.js";
import { lazyModule } from "./lazy-module.js";

export {
  syncInlineComposerUi,
  collapseInlineComposer,
  populateCommunityDatalist,
  expandInlineComposer,
  createVoiceRecordMachine,
  setPreviewVisible,
};

/** Publicação, aviso preventivo e envio P2P/permaweb do compositor inline sob demanda (PM-01). */
export const inlineComposerPublish = lazyModule(() => import("./inline-composer-publish.js"));

const SUBMIT_BUTTON_LABELS = { "btn-inline-submit": "Publicar", "btn-inline-echo": "🚀 Publicar & Ecoar" };

function clearAdvisorySlot(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = "";
  slotEl.hidden = true;
  slotEl.removeAttribute?.("data-advisory-dismissed");
  if (slotEl.dataset) delete slotEl.dataset.advisoryDismissed;
}

function resetAdvisoryDismissed(form) {
  const slot = document.getElementById?.("inline-composer-advisory")
    || form?.querySelector?.("[data-advisory-slot]")
    || null;
  slot?.removeAttribute?.("data-advisory-dismissed");
}

function setSubmitButtonsBusy(isSubmitting) {
  for (const [id, idleLabel] of Object.entries(SUBMIT_BUTTON_LABELS)) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.disabled = isSubmitting;
    btn.textContent = isSubmitting ? "Publicando…" : idleLabel;
  }
}

async function loadPublishModule() {
  try {
    return await inlineComposerPublish.load();
  } catch {
    if (globalThis.voxUpdate?.ready) globalThis.voxUpdate.showBlocked();
    else share.showToast("Não deu para carregar a publicação agora. Confira a conexão e tente de novo.", "error");
    return null;
  }
}

function bindLazyFormSubmit(form, onPublished, state) {
  let shouldEchoNext = false;
  document.getElementById("btn-inline-echo")?.addEventListener("click", () => {
    shouldEchoNext = true;
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.submitting) return;
    const isEcho = shouldEchoNext || e.submitter?.id === "btn-inline-echo";
    shouldEchoNext = false;
    state.submitting = true;
    setSubmitButtonsBusy(true);
    try {
      const publish = await loadPublishModule();
      if (!publish) return;
      await publish.executeInlinePublish(form, onPublished, state, isEcho);
    } catch (err) {
      share.showToast(`Erro ao publicar: ${err.message}`, "error");
    } finally {
      resetAdvisoryDismissed(form);
      state.submitting = false;
      if (composerIsLive(state)) setSubmitButtonsBusy(false);
    }
  });
}

const DRAFT_SAVE_DELAY_MS = 400;
const POST_TEXT_MAX = 2000;
const DRAFT_SAVED = "Rascunho guardado neste aparelho.";
const DRAFT_NOT_SAVED = "Não deu para guardar o rascunho neste aparelho. Se você fechar ou recarregar a Vox, o texto se perde.";
const DRAFT_BAR_HTML = `<div class="inline-draft-bar">
  <span id="inline-draft-status" role="status"></span>
  <button type="button" class="btn btn-outline btn-sm" id="btn-inline-draft-discard" aria-label="Descartar rascunho" hidden>Descartar</button>
</div>`;

/** Publicações em andamento, por conta e lugar. Fica só na memória: depois de recarregar, o texto de uma falha reaparece. @type {Map<string, object>} */
const publishing = new Map();
/** Últimos textos publicados, para o Desfazer. @type {Array<object>} */
let sentTexts = [];
/** Texto da montagem mais recente do compositor. @type {object|null} */
let kept = null;
let draftEventsBound = false;

/** Endereço da tela de cada lugar, para voltar a ele. @type {Map<string, string>} */
const hrefs = new Map();

/** Onde o aviso de versão nova confere se o aparelho tem o texto. */
const storedAt = (account, place, name = "text") => JSON.stringify([`${POST_DRAFTS_KEY}:${account}`, place, name]);

/** Diz em `data-draft-at` onde cada campo é gravado; se já foi, o aviso confere na hora. */
function markPlace({ field, comm, account, place }) {
  field.dataset.draftAt = storedAt(account, place);
  if (place === "c:" && comm) comm.dataset.draftAt = storedAt(account, place, "comm");
}

/** Textos da aba para o aviso de versão nova, menos o que está à vista. O de outra conta não diz qual é. */
function unsentPosts() {
  const seen = kept && composerIsLive(kept.state) ? kept : {};
  return listTabDrafts().filter((d) => d.account !== seen.account || d.place !== seen.place).map(({ account, place, text }) => {
    const mine = account === getCachedRouteIdSync();
    return { what: mine ? "o post que estava escrevendo" : "um post de outra conta deste aparelho", href: mine ? hrefs.get(place) : undefined, stored: storedAt(account, place), text };
  });
}

/**
 * Mostra no compositor se o texto ficou guardado, o botão Descartar e, na faixa recolhida, o começo do rascunho.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function showDraftStatus(k) {
  const text = k.field.value.trim();
  markPlace(k);
  if (k.status) {
    const message = !text || k.saved === null ? "" : k.saved ? `${DRAFT_SAVED} Só o texto.` : DRAFT_NOT_SAVED;
    if (k.status.textContent !== message) k.status.textContent = message;
  }
  if (k.discard) k.discard.hidden = !text;
  const label = k.strip?.querySelector(".inline-composer-placeholder");
  if (!label) return;
  k.emptyLabel ??= label.textContent;
  label.textContent = text ? `Rascunho: ${text.slice(0, 80)}` : k.emptyLabel;
  label.classList.toggle("is-draft", Boolean(text));
  k.strip.setAttribute("aria-label", text ? `${label.textContent} (continuar)` : "Abrir formulário de publicação");
}

/**
 * Grava agora o que ainda espera gravação. Durante a publicação não grava: o texto guardado é o que foi enviado.
 * @param {object|null} k Texto da montagem.
 * @returns {void}
 */
function saveKeptText(k) {
  clearTimeout(k?.timer);
  if (!k?.dirty || k.state.submitting) return;
  k.saved = writePostDraft({ account: k.account, place: k.place, text: k.field.value, comm: k.comm?.value || "" });
  k.dirty = !k.saved;
  showDraftStatus(k);
}

/**
 * Anota que a pessoa escreveu e agenda a gravação.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function noteTyping(k) {
  k.dirty = true;
  k.touched = true;
  clearTimeout(k.timer);
  k.timer = setTimeout(() => saveKeptText(k), DRAFT_SAVE_DELAY_MS);
  k.timer?.unref?.();
  showDraftStatus(k);
}

/**
 * Esvazia o campo e esquece o que esperava gravação, sem mexer no que está guardado.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function emptyField(k) {
  clearTimeout(k.timer);
  Object.assign(k, { dirty: false, touched: false, saved: null });
  k.field.value = "";
  clearAdvisorySlot(k.state.root?.querySelector("[data-advisory-slot]"));
  if (k.comm && k.place === "c:") k.comm.value = "";
}

/**
 * Põe no campo o rascunho do lugar, se há um e ele não está sendo publicado agora. A comunidade que a tela preencheu não muda.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function restoreKeptText(k) {
  const busy = publishing.get(`${k.account}|${k.place}`)?.submitting;
  const draft = busy ? null : readPostDrafts(k.account)[k.place];
  if (typeof draft?.text === "string") {
    k.field.value = draft.text.slice(0, POST_TEXT_MAX);
    if (k.comm && k.place === "c:") k.comm.value = String(draft.comm || "").slice(0, 64);
    k.saved = !draftOnlyInTab(k.account);
  }
  showDraftStatus(k);
  if (composerIsLive(k.state)) syncInlineComposerUi(k.state.draft);
}

/**
 * No envio: grava o texto e guarda o que saiu, para apagar o rascunho quando a publicação der certo.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function holdSentText(k) {
  if (k.state.submitting) return;
  saveKeptText(k);
  k.sent = { account: k.account, place: k.place, text: k.field.value, comm: k.comm?.value || "" };
  publishing.set(`${k.account}|${k.place}`, k.state);
}

/**
 * Publicou (o formulário só é limpo quando dá certo): apaga o rascunho do que saiu. Se a pessoa já escreveu outro texto no mesmo
 * lugar, em outra montagem, o dela fica.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function forgetSentText(k) {
  const { sent } = k;
  if (!sent) return;
  k.sent = null;
  if (readPostDrafts(sent.account)[sent.place]?.text === sent.text) writePostDraft({ ...sent, text: "" });
  sentTexts = [...sentTexts, sent].slice(-3);
  if (sent.account === k.account) emptyField(k);
  showDraftStatus(k);
}

/**
 * Desfazer: devolve o texto ao rascunho da conta e do lugar de onde ele saiu. Quem desfaz põe o texto no campo que estiver na tela, que
 * pode ser de outro lugar ou de outra conta; essa cópia não é gravada. Um texto mais novo no mesmo lugar não é trocado.
 * @returns {void}
 */
function bringBackUndoneText() {
  const onScreen = kept && composerIsLive(kept.state) ? kept : null;
  const shown = onScreen?.field.value.trim();
  const sent = sentTexts.find((s) => s.text.trim() === shown) || sentTexts[sentTexts.length - 1];
  if (!sent) return;
  sentTexts = sentTexts.filter((s) => s !== sent);
  if (shown === sent.text.trim()) emptyField(onScreen);
  else saveKeptText(onScreen);
  if (!readPostDrafts(sent.account)[sent.place]) writePostDraft(sent);
  if (onScreen) restoreKeptText(onScreen);
}

/**
 * A conta ativa mudou com o compositor aberto: o texto e o anexo saem da tela, e entra o rascunho de quem chegou. Se ainda não havia
 * conta, quem escreveu é quem acabou de criá-la: o texto fica.
 * @returns {void}
 */
function followActiveAccount() {
  const k = kept;
  const active = getCachedRouteIdSync();
  if (!k || k.account === active) return;
  if (!k.account) {
    forgetTabDraft("");
    Object.assign(k, { account: active, dirty: true });
    if (k.sent) k.sent.account = active;
    saveKeptText(k);
    return;
  }
  if (active) saveKeptText(k);
  emptyField(k);
  clearMedia(k.state);
  k.account = active;
  restoreKeptText(k);
}

/**
 * Diz que o texto ficou guardado (ou que não deu), uma vez por texto escrito.
 * @param {object|null} k Texto da montagem.
 * @returns {void}
 */
function announceDraft(k) {
  if (!k?.touched || k.state.submitting || !k.field.value.trim()) return;
  saveKeptText(k);
  k.touched = false;
  if (k.saved) share.showToast(`${DRAFT_SAVED} Foto, voz e vídeo não ficam guardados.`);
  else share.showToast(DRAFT_NOT_SAVED, "warning");
}

/**
 * Os dados do aparelho vão ser apagados: o texto sai da tela, da espera e da lista do Desfazer.
 * @returns {void}
 */
function forgetKeptText() {
  sentTexts = [];
  if (!kept) return;
  kept.sent = null;
  emptyField(kept);
  showDraftStatus(kept);
}

/**
 * Escuta outra aba apagar os dados do aparelho. O aviso chega antes de a conta sumir, e esta aba ainda gravaria ao fechar; sem canal
 * entre abas, o aviso é a conta sumir do armazenamento.
 * @returns {void}
 */
function listenToDeviceWipe() {
  globalThis.addEventListener?.("storage", () => {
    if (kept?.account && !accountOnDevice(kept.account)) forgetDraftsInTab();
  });
  if (!globalThis.BroadcastChannel) return;
  const channel = new BroadcastChannel(TAB_SYNC_CHANNEL);
  channel.onmessage = (e) => { if (e.data?.kind === "wipe") forgetDraftsInTab(); };
  channel.unref?.();
}

/**
 * Liga, uma vez, os avisos do navegador que antecedem o fim da aba ou da tela. Celular costuma fechar a aba já escondida sem
 * `pagehide`: por isso grava também ao esconder.
 * @returns {void}
 */
function bindDraftEvents() {
  if (draftEventsBound) return;
  draftEventsBound = true;
  const saveNow = () => saveKeptText(kept);
  globalThis.addEventListener?.("pagehide", saveNow);
  globalThis.document?.addEventListener?.("visibilitychange", saveNow);
  globalThis.addEventListener?.("hashchange", () => announceDraft(kept));
  onActiveAccountChange(followActiveAccount);
  globalThis.voxUpdate?.keepsDraft?.("post", unsentPosts);
  listenToDeviceWipe();
}

/**
 * Apaga o texto e o rascunho a pedido da pessoa.
 * @param {object} k Texto da montagem.
 * @returns {void}
 */
function discardDraft(k) {
  writePostDraft({ account: k.account, place: k.place, text: "", comm: "" });
  emptyField(k);
  showDraftStatus(k);
  if (k.status) k.status.textContent = "Rascunho descartado.";
  syncInlineComposerUi(k.state.draft);
  k.field.focus();
}

/**
 * Guarda o texto da montagem enquanto a pessoa escreve e traz de volta o que ficou por terminar neste lugar.
 * @param {{ root: HTMLElement, draft: ComposerDraft, submitting?: boolean }} state Estado do controlador da montagem.
 * @returns {void}
 */
function keepDraftText(state) {
  saveKeptText(kept);
  kept = null;
  const field = document.getElementById("inline-topic-body");
  const form = document.getElementById("form-inline-topic");
  if (!field || !form) return;
  bindDraftEvents();
  dropDraftsOfGoneAccounts();
  form.querySelector(".inline-composer-form-head")?.insertAdjacentHTML("afterend", DRAFT_BAR_HTML);
  const comm = document.getElementById("inline-topic-comm");
  const k = {
    state, field, comm, account: getCachedRouteIdSync(), place: `c:${(comm?.value || "").trim().toLowerCase()}`,
    strip: state.root.querySelector(".inline-composer-collapsed"), status: document.getElementById("inline-draft-status"),
    discard: document.getElementById("btn-inline-draft-discard"), saved: null, dirty: false, touched: false, sent: null, timer: null,
  };
  kept = k;
  hrefs.set(k.place, globalThis.location?.hash);
  state.root.dataset.account = k.account || "";
  field.addEventListener("input", () => noteTyping(k));
  comm?.addEventListener("input", () => noteTyping(k));
  k.discard?.addEventListener("click", () => discardDraft(k));
  // Na captura da raiz: roda antes de o formulário marcar "publicando".
  state.root.addEventListener("submit", () => holdSentText(k), true);
  form.addEventListener("reset", () => forgetSentText(k));
  restoreKeptText(k);
}

/**
 * Esc: guarda e avisa se há texto novo, solta o anexo e a gravação, recolhe e deixa o foco na faixa que reabre.
 * @param {KeyboardEvent} e Tecla.
 * @param {object} state Estado do controlador da montagem.
 * @returns {void}
 */
function leaveOnEscape(e, state) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  announceDraft(kept);
  clearMedia(state);
  syncInlineComposerUi(state.draft);
  collapseInlineComposer();
  state.root.querySelector(".inline-composer-collapsed")?.focus();
}

onPublishUndone(bringBackUndoneText);
onForgetDrafts(forgetKeptText);

/**
 * Liga formulário, mídia e publicação do compositor inline no feed.
 *
 * @param {() => void} [onPublished] Callback após publicar com sucesso.
 * @returns {void}
 */
export function attachInlineComposerHandlers(onPublished) {
  const root = document.getElementById("feed-inline-composer");
  if (!root) return;

  const collapsed = root.querySelector(".inline-composer-collapsed");
  const form = document.getElementById("form-inline-topic");
  const removeBtn = document.getElementById("btn-inline-remove-img");
  const textarea = document.getElementById("inline-topic-body");
  const state = createComposerControllerState();
  state.root = root;
  bindComposerDraft(root, state.draft);

  collapsed?.addEventListener("click", () => expandInlineComposer());
  collapsed?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); expandInlineComposer(); }
  });
  removeBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    clearMedia(state);
    syncInlineComposerUi(state.draft);
  });
  textarea?.addEventListener("input", () => syncInlineComposerUi(state.draft));
  form?.addEventListener("keydown", (e) => leaveOnEscape(e, state));

  bindEditPanels(root);
  bindVoiceButtons(state);
  bindMediaFileInputs(state);
  bindFilterAndAspectBars(state);
  bindPhotoTagging(state);
  bindLazyFormSubmit(form, onPublished, state);
  keepDraftText(state);
}
