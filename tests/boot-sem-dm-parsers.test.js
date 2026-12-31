/**
 * @file PM-01: `app/dm-wire.js` deixa de importar `aviso-roles.js` e `natural-mod.js` estaticamente e
 * carrega os parsers sob demanda via `import()` apenas quando o `kind` da DM v2 corresponde. Tira 2
 * módulos do grafo estático de boot da Vox (`js/aviso-roles.js` e `js/natural-mod.js`) e mantém
 * `maxDepth <= 5`. Ambos seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { measureStaticGraph, staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/aviso-roles.js",
  "js/natural-mod.js",
];

test("o grafo estático de app.js não inclui aviso-roles nem natural-mod e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "parser de DM especializado voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 2 parsers de DM seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "parser de DM especializado saiu do SHELL_ASSETS",
  );
});

test("app/dm-wire.js carrega aviso-roles.js e natural-mod.js só por import() (AST)", () => {
  const src = ler("js/app/dm-wire.js");
  const staticSpecs = importSpecifiers(src, { dynamic: false });
  const dynamicSpecs = importSpecifiers(src, { dynamic: true });
  for (const spec of ["../aviso-roles.js", "../natural-mod.js"]) {
    assert.ok(!staticSpecs.includes(spec), `dm-wire.js não deve importar ${spec} estaticamente`);
    assert.ok(dynamicSpecs.includes(spec), `dm-wire.js deve carregar ${spec} via import()`);
  }
});

test("app/dm-wire.js preserva o contrato de kind antes de importar os parsers", () => {
  const src = ler("js/app/dm-wire.js");
  assert.match(src, /readDmV2Kind\(rawText\)\s*!==\s*ROLE_CLAIM_KIND/);
  assert.match(src, /readDmV2Kind\(rawText\)\s*!==\s*NATURAL_CASE_KIND/);
  assert.match(src, /const ROLE_CLAIM_KIND = "aviso-papel";/);
  assert.match(src, /const NATURAL_CASE_KIND = "moderacao-natural";/);
});
