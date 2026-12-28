/**
 * @file PM-01: `app.js` e `app/onboarding.js` carregam `app/storage-durability-flow.js` sob demanda
 * via `import()`, tirando `js/app/storage-durability-flow.js`, `js/storage-persistence.js` e
 * `js/shared/mesa-tab-lock.js` do grafo estático de boot e mantendo `maxDepth <= 5`.
 * Os 3 módulos seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { measureStaticGraph, staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/app/storage-durability-flow.js",
  "js/storage-persistence.js",
  "js/shared/mesa-tab-lock.js",
];

test("o grafo estático de app.js não inclui storage-durability-flow e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de durabilidade/trava de aba voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 3 módulos seguem no SHELL_ASSETS e os de Mesa seguem no fechamento offline", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de durabilidade/trava saiu do SHELL_ASSETS",
  );
  const { required } = requiredAssets(client);
  assert.ok(required.includes("./js/storage-persistence.js"), "storage-persistence segue exigido no fechamento offline");
  assert.ok(required.includes("./js/shared/mesa-tab-lock.js"), "mesa-tab-lock segue exigido no fechamento offline");
});

test("app.js e onboarding.js carregam storage-durability-flow.js só por import() (AST)", () => {
  const appSrc = ler("js/app.js");
  const onboardingSrc = ler("js/app/onboarding.js");
  assert.deepEqual(
    importSpecifiers(appSrc, { dynamic: false }).filter((s) => s.includes("storage-durability-flow")),
    [],
    "app.js não deve importar storage-durability-flow.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(onboardingSrc, { dynamic: false }).filter((s) => s.includes("storage-durability-flow")),
    [],
    "onboarding.js não deve importar storage-durability-flow.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(appSrc, { static: false }).filter((s) => s.includes("storage-durability-flow")),
    ["./app/storage-durability-flow.js"],
    "app.js deve carregar storage-durability-flow.js via import()",
  );
  assert.deepEqual(
    importSpecifiers(onboardingSrc, { static: false }).filter((s) => s.includes("storage-durability-flow")),
    ["./storage-durability-flow.js"],
    "onboarding.js deve carregar storage-durability-flow.js via import()",
  );
});
