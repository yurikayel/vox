/**
 * @file Guarda do corte (`scripts/check-cache-name-corte.mjs`): `SHELL_ASSETS` diferente do da base com o mesmo
 * `CACHE_NAME` reprova. Regra pura, o script de ponta a ponta num repositório git de mentira, e o job do `ci.yml`
 * que o roda só em PR com base `main`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verdict } from "../scripts/check-cache-name-corte.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "check-cache-name-corte.mjs");
const sw = (name, assets) => `const CACHE_NAME = "${name}";\nconst SHELL_ASSETS = [\n${assets.map((a) => `  "${a}",`).join("\n")}\n];\n`;
const BASE = sw("v1", ["./", "./js/app.js"]);

test("check-cache-name-corte: lista igual passa, com ou sem nome novo", () => {
  assert.equal(verdict(BASE, BASE).ok, true);
  assert.equal(verdict(BASE, sw("v2", ["./", "./js/app.js"])).ok, true);
});

test("check-cache-name-corte: lista diferente com o mesmo CACHE_NAME reprova", () => {
  const mais = verdict(BASE, sw("v1", ["./", "./js/app.js", "./js/novo.js"]));
  assert.equal(mais.ok, false);
  assert.match(mais.headline, /2 → 3/);
  assert.match(mais.headline, /`v1`/);
  assert.equal(verdict(BASE, sw("v1", ["./"])).ok, false);
  assert.equal(verdict(BASE, sw("v1", ["./", "./js/outro.js"])).ok, false);
});

test("check-cache-name-corte: lista diferente com CACHE_NAME novo passa", () => {
  const result = verdict(BASE, sw("v2", ["./", "./js/app.js", "./js/novo.js"]));
  assert.equal(result.ok, true);
  assert.match(result.headline, /`v1` → `v2`/);
});

test("check-cache-name-corte: base sem sw.js passa; PR sem CACHE_NAME ou sem lista reprova", () => {
  assert.equal(verdict(null, BASE).ok, true);
  assert.equal(verdict(BASE, 'const CACHE_NAME = "v2";').ok, false);
  assert.equal(verdict(BASE, 'const SHELL_ASSETS = [\n  "./",\n];').ok, false);
  assert.equal(verdict(null, "").ok, false);
});

/**
 * Cria um repositório com a branch `main` (com `baseSw`) e a árvore de trabalho com `headSw`, e roda o script nele.
 * @param {string} baseSw `client/sw.js` na `main`.
 * @param {string} headSw `client/sw.js` na árvore de trabalho.
 * @param {string} [baseRef] Ref passada em `BASE_REF`.
 * @returns {{ status: number|null, stdout: string }}
 */
function runInRepo(baseSw, headSw, baseRef = "main") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-cache-corte-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    git("init", "-q", "-b", "main");
    fs.mkdirSync(path.join(dir, "client"));
    fs.writeFileSync(path.join(dir, "client", "sw.js"), baseSw);
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "base");
    fs.writeFileSync(path.join(dir, "client", "sw.js"), headSw);
    const env = { ...process.env, BASE_REF: baseRef };
    delete env.GITHUB_STEP_SUMMARY;
    const run = spawnSync(process.execPath, [SCRIPT], { cwd: dir, env, encoding: "utf8" });
    return { status: run.status, stdout: run.stdout };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("check-cache-name-corte: de ponta a ponta sai com 1 no nome repetido e com 0 no nome novo", () => {
  const repetido = runInRepo(BASE, sw("v1", ["./", "./js/app.js", "./js/novo.js"]));
  assert.equal(repetido.status, 1);
  assert.match(repetido.stdout, /::error::SHELL_ASSETS mudou/);
  const novo = runInRepo(BASE, sw("v2", ["./", "./js/app.js", "./js/novo.js"]));
  assert.equal(novo.status, 0);
  assert.match(novo.stdout, /OK/);
});

test("check-cache-name-corte: base que não existe é erro, não verde", () => {
  assert.notEqual(runInRepo(BASE, BASE, "origin/nao-existe").status, 0);
});

test("o ci.yml roda a guarda do CACHE_NAME só em PR com base main, contra a ponta da base", () => {
  const ci = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8").replace(/\r\n/g, "\n");
  const job = ci.split(/\n  (?=[a-z][a-z0-9-]*:\n)/).find((b) => b.includes("check-cache-name-corte.mjs"));
  assert.ok(job, "job com a guarda");
  assert.match(job, /if: github\.event_name == 'pull_request' && github\.base_ref == 'main'/);
  assert.match(job, /fetch-depth: 0/);
  assert.match(job, /BASE_REF: origin\/\$\{\{ github\.base_ref \}\}/);
});
