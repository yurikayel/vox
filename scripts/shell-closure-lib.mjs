/**
 * @file Fechamento offline do shell (F95): o que o Service Worker precisa ter no precache para o app abrir sem rede.
 * Lê o `client/index.html` (scripts e folhas de estilo) e segue os imports ESTÁTICOS a partir deles, mais o fechamento
 * estático das telas essenciais carregadas por `import()` (`OFFLINE_LAZY_ROOTS`). Qualquer módulo estático fora do
 * `SHELL_ASSETS` aborta a avaliação de `app.js` inteira offline e deixa o `#app-root` vazio. Serve ao teste
 * `tests/shell-offline-closure.test.js` e ao gerador `scripts/sync-shell-assets.mjs`.
 * @module scripts/shell-closure-lib
 */

import fs from "node:fs";
import path from "node:path";
import * as espree from "espree";

/**
 * Telas carregadas por `import()` que têm de abrir offline já na 1ª vez, com o fechamento estático de cada uma. Vazio
 * por ora: a regra PM-01 (`tests/depurple-paper.test.js`) manda as telas de ajuda e Voxpédia ficarem FORA do precache, e
 * trocar isso é decisão do mantenedor (candidatas da análise Q1: status, voxpedia, ajuda/teste, frase, backup,
 * guardiões e voltar). O mecanismo já funciona: basta listar as telas aqui e ajustar a regra PM-01.
 */
export const OFFLINE_LAZY_ROOTS = Object.freeze([]);

/**
 * Caminho `./…` de um arquivo dentro de `client/`.
 * @param {string} root Pasta `client/` (absoluta).
 * @param {string} abs Caminho absoluto.
 * @returns {string}
 */
export function toRel(root, abs) {
  return "./" + path.relative(root, abs).split(path.sep).join("/");
}

/**
 * Lê uma lista (`SHELL_ASSETS` ou `UNPLUGGED_MODULES`) do texto do `sw.js`.
 * @param {string} swSource Texto de `client/sw.js`.
 * @param {string} name Nome da constante.
 * @returns {string[]} Entradas na ordem em que aparecem, sem aspas.
 */
export function readSwList(swSource, name) {
  const m = swSource.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
  if (!m) throw new Error(`${name} precisa existir no sw.js`);
  return [...m[1].matchAll(/^\s*["']([^"']+)["']\s*,?\s*$/gm)].map((x) => x[1]);
}

/**
 * Arquivos que o `index.html` pede direto: scripts, folhas de estilo, manifesto e ícones locais.
 * @param {string} root Pasta `client/`.
 * @returns {string[]} Caminhos `./…`.
 */
export function indexHtmlAssets(root) {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const refs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  for (const tag of html.matchAll(/<link\b[^>]*>/g)) {
    const rel = /\srel="([^"]+)"/.exec(tag[0])?.[1] ?? "";
    const href = /\shref="([^"]+)"/.exec(tag[0])?.[1];
    if (href && /(^|\s)(stylesheet|manifest|icon|apple-touch-icon)(\s|$)/.test(rel)) refs.push(href);
  }
  return [...new Set(refs.filter((r) => !/^(https?:)?\/\//.test(r)).map((r) => toRel(root, path.resolve(root, r))))];
}

/**
 * Especificadores locais dos imports ESTÁTICOS de um módulo (`import … from`, `export … from`, `import "x"`).
 * @param {string} source Código do módulo.
 * @returns {string[]} Especificadores que começam com `.`.
 */
export function staticImports(source) {
  const ast = espree.parse(source, { ecmaVersion: "latest", sourceType: "module" });
  const specs = [];
  for (const node of ast.body) {
    const spec = node.source?.value;
    if ((node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") && typeof spec === "string" && spec.startsWith(".")) specs.push(spec);
  }
  return specs;
}

/**
 * Fecha, por imports estáticos, o conjunto de módulos a partir das raízes dadas.
 * @param {string} root Pasta `client/`.
 * @param {string[]} roots Raízes (`./…`).
 * @returns {Set<string>} Módulos alcançados, com as raízes.
 */
export function staticClosure(root, roots) {
  const seen = new Set();
  const stack = roots.map((r) => path.resolve(root, r));
  while (stack.length) {
    const file = stack.pop();
    const rel = toRel(root, file);
    if (seen.has(rel) || !file.endsWith(".js") || !fs.existsSync(file)) continue;
    seen.add(rel);
    for (const spec of staticImports(fs.readFileSync(file, "utf8"))) stack.push(path.resolve(path.dirname(file), spec));
  }
  return seen;
}

/**
 * Tudo o que o boot offline exige: o que o `index.html` pede (inclusive o `app.js`), o fechamento estático dos scripts dele e das telas essenciais.
 * @param {string} root Pasta `client/`.
 * @param {{ lazyRoots?: readonly string[] }} [opts] Telas essenciais (padrão: `OFFLINE_LAZY_ROOTS`).
 * @returns {{ required: string[], html: string[], modules: string[] }} `required` em ordem alfabética.
 */
export function requiredAssets(root, { lazyRoots = OFFLINE_LAZY_ROOTS } = {}) {
  const html = indexHtmlAssets(root);
  const moduleRoots = [...new Set([...html.filter((a) => a.endsWith(".js")), ...lazyRoots])];
  const modules = [...staticClosure(root, moduleRoots)].sort();
  const required = [...new Set(["./", "./index.html", ...html, ...modules])].sort();
  return { required, html, modules };
}

/**
 * Diz se o ambiente pede o fechamento como erro: branch de corte, PR para `main` ou a variável de controle.
 * @param {{ env?: Record<string, string|undefined>, branch?: string }} [ctx] Ambiente e nome da branch.
 * @returns {boolean}
 */
export function isStrictClosure({ env = process.env, branch = "" } = {}) {
  if (env.VOX_STRICT_OFFLINE_CLOSURE === "1") return true;
  if (env.GITHUB_BASE_REF === "main" || env.GITHUB_REF_NAME === "main") return true;
  const ref = env.GITHUB_HEAD_REF || env.HEAD_REF || env.GITHUB_REF_NAME || branch;
  return /^(?:release\/|chore\/release-)/.test(String(ref || "").trim());
}
