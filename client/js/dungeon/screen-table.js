/**
 * @file Tela 2 do AI Social Dungeon: A Mesa de Jogo (#/dungeon/mesa/:id).
 * Mapa 2D como herói (Z2), ferramentas táticas seguras p/ jogador e GM, editor de token, iniciativa e drawer Z3.
 */
import { escapeHtml } from "../shared/html.js";
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { resolveSessionMode, SESSION_MODES } from "./dungeon-ui-contract.js";
import { dungeonIcon, renderCavernArchSvg } from "./rpg-illustrations.js";
import { renderMapHud } from "./screen-map-hud.js";
import { renderTableGaveta, renderTalkBar, renderZ3SessionBlock } from "./screen-table-layout.js";
import { renderCheckRequestForm } from "./check-request-ui.js";
import { renderAddDoorForm, renderCompactWorldClock, renderSelectedTokenEditor } from "./screen-table-panels.js";
import { isNarrowTable, renderInitiativePanel, renderTacticalToolbar, renderTurnBanner, renderTurnLine } from "./screen-table-tactics.js";
import { buildCoinsView, buildVitalsView } from "./sheet-view-model.js";
import { createDefaultScene } from "./vtt-scene-schema.js";
import { isDioramaFlagEnabled, renderDioramaModePill } from "./diorama-lens.js";
import { renderAvatar } from "./sv-avatar.js";
import { linkedSheet, tokenConditions } from "./token-ficha.js";
import { renderTokenTray } from "./screen-token-tray.js";
import { formatFairplayBadge } from "./vtt-fairplay-roll.js";
import { projectInitiativeForPlayer } from "./vtt-tactics-reducer.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";
import { viewerIsMinor } from "./mesa-e1-menor.js";
import { renderSafetyBar, renderSafetyGmPanel } from "./screen-table-safety.js";

const TABLE_SCENE_TITLES = {
  "floresta-de-vidro": "Assembleia na Floresta de Vidro",
};

function renderUnlockedVaultBanner(vaultSecret) {
  if (!vaultSecret?.unlocked) return "";
  return `
    <section class="dungeon-unlocked-banner" role="status">
      <strong>${escapeHtml(vaultSecret.title)} · Aberto com ${vaultSecret.sharesSubmitted} de ${vaultSecret.totalPeers} partes:</strong>
      <p>${escapeHtml(vaultSecret.revealedText)}</p>
    </section>`;
}

function renderStatusChip(state, scene) {
  const tok = (scene?.tokens || []).find((t) => t.sheetId && t.sheetId === state.sheet?.character_id);
  const firstCond = tok ? tokenConditions(tok, state.sheet)[0] : null;
  if (firstCond?.label) return `<span class="dungeon-chip">${escapeHtml(firstCond.label)}</span>`;
  const lastRoll = state.campaignDoc?.rolls?.[state.campaignDoc.rolls.length - 1];
  const fairplay = formatFairplayBadge(lastRoll);
  if (fairplay.label) return `<span class="dungeon-chip" title="${escapeHtml(fairplay.title)}">${escapeHtml(fairplay.label)}</span>`;
  return state.joinMode === "p2p_player" ? `<span class="dungeon-chip">Conectado à mesa</span>` : `<span class="dungeon-chip">Pronto</span>`;
}

function renderPlayerStatusStrip(state, pools, scene) {
  const vitals = buildVitalsView(state.sheet, pools);
  const coins = buildCoinsView(pools);
  const charHref = state.campaignDoc ? `#/dungeon/ficha/${encodeURIComponent(state.sheet.char_id)}` : "#/dungeon/ficha";
  return `
    <section class="dungeon-status-strip" aria-label="Resumo do personagem na mesa">
      <div class="dungeon-player-id">
        <span class="dungeon-badge-shield">${dungeonIcon("shield", 18)}</span>
        <div>
          <strong>${escapeHtml(state.sheet.name)}</strong>
          <span class="dungeon-muted">${escapeHtml(state.sheet.role_title || "Aventureiro")}</span>
        </div>
      </div>
      <div class="dungeon-vital-meters">
        <div class="dungeon-hp-wrap">
          <div class="dungeon-hp-label"><span>Vida</span><strong>${vitals.text}</strong></div>
          <div class="dungeon-bar"><div class="dungeon-bar-fill" style="width:${vitals.pct}%"></div></div>
        </div>
        <span class="dungeon-coin-pill">${coins.text}</span>
        ${renderStatusChip(state, scene)}
        <a class="dungeon-btn dungeon-btn-ghost" href="${charHref}">Abrir Ficha →</a>
      </div>
    </section>`;
}

function renderTokenRosterRow(tok, isGm, selectedId) {
  const sel = tok.tokenId === selectedId;
  const selCls = sel ? " is-selected" : "";
  const layerTag = tok.layer === "gm" ? " [GM]" : "";
  const tokName = escapeHtml(tok.name);
  const layerLabel = tok.layer === "gm" ? "Revelar" : "Ocultar GM";
  const gmBtns = isGm
    ? `<details class="sv-token-menu" data-dungeon-details="sv-token-menu-${escapeHtml(tok.tokenId)}"><summary class="dungeon-chip-btn" aria-label="Ações de ${tokName}">Ações</summary><div class="sv-token-menu-list" role="group" aria-label="Ações de ${tokName}"><button type="button" class="dungeon-chip-btn" data-dungeon="toggle-token-layer" data-token-id="${escapeHtml(tok.tokenId)}" aria-label="${layerLabel} ${tokName}">${layerLabel}</button><button type="button" class="dungeon-chip-btn sv-danger" data-dungeon="remove-token" data-token-id="${escapeHtml(tok.tokenId)}" aria-label="Remover ${tokName}">Remover</button></div></details>`
    : "";
  return `<li><button type="button" class="dungeon-chip-btn${selCls}" data-dungeon="select-token" data-token-id="${escapeHtml(tok.tokenId)}" aria-pressed="${sel}">${renderAvatar(tok.name, tok.layer === "gm")}<span class="sv-token-name">${escapeHtml(tok.name)}${layerTag}</span> <span class="sv-coord">(${tok.x},${tok.y})</span></button>${gmBtns}</li>`;
}

function renderRoleToggleOrBadge(state, isGm) {
  if (state.joinMode === "p2p_player") {
    return `<span class="dungeon-code-tag">Visão: Jogador (convidado)</span>`;
  }
  const roleLabel = isGm ? "Visão: Mestre" : "Visão: Jogador";
  return `<button type="button" class="dungeon-chip-btn${isGm ? " is-selected" : ""}" data-dungeon="toggle-viewer-role" aria-label="${roleLabel}. Ative para trocar para ${isGm ? "Jogador" : "Mestre"}">${roleLabel}</button>`;
}

function renderDioramaLensStrip(state) {
  if (!state?.dioramaEnabled && !isDioramaFlagEnabled()) return "";
  return renderDioramaModePill(state?.dioramaMode || "2d");
}

const ZOOM_OUT = `<button type="button" class="dungeon-chip-btn" data-dungeon="canvas-zoom-out" aria-label="Diminuir zoom">−</button>`;
const ZOOM_IN = `<button type="button" class="dungeon-chip-btn" data-dungeon="canvas-zoom-in" aria-label="Aumentar zoom">+</button>`;

/** Coluna ao lado do mapa no celular: Ferramentas, Ajustar e zoom, fora do mapa para não cobrir peça. */
function renderMapRail(toolbarHtml) {
  return `<div class="sv-trilho-mapa">${toolbarHtml}
        <button type="button" class="dungeon-chip-btn" data-dungeon="canvas-fit" aria-label="Ajustar: enquadrar mapa inteiro">${dungeonIcon("fit", 20)}</button>
        ${ZOOM_IN}
        ${ZOOM_OUT}</div>`;
}

function renderMapControlsBar(scene, state, narrow) {
  const floor = activeFloorOf(scene);
  const isGm = state.viewerRole === "gm";
  const gridLabel = floor?.grid?.type === "hex" ? "Hex" : "Quadrada";
  const zoomPct = Math.round((state.camera?.zoom || 1) * 100);
  const gridBtn = isGm
    ? `<button type="button" class="dungeon-chip-btn" data-dungeon="toggle-grid-type" aria-pressed="${floor?.grid?.type === "hex"}">Grade: ${gridLabel}</button>`
    : "";
  return `
    <div class="dungeon-section-head sv-map-head">
      <div>
        <h2 title="Arraste tokens; Ctrl+roda ou pinça para zoom">${escapeHtml(scene.name)} (${gridLabel} · <span data-dungeon-zoom-label>${zoomPct}%</span>)</h2>
      </div>
      <div class="dungeon-chips-row">
        ${renderDioramaLensStrip(state)}
        ${narrow ? "" : `${ZOOM_OUT}
        <button type="button" class="dungeon-chip-btn" data-dungeon="canvas-fit" aria-label="Enquadrar mapa inteiro">Ajustar</button>`}
        <button type="button" class="dungeon-chip-btn" data-dungeon="canvas-reset">100%</button>
        ${narrow ? "" : ZOOM_IN}
        ${gridBtn}
        ${renderRoleToggleOrBadge(state, isGm)}
      </div>
    </div>`;
}

function renderMapFormsRow(isGm, state) {
  if (!isGm) return "";
  const layerSelect = `<label class="sr-only" for="dungeon-token-layer">Camada do token</label><select id="dungeon-token-layer" class="dungeon-input"><option value="player">Camada Jogadores</option><option value="gm">Camada Mestre (oculto)</option></select>`;
  return `
    <div class="dungeon-two-col">
      <form class="dungeon-action-form" data-dungeon="add-token-form">
        <div class="dungeon-input-row">
          <label class="sr-only" for="dungeon-token-name">Nome do token</label>
          <input id="dungeon-token-name" class="dungeon-input" type="text" maxlength="48" placeholder="Novo token (ex.: Goblin Arqueiro)" autocomplete="off" />
          ${layerSelect}
          <button type="submit" class="dungeon-btn dungeon-btn-secondary">Adicionar Token</button>
        </div>
      </form>
      <div class="dungeon-action-form">
        <span class="dungeon-eyebrow">Mapa de fundo (SHA-256)</span>
        <label for="dungeon-map-upload" class="dungeon-btn dungeon-btn-ghost dungeon-file-trigger">Carregar imagem do mapa</label>
        <input id="dungeon-map-upload" class="sr-only" type="file" accept="image/*" data-dungeon="upload-map" />
      </div>
    </div>
    ${renderAddDoorForm(isGm)}
    ${renderCheckRequestForm(state, isGm)}`;
}

function shouldShowInitiative(state, scene, isGm) {
  if (isGm) return true;
  const projected = projectInitiativeForPlayer(createInitiativeState(state.initiative), { [scene.sceneId]: scene });
  return projected.entries.length > 0;
}

const activeFloorOf = (scene) => scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];

const tokensInView = (state, scene) => (scene.tokens || []).filter((t) => t.floorZ === activeFloorOf(scene).z && (state.viewerRole === "gm" || t.layer === "player"));

function renderEmptyMap(state, scene) {
  if (tokensInView(state, scene).length) return "";
  const hint = state.viewerRole === "gm" ? "Use Adicionar Token abaixo do mapa." : "O Mestre ainda não colocou ninguém aqui.";
  return `<p class="dungeon-map-empty" role="status">Nenhum token neste andar. ${hint}</p>`;
}

/**
 * Palco do mapa. Em tela larga as ferramentas e o trilho de iniciativa (`initHtml`) flutuam sobre ele; no celular
 * (`rail`) as ferramentas vão para a coluna ao lado, e o aviso de mapa vazio, para cima do mapa.
 */
function renderMapStage(state, scene, initHtml, rail = false) {
  const place = rail ? renderMapRail : String;
  return `
      <div class="sv-stage" data-sv-stage>
        <canvas id="dungeon-vtt-canvas" class="dungeon-vtt-canvas" width="768" height="480" tabindex="0" aria-label="Tabuleiro 2D da cena" aria-describedby="sv-map-hint"></canvas>
        ${place(renderTacticalToolbar(state, scene, activeFloorOf(scene), state.viewerRole === "gm"))}
        ${initHtml}
      </div>`;
}

/**
 * Primeira tela do celular: vez, mapa, última fala, campo de fala e Rolar, na ordem do Tab. O mapa ocupa o que sobra da
 * altura (`sv-mesa-cartas.css`); o resto da Mesa segue abaixo.
 */
function renderFirstScreen(state, scene, title, noticeBanner) {
  return `
    <section class="dungeon-map-hero sv-primeira" aria-label="Mesa: vez, mapa e fala" data-dungeon-zone="mapHero" data-sv-primeira>
      <h1 class="sr-only">${escapeHtml(title)}</h1>
      ${renderTurnLine(state, scene, state.viewerRole === "gm")}
      ${noticeBanner}
      ${renderMapStage(state, scene, renderEmptyMap(state, scene), true)}
      ${renderTalkBar(state)}
    </section><!-- data-sv-primeira-fim -->`;
}

function renderInteractiveMapSection(state, scene, narrow) {
  const isGm = state.viewerRole === "gm";
  const rosterHtml = tokensInView(state, scene).map((t) => renderTokenRosterRow(t, isGm, state.selectedTokenId)).join("");
  const notice = isGm && state.mapNotice ? `<p class="dungeon-inline-status" role="status">${escapeHtml(state.mapNotice)}</p>` : "";
  const initHtml = shouldShowInitiative(state, scene, isGm) ? renderInitiativePanel(state, scene, isGm) : "";
  return `
    <section class="dungeon-panel${narrow ? "" : " dungeon-map-hero"}" ${narrow ? 'aria-label="Controles do mapa"' : 'aria-label="Mapa tático 2D" data-dungeon-zone="mapHero"'}>
      ${renderMapControlsBar(scene, state, narrow)}
      ${isGm || narrow ? "" : renderTurnBanner(state, scene)}
      ${narrow ? "" : renderEmptyMap(state, scene)}
      ${narrow ? initHtml : renderMapStage(state, scene, initHtml)}
      <p id="sv-map-hint" class="sv-map-hint">Arraste tokens para mover · Ctrl+roda ou pinça para zoom</p>
      ${renderMapHud(state, scene)}
      ${notice}
      ${renderTableGaveta(state)}
      <ul class="dungeon-clean-list dungeon-token-roster">${rosterHtml}</ul>
      ${renderSelectedTokenEditor(scene, state.selectedTokenId, isGm, (t) => linkedSheet(state, t))}
      ${renderTokenTray(state, scene)}
      ${renderMapFormsRow(isGm, state)}
    </section>`;
}

function resolveCoords(state, scene) {
  const tok = (scene.tokens || []).find((t) => t.sheetId && t.sheetId === state.sheet?.character_id);
  return tok ? { x: tok.x, y: tok.y } : state.playerPos;
}

function renderSceneVignette(sceneTitle, pos, narrow) {
  const tag = narrow ? "p" : "h1"; // no celular o título principal já abre a primeira tela
  return `
    <section class="dungeon-scene-vignette dungeon-scene-vignette--compact">
      ${renderCavernArchSvg()}
      <div class="dungeon-scene-caption">
        <span class="dungeon-eyebrow">Local Atual · Posição [${pos.x}, ${pos.y}]</span>
        <${tag}>${escapeHtml(sceneTitle)}</${tag}>
      </div>
    </section>`;
}

function renderDiceAuditBlock() {
  return `
    <details class="dungeon-audit" data-dungeon-details="dice-audit">
      <summary>Como o dado funciona</summary>
      <div class="dungeon-audit-body">
        <p>Aqui o d20 é sorteado só neste aparelho (<code>crypto.getRandomValues</code>, sem viés de módulo).</p>
        <p>Numa mesa com outros aparelhos, a rolagem justa entre jogadores (Commit-Reveal²) já está escrita e testada em <code>rpg-crypto-table.js</code>, mas ainda não é usada nesta demonstração.</p>
      </div>
    </details>`;
}

/**
 * Renderiza a Tela 2 (A Mesa de Jogo) focada em mapa 2D herói, ferramentas táticas, crônica e rolagem justa.
 *
 * @param {object} state Estado atual da sessão AI Social Dungeon.
 * @returns {string} HTML interno para a moldura `.dungeon-sanctum`.
 */
export function renderTableScreen(state) {
  const scene = state.scene?.floors?.length ? state.scene : createDefaultScene(state.localActor || "local");
  const projected = projectCharacterPools(state.sheet.pools_base, state.sheet.delta_ledger);
  const sceneTitle = state.campaignId
    ? state.tableName || scene.name
    : TABLE_SCENE_TITLES[state.tableId] || scene.name || "Cripta das Águas Sussurrantes";
  const playerLayout = resolveSessionMode("mesa", state.viewerRole || "player") === SESSION_MODES.PLAYER_SESSION;
  const isGm = state.viewerRole === "gm";
  const noticeBanner = state.campaignNotice
    ? `<p class="dungeon-inline-status dungeon-table-notice">${escapeHtml(state.campaignNotice)}</p>`
    : "";
  const narrow = isNarrowTable();
  const clockHtml = state.campaignId || isGm ? renderCompactWorldClock(state, isGm) : "";
  return `
    ${narrow ? renderFirstScreen(state, scene, sceneTitle, noticeBanner) : noticeBanner}
    ${renderPlayerStatusStrip(state, projected.pools, scene)}
    ${renderSceneVignette(sceneTitle, resolveCoords(state, scene), narrow)}
    ${renderUnlockedVaultBanner(state.vaultSecret)}
    ${renderInteractiveMapSection(state, scene, narrow)}
    ${clockHtml}
    ${renderSafetyBar(state, { adolescente: viewerIsMinor() })}
    ${renderSafetyGmPanel(state)}
    ${renderZ3SessionBlock(state, playerLayout, { diceNearMap: true, withoutForm: narrow })}
    ${renderDiceAuditBlock()}`
}
