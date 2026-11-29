/**
 * @file PM-01: o gate do shell mede o grafo estático de módulos de `js/app.js` (quanto JavaScript o boot carrega) e o teto
 * é uma catraca que só desce. Um módulo trocado por `import()` continua no precache e só sai deste número. O grafo resolve
 * contra `client/`: um `import "../aviso/x.js"` de `client/js` entra na conta.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { analyzeShellBudget, DEFAULT_BUDGETS, formatReport, parseCliArgs } from "../scripts/shell-budget-check.mjs";
import { measureStaticGraph } from "../scripts/shell-graph.mjs";

const REAL_CLIENT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

/** Cria um `client/` mínimo com sw, index e os módulos dados (relativos a `js/`). */
function fixture(modules) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grafo-"));
  fs.mkdirSync(path.join(dir, "js"), { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), '<script type="module" src="js/app.js"></script>\n');
  fs.writeFileSync(path.join(dir, "sw.js"), 'const SHELL_ASSETS = ["./index.html", "./js/app.js"];\n');
  for (const [rel, code] of Object.entries(modules)) {
    const file = path.join(dir, "js", rel); // `../aviso/x.js` cai em `client/aviso/x.js`, fora de `client/js`
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, code);
  }
  return dir;
}

const GRAFO = {
  "app.js": 'import { a } from "./a.js";\nexport { c } from "./c.js";\nconst lazy = () => import("./lazy.js");\nimport "./nao-existe.js";\nimport { fora } from "../aviso/fora.js";\nimport "../../fora-de-client.js";\n',
  "a.js": 'import { b } from "./b.js";\nexport const a = b;\n',
  "b.js": 'import { a } from "./a.js";\nexport const b = a;\n',
  "c.js": "export const c = 1;\n",
  "../aviso/fora.js": "export const fora = 1;\n",
  "lazy.js": 'import "./so-do-lazy.js";\nexport const lazy = 1;\n',
  "so-do-lazy.js": "export const x = 1;\n",
};

test("o grafo segue import estático e reexportação, inclusive de fora de client/js; ignora import(), ciclo e arquivo ausente", () => {
  const dir = fixture(GRAFO);
  try {
    let g;
    assert.doesNotThrow(() => { g = measureStaticGraph(dir); }, "o percurso termina (módulo visitado não volta)");
    assert.equal(g.moduleCount, 5, "app, a, b, c e aviso/fora.js; o lazy, o que só ele puxa e o que sai de client/ ficam de fora");
    const doBoot = ["app.js", "a.js", "b.js", "c.js", "../aviso/fora.js"].map((f) => fs.readFileSync(path.join(dir, "js", f)));
    assert.equal(g.rawBytes, doBoot.reduce((n, buf) => n + buf.length, 0));
    assert.equal(g.gzipBytes, doBoot.reduce((n, buf) => n + zlib.gzipSync(buf).length, 0));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("virar import() tira o módulo do grafo e acrescentar import estático o põe", () => {
  const dir = fixture(GRAFO);
  try {
    fs.writeFileSync(path.join(dir, "js", "app.js"), 'import { a } from "./a.js";\nimport "./lazy.js";\n');
    assert.equal(measureStaticGraph(dir).moduleCount, 5, "app, a, b, c... não: só app, a, b, lazy e so-do-lazy entram");
    fs.writeFileSync(path.join(dir, "js", "app.js"), 'const a = () => import("./a.js");\n');
    assert.equal(measureStaticGraph(dir).moduleCount, 1, "só o app.js");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("o gate reprova módulo, bytes brutos e bytes comprimidos acima do teto, cada um com a sua mensagem", () => {
  const dir = fixture(GRAFO);
  try {
    const g = measureStaticGraph(dir);
    const ok = analyzeShellBudget({ clientDir: dir, maxGraphModules: g.moduleCount, maxGraphRawBytes: g.rawBytes, maxGraphGzipBytes: g.gzipBytes });
    assert.deepEqual(ok.breaches.filter((b) => b.startsWith("Static boot graph")), [], "no teto, passa");
    const over = analyzeShellBudget({ clientDir: dir, maxGraphModules: g.moduleCount - 1, maxGraphRawBytes: g.rawBytes - 1, maxGraphGzipBytes: g.gzipBytes - 1 });
    const msgs = over.breaches.filter((b) => b.startsWith("Static boot graph"));
    assert.equal(msgs.length, 3);
    assert.match(msgs[0], /modules 5 exceeds ceiling 4/);
    assert.match(msgs[1], /raw \d+ B exceeds ceiling \d+ B/);
    assert.match(msgs[2], /gzip \d+ B exceeds ceiling \d+ B/);
    for (const m of msgs) assert.match(m, /load it with import\(\); if it must be in the boot, raise the ceiling in DEFAULT_BUDGETS in this PR, with the reason/, "a mensagem diz as duas saídas");
    assert.equal(over.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("catraca: o teto é o medido hoje (módulos exato, bytes com folga curta) e o grafo real cabe nele", () => {
  const g = measureStaticGraph(REAL_CLIENT);
  assert.ok(g.moduleCount > 100, "o grafo real chega a centenas de módulos");
  assert.equal(DEFAULT_BUDGETS.maxGraphModules, g.moduleCount, "o teto de módulos é o medido: baixe-o no PR que corta um módulo do boot; se um módulo novo precisa estar no boot, suba o teto em DEFAULT_BUDGETS neste PR, com o motivo");
  assert.ok(g.rawBytes <= DEFAULT_BUDGETS.maxGraphRawBytes, `raw ${g.rawBytes} > teto`);
  assert.ok(g.gzipBytes <= DEFAULT_BUDGETS.maxGraphGzipBytes, `gzip ${g.gzipBytes} > teto`);
  assert.ok(DEFAULT_BUDGETS.maxGraphRawBytes - g.rawBytes < 10_000, "teto de bytes brutos folgado demais: baixe-o");
  assert.ok(DEFAULT_BUDGETS.maxGraphGzipBytes - g.gzipBytes < 10_000, "teto de bytes comprimidos folgado demais: baixe-o");
  assert.deepEqual(analyzeShellBudget().breaches.filter((b) => b.startsWith("Static boot graph")), []);
});

test("o relatório do CI e o JSON mostram o grafo e os tetos; as flags dos tetos são lidas", () => {
  const report = analyzeShellBudget();
  assert.equal(report.staticGraph.entry, "js/app.js");
  assert.equal(report.budgets.maxGraphModules, DEFAULT_BUDGETS.maxGraphModules);
  assert.match(formatReport(report), /Static boot graph \(app\.js\): \d+ modules \(ceiling \d+\) \| Raw: .*\(ceiling .*\) \| Gzip: .*\(ceiling /);
  assert.deepEqual(parseCliArgs(["--max-graph-modules", "10", "--max-graph-raw-bytes", "20", "--max-graph-gzip-bytes", "30"]), { json: false, maxGraphModules: 10, maxGraphRawBytes: 20, maxGraphGzipBytes: 30 });
  assert.throws(() => parseCliArgs(["--max-graph-modules", "0"]), /requires a positive integer/);
});
