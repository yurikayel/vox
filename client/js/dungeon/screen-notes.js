/**
 * @file Painel de Notas/Pistas (E4) — pastas virtuais sem sprawl vazio, gestão GM de visibilidade/pin e pistas do quadro `.canvas`.
 * O Mestre cria, edita e apaga nota pelo formulário do painel (D8): o formulário e as ações dele (salvar, editar, cancelar
 * e apagar com confirmação) moram aqui, num módulo do precache da Mesa, para funcionar sem rede. Quem vê a nota sai do
 * formulário (chave "Mostrar para a mesa"); o sigilo segue o de sempre: nota só do Mestre não vai ao jogador
 * (`projectStateForPlayer` e o filtro da sincronia). Enquanto o Mestre digita, o rascunho fica na sessão, e o redesenho
 * trazido por uma jogada não apaga o que foi escrito. O segredo do Mestre (`gmSecretMarkdown`) tem campo próprio, que nunca
 * vai para a mesa. O jogador lê a nota inteira, sempre como texto; a lista do Mestre mostra só o começo.
 * @module dungeon/screen-notes
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { mergeSecrets, splitCanvasSecrets, splitGmSecrets, valOf } from "./dungeon-form-values.js";
import { dungeonIcon } from "./rpg-illustrations.js";

const FOLDERS = ["NPCs", "Locais", "Pistas", "Notas"];

/** Id do aviso de erro sob o campo do formulário de nota. */
export const NOTE_ERROR_ID = "dungeon-note-error";

/** Tamanho máximo de cada texto (o da mesa e o segredo) de uma nota escrita pela tela. */
export const NOTE_TEXT_MAX = 4000;

/** Letras do começo do texto na lista do Mestre. */
const EXCERPT_CHARS = 180;

/** Acima deste tamanho o texto lido vai em blocos, que o navegador só desenha quando aparecem na tela (`sv-camp.css`). */
const LONG_TEXT_CHARS = 60_000;
const BLOCK_CHARS = 4000;

function folderOf(note) {
  return FOLDERS.includes(note.folder) ? note.folder : "Notas";
}

/** Nota que a mesa vê (`public` é o nome antigo de `shared`). */
function isSharedNote(note) {
  return note.visibility === "shared" || note.visibility === "public";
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

/** Fim do corte em `end`, uma posição antes quando ele partiria um emoji (par substituto) ao meio. */
function cutEnd(text, end) {
  const code = text.charCodeAt(end - 1);
  return code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}

/** Onde termina o bloco que começa em `at`: depois da última quebra de linha, senão do último espaço, sem partir um emoji. */
function blockEnd(text, at) {
  if (at + BLOCK_CHARS >= text.length) return text.length;
  const part = text.slice(at, at + BLOCK_CHARS);
  const soft = Math.max(part.lastIndexOf("\n"), 0) || Math.max(part.lastIndexOf(" "), 0);
  return soft ? at + soft + 1 : cutEnd(text, at + BLOCK_CHARS);
}

/** O texto inteiro da nota, escapado e com as quebras de linha; o enorme vai em blocos, para não travar a tela. */
function renderNoteText(markdown) {
  const text = String(markdown || "");
  if (!text.trim()) return "";
  if (text.length <= LONG_TEXT_CHARS) return `<p class="sv-nota-texto">${escapeHtml(text)}</p>`;
  const blocks = [];
  for (let at = 0; at < text.length;) {
    const end = blockEnd(text, at);
    blocks.push(`<p class="sv-nota-texto is-bloco">${escapeHtml(text.slice(at, end))}</p>`);
    at = end;
  }
  return blocks.join("");
}

function safeNoteLinks(note) {
  return (Array.isArray(note.links) ? note.links : []).map(safeExternalHref).filter(Boolean);
}

/** Anexos no fim da nota, com o aviso de que abrem fora da Vox. */
function renderNoteLinks(note) {
  const links = safeNoteLinks(note);
  if (!links.length) return "";
  const anchors = links.map((href) => `<a class="dungeon-btn dungeon-btn-ghost" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Abrir anexo</a>`);
  return `<div class="dungeon-card-actions">${anchors.join(" ")}</div><p class="sv-nota-dica">Abre no navegador, fora da Vox.</p>`;
}

/**
 * Quantos cartões do quadro a mesa recebe: o quadro vai inteiro ao jogador, embora a tela mostre só os primeiros.
 * @param {object|null|undefined} note Nota com `canvasJson`.
 * @returns {string} Frase para o Mestre, ou vazio sem quadro.
 */
export function boardReach(note) {
  const count = Array.isArray(note?.canvasJson?.nodes) ? note.canvasJson.nodes.length : 0;
  if (!count) return "";
  const cards = count === 1 ? "o único cartão do quadro, inteiro" : `os ${count} cartões do quadro, inteiros`;
  return isSharedNote(note) ? `A mesa recebe ${cards}.` : `Ao mostrar, a mesa recebe ${cards}.`;
}

/**
 * Aviso de nota salva ou importada; quando o corte levou parte do texto para o segredo, diz isso no fim.
 * @param {string} said O que aconteceu com a nota.
 * @param {boolean} moved Se parte do texto foi para o segredo.
 * @returns {string} Aviso para o Mestre.
 */
export const noteNotice = (said, moved) => [said.trim(), moved ? "Parte do texto foi para o Segredo do Mestre. Confira em Editar." : ""].filter(Boolean).join(" ");

/** Quadro guardado antes do corte na importação, com segredo ainda dentro de um cartão. */
const hasBoardSecrets = (note) => Boolean(splitCanvasSecrets(note.canvasJson).gmSecretMarkdown);

/** Por que a nota ainda não pode ser mostrada pela lista, ou vazio. */
function whyNotShown(note) {
  if (hasBoardSecrets(note)) return "Há segredo dentro do quadro. Salve em Editar para separar.";
  return hasTableContent(note) ? "" : "Falta o texto para a mesa. Escreva em Editar para poder mostrar.";
}

/** Há o que mostrar à mesa: texto, quadro importado ou anexo. */
function hasTableContent(note) {
  return Boolean(String(note.publicMarkdown || "").trim() || canvasPinLabels(note.canvasJson).length || safeNoteLinks(note).length);
}

/**
 * Notas mostradas à mesa, para ler: o texto inteiro, o quadro e os anexos (PDF ou imagem) no fim.
 * @param {object} state Sessão.
 * @returns {string} HTML.
 */
export function renderHandoutViewer(state) {
  const shared = (state.notes || []).filter(isSharedNote);
  if (!shared.length) {
    return renderStateCard({ kind: "empty", text: "Nenhum handout compartilhado com a mesa ainda." });
  }
  const cards = shared.map((n) => `<article class="dungeon-lore-card sv-nota-cartao"><h3>${escapeHtml(n.title)}</h3>${renderNoteText(n.publicMarkdown)}${renderCanvasPins(n, 3)}${renderNoteLinks(n)}</article>`).join("");
  return `<div class="dungeon-handout-stack" aria-label="Handouts compartilhados">${cards}</div>`;
}

/** A pergunta antes de "Editar" trocar a nota em digitação por esta. */
function renderDiscardQuestion(state, id) {
  const typed = String(state.noteDraft?.title || "").trim();
  const what = typed ? `a nota "${escapeHtml(typed)}"` : "uma nota sem nome";
  return `<p class="dungeon-delete-warning" role="alert">Você está escrevendo ${what} e ainda não salvou. Se editar esta, o que você digitou se perde.</p>
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="note-edit-keep" data-note-edit-focus>Continuar escrevendo</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="note-edit-discard" data-note-id="${id}">Descartar e editar esta</button>`;
}

/** Editar e Apagar da nota do Mestre; com a exclusão armada, ou uma nota em digitação a descartar, a pergunta toma o lugar dos dois. */
function renderNoteEditActions(n, state) {
  if (n.visibility === "player_private") return "";
  const id = escapeHtml(n.id);
  const title = escapeHtml(n.title);
  if (state.notePendingEditId === n.id) return renderDiscardQuestion(state, id);
  if (state.notePendingDeleteId === n.id) {
    return `<p class="dungeon-delete-warning" role="alert">Isto apaga a nota neste aparelho e não dá para desfazer.</p>
        <button type="button" class="dungeon-btn dungeon-btn-danger" data-dungeon="note-delete" data-note-id="${id}" data-note-delete-focus aria-label="Confirmar: apagar a nota ${title}">Apagar nota</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="note-cancel-delete">Cancelar</button>`;
  }
  return `<button type="button" class="dungeon-chip-btn" data-dungeon="note-edit" data-note-id="${id}" aria-label="Editar a nota ${title}">Editar</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="note-arm-delete" data-note-id="${id}" aria-label="Apagar a nota ${title}">Apagar</button>`;
}

/** Quem vê a nota, na lista do Mestre. Diz que existe um segredo, nunca o que ele é. */
function renderWhoSees(n) {
  if (n.visibility === "player_private") return `<p class="sv-nota-visto">${dungeonIcon("lock", 16)} Nota particular de um jogador</p>`;
  if (!isSharedNote(n)) return `<p class="sv-nota-visto">${dungeonIcon("lock", 16)} Só você vê</p>`;
  return `<p class="sv-nota-visto is-mesa">${dungeonIcon("eye", 16)} A mesa vê${n.gmSecretMarkdown ? ", menos o segredo" : ""}</p>`;
}

/** Mostrar ou recolher a nota num toque. Sem nada para a mesa ler, ou com segredo no quadro, o motivo toma o lugar do botão: escreve-se em Editar. */
function renderVisibilityToggle(n) {
  const isShared = isSharedNote(n);
  if (!isShared && whyNotShown(n)) return "";
  return `<button type="button" class="dungeon-chip-btn" data-dungeon="note-toggle-vis" data-note-id="${escapeHtml(n.id)}" data-next-vis="${isShared ? "gm_only" : "shared"}">${isShared ? "Guardar só para você" : "Mostrar para a mesa"}</button>`;
}

const pinTagOf = (n) => (n.pin ? `<span class="dungeon-code-tag">Alfinete (${escapeHtml(n.pin.x)},${escapeHtml(n.pin.y)})</span>` : "");

/** Nota na lista do Mestre: nome, começo do texto da mesa, quem vê e ações. O segredo não aparece aqui. */
function renderGmNoteCard(n, state) {
  const text = String(n.publicMarkdown || "");
  const excerpt = text.length > EXCERPT_CHARS ? `${text.slice(0, cutEnd(text, EXCERPT_CHARS))}…` : text;
  const hints = [boardReach(n), n.visibility === "player_private" ? "" : whyNotShown(n)].filter(Boolean);
  return `
    <article class="dungeon-lore-card sv-nota-cartao">
      <div class="dungeon-lore-top"><h3>${escapeHtml(n.title)}</h3>${pinTagOf(n)}</div>
      ${excerpt ? `<p class="dungeon-muted">${escapeHtml(excerpt)}</p>` : ""}
      ${renderCanvasPins(n, 4)}
      ${renderWhoSees(n)}${hints.map((hint) => `<p class="sv-nota-dica">${escapeHtml(hint)}</p>`).join("")}
      <div class="dungeon-card-actions">
        ${renderVisibilityToggle(n)}
        <button type="button" class="dungeon-chip-btn" data-dungeon="note-pin" data-note-id="${escapeHtml(n.id)}">Pinar no Mapa</button>
        ${renderNoteEditActions(n, state)}
      </div>
    </article>`;
}

/** Nota para o jogador ler: o texto inteiro, o quadro e os anexos. */
function renderPlayerNoteCard(n) {
  return `
    <article class="dungeon-lore-card sv-nota-cartao">
      <div class="dungeon-lore-top"><h3>${escapeHtml(n.title)}</h3>${pinTagOf(n)}</div>
      ${renderNoteText(n.publicMarkdown)}${renderCanvasPins(n, 4)}${renderNoteLinks(n)}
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
    const cards = byFolder[folder].map((n) => (isGm ? renderGmNoteCard(n, state) : renderPlayerNoteCard(n))).join("");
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

/** Erro do formulário de nota enviado sem nome. */
export const NOTE_TITLE_ERROR = "Dê um nome para a nota.";

/** Erro da chave "Mostrar para a mesa" ligada sem nada para a mesa ler. */
export const NOTE_TEXT_ERROR = "Escreva o que a mesa vai ler.";

const NOTE_TEXT_LONG_ERROR = "O texto para a mesa passou do limite. Encurte para salvar.";
const NOTE_SECRET_LONG_ERROR = "O segredo passou do limite. Encurte para salvar.";

/** Campo sob o qual cada erro aparece; o que não está aqui é do nome. */
const ERROR_FIELD = { [NOTE_TEXT_ERROR]: "text", [NOTE_TEXT_LONG_ERROR]: "text", [NOTE_SECRET_LONG_ERROR]: "secret" };
const errorFieldOf = (error) => (error ? ERROR_FIELD[error] || "title" : "");

/** Limite de letras de um campo: o da tela, ou o tamanho já salvo de uma nota importada maior, para ela não ser cortada. */
const textLimit = (saved) => Math.max(NOTE_TEXT_MAX, String(saved || "").length);

const noteInEdit = (state) => (state.noteEditId ? (state.notes || []).find((n) => n.id === state.noteEditId) : null);

/** O formulário sem nada digitado: a nota guardada, ou tudo vazio na nota nova. */
function savedFormValues(editing) {
  return editing
    ? { title: editing.title, text: editing.publicMarkdown, secret: editing.gmSecretMarkdown, visibility: isSharedNote(editing) ? "shared" : "gm_only" }
    : { title: "", text: "", secret: "", visibility: "gm_only" };
}

/** O Mestre digitou algo que ainda não está guardado. */
function hasTypedNote(state) {
  const saved = savedFormValues(noteInEdit(state));
  return Object.entries(state.noteDraft || {}).some(([key, value]) => key in saved && String(value ?? "") !== String(saved[key] ?? ""));
}

/** Valores do formulário: o rascunho (o que o Mestre digitou, ou o envio recusado), a nota em edição ou o formulário vazio de nota nova. */
function noteFormValues(state) {
  const editing = noteInEdit(state);
  const base = savedFormValues(editing);
  const limits = { textMax: textLimit(editing?.publicMarkdown), secretMax: textLimit(editing?.gmSecretMarkdown) };
  return { ...base, ...(state.noteDraft || {}), ...limits, board: boardReach(editing), editId: editing ? editing.id : "" };
}

/** Atributos de erro e ajuda do campo, e o aviso que vai logo abaixo dele. */
function fieldError(error, field, hintId = "") {
  const mine = errorFieldOf(error) === field;
  const described = [mine ? NOTE_ERROR_ID : "", hintId].filter(Boolean).join(" ");
  return {
    attrs: `${mine ? ` aria-invalid="true"` : ""}${described ? ` aria-describedby="${described}"` : ""}`,
    alert: mine ? `<p id="${NOTE_ERROR_ID}" class="dungeon-delete-warning" role="alert">${escapeHtml(error)}</p>` : "",
  };
}

/** Campo de texto longo do formulário: rótulo com ícone, texto, aviso de erro e ajuda. */
function renderNoteArea({ field, name, label, icon, hint, value, max }, error) {
  const id = `dungeon-note-${field}`;
  const { attrs, alert } = fieldError(error, field, `${id}-hint`);
  return `<label for="${id}">${dungeonIcon(icon, 16)} ${label}</label>
      <textarea id="${id}" class="dungeon-input" name="${name}" maxlength="${max}" rows="4"${attrs}>${escapeHtml(value)}</textarea>
      ${alert}<p id="${id}-hint" class="sv-nota-dica">${hint}</p>`;
}

/**
 * Formulário do Mestre para criar ou editar nota: nome, o texto para a mesa, a chave "Mostrar para a mesa" e o segredo do
 * Mestre, num campo à parte que volta com o que já estava salvo. Nota nova nasce fechada; o erro aparece sob o campo dele,
 * ligado por `aria-describedby`.
 * @param {object} state Sessão (`noteEditId`, `noteDraft`, `noteFormError`).
 * @returns {string} HTML do formulário.
 */
export function renderNoteForm(state) {
  const v = noteFormValues(state);
  const error = state.noteFormError || "";
  const title = fieldError(error, "title");
  const editAttr = v.editId ? ` data-note-id="${escapeHtml(v.editId)}"` : "";
  const cancel = v.editId ? `<button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="note-cancel">Cancelar edição</button>` : "";
  const text = { field: "text", name: "noteText", label: "Para a mesa", icon: "eye", hint: "A mesa só lê este texto com a chave abaixo ligada.", value: v.text, max: v.textMax };
  const secret = { field: "secret", name: "noteSecret", label: "Segredo do Mestre", icon: "lock", hint: "A mesa nunca vê esta parte.", value: v.secret, max: v.secretMax };
  return `<form class="sv-nota-form" data-dungeon="note-form"${editAttr} aria-labelledby="dungeon-note-form-title">
      <h3 id="dungeon-note-form-title">${v.editId ? "Editar nota" : "Nova nota"}</h3>
      <label for="dungeon-note-title">Nome da nota</label>
      <input id="dungeon-note-title" class="dungeon-input" name="noteTitle" maxlength="120" autocomplete="off" value="${escapeHtml(v.title)}"${title.attrs} />
      ${title.alert}
      ${renderNoteArea(text, error)}
      <label class="sv-nota-chave"><span>Mostrar para a mesa</span><input type="checkbox" role="switch" name="noteVisibility" value="shared"${v.visibility === "shared" ? " checked" : ""} /></label>
      ${v.board ? `<p class="sv-nota-dica">${escapeHtml(v.board)}</p>` : ""}
      <div class="sv-nota-segredo">${renderNoteArea(secret, error)}</div>
      <div class="dungeon-card-actions"><button type="submit" class="dungeon-btn dungeon-btn-secondary">Salvar nota</button>${cancel}</div>
    </form>`;
}

/**
 * Lê nome, os dois textos e a chave; `read` decide se o valor sai aparado (envio) ou como foi digitado (rascunho). Sem o
 * campo do segredo no formulário, `secret` nem existe: quem salva mantém o segredo guardado.
 */
function readNoteFields(form, read = valOf) {
  const fields = {
    title: read(form, "[name=noteTitle]").slice(0, 120),
    text: read(form, "[name=noteText]"),
    visibility: read(form, "[name=noteVisibility]:checked") === "shared" ? "shared" : "gm_only",
  };
  return form?.querySelector?.("[name=noteSecret]") ? { ...fields, secret: read(form, "[name=noteSecret]") } : fields;
}

const rawOf = (form, sel) => String(form?.querySelector?.(sel)?.value ?? "");

/**
 * Guarda o rascunho e o registra no aviso de versão nova: ele mora na memória e volta com a página, mas se perde se o app
 * recarregar. Na própria página o aviso já vê os campos; de outra tela, só por aqui.
 */
function keepNoteDraft(state, fields) {
  state.noteDraft = fields;
  const href = globalThis.location?.hash || "";
  globalThis.voxUpdate?.keepsDraft?.("nota", (here) => (here !== href && state.noteDraft ? { what: "a nota que estava escrevendo", href } : null));
}

/**
 * Guarda na sessão o que o Mestre está digitando no formulário de nota (nome, texto, segredo e a chave), para o redesenho da tela
 * (uma jogada que chega de outro aparelho) trazer o formulário como estava. Campo fora do formulário de nota não conta.
 * @param {object} state Sessão da Mesa.
 * @param {HTMLElement|object|null|undefined} target Campo onde houve a digitação ou a escolha.
 * @returns {boolean} `true` quando o campo é do formulário de nota e o rascunho foi guardado.
 */
export function captureNoteDraft(state, target) {
  const form = target?.closest?.('[data-dungeon="note-form"]');
  if (!form) return false;
  keepNoteDraft(state, readNoteFields(form, rawOf));
  return true;
}

/**
 * Nota pronta para `NOTE_UPSERT`. Na edição parte da nota guardada, para não perder o alfinete, a pasta nem o quadro de
 * uma nota importada; nota nova ganha um id próprio (o id pelo nome juntaria notas homônimas). O campo do segredo
 * substitui o guardado (vazio apaga); sem o campo, o guardado fica. O trecho entre `%%...%%` escrito no texto da mesa
 * ainda sai dele e se junta ao segredo, como na importação de `.md`, e o mesmo vale para o segredo que um quadro antigo
 * ainda tenha dentro dos cartões. O corte é o mesmo da importação (`splitGmSecrets`).
 * @param {{ title: string, text: string, secret?: string, visibility: "shared"|"gm_only" }} fields Campos lidos do formulário.
 * @param {object|null|undefined} existing Nota em edição, ou nada para nota nova.
 * @returns {Promise<object>} Nota parcial para o redutor.
 */
export async function buildNoteFromFields(fields, existing) {
  const base = existing || { id: `nota-${crypto.randomUUID().slice(0, 12)}` };
  const { publicMarkdown, gmSecretMarkdown } = splitGmSecrets(fields.text);
  const board = base.canvasJson ? splitCanvasSecrets(base.canvasJson) : { canvasJson: null, gmSecretMarkdown: "" };
  const fresh = [gmSecretMarkdown, board.gmSecretMarkdown].filter(Boolean).join("\n\n");
  const secret = mergeSecrets(fields.secret ?? base.gmSecretMarkdown, fresh);
  return { ...base, title: fields.title, publicMarkdown, gmSecretMarkdown: secret, canvasJson: board.canvasJson, visibility: fields.visibility };
}

/** Motivo para não gravar, ou vazio. O texto acima do limite é recusado, nunca cortado calado. */
function noteFormProblem(fields, note, existing) {
  if (!fields.title) return NOTE_TITLE_ERROR;
  if (note.visibility === "shared" && !hasTableContent(note)) return NOTE_TEXT_ERROR;
  if (fields.text.length > textLimit(existing?.publicMarkdown)) return NOTE_TEXT_LONG_ERROR;
  return (fields.secret || "").length > textLimit(existing?.gmSecretMarkdown) ? NOTE_SECRET_LONG_ERROR : "";
}

function clearNoteForm(state) {
  state.notePendingEditId = "";
  state.noteEditId = "";
  state.noteDraft = null;
  state.noteFormError = "";
}

/**
 * Antes de gravar por cima, no formulário e na importação: nota que o jogador via e que passa a ser só do Mestre. Primeiro sai `NOTE_VISIBILITY`, que pede ao aparelho do jogador
 * a cópia nova da campanha (sem a nota). Só o `NOTE_UPSERT` não basta: ele não segue para o jogador quando a nota já é
 * só do Mestre, e o jogador ficaria com a cópia antiga.
 * @param {object} state Sessão da Mesa.
 * @param {object|null|undefined} existing Nota guardada com o mesmo id, se houver.
 * @param {string} visibility Visibilidade com que ela vai ser gravada.
 * @param {object} [store] Store da campanha.
 * @returns {Promise<void>} Concluído depois de avisar, ou na hora quando não há o que recolher.
 */
export async function hideBeforeUpsert(state, existing, visibility, store) {
  if (!existing || visibility !== "gm_only" || existing.visibility === "gm_only") return;
  await dispatchCampaignOp(state, "NOTE_VISIBILITY", { noteId: existing.id, visibility: "gm_only" }, { store });
}

/**
 * Envio do formulário de nota. Sem campanha aberta não grava (a nota sumiria ao recarregar). Sem nome, com a
 * chave ligada e nada para a mesa ler, ou com texto acima do limite, não grava: guarda o erro e o rascunho, para o que foi
 * digitado voltar no formulário. Senão, grava na campanha e limpa o formulário.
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
  const existing = state.campaignDoc?.notesById?.[String(form?.dataset?.noteId || "")];
  const note = await buildNoteFromFields(fields, existing);
  state.noteFormError = noteFormProblem(fields, note, existing);
  if (state.noteFormError) {
    state.campaignNotice = "";
    keepNoteDraft(state, fields);
    return;
  }
  await hideBeforeUpsert(state, existing, fields.visibility, store);
  await dispatchCampaignOp(state, "NOTE_UPSERT", { note }, { store });
  clearNoteForm(state);
  const moved = splitGmSecrets(fields.text).hadSecrets || Boolean(existing && hasBoardSecrets(existing));
  state.campaignNotice = noteNotice(`Nota "${fields.title}" salva. ${fields.visibility === "shared" ? "A mesa toda vê." : "Só o Mestre vê."}`, moved);
}

/**
 * Grava uma nota lida de arquivo. Por cima de uma que a mesa via, o aparelho do jogador é avisado antes. O que o Mestre
 * digitava nessa mesma nota não cobre o arquivo nem se perde: fica no formulário, como nota nova.
 * @param {object} state Sessão da Mesa.
 * @param {object} note Nota pronta para gravar.
 * @param {object} [store] Store da campanha.
 * @returns {Promise<string>} Frase para o aviso quando o texto digitado virou nota nova, ou vazio.
 */
export async function upsertNoteFromFile(state, note, store) {
  const editing = state.noteEditId === note.id;
  const typed = editing && hasTypedNote(state);
  await hideBeforeUpsert(state, state.campaignDoc?.notesById?.[note.id], note.visibility, store);
  await dispatchCampaignOp(state, "NOTE_UPSERT", { note }, { store });
  if (state.campaignDoc?.notesById) state.notes = Object.values(state.campaignDoc.notesById);
  if (!editing) return "";
  const draft = typed ? state.noteDraft : null;
  clearNoteForm(state);
  if (!draft) return "";
  keepNoteDraft(state, draft);
  return " O que você digitava ficou no formulário, como nota nova.";
}

async function deleteNote(state, noteId, store) {
  const note = state.campaignDoc?.notesById?.[noteId];
  state.notePendingDeleteId = "";
  if (!note) return;
  await dispatchCampaignOp(state, "NOTE_REMOVE", { noteId }, { store });
  if (state.noteEditId === noteId) clearNoteForm(state);
  state.campaignNotice = `Nota "${note.title}" apagada.`;
}

function openNoteForm(state, noteId) {
  clearNoteForm(state);
  state.noteEditId = noteId;
}

const NOTE_OPS = {
  "note-edit": (state, el) => {
    const id = String(el?.dataset?.noteId || "");
    if (id === state.noteEditId) return;
    if (hasTypedNote(state)) state.notePendingEditId = id;
    else openNoteForm(state, id);
  },
  "note-edit-discard": (state, el) => openNoteForm(state, String(el?.dataset?.noteId || "")),
  "note-edit-keep": (state) => { state.notePendingEditId = ""; },
  "note-cancel": (state) => clearNoteForm(state),
  "note-arm-delete": (state, el) => { state.notePendingDeleteId = String(el?.dataset?.noteId || ""); },
  "note-cancel-delete": (state) => { state.notePendingDeleteId = ""; },
  "note-delete": (state, el, opts) => deleteNote(state, String(el?.dataset?.noteId || ""), opts?.store),
};

/**
 * Executa uma ação de clique do painel de notas.
 * @param {string} name `note-edit`, `note-edit-discard`, `note-edit-keep`, `note-cancel`, `note-arm-delete`, `note-cancel-delete` ou `note-delete`.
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
export const NOTE_FOCUS_AFTER_ACTION = {
  "note-edit": "[data-note-edit-focus], #dungeon-note-title",
  "note-edit-discard": "#dungeon-note-title",
  "note-edit-keep": "#dungeon-note-title",
  "note-arm-delete": "[data-note-delete-focus]",
};

/**
 * Envio do formulário de nota (`data-dungeon="note-form"`); depois de gravar, o foco volta ao nome da nota, e na recusa
 * vai ao campo do erro.
 * @type {Record<string, (state: object, form: HTMLFormElement, ctx: { viewOpts: { store?: object }, settle: (p: Promise<void>, o?: object) => unknown }) => unknown>}
 */
export const NOTE_FORM_DISPATCHERS = {
  "note-form": (state, form, ctx) => ctx.settle(submitNoteForm(state, form, ctx.viewOpts.store), {
    get focusSelector() { return `#dungeon-note-${errorFieldOf(state.noteFormError) || "title"}`; },
  }),
};
