/**
 * @file Painéis auxiliares da Tela 2 (Mesa): editor de token selecionado (com movimento acessível por teclado,
 * "Aplicar dano" e "Curar" por valor), criador rápido de portas (GM) e Relógio do Mundo compacto para Mesa/Escudo do Mestre.
 * @module dungeon/screen-table-panels
 */
import { escapeHtml } from "../shared/html.js";
import { tokenHp } from "./token-ficha.js";

/**
 * Células da mini-grade 5×5 (compatibilidade do Cofre).
 * @param {{x: number, y: number}} playerPos Casa de quem joga.
 * @returns {string} HTML dos botões.
 */
export function renderTacticalGridCells(playerPos) {
  const rows = [];
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 5; x += 1) {
      const isPlayer = playerPos.x === x && playerPos.y === y;
      const isAltar = x === 3 && y === 1;
      const isExit = x === 0 && y === 4;
      const token = isPlayer ? "LY" : isAltar ? "AL" : isExit ? "SA" : "·";
      const cls = isPlayer ? " is-player" : isAltar ? " is-altar" : isExit ? " is-exit" : "";
      rows.push(`<button type="button" class="dungeon-grid-cell${cls}" data-dungeon="grid-cell" data-x="${x}" data-y="${y}" aria-label="Célula ${x},${y}">${token}</button>`);
    }
  }
  return rows.join("");
}

const HP_VIS_OPTIONS = [
  { id: "exact", label: "Número exato" },
  { id: "bar", label: "Barra" },
  { id: "status", label: "Só status (Zero-Spoiler)" },
];

const COLOR_SWATCHES = ["#78d6cf", "#e7c26b", "#69dba9", "#ffb4ab", "#ce93d8", "#90caf9"];

function renderNudgePad(tok) {
  const id = escapeHtml(tok.tokenId);
  const name = escapeHtml(tok.name);
  return `
    <div class="dungeon-nudge-pad" role="group" aria-label="Mover ${name} pelo teclado">
      <button type="button" class="dungeon-chip-btn" data-dungeon="nudge-token" data-token-id="${id}" data-dx="0" data-dy="-1" aria-label="Mover ${name} para cima">↑</button>
      <button type="button" class="dungeon-chip-btn" data-dungeon="nudge-token" data-token-id="${id}" data-dx="-1" data-dy="0" aria-label="Mover ${name} para esquerda">←</button>
      <button type="button" class="dungeon-chip-btn" data-dungeon="nudge-token" data-token-id="${id}" data-dx="1" data-dy="0" aria-label="Mover ${name} para direita">→</button>
      <button type="button" class="dungeon-chip-btn" data-dungeon="nudge-token" data-token-id="${id}" data-dx="0" data-dy="1" aria-label="Mover ${name} para baixo">↓</button>
    </div>`;
}

/** Campos de PV do formulário: token ligado a ficha guarda os PV do token escondidos (quem manda é a ficha). */
function renderHpFields(tok, linked) {
  if (linked) {
    return `<input type="hidden" name="hpCurrent" value="${escapeHtml(String(tok.hpCurrent ?? 20))}" /><input type="hidden" name="hpMax" value="${escapeHtml(String(tok.hpMax ?? 20))}" />`;
  }
  return `<label class="dungeon-field-mini"><span>Vida atual</span><input class="dungeon-input" name="hpCurrent" type="number" min="0" max="999" value="${tok.hpCurrent ?? 20}" /></label>
      <label class="dungeon-field-mini"><span>Vida máxima</span><input class="dungeon-input" name="hpMax" type="number" min="1" max="999" value="${tok.hpMax ?? 20}" /></label>`;
}

/** Dano e cura por valor: o botão lê o campo do mesmo grupo (`data-token-hp`). */
function renderTokenHpControls(tok, sheet) {
  const id = escapeHtml(tok.tokenId);
  const hp = tokenHp(tok, sheet?.pools_base ? sheet : null);
  const now = hp.hpCurrent === null || hp.hpCurrent === undefined ? "" : `<span class="sv-token-hp-now">Vida agora: ${escapeHtml(String(hp.hpCurrent))} de ${escapeHtml(String(hp.hpMax))}${sheet?.pools_base ? " (da ficha)" : ""}</span>`;
  return `
    <div class="sv-token-hp" role="group" aria-label="Dano e cura de ${escapeHtml(tok.name)}" data-token-hp>
      ${now}
      <label class="dungeon-field-mini"><span>Quanto de Vida</span><input class="dungeon-input" name="hpAmount" type="number" inputmode="numeric" min="1" max="999" /></label>
      <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="token-hp" data-hp-kind="damage" data-token-id="${id}">Aplicar dano</button>
      <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="token-hp" data-hp-kind="heal" data-token-id="${id}">Curar</button>
    </div>`;
}

function renderGmTokenForm(tok, linked) {
  const visOpts = HP_VIS_OPTIONS.map((o) => `<option value="${o.id}"${tok.hpVisible === o.id ? " selected" : ""}>${o.label}</option>`).join("");
  const sizeOpts = [1, 2, 3, 4].map((s) => `<option value="${s}"${(tok.sizeCells || 1) === s ? " selected" : ""}>${s}×${s}</option>`).join("");
  const colorOpts = COLOR_SWATCHES.map((hex) => `<option value="${hex}"${tok.color === hex ? " selected" : ""}>${hex}</option>`).join("");
  return `
    <form class="dungeon-token-edit-form" data-dungeon="edit-token-form" data-token-id="${escapeHtml(tok.tokenId)}">
      ${renderHpFields(tok, linked)}
      <label class="dungeon-field-mini"><span>Exibir Vida</span><select class="dungeon-input" name="hpVisible">${visOpts}</select></label>
      <label class="dungeon-field-mini"><span>Tamanho</span><select class="dungeon-input" name="sizeCells">${sizeOpts}</select></label>
      <label class="dungeon-field-mini"><span>Cor</span><select class="dungeon-input" name="color">${colorOpts}</select></label>
      <button type="submit" class="dungeon-btn dungeon-btn-secondary">Salvar Token</button>
    </form>`;
}

/**
 * Renderiza controles do token selecionado: setas acessíveis para mover por teclado e (para GM) dano e cura por valor
 * e editor de PV/tamanho/cor. Token ligado a ficha mostra e muda os PV da ficha.
 * @param {object} scene Cena ativa.
 * @param {string} selectedId `tokenId` selecionado.
 * @param {boolean} isGm `true` quando em visão Mestre.
 * @param {(token: object) => object|null} [sheetOf] Ficha ligada ao token (`linkedSheet` de `token-ficha.js`).
 * @returns {string} HTML ou vazio.
 */
export function renderSelectedTokenEditor(scene, selectedId, isGm, sheetOf = () => null) {
  if (!selectedId) return "";
  const tok = (scene?.tokens || []).find((t) => t.tokenId === selectedId && (isGm || t.layer === "player"));
  if (!tok) return "";
  const sheet = isGm ? sheetOf(tok) : null;
  return `
    <div class="dungeon-action-form dungeon-token-inspector" aria-label="Controles do token selecionado">
      <div class="dungeon-section-head">
        <div>
          <span class="dungeon-eyebrow">Token selecionado · (${tok.x}, ${tok.y})</span>
          <strong>${escapeHtml(tok.name)}</strong>
        </div>
        ${renderNudgePad(tok)}
      </div>
      ${isGm ? `${renderTokenHpControls(tok, sheet)}${renderGmTokenForm(tok, Boolean(sheet?.pools_base))}` : ""}
    </div>`;
}

/**
 * Renderiza o criador compacto de portas na grade do piso ativo (somente Mestre).
 * @param {boolean} isGm `true` quando em visão Mestre.
 * @returns {string} HTML ou vazio.
 */
export function renderAddDoorForm(isGm) {
  if (!isGm) return "";
  return `
    <details class="dungeon-audit" data-dungeon-details="add-door">
      <summary>+ Adicionar Porta na Grade</summary>
      <form class="dungeon-token-edit-form" data-dungeon="add-door-form">
        <label class="dungeon-field-mini"><span>X1</span><input class="dungeon-input" name="x1" type="number" min="0" max="40" value="3" /></label>
        <label class="dungeon-field-mini"><span>Y1</span><input class="dungeon-input" name="y1" type="number" min="0" max="40" value="2" /></label>
        <label class="dungeon-field-mini"><span>X2</span><input class="dungeon-input" name="x2" type="number" min="0" max="40" value="3" /></label>
        <label class="dungeon-field-mini"><span>Y2</span><input class="dungeon-input" name="y2" type="number" min="0" max="40" value="3" /></label>
        <label class="dungeon-field-mini"><span>Estado</span>
          <select class="dungeon-input" name="doorState">
            <option value="closed">Fechada</option>
            <option value="open">Aberta</option>
            <option value="locked">Trancada</option>
            <option value="secret">Secreta (só GM)</option>
          </select>
        </label>
        <button type="submit" class="dungeon-btn dungeon-btn-secondary">Criar Porta</button>
      </form>
    </details>`;
}

/**
 * Renderiza a barra compacta do Relógio do Mundo (visível na Mesa e no Escudo do Mestre).
 * @param {object} state Estado da sessão.
 * @param {boolean} isGm `true` para mostrar botões de avanço de tempo.
 * @returns {string} HTML do relógio.
 */
export function renderCompactWorldClock(state, isGm) {
  const label = state.worldDateLabel || "Ano 1, 1 de Veredas — 08:00 (lua crescente)";
  const controls = isGm
    ? `<div class="dungeon-chips-row">
        <button type="button" class="dungeon-chip-btn" data-dungeon="calendar-round">+1 Rodada (6s)</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="calendar-10m">+10 min</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="calendar-short-rest">Descanso Curto</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="calendar-long-rest">Descanso Longo</button>
      </div>`
    : "";
  return `
    <section class="dungeon-clock-bar" aria-label="Relógio do mundo na mesa">
      <div><span class="dungeon-eyebrow">Tempo do Mundo</span><strong class="dungeon-clock-readout" role="status">${escapeHtml(label)}</strong></div>
      ${controls}
    </section>`;
}
