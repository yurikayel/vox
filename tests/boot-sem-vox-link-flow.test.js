/**
 * @file PM-01: `app.js` e `app/screens-people.js` não importam `app/vox-link-flow.js` estaticamente;
 * carregam o módulo sob demanda via `import()`. Tira `js/app/vox-link-flow.js` e `js/render/vox-link.js`
 * do grafo estático de boot e mantém `maxDepth <= 5`. Os 2 módulos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/vox-link-flow.js",
  "js/render/vox-link.js",
];

test("o grafo estático de app.js não inclui vox-link-flow e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de vínculo assinado voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 2 módulos de vínculo assinado seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de vínculo assinado saiu do SHELL_ASSETS",
  );
});

test("app.js e screens-people.js não importam vox-link-flow.js estaticamente e o carregam via import() (AST)", () => {
  const appSrc = ler("js/app.js");
  assert.deepEqual(
    importSpecifiers(appSrc, { dynamic: false }).filter((s) => s.includes("vox-link-flow")),
    [],
    "app.js não deve importar vox-link-flow.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(appSrc, { static: false }).filter((s) => s.includes("vox-link-flow")),
    ["./app/vox-link-flow.js"],
    "app.js deve carregar vox-link-flow.js via import()",
  );

  const peopleSrc = ler("js/app/screens-people.js");
  assert.deepEqual(
    importSpecifiers(peopleSrc, { dynamic: false }).filter((s) => s.includes("vox-link-flow")),
    [],
    "screens-people.js não deve importar vox-link-flow.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(peopleSrc, { static: false }).filter((s) => s.includes("vox-link-flow")),
    ["./vox-link-flow.js"],
    "screens-people.js deve carregar vox-link-flow.js via import()",
  );
});
