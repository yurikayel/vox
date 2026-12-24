/**
 * @file Texto de tela de um módulo do cliente, lido pela árvore sintática (espree): serve à varredura de jargão
 * `tests/ui-jargao-telas.test.js`. Junta as strings e os trechos de template literal, tira as tags HTML e guarda só o
 * que a pessoa lê: o texto entre as tags e os atributos `title`, `aria-label`, `placeholder` e `alt`. Fica de fora o que
 * não aparece na tela: comentários, caminhos de `import`/`export`, chaves de objeto, comparações e mensagens de log ou de erro
 * interno (`console.*`, `new Error`).
 */
import * as espree from "espree";
import { readFileSync } from "node:fs";

const LOG_OBJECTS = new Set(["console", "logger", "log"]);
const VISIBLE_ATTR = /\b(?:title|aria-label|placeholder|alt)="([^"]*)"/g;

/** Percorre a árvore: `visit(node, pai)`; devolve `false` para não descer nos filhos. */
function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== "string") return;
  if (visit(node, parent) === false) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "parent") continue;
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit, node));
    else if (value && typeof value === "object") walk(value, visit, node);
  }
}

/** `new Error(...)`/`new TypeError(...)`: quase sempre interno, mas alguns avisos mostram o `err.message`. */
function isError(node) {
  return node.type === "NewExpression" && node.callee.type === "Identifier" && /Error$/.test(node.callee.name);
}

/** `console.x(...)` ou `logger.x(...)`: texto que não vai para a tela. */
function isLog(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;
  return node.callee.object.type === "Identifier" && LOG_OBJECTS.has(node.callee.object.name);
}

/** A string é chave de objeto, propriedade `obj["x"]` ou lado de uma comparação: não é texto de tela. */
function isCodeOnly(node, parent) {
  if (!parent) return false;
  if (parent.source === node) return true;
  if (parent.type === "Property" && parent.key === node && !parent.computed) return true;
  if (parent.type === "MemberExpression" && parent.property === node) return true;
  if (parent.type === "SwitchCase" && parent.test === node) return true;
  return parent.type === "BinaryExpression" && /^[!=]==?$/.test(parent.operator);
}

/** Texto de uma string ou template literal (os `${…}` viram espaço). */
function rawText(node) {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : "";
  return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
}

/**
 * Tira as tags HTML e devolve o que a pessoa lê: texto entre tags e os atributos visíveis.
 * @param {string} html Trecho que pode ter HTML.
 * @returns {string}
 */
export function visibleFromHtml(html) {
  const attrs = [...html.matchAll(VISIBLE_ATTR)].map((m) => m[1]);
  const text = html.replace(/<[^>]*>/g, " ").replace(/[\w-]+="[^"]*"/g, " ");
  return [text, ...attrs].join("\n");
}

/**
 * Textos de tela de um arquivo JS do cliente, um por string ou template literal.
 * @param {string} file Caminho do arquivo.
 * @param {{errors?: boolean}} [options={}] `errors: true` inclui as mensagens de `new Error`, que os avisos podem repetir.
 * @returns {string[]}
 */
export function screenTexts(file, { errors = false } = {}) {
  const ast = espree.parse(readFileSync(file, "utf8"), { ecmaVersion: "latest", sourceType: "module" });
  const out = [];
  walk(ast, (node, parent) => {
    if (isLog(node) || (!errors && isError(node))) return false;
    if (node.type !== "Literal" && node.type !== "TemplateLiteral") return undefined;
    if (!isCodeOnly(node, parent)) out.push(visibleFromHtml(rawText(node)));
    return undefined;
  });
  return out.filter((t) => /\S/.test(t));
}
