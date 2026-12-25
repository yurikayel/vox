/**
 * @file Estado e controles de visualização/DOM do compositor inline, e o texto do post em escrita guardado no aparelho.
 *
 * O texto fica em `<POST_DRAFTS_KEY>:<conta>`, um por lugar (a comunidade que a tela preencheu, ou a Ágora). Quem guarda é sempre a
 * conta que abriu o compositor, não a ativa na hora de gravar: em aparelho dividido, uma pessoa não vê o texto da outra.
 */
import * as cacheNode from "../cache-node.js";
import { escapeHtml } from "../shared/html.js";
import { readAccountData, writeAccountData } from "../social.js";
import { getCachedRouteIdSync, listVaultAccountsSync } from "../identity/index.js";

/** Formato aceito para o id de uma comunidade vinda de fora (mesmo de `COMMUNITY_ID_PATTERN` do espelho). @type {RegExp} */
const COMMUNITY_SLUG_RE = /^[a-zA-Z0-9._-]{1,128}$/;

/**
 * Rascunho de anexos de UMA montagem do compositor inline: foto (data URL), mídia ativa (tipo, dataUrl e tamanho), proporção
 * da foto e marcações de pessoas. O compositor é desenhado de novo a cada montagem de tela (Ágora, criação de tópico, perfil)
 * e o DOM novo nasce sem prévia nem chips; o rascunho nasce vazio junto com ele. Fora dele, um anexo
 * de uma tela sairia, invisível, no post publicado em outra.
 * @typedef {{ imageDataUrl: string, media: { type: string, dataUrl: string, byteLength: number }, aspectRatio: string, photoTags: Array<object> }} ComposerDraft
 */

/**
 * Cria um rascunho vazio.
 * @returns {ComposerDraft}
 */
export function createComposerDraft() {
  return { imageDataUrl: "", media: { type: "", dataUrl: "", byteLength: 0 }, aspectRatio: "original", photoTags: [] };
}

/** Rascunho de cada compositor montado, pela raiz `#feed-inline-composer` dele: sai da memória com o DOM. @type {WeakMap<object, ComposerDraft>} */
const draftsByRoot = new WeakMap();

/**
 * Liga o rascunho à raiz do compositor montado (chamado na montagem, com um rascunho vazio).
 * @param {object} root Raiz `#feed-inline-composer` desta montagem.
 * @param {ComposerDraft} draft Rascunho da montagem.
 * @returns {void}
 */
export function bindComposerDraft(root, draft) {
  draftsByRoot.set(root, draft);
}

/**
 * Rascunho do compositor que está no documento agora (vazio se não há compositor montado ou ele não foi ligado).
 * @returns {ComposerDraft}
 */
export function currentDraft() {
  const root = globalThis.document?.getElementById?.("feed-inline-composer");
  return (root && draftsByRoot.get(root)) || createComposerDraft();
}

/**
 * Diz se a montagem do compositor do `state` ainda está no documento. Uma tarefa assíncrona dela (processar foto, ler áudio,
 * terminar a gravação, publicar) que termina depois da troca de tela escreve só no rascunho dela e não mexe no DOM, que a
 * essa altura é de outra montagem. Sem raiz registrada (testes, controlador solto) conta como montada.
 * @param {{ root?: { isConnected?: boolean } }|undefined} state Estado do controlador da montagem.
 * @returns {boolean}
 */
export function composerIsLive(state) {
  return !state?.root || state.root.isConnected !== false;
}

/**
 * Mantém a classe `.hidden` e o atributo `hidden` da prévia em sincronia: a marcação usa os dois.
 * @param {HTMLElement|null} el Elemento alvo.
 * @param {boolean} visible Se deve ficar visível.
 * @returns {void}
 */
export function setPreviewVisible(el, visible) {
  if (!el) return;
  el.classList.toggle("hidden", !visible);
  el.hidden = !visible;
}

/**
 * Marca qual botão de uma barra de escolha está ligado: a classe `active` (visual) e `aria-pressed` (leitor de tela).
 * @param {Iterable<HTMLElement>} buttons Botões da barra.
 * @param {(btn: HTMLElement) => boolean} isOn Diz se o botão é o escolhido.
 * @returns {void}
 */
export function markChoice(buttons, isOn) {
  for (const b of buttons) {
    const on = isOn(b);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  }
}

/**
 * Formata tamanho em bytes para KB ou MB.
 * @param {number} bytes Quantidade de bytes.
 * @returns {string} Texto formatado com unidade.
 */
export function formatAttachmentSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

const ATTACHMENT_ICONS = { image: "🖼️", audio: "🎵", voice: "🎙️", video: "🎬" };

/**
 * Atualiza linha de metadados do anexo atual abaixo da miniatura.
 * @param {string} kind Tipo do anexo ("image", "audio", "voice", "video" ou vazio).
 * @param {string} name Nome do anexo.
 * @param {number} bytes Tamanho em bytes.
 * @returns {void}
 */
export function setAttachmentMeta(kind, name, bytes) {
  const el = document.getElementById("inline-topic-attach-meta");
  if (!el) return;
  if (!kind) {
    el.textContent = "";
    setPreviewVisible(el, false);
    return;
  }
  el.textContent = `${ATTACHMENT_ICONS[kind] || "📎"} ${name || "Anexo"} · ${formatAttachmentSize(bytes)}`;
  setPreviewVisible(el, true);
}

/**
 * Reseta elementos de input e elementos de prévia de mídia no DOM.
 * @returns {void}
 */
export function resetMediaDomElements() {
  const fileInput = document.getElementById("inline-topic-file");
  const audioInput = document.getElementById("inline-topic-audio");
  const videoInput = document.getElementById("inline-topic-video");
  const previewWrap = document.getElementById("inline-topic-preview-wrap");
  const previewImg = document.getElementById("inline-topic-preview");
  const previewAudio = document.getElementById("inline-topic-preview-audio");
  const previewAudioWrap = document.getElementById("inline-topic-preview-audio-wrap");
  const previewVideo = document.getElementById("inline-topic-preview-video");
  const previewVideoWrap = document.getElementById("inline-topic-preview-video-wrap");

  if (fileInput) fileInput.value = "";
  if (audioInput) audioInput.value = "";
  if (videoInput) videoInput.value = "";
  setPreviewVisible(previewWrap, false);
  if (previewImg) {
    previewImg.removeAttribute("src");
    setPreviewVisible(previewImg, false);
    previewImg.classList.remove("composer-aspect-1-1", "composer-aspect-4-3", "composer-aspect-16-9");
    previewImg.classList.add("composer-aspect-original");
  }
  if (previewAudio) previewAudio.removeAttribute("src");
  setPreviewVisible(previewAudioWrap, false);
  if (previewVideo) previewVideo.removeAttribute("src");
  setPreviewVisible(previewVideoWrap, false);
  setAttachmentMeta("", "", 0);
  if (previewWrap) previewWrap.dataset.open = "";
}

/**
 * Restaura o estado padrão das barras de controle de mídia e filtros.
 * @returns {void}
 */
export function resetMediaControlBars() {
  const filterBar = document.getElementById("lofi-filter-bar");
  if (filterBar) filterBar.style.display = "flex";
  const aspectBar = document.getElementById("composer-aspect-bar");
  if (aspectBar) aspectBar.style.display = "none";
  const tagBar = document.getElementById("composer-tag-bar");
  if (tagBar) tagBar.style.display = "none";
  const tagsChips = document.getElementById("inline-composer-tags-chips");
  if (tagsChips) tagsChips.innerHTML = "";
  const badge = document.getElementById("lofi-weight-badge");
  if (badge) badge.textContent = "⚡ ~45 KB (mídia leve para enviar)";
}

/**
 * Limpa toda a mídia anexada do rascunho da montagem (a do `state`, ou a do compositor que está no documento) e reseta os
 * controles visuais e de gravação. Se a montagem do `state` já saiu do documento, zera só o rascunho dela: o DOM que existe
 * agora é de outra montagem e não é tocado.
 * @param {object} [state] Estado do controlador de gravação/mídia da montagem.
 * @param {{ stopRecording?: boolean }} [options] `stopRecording: false` limpa só os anexos e deixa a gravação em andamento
 * (quem acabou de pedir o microfone limpa a mídia anterior sem derrubar a própria gravação).
 * @returns {void}
 */
export function clearMedia(state, { stopRecording = true } = {}) {
  if (stopRecording) state?.cleanupRecordingState?.();
  if (state) {
    state.rawSourceFile = null;
    state.activeLofiFilter = "normal";
  }
  const draft = state?.draft ?? currentDraft();
  Object.assign(draft, createComposerDraft());
  if (!composerIsLive(state)) return;
  resetMediaDomElements();
  resetMediaControlBars();
}

/**
 * Configura as barras de filtro, aspecto e tags para a prévia de imagem.
 * @returns {void}
 */
export function setupImagePreviewBars() {
  const previewImg = document.getElementById("inline-topic-preview");
  const previewWrap = document.getElementById("inline-topic-preview-wrap");
  const previewAudioWrap = document.getElementById("inline-topic-preview-audio-wrap");
  const previewVideoWrap = document.getElementById("inline-topic-preview-video-wrap");
  const filterBar = document.getElementById("lofi-filter-bar");
  const aspectBar = document.getElementById("composer-aspect-bar");
  const tagBar = document.getElementById("composer-tag-bar");
  const tagsChips = document.getElementById("inline-composer-tags-chips");

  setPreviewVisible(previewImg, true);
  setPreviewVisible(previewAudioWrap, false);
  setPreviewVisible(previewVideoWrap, false);
  if (filterBar) filterBar.style.display = "flex";
  if (filterBar) markChoice(filterBar.querySelectorAll(".lofi-filter-btn"), (b) => b.dataset.filter === "normal");
  if (aspectBar) aspectBar.style.display = "flex";
  if (aspectBar) markChoice(aspectBar.querySelectorAll(".composer-aspect-btn"), (b) => b.dataset.aspect === "original");
  if (tagBar) tagBar.style.display = "flex";
  if (tagsChips) tagsChips.innerHTML = "";
  previewImg?.classList.remove("composer-aspect-1-1", "composer-aspect-4-3", "composer-aspect-16-9");
  previewImg?.classList.add("composer-aspect-original");
  setPreviewVisible(previewWrap, true);
}

/**
 * Oculta barras de opções exclusivas de imagem.
 * @returns {void}
 */
export function hideComposerImageOptionBars() {
  const fb = document.getElementById("lofi-filter-bar");
  if (fb) fb.style.display = "none";
  const ab = document.getElementById("composer-aspect-bar");
  if (ab) ab.style.display = "none";
  const tb = document.getElementById("composer-tag-bar");
  if (tb) tb.style.display = "none";
}

let undoneListener = () => {};

/**
 * Registra quem devolve o texto quando a pessoa desfaz a publicação.
 * @param {() => void} fn Chamada com o post já apagado.
 * @returns {void}
 */
export function onPublishUndone(fn) {
  undoneListener = fn;
}

/**
 * Atualiza contadores e estado do botão publicar do compositor inline. O botão só habilita com texto ou com anexo do rascunho
 * da montagem que está na tela. Sem argumento, é o Desfazer da publicação que chama, com o post já apagado: o texto volta ao rascunho.
 * Qualquer outro chamador passa o `draft`.
 * @param {ComposerDraft} [draft] Rascunho da montagem (padrão: o do compositor que está no documento).
 * @returns {void}
 */
export function syncInlineComposerUi(draft) {
  if (!draft) {
    undoneListener();
    draft = currentDraft();
  }
  const root = document.getElementById("feed-inline-composer");
  if (!root) return;
  const textarea = document.getElementById("inline-topic-body");
  const charEl = document.getElementById("inline-topic-char");
  const submitBtn = document.getElementById("btn-inline-submit");
  const text = textarea ? textarea.value : "";
  const len = text.length;
  if (charEl) charEl.textContent = `${len} / 2000`;
  const hasContent = Boolean(text.trim() || draft.imageDataUrl || draft.media.dataUrl);
  if (submitBtn) submitBtn.disabled = !hasContent;
  const echoBtn = document.getElementById("btn-inline-echo");
  if (echoBtn) echoBtn.disabled = !hasContent;
}

/**
 * Atualiza elementos de prévia para áudio ou vídeo.
 * @param {"audio"|"video"} type Tipo da mídia.
 * @param {string} dataUrl Conteúdo em formato dataURL.
 * @param {string} weightLabel Texto do badge de peso estimado.
 * @param {ComposerDraft} [draft] Rascunho da montagem (padrão: o do compositor que está no documento).
 * @returns {void}
 */
export function updateComposerMediaPreview(type, dataUrl, weightLabel, draft = currentDraft()) {
  const isAudio = type === "audio";
  const mediaEl = document.getElementById(isAudio ? "inline-topic-preview-audio" : "inline-topic-preview-video");
  const wrap = document.getElementById(isAudio ? "inline-topic-preview-audio-wrap" : "inline-topic-preview-video-wrap");
  const otherWrap = document.getElementById(isAudio ? "inline-topic-preview-video-wrap" : "inline-topic-preview-audio-wrap");
  const previewImg = document.getElementById("inline-topic-preview");
  if (mediaEl) mediaEl.src = dataUrl;
  setPreviewVisible(wrap, true);
  setPreviewVisible(previewImg, false);
  setPreviewVisible(otherWrap, false);
  hideComposerImageOptionBars();
  const bg = document.getElementById("lofi-weight-badge");
  if (bg) bg.textContent = weightLabel;
  setPreviewVisible(document.getElementById("inline-topic-preview-wrap"), true);
  syncInlineComposerUi(draft);
}

/**
 * Recolhe o compositor inline e limpa mídia temporária.
 * @returns {void}
 */
export function collapseInlineComposer() {
  const root = document.getElementById("feed-inline-composer");
  if (!root) return;
  root.classList.add("is-collapsed");
  const form = document.getElementById("form-inline-topic");
  const collapsed = root.querySelector(".inline-composer-collapsed");
  form?.classList.add("hidden");
  collapsed?.classList.remove("hidden");
  collapsed?.setAttribute("aria-expanded", "false");
}

/**
 * Preenche o datalist de comunidades do compositor inline com ids locais conhecidos.
 * @returns {Promise<void>}
 */
export async function populateCommunityDatalist() {
  const datalist = document.getElementById("inline-comm-list");
  if (!datalist) return;
  const set = new Set(["geral", "politica", "musica", "tecnologia", "arte", "ciencia", "livre"]);
  try {
    const locals = await cacheNode.getLocalCommunities();
    for (const c of locals || []) {
      if (typeof c?.id === "string" && COMMUNITY_SLUG_RE.test(c.id)) set.add(c.id);
    }
  } catch {}
  datalist.innerHTML = Array.from(set)
    .map((slug) => `<option value="${escapeHtml(slug)}"></option>`)
    .join("");
}

/**
 * Expande o compositor inline e foca o campo de texto.
 * @returns {void}
 */
export function expandInlineComposer() {
  const root = document.getElementById("feed-inline-composer");
  if (!root) return;
  root.classList.remove("is-collapsed");
  const form = document.getElementById("form-inline-topic");
  const collapsed = root.querySelector(".inline-composer-collapsed");
  form?.classList.remove("hidden");
  collapsed?.classList.add("hidden");
  collapsed?.setAttribute("aria-expanded", "true");
  const textarea = document.getElementById("inline-topic-body");
  textarea?.focus();
  populateCommunityDatalist();
  syncInlineComposerUi(currentDraft());
}

/** Textos de post por terminar: `{ "c:<comunidade>": { text, comm } }` por conta; não sai do aparelho. @type {string} */
export const POST_DRAFTS_KEY = "vox-post-drafts-v1";

/** O que não coube no armazenamento, por conta: vale só nesta aba. @type {Map<string, object>} */
const draftsInTab = new Map();

let forgetListener = () => {};

/**
 * Registra quem esvazia o texto que está na tela quando os dados do aparelho vão ser apagados.
 * @param {() => void} fn Chamada sem argumentos.
 * @returns {void}
 */
export function onForgetDrafts(fn) {
  forgetListener = fn;
}

/**
 * Esquece todo texto em escrita que esta aba ainda tem de memória. Roda no começo de "Apagar conta local", antes de as chaves
 * saírem: a página grava o que está pendente ao fechar, e isso traria de volta o texto de quem acabou de se apagar.
 * @returns {void}
 */
export function forgetDraftsInTab() {
  draftsInTab.clear();
  forgetListener();
}

/**
 * Diz se a conta ainda está neste aparelho: é a ativa ou está na lista.
 * @param {string} account Conta.
 * @returns {boolean}
 */
export function accountOnDevice(account) {
  return Boolean(account) && (account === getCachedRouteIdSync() || listVaultAccountsSync().some((a) => a.routeId === account));
}

/**
 * Lê os rascunhos de uma conta.
 * @param {string} account Conta, ou "" sem conta.
 * @returns {Record<string, { text: string, comm: string }>}
 */
export function readPostDrafts(account) {
  if (draftsInTab.has(account)) return draftsInTab.get(account);
  if (!account) return {};
  try {
    return JSON.parse(readAccountData(POST_DRAFTS_KEY, account)) || {};
  } catch {
    return {};
  }
}

/**
 * Guarda o texto de um lugar; vazio apaga. O que não couber fica na memória da aba. De uma conta que já saiu do aparelho, não guarda
 * nada, nem na memória.
 * @param {{ account: string, place: string, text: string, comm: string }} entry Texto, de quem e de onde.
 * @returns {boolean} `true` se o aparelho guardou.
 */
export function writePostDraft({ account, place, text, comm }) {
  if (account && !accountOnDevice(account)) {
    draftsInTab.delete(account);
    return false;
  }
  const drafts = { ...readPostDrafts(account) };
  if (text.trim()) drafts[place] = { text, comm };
  else delete drafts[place];
  let saved = false;
  try {
    if (Object.keys(drafts).length) saved = Boolean(account) && writeAccountData(POST_DRAFTS_KEY, JSON.stringify(drafts), account);
    else {
      localStorage.removeItem(`${POST_DRAFTS_KEY}:${account}`);
      saved = true;
    }
  } catch {
    /* armazenamento bloqueado: fica na aba */
  }
  if (saved) draftsInTab.delete(account);
  else draftsInTab.set(account, drafts);
  return saved;
}

/**
 * Apaga os rascunhos das contas que já saíram deste aparelho.
 * @returns {void}
 */
export function dropDraftsOfGoneAccounts() {
  try {
    const here = listVaultAccountsSync().map((a) => a.routeId);
    if (!here.length) return;
    const keep = new Set([...here, getCachedRouteIdSync()].map((id) => `${POST_DRAFTS_KEY}:${id}`));
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    keys.filter((key) => key.startsWith(`${POST_DRAFTS_KEY}:`) && !keep.has(key)).forEach((key) => localStorage.removeItem(key));
  } catch {
    /* armazenamento bloqueado: nada a apagar */
  }
}

/**
 * Diz se o rascunho da conta só existe na memória desta aba, porque o armazenamento recusou.
 * @param {string} account Conta.
 * @returns {boolean}
 */
export function draftOnlyInTab(account) {
  return draftsInTab.has(account);
}

/**
 * Textos na memória da aba, de toda conta e lugar. Quando uma gravação falha, os já gravados da mesma conta vêm junto.
 * @returns {Array<{ account: string, place: string, text: string }>}
 */
export function listTabDrafts() {
  return [...draftsInTab].flatMap(([account, drafts]) => Object.entries(drafts).map(([place, { text }]) => ({ account, place, text })));
}

/**
 * Esquece o que a aba guardava de memória para uma conta.
 * @param {string} account Conta, ou "" sem conta.
 * @returns {void}
 */
export function forgetTabDraft(account) {
  draftsInTab.delete(account);
}
