/**
 * @file Modo do `mesa-offline-precache.test.js` de ponta a ponta: o arquivo de teste roda num processo à parte, sobre uma cópia
 * do `client/sw.js` sem um módulo da mesa. Em PR para `develop` o processo sai com 0 (só informa); com
 * `VOX_STRICT_OFFLINE_CLOSURE=1` ou em PR para `main` sai com 1.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const FALTANTE = '  "./js/dungeon/canvas-input.js",\n';

/**
 * Monta uma árvore temporária com o teste copiado, `scripts/`, `client/js` e `client/css` ligados aos reais e um `sw.js` incompleto.
 * @returns {string} Pasta criada.
 */
function arvoreSemUmModulo() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "mesa-modo-"));
  fs.mkdirSync(path.join(dir, "tests"));
  fs.mkdirSync(path.join(dir, "client"));
  for (const f of ["mesa-offline-precache.test.js", "setup.js"]) fs.copyFileSync(path.join(here, f), path.join(dir, "tests", f));
  fs.cpSync(path.join(here, "helpers"), path.join(dir, "tests", "helpers"), { recursive: true });
  fs.symlinkSync(path.join(root, "scripts"), path.join(dir, "scripts"), "junction");
  for (const sub of ["js", "css"]) fs.symlinkSync(path.join(root, "client", sub), path.join(dir, "client", sub), "junction");
  const sw = fs.readFileSync(path.join(root, "client", "sw.js"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(sw.includes(FALTANTE), "o módulo de exemplo está no SHELL_ASSETS real");
  fs.writeFileSync(path.join(dir, "client", "sw.js"), sw.replace(FALTANTE, ""));
  return dir;
}

/**
 * Roda o teste copiado com o ambiente dado, sem herdar variáveis de CI nem o contexto do executor de testes.
 * @param {string} dir Árvore temporária.
 * @param {Record<string, string>} extra Variáveis que definem o modo.
 * @returns {number|null} Código de saída.
 */
function rodar(dir, extra) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GITHUB_|HEAD_REF$|VOX_STRICT_|NODE_TEST_CONTEXT$)/.test(k)));
  return spawnSync(process.execPath, ["--test", path.join("tests", "mesa-offline-precache.test.js")], { cwd: dir, env: { ...env, ...extra }, encoding: "utf8" }).status;
}

test("módulo da mesa fora do SHELL_ASSETS: PR para develop só informa; corte e PR para main reprovam", () => {
  const dir = arvoreSemUmModulo();
  try {
    assert.equal(rodar(dir, { GITHUB_BASE_REF: "develop", GITHUB_HEAD_REF: "feat/modulo-novo" }), 0, "em PR para develop o teste da mesa não falha");
    assert.equal(rodar(dir, { GITHUB_BASE_REF: "develop", GITHUB_HEAD_REF: "feat/modulo-novo", VOX_STRICT_OFFLINE_CLOSURE: "1" }), 1, "a variável de controle reprova");
    assert.equal(rodar(dir, { GITHUB_BASE_REF: "main", GITHUB_HEAD_REF: "develop" }), 1, "PR para main reprova");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
