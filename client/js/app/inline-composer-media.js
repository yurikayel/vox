/**
 * @file Prévia de mídia Lo-Fi, seleção de aspecto e inputs de arquivos do compositor inline.
 */
import * as composerMedia from "../composer-media.js";
import * as share from "../share.js";
import { MEDIA_DENIED_MESSAGE, mediaAllowed } from "../age-gate.js";
import {
  composerIsLive,
  clearMedia,
  setupImagePreviewBars,
  setAttachmentMeta,
  updateComposerMediaPreview,
  syncInlineComposerUi,
  markChoice,
} from "./inline-composer-state.js";

/**
 * Renderiza a prévia de imagem Lo-Fi aplicando filtro e proporção ativos. O resultado vai para o rascunho da montagem do
 * `state`; se a tela dela já foi trocada quando o processamento termina, o DOM (que é de outra montagem) não é tocado.
 * @param {object} state Estado do controlador da montagem.
 * @returns {Promise<void>}
 */
export async function renderLofiPreview(state) {
  const draft = state.draft;
  if (!state.rawSourceFile || draft.media.type !== "image") return;
  const badge = document.getElementById("lofi-weight-badge");
  if (badge) badge.textContent = "⚡ Otimizando qualidade (~100 KB)…";
  const result = await composerMedia.processComposerLofiImage(state.rawSourceFile, {
    filter: state.activeLofiFilter,
    aspect: draft.aspectRatio,
  });
  if (result.ok) {
    draft.imageDataUrl = result.dataUrl;
    draft.media = { ...draft.media, dataUrl: result.dataUrl };
    if (!composerIsLive(state)) return;
    const previewImg = document.getElementById("inline-topic-preview");
    if (previewImg) previewImg.src = result.dataUrl;
    const kb = Math.max(1, Math.round((result.byteLength || 0) / 1024));
    const qPct = Math.round((result.qualityUsed || 0.8) * 100);
    if (badge) badge.textContent = `⚡ ~${kb} KB (${qPct}% qualidade · mídia leve para a malha)`;
  } else {
    share.showToast(result.message || "Erro no processamento da imagem", "error");
  }
}

/**
 * Recusa o arquivo escolhido quando a conta não pode anexar mídia: avisa o motivo e limpa o campo.
 * @param {HTMLInputElement} input Campo de arquivo.
 * @returns {boolean} `true` quando recusou.
 */
function refuseMediaFile(input) {
  if (mediaAllowed()) return false;
  input.value = "";
  share.showToast(MEDIA_DENIED_MESSAGE, "error");
  return true;
}

/**
 * Conecta o input de seleção de foto e processa com validação Lo-Fi.
 * @param {object} state Estado do controlador.
 * @returns {void}
 */
export function bindImageFileInput(state) {
  const fileInput = document.getElementById("inline-topic-file");
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file || refuseMediaFile(fileInput)) return;
    const check = composerMedia.validateComposerImageFile(file);
    if (!check.ok) { share.showToast(check.message, "error"); clearMedia(state); return; }
    clearMedia(state);
    state.rawSourceFile = file;
    state.draft.media = { type: "image", dataUrl: "", byteLength: file.size };
    state.activeLofiFilter = "normal";
    state.draft.aspectRatio = "original";
    state.draft.photoTags = [];
    setupImagePreviewBars();
    setAttachmentMeta("image", file.name, file.size);
    await renderLofiPreview(state);
    if (composerIsLive(state)) syncInlineComposerUi(state.draft);
  });
}

/**
 * Conecta o input de seleção de áudio e atualiza a prévia.
 * @param {object} state Estado do controlador.
 * @returns {void}
 */
export function bindAudioFileInput(state) {
  const audioInput = document.getElementById("inline-topic-audio");
  audioInput?.addEventListener("change", async () => {
    const file = audioInput.files?.[0];
    if (!file || refuseMediaFile(audioInput)) return;
    const check = composerMedia.validateComposerAudioFile(file);
    if (!check.ok) { share.showToast(check.message, "error"); clearMedia(state); return; }
    clearMedia(state);
    state.rawSourceFile = file;
    const dataUrl = await composerMedia.readComposerMediaFile(file);
    const kb = Math.max(1, Math.round(file.size / 1024));
    state.draft.media = { type: "audio", dataUrl, byteLength: file.size };
    if (!composerIsLive(state)) return;
    setAttachmentMeta("audio", file.name, file.size);
    updateComposerMediaPreview("audio", dataUrl, `⚡ ~${kb} KB (Áudio Lo-Fi 48k · malha)`, state.draft);
  });
}

/**
 * Conecta o input de seleção de vídeo e atualiza a prévia.
 * @param {object} state Estado do controlador.
 * @returns {void}
 */
export function bindVideoFileInput(state) {
  const videoInput = document.getElementById("inline-topic-video");
  videoInput?.addEventListener("change", async () => {
    const file = videoInput.files?.[0];
    if (!file || refuseMediaFile(videoInput)) return;
    const check = composerMedia.validateComposerVideoFile(file);
    if (!check.ok) { share.showToast(check.message, "error"); clearMedia(state); return; }
    clearMedia(state);
    state.rawSourceFile = file;
    const dataUrl = await composerMedia.readComposerMediaFile(file);
    const kb = Math.max(1, Math.round(file.size / 1024));
    state.draft.media = { type: "video", dataUrl, byteLength: file.size };
    if (!composerIsLive(state)) return;
    setAttachmentMeta("video", file.name, file.size);
    updateComposerMediaPreview("video", dataUrl, `⚡ ~${kb} KB (Vídeo Lo-Fi 360p)`, state.draft);
  });
}

/**
 * Conecta todos os inputs de mídia (imagem, áudio e vídeo).
 * @param {object} state Estado do controlador.
 * @returns {void}
 */
export function bindMediaFileInputs(state) {
  bindImageFileInput(state);
  bindAudioFileInput(state);
  bindVideoFileInput(state);
}

/**
 * Conecta as barras de clique para troca de filtros Lo-Fi e proporções de foto.
 * @param {object} state Estado do controlador.
 * @returns {void}
 */
export function bindFilterAndAspectBars(state) {
  const filterBar = document.getElementById("lofi-filter-bar");
  filterBar?.addEventListener("click", async (e) => {
    const btn = e.target.closest(".lofi-filter-btn");
    if (!btn || !state.rawSourceFile || state.draft.media.type !== "image") return;
    e.preventDefault();
    markChoice(filterBar.querySelectorAll(".lofi-filter-btn"), (b) => b === btn);
    state.activeLofiFilter = btn.dataset.filter || "normal";
    await renderLofiPreview(state);
  });

  const aspectBar = document.getElementById("composer-aspect-bar");
  aspectBar?.addEventListener("click", async (e) => {
    const btn = e.target.closest(".composer-aspect-btn");
    if (!btn || state.draft.media.type !== "image") return;
    e.preventDefault();
    markChoice(aspectBar.querySelectorAll(".composer-aspect-btn"), (b) => b === btn);
    state.draft.aspectRatio = btn.dataset.aspect || "original";
    const previewImg = document.getElementById("inline-topic-preview");
    if (previewImg) {
      previewImg.classList.remove("composer-aspect-original", "composer-aspect-16-9", "composer-aspect-9-16", "composer-aspect-4-3", "composer-aspect-3-4", "composer-aspect-1-1");
      previewImg.classList.add(`composer-aspect-${state.draft.aspectRatio.replace(":", "-")}`);
    }
    await renderLofiPreview(state);
  });
}

/**
 * Painel do anexo organizado: Estilo e Proporção recolhidos que abrem pelos botões.
 * @param {HTMLElement} root Elemento raiz do compositor inline.
 * @returns {void}
 */
export function bindEditPanels(root) {
  const wrap = root.querySelector("#inline-topic-preview-wrap");
  root.querySelectorAll(".composer-edit-btn[data-edit-panel]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const panel = btn.dataset.editPanel;
      const open = wrap?.dataset.open === panel ? "" : panel;
      if (wrap) wrap.dataset.open = open;
      root.querySelectorAll(".composer-edit-btn[data-edit-panel]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.editPanel === open)));
    });
  });
}
