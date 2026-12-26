/**
 * @file Blocos de interface tática da Tela 2 (Entrega 3): barra de ferramentas (régua, desenho, névoa,
 * AoE, andares), rastreador de iniciativa (Zero-Spoiler) e controles rápidos de condições (a mesma lista da ficha
 * ligada ao token, ver `token-ficha.js`).
 * @module dungeon/screen-table-tactics
 */
import { escapeHtml } from "../shared/html.js";
import { renderAvatar } from "./sv-avatar.js";
import { dungeonIcon } from "./rpg-illustrations.js";
import { projectInitiativeForPlayer } from "./vtt-tactics-reducer.js";
import { conditionChoices, linkedSheet } from "./token-ficha.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";

/** Ferramentas por grupo (rótulo do grupo, ícone de traço 24x24 e visibilidade); a ordem é a do dock. */
const TOOLS = [
  { id: "select", label: "Mover / Porta", group: "Navegar", gmOnly: false, icon: "<path d=\"M5 3l14 8-6 2-2 6z\"/>" },
  { id: "ruler", label: "Régua", group: "Medir", gmOnly: false, icon: "<path d=\"M3 17L17 3l4 4L7 21z\"/><path d=\"M7 13l2 2M10 10l2 2M13 7l2 2\"/>" },
  { id: "draw", label: "Desenhar", group: "Marcar", gmOnly: false, icon: "<path d=\"M4 20l4-1 11-11-3-3L5 16z\"/>" },
  { id: "aoe-circle", label: "Esfera", group: "Áreas", gmOnly: false, icon: "<circle cx=\"12\" cy=\"12\" r=\"8\"/>" },
  { id: "aoe-cone", label: "Cone", group: "Áreas", gmOnly: false, icon: "<path d=\"M12 3L4 20h16z\"/>" },
  { id: "aoe-cube", label: "Cubo", group: "Áreas", gmOnly: false, icon: "<rect x=\"5\" y=\"5\" width=\"14\" height=\"14\" rx=\"1\"/>" },
  { id: "aoe-line", label: "Linha", group: "Áreas", gmOnly: false, icon: "<path d=\"M4 12h16M16 8l4 4-4 4\"/>" },
  { id: "fog-reveal", label: "Cortar Névoa", group: "Névoa", gmOnly: true, icon: "<path d=\"M7 18a4 4 0 010-8 5 5 0 019-1 3.5 3.5 0 011 7z\"/>" },
];

function renderToolButton(tool, activeTool) {
  const sel = tool.id === activeTool;
  const svg = `<svg class="sv-tool-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${tool.icon}</svg>`;
  return `<button type="button" class="dungeon-chip-btn sv-tool${sel ? " is-selected" : ""}" data-dungeon="select-tool" data-tool="${tool.id}" aria-pressed="${sel}">${svg}<span class="sv-tool-label">${escapeHtml(tool.label)}</span></button>`;
}

function renderToolGroups(activeTool, isGm) {
  const groups = [];
  for (const tool of TOOLS.filter((t) => isGm || !t.gmOnly)) {
    const last = groups[groups.length - 1];
    if (last && last.name === tool.group) last.tools.push(tool);
    else groups.push({ name: tool.group, tools: [tool] });
  }
  return groups.map((g) => `<div class="sv-tool-group" data-sv-tool-group="${escapeHtml(g.name)}">${g.tools.map((t) => renderToolButton(t, activeTool)).join("")}</div>`).join("");
}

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
  const toolBtns = renderToolGroups(activeTool, isGm);
  const fogOn = Boolean(floor?.fog?.enabled);
  const gmActionRow = isGm
    ? `<span class="dungeon-eyebrow dungeon-toolbar-title">Névoa e limpeza</span><div class="dungeon-chips-row">
        <button type="button" class="dungeon-chip-btn${fogOn ? " is-selected" : ""}" data-dungeon="toggle-fog" aria-pressed="${fogOn}">Névoa: ${fogOn ? "ON" : "OFF"}</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="reset-fog">Cobrir Névoa</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="clear-drawings">Limpar Desenhos</button>
        <button type="button" class="dungeon-chip-btn" data-dungeon="clear-aoes">Limpar AoE</button>
      </div>`
    : "";
  const icon = isNarrowTable() ? dungeonIcon("tools", 20) : "";
  return `
    <details class="sv-dock" data-dungeon-details="sv-dock" data-sv-dock${dockOpenAttr()}>
      <summary class="sv-dock-handle">${icon}<span class="dungeon-eyebrow dungeon-toolbar-title">Ferramentas</span></summary>
      <div class="sv-dock-body">
        <div class="dungeon-chips-row dungeon-tactics-tools" role="group" aria-label="Ferramentas do mapa">${toolBtns}</div>
        ${gmActionRow}
        ${renderFloorPills(scene, isGm)}
      </div>
    </details>`;
}

/**
 * Diz se a janela é de celular (até 40em), a mesma fronteira das folhas da Mesa. Sem `matchMedia`, vale a tela larga.
 * @returns {boolean} `true` em janela estreita.
 */
export function isNarrowTable() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 40em)").matches;
}

/** Dock aberto por padrão; no celular começa recolhido para não cobrir o mapa. */
function dockOpenAttr() {
  return isNarrowTable() ? "" : " open";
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
  if (isGm || tok.hpVisible === "exact") return `<span class="sv-init-hp" aria-label="Vida ${cur} de ${max}">${cur}/${max}</span>`;
  if (tok.hpVisible === "bar") return `<progress class="sv-init-hp-bar" value="${Math.min(cur, max)}" max="${max}" aria-label="Vida"></progress>`;
  return "";
}

function renderConditionControls(state, scene, isGm) {
  const selectedId = state.selectedTokenId;
  if (!isGm || !selectedId) return "";
  const tok = (scene.tokens || []).find((t) => t.tokenId === selectedId);
  if (!tok) return "";
  const condBtns = conditionChoices(tok, linkedSheet(state, tok)).map((c) => {
    return `<button type="button" class="dungeon-chip-btn${c.active ? " is-selected" : ""}" data-dungeon="toggle-condition" data-token-id="${escapeHtml(tok.tokenId)}" data-condition-id="${escapeHtml(c.id)}" aria-pressed="${c.active}">${escapeHtml(c.glyph)} ${escapeHtml(c.label)}</button>`;
  }).join("");
  const otherFloors = (scene.floors || []).filter((f) => f.z !== tok.floorZ);
  const floorBtns = otherFloors.map((f) => `<button type="button" class="dungeon-chip-btn" data-dungeon="move-token-floor" data-token-id="${escapeHtml(tok.tokenId)}" data-floor-z="${f.z}">Mover p/ ${escapeHtml(f.name)}</button>`).join("");
  return `
    <div class="dungeon-action-form">
      <span class="dungeon-eyebrow">Condições e andar · ${escapeHtml(tok.name)}</span>
      <div class="dungeon-chips-row">${condBtns}${floorBtns}</div>
    </div>`;
}

function renderInitiativeRows(init, scene, isGm) {
  return init.entries.map((entry, idx) => {
    const activeTag = idx === init.turnIndex && init.active ? " <strong class=\"sv-turn-pill\">◀ TURNO</strong>" : "";
    const hiddenTag = isGm && entry.hidden ? " <span class=\"dungeon-code-tag\">[GM]</span>" : "";
    const turnCls = activeTag ? " class=\"is-turn\"" : (isGm && entry.hidden ? " class=\"is-hidden\"" : "");
    const tok = (scene.tokens || []).find((t) => t.tokenId === entry.tokenId);
    return `<li${turnCls}><span class="dungeon-code-tag sv-init-roll" title="Iniciativa">${escapeHtml(String(entry.roll))}</span> ${renderAvatar(entry.name, Boolean(entry.hidden))}<span class="sv-init-name">${escapeHtml(entry.name)}${hiddenTag}${activeTag}</span>${renderInitiativeHp(tok, isGm)}</li>`;
  }).join("");
}

/**
 * Diz se o combatente da vez é do jogador que olha. Com par de rede, decide só pela rota dona do token: a ficha local
 * pode ser a reserva da campanha (a ficha ativa do Mestre) e não prova que o token é de quem olha. Sem par, na mesa
 * local, vale a ficha ligada ao token.
 */
function isViewerTurn(state, tok) {
  if (!tok) return false;
  const myRoute = state.vttKeypair?.routeId;
  if (myRoute) return tok.ownerRouteId === myRoute;
  return Boolean(tok.sheetId && tok.sheetId === state.sheet?.character_id);
}

/** Iniciativa vista pelo jogador: sem combatentes ocultos; `turnIndex` -1 quando a vez é de um deles. */
function playerInitiative(state, scene) {
  return projectInitiativeForPlayer(createInitiativeState(state.initiative), { [scene.sceneId]: scene });
}

/** De quem é a vez, em palavras, e se é a de quem olha. `init` já vem projetada para o papel. */
function turnText(state, scene, init) {
  const entry = init.entries[init.turnIndex];
  const mine = state.viewerRole !== "gm" && Boolean(entry) && isViewerTurn(state, (scene.tokens || []).find((t) => t.tokenId === entry.tokenId));
  return { mine, text: mine ? "Sua vez!" : (entry ? `Vez de ${escapeHtml(entry.name)}` : "Vez do Mestre") };
}

/**
 * Linha da vez da primeira tela do celular, sempre no mesmo lugar: de quem é a vez e, só para o Mestre, "Passar a vez"
 * (ou "Rolar iniciativa", sem combate; é o mesmo botão, com `id`, para o foco ficar nele quando a ação troca). A jogadora vê a iniciativa projetada, sem o combatente oculto.
 * @param {object} state Estado da sessão.
 * @param {object} scene Cena ativa.
 * @param {boolean} isGm `true` na visão do Mestre.
 * @returns {string} HTML da linha.
 */
export function renderTurnLine(state, scene, isGm) {
  const init = isGm ? createInitiativeState(state.initiative) : playerInitiative(state, scene);
  const on = init.active && init.entries.length > 0;
  const { mine, text } = on ? turnText(state, scene, init) : { mine: false, text: "Sem combate" };
  const [action, label] = on ? ["next-turn", "Passar a vez"] : ["roll-initiative", "Rolar iniciativa"];
  const button = isGm ? `<button type="button" id="dungeon-turn-action" class="dungeon-btn dungeon-btn-secondary" data-dungeon="${action}" data-focus-zone="vez">${label}</button>` : "";
  const round = on ? ` <span class="sv-vez-rodada">Rodada ${init.round}</span>` : "";
  return `<div class="sv-vez sv-vez--linha${mine ? " is-minha-vez" : ""}" data-dungeon-zone="mesaVez"${mine ? ' data-minha-vez="true"' : ""}><p role="status" aria-live="polite"><strong>${text}</strong>${round}</p>${button}</div>`;
}

/**
 * Faixa "de quem é a vez" para o jogador, fora do mapa: lê a mesma iniciativa projetada do rastreador (sem o
 * combatente oculto do Mestre) e destaca quando a vez é de quem olha. Na vez de um combatente oculto, mostra "Vez do
 * Mestre". Sem combate, devolve vazio.
 * @param {object} state Estado da sessão (`initiative`, `sheet`, `vttKeypair`).
 * @param {object} scene Cena ativa.
 * @returns {string} HTML da faixa ou string vazia.
 */
export function renderTurnBanner(state, scene) {
  const init = playerInitiative(state, scene);
  if (!init.active || !init.entries.length) return "";
  const { mine, text } = turnText(state, scene, init);
  return `<p class="sv-vez${mine ? " is-minha-vez" : ""}" role="status" aria-live="polite" data-dungeon-zone="mesaVez"${mine ? ' data-minha-vez="true"' : ""}><strong>${text}</strong> <span class="sv-vez-rodada">Rodada ${init.round}</span></p>`;
}

/**
 * Renderiza o Rastreador de Iniciativa (ocultando combatentes secretos na visão jogador) e condições do token selecionado.
 * @param {object} state Estado da sessão.
 * @param {object} scene Cena ativa.
 * @param {boolean} isGm `true` quando a visão atual é do Mestre.
 * @returns {string} HTML do painel de iniciativa e condições.
 */
export function renderInitiativePanel(state, scene, isGm) {
  const init = isGm ? createInitiativeState(state.initiative) : playerInitiative(state, scene);
  const rows = renderInitiativeRows(init, scene, isGm);
  const gmControls = isGm
    ? `<div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="roll-initiative" data-focus-zone="rastreador">Rolar Iniciativa</button>
        <button type="button" class="dungeon-btn dungeon-btn-primary" data-dungeon="next-turn" data-focus-zone="rastreador">Próximo Turno →</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="reset-initiative">Limpar</button>
      </div>`
    : "";
  return `
    <section class="dungeon-panel sv-init-rail" aria-label="Rastreador de Iniciativa">
      <details class="sv-collapsible" data-dungeon-details="sv-initiative" data-sv-initiative${init.entries.length || (isGm && state.selectedTokenId) ? dockOpenAttr() : ""}>
        <summary class="dungeon-section-head">
          <div>
            <span class="dungeon-eyebrow">Combate · Rodada ${init.round}</span>
            <h2>Rastreador de Iniciativa</h2>
          </div>
          <span class="dungeon-code-tag">${init.entries.length} combatente(s)</span>
        </summary>
        ${gmControls}
        <ul class="dungeon-clean-list">${rows || "<li class=\"dungeon-muted\">Nenhuma iniciativa ativa. Clique em Rolar Iniciativa para iniciar o combate.</li>"}</ul>
        ${renderConditionControls(state, scene, isGm)}
      </details>
    </section>`;
}
