/**
 * @file Testes do seletor de testes afetados (`scripts/test-changed.mjs`).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripComments } from "../scripts/mutate-tier-a-resolve.mjs";
import { parseArgs, resolveChangedTests, SWEEPS } from "../scripts/test-changed.mjs";

/**
 * Cria um repositório mínimo temporário com arquivos para testar a resolução.
 * @param {Record<string, string>} files Mapa de caminho relativo para conteúdo.
 * @returns {string} Caminho absoluto da pasta temporária.
 */
function makeFixtureRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-test-changed-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

test("parseArgs: lê flags --base, --files, --dry-run e --json", () => {
  assert.deepEqual(parseArgs([]), { base: "origin/develop", files: null, dryRun: false, json: false });
  assert.deepEqual(parseArgs(["--base", "main", "--files", "a.js, b.js", "--dry-run", "--json"]), {
    base: "main",
    files: ["a.js", "b.js"],
    dryRun: true,
    json: true,
  });
});

test("resolveChangedTests: inclui testes alterados diretamente e ignora arquivos inexistentes", () => {
  const root = makeFixtureRepo({ "tests/alpha.test.js": "import test from 'node:test';" });
  try {
    const res = resolveChangedTests(["tests/alpha.test.js", "tests/apagado.test.js"], root);
    assert.deepEqual(res, { jsTests: ["tests/alpha.test.js"], pyTests: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChangedTests: resolve módulos de client/js por nome e por import", () => {
  const root = makeFixtureRepo({
    "client/js/foo.js": "export const x = 1;",
    "tests/foo.test.js": "import { x } from '../client/js/foo.js';",
    "tests/consumidor.test.js": "import { x } from '../client/js/foo.js';",
    "tests/nao-relacionado.test.js": "export const y = 2;",
  });
  try {
    const res = resolveChangedTests(["client/js/foo.js"], root);
    assert.deepEqual(res, { jsTests: ["tests/consumidor.test.js", "tests/foo.test.js"], pyTests: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChangedTests: resolve scripts/*.mjs e relay/*.py sem duplicar", () => {
  const root = makeFixtureRepo({
    "scripts/meu-script.mjs": "export const ok = true;",
    "tests/meu-script.test.js": "import { ok } from '../scripts/meu-script.mjs';",
    "tests/outro.test.js": "import { ok } from '../scripts/meu-script.mjs';",
    "relay/server.py": "def run(): pass",
    "relay/test_server.py": "import unittest",
  });
  try {
    const res = resolveChangedTests(["scripts/meu-script.mjs", "relay/server.py", "relay/test_server.py"], root);
    assert.deepEqual(res, {
      jsTests: ["tests/meu-script.test.js", "tests/outro.test.js"],
      pyTests: ["relay/test_server.py"],
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChangedTests: sobe pelas fachadas que reexportam o módulo, em qualquer altura e forma", () => {
  const root = makeFixtureRepo({
    "client/js/miolo.js": "export const x = 1; export const y = 2;",
    "client/js/fachada.js": 'export { x } from "./miolo.js";',
    "client/js/topo.js": 'export * from "./fachada.js";',
    "client/js/importa-exporta.js": 'import { y as z } from "./miolo.js";\nz();\nexport {\n  z,\n};',
    "client/js/so-usa.js": 'import { x } from "./miolo.js";\nexport const w = x;',
    "tests/miolo.test.js": 'import { x } from "../client/js/miolo.js";',
    "tests/pelo-topo.test.js": 'import { x } from "../client/js/topo.js";',
    "tests/pela-dupla.test.js": 'const { z } = await import("../client/js/importa-exporta.js");',
    "tests/so-usa.test.js": 'import { w } from "../client/js/so-usa.js";',
  });
  try {
    const { jsTests } = resolveChangedTests(["client/js/miolo.js"], root);
    assert.deepEqual(jsTests, ["tests/miolo.test.js", "tests/pela-dupla.test.js", "tests/pelo-topo.test.js"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChangedTests: não corta quem importa o módulo no teto do mutador", () => {
  const importers = Array.from({ length: 15 }, (_, i) => `tests/uso-${String(i).padStart(2, "0")}.test.js`);
  const root = makeFixtureRepo({
    "client/js/foo.js": "export const x = 1;",
    ...Object.fromEntries(importers.map((f) => [f, 'import { x } from "../client/js/foo.js";'])),
  });
  try {
    assert.deepEqual(resolveChangedTests(["client/js/foo.js"], root).jsTests, importers);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChangedTests: no repositório, acha os testes que ficavam de fora", () => {
  const de = (f) => resolveChangedTests([f]).jsTests;
  assert.ok(de("client/js/render/shell-layout.js").includes("tests/cov-t7-shell-screens.test.js"), "pela fachada render/shell.js");
  assert.ok(de("client/js/render/shell-layout.js").includes("tests/shell-brand.test.js"), "pelo ajudante que lê a pasta render/");
  assert.ok(de("tests/csp.test.js").includes("tests/sem-esperas-fixas.test.js"), "teste alterado passa pelos varredores de tests/");
  assert.ok(de("tests/helpers/sleep-ast.js").includes("tests/sem-esperas-fixas.test.js"), "ajudante alterado chama quem o importa");
});

/** Listam pasta, mas não `client/js`, `tests/`, `scripts/` nem `e2e/`: folhas de estilo, imagens, vendor, workflows ou pasta temporária. */
const FORA_DA_LISTA = new Set(["deps-inventory-sri", "frase-do-dia", "media-queries-em", "release-line-changelog", "smoke-pos-deploy-workflow", "ui-state-card", "helpers/css-tema.js"]);
/** Chamam script que lista pasta, mas só sobre pasta temporária, com a lista passada pelo teste, fora das quatro pastas ou só citando o nome dele. */
const SCRIPT_SEM_VARRER = new Set(["docs-audit-alcancabilidade", "docs-audit-orfaos", "legal-compliance-audit", "mutate-tier-a-resolve", "secrets-audit", "sync-shell-assets"]);
const LISTA_PASTA = /readdirSync|globSync|ls-files|os\.walk|\.r?glob\(|iterdir|listdir|scandir/;
/** Percorre o grafo de imports do app: um import novo em qualquer módulo pode reprovar o teste. */
const SEGUE_IMPORTS = /\b(?:staticModules|measureStaticGraph|measureModules|requiredAssets)\(/;

/**
 * Scripts de `scripts/` que um teste importa ou executa, com os que eles importam por sua vez.
 * @param {string} texto Conteúdo do teste, sem comentários.
 * @param {Map<string, string>} scripts Nome do arquivo para o conteúdo, sem comentários.
 * @returns {string[]} Nomes dos arquivos.
 */
function scriptsDoTeste(texto, scripts) {
  const citados = (corpo, regra) => [...corpo.matchAll(regra)].map((m) => m[1]).filter((nome) => scripts.has(nome));
  const vistos = new Set(citados(texto, /["'`/]([\w-]+\.(?:mjs|py))["'`]/g));
  for (const nome of vistos) citados(scripts.get(nome), /(?:from|import)\s*\(?\s*["']\.\/([\w-]+\.mjs)["']/g).forEach((n) => vistos.add(n));
  return [...vistos];
}

test("SWEEPS: todo teste ou ajudante que lista uma pasta, por si ou por um script, está na lista ou tem exceção escrita", () => {
  const dir = import.meta.dirname;
  const ler = (...partes) => stripComments(fs.readFileSync(path.join(dir, ...partes), "utf8"));
  const pasta = path.join(dir, "..", "scripts");
  const scripts = new Map(fs.readdirSync(pasta).filter((f) => /\.(?:mjs|py)$/.test(f)).map((f) => [f, ler("..", "scripts", f)]));
  const listados = new Set(SWEEPS.flatMap(([, nomes]) => nomes));
  const nomes = fs.readdirSync(dir).filter((f) => f.endsWith(".test.js")).concat(fs.readdirSync(path.join(dir, "helpers")).filter((f) => /\.m?js$/.test(f)).map((f) => `helpers/${f}`));
  const faltam = nomes.flatMap((f) => {
    const nome = f.replace(/\.test\.js$/, "");
    if (listados.has(nome)) return [];
    const texto = ler(f);
    if ((LISTA_PASTA.test(texto) && !FORA_DA_LISTA.has(nome)) || SEGUE_IMPORTS.test(texto)) return [nome];
    const por = scriptsDoTeste(texto, scripts).filter((s) => LISTA_PASTA.test(scripts.get(s)));
    return por.length > 0 && !SCRIPT_SEM_VARRER.has(nome) && !FORA_DA_LISTA.has(nome) ? [`${nome} (por ${por.join(", ")})`] : [];
  });
  assert.deepEqual(faltam, [], "inclua em SWEEPS (scripts/test-changed.mjs) com a pasta que ele lê");
});
