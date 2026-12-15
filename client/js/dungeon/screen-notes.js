/**
 * @file Painel de Notas/Pistas (E4) — pastas virtuais sem sprawl vazio, gestão GM de visibilidade/pin e pistas do quadro `.canvas`.
 * O Mestre cria, edita e apaga nota pelo formulário do painel (D8): o formulário e as ações dele (salvar, editar, cancelar
 * e apagar com confirmação) moram aqui, num módulo do precache da Mesa, para funcionar sem rede. Quem vê a nota sai do
 * formulário ("Só o Mestre" ou "A mesa toda"); o sigilo segue o de sempre: nota só do Mestre não vai ao jogador
 * (`projectStateForPlayer` e o filtro da sincronia). Enquanto o Mestre digita, o rascunho fica na sessão, e o redesenho
 * trazido por uma jogada não apaga o que foi escrito. O trecho entre `%%...%%` vira segredo do Mestre (`gmSecretMarkdown`).
 * @module dungeon/screen-notes
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { valOf } from "./dungeon-form-values.js";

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

/**
 * Pistas de texto do quadro da nota. O `.canvas` já chega normalizado da importação (`parseObsidianCanvas`, sob demanda na
 * persistência); aqui só se lê, sem carregar a ponte Markdown/Canvas, e o nó fora do formato é ignorado.
 * @param {object|null} canvas `canvasJson` da nota.
 * @returns {string[]} Rótulos dos nós de texto, aparados e com até 120 caracteres.
 */
function canvasPinLabels(canvas) {
  const nodes = Array.isArray(canvas?.nodes) ? canvas.nodes : [];
  return nodes.filter((n) => n?.type === "text" && typeof n.text === "string" && n.text.trim()).map((n) => n.text.trim().slice(0, 120));
}

function renderCanvasPins(note, limit = 4) {
  const board = canvasPinLabels(note.canvasJson).slice(0, limit);
  if (!board.length) return "";
  return `<ul class="dungeon-clean-list">${board.map((label) => `<li>${escapeHtml(label)}</li>`).join("")}</ul>`;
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
 * nunca o recebe, mesmo numa nota da mesa toda. O corte do segredo vem da ponte Markdown/Canvas (`obsidian-bridge.js`),
 * carregada por `import()` só ao salvar: ela está no precache, então salva sem rede, e abrir a Mesa não a baixa.
 * @param {{ title: string, text: string, visibility: "shared"|"gm_only" }} fields Campos lidos do formulário.
 * @param {object|null|undefined} existing Nota em edição, ou nada para nota nova.
 * @returns {Promise<object>} Nota parcial para o redutor.
 */
export async function buildNoteFromFields(fields, existing) {
  const base = existing || { id: `nota-${crypto.randomUUID().slice(0, 12)}` };
  const { splitGmSecrets } = await import("./obsidian-bridge.js");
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
  await dispatchCampaignOp(state, "NOTE_UPSERT", { note: await buildNoteFromFields(fields, existing) }, { store });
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

/**
 * Ações de clique do painel de notas (`data-dungeon="note-*"`), ligadas ao controlador em `dungeon-controller-actions.js`.
 * O controlador importa este módulo direto, não por `import()`: ele está no precache da Mesa, e salvar, editar, apagar e
 * cancelar funcionam sem rede.
 * @type {Record<string, (state: object, el: HTMLElement, container: unknown, opts?: { store?: object }) => Promise<void>|void>}
 */
export const NOTE_ACTION_HANDLERS = Object.fromEntries(
  Object.keys(NOTE_OPS).map((name) => [name, (state, el, _c, opts) => runNoteOp(name, state, el, opts)]),
);

/** Seletor que recebe o foco depois de redesenhar, por ação do painel de notas. */
export const NOTE_FOCUS_AFTER_ACTION = { "note-edit": "#dungeon-note-title", "note-arm-delete": "[data-note-delete-focus]" };

/**
 * Envio do formulário de nota (`data-dungeon="note-form"`); depois de gravar, o foco volta ao nome da nota.
 * @type {Record<string, (state: object, form: HTMLFormElement, ctx: { viewOpts: { store?: object }, settle: (p: Promise<void>, o?: object) => unknown }) => unknown>}
 */
export const NOTE_FORM_DISPATCHERS = {
  "note-form": (state, form, ctx) => ctx.settle(submitNoteForm(state, form, ctx.viewOpts.store), { focusSelector: "#dungeon-note-title" }),
};
