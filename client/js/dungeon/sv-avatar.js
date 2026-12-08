/**
 * @file Avatar de iniciais da Mesa: círculo decorativo com as letras do nome, usado no roster de tokens e na iniciativa.
 * @module dungeon/sv-avatar
 */
import { escapeHtml } from "../shared/html.js";

/**
 * Iniciais (até 2 letras maiúsculas) do nome; vazio vira "?".
 * @param {string} name Nome do token ou combatente.
 * @returns {string} Iniciais.
 */
export function initialsOf(name) {
  const parts = String(name || "").split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "")).filter(Boolean);
  if (!parts.length) return "?";
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toLocaleUpperCase("pt-BR");
}

/**
 * Avatar decorativo (`aria-hidden`: o nome já está no texto vizinho).
 * @param {string} name Nome do token ou combatente.
 * @param {boolean} [gm=false] `true` para token da camada do Mestre (tom diferente).
 * @returns {string} HTML do avatar.
 */
export function renderAvatar(name, gm = false) {
  return `<span class="sv-avatar${gm ? " is-gm" : ""}" aria-hidden="true">${escapeHtml(initialsOf(name))}</span>`;
}
