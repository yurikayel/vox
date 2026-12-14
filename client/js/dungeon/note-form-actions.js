/**
 * @file Notas do Mestre pela tela (D8): salvar o formulário do painel de notas (nota nova ou em edição), abrir e cancelar
 * a edição, e apagar com confirmação. Quem vê a nota sai do formulário ("Só o Mestre" ou "A mesa toda"); o sigilo segue
 * o de sempre: nota só do Mestre não vai ao jogador (`projectStateForPlayer` e o filtro da sincronia). O controlador da
 * Mesa importa este módulo direto (sem `import()`), para o formulário funcionar sem rede: ele entra no precache da Mesa.
 * Enquanto o Mestre digita, o rascunho fica na sessão, e o redesenho trazido por uma jogada não apaga o que foi escrito.
 * O trecho entre `%%...%%` vira segredo do Mestre (`gmSecretMarkdown`), como na importação de `.md`.
 * @module dungeon/note-form-actions
 */
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { valOf } from "./dungeon-form-values.js";
import { splitGmSecrets } from "./obsidian-bridge.js";
import { NOTE_TEXT_MAX } from "./screen-notes.js";

/** Erro do formulário de nota enviado sem nome. */
export const NOTE_TITLE_ERROR = "Dê um nome para a nota.";

/** Lê nome, texto e quem vê; `read` decide se o valor sai aparado (envio) ou como foi digitado (rascunho). */
function readNoteFields(form, read = valOf) {
  return {
    title: read(form, "[name=noteTitle]").slice(0, 120),
    text: read(form, "[name=noteText]").slice(0, NOTE_TEXT_MAX),
    visibility: read(form, "[name=noteVisibility]:checked") === "shared" ? "shared" : "gm_only",
  };
}

const rawOf = (form, sel) => String(form?.querySelector?.(sel)?.value ?? "");

/**
 * Guarda na sessão o que o Mestre está digitando no formulário de nota (nome, texto e quem vê), para o redesenho da tela
 * (uma jogada que chega de outro aparelho) trazer o formulário como estava. Campo fora do formulário de nota não conta.
 * @param {object} state Sessão da Mesa.
 * @param {HTMLElement|object|null|undefined} target Campo onde houve a digitação ou a escolha.
 * @returns {boolean} `true` quando o campo é do formulário de nota e o rascunho foi guardado.
 */
export function captureNoteDraft(state, target) {
  const form = target?.closest?.('[data-dungeon="note-form"]');
  if (!form) return false;
  state.noteDraft = readNoteFields(form, rawOf);
  return true;
}

/** Junta ao segredo guardado o que veio entre `%%...%%`, sem repetir um trecho que a nota já guarda. */
function mergeSecrets(saved, fresh) {
  const kept = String(saved || "").trim();
  const parts = String(fresh || "").split("\n\n").filter((part) => part && !kept.split("\n\n").includes(part));
  return [kept, ...parts].filter(Boolean).join("\n\n");
}

/**
 * Nota pronta para `NOTE_UPSERT`. Na edição parte da nota guardada, para não perder o segredo do Mestre, o alfinete, a
 * pasta nem o quadro de uma nota importada; nota nova ganha um id próprio (o id pelo nome juntaria notas homônimas).
 * O trecho entre `%%...%%` sai do texto público e se junta ao segredo do Mestre, como na importação de `.md`: o jogador
 * nunca o recebe, mesmo numa nota da mesa toda.
 * @param {{ title: string, text: string, visibility: "shared"|"gm_only" }} fields Campos lidos do formulário.
 * @param {object|null|undefined} existing Nota em edição, ou nada para nota nova.
 * @returns {object} Nota parcial para o redutor.
 */
export function buildNoteFromFields(fields, existing) {
  const base = existing || { id: `nota-${crypto.randomUUID().slice(0, 12)}` };
  const { publicMarkdown, gmSecretMarkdown } = splitGmSecrets(fields.text);
  const secret = mergeSecrets(base.gmSecretMarkdown, gmSecretMarkdown);
  return { ...base, title: fields.title, publicMarkdown, gmSecretMarkdown: secret, visibility: fields.visibility };
}

function clearNoteForm(state) {
  state.noteEditId = "";
  state.noteDraft = null;
  state.noteFormError = "";
}

/**
 * Nota que o jogador via e que passa a ser só do Mestre: primeiro sai `NOTE_VISIBILITY`, que pede ao aparelho do jogador
 * a cópia nova da campanha (sem a nota). Só o `NOTE_UPSERT` não basta: ele não segue para o jogador quando a nota já é
 * só do Mestre, e o jogador ficaria com a cópia antiga.
 */
async function hideBeforeUpsert(state, existing, visibility, store) {
  if (!existing || visibility !== "gm_only" || existing.visibility === "gm_only") return;
  await dispatchCampaignOp(state, "NOTE_VISIBILITY", { noteId: existing.id, visibility: "gm_only" }, { store });
}

/**
 * Envio do formulário de nota. Sem campanha aberta não grava (a nota sumiria ao recarregar). Sem nome não grava: guarda o
 * erro e o rascunho, para o texto digitado voltar no formulário. Com nome, grava na campanha e limpa o formulário.
 * @param {object} state Sessão da Mesa.
 * @param {HTMLFormElement|object} form Formulário (`data-note-id` quando é edição).
 * @param {object} [store] Store da campanha.
 * @returns {Promise<void>} Concluído depois de gravar (ou de recusar).
 */
export async function submitNoteForm(state, form, store) {
  const fields = readNoteFields(form);
  if (!state.campaignId) {
    state.campaignNotice = "Abra uma campanha para guardar notas.";
    state.noticeError = true;
    return;
  }
  if (!fields.title) {
    state.campaignNotice = "";
    state.noteFormError = NOTE_TITLE_ERROR;
    state.noteDraft = fields;
    return;
  }
  const existing = state.campaignDoc?.notesById?.[String(form?.dataset?.noteId || "")];
  await hideBeforeUpsert(state, existing, fields.visibility, store);
  await dispatchCampaignOp(state, "NOTE_UPSERT", { note: buildNoteFromFields(fields, existing) }, { store });
  clearNoteForm(state);
  state.campaignNotice = `Nota "${fields.title}" salva. ${fields.visibility === "shared" ? "A mesa toda vê." : "Só o Mestre vê."}`;
}

async function deleteNote(state, noteId, store) {
  const note = state.campaignDoc?.notesById?.[noteId];
  state.notePendingDeleteId = "";
  if (!note) return;
  await dispatchCampaignOp(state, "NOTE_REMOVE", { noteId }, { store });
  if (state.noteEditId === noteId) clearNoteForm(state);
  state.campaignNotice = `Nota "${note.title}" apagada.`;
}

const NOTE_OPS = {
  "note-edit": (state, el) => {
    clearNoteForm(state);
    state.noteEditId = String(el?.dataset?.noteId || "");
  },
  "note-cancel": (state) => clearNoteForm(state),
  "note-arm-delete": (state, el) => { state.notePendingDeleteId = String(el?.dataset?.noteId || ""); },
  "note-cancel-delete": (state) => { state.notePendingDeleteId = ""; },
  "note-delete": (state, el, opts) => deleteNote(state, String(el?.dataset?.noteId || ""), opts?.store),
};

/**
 * Executa uma ação de clique do painel de notas.
 * @param {string} name `note-edit`, `note-cancel`, `note-arm-delete`, `note-cancel-delete` ou `note-delete`.
 * @param {object} state Sessão da Mesa.
 * @param {HTMLElement|object} el Botão clicado (`data-note-id`).
 * @param {{ store?: object }} [opts] Opções da tela.
 * @returns {Promise<void>|void} Promessa quando grava na campanha.
 */
export function runNoteOp(name, state, el, opts = {}) {
  return NOTE_OPS[name]?.(state, el, opts);
}
