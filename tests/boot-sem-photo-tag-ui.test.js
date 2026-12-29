/**
 * @file PM-01: `app.js` não importa `app/photo-tag-ui.js` estaticamente; carrega o módulo sob demanda
 * via `import()` no primeiro clique em `.btn-photo-tag-vis`/`.btn-photo-tag` ou toque longo em `.post-media-hero`.
 * Tira `js/app/photo-tag-ui.js`, `js/app/photo-tag-persist.js` e `js/app/photo-tag-picker.js` do grafo estático
 * de boot e mantém `maxDepth <= 5`. Os 3 módulos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/photo-tag-ui.js",
  "js/app/photo-tag-persist.js",
  "js/app/photo-tag-picker.js",
];

test("o grafo estático de app.js não inclui photo-tag-ui e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de marcação em foto voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 3 módulos de marcação em foto seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de marcação em foto saiu do SHELL_ASSETS",
  );
});

test("app.js não importa photo-tag-ui.js estaticamente e o carrega via import() (AST)", () => {
  const appSrc = ler("js/app.js");
  assert.deepEqual(
    importSpecifiers(appSrc, { dynamic: false }).filter((s) => s.includes("photo-tag-")),
    [],
    "app.js não deve importar photo-tag-* estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(appSrc, { static: false }).filter((s) => s.includes("photo-tag-")),
    ["./app/photo-tag-ui.js"],
    "app.js deve carregar photo-tag-ui.js via import()",
  );
});

test("beginTagMode e openPhotoTagPicker ligam seus próprios ouvintes sem depender do boot", () => {
  assert.match(
    ler("js/app/photo-tag-ui.js"),
    /if\s*\(\s*taggingId\s*\)\s*attachPhotoTagUi\(\)/,
    "beginTagMode deve ligar attachPhotoTagUi() ao ativar modo marcar (ex.: via menu ⋯)",
  );
  assert.match(
    ler("js/app/photo-tag-picker.js"),
    /export function openPhotoTagPicker[\s\S]*?attachPhotoTagPicker\(\);/,
    "openPhotoTagPicker deve ligar attachPhotoTagPicker() ao abrir (ex.: via compositor inline)",
  );
});
