/**
 * @file PM-01: `app/dm-wire.js` deixa de importar `app/guardians-flow.js` e `app/mesh-vault-flow.js`
 * estaticamente (carregados sob demanda via `import()` só quando o `kind` da DM v2 corresponde), e
 * `app.js` passa a carregar `app/mesh-vault-ui.js` sob demanda via `import()` após `route()`.
 * Tira 3 módulos do grafo estático de boot da Vox e mantém `maxDepth <= 5`. Todos os 3 seguem no
 * `SHELL_ASSETS` (precache offline).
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
  "js/app/guardians-flow.js",
  "js/app/mesh-vault-flow.js",
  "js/app/mesh-vault-ui.js",
];

test("o grafo estático de app.js não inclui guardians-flow, mesh-vault-flow nem mesh-vault-ui e mantém profundidade <= 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "fluxo de guardiões ou cofre na malha voltou ao boot estático",
  );
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("os 3 módulos de guardiões e cofre na malha seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de guardiões ou cofre na malha saiu do SHELL_ASSETS",
  );
});

test("app/dm-wire.js e app.js carregam os 3 módulos só por import() dinâmico (AST)", () => {
  const wireSrc = ler("js/app/dm-wire.js");
  const wireStatic = importSpecifiers(wireSrc, { dynamic: false });
  const wireDynamic = importSpecifiers(wireSrc, { dynamic: true });
  for (const spec of ["./guardians-flow.js", "./mesh-vault-flow.js"]) {
    assert.ok(!wireStatic.includes(spec), `dm-wire.js não deve importar ${spec} estaticamente`);
    assert.ok(wireDynamic.includes(spec), `dm-wire.js deve carregar ${spec} via import()`);
  }
  const appSrc = ler("js/app.js");
  assert.ok(!importSpecifiers(appSrc, { dynamic: false }).includes("./app/mesh-vault-ui.js"), "import estático proibido em app.js");
  assert.ok(importSpecifiers(appSrc, { dynamic: true }).includes("./app/mesh-vault-ui.js"), "import dinâmico esperado em app.js");
});

test("app/dm-wire.js preserva o contrato de kind antes de importar guardiões e cofre na malha", () => {
  const src = ler("js/app/dm-wire.js");
  assert.match(src, /const GUARDIAN_KIND = "guardian";/);
  assert.match(src, /const MESH_VAULT_KIND = "cofre-malha";/);
  assert.match(src, /kind === GUARDIAN_KIND/);
  assert.match(src, /kind === MESH_VAULT_KIND/);
});
