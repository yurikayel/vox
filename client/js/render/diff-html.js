/**
 * @file Converte diff unificado em HTML escapado (posts, propostas, blocos ```diff```).
 *
 * Classifica cada linha localmente para não puxar `governance.js` (e a lógica de votação)
 * para o grafo estático de boot; linhas vazias viram string vazia.
 */
import { escapeHtml } from "./util.js";

/**
 * Classifica uma linha de diff unificado no mesmo contrato de `governance.parseUnifiedDiff`
 * (adição, remoção, hunk ou contexto) sem importar o módulo de governança no boot.
 * @param {string} raw Linha bruta do diff.
 * @returns {{cls: string, prefix: string, text: string}} Classe CSS, prefixo visual e texto sem marcador.
 */
function classifyDiffLine(raw) {
  if (raw.startsWith("+")) return { cls: "diff-line-add", prefix: "+", text: raw.slice(1) };
  if (raw.startsWith("-")) return { cls: "diff-line-del", prefix: "-", text: raw.slice(1) };
  if (raw.startsWith("@@")) return { cls: "diff-line-hunk", prefix: "", text: raw };
  return { cls: "diff-line-ctx", prefix: " ", text: raw.startsWith(" ") ? raw.slice(1) : raw };
}

/**
 * Renderiza texto de diff unificado como viewer com classes por tipo de linha.
 * @param {string} diffText Conteúdo no formato unified diff.
 * @returns {string} HTML do `.diff-viewer` ou `""` quando não há linhas.
 */
export function renderUnifiedDiffHtml(diffText) {
  if (!diffText) return "";
  const lineHtmls = String(diffText).split("\n").map((raw) => {
    const { cls, prefix, text } = classifyDiffLine(raw);
    const cleanText = text.startsWith(" ") ? text.slice(1) : text;
    const content = prefix ? `${prefix} ${cleanText}` : cleanText;
    return `<div class="diff-line ${cls}">${escapeHtml(content)}</div>`;
  }).join("");
  return `<div class="diff-viewer post-md-diff">${lineHtmls}</div>`;
}
