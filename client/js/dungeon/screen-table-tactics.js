/**
 * @file Blocos de interface tática da Tela 2 (Entrega 3): barra de ferramentas (régua, desenho, névoa,
 * AoE, andares), rastreador de iniciativa (Zero-Spoiler) e controles rápidos de condições.
 * @module dungeon/screen-table-tactics
 */
import { escapeHtml } from "../shared/html.js";
import { projectInitiativeForPlayer } from "./vtt-tactics-reducer.js";
import { CONDITION_CATALOG, createInitiativeState, normalizeTokenConditions } from "./vtt-tactics-schema.js";

const TOOLS = [
  { id: "select", label: "Mover / Porta", gmOnly: false },
  { id: "ruler", label: "Régua", gmOnly: false },
  { id: "draw", label: "Desenhar", gmOnly: false },
  { id: "aoe-circle", label: "Esfera", gmOnly: false },
  { id: "aoe-cone", label: "Cone", gmOnly: false },
  { id: "aoe-cube", label: "Cubo", gmOnly: false },
  { id: "aoe-line", label: "Linha", gmOnly: false },
  { id: "fog-reveal", label: "Cortar Névoa", gmOnly: true },
];

function renderFloorPills(scene, isGm) {
  const floors = scene.floors || [];
  if (!isGm && floors.length <= 1) return "";
  const pills = floors.map((f) => {
    const active = f.z === scene.activeFloorZ;
    return `<button type="button" class="dungeon-chip-btn${active ? " is-selected" : ""}" data-dungeon="select-floor" data-floor-z="${f.z}" aria-pressed="${active}">${escapeHtml(f.name)} (z=${f.z})</button>`;
  }).join("");
  const addBtn = isGm ? `<button type="button" class="dungeon-chip-btn" data-dungeon="add-floor">+ Andar</button>` : "";
  return `<span class="dungeon-eyebrow dungeon-toolbar-title">Andares</span><div class="dungeon-chips-row" role="group" aria-label="Andares da cena">${pills}${addBtn}</div>`;
}

/**
 * Renderiza a barra de ferramentas táticas (ferramenta ativa, névoa/limpeza GM e seletor de andares).
 * @param {object} state Estado da sessão.
 * @param {object} scene Cena ativa.
 * @param {object} floor Piso ativo.
 * @param {boolean} isGm `true` quando a visão atual é do Mestre.
 * @returns {string} HTML da barra tática.
 */
export function renderTacticalToolbar(state, scene, floor, isGm) {
  const activeTool = state.activeTool || "select";
  const toolBtns = TOOLS.filter((t) => isGm || !t.gmOnly).map((t) => {
    const sel = t.id === activeTool;
    return `<button type="button" class="dungeon-chip-btn${sel ? " is-selected" : ""}" data-dungeon="select-tool" data-tool="${t.id}" aria-pressed="${sel}">${escapeHtml(t.label)}</button>`;
  }).join("");
  const fogOn = Boolean(floor?.fog?.enabled);
  const gmActionRow = isGm
    ? `<span class="dungeon-eyebrow dungeon-toolbar-title">Névoa e limpeza</span><div class="dungeon-chips-row">
        <button type="button" class="dungeon-chip-btn${fogOn ? " is-selected" : ""}" data-dungeon="toggle-fog" aria-pressed="${fogOn}">Névoa: ${fogOn ? "ON" : "OFF"}</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="reset-fog">Cobrir Névoa</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="clear-drawings">Limpar Desenhos</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="clear-aoes">Limpar AoE</button>
      </div>`
    : "";
  return `
    <details class="sv-dock" data-dungeon-details="sv-dock" data-sv-dock${dockOpenAttr()}>
      <summary class="sv-dock-handle"><span class="dungeon-eyebrow dungeon-toolbar-title">Ferramentas</span></summary>
      <div class="sv-dock-body">
        <div class="dungeon-chips-row dungeon-tactics-tools" role="group" aria-label="Ferramentas do mapa">${toolBtns}</div>
        ${gmActionRow}
        ${renderFloorPills(scene, isGm)}
      </div>
    </details>`;
}

/** Dock aberto por padrão; no celular começa recolhido para não cobrir o mapa. */
function dockOpenAttr() {
  const narrow = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 40em)").matches;
  return narrow ? "" : " open";
}

/**
 * Monta o PV da linha de iniciativa sem vazar o que o jogador não pode ver: o Mestre vê o número;
 * o jogador vê número só com `hpVisible: "exact"`, barra com `"bar"` e nada com `"status"`.
 * @param {object|undefined} tok Token da cena ligado à entrada.
 * @param {boolean} isGm `true` na visão do Mestre.
 * @returns {string} HTML do PV ou vazio.
 */
export function renderInitiativeHp(tok, isGm) {
  if (!tok || tok.hpCurrent === null || tok.hpCurrent === undefined) return "";
  const cur = Number(tok.hpCurrent);
  const max = Math.max(1, Number(tok.hpMax) || cur || 1);
  if (isGm || tok.hpVisible === "exact") return `<span class="sv-init-hp" aria-label="PV ${cur} de ${max}">${cur}/${max}</span>`;
  if (tok.hpVisible === "bar") return `<progress class="sv-init-hp-bar" value="${Math.min(cur, max)}" max="${max}" aria-label="Vitalidade"></progress>`;
  return "";
}

function renderConditionControls(scene, selectedId, isGm) {
  if (!isGm || !selectedId) return "";
  const tok = (scene.tokens || []).find((t) => t.tokenId === selectedId);
  if (!tok) return "";
  const activeIds = new Set(normalizeTokenConditions(tok.conditions).map((c) => c.id));
  const condBtns = CONDITION_CATALOG.slice(0, 8).map((c) => {
    const active = activeIds.has(c.id);
    return `<button type="button" class="dungeon-chip-btn${active ? " is-selected" : ""}" data-dungeon="toggle-condition" data-token-id="${escapeHtml(tok.tokenId)}" data-condition-id="${c.id}" aria-pressed="${active}">${escapeHtml(c.glyph)} ${escapeHtml(c.label)}</button>`;
  }).join("");
  const otherFloors = (scene.floors || []).filter((f) => f.z !== tok.floorZ);
  const floorBtns = otherFloors.map((f) => `<button type="button" class="dungeon-chip-btn" data-dungeon="move-token-floor" data-token-id="${escapeHtml(tok.tokenId)}" data-floor-z="${f.z}">Mover p/ ${escapeHtml(f.name)}</button>`).join("");
  return `
    <div class="dungeon-action-form">
      <span class="dungeon-eyebrow">Condições (2 rodadas) &amp; Andar · ${escapeHtml(tok.name)}</span>
      <div class="dungeon-chips-row">${condBtns}${floorBtns}</div>
    </div>`;
}

function renderInitiativeRows(init, scene, isGm) {
  return init.entries.map((entry, idx) => {
    const activeTag = idx === init.turnIndex && init.active ? " <strong>◀ TURNO</strong>" : "";
    const hiddenTag = isGm && entry.hidden ? " <span class=\"dungeon-code-tag\">[GM]</span>" : "";
    const turnCls = activeTag ? " class=\"is-turn\"" : (isGm && entry.hidden ? " class=\"is-hidden\"" : "");
    const tok = (scene.tokens || []).find((t) => t.tokenId === entry.tokenId);
    return `<li${turnCls}><span class="dungeon-code-tag">${escapeHtml(String(entry.roll))}</span> <span class="sv-init-name">${escapeHtml(entry.name)}${hiddenTag}${activeTag}</span>${renderInitiativeHp(tok, isGm)}</li>`;
  }).join("");
}

/**
 * Renderiza o Rastreador de Iniciativa (ocultando combatentes secretos na visão jogador) e condições do token selecionado.
 * @param {object} state Estado da sessão.
 * @param {object} scene Cena ativa.
 * @param {boolean} isGm `true` quando a visão atual é do Mestre.
 * @returns {string} HTML do painel de iniciativa e condições.
 */
export function renderInitiativePanel(state, scene, isGm) {
  const rawInit = createInitiativeState(state.initiative);
  const init = isGm ? rawInit : projectInitiativeForPlayer(rawInit, { [scene.sceneId]: scene });
  const rows = renderInitiativeRows(init, scene, isGm);
  const gmControls = isGm
    ? `<div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="roll-initiative">Rolar Iniciativa</button>
        <button type="button" class="dungeon-btn dungeon-btn-primary" data-dungeon="next-turn">Próximo Turno →</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="reset-initiative">Limpar</button>
      </div>`
    : "";
  return `
    <section class="dungeon-panel" aria-label="Rastreador de Iniciativa">
      <details class="sv-collapsible" data-dungeon-details="sv-initiative" data-sv-initiative open>
        <summary class="dungeon-section-head">
          <div>
            <span class="dungeon-eyebrow">Combate · Rodada ${init.round}</span>
            <h2>Rastreador de Iniciativa</h2>
          </div>
          <span class="dungeon-code-tag">${init.entries.length} combatente(s)</span>
        </summary>
        ${gmControls}
        <ul class="dungeon-clean-list">${rows || "<li class=\"dungeon-muted\">Nenhuma iniciativa ativa. Clique em Rolar Iniciativa para iniciar o combate.</li>"}</ul>
        ${renderConditionControls(scene, state.selectedTokenId, isGm)}
      </details>
    </section>`;
}
