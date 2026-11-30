/**
 * @file Auditoria estática das chaves de armazenamento sem escopo de conta (F108-0), sem E/S: acha, no código do cliente, cada
 * acesso a `localStorage`/`sessionStorage`, cada `indexedDB.open` e cada caminho de relay por conta, e diz se a chave tem escopo
 * de conta (passa por `accountKey`/`activeAccountKey`), se é do aparelho (fica depois de "apagar chaves": `DEVICE_KEEP_KEYS` e
 * `DEVICE_KEEP_PREFIXES`) ou se não tem escopo nenhum. Só os acessos diretos entram na conta: leitores e gravadores
 * intermediários (funções que recebem a chave por parâmetro) ficam de fora, e a chave deles aparece onde é escrita como literal.
 * Usado por `scripts/account-keys-audit.mjs` e pelos testes.
 */

import * as espree from "espree";
import { DEVICE_KEEP_KEYS, DEVICE_KEEP_PREFIXES } from "../client/js/identity/local-wipe.js";

const STORAGE_METHODS = new Set(["getItem", "setItem", "removeItem"]);
const SCOPE_CALLS = new Set(["accountKey", "activeAccountKey"]);
const RELAY_PATH = /\/(inbox|memory\/vault)\//;

/**
 * Nome (texto) de uma expressão de objeto: `localStorage`, `globalThis.localStorage`, `window.localStorage`.
 * @param {object} node nó da árvore
 * @returns {string} nome ou ""
 */
function objectName(node) {
  if (node?.type === "Identifier") return node.name;
  if (node?.type === "MemberExpression" && !node.computed) return node.property.name || "";
  return "";
}

/**
 * Constantes de texto no nível do módulo (`const CHAVE = "vox-x"`), para resolver o nome da chave quando ela vem de uma.
 * @param {object} ast programa
 * @returns {Map<string,string>} nome → texto
 */
function topLevelStrings(ast) {
  const out = new Map();
  for (const stmt of ast.body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt;
    if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") continue;
    for (const d of decl.declarations) {
      if (d.id.type === "Identifier" && d.init?.type === "Literal" && typeof d.init.value === "string") out.set(d.id.name, d.init.value);
    }
  }
  return out;
}

/**
 * Texto de um pedaço estático de uma expressão de chave; o resto vira `*`.
 * @param {object} node expressão
 * @param {Map<string,string>} consts constantes do módulo
 * @returns {string}
 */
function staticText(node, consts) {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "Identifier") return consts.get(node.name) ?? `<${node.name}>`;
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? staticText(node.expressions[i], consts) : "")).join("");
  }
  if (node.type === "BinaryExpression" && node.operator === "+") return staticText(node.left, consts) + staticText(node.right, consts);
  return "*";
}

/**
 * Descreve a chave que um acesso usa e se ela tem escopo de conta.
 * @param {object} node argumento da chave
 * @param {Map<string,string>} consts constantes do módulo
 * @returns {{ key: string, scoped: boolean }}
 */
function describeKey(node, consts) {
  if (node.type === "CallExpression" && SCOPE_CALLS.has(objectName(node.callee))) {
    return { key: `${staticText(node.arguments[0] || node, consts)}:<conta>`, scoped: true };
  }
  return { key: staticText(node, consts), scoped: false };
}

/**
 * Classe da chave: com escopo de conta, do aparelho (fica depois do apagamento) ou sem escopo.
 * @param {string} key nome da chave
 * @param {boolean} scoped se passou por `accountKey`
 * @returns {"conta"|"aparelho"|"sem-escopo"}
 */
export function classifyKey(key, scoped) {
  if (scoped) return "conta";
  const device = DEVICE_KEEP_KEYS.includes(key) || DEVICE_KEEP_PREFIXES.some((p) => key.startsWith(p));
  return device ? "aparelho" : "sem-escopo";
}

/**
 * Acesso do tipo `localStorage.getItem(chave)` / `indexedDB.open(nome)` num nó de chamada, se for um.
 * @param {object} node nó da árvore
 * @returns {{ kind: string, arg: object }|null}
 */
function accessOf(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || !node.arguments[0]) return null;
  const method = node.callee.property.name;
  const owner = objectName(node.callee.object);
  if (STORAGE_METHODS.has(method) && (owner === "localStorage" || owner === "sessionStorage")) return { kind: owner, arg: node.arguments[0] };
  if (method === "open" && owner === "indexedDB") return { kind: "indexedDB", arg: node.arguments[0] };
  return null;
}

/**
 * Percorre a árvore chamando `visit` em cada nó.
 * @param {object} node nó
 * @param {(n: object) => void} visit visitante
 */
function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const key of Object.keys(node)) {
    const child = node[key];
    if (Array.isArray(child)) child.forEach((c) => walk(c, visit));
    else if (child && typeof child === "object") walk(child, visit);
  }
}

/**
 * Acha os acessos a chaves de armazenamento e os caminhos de relay por conta de um módulo.
 * @param {string} rel caminho relativo a `client/js`
 * @param {string} code código-fonte
 * @returns {Array<{ file: string, kind: string, key: string, scoped: boolean, class: string }>}
 */
export function scanSource(rel, code) {
  const ast = espree.parse(code, { ecmaVersion: "latest", sourceType: "module" });
  const consts = topLevelStrings(ast);
  const found = [];
  walk(ast, (n) => {
    const access = accessOf(n);
    if (access) {
      const { key, scoped } = describeKey(access.arg, consts);
      found.push({ file: rel, kind: access.kind, key, scoped, class: classifyKey(key, scoped) });
    } else if ((n.type === "Literal" && typeof n.value === "string") || n.type === "TemplateLiteral") {
      const text = staticText(n, consts);
      if (RELAY_PATH.test(text)) found.push({ file: rel, kind: "relay", key: text, scoped: false, class: "sem-escopo" });
    }
  });
  return found;
}

/**
 * Identificador estável de um achado, para o baseline: arquivo, tipo e chave.
 * @param {{ file: string, kind: string, key: string }} f achado
 * @returns {string}
 */
export function findingId(f) {
  return `${f.file}|${f.kind}|${f.key}`;
}

/**
 * Achados sem escopo de conta, sem repetição, ordenados.
 * @param {Array<{ file: string, kind: string, key: string, class: string }>} findings achados de vários módulos
 * @returns {string[]} identificadores
 */
export function unscopedIds(findings) {
  return [...new Set(findings.filter((f) => f.class === "sem-escopo").map(findingId))].sort();
}

/**
 * Compara o que existe hoje sem escopo com o baseline: "não piora" (só o que é novo reprova; o que sumiu passa).
 * @param {string[]} current identificadores de hoje
 * @param {string[]} baseline identificadores aceitos
 * @returns {{ added: string[], removed: string[] }} `added` reprova; `removed` só avisa que o baseline pode descer
 */
export function compareToBaseline(current, baseline) {
  const known = new Set(baseline);
  const now = new Set(current);
  return { added: current.filter((id) => !known.has(id)), removed: baseline.filter((id) => !now.has(id)) };
}
