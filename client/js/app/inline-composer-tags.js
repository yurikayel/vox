/**
 * @file Marcação de pessoas e tags de fotos no compositor inline.
 */
import { openPhotoTagPicker } from "./photo-tag-picker.js";
import { escapeHtml } from "../shared/html.js";

/**
 * Renderiza os chips de tags de fotos adicionadas.
 * @param {HTMLElement|null} tagsChips Container dos chips de tags.
 * @param {Array<object>} photoTags Marcações do rascunho da montagem.
 * @returns {void}
 */
function renderTagChips(tagsChips, photoTags) {
  if (!tagsChips) return;
  tagsChips.innerHTML = photoTags
    .map((t, idx) => `<span class="inline-composer-tag-chip"><span>${escapeHtml(t.label || t.targetId)}</span><button type="button" class="btn-remove-tag" data-idx="${idx}" aria-label="Remover marca">✕</button></span>`)
    .join("");
}

/**
 * Conecta o botão de marcar pessoas e a remoção de tags de foto. As marcações vão para o rascunho da montagem (`state.draft`),
 * nunca para um estado compartilhado entre telas.
 * @param {{ draft: { photoTags: Array<object> } }} state Estado do controlador da montagem.
 * @returns {void}
 */
export function bindPhotoTagging(state) {
  const tagPeopleBtn = document.getElementById("btn-inline-tag-people");
  const tagsChips = document.getElementById("inline-composer-tags-chips");

  tagPeopleBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    openPhotoTagPicker("composer", 50, 50, (picked) => {
      state.draft.photoTags.push({ x: 50, y: 50, targetId: picked.targetId, label: picked.label });
      renderTagChips(tagsChips, state.draft.photoTags);
    });
  });

  tagsChips?.addEventListener("click", (e) => {
    const removeBtn = e.target.closest(".btn-remove-tag");
    if (!removeBtn) return;
    e.preventDefault();
    const idx = Number(removeBtn.dataset.idx);
    if (!Number.isNaN(idx)) {
      state.draft.photoTags.splice(idx, 1);
      renderTagChips(tagsChips, state.draft.photoTags);
    }
  });
}
