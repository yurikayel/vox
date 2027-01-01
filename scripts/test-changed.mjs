#!/usr/bin/env node
/**
 * @file Executa apenas os testes afetados pelos arquivos alterados no repositório.
 * Reutiliza a resolução por nome e grafo de imports de `scripts/mutate-tier-a-resolve.mjs` e soma, sem teto, os testes
 * que importam o módulo ou uma fachada dele e os que varrem a pasta inteira (`SWEEPS`),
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

const REEXPORT_FROM = /export\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*["'](\.{1,2}\/[^"']+)["']/g;
const STATIC_IMPORT = /import\s+([^"';]+?)\s+from\s*["'](\.{1,2}\/[^"']+)["']/g;
const LOCAL_EXPORT = /export\s*\{([^}]*)\}(?!\s*from)/g;

/**
 * Testes que leem uma pasta inteira ou seguem o grafo de imports do app, por si ou por um script, em vez de importar o módulo: `[prefixo, testes ou ajudantes de tests/helpers/]`.
 * Um ajudante vale pelos testes que o importam. `tests/test-changed.test.js` reprova varredor novo fora daqui.
 */
export const SWEEPS = [
  ["tests/", ["sem-esperas-fixas", "sem-assercao-vazia", "test-hygiene", "e2e-isolamento", "higiene-caminhos-e-email", "internal-audit", "mutate-tier-a", "test-changed"]],
  ["scripts/", ["e2e-inventory", "e2e-isolamento", "higiene-caminhos-e-email", "internal-audit"]],
  ["e2e/", ["e2e-inventory", "e2e-isolamento", "higiene-caminhos-e-email", "internal-audit"]],
  ["client/js/", [
    "a11y-rotas-botoes", "a11y-rotulos-varredura", "age-protecoes-padrao", "boot-sem-action-runner", "boot-sem-assembleia", "boot-sem-chrome-live", "boot-sem-community-avatar-image", "boot-sem-community-channel", "boot-sem-compose-shared-repost-ui", "boot-sem-composer-media", "boot-sem-compositor", "boot-sem-comunidade", "boot-sem-desenho-do-perfil", "boot-sem-dm-parsers", "boot-sem-dm-status", "boot-sem-dm-thread", "boot-sem-frase-do-dia", "boot-sem-governance", "boot-sem-guardians-mesh", "boot-sem-init-actions", "boot-sem-inline-composer", "boot-sem-inline-publish", "boot-sem-nostr-transport", "boot-sem-onboarding-email", "boot-sem-perfil", "boot-sem-photo-tag-ui", "boot-sem-post-more-menu", "boot-sem-qr-url", "boot-sem-render-comunidade", "boot-sem-render-topic", "boot-sem-report-flow", "boot-sem-storage-durability", "boot-sem-votacao", "boot-sem-vote-topic-screen", "boot-sem-vox-link-flow", "boot-sem-zap-modal-deps",
    "brand-gender-audit", "breakpoints-js-em", "cartao-post-sem-overlay-morto", "comunidade-sem-votacao", "csp",
    "dependencias-inventory", "depurple-paper", "dm-v2-assinada", "explode-sob-demanda", "f95-telas-offline", "higiene-caminhos-e-email", "i18n-pt-br", "internal-audit",
    "linked-accounts", "local-account-privacidade-menor", "local-wipe-bancos", "mesa-extras-sob-demanda", "mesa-nota-rascunho-sigilo",
    "mesa-offline-precache", "mesa-offline-raizes", "modal-esc-guarda", "modulos-medida", "project-map", "random-id-guard", "seg04-inventario-frase",
    "sem-nomes-de-terceiros", "shell-budget-grafo", "shell-offline-closure", "shell-reachability", "ui-jargao-telas", "helpers/offline-closure.mjs", "helpers/webrtc-peer-source.mjs",
  ]],
  ["client/js/render/", ["doc-04-honest-copy", "helpers/feed-render-source.mjs", "helpers/shell-render-source.mjs"]],
  ["client/js/app/", ["html-atributo-sem-escape", "helpers/inline-composer-source.mjs"]],
  ["client/js/dungeon/", ["diorama-orcamento", "subversus-seguranca-p0-mesa", "subversus-v4-camp-textos"]],
];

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

/** Caminho POSIX, relativo à raiz, de um import relativo escrito em `fromRel`. */
const resolveImport = (fromRel, spec) => path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));

/**
 * Lê os imports de cada teste de `tests/`.
 * @param {string} root Diretório raiz do repositório.
 * @returns {Map<string, Set<string>>} Teste (`tests/x.test.js`) para os caminhos que ele importa.
 */
function indexTestImports(root) {
  const testsDir = path.join(root, "tests");
  if (!fs.existsSync(testsDir)) return new Map();
  const files = fs.readdirSync(testsDir).filter((f) => f.endsWith(".test.js")).sort().map((f) => `tests/${f}`);
  return new Map(files.map((f) => {
    const body = stripComments(fs.readFileSync(path.join(root, f), "utf8"));
    return [f, new Set([...body.matchAll(SCRIPT_IMPORT)].map((m) => resolveImport(f, m[1])))];
  }));
}

/** Testes do índice que importam `target`. */
const testsImporting = (target, index) => [...index].filter(([, imports]) => imports.has(target)).map(([f]) => f);

/** Testes que importam um script `.mjs` ou têm o nome dele. */
function resolveTestsForScript(relFile, index) {
  const stem = path.basename(relFile, path.extname(relFile));
  const named = [...index.keys()].filter((f) => f === `tests/${stem}.test.js` || f.startsWith(`tests/${stem}-`));
  return [...named, ...testsImporting(relFile, index)];
}

/** Nomes de uma cláusula `{ a, b as c }`, `* as n` ou `d`: o nome local (`side` 1, em import) ou o de origem (`side` 0, em export). */
const clauseNames = (clause, side) => clause.replace(/[{}]/g, ",").split(",").map((part) => part.trim().split(/\s+as\s+/)).map((p) => p[side] ?? p[0]).filter(Boolean);

/**
 * Módulos que `body` reexporta: `export … from` e `import { x }` seguido de `export { x }`.
 * @param {string} rel Caminho POSIX do arquivo.
 * @param {string} body Texto sem comentários.
 * @returns {Set<string>} Caminhos POSIX relativos à raiz.
 */
function reexportedModules(rel, body) {
  const out = new Set([...body.matchAll(REEXPORT_FROM)].map((m) => resolveImport(rel, m[1])));
  const exported = new Set([...body.matchAll(LOCAL_EXPORT)].flatMap((m) => clauseNames(m[1], 0)));
  if (exported.size === 0) return out;
  for (const m of body.matchAll(STATIC_IMPORT)) {
    if (clauseNames(m[1], 1).some((name) => exported.has(name))) out.add(resolveImport(rel, m[2]));
  }
  return out;
}

/**
 * Mapeia cada módulo de `client/js/` para as fachadas que o reexportam diretamente.
 * @param {string} root Diretório raiz do repositório.
 * @returns {Map<string, string[]>}
 */
function indexFacades(root) {
  const facades = new Map();
  const dir = path.join(root, "client", "js");
  if (!fs.existsSync(dir)) return facades;
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    if (!name.endsWith(".js")) continue;
    const rel = `client/js/${toPosix(name)}`;
    const body = stripComments(fs.readFileSync(path.join(root, rel), "utf8"));
    for (const target of reexportedModules(rel, body)) facades.set(target, [...(facades.get(target) ?? []), rel]);
  }
  return facades;
}

/** Testes que importam o módulo ou uma fachada dele, em qualquer altura e sem teto. */
function resolveTestsThroughFacades(relFile, index, facades) {
  const seen = new Set([relFile]);
  for (const mod of seen) (facades.get(mod) ?? []).forEach((f) => seen.add(f));
  return [...seen].flatMap((mod) => testsImporting(mod, index));
}

/** Testes de `SWEEPS` que leem a pasta de `relFile` e existem no repositório. */
function resolveSweepTests(relFile, index) {
  const names = SWEEPS.filter(([prefix]) => relFile.startsWith(prefix)).flatMap(([, list]) => list);
  return names.flatMap((name) => (name.startsWith("helpers/") ? testsImporting(`tests/${name}`, index) : [`tests/${name}.test.js`])).filter((t) => index.has(t));
}

/**
 * Resolve os testes JS de um arquivo alterado.
 * @param {string} rel Caminho POSIX alterado.
 * @param {string} root Diretório raiz do repositório.
 * @param {{tests: Map<string, Set<string>>, facades: () => Map<string, string[]>}} index Índices do repositório.
 * @returns {string[]} Testes em `tests/`, com possíveis repetições.
 */
function resolveJsTests(rel, root, index) {
  const sweeps = resolveSweepTests(rel, index.tests);
  if (index.tests.has(rel)) return [rel, ...sweeps];
  if (rel.startsWith("client/js/") && rel.endsWith(".js")) {
    return [...resolveTestsForFile(rel, root), ...resolveTestsThroughFacades(rel, index.tests, index.facades()), ...sweeps];
  }
  if (rel.startsWith("scripts/") && rel.endsWith(".mjs")) return [...resolveTestsForScript(rel, index.tests), ...sweeps];
  if (rel.startsWith("tests/")) return [...testsImporting(rel, index.tests), ...sweeps];
  return sweeps;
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
  let facades;
  const index = { tests: indexTestImports(root), facades: () => (facades ??= indexFacades(root)) };
  for (const raw of changedFiles) {
    const rel = toPosix(raw);
    resolveJsTests(rel, root, index).forEach((t) => js.add(t));
    if (rel.startsWith("relay/") && rel.endsWith(".py")) resolveTestsForRelay(rel, root).forEach((t) => py.add(t));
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
