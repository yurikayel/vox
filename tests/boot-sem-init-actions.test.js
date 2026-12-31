/**
 * @file PM-01: `app/init.js` e `app/init-social-actions.js` deixam de importar `app/init-frame-actions.js`,
 * `app/init-post-mutation.js` e `app/zap-modal.js` estaticamente, carregando todos sob demanda via `import()`.
 * Tira 3 módulos do grafo estático de boot da Vox e mantém `maxDepth <= 5`.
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
  "js/app/init-frame-actions.js",
  "js/app/init-post-mutation.js",
  "js/app/zap-modal.js",
];

/** Garante que `rel` não importa `spec` de forma estática e o carrega via `import()`. */
function assertLazyOnly(rel, spec) {
  const src = ler(rel);
  const match = (s) => s === spec;
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter(match),
    [],
    `${rel} não deve importar ${spec} estaticamente`,
  );
  assert.ok(
    importSpecifiers(src, { dynamic: true }).some(match),
    `${rel} deve carregar ${spec} via import()`,
  );
}

test("o grafo estático de app.js não inclui init-frame-actions, init-post-mutation nem zap-modal e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de ação ou modal Pix voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 3 módulos seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de ação ou modal Pix saiu do SHELL_ASSETS",
  );
});

test("init.js carrega init-frame-actions.js e init-post-mutation.js via import() (AST)", () => {
  assertLazyOnly("js/app/init.js", "./init-frame-actions.js");
  assertLazyOnly("js/app/init.js", "./init-post-mutation.js");
});

test("init-social-actions.js carrega init-frame-actions.js, init-post-mutation.js e zap-modal.js via import() (AST)", () => {
  assertLazyOnly("js/app/init-social-actions.js", "./init-frame-actions.js");
  assertLazyOnly("js/app/init-social-actions.js", "./init-post-mutation.js");
  assertLazyOnly("js/app/init-social-actions.js", "./zap-modal.js");
});
