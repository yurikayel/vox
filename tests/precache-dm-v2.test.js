/**
 * @file Regressão do boot offline da DM v2 assinada: os módulos do envelope v2 têm de estar no `SHELL_ASSETS`
 * em qualquer branch (o teste de fechamento só é estrito no corte), senão `app.js` não avalia offline.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSwList } from "../scripts/shell-closure-lib.mjs";

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const shell = new Set(readSwList(fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8"), "SHELL_ASSETS"));

test("o precache inclui os módulos da DM v2 assinada", () => {
  for (const asset of ["./js/identity/dm-signer.js", "./js/dm-envelope-v2.js"]) {
    assert.ok(shell.has(asset), `${asset} fora do SHELL_ASSETS`);
    assert.ok(fs.existsSync(path.join(clientRoot, asset)), `${asset} não existe em disco`);
  }
});
