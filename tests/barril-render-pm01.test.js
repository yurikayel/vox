/**
 * @file PM-01: o barril `js/render.js` não reexporta `render/voxpedia.js` nem `render/ajuda-teste.js`. As telas de
 * Voxpédia e de ajuda são carregadas por `import()` e importam o render delas direto; se o barril os reexportasse, os dois
 * renders (cerca de 37 KB) entrariam no grafo estático do boot e no precache, e a regra do `depurple-paper` (as telas e os
 * renders de ajuda ficam fora do precache) só se sustentaria enquanto o Service Worker não fosse fechado sobre o boot.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers, resolveSpecifier } from "../scripts/layers-lib.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const RENDERS = ["js/render/voxpedia.js", "js/render/ajuda-teste.js"];

/** Módulos que o boot carrega por import estático a partir de `js/app.js` (caminhos relativos a `client/`). */
function bootEstatico() {
  const seen = new Set();
  const stack = ["js/app.js"];
  while (stack.length) {
    const rel = stack.pop();
    if (seen.has(rel) || !fs.existsSync(path.join(client, rel))) continue;
    seen.add(rel);
    for (const spec of importSpecifiers(fs.readFileSync(path.join(client, rel), "utf8"), { dynamic: false })) {
      const dep = resolveSpecifier(rel, spec);
      if (dep) stack.push(dep);
    }
  }
  return seen;
}

test("os renders de Voxpédia e de ajuda ficam fora do grafo estático do boot", () => {
  const boot = bootEstatico();
  for (const render of RENDERS) assert.equal(boot.has(render), false, `${render} no boot estático: o barril render.js o reexporta?`);
});

test("o barril não reexporta os dois renders", () => {
  const barril = fs.readFileSync(path.join(client, "js", "render.js"), "utf8");
  assert.doesNotMatch(barril, /render\/voxpedia\.js/);
  assert.doesNotMatch(barril, /render\/ajuda-teste\.js/);
});

test("as telas sob demanda importam o render direto", () => {
  for (const [tela, render] of [["screens-voxpedia.js", "../render/voxpedia.js"], ["screens-ajuda-teste.js", "../render/ajuda-teste.js"]]) {
    const src = fs.readFileSync(path.join(client, "js", "app", tela), "utf8");
    assert.ok(importSpecifiers(src, { dynamic: false }).includes(render), `${tela} importa ${render}`);
    assert.doesNotMatch(src, /render\.render(?:Voxpedia|AjudaTeste)\(/, `${tela} não chama o render pelo barril`);
  }
});
