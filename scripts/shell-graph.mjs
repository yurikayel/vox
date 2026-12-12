/**
 * @file Grafo estático de módulos a partir de `js/app.js` (PM-01): quanto de JavaScript o boot carrega de fato.
 *
 * O gate de orçamento do shell mede o precache (tudo o que fica offline) e os assets do `index.html`, mas não o grafo de
 * `import` estático: um módulo trocado por `import()` continua no precache e no `SHELL_ASSETS`, e só sai do boot. Esta
 * medida mostra esse corte. Segue as importações estáticas e as reexportações (`import()` não conta) e soma bytes brutos e
 * comprimidos de cada módulo, como o resto do gate.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { importSpecifiers, resolveSpecifier } from "./layers-lib.mjs";

/** Módulo de entrada do boot, relativo a `client/`. */
export const GRAPH_ENTRY = "js/app.js";

/** Teto de passos do percurso: o grafo real faz cerca de 1.400 passos (372 módulos); passar de 5.000 é laço (módulo visitado de novo e de novo). */
export const MAX_GRAPH_STEPS = 5_000;

/**
 * Módulos que um arquivo importa de forma estática e que existem em disco (import de arquivo ausente é ignorado: o gate de
 * precache já reprova arquivo faltando). Resolve contra `client/`, então `js/aviso.js` que importa `../aviso/aviso-link.js`
 * chega a `aviso/aviso-link.js`; só o que sai de `client/` fica de fora.
 * @param {string} clientDir Pasta `client`.
 * @param {string} rel Módulo, relativo a `clientDir`.
 * @param {string} code Código-fonte do módulo.
 * @returns {string[]} Módulos importados, relativos a `clientDir`.
 */
function staticDeps(clientDir, rel, code) {
  return importSpecifiers(code, { dynamic: false })
    .map((spec) => resolveSpecifier(rel, spec))
    .filter((dep) => dep && fs.existsSync(path.join(clientDir, dep)));
}

/**
 * Percorre o grafo estático em largura a partir das entradas e chama `visit` uma vez por módulo alcançado, com a profundidade
 * (entradas = 0; é a menor distância de import estático, ou seja, a "onda" de requisições em que o navegador o descobre).
 * @param {string} clientDir Pasta `client`.
 * @param {string[]} entries Módulos de entrada, relativos a `clientDir`.
 * @param {(rel: string, code: string, depth: number) => void} visit Chamada em cada módulo, com o caminho, o código e a profundidade.
 * @returns {void}
 * @throws {Error} Quando o percurso passa de `MAX_GRAPH_STEPS` passos.
 */
function walkStaticGraph(clientDir, entries, visit) {
  const seen = new Set();
  let level = entries.map((rel) => ({ rel, depth: 0 }));
  let steps = 0;
  while (level.length) {
    const next = [];
    for (const { rel, depth } of level) {
      if (++steps > MAX_GRAPH_STEPS) throw new Error(`Grafo estático: mais de ${MAX_GRAPH_STEPS} passos a partir de ${entries.join(", ")}; o percurso não termina (módulo visitado de novo e de novo).`);
      if (seen.has(rel) || !fs.existsSync(path.join(clientDir, rel))) continue;
      seen.add(rel);
      const code = fs.readFileSync(path.join(clientDir, rel), "utf8");
      visit(rel, code, depth);
      next.push(...staticDeps(clientDir, rel, code).map((dep) => ({ rel: dep, depth: depth + 1 })));
    }
    level = next;
  }
}

/**
 * Módulos alcançados por import estático a partir das entradas (as próprias entradas incluídas).
 * @param {string} clientDir Pasta `client`.
 * @param {string[]} [entries] Módulos de entrada, relativos a `clientDir`.
 * @returns {Set<string>} Módulos relativos a `clientDir` (ex.: `js/app.js`, `aviso/aviso-link.js`).
 */
export function staticModules(clientDir, entries = [GRAPH_ENTRY]) {
  const modules = new Set();
  walkStaticGraph(clientDir, entries, (rel) => modules.add(rel));
  return modules;
}

/**
 * Mede o grafo estático de módulos a partir de um módulo de entrada.
 * @param {string} clientDir Pasta `client`.
 * @param {string} [entry] Módulo de entrada, relativo a `clientDir`.
 * @returns {{ entry: string, moduleCount: number, modules: string[], rawBytes: number, gzipBytes: number, maxDepth: number, deepest: string[] }}
 *   Módulos alcançados (caminhos relativos a `clientDir`, em ordem alfabética), seus bytes, a profundidade máxima da cascata de
 *   `import` estático (a entrada tem profundidade 0) e os módulos que a atingem.
 * @throws {Error} Quando o percurso passa de `MAX_GRAPH_STEPS` passos.
 */
export function measureStaticGraph(clientDir, entry = GRAPH_ENTRY) {
  const modules = [];
  let rawBytes = 0;
  let gzipBytes = 0;
  let maxDepth = 0;
  let deepest = [];
  walkStaticGraph(clientDir, [entry], (rel, code, depth) => {
    modules.push(rel);
    rawBytes += Buffer.byteLength(code);
    gzipBytes += zlib.gzipSync(code).length;
    if (depth > maxDepth) { maxDepth = depth; deepest = []; }
    if (depth === maxDepth) deepest.push(rel);
  });
  return { entry, moduleCount: modules.length, modules: modules.sort(), rawBytes, gzipBytes, maxDepth, deepest: deepest.sort() };
}

/**
 * Avalia os tetos do grafo estático de `app.js` (módulos e profundidade) e o boot a frio; os bytes do grafo não têm teto próprio.
 * @param {{ staticGraph: { moduleCount: number, maxDepth: number, deepest: string[] }, coldBoot: { slow3g: { totalMs: number } } }} state Medidas.
 * @param {{ maxGraphModules: number, maxGraphDepth: number, maxColdBootMs: number }} budgets Tetos.
 * @returns {string[]} Violações, vazio se tudo cabe nos tetos.
 */
export function evaluateGraphBudgets(state, budgets) {
  const { staticGraph: graph, coldBoot } = state;
  const breaches = [];
  if (graph.moduleCount > budgets.maxGraphModules) {
    breaches.push(`Static boot graph modules ${graph.moduleCount} exceeds ceiling ${budgets.maxGraphModules} (new boot module? load it with import(); if it must be in the boot, raise the ceiling in DEFAULT_BUDGETS in this PR, with the reason)`);
  }
  if (graph.maxDepth > budgets.maxGraphDepth) {
    breaches.push(`Static boot graph depth ${graph.maxDepth} exceeds ceiling ${budgets.maxGraphDepth} (import chain too long, reached by ${graph.deepest.join(", ")}; each level is one more Slow 3G round trip: load the leaf with import() or flatten the chain; to lower the ceiling see docs/HARDENING.md)`);
  }
  if (coldBoot.slow3g.totalMs > budgets.maxColdBootMs) {
    breaches.push(`Cold boot Slow 3G ${coldBoot.slow3g.totalMs} ms exceeds ceiling ${budgets.maxColdBootMs} ms (critical boot + static graph of ${graph.moduleCount} modules at depth ${graph.maxDepth}; move modules out of the boot with import() or flatten the chain)`);
  }
  return breaches;
}
