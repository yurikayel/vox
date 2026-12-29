/**
 * @file PM-01: `app.js`, `app/route.js` e `app/screens-home.js` não importam `app/post-more-menu.js`
 * estaticamente; `app.js` carrega o módulo sob demanda via `import()` no primeiro clique em `.btn-post-more-menu`,
 * e `app/route.js` só o importa se `#post-more-sheet` estiver aberto. Tira `js/app/post-more-menu.js`,
 * `js/app/post-more-actions.js` e `js/shared/post-speech.js` do grafo estático de boot e mantém `maxDepth <= 5`.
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
import { readSwList } from "../scripts/shell-closure-lib.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/app/post-more-menu.js",
  "js/app/post-more-actions.js",
  "js/shared/post-speech.js",
];

test("o grafo estático de app.js não inclui post-more-menu e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo do menu ⋯ voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 3 módulos do menu ⋯ seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo do menu ⋯ saiu do SHELL_ASSETS",
  );
});

test("app.js, route.js e screens-home.js não importam post-more-menu.js estaticamente (AST)", () => {
  const appSrc = ler("js/app.js");
  const routeSrc = ler("js/app/route.js");
  const homeSrc = ler("js/app/screens-home.js");
  for (const [nome, src] of [["app.js", appSrc], ["route.js", routeSrc], ["screens-home.js", homeSrc]]) {
    assert.deepEqual(
      importSpecifiers(src, { dynamic: false }).filter((s) => s.includes("post-more-menu")),
      [],
      `${nome} não deve importar post-more-menu.js estaticamente`,
    );
  }
  assert.deepEqual(
    importSpecifiers(appSrc, { static: false }).filter((s) => s.includes("post-more-menu")),
    ["./app/post-more-menu.js"],
    "app.js deve carregar post-more-menu.js via import()",
  );
  assert.deepEqual(
    importSpecifiers(routeSrc, { static: false }).filter((s) => s.includes("post-more-menu")),
    ["./post-more-menu.js"],
    "route.js deve carregar post-more-menu.js só via import() quando a folha está aberta",
  );
});
