/**
 * @file Gerador do `SHELL_ASSETS` (F95): só acrescenta o que falta, no fim e em ordem alfabética, sem reordenar nem
 * remover, é idempotente e respeita o fim de linha do arquivo; o `release_line.py` o chama no corte (e o
 * `--metadata-only` não mexe no `client/sw.js`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { addMissingAssets, main } from "../scripts/sync-shell-assets.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const SW = `const CACHE_NAME = "vox-pwa-v0";

const SHELL_ASSETS = [
  "./",

  "./index.html",
  "./js/zeta.js",
  "./js/alfa.js",
];

const UNPLUGGED_MODULES = [
  "./js/labs/parado/x.js",
];
`;

test("acrescenta o que falta no fim da lista, em ordem alfabética, sem reordenar nem remover", () => {
  const { source, added } = addMissingAssets(SW, ["./", "./js/zeta.js", "./js/beta.js", "./css/a.css", "./js/alfa.js"]);
  assert.deepEqual(added, ["./css/a.css", "./js/beta.js"]);
  assert.deepEqual(readSwList(source, "SHELL_ASSETS"), ["./", "./index.html", "./js/zeta.js", "./js/alfa.js", "./css/a.css", "./js/beta.js"]);
});

test("não toca no resto do arquivo: CACHE_NAME e UNPLUGGED_MODULES ficam como estavam", () => {
  const { source } = addMissingAssets(SW, ["./js/novo.js"]);
  assert.match(source, /const CACHE_NAME = "vox-pwa-v0";/);
  assert.deepEqual(readSwList(source, "UNPLUGGED_MODULES"), ["./js/labs/parado/x.js"]);
  assert.ok(source.endsWith("];\n"));
});

test("é idempotente: sem nada faltando devolve o mesmo texto; rodar duas vezes não muda a segunda", () => {
  const sem = addMissingAssets(SW, ["./", "./index.html"]);
  assert.equal(sem.source, SW);
  assert.deepEqual(sem.added, []);
  const uma = addMissingAssets(SW, ["./js/novo.js"]).source;
  const duas = addMissingAssets(uma, ["./js/novo.js"]);
  assert.equal(duas.source, uma);
  assert.deepEqual(duas.added, []);
});

test("respeita o fim de linha CRLF do arquivo", () => {
  const crlf = SW.replace(/\n/g, "\r\n");
  const { source } = addMissingAssets(crlf, ["./js/novo.js"]);
  assert.equal(source.replace(/\r\n/g, "").includes("\n"), false, "nenhum \\n solto num arquivo CRLF");
  assert.ok(source.includes('  "./js/novo.js",\r\n];'));
});

test("sem SHELL_ASSETS no texto, falha em vez de escrever errado", () => {
  assert.throws(() => addMissingAssets("const CACHE_NAME = 'x';", ["./a.js"]), /SHELL_ASSETS precisa existir/);
});

test("o release_line.py fecha o SHELL_ASSETS no corte e o --metadata-only não mexe no sw.js", () => {
  const py = fs.readFileSync(path.join(raiz, "scripts", "release_line.py"), "utf8");
  assert.match(py, /sync-shell-assets\.mjs", "--write"/);
  assert.match(py, /if not args\.metadata_only and not args\.no_sync_shell:\s*\n\s*sync_shell_assets\(\)/);
});

test("main: --check sai com 1 se falta, --write grava, --check seguinte sai com 0; sem argumento sai com 2", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-sync-"));
  const sw = path.join(dir, "sw.js");
  fs.writeFileSync(path.join(dir, "index.html"), '<script type="module" src="js/app.js"></script>');
  fs.mkdirSync(path.join(dir, "js"));
  fs.writeFileSync(path.join(dir, "js", "app.js"), 'import "./dentro.js";');
  fs.writeFileSync(path.join(dir, "js", "dentro.js"), "");
  fs.writeFileSync(sw, SW);
  const silencia = (fn) => {
    const log = console.log;
    const err = console.error;
    console.log = () => {};
    console.error = () => {};
    try {
      return fn();
    } finally {
      console.log = log;
      console.error = err;
    }
  };
  try {
    assert.equal(silencia(() => main([], { client: dir, sw })), 2, "sem --check nem --write");
    assert.equal(silencia(() => main(["--check"], { client: dir, sw })), 1, "falta ./js/app.js e ./js/dentro.js");
    assert.equal(fs.readFileSync(sw, "utf8"), SW, "--check não grava");
    assert.equal(silencia(() => main(["--write"], { client: dir, sw })), 0);
    assert.deepEqual(readSwList(fs.readFileSync(sw, "utf8"), "SHELL_ASSETS").slice(-2), ["./js/app.js", "./js/dentro.js"]);
    assert.equal(silencia(() => main(["--check"], { client: dir, sw })), 0, "depois do --write o --check passa");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
