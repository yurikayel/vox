/**
 * @file Bandeja de tokens do Mestre (SUB-26): lista das fichas da mesa e "Token simples", cada um com "Adicionar ao
 * mapa"; a ficha de quem joga cuja peça ainda não é dessa pessoa oferece "Dar a quem joga". Bottom sheet no celular e gaveta à esquerda no desktop (CSS em `dungeon-layout.css`). Só o Mestre vê.
 * Só renderização: o clique é tratado por `tray-add` em `token-tray-actions.js`.
 * @module dungeon/screen-token-tray
 */
import { escapeHtml } from "../shared/html.js";
import { listPartySheets, pieceToGive } from "./party-view-model.js";

function sheetName(sheet) {
  return String(sheet.attributes_lww?.name || sheet.name || "Ficha").slice(0, 48) || "Ficha";
}

function trayAddButton(id, label, text, tokenId = "") {
  return `<button type="button" class="dungeon-chip-btn" data-dungeon="tray-add" data-tray-kind="sheet" data-sheet-id="${id}"${tokenId ? ` data-token-id="${escapeHtml(tokenId)}"` : ""} aria-label="${label}">${text}</button>`;
}

/** Botão de dar a peça a quem joga. O nome da peça aparece quando não é o da ficha, para o Mestre ver o que está dando. */
function giveButton(id, piece, sheetLabel) {
  const pieceName = escapeHtml(String(piece.name || "Token"));
  return trayAddButton(id, `Dar a peça ${pieceName} a quem joga com ${pieceName === sheetLabel ? "ela" : sheetLabel}`, pieceName === sheetLabel ? "Dar a quem joga" : `Dar ${pieceName} a quem joga`, piece.tokenId);
}

function renderSheetRow(sheet, onMap, toGive) {
  const id = escapeHtml(sheet.character_id);
  const name = escapeHtml(sheetName(sheet));
  const button = onMap.has(sheet.character_id)
    ? toGive ? giveButton(id, toGive, name) : `<button type="button" class="dungeon-chip-btn" disabled aria-label="No mapa: ${name}">No mapa</button>`
    : trayAddButton(id, `Adicionar ao mapa: ${name}`, "Adicionar ao mapa");
  return `<li class="dungeon-token-tray-row"><span>${name}</span>${button}</li>`;
}

function renderSimpleRow() {
  return `<li class="dungeon-token-tray-row dungeon-token-tray-simple">
      <label for="dungeon-tray-name">Token simples</label>
      <input id="dungeon-tray-name" class="dungeon-input" type="text" maxlength="48" placeholder="Nome (ex.: Goblin)" autocomplete="off" />
      <label class="dungeon-token-tray-check"><input id="dungeon-tray-hidden" type="checkbox" /> Oculto até revelar</label>
      <button type="button" class="dungeon-chip-btn" data-dungeon="tray-add" data-tray-kind="simple" aria-label="Adicionar ao mapa: token simples">Adicionar ao mapa</button>
    </li>`;
}

/**
 * Bandeja de tokens da Mesa. Vazia para quem não é o Mestre.
 * @param {{viewerRole?: string, campaignDoc?: object|null, sheet?: object}} state Estado da sessão (fichas da campanha aberta).
 * @param {{tokens?: object[]}} scene Cena ativa.
 * @returns {string} HTML da bandeja, ou texto vazio para o jogador.
 */
export function renderTokenTray(state, scene) {
  if (state.viewerRole !== "gm") return "";
  const onMap = new Set((scene.tokens || []).map((t) => t.sheetId).filter(Boolean));
  const sheets = listPartySheets(state).filter((s) => s.character_id);
  const rows = sheets.map((s) => renderSheetRow(s, onMap, pieceToGive(state, scene, s.character_id))).join("");
  return `
    <details class="dungeon-token-tray" data-dungeon-details="token-tray" data-token-tray>
      <summary>Tokens</summary>
      <ul class="dungeon-clean-list" aria-label="Bandeja de tokens (só o Mestre)">${rows}${renderSimpleRow()}</ul>
    </details>`;
}
