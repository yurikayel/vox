/**
 * @file Catraca de asserções vazias: `assert.ok(true)` e `assert(true)` nunca falham, então um teste que termina nelas não
 * prova nada. Varre `tests/` (subpastas incluídas) e reprova qualquer ocorrência; a prova de "não lança" usa `assert.doesNotThrow`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const EMPTY = /\bassert(?:\.ok)?\(\s*true\s*[,)]/;

/** Caminhos relativos dos `.js`/`.mjs` de `tests/`, recursivo. */
function listTestFiles(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return e.name === "node_modules" ? [] : listTestFiles(`${dir}${e.name}/`, `${prefix}${e.name}/`);
    return /\.(m?js)$/.test(e.name) ? [`${prefix}${e.name}`] : [];
  });
}

test("nenhum teste termina em assert.ok(true)", () => {
  const hits = listTestFiles(DIR)
    .filter((f) => f !== "sem-assercao-vazia.test.js")
    .flatMap((f) => readFileSync(`${DIR}${f}`, "utf8").split(/\r?\n/).flatMap((line, i) => (EMPTY.test(line) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(hits, [], "asserção que nunca falha: troque por uma que cheque algo");
});
