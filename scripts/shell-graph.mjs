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

/** Módulo de entrada do boot, relativo a `client/js`. */
export const GRAPH_ENTRY = "app.js";

/**
 * Módulos que um arquivo importa de forma estática e que existem em disco (import de arquivo ausente é ignorado: o gate de
 * precache já reprova arquivo faltando).
 * @param {string} jsDir Pasta `client/js`.
 * @param {string} rel Módulo, relativo a `jsDir`.
 * @param {string} code Código-fonte do módulo.
 * @returns {string[]} Módulos importados, relativos a `jsDir`.
 */
function staticDeps(jsDir, rel, code) {
  return importSpecifiers(code, { dynamic: false })
    .map((spec) => resolveSpecifier(rel, spec))
    .filter((dep) => dep && fs.existsSync(path.join(jsDir, dep)));
}

/**
 * Mede o grafo estático de módulos a partir de um módulo de entrada.
 * @param {string} clientDir Pasta `client`.
 * @param {string} [entry] Módulo de entrada, relativo a `client/js`.
 * @returns {{ entry: string, moduleCount: number, rawBytes: number, gzipBytes: number }} Módulos alcançados e seus bytes.
 */
export function measureStaticGraph(clientDir, entry = GRAPH_ENTRY) {
  const jsDir = path.join(clientDir, "js");
  const seen = new Set();
  const stack = [entry];
  let rawBytes = 0;
  let gzipBytes = 0;
  while (stack.length) {
    const rel = stack.pop();
    if (seen.has(rel) || !fs.existsSync(path.join(jsDir, rel))) continue;
    seen.add(rel);
    const code = fs.readFileSync(path.join(jsDir, rel), "utf8");
    rawBytes += Buffer.byteLength(code);
    gzipBytes += zlib.gzipSync(code).length;
    stack.push(...staticDeps(jsDir, rel, code));
  }
  return { entry, moduleCount: seen.size, rawBytes, gzipBytes };
}
