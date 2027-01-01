/**
 * @file PM-01: `app.js` deixa de importar `app/community-channel-flow.js` estaticamente e passa a
 * carregá-lo sob demanda via `import()` no primeiro clique em `.btn-channel-mode`. Tira 2 módulos
 * do grafo estático de boot da Vox (`js/app/community-channel-flow.js` e `js/community-channel.js`)
 * e mantém `maxDepth <= 5`. Ambos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/community-channel-flow.js",
  "js/community-channel.js",
];

test("o grafo estático de app.js não inclui community-channel-flow nem community-channel e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "fluxo de modo canal voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("community-channel-flow e community-channel seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de canal saiu do SHELL_ASSETS",
  );
});

test("app.js carrega app/community-channel-flow.js só por import() dinâmico (AST)", () => {
  const src = ler("js/app.js");
  assert.ok(!importSpecifiers(src, { dynamic: false }).includes("./app/community-channel-flow.js"), "import estático proibido");
  assert.ok(importSpecifiers(src, { dynamic: true }).includes("./app/community-channel-flow.js"), "import dinâmico esperado");
});

test("app.js preserva o gatilho de captura para .btn-channel-mode com replay único", () => {
  const src = ler("js/app.js");
  assert.match(src, /closest\?\.\("\.btn-channel-mode"\)/);
  assert.match(src, /channelModeRepetido/);
  assert.match(src, /m\.attachChannelHandlers\(document\)/);
});
