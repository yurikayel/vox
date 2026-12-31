/**
 * @file PM-01: `app/init-social-actions.js` deixa de importar `app/action-runner.js` estaticamente e
 * passa a carregá-lo sob demanda via `import()` no clique em `.btn-repost`. Tira 2 módulos do grafo
 * estático de boot da Vox (`js/app/action-runner.js` e `js/shared/action-runner.js`) e mantém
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
  "js/app/action-runner.js",
  "js/shared/action-runner.js",
];

test("o grafo estático de app.js não inclui app/action-runner nem shared/action-runner e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de action-runner voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 2 módulos de action-runner seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de action-runner saiu do SHELL_ASSETS",
  );
});

test("init-social-actions.js carrega action-runner.js via import() (AST)", () => {
  const src = ler("js/app/init-social-actions.js");
  const match = (s) => s === "./action-runner.js";
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter(match),
    [],
    "init-social-actions.js não deve importar action-runner.js estaticamente",
  );
  assert.ok(
    importSpecifiers(src, { dynamic: true }).some(match),
    "init-social-actions.js deve carregar action-runner.js via import()",
  );
});
