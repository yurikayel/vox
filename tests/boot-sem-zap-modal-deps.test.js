/**
 * @file PM-01: `renderZapModal` e `closeZapModal` saem de `render/oauth-modals.js` (e do barril
 * `render.js`) para `app/zap-modal.js` (já em `SHELL_ASSETS` e sob demanda). Tira `js/brcode.js` e
 * `js/render/modal-host.js` do grafo estático de boot da Vox e mantém `maxDepth <= 5`.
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
  "js/brcode.js",
  "js/render/modal-host.js",
];

test("o grafo estático de app.js não inclui brcode nem modal-host e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "dependência exclusiva do modal Pix voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("brcode, modal-host e zap-modal seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const kept = [...FORA_DO_BOOT, "js/app/zap-modal.js"];
  assert.deepEqual(
    kept.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo do modal Pix saiu do SHELL_ASSETS",
  );
});

test("render/oauth-modals.js não importa brcode, modal-host nem pix-key (AST)", () => {
  const staticSpecs = importSpecifiers(ler("js/render/oauth-modals.js"), { dynamic: false });
  for (const spec of ["../brcode.js", "./modal-host.js", "../pix-key.js"]) {
    assert.ok(!staticSpecs.includes(spec), `oauth-modals.js não deve importar ${spec}`);
  }
});

test("render.js não reexporta renderZapModal nem closeZapModal", () => {
  assert.equal(render.renderZapModal, undefined);
  assert.equal(render.closeZapModal, undefined);
});
