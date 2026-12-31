/**
 * @file PM-01: `community-updates.js` deixa de importar `shared/community-avatar-image.js` e importa
 * `acceptCommunityAvatarDataUrl` direto de `shared/html.js` (onde `sanitizeMediaUrl` já mora). Tira 2
 * módulos do grafo estático de boot da Vox (`js/shared/community-avatar-image.js` e
 * `js/shared/raster-file-to-jpeg.js`) e mantém `maxDepth <= 5`. Ambos seguem no `SHELL_ASSETS`
 * (precache offline).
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
  "js/shared/community-avatar-image.js",
  "js/shared/raster-file-to-jpeg.js",
];

test("o grafo estático de app.js não inclui community-avatar-image nem raster-file-to-jpeg e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de compressão/avatar de comunidade voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 2 módulos de avatar de comunidade seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de avatar de comunidade saiu do SHELL_ASSETS",
  );
});

test("community-updates.js importa acceptCommunityAvatarDataUrl de shared/html.js (AST)", () => {
  const src = ler("js/community-updates.js");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter((s) => s.includes("community-avatar-image")),
    [],
    "community-updates.js não deve importar community-avatar-image.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(src, { dynamic: true }).filter((s) => s.includes("community-avatar-image")),
    [],
    "community-updates.js não precisa carregar community-avatar-image.js sob demanda",
  );
  assert.ok(
    importSpecifiers(src, { dynamic: false }).includes("./shared/html.js"),
    "community-updates.js deve importar de ./shared/html.js",
  );
});
