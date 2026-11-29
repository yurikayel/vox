/**
 * @file Painel de inventário da ficha (Subversus): mochila em grade 10×4 com "Organizar" automático, itens equipados à
 * parte e indicador de carga com o motivo por escrito (ficha-personagem-brainstorm §5.4).
 *
 * Só renderização: usa apenas as ações já existentes (`inv-equip`, `inv-remove`, `add-item-form`).
 * A posição de cada item vem de `layoutBackpack`: a guardada na ficha (`x`, `y`, `rot`) quando vale, first-fit para
 * o resto. Cada célula leva `data-inv-*` para o arrastar (`inventory-drag-ui.js`); o cinto e o boneco de equipamento
 * ficam fora daqui.
 * @module dungeon/screen-sheet-inventory
 */
import { escapeHtml } from "../shared/html.js";
import { dungeonIcon } from "./rpg-illustrations.js";
import { resolveSheetSystem } from "./screen-sheet-derived.js";
import { buildItemWeightView, buildLoadView } from "./sheet-view-model.js";
import { BACKPACK_COLS, BACKPACK_ROWS, layoutBackpack } from "./vtt-inventory.js";

function itemLabel(it) {
  return `${escapeHtml(it.label)} ×${it.qty}`;
}

function gridCell(it, spot) {
  const style = `grid-column:${spot.x + 1} / span ${spot.w};grid-row:${spot.y + 1} / span ${spot.h}`;
  const drag = `data-inv-cell="${escapeHtml(it.id)}" data-inv-w="${spot.w}" data-inv-h="${spot.h}"${spot.rot ? ` data-inv-rot="1"` : ""} aria-keyshortcuts="Enter"`;
  const visible = itemLabel(it);
  return `<button type="button" class="dungeon-backpack-item" style="${style}" ${drag} data-dungeon="inv-equip" data-item-id="${escapeHtml(it.id)}" data-focus-zone="mochila" aria-label="${visible}, equipar" title="${visible}">${visible}</button>`;
}

function renderBackpackGrid(items) {
  const { placements, overflow } = layoutBackpack(items);
  const byId = new Map(items.map((it) => [it.id, it]));
  const cells = placements.map((spot) => gridCell(byId.get(spot.id), spot)).join("");
  const lost = overflow.map((id) => escapeHtml(byId.get(id).label)).join(", ");
  const warn = overflow.length ? `<p class="dungeon-alert-warn" role="status">Não coube na mochila (${BACKPACK_COLS}×${BACKPACK_ROWS}): ${lost}.</p>` : "";
  const rotate = `<button type="button" class="dungeon-chip-btn sv-inv-rotate" data-inv-rotate aria-label="Girar item" hidden>Girar item</button>`;
  const hint = `${rotate}<p class="dungeon-muted" data-inv-hint>Arraste um item (no toque, segure 300 ms) ou foque e aperte Enter: setas movem, R gira, Enter solta, Esc cancela. Ao arrastar, o botão Girar item também gira.</p><p class="sv-inv-notice" data-inv-caption aria-hidden="true"></p><p class="sv-inv-notice" role="status" data-inv-notice></p>`;
  return `<div class="dungeon-backpack-grid" data-inv-grid role="group" aria-label="Mochila ${BACKPACK_COLS} por ${BACKPACK_ROWS}">${cells}</div>${hint}${warn}`;
}

function renderEquipped(items) {
  const equipped = items.filter((it) => it.equipped);
  if (!equipped.length) return `<p class="dungeon-muted">Nada equipado.</p>`;
  const chips = equipped.map((it) => `<button type="button" class="dungeon-chip-btn is-selected" data-dungeon="inv-equip" data-item-id="${escapeHtml(it.id)}" data-focus-zone="equipado" aria-label="${escapeHtml(it.label)}, desequipar">${escapeHtml(it.label)}</button>`).join("");
  return `<div class="dungeon-chips-row" role="group" aria-label="Equipado">${chips}</div>`;
}

function renderLoadIndicator(load) {
  const cls = load.over ? " is-over" : "";
  return `<p class="dungeon-load${cls}" role="status"><strong>Carga ${escapeHtml(load.text)} / ${escapeHtml(load.limitText)}</strong> — ${escapeHtml(load.reason)}</p>`;
}

function renderFavoriteToggle(it, favorites) {
  const on = favorites.includes(`item:${it.id}`);
  const favLabel = on ? "Tirar dos favoritos" : "Favoritar";
  return `<button type="button" class="dungeon-chip-btn${on ? " is-selected" : ""}" data-dungeon="hud-op" data-hud-op="favorite" data-favorite-key="item:${escapeHtml(it.id)}" aria-label="${favLabel} ${escapeHtml(it.label)}">${favLabel}</button>`;
}

function renderItemRow(it, favorites = []) {
  const equipLabel = it.equipped ? "Desequipar" : "Equipar";
  return `
    <li class="dungeon-inventory-row">
      ${dungeonIcon("backpack", 15)}
      <span>${itemLabel(it)} · ${escapeHtml(buildItemWeightView(it).text)}${it.equipped ? " · equipado" : ""}</span>
      <div class="dungeon-card-actions">
        <button type="button" class="dungeon-chip-btn${it.equipped ? " is-selected" : ""}" data-dungeon="inv-equip" data-item-id="${escapeHtml(it.id)}" data-focus-zone="linha" aria-label="${equipLabel} ${escapeHtml(it.label)}">${equipLabel}</button>
        ${renderFavoriteToggle(it, favorites)}
        <button type="button" class="dungeon-chip-btn" data-dungeon="inv-remove" data-item-id="${escapeHtml(it.id)}" aria-label="Remover ${escapeHtml(it.label)}">Remover</button>
      </div>
    </li>`;
}

/** Campo opcional Armadura do item: tipos e rótulos vêm do pacote do sistema da ficha; sem `armor` no pacote, não aparece. */
function renderArmorFields(sheet) {
  const kinds = resolveSheetSystem(sheet)?.pack.formulas.armor?.kinds;
  if (!kinds) return "";
  const opts = Object.entries(kinds).map(([id, k]) => `<option value="${escapeHtml(id)}">${escapeHtml(k.label)}</option>`).join("");
  return `<label class="sr-only" for="dungeon-item-armor-kind">Armadura (opcional)</label>
          <select id="dungeon-item-armor-kind" class="dungeon-input" name="itemArmorKind"><option value="">Sem armadura</option>${opts}</select>
          <label class="sr-only" for="dungeon-item-armor-ac">CA da armadura</label>
          <input id="dungeon-item-armor-ac" class="dungeon-input dungeon-input-qty" name="itemArmorAc" type="number" min="0" max="30" placeholder="CA" aria-label="CA da armadura" />`;
}

/** Id do parágrafo de erro sob o campo de nome do novo item, o alvo do `aria-describedby` do campo. */
export const ITEM_ERROR_ID = "dungeon-item-label-error";

/**
 * Formulário de novo item. Com `error`, o erro aparece colado sob o campo de nome (no mesmo bloco dele, perto de onde a
 * pessoa está olhando, mesmo quando a tela de 390 px empilha os campos) e o campo o aponta por `aria-describedby` e
 * `aria-invalid`.
 */
function renderAddItemForm(sheet, error = "") {
  const invalid = error ? ` aria-invalid="true" aria-describedby="${ITEM_ERROR_ID}"` : "";
  const alert = error ? `<p id="${ITEM_ERROR_ID}" class="dungeon-alert-warn" role="alert">${escapeHtml(error)}</p>` : "";
  return `
      <form class="dungeon-action-form" data-dungeon="add-item-form">
        <div class="dungeon-input-row">
          <label class="sr-only" for="dungeon-item-label">Nome do novo item</label>
          <div class="dungeon-item-name-field" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:0.35rem">
            <input id="dungeon-item-label" class="dungeon-input" name="itemLabel" maxlength="80" placeholder="Novo item (ex.: Tocha)" autocomplete="off"${invalid} />
            ${alert}
          </div>
          <label for="dungeon-item-qty">Quantidade</label>
          <input id="dungeon-item-qty" class="dungeon-input dungeon-input-qty" name="itemQty" type="number" min="1" max="99" value="1" aria-label="Quantidade" />
          <label for="dungeon-item-weight">Peso em libras (lb)</label>
          <input id="dungeon-item-weight" class="dungeon-input dungeon-input-qty" name="itemWeight" type="number" min="0" max="500" step="0.5" value="0.5" aria-label="Peso em libras (lb)" />
          ${renderArmorFields(sheet)}
          <button type="submit" class="dungeon-btn dungeon-btn-secondary">Adicionar</button>
        </div>
      </form>`;
}

/**
 * Painel de inventário da ficha: mochila em grade, equipados, carga com motivo e a lista de itens com as ações.
 * @param {{sheet?: {inventoryItems?: object[], attributes_lww?: object}}} state Estado da sessão.
 * @returns {string} HTML do painel.
 */
export function renderInventoryPanel(state) {
  const items = state.sheet?.inventoryItems || [];
  const load = buildLoadView(state.sheet, items);
  const favs = state.sheet?.sheet_meta?.favorites || [];
  const rows = items.map((it) => renderItemRow(it, favs)).join("");
  const grid = items.some((it) => !it.equipped) ? renderBackpackGrid(items) : `<p class="dungeon-muted">Mochila vazia — adicione itens acima.</p>`;
  return `
    <section class="dungeon-panel" aria-label="Inventário da ficha">
      <div class="dungeon-section-head">
        <div><span class="dungeon-eyebrow">Inventário compartilhado</span><h2 tabindex="-1" data-focus-heading="mochila">Mochila (${escapeHtml(load.text)})</h2></div>
      </div>
      ${renderLoadIndicator(load)}
      ${renderAddItemForm(state.sheet, state.itemFormError)}
      <h3 class="dungeon-eyebrow">Equipado</h3>
      ${renderEquipped(items)}
      <h3 class="dungeon-eyebrow">Mochila</h3>
      ${grid}
      <ul class="dungeon-clean-list">${rows}</ul>
    </section>`;
}
