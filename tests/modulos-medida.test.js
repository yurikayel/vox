/**
 * @file PM-01: régua de módulos (`scripts/modulos-medida.mjs`). Trava a lista de telas presas no boot, que só desce, e
 * confere a medida (boot, fechamento por tela, `import()` que não poupa nada, ciclos contando `import()`) em um cliente mínimo.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { compareBootScreens, measureModules } from "../scripts/modulos-medida.mjs";
import { measureStaticGraph } from "../scripts/shell-graph.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT = path.join(ROOT, "client");
const DEBT = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "boot-telas-debt.json"), "utf8")).screens;

/** Cria um `client/` mínimo com os módulos dados (relativos a `js/`) e o apaga no fim do teste. */
function fixture(t, modules) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "medida-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, code] of Object.entries(modules)) {
    fs.mkdirSync(path.dirname(path.join(dir, "js", rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, "js", rel), code);
  }
  return dir;
}

const CLIENTE = {
  "app.js": 'import "./app/route.js";\nimport "./app/init.js";\n',
  "app/route.js": 'import "./screens-home.js";\nconst a = () => import("./screens-compose.js");\nconst b = () => import("./screens-raro.js");\n',
  "app/init.js": 'import "./screens-compose.js";\n',
  "app/screens-home.js": 'import "../base.js";\n',
  "app/screens-compose.js": "export const c = 1;\n",
  "app/screens-raro.js": 'import "../so-do-raro.js";\nconst volta = () => import("./route.js");\n',
  "base.js": "export const b = 1;\n",
  "so-do-raro.js": "export const r = 1;\n",
};

test("mede boot, telas presas, import() que não poupa e fechamento por tela", (t) => {
  const m = measureModules(fixture(t, CLIENTE));
  assert.equal(m.bootModules, 6);
  assert.deepEqual(m.bootScreens, ["js/app/screens-compose.js", "js/app/screens-home.js"]);
  assert.deepEqual(m.leakyLazy, ["js/app/route.js", "js/app/screens-compose.js"], "a tela é aberta por import(), mas init.js a prende no boot");
  assert.deepEqual(m.screenClosures["js/app/screens-raro.js"], { total: 2, outsideBoot: 2 });
  assert.deepEqual(m.screenClosures["js/app/screens-home.js"], { total: 2, outsideBoot: 0 });
});

test("conta o ciclo que só existe por causa de um import()", (t) => {
  assert.deepEqual(measureModules(fixture(t, CLIENTE)).dynamicCycles, [["js/app/route.js", "js/app/screens-raro.js"]]);
});

test("a catraca reprova tela nova no boot e só avisa da que saiu", () => {
  assert.deepEqual(compareBootScreens(["a", "b"], ["a", "c"]), { added: ["b"], removed: ["c"] });
});

test("nenhuma tela nova entrou no boot, e a medida é a mesma do gate do shell", () => {
  const m = measureModules(CLIENT);
  assert.deepEqual(compareBootScreens(m.bootScreens, DEBT).added, [], "tela nova no boot: abra com lazyModule em app/route.js; a lista de scripts/boot-telas-debt.json só desce");
  assert.equal(m.bootModules, measureStaticGraph(CLIENT).moduleCount);
});

test("CLI: --check sai com 0 no repositório e com 1 quando uma tela entra no boot", (t) => {
  const run = (client) => spawnSync(process.execPath, [path.join(ROOT, "scripts", "modulos-medida.mjs"), "--check", "--client", client], { encoding: "utf8" });
  assert.equal(run(CLIENT).status, 0);
  const novo = run(fixture(t, { "app.js": 'import "./app/screens-inventada.js";\n', "app/screens-inventada.js": "export const x = 1;\n" }));
  assert.equal(novo.status, 1);
  assert.match(novo.stderr, /screens-inventada\.js/);
});
