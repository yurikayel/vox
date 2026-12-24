#!/usr/bin/env node
/**
 * @file Régua de módulos do cliente (PM-01, ADR-035): o que o boot carrega, quais telas ele prende, quanto cada tela
 * puxa, que `import()` não poupa nada e que ciclos existem contando `import()`.
 *
 * Complementa `shell-budget-check.mjs`, que mede só o total do boot: aqui se vê **o que** tirar. Só a lista de telas no
 * boot reprova (`--check`): ela só desce, a partir de `scripts/boot-telas-debt.json`. O resto informa.
 * Tela que saiu do boot e ainda está na lista só gera aviso, para dois PRs em paralelo não se quebrarem.
 *
 * Uso: `node scripts/modulos-medida.mjs [--check|--json|--prune] [--client <pasta>]`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findCycles } from "./cycles-lib.mjs";
import { importSpecifiers, resolveSpecifier } from "./layers-lib.mjs";
import { GRAPH_ENTRY } from "./shell-graph.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEBT_FILE = path.join(ROOT, "scripts", "boot-telas-debt.json");

/** Arquivos de tela: `app/screens-*.js` e a tela do tópico, que tem outro nome. */
const SCREEN_RE = /^js\/app\/(screens-[\w-]+|community-topic-screen)\.js$/;

/**
 * Lista os módulos `.js` de uma pasta de `client/`, em ordem alfabética.
 * @param {string} clientDir Pasta `client`.
 * @param {string} rel Subpasta, relativa a `clientDir`.
 * @returns {string[]} Caminhos relativos a `clientDir`, com barras normais.
 */
function listModules(clientDir, rel) {
  const dir = path.join(clientDir, rel);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).map((f) => `${rel}/${String(f).split(path.sep).join("/")}`).filter((f) => f.endsWith(".js")).sort();
}

/**
 * Imports de cada módulo, separados em estáticos e em todos (com `import()`).
 * @param {string} clientDir Pasta `client`.
 * @param {string[]} modules Módulos a ler.
 * @returns {{ fixed: Map<string, string[]>, all: Map<string, string[]> }} Dois grafos: módulo → módulos importados.
 */
function readGraphs(clientDir, modules) {
  const known = new Set(modules);
  const graphs = { fixed: new Map(), all: new Map() };
  for (const rel of modules) {
    const code = fs.readFileSync(path.join(clientDir, rel), "utf8");
    for (const [name, dynamic] of [["fixed", false], ["all", true]]) {
      const targets = importSpecifiers(code, { dynamic }).map((s) => resolveSpecifier(rel, s));
      graphs[name].set(rel, [...new Set(targets.filter((t) => t !== rel && known.has(t)))].sort());
    }
  }
  return graphs;
}

/**
 * Módulos alcançados a partir de um, ele incluído, sobre o grafo já lido (reler o disco por tela custava segundos).
 * @param {Map<string, string[]>} graph Grafo de imports estáticos.
 * @param {string} entry Módulo de partida.
 * @returns {Set<string>}
 */
function closureOf(graph, entry) {
  const seen = new Set([entry]);
  for (const rel of seen) for (const dep of graph.get(rel) ?? []) seen.add(dep);
  return seen;
}

/**
 * Mede os módulos do cliente.
 * @param {string} clientDir Pasta `client`.
 * @returns {{ bootModules: number, bootScreens: string[], leakyLazy: string[], screenClosures: Record<string, { total: number, outsideBoot: number }>, dynamicCycles: string[][] }}
 *   `leakyLazy` são os alvos de `import()` que o boot já carrega; `outsideBoot` é o que a tela baixa a mais ao abrir.
 */
export function measureModules(clientDir) {
  const modules = [...listModules(clientDir, "js"), ...listModules(clientDir, "aviso")];
  const { fixed, all } = readGraphs(clientDir, modules);
  const boot = closureOf(fixed, GRAPH_ENTRY);
  const lazy = new Set(modules.flatMap((m) => all.get(m).filter((t) => !fixed.get(m).includes(t))));
  const screenClosures = {};
  for (const screen of modules.filter((m) => SCREEN_RE.test(m))) {
    const closure = [...closureOf(fixed, screen)];
    screenClosures[screen] = { total: closure.length, outsideBoot: closure.filter((m) => !boot.has(m)).length };
  }
  return {
    bootModules: boot.size,
    bootScreens: [...boot].filter((m) => SCREEN_RE.test(m)).sort(),
    leakyLazy: [...lazy].filter((m) => boot.has(m)).sort(),
    screenClosures,
    dynamicCycles: findCycles(all),
  };
}

/**
 * Compara as telas no boot com a lista conhecida.
 * @param {string[]} current Telas no boot agora.
 * @param {string[]} known Telas da lista versionada.
 * @returns {{ added: string[], removed: string[] }} `added` reprova; `removed` já pode sair da lista.
 */
export function compareBootScreens(current, known) {
  return { added: current.filter((s) => !known.includes(s)), removed: known.filter((s) => !current.includes(s)) };
}

/**
 * Texto do relatório.
 * @param {ReturnType<typeof measureModules>} m Medida.
 * @returns {string}
 */
function formatMeasure(m) {
  const closures = Object.entries(m.screenClosures).sort((a, b) => b[1].total - a[1].total);
  return [
    `Módulos no boot: ${m.bootModules}`,
    `Telas no boot (${m.bootScreens.length}): ${m.bootScreens.join(", ")}`,
    `import() que não poupa nada, porque o boot já carrega (${m.leakyLazy.length}): ${m.leakyLazy.join(", ")}`,
    `Ciclos contando import() (${m.dynamicCycles.length}): ${m.dynamicCycles.map((c) => `${c.length} módulos`).join(", ")}`,
    "Fechamento por tela (total / fora do boot):",
    ...closures.map(([screen, c]) => `  ${c.total} / ${c.outsideBoot}  ${screen}`),
  ].join("\n");
}

/**
 * Confere a catraca de telas no boot.
 * @param {string[]} current Telas no boot agora.
 * @returns {number} Código de saída: 1 se uma tela entrou no boot.
 */
function check(current) {
  const { added, removed } = compareBootScreens(current, JSON.parse(fs.readFileSync(DEBT_FILE, "utf8")).screens);
  if (removed.length) console.log(`Já saíram do boot; rode --prune para tirar da lista: ${removed.join(", ")}`);
  if (added.length === 0) return 0;
  console.error(`Tela nova no boot: ${added.join(", ")}. Abra com lazyModule em app/route.js; a lista só desce.`);
  return 1;
}

/**
 * Tira da lista versionada as telas que saíram do boot; nunca acrescenta.
 * @param {string[]} current Telas no boot agora.
 * @returns {void}
 */
function prune(current) {
  const debt = JSON.parse(fs.readFileSync(DEBT_FILE, "utf8"));
  debt.screens = debt.screens.filter((s) => current.includes(s));
  fs.writeFileSync(DEBT_FILE, `${JSON.stringify(debt, null, 2)}\n`);
}

/**
 * Ponto de entrada.
 * @param {string[]} argv Argumentos da linha de comando.
 * @returns {number} Código de saída.
 */
function main(argv) {
  const at = argv.indexOf("--client");
  const m = measureModules(at >= 0 ? path.resolve(argv[at + 1]) : path.join(ROOT, "client"));
  if (argv.includes("--check")) return check(m.bootScreens);
  if (argv.includes("--prune")) prune(m.bootScreens);
  console.log(argv.includes("--json") ? JSON.stringify(m, null, 2) : formatMeasure(m));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exit(main(process.argv.slice(2)));
