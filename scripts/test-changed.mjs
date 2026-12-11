#!/usr/bin/env node
/**
 * @file Executa apenas os testes afetados pelos arquivos alterados no repositório.
 * Reutiliza a resolução por nome e grafo de imports de `scripts/mutate-tier-a-resolve.mjs`
 * para dar retorno rápido durante o desenvolvimento local; não substitui `npm run validate`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTestsForFile, stripComments } from "./mutate-tier-a-resolve.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASE = "origin/develop";
const SCRIPT_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;

const toPosix = (p) => String(p || "").replace(/\\/g, "/");

/**
 * Interpreta argumentos de linha de comando (`--base`, `--files`, `--dry-run`, `--json`).
 * @param {string[]} argv Lista de argumentos sem `node` e sem o script.
 * @returns {{base: string, files: string[]|null, dryRun: boolean, json: boolean}} Opções normalizadas.
 */
export function parseArgs(argv = []) {
  const opts = { base: DEFAULT_BASE, files: null, dryRun: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--base" && argv[i + 1]) opts.base = argv[++i];
    else if (arg === "--files" && argv[i + 1]) opts.files = argv[++i].split(",").map((f) => toPosix(f.trim())).filter(Boolean);
  }
  return opts;
}

/**
 * Lista arquivos alterados em relação à base (diff contra `base` + working tree + não rastreados).
 * @param {string} root Diretório raiz do repositório.
 * @param {string} [base="origin/develop"] Referência Git de comparação.
 * @returns {string[]} Caminhos relativos POSIX únicos e ordenados.
 */
export function listChangedFiles(root, base = DEFAULT_BASE) {
  const out = new Set();
  const addLines = (raw) => raw.split(/\r?\n/).map((l) => toPosix(l.trim())).filter(Boolean).forEach((l) => out.add(l));
  try {
    addLines(execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {}
  try {
    addLines(execFileSync("git", ["diff", "--name-only"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    addLines(execFileSync("git", ["diff", "--name-only", "--cached"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    addLines(execFileSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {}
  return [...out].sort();
}

/**
 * Resolve testes JS que importam ou correspondem pelo nome a um script `.mjs`.
 * @param {string} relFile Caminho POSIX relativo (ex.: `scripts/test-changed.mjs`).
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]} Testes correspondentes em `tests/`.
 */
function resolveTestsForScript(relFile, root) {
  const testsDir = path.join(root, "tests");
  if (!fs.existsSync(testsDir)) return [];
  const stem = path.basename(relFile, path.extname(relFile));
  const files = fs.readdirSync(testsDir).filter((f) => f.endsWith(".test.js")).sort();
  return files.filter((f) => {
    if (f === `${stem}.test.js` || f.startsWith(`${stem}-`)) return true;
    const body = stripComments(fs.readFileSync(path.join(testsDir, f), "utf8"));
    return [...body.matchAll(SCRIPT_IMPORT)].some((m) => toPosix(path.posix.normalize(path.posix.join("tests", m[1]))) === relFile);
  }).map((f) => `tests/${f}`);
}

/**
 * Resolve testes Python afetados em `relay/`.
 * @param {string} relFile Caminho POSIX em `relay/`.
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]} Caminhos relativos `relay/test_*.py` existentes.
 */
function resolveTestsForRelay(relFile, root) {
  const base = path.basename(relFile);
  if (base.startsWith("test_") && base.endsWith(".py")) {
    return fs.existsSync(path.join(root, relFile)) ? [relFile] : [];
  }
  const stem = path.basename(relFile, ".py");
  const candidate = `relay/test_${stem}.py`;
  return fs.existsSync(path.join(root, candidate)) ? [candidate] : [];
}

/**
 * Resolve os testes JS e Python afetados por uma lista de arquivos alterados.
 * @param {string[]} changedFiles Caminhos relativos POSIX alterados.
 * @param {string} [root=ROOT] Diretório raiz do repositório.
 * @returns {{jsTests: string[], pyTests: string[]}} Listas ordenadas sem duplicatas.
 */
export function resolveChangedTests(changedFiles, root = ROOT) {
  const js = new Set();
  const py = new Set();
  for (const raw of changedFiles) {
    const rel = toPosix(raw);
    if (rel.startsWith("tests/") && rel.endsWith(".test.js") && fs.existsSync(path.join(root, rel))) js.add(rel);
    else if (rel.startsWith("client/js/") && rel.endsWith(".js")) resolveTestsForFile(rel, root).forEach((t) => js.add(t));
    else if (rel.startsWith("scripts/") && rel.endsWith(".mjs")) resolveTestsForScript(rel, root).forEach((t) => js.add(t));
    else if (rel.startsWith("relay/") && rel.endsWith(".py")) resolveTestsForRelay(rel, root).forEach((t) => py.add(t));
  }
  return { jsTests: [...js].sort(), pyTests: [...py].sort() };
}

/**
 * Executa os testes resolvidos com `node --test` e/ou `python -m unittest`.
 * @param {{jsTests: string[], pyTests: string[]}} plan Testes selecionados.
 * @param {string} root Diretório raiz do repositório.
 * @returns {number} Código de saída (0 = sucesso).
 */
function executePlan(plan, root) {
  if (plan.jsTests.length > 0) {
    const res = spawnSync(process.execPath, ["--test", ...plan.jsTests], { cwd: root, stdio: "inherit" });
    if (res.status !== 0) return res.status ?? 1;
  }
  if (plan.pyTests.length > 0) {
    const res = spawnSync("python", ["-m", "unittest", ...plan.pyTests], { cwd: root, stdio: "inherit" });
    if (res.status !== 0) return res.status ?? 1;
  }
  return 0;
}

/**
 * Ponto de entrada CLI: resolve e executa (ou lista) os testes afetados.
 * @param {string[]} [argv=[]] Argumentos da linha de comando.
 * @param {string} [root=ROOT] Diretório raiz do repositório.
 * @returns {number} Código de saída.
 */
export function main(argv = [], root = ROOT) {
  const opts = parseArgs(argv);
  const changed = opts.files ?? listChangedFiles(root, opts.base);
  const plan = resolveChangedTests(changed, root);
  if (opts.json) {
    console.log(JSON.stringify({ changed, ...plan }, null, 2));
    return opts.dryRun ? 0 : executePlan(plan, root);
  }
  const total = plan.jsTests.length + plan.pyTests.length;
  console.log(`test:changed: ${changed.length} arquivo(s) alterado(s) -> ${plan.jsTests.length} teste(s) JS, ${plan.pyTests.length} teste(s) Python.`);
  if (total === 0) return 0;
  if (opts.dryRun) {
    [...plan.jsTests, ...plan.pyTests].forEach((t) => console.log(`  ${t}`));
    return 0;
  }
  return executePlan(plan, root);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(main(process.argv.slice(2)));
}
