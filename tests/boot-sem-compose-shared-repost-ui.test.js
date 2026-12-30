/**
 * @file PM-01: `app/compose-inline-replies.js` não importa `app/compose-shared.js` estaticamente e
 * `app/init-social-actions.js` não importa `app/repost-ui.js` estaticamente; ambos carregam sob demanda
 * via `import()`. Tira 4 módulos do grafo estático de boot (`js/app/compose-shared.js`,
 * `js/app/compose-stepper.js`, `js/app/repost-ui.js` e `js/repost.js`) e mantém `maxDepth <= 5`.
 * Os 4 módulos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/compose-shared.js",
  "js/app/compose-stepper.js",
  "js/app/repost-ui.js",
  "js/repost.js",
];

test("o grafo estático de app.js não inclui compose-shared nem repost-ui e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de compose-shared ou repost-ui voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 4 módulos de compose-shared e repost-ui seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de compose-shared ou repost-ui saiu do SHELL_ASSETS",
  );
});

test("compose-inline-replies.js carrega compose-shared.js via import() (AST)", () => {
  const src = ler("js/app/compose-inline-replies.js");
  const isComposeShared = (s) => s.includes("compose-shared");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter(isComposeShared),
    [],
    "compose-inline-replies.js não deve importar compose-shared.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(src, { dynamic: true }).filter(isComposeShared),
    ["./compose-shared.js"],
    "compose-inline-replies.js deve carregar compose-shared.js via import()",
  );
});

test("init-social-actions.js carrega repost-ui.js via import() (AST)", () => {
  const src = ler("js/app/init-social-actions.js");
  const isRepostUi = (s) => s.includes("repost-ui");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter(isRepostUi),
    [],
    "init-social-actions.js não deve importar repost-ui.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(src, { dynamic: true }).filter(isRepostUi),
    ["./repost-ui.js"],
    "init-social-actions.js deve carregar repost-ui.js via import()",
  );
});
