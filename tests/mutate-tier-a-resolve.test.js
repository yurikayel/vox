/**
 * @file Resolução dos testes de cada módulo Tier A e orçamento de tempo do modo `--base` do mutador (PM-112): a união dos
 * testes pelo nome com os que importam o módulo (sem repetir, sem contar texto, comentário nem teste do mutador), o teto,
 * e o que o orçamento de tempo deixa de medir (sai como "não medido" e não reprova o gate).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rodaNode, rodaGit, jsonDoFilho } from "./helpers/processo-filho.mjs";
import { aggregateReports, evaluateGate, formatSummaryMarkdown, formatTextReport, parseArgs, runFileMutation } from "../scripts/mutate-tier-a.mjs";
import { DEFAULT_DIFF_BUDGET_MS, diffDeadline, unmeasuredNote } from "../scripts/mutate-tier-a-resilience.mjs";
import * as resolvedor from "../scripts/mutate-tier-a-resolve.mjs";

const { MAX_RESOLVED_TESTS, resolveTestsForFile, stripComments } = resolvedor;
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "mutate-tier-a.mjs");

/** Escreve `content` em `baseDir/relPath`, criando as pastas. */
function writeFile(baseDir, relPath, content) {
  const full = path.join(baseDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
  return full;
}

/** Roda o git no repositório temporário, sem conversão de fim de linha. */
function gitIn(cwd, ...args) {
  return rodaGit(cwd, ["-c", "core.autocrlf=false", ...args]);
}

/** Raiz temporária com `client/js/d/mod.js` e um `write(rel, body)` para os testes; `limpa()` apaga tudo. */
function raizTemporaria(prefixo) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  const write = (rel, body) => writeFile(root, rel, body);
  write("client/js/d/mod.js", "export const a = 1;\n");
  return { root, write, limpa: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("PM-112 resolução: a união do teste por nome com os que importam o módulo, sem repetir nem contar texto", () => {
  const { root, write, limpa } = raizTemporaria("vox-resolve-uniao-");
  try {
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
      "nome (mod, mod-extra) + importadores (outro-nome, dinamico), cada um uma vez; texto e teste do mutador ficam fora",
    );
  } finally {
    limpa();
  }
});

test("PM-112 resolução: com mais importadores que o teto entram os do nome e os menores, até MAX_RESOLVED_TESTS", () => {
  const { root, write, limpa } = raizTemporaria("vox-resolve-teto-");
  try {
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
    limpa();
  }
});

test("PM-112 resolução: import escrito dentro de comentário não faz o teste contar como importador", () => {
  const { root, write, limpa } = raizTemporaria("vox-resolve-coment-");
  try {
    write("tests/mod.test.js", 'import "../client/js/d/mod.js";\n');
    write("tests/linha.test.js", '// import "../client/js/d/mod.js";\nexport {};\n');
    write("tests/bloco.test.js", '/* import { a } from "../client/js/d/mod.js"; */\nexport {};\n');
    write("tests/real.test.js", 'import "../client/js/d/mod.js"; // e um comentário depois\n');
    assert.deepEqual(resolveTestsForFile("client/js/d/mod.js", root), ["tests/mod.test.js", "tests/real.test.js"]);
    assert.equal(stripComments('const url = "http://x.test/a"; // fim'), 'const url = "http://x.test/a"; ', "// dentro de string de URL fica");
  } finally {
    limpa();
  }
});

test("PM-112 orçamento: --budget entra no parseArgs, diffDeadline e unmeasuredNote", () => {
  assert.equal(parseArgs(["--base", "x", "--budget", "5000"]).budgetMs, 5000);
  assert.equal(parseArgs(["--budget", "0"]).budgetMs, 0, "0 desliga o orçamento");
  assert.equal(parseArgs(["--budget", "abc"]).budgetMs, null, "inválido volta ao padrão");
  assert.equal(diffDeadline(0, 1000), null, "0: sem orçamento");
  assert.equal(diffDeadline(5000, 1000), 6000);
  assert.equal(diffDeadline(null, 1000), 1000 + DEFAULT_DIFF_BUDGET_MS, "sem valor: o padrão");
  assert.equal(unmeasuredNote({ unmeasured: 0, skippedFiles: [] }), "");
  assert.equal(unmeasuredNote({}), "");
  assert.match(unmeasuredNote({ unmeasured: 3, skippedFiles: [] }), /3 mutante\(s\)/);
  assert.match(unmeasuredNote({ unmeasured: 0, skippedFiles: ["client/js/a.js", "client/js/b.js"] }), /2 arquivo\(s\) inteiro\(s\): client\/js\/a\.js, client\/js\/b\.js/);
  assert.match(unmeasuredNote({ unmeasured: 1, skippedFiles: ["a.js"] }), /não reprova/);
});

test("PM-112 orçamento: passado o prazo não começa mutante novo, o relatório diz o que faltou e o gate não reprova", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-pm112-orcamento-"));
  try {
    writeFile(tmpDir, "package.json", '{"type":"module"}\n');
    writeFile(tmpDir, "mod.mjs", "export const ok = (x) => x > 1 && x < 9;\n");
    writeFile(tmpDir, "mod.test.mjs", 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { ok } from "./mod.mjs";\ntest("ok", () => { assert.equal(ok(5), true); });\n');
    const inteiro = runFileMutation({ file: "mod.mjs", tests: ["mod.test.mjs"], cwd: tmpDir });
    assert.equal(inteiro.unmeasured, 0, "sem prazo mede todos");
    assert.ok(inteiro.total > 0);
    const vencido = runFileMutation({ file: "mod.mjs", tests: ["mod.test.mjs"], cwd: tmpDir, deadline: Date.now() - 1 });
    assert.equal(vencido.total, 0, "prazo vencido: nenhum mutante medido");
    assert.equal(vencido.unmeasured, inteiro.total, "todos ficam como não medidos");
    const resumo = aggregateReports("diff", [vencido], ["client/js/outro.js"]);
    assert.equal(resumo.unmeasured, inteiro.total);
    assert.deepEqual(resumo.skippedFiles, ["client/js/outro.js"]);
    assert.match(formatTextReport(resumo, 70), /Não medido \(orçamento de tempo, não reprova\)/);
    assert.match(formatSummaryMarkdown(resumo, 70), /> Não medido/);
    assert.equal(evaluateGate(resumo, 70).passed, true, "o que não deu tempo de medir não reprova o gate");
    assert.doesNotMatch(formatTextReport(aggregateReports("diff", [inteiro]), 70), /Não medido/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

/** Repositório temporário com dois módulos Tier A alterados em relação à base. */
function repositorioComDoisModulos() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-pm112-budget-"));
  gitIn(dir, "init", "-q", "-b", "main");
  writeFile(dir, "package.json", '{"type":"module"}\n');
  writeFile(dir, ".github/CODEOWNERS", "/client/js/sig-format.js @owner\n/client/js/crypto-dm.js @owner\n");
  writeFile(dir, "client/js/sig-format.js", "export function changed(n) { return n >= 10; }\n");
  const teste = (modulo, nome, chamada) => [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    `import { ${nome} } from "../client/js/${modulo}.js";`,
    `test("${nome}", () => { assert.equal(${chamada}, true); });`,
    "",
  ].join("\n");
  writeFile(dir, "tests/sig-format.test.js", teste("sig-format", "changed", "changed(10)"));
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-q", "-m", "base");
  const baseSha = gitIn(dir, "rev-parse", "HEAD").trim();
  writeFile(dir, "client/js/sig-format.js", "export function changed(n) { return n >= 10 && n < 100; }\n");
  writeFile(dir, "client/js/crypto-dm.js", "export const dm = (n) => n >= 1 && n < 5;\n");
  writeFile(dir, "tests/crypto-dm.test.js", teste("crypto-dm", "dm", "dm(2)"));
  gitIn(dir, "add", "-A");
  return { dir, baseSha };
}

test("PM-112 CLI --base --budget: passado o prazo o que falta sai como não medido (arquivos e mutantes) e o gate não reprova", () => {
  const { dir, baseSha } = repositorioComDoisModulos();
  try {
    const run = rodaNode([SCRIPT, "--base", baseSha, "--budget", "30", "--min-score", "70", "--json"], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, `o que não deu tempo de medir não reprova o gate: ${run.stdout}${run.stderr}`);
    const parsed = jsonDoFilho(run, "mutate-tier-a --budget --json");
    assert.ok(parsed.unmeasured + parsed.skippedFiles.length > 0, "com 30 ms de orçamento (menos que uma rodada de testes) sobra coisa sem medir");
    assert.ok(parsed.skippedFiles.length >= 1, "o segundo arquivo nem começa: o prazo já passou");
    assert.ok(parsed.skippedFiles.every((f) => f.startsWith("client/js/")));
    assert.ok(parsed.files.every((f) => f.unmeasured > 0), "o arquivo que começou é cortado pelo prazo, não mede tudo");
    assert.ok(parsed.gate.passed, "gate aprovado");
    const semOrcamento = rodaNode([SCRIPT, "--base", baseSha, "--budget", "0", "--json"], { cwd: dir, encoding: "utf8" });
    const inteiro = jsonDoFilho(semOrcamento, "mutate-tier-a --budget 0 --json");
    assert.equal(inteiro.skippedFiles.length, 0, "--budget 0 desliga o orçamento");
    assert.equal(inteiro.unmeasured, 0);
    assert.ok(inteiro.total > parsed.total, "sem orçamento mede mais");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
