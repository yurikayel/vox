/**
 * @file PM-01: `render/dm.js` e `render/status.js` (que puxa `shared/table-scroll.js`) saem do agregador `render.js`
 * e do grafo estático de boot. As telas de DM carregam `render/dm.js` por `import()` e `#/status` já importa
 * `render/status.js` direto em `app/screens-status-view.js`. Os 3 módulos seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import * as render from "../client/js/render.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = [
  "js/render/dm.js",
  "js/render/status.js",
  "js/shared/table-scroll.js",
];

test("o grafo estático de app.js não inclui render/dm.js, render/status.js nem shared/table-scroll.js", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de DM ou Status voltou ao boot estático",
  );
});

test("render/dm.js, render/status.js e shared/table-scroll.js seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo saiu do SHELL_ASSETS",
  );
});

test("render.js não reexporta DM nem Status", () => {
  const src = fs.readFileSync(path.join(client, "js", "render.js"), "utf8");
  assert.doesNotMatch(src, /from\s+["']\.\/render\/dm\.js["']/);
  assert.doesNotMatch(src, /from\s+["']\.\/render\/status\.js["']/);
  for (const sym of ["renderDmList", "renderDmThread", "renderStatusPage", "hydrateStatusStorage"]) {
    assert.equal(render[sym], undefined, `${sym} não deve mais sair pelo barril render.js`);
  }
});

test("telas de DM carregam render/dm.js sob demanda e screens-status-view.js importa render/status.js direto", () => {
  const dmListSrc = fs.readFileSync(path.join(client, "js", "app", "screens-dm-list.js"), "utf8");
  const dmThreadSrc = fs.readFileSync(path.join(client, "js", "app", "screens-dm-thread.js"), "utf8");
  const statusViewSrc = fs.readFileSync(path.join(client, "js", "app", "screens-status-view.js"), "utf8");
  assert.match(dmListSrc, /import\(\s*["']\.\.\/render\/dm\.js["']\s*\)/);
  assert.match(dmThreadSrc, /import\(\s*["']\.\.\/render\/dm\.js["']\s*\)/);
  assert.doesNotMatch(dmListSrc, /^\s*import\s+[^;]*render\/dm\.js/m);
  assert.doesNotMatch(dmThreadSrc, /^\s*import\s+[^;]*render\/dm\.js/m);
  assert.match(statusViewSrc, /from\s+["']\.\.\/render\/status\.js["']/);
});
