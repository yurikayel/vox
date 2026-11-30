/**
 * @file Testes do mutador AST mínimo para Tier A (PM-112).
 *
 * Cobre descoberta via AST (`espree`, sem regex), parse de diff/flags,
 * execução real em `os.tmpdir()` com mutantes mortos e sobreviventes,
 * restauração íntegra byte-a-byte e modo `--base` em repositório git temporário.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rodaNode, rodaGit, jsonDoFilho } from "./helpers/processo-filho.mjs";
import {
  aggregateReports,
  applyMutant,
  discoverMutants,
  evaluateGate,
  formatSummaryMarkdown,
  formatTextReport,
  isTierAFile,
  loadTierAPatterns,
  parseArgs,
  parseChangedLines,
  resolveTestsForFile,
  runFileMutation,
} from "../scripts/mutate-tier-a.mjs";
import * as mutador from "../scripts/mutate-tier-a.mjs";

// Pelo namespace: na base (sem a constante) o import nomeado quebraria o link do módulo e o arquivo todo ficaria inconclusivo.
const MAX_RESOLVED_TESTS = mutador.MAX_RESOLVED_TESTS;

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "mutate-tier-a.mjs");

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function writeFile(baseDir, relPath, content) {
  const full = path.join(baseDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
  return full;
}

function gitIn(cwd, ...args) {
  return rodaGit(cwd, ["-c", "core.autocrlf=false", ...args]);
}

test("PM-112 AST: descobre operadores binários, lógicos, if e booleanos sem tocar comentários/strings", () => {
  const sample = [
    '// comentario com === && true if (a < b)',
    'export const NOTE = "a === b && c > d || false";',
    "export function check(a, b, flag) {",
    "  if (a === b && flag == true) return a < b;",
    "  return a >= b || false;",
    "}",
  ].join("\n");
  const mutants = discoverMutants(sample);
  assert.ok(mutants.every((m) => m.line >= 4), "ignora comentários (L1) e strings literais (L2)");
  const pairs = mutants.map((m) => `${m.kind}:${m.original}->${m.replacement}`);
  assert.ok(pairs.includes("if-condition:a === b && flag == true->!(a === b && flag == true)"));
  assert.ok(pairs.includes("binary:===->!=="));
  assert.ok(pairs.includes("logical:&&->||"));
  assert.ok(pairs.includes("binary:==->!="));
  assert.ok(pairs.includes("boolean-literal:true->false"));
  assert.ok(pairs.includes("binary:<-> <=".replace(" ", "")));
  assert.ok(pairs.includes("binary:>=-> >".replace(" ", "")));
  assert.ok(pairs.includes("logical:||->&&"));
  assert.ok(pairs.includes("boolean-literal:false->true"));
});

test("PM-112 AST: aplica mutante com exatidão, respeita filtro de linhas/max e rejeita offset inválido", () => {
  const src = "export const ok = (x) => x > 10 && x !== 20;\n";
  const all = discoverMutants(src);
  assert.equal(all.length, 3);
  assert.equal(discoverMutants(src, { max: 2 }).length, 2);
  assert.equal(discoverMutants(src, { lines: new Set([99]) }).length, 0);
  const mutated = applyMutant(src, all[0]);
  assert.equal(mutated, "export const ok = (x) => x > 10 || x !== 20;\n");
  assert.throws(() => applyMutant("outro codigo", all[0]), /Offset inconsistente/);
});

test("PM-112 CLI/diff: parseArgs, Tier A, parseChangedLines e resolveTestsForFile", () => {
  const opts = parseArgs(["--file", "a.js", "--test", "t1.js", "--test", "t2.js", "--max", "5", "--json"]);
  assert.deepEqual(opts, { file: "a.js", tests: ["t1.js", "t2.js"], base: null, max: 5, timeoutMs: null, minScore: null, json: true, help: false });
  assert.equal(parseArgs(["--timeout", "1500"]).timeoutMs, 1500);
  assert.equal(parseArgs(["--base", "origin/develop", "--min-score", "70"]).minScore, 70);
  for (const bad of [["--min-score"], ["--min-score", ""], ["--min-score", "abc"], ["--min-score", "-1"], ["--min-score", "101"]]) {
    assert.throws(() => parseArgs(bad), /Valor inválido para --min-score/);
  }
  const patterns = loadTierAPatterns(ROOT);
  assert.equal(isTierAFile("client/js/sig-format.js", patterns), true);
  assert.equal(isTierAFile("client/js/identity/keys.js", patterns), true);
  assert.equal(isTierAFile("client/js/render/feed.js", patterns), false);
  const diff = [
    "+++ b/client/js/sig-format.js",
    "@@ -27,1 +27,2 @@",
    "+const x = 1;",
    "+const y = 2;",
  ].join("\n");
  assert.deepEqual([...parseChangedLines(diff).get("client/js/sig-format.js")], [27, 28]);
  assert.ok(resolveTestsForFile("client/js/sig-format.js", ROOT).includes("tests/sig-format.test.js"));
});

test("PM-112 resolução: módulo sem teste direto sobe pelos importadores (do mais próximo) até achar quem o exercita", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vox-resolve-"));
  const write = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  try {
    write("client/js/d/folha.js", "export const a = 1;\n");
    write("client/js/d/meio.js", 'import { a } from "./folha.js";\nexport const b = a;\n');
    write("client/js/d/topo.js", 'export const c = () => import("./meio.js");\n');
    write("client/js/d/solto.js", "export const s = 1;\n");
    write("tests/topo.test.js", 'import "../client/js/d/topo.js";\n');
    write("tests/outro.test.js", "// sem imports\n");
    assert.deepEqual(resolveTestsForFile("client/js/d/folha.js", root), ["tests/topo.test.js"], "folha → meio → topo (import dinâmico)");
    assert.deepEqual(resolveTestsForFile("client/js/d/meio.js", root), ["tests/topo.test.js"]);
    assert.deepEqual(resolveTestsForFile("client/js/d/solto.js", root), [], "sem importador nem teste: vazio");
    write("tests/meio.test.js", 'import "../client/js/d/meio.js";\n');
    assert.deepEqual(resolveTestsForFile("client/js/d/folha.js", root), ["tests/meio.test.js"], "para no nível mais próximo que tem teste");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  const sig = resolveTestsForFile("client/js/sig-format.js", ROOT);
  assert.ok(sig.includes("tests/sig-format.test.js"), "o teste por nome continua");
  assert.ok(sig.includes("tests/pm102-sigv2-gate.test.js"), "o teste de outro nome que importa o módulo entra");
});

test("PM-112 resolução: a união do teste por nome com os que importam o módulo, sem repetir nem contar texto", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vox-resolve-uniao-"));
  const write = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  try {
    write("client/js/d/mod.js", "export const a = 1;\n");
    write("tests/mod.test.js", 'import "../client/js/d/mod.js";\n');
    write("tests/mod-extra.test.js", 'import "../client/js/d/mod.js";\n');
    write("tests/outro-nome.test.js", 'import { a } from "../client/js/d/mod.js";\n');
    write("tests/dinamico.test.js", 'const m = await import("../client/js/d/mod.js");\n');
    write("tests/so-texto.test.js", '// cita client/js/d/mod.js só num comentário\nconsole.log("client/js/d/mod.js");\n');
    write("tests/nada.test.js", "// sem imports\n");
    write("tests/do-mutador.test.js", 'import "../client/js/d/mod.js";\nimport "../scripts/mutate-tier-a.mjs";\n');
    assert.deepEqual(
      resolveTestsForFile("client/js/d/mod.js", root),
      ["tests/dinamico.test.js", "tests/mod-extra.test.js", "tests/mod.test.js", "tests/outro-nome.test.js"],
      "nome (mod, mod-extra) + importadores (outro-nome, dinamico), cada um uma vez; o que só cita o caminho em texto fica fora",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("PM-112 resolução: com mais importadores que o teto entram os do nome e os menores, até MAX_RESOLVED_TESTS", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vox-resolve-teto-"));
  const write = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  try {
    write("client/js/d/mod.js", "export const a = 1;\n");
    write("tests/mod.test.js", 'import "../client/js/d/mod.js";\n'.padEnd(5000, " "));
    for (let i = 0; i < MAX_RESOLVED_TESTS + 5; i += 1) {
      write(`tests/imp-${String(i).padStart(2, "0")}.test.js`, 'import "../client/js/d/mod.js";\n'.padEnd(100 + i * 10, " "));
    }
    const tests = resolveTestsForFile("client/js/d/mod.js", root);
    assert.equal(tests.length, MAX_RESOLVED_TESTS, "no teto");
    assert.ok(tests.includes("tests/mod.test.js"), "o teste do nome fica mesmo sendo o maior");
    assert.ok(tests.includes("tests/imp-00.test.js") && !tests.includes(`tests/imp-${MAX_RESOLVED_TESTS + 4}.test.js`), "entram os menores, saem os maiores");
    write("tests/mod.test.js", 'import "../client/js/d/mod.js";\n');
    assert.equal(resolveTestsForFile("client/js/d/mod.js", root).length, MAX_RESOLVED_TESTS, "o do nome não gasta duas vagas quando também é dos menores");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("PM-112 gate: evaluateGate, formatTextReport e formatSummaryMarkdown cobrem noop, pass e fail", () => {
  assert.equal(evaluateGate({ total: 3, score: 66.7 }, null).status, "noop");
  assert.deepEqual(evaluateGate({ total: 0, score: null }, 70), {
    passed: true, status: "noop", minScore: 70, reason: "Nenhum mutante Tier A no diff.",
  });
  assert.equal(evaluateGate({ total: 3, score: 70 }, 70).passed, true);
  assert.equal(evaluateGate({ total: 3, score: 70 }, 70).status, "pass");
  const failed = evaluateGate({ total: 3, score: 66.7 }, 70);
  assert.equal(failed.passed, false);
  assert.equal(failed.status, "fail");
  assert.match(failed.reason, /66\.7% abaixo do piso mínimo de 70%/);

  const empty = aggregateReports("diff", []);
  assert.match(formatTextReport(empty, 70), /score: n\/a, min: 70%/);
  const mdEmpty = formatSummaryMarkdown(empty, 70);
  assert.match(mdEmpty, /^## Mutação Tier A \(PM-112\)\n/);
  assert.doesNotMatch(mdEmpty, /aviso/);
  assert.match(mdEmpty, /piso: \*\*70%\*\*, gate: \*\*NOOP\*\*/);

  const withSurvivor = {
    mode: "diff", total: 3, killed: 2, survived: 1, timeout: 0, score: 66.7, durationMs: 50,
    survivors: [{ location: "client/js/sig-format.js:2", kind: "binary", description: "< -> <=" }],
  };
  const mdFail = formatSummaryMarkdown(withSurvivor, 70);
  assert.match(mdFail, /gate: \*\*FAIL\*\*/);
  assert.match(mdFail, /\| `client\/js\/sig-format\.js:2` \| `binary` \| `< -> <=` \|/);
});

test("PM-112 execução real em tmpdir: mata mutante coberto, reporta sobrevivente e preserva hash do arquivo", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-pm112-unit-"));
  try {
    const modSrc = [
      "export function canSign(age, verified) {",
      "  if (age >= 18) return verified === true;",
      "  return false;",
      "}",
      "",
    ].join("\n");
    const testSrc = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { canSign } from "./mod.mjs";',
      'test("adulto verificado assina", () => {',
      "  assert.equal(canSign(25, true), true);",
      "  assert.equal(canSign(25, false), false);",
      "  assert.equal(canSign(10, true), false);",
      "});",
      "",
    ].join("\n");
    const modPath = writeFile(tmpDir, "mod.mjs", modSrc);
    writeFile(tmpDir, "mod.test.mjs", testSrc);
    const beforeHash = sha256(fs.readFileSync(modPath));

    const report = runFileMutation({ file: "mod.mjs", tests: ["mod.test.mjs"], cwd: tmpDir });
    const afterBuf = fs.readFileSync(modPath);
    assert.equal(sha256(afterBuf), beforeHash, "arquivo original permanece byte-a-byte idêntico");
    assert.equal(afterBuf.toString("utf8"), modSrc);
    assert.ok(report.killed >= 3, `esperado >= 3 mortos, obtido ${report.killed}`);
    assert.equal(report.survived, 1, "limite age >= 18 -> age > 18 sobrevive porque o teste só testa 25 e 10");
    assert.equal(report.survivors[0].line, 2);
    assert.equal(report.survivors[0].original, ">=");
    assert.equal(report.survivors[0].replacement, ">");

    const summary = aggregateReports("file", [report]);
    const text = formatTextReport(summary);
    assert.match(text, /Sobreviventes:/);
    assert.match(text, /mod\.mjs:2 \[binary\] >= -> >/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createGitDiffFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-pm112-diff-"));
  gitIn(dir, "init", "-q", "-b", "main");
  writeFile(dir, "package.json", '{"type":"module"}\n');
  writeFile(dir, ".github/CODEOWNERS", "/client/js/sig-format.js @owner\n");
  writeFile(dir, "client/js/sig-format.js", [
    "export function keep(a) { return a === 1; }",
    "export function changed(n) { return n >= 10; }",
    "",
  ].join("\n"));
  writeFile(dir, "client/js/render/feed.js", "export const feed = (x) => x === 1;\n");
  writeFile(dir, "tests/sig-format.test.js", [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import { keep, changed } from "../client/js/sig-format.js";',
    'test("cobre changed", () => {',
    "  assert.equal(keep(1), true);",
    "  assert.equal(changed(10), true);",
    "  assert.equal(changed(9), false);",
    "});",
    "",
  ].join("\n"));
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-q", "-m", "base");
  return { dir, baseSha: gitIn(dir, "rev-parse", "HEAD").trim() };
}

test("PM-112 CLI --json e --base: executa apenas linhas alteradas em módulo Tier A num repo git temporário", () => {
  const { dir, baseSha } = createGitDiffFixture();
  try {
    writeFile(dir, "client/js/sig-format.js", [
      "export function keep(a) { return a === 1; }",
      "export function changed(n) { return n >= 10 && n < 100; }",
      "",
    ].join("\n"));
    const run = rodaNode([SCRIPT, "--base", baseSha, "--json"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const parsed = jsonDoFilho(run, "mutate-tier-a --json");
    assert.equal(parsed.mode, "diff");
    assert.equal(parsed.total, 3, "muta apenas a linha 2 alterada (>=, &&, <), ignorando linha 1");
    assert.ok(parsed.killed >= 2);
    assert.equal(parsed.survived, 1, "n < 100 -> n <= 100 sobrevive sem teste de fronteira 100");
    assert.equal(parsed.survivors[0].location, "client/js/sig-format.js:2");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PM-112 CLI --base na árvore vazia (rodada semanal): diff de mais de 1 MiB não estoura o buffer e muta o Tier A inteiro", () => {
  const { dir } = createGitDiffFixture();
  try {
    const emptyTree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
    const filler = Array.from({ length: 60000 }, (_, i) => `export const filler${i} = ${i};`).join("\n");
    writeFile(dir, "client/js/render/dados-grandes.js", `${filler}\n`);
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-q", "-m", "arquivo grande");
    const sized = spawnSync("git", ["diff", "--unified=0", emptyTree, "--", "client/js/"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    assert.ok(sized.stdout.length > 1024 * 1024, "o diff passa de 1 MiB");
    const run = rodaNode([SCRIPT, "--base", emptyTree, "--json"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const parsed = jsonDoFilho(run, "mutate-tier-a --json");
    assert.equal(parsed.mode, "diff");
    assert.ok(parsed.total >= 2, "os mutantes do módulo Tier A entram, mesmo sem ele ter mudado no último commit");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PM-112 CLI --min-score: no-op sem diff Tier A encerra com 0 e grava summary", () => {
  const { dir, baseSha } = createGitDiffFixture();
  try {
    writeFile(dir, "client/js/render/feed.js", "export const feed = (x) => x === 1 && x > 0;\n");
    const summaryPath = path.join(dir, "step-summary.md");
    const run = rodaNode([SCRIPT, "--base", baseSha, "--min-score", "70", "--json"], {
      cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const parsed = jsonDoFilho(run, "mutate-tier-a --json");
    assert.equal(parsed.total, 0);
    assert.equal(parsed.score, null);
    assert.equal(parsed.gate.status, "noop");
    assert.match(fs.readFileSync(summaryPath, "utf8"), /gate: \*\*NOOP\*\*/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PM-112 CLI --min-score: aprova acima do piso (0) e reprova abaixo do piso (!= 0)", () => {
  const { dir, baseSha } = createGitDiffFixture();
  try {
    writeFile(dir, "client/js/sig-format.js", [
      "export function keep(a) { return a === 1; }",
      "export function changed(n) { return n >= 10 && n < 100; }",
      "",
    ].join("\n"));
    const passRun = rodaNode([SCRIPT, "--base", baseSha, "--min-score", "60", "--json"], {
      cwd: dir, encoding: "utf8",
    });
    assert.equal(passRun.status, 0, passRun.stdout + passRun.stderr);
    assert.equal(jsonDoFilho(passRun, "mutate-tier-a --json").gate.status, "pass");

    const summaryPath = path.join(dir, "step-summary-fail.md");
    const failRun = rodaNode([SCRIPT, "--base", baseSha, "--min-score", "70", "--json"], {
      cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
    assert.equal(failRun.status, 1, "score 66.7% < piso 70% deve falhar com código != 0");
    assert.equal(jsonDoFilho(failRun, "mutate-tier-a --json").gate.status, "fail");
    assert.match(failRun.stderr, /PM-112 gate reprovado:/);
    const summaryMd = fs.readFileSync(summaryPath, "utf8");
    assert.match(summaryMd, /gate: \*\*FAIL\*\*/);
    assert.match(summaryMd, /client\/js\/sig-format\.js:2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PM-112 resiliência: erro num arquivo Tier A fica isolado e não aborta os demais", () => {
  const { dir, baseSha } = createGitDiffFixture();
  try {
    writeFile(dir, ".github/CODEOWNERS", "/client/js/crypto-dm.js @owner\n/client/js/sig-format.js @owner\n");
    writeFile(dir, "client/js/crypto-dm.js", "export const dm = (x) => x === 1;\n");
    writeFile(dir, "tests/crypto-dm.test.js", 'import test from "node:test"; import assert from "node:assert/strict"; test("quebra", () => { assert.equal(1, 2); });\n');
    writeFile(dir, "client/js/sig-format.js", "export function keep(a) { return a === 1; }\nexport function changed(n) { return n >= 10 && n < 100; }\n");
    gitIn(dir, "add", "client/js/crypto-dm.js");
    const run = spawnSync(process.execPath, [SCRIPT, "--base", baseSha, "--json"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `modo informativo não pode abortar: ${run.stderr}`);
    const parsed = JSON.parse(run.stdout);
    assert.equal(parsed.errors.length, 1);
    assert.equal(parsed.errors[0].file, "client/js/crypto-dm.js");
    assert.ok(parsed.total >= 3 && parsed.killed >= 2, "sig-format.js ainda foi mutado após falha de crypto-dm.js");
    const gated = spawnSync(process.execPath, [SCRIPT, "--base", baseSha, "--min-score", "60", "--json"], { cwd: dir, encoding: "utf8" });
    assert.equal(gated.status, 1, "com --min-score, erro de arquivo reprova o gate");
    assert.equal(JSON.parse(gated.stdout).gate.status, "fail");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PM-112 resiliência: timeout adaptativo >= 30s por padrão e respeita --timeout explícito", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-pm112-timeout-"));
  try {
    writeFile(tmpDir, "mod.mjs", "export const ok = (x) => x === 1;\n");
    writeFile(tmpDir, "mod.test.mjs", 'import test from "node:test"; import assert from "node:assert/strict"; import { ok } from "./mod.mjs"; test("ok", () => { assert.equal(ok(1), true); assert.equal(ok(2), false); });\n');
    const adaptive = runFileMutation({ file: "mod.mjs", tests: ["mod.test.mjs"], cwd: tmpDir });
    assert.ok(adaptive.timeoutMs >= 30_000, `esperado timeout adaptativo >= 30000 ms, obtido ${adaptive.timeoutMs}`);
    const explicit = runFileMutation({ file: "mod.mjs", tests: ["mod.test.mjs"], cwd: tmpDir, timeoutMs: 15_000 });
    assert.equal(explicit.timeoutMs, 15_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
