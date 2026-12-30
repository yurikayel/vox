/**
 * @file PM-01: `render.js` não reexporta `render/vote.js` (importado direto em `app/screens-vote.js`) e
 * `app/route.js` não importa `app/community-topic-screen.js` estaticamente (carregado sob demanda via
 * `topicView = lazyModule(() => import("./community-topic-screen.js"))`). Tira 2 módulos do grafo estático
 * de boot da Vox e mantém `maxDepth <= 5`. Os 2 módulos seguem no `SHELL_ASSETS` (precache offline).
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
const FORA_DO_BOOT = ["js/render/vote.js", "js/app/community-topic-screen.js"];

test("o grafo estático de app.js não inclui render/vote.js nem community-topic-screen.js e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "render/vote.js ou community-topic-screen.js voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("render/vote.js e community-topic-screen.js seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de votação ou tópico saiu do SHELL_ASSETS",
  );
});

test("render.js não reexporta render/vote.js e screens-vote.js importa direto (AST)", () => {
  const renderSrc = ler("js/render.js");
  assert.deepEqual(
    importSpecifiers(renderSrc, { dynamic: false }).filter((s) => s.includes("render/vote")),
    [],
    "render.js não deve reexportar render/vote.js",
  );
  const voteScreenSrc = ler("js/app/screens-vote.js");
  assert.deepEqual(
    importSpecifiers(voteScreenSrc, { dynamic: false }).filter((s) => s.includes("render/vote")),
    ["../render/vote.js"],
    "screens-vote.js deve importar render/vote.js diretamente",
  );
});

test("route.js carrega community-topic-screen.js via import() (AST)", () => {
  const routeSrc = ler("js/app/route.js");
  const isTopic = (s) => s.includes("community-topic-screen");
  assert.deepEqual(
    importSpecifiers(routeSrc, { dynamic: false }).filter(isTopic),
    [],
    "route.js não deve importar community-topic-screen.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(routeSrc, { dynamic: true }).filter(isTopic),
    ["./community-topic-screen.js"],
    "route.js deve carregar community-topic-screen.js via import()",
  );
});
