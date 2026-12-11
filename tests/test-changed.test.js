/**
 * @file Testes do seletor de testes afetados (`scripts/test-changed.mjs`).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs, resolveChangedTests } from "../scripts/test-changed.mjs";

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
