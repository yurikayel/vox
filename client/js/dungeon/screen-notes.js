/**
 * @file Painel de Notas/Pistas (E4) — pastas virtuais sem sprawl vazio, gestão GM de visibilidade/pin e canvas Obsidian.
 * O Mestre cria, edita e apaga nota pelo formulário do painel (D8); as ações moram em `note-form-actions.js`.
 * @module dungeon/screen-notes
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { canvasToInvestigationBoard } from "./obsidian-bridge.js";

const FOLDERS = ["NPCs", "Locais", "Pistas", "Notas"];

/** Id do aviso de nome vazio sob o campo do formulário de nota. */
export const NOTE_ERROR_ID = "dungeon-note-error";

/** Tamanho máximo do texto de uma nota escrita pela tela. */
export const NOTE_TEXT_MAX = 4000;

function folderOf(note) {
  return FOLDERS.includes(note.folder) ? note.folder : "Notas";
}

/** @param {string} raw URL candidata. @returns {string} Href seguro ou vazio. */
function safeExternalHref(raw) {
  const u = String(raw || "").trim();
  return /^https?:\/\//i.test(u) ? u : "";
}

function renderCanvasPins(note, limit = 4) {
  const board = note.canvasJson ? canvasToInvestigationBoard(note.canvasJson).slice(0, limit) : [];
  if (!board.length) return "";
  return `<ul class="dungeon-clean-list">${board.map((b) => `<li>${escapeHtml(b.label)}</li>`).join("")}</ul>`;
}

/**
 * Visão leve de handouts compartilhados (jogador): cartões + links externos (PDF/imagem).
 * @param {object} state Sessão.
 * @returns {string} HTML.
 */
export function renderHandoutViewer(state) {
  const shared = (state.notes || []).filter(
    (n) => n.visibility === "shared" || n.visibility === "public",
  );
  if (!shared.length) {
    return renderStateCard({ kind: "empty", text: "Nenhum handout compartilhado com a mesa ainda." });
  }
  const cards = shared.map((n) => {
    const body = escapeHtml((n.publicMarkdown || "").slice(0, 220));
    const linkBtns = (n.links || [])
      .map((raw) => {
        const href = safeExternalHref(raw);
        if (!href) return "";
        return `<a class="dungeon-btn dungeon-btn-ghost" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Abrir anexo</a>`;
      })
      .filter(Boolean)
      .join(" ");
    return `<article class="dungeon-lore-card"><h3>${escapeHtml(n.title)}</h3><p class="dungeon-muted">${body}</p>${renderCanvasPins(n, 3)}<div class="dungeon-card-actions">${linkBtns}</div></article>`;
  }).join("");
  return `<div class="dungeon-handout-stack" aria-label="Handouts compartilhados">${cards}</div>`;
}

/** Editar e Apagar da nota do Mestre; com a exclusão armada, o aviso e a confirmação tomam o lugar dos dois. */
function renderNoteEditActions(n, pendingDeleteId) {
  if (n.visibility === "player_private") return "";
  const id = escapeHtml(n.id);
  const title = escapeHtml(n.title);
  if (pendingDeleteId === n.id) {
    return `<p class="dungeon-delete-warning" role="alert">Isto apaga a nota neste aparelho e não dá para desfazer.</p>
        <button type="button" class="dungeon-btn dungeon-btn-danger" data-dungeon="note-delete" data-note-id="${id}" data-note-delete-focus aria-label="Confirmar: apagar a nota ${title}">Apagar nota</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="note-cancel-delete">Cancelar</button>`;
  }
  return `<button type="button" class="dungeon-chip-btn" data-dungeon="note-edit" data-note-id="${id}" aria-label="Editar a nota ${title}">Editar</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="note-arm-delete" data-note-id="${id}" aria-label="Apagar a nota ${title}">Apagar</button>`;
}

function renderNoteCard(n, isGm, pendingDeleteId = "") {
  const isShared = n.visibility === "shared" || n.visibility === "public";
  const badge = isShared ? `<span class="dungeon-badge-ok">Compartilhado</span>` : `<span class="dungeon-code-tag">Só Mestre</span>`;
  const pinTag = n.pin ? `<span class="dungeon-code-tag">Alfinete (${n.pin.x},${n.pin.y})</span>` : "";
  const gmActions = isGm
    ? `<div class="dungeon-card-actions">
        <button type="button" class="dungeon-chip-btn" data-dungeon="note-toggle-vis" data-note-id="${escapeHtml(n.id)}" data-next-vis="${isShared ? "gm_only" : "shared"}">${isShared ? "Ocultar GM" : "Compartilhar na Mesa"}</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="note-pin" data-note-id="${escapeHtml(n.id)}">Pinar no Mapa</button>
        ${renderNoteEditActions(n, pendingDeleteId)}
      </div>`
    : "";
  return `
    <article class="dungeon-lore-card">
      <div class="dungeon-lore-top"><h3>${escapeHtml(n.title)}</h3><div>${badge} ${pinTag}</div></div>
      <p class="dungeon-muted">${escapeHtml((n.publicMarkdown || "").slice(0, 180))}</p>
      ${renderCanvasPins(n, 4)}
      ${gmActions}
    </article>`;
}

/**
 * Renderiza o painel de notas da campanha agrupado por pasta (omitindo pastas vazias para reduzir ruído visual).
 * @param {object} state Sessão.
 * @returns {string} HTML.
 */
export function renderNotesPanel(state) {
  const isGm = state.viewerRole === "gm";
  const notes = (state.notes || []).filter((n) => n.visibility !== "gm_only" || isGm);
  const form = isGm && state.campaignId ? renderNoteForm(state) : "";
  if (!notes.length) {
    return `<section class="dungeon-panel"><span class="dungeon-eyebrow">Obsidian · Notas</span><h2>Pistas e Lore</h2><p class="dungeon-muted">Importe <code>.md</code> ou quadros <code>.canvas</code> pelo backup.</p>${form}</section>`;
  }
  const byFolder = Object.fromEntries(FOLDERS.map((f) => [f, []]));
  for (const n of notes) byFolder[folderOf(n)].push(n);
  const nonEmpty = FOLDERS.filter((f) => byFolder[f].length > 0);
  const cols = nonEmpty.map((folder) => {
    const cards = byFolder[folder].map((n) => renderNoteCard(n, isGm, state.notePendingDeleteId || "")).join("");
    return `<section class="dungeon-panel"><span class="dungeon-eyebrow">${escapeHtml(folder)} (${byFolder[folder].length})</span><div class="dungeon-lore-grid">${cards}</div></section>`;
  }).join("");
  return `<section class="dungeon-panel" aria-label="Notas por pasta">${cols}${form}</section>`;
}

/**
 * Notas no Escudo do Mestre: o painel com as notas; sem nota nenhuma, só o formulário de nota nova, para o Mestre criar a
 * primeira ali mesmo. Sem campanha aberta, ou no papel de jogador, a tela sem notas não mostra nada.
 * @param {object} state Sessão (`notes`, `viewerRole`, `campaignId`).
 * @returns {string} HTML do painel, ou vazio.
 */
export function renderDmNotesPanel(state) {
  if ((state.notes || []).length) return renderNotesPanel(state);
  if (state.viewerRole !== "gm" || !state.campaignId) return "";
  return `<section class="dungeon-panel" aria-label="Notas do Mestre">${renderNoteForm(state)}</section>`;
}

/** Valores do formulário: o rascunho (o que o Mestre digitou, ou o envio recusado sem nome), a nota em edição ou o formulário vazio de nota nova. */
function noteFormValues(state) {
  const editing = state.noteEditId ? (state.notes || []).find((n) => n.id === state.noteEditId) : null;
  const base = editing
    ? { title: editing.title, text: editing.publicMarkdown, visibility: editing.visibility === "shared" ? "shared" : "gm_only" }
    : { title: "", text: "", visibility: "gm_only" };
  return { ...base, ...(state.noteDraft || {}), editId: editing ? editing.id : "" };
}

function renderWhoSees(visibility) {
  const opt = (value, label) => `<label><input type="radio" name="noteVisibility" value="${value}"${visibility === value ? " checked" : ""} /> ${label}</label>`;
  return `<fieldset class="sv-nota-quem"><legend>Quem vê</legend>${opt("gm_only", "Só o Mestre")}${opt("shared", "A mesa toda")}</fieldset>`;
}

/**
 * Formulário do Mestre para criar ou editar nota: nome, texto e quem vê. Nota nova nasce "Só o Mestre"; o erro de nome
 * vazio aparece sob o campo, ligado por `aria-describedby`. Sob o texto, a dica de que `%%...%%` fica só para o Mestre.
 * @param {object} state Sessão (`noteEditId`, `noteDraft`, `noteFormError`).
 * @returns {string} HTML do formulário.
 */
export function renderNoteForm(state) {
  const v = noteFormValues(state);
  const error = state.noteFormError || "";
  const invalid = error ? ` aria-invalid="true" aria-describedby="${NOTE_ERROR_ID}"` : "";
  const alert = error ? `<p id="${NOTE_ERROR_ID}" class="dungeon-delete-warning" role="alert">${escapeHtml(error)}</p>` : "";
  const editAttr = v.editId ? ` data-note-id="${escapeHtml(v.editId)}"` : "";
  const cancel = v.editId ? `<button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="note-cancel">Cancelar edição</button>` : "";
  return `<form class="sv-nota-form" data-dungeon="note-form"${editAttr} aria-labelledby="dungeon-note-form-title">
      <h3 id="dungeon-note-form-title">${v.editId ? "Editar nota" : "Nova nota"}</h3>
      <label for="dungeon-note-title">Nome da nota</label>
      <input id="dungeon-note-title" class="dungeon-input" name="noteTitle" maxlength="120" autocomplete="off" value="${escapeHtml(v.title)}"${invalid} />
      ${alert}
      <label for="dungeon-note-text">Texto</label>
      <textarea id="dungeon-note-text" class="dungeon-input" name="noteText" maxlength="${NOTE_TEXT_MAX}" rows="4" aria-describedby="dungeon-note-text-hint">${escapeHtml(v.text)}</textarea>
      <p id="dungeon-note-text-hint" class="sv-nota-dica">O trecho entre %%...%% fica só para o Mestre, mesmo numa nota da mesa toda.</p>
      ${renderWhoSees(v.visibility)}
      <div class="dungeon-card-actions"><button type="submit" class="dungeon-btn dungeon-btn-secondary">Salvar nota</button>${cancel}</div>
    </form>`;
}
