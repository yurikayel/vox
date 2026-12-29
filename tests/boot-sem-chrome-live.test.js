/**
 * @file PM-01: `app/init.js` não importa `app/dm-badge-live.js` nem `app/sidebar-circles-live.js`
 * estaticamente; carrega os dois sob demanda via `import()`. Tira 4 módulos do grafo estático de boot
 * (`js/app/dm-badge-live.js`, `js/shared/persisted-signal.js`, `js/app/sidebar-circles-live.js` e
 * `js/shared/keyed-list.js`) e mantém `maxDepth <= 5`. Os 4 módulos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/dm-badge-live.js",
  "js/shared/persisted-signal.js",
  "js/app/sidebar-circles-live.js",
  "js/shared/keyed-list.js",
];

test("o grafo estático de app.js não inclui chrome-live e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de chrome ao vivo voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 4 módulos de chrome ao vivo seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de chrome ao vivo saiu do SHELL_ASSETS",
  );
});

test("app/init.js carrega dm-badge-live.js e sidebar-circles-live.js via import() (AST)", () => {
  const initSrc = ler("js/app/init.js");
  const isChromeLive = (s) => s.includes("dm-badge-live") || s.includes("sidebar-circles-live");
  assert.deepEqual(
    importSpecifiers(initSrc, { dynamic: false }).filter(isChromeLive),
    [],
    "app/init.js não deve importar dm-badge-live.js nem sidebar-circles-live.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(initSrc, { dynamic: true }).filter(isChromeLive).sort(),
    ["./dm-badge-live.js", "./sidebar-circles-live.js"],
    "app/init.js deve carregar dm-badge-live.js e sidebar-circles-live.js via import()",
  );
});
