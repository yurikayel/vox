/**
 * @file PM-01: o gate do shell mede o grafo estático de módulos de `js/app.js` (quanto JavaScript o boot carrega) e o teto
 * é uma catraca "não piora" (o medido é menor ou igual ao teto; apertar o teto é um passo periódico). Um módulo trocado por `import()` continua no precache e só sai deste número. O grafo resolve
 * contra `client/`: um `import "../aviso/x.js"` de `client/js` entra na conta.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { analyzeShellBudget, DEFAULT_BUDGETS, estimateSlow3gTransfer, formatReport, parseCliArgs } from "../scripts/shell-budget-check.mjs";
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

test("o gate reprova módulo acima do teto, com a mensagem das duas saídas, e não reprova por bytes", () => {
  const dir = fixture(GRAFO);
  try {
    const g = measureStaticGraph(dir);
    const ok = analyzeShellBudget({ clientDir: dir, maxGraphModules: g.moduleCount });
    assert.deepEqual(ok.breaches.filter((b) => b.startsWith("Static boot graph")), [], "no teto, passa");
    const folgado = analyzeShellBudget({ clientDir: dir, maxGraphModules: g.moduleCount + 7 });
    assert.deepEqual(folgado.breaches.filter((b) => b.startsWith("Static boot graph")), [], "abaixo do teto também passa (catraca \"não piora\", não exata)");
    const over = analyzeShellBudget({ clientDir: dir, maxGraphModules: g.moduleCount - 1 });
    const msgs = over.breaches.filter((b) => b.startsWith("Static boot graph"));
    assert.equal(msgs.length, 1);
    assert.match(msgs[0], /modules 5 exceeds ceiling 4/);
    assert.match(msgs[0], /load it with import\(\); if it must be in the boot, raise the ceiling in DEFAULT_BUDGETS in this PR, with the reason/, "a mensagem diz as duas saídas");
    assert.equal(over.ok, false);
    assert.ok(!("maxGraphRawBytes" in over.budgets) && !("maxGraphGzipBytes" in over.budgets), "os bytes do grafo não têm teto");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("catraca: o grafo real cabe no teto de módulos (não piora; o teto não precisa ser exato); os bytes não têm teto", () => {
  const g = measureStaticGraph(REAL_CLIENT);
  assert.ok(g.moduleCount > 100, "o grafo real chega a centenas de módulos");
  assert.ok(g.moduleCount <= DEFAULT_BUDGETS.maxGraphModules, `o grafo do boot tem ${g.moduleCount} módulos e o teto é ${DEFAULT_BUDGETS.maxGraphModules}: carregue o módulo novo por import(); se ele precisa estar no boot, suba o teto em DEFAULT_BUDGETS neste PR, com o motivo`);
  assert.ok(g.rawBytes > 0 && g.gzipBytes > 0, "os bytes do grafo são medidos (informativos)");
  assert.deepEqual(Object.keys(DEFAULT_BUDGETS).filter((k) => /^maxGraph/.test(k)), ["maxGraphModules", "maxGraphDepth"], "só módulos e profundidade do grafo têm teto (os bytes entram no boot a frio)");
  assert.deepEqual(analyzeShellBudget().breaches.filter((b) => b.startsWith("Static boot graph")), []);
});

test("o relatório do CI e o JSON mostram o grafo (módulos com teto, bytes só informativos); a flag do teto de módulos é lida", () => {
  const report = analyzeShellBudget();
  assert.equal(report.staticGraph.entry, "js/app.js");
  assert.equal(report.budgets.maxGraphModules, DEFAULT_BUDGETS.maxGraphModules);
  assert.match(formatReport(report), /Static boot graph \(app\.js\): \d+ modules \(ceiling \d+\) \| Depth: \d+ \(ceiling \d+\) \| Raw: [^|]*\| Gzip: .*\(bytes are informational, no ceiling\)/);
  assert.doesNotMatch(formatReport(report), /Raw: [^|]*\(ceiling/, "os bytes não mostram teto");
  assert.deepEqual(parseCliArgs(["--max-graph-modules", "10"]), { json: false, maxGraphModules: 10 });
  assert.throws(() => parseCliArgs(["--max-graph-raw-bytes", "20"]), /Unknown CLI argument/, "os bytes do grafo não têm flag de teto");
  assert.throws(() => parseCliArgs(["--max-graph-modules", "0"]), /requires a positive integer/);
});

test("a profundidade do grafo é a menor distância de import estático (entrada = 0) e nomeia os módulos mais fundos", () => {
  const dir = fixture({ "app.js": 'import "./a.js";\nimport "./c.js";\n', "a.js": 'import "./b.js";\n', "b.js": 'import "./c.js";\nimport "./a.js";\n', "c.js": 'import "./d.js";\n', "d.js": "export const d = 1;\n" });
  try {
    const g = measureStaticGraph(dir);
    assert.equal(g.maxDepth, 2, "app -> a -> b (2) e app -> c -> d (2); b também importa c, mas c já está a 1; o ciclo a<->b não infla");
    assert.deepEqual(g.deepest, ["js/b.js", "js/d.js"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("o gate reprova profundidade acima do teto e o boot a frio acima do teto, e passa no teto", () => {
  const dir = fixture({ "app.js": 'import "./a.js";\n', "a.js": 'import "./b.js";\n', "b.js": 'import "./c.js";\n', "c.js": "export const c = 1;\n" });
  try {
    const g = measureStaticGraph(dir);
    const cold = analyzeShellBudget({ clientDir: dir }).coldBoot.slow3g.totalMs;
    const ok = analyzeShellBudget({ clientDir: dir, maxGraphDepth: g.maxDepth, maxColdBootMs: cold });
    assert.deepEqual(ok.breaches, [], "no teto, passa");
    const fundo = analyzeShellBudget({ clientDir: dir, maxGraphDepth: g.maxDepth - 1 });
    const depth = fundo.breaches.filter((b) => b.startsWith("Static boot graph depth"));
    assert.equal(depth.length, 1);
    assert.match(depth[0], /depth 3 exceeds ceiling 2 .*reached by js\/c\.js.*import\(\).*docs\/HARDENING\.md/);
    const lento = analyzeShellBudget({ clientDir: dir, maxColdBootMs: cold - 1 });
    assert.match(lento.breaches.join("\n"), new RegExp(`Cold boot Slow 3G ${cold} ms exceeds ceiling ${cold - 1} ms`));
    assert.equal(lento.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("o boot a frio inclui o grafo (RTTs + profundidade, bytes do boot crítico + grafo sem contar app.js duas vezes); o boot crítico sozinho o ignora", () => {
  const r = analyzeShellBudget();
  assert.equal(r.coldBoot.rtts, r.criticalBoot.slow3g.rtts + r.staticGraph.maxDepth);
  const app = r.criticalBoot.assets.find((a) => a.path === "js/app.js");
  assert.equal(r.coldBoot.gzipBytes, r.criticalBoot.gzipBytes + r.staticGraph.gzipBytes - app.gzipBytes);
  assert.ok(r.coldBoot.slow3g.totalMs > r.criticalBoot.slow3g.totalMs * 4, "o boot a frio é muito maior que o do index.html");
  assert.ok(r.staticGraph.maxDepth <= DEFAULT_BUDGETS.maxGraphDepth && r.coldBoot.slow3g.totalMs <= DEFAULT_BUDGETS.maxColdBootMs, "a catraca cobre o valor medido");
  assert.match(formatReport(r), /Depth: \d+ \(ceiling \d+\)/);
  assert.match(formatReport(r), /Cold boot Slow 3G .*ceiling \d+ ms/);
  assert.deepEqual(parseCliArgs(["--max-graph-depth", "7", "--max-cold-boot-ms", "9000"]), { json: false, maxGraphDepth: 7, maxColdBootMs: 9000 });
});

test("o teto do boot a frio tem folga realista: aguenta 8 KiB gzip a mais e não passa de 3% acima do medido", () => {
  const r = analyzeShellBudget();
  const comCrescimento = estimateSlow3gTransfer(r.coldBoot.gzipBytes + 8 * 1024, { rtts: r.coldBoot.rtts }).totalMs;
  assert.ok(comCrescimento <= DEFAULT_BUDGETS.maxColdBootMs, `8 KiB gzip a mais dão ${comCrescimento} ms e o teto é ${DEFAULT_BUDGETS.maxColdBootMs}: folga curta demais para variação de zlib e PR de texto/CSS`);
  assert.ok(DEFAULT_BUDGETS.maxColdBootMs <= r.coldBoot.slow3g.totalMs * 1.03, "o teto está folgado demais: aperte-o para perto do medido (catraca)");
});
