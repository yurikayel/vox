/**
 * @file PM-01: `render/topic.js` sai do barril `render.js` (importado direto em
 * `app/community-topic-screen.js`) e de `app/compose-inline-replies.js` (carregado sob demanda
 * via `import()` só ao publicar numa tela `.topic-comments`). Com `render.js` reexportando os
 * submódulos `render/feed-*.js` diretamente, tira 4 módulos do grafo estático de boot da Vox
 * (`render/topic.js`, `perma-notary.js`, `render/review-banner.js`, `render/channel-bar.js`) e
 * mantém `maxDepth <= 5`.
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
import * as render from "../client/js/render.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/render/topic.js",
  "js/perma-notary.js",
  "js/render/review-banner.js",
  "js/render/channel-bar.js",
];

test("o grafo estático de app.js não inclui render/topic nem suas 3 dependências e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "dependência exclusiva da tela de tópico voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("render/topic e suas 3 dependências seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo da tela de tópico saiu do SHELL_ASSETS",
  );
});

test("compose-inline-replies.js carrega render/topic.js só via import() dinâmico (AST)", () => {
  const src = ler("js/app/compose-inline-replies.js");
  assert.ok(!importSpecifiers(src, { dynamic: false }).includes("../render/topic.js"), "import estático proibido");
  assert.ok(importSpecifiers(src, { dynamic: true }).includes("../render/topic.js"), "import dinâmico esperado");
});

test("render.js não reexporta renderTopic nem renderTopicDetailText", () => {
  assert.equal(render.renderTopic, undefined);
  assert.equal(render.renderTopicDetailText, undefined);
});
