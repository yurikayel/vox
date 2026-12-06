/**
 * @file Política do fechamento offline da mesa: informativo em PR para `develop`, estrito no corte, em PR para `main` ou com
 * `VOX_STRICT_OFFLINE_CLOSURE=1`; e o `ci.yml` roda `sync-shell-assets.mjs --check` só em PR com base `main`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exigirFechamento } from "./helpers/fechamento-offline.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FALTA = ["./js/dungeon/novo.js"];
const diagnosticos = () => {
  const linhas = [];
  return { linhas, t: { diagnostic: (m) => linhas.push(m) } };
};

test("em PR para develop o que falta só é informado", () => {
  const { t, linhas } = diagnosticos();
  exigirFechamento(t, FALTA, "fora do SHELL_ASSETS", { env: { GITHUB_BASE_REF: "develop", GITHUB_HEAD_REF: "feat/x" }, branch: "" });
  assert.equal(linhas.length, 1);
  assert.match(linhas[0], /novo\.js/);
});

test("no corte, em PR para main e com VOX_STRICT_OFFLINE_CLOSURE=1 o que falta reprova", () => {
  const casos = [
    { env: { GITHUB_HEAD_REF: "chore/release-x", GITHUB_BASE_REF: "develop" }, branch: "" },
    { env: { GITHUB_BASE_REF: "main", GITHUB_HEAD_REF: "develop" }, branch: "" },
    { env: { VOX_STRICT_OFFLINE_CLOSURE: "1" }, branch: "feat/x" },
  ];
  for (const ctx of casos) assert.throws(() => exigirFechamento(diagnosticos().t, FALTA, "fora", ctx), assert.AssertionError);
  assert.doesNotThrow(() => exigirFechamento(diagnosticos().t, [], "fora", casos[0]));
});

test("o ci.yml roda sync-shell-assets --check só em PR com base main", () => {
  const ci = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  const job = ci.split(/\n  (?=[a-z][a-z0-9-]*:\n)/).find((b) => b.includes("sync-shell-assets.mjs --check"));
  assert.ok(job, "job com o --check");
  assert.match(job, /github\.base_ref == 'main'/);
});
