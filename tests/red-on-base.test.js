/**
 * Vermelho na base (PM-111): regras puras do script e um repositório git de mentira que roda o script de ponta a
 * ponta. O fixture tem uma função com defeito na base e dois PRs: um com teste que pega o defeito por asserção e
 * outro com teste que só chama uma função nova (inconclusivo, tem de reprovar em PR `fix:`).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import redOnBaseReporter, { failureOutcome } from "../scripts/red-on-base-reporter.mjs";
import { parseLabels, pickTests, prKind, pythonOutcome, resolveRunOptions, summaryMarkdown, verdict } from "../scripts/red-on-base.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "red-on-base.mjs");

test("red-on-base: tipo do PR sai do título e do rótulo", () => {
  assert.equal(prKind("fix: corrige a fila", []), "fix");
  assert.equal(prKind("fix(relay)!: corrige", []), "fix");
  assert.equal(prKind("feat: novo", []), "info");
  assert.equal(prKind("docs: fix de link", []), "info");
  assert.equal(prKind("fix: ci", ["red-on-base:skip"]), "skip");
});

test("red-on-base: rótulos chegam como JSON do GitHub ou lista", () => {
  assert.deepEqual(parseLabels('["a","red-on-base:skip"]'), ["a", "red-on-base:skip"]);
  assert.deepEqual(parseLabels("a, b"), ["a", "b"]);
  assert.deepEqual(parseLabels(undefined), []);
});

test("red-on-base: só testes da raiz de tests/ e do relay entram", () => {
  const picked = pickTests(["tests/a.test.js", "tests/helpers/x.test.js", "tests/setup.js", "relay/test_b.py", "relay/server.py"]);
  assert.deepEqual(picked, { js: ["tests/a.test.js"], py: ["relay/test_b.py"] });
});

test("red-on-base: só a asserção prova; pai de subteste não conta", () => {
  assert.equal(failureOutcome({ cause: { code: "ERR_ASSERTION" } }), "assert");
  assert.equal(failureOutcome({ cause: new TypeError("x is not a function") }), "other");
  assert.equal(failureOutcome({ failureType: "subtestsFailed" }), null);
});

/** Passa eventos de falha pelo reporter; devolve as linhas JSON e o erro que ele lançou (nenhum, se estiver certo). */
async function passaPeloReporter(causas) {
  const eventos = causas.map((cause, i) => ({ type: "test:fail", data: { name: `t${i}`, file: "f.test.js", details: { error: { cause } } } }));
  const linhas = [];
  let erro;
  try {
    for await (const linha of redOnBaseReporter((async function* () { yield* eventos; })())) linhas.push(JSON.parse(linha));
  } catch (e) {
    erro = e;
  }
  return { linhas, erro };
}

test("red-on-base: o reporter não lança com causa sem protótipo, símbolo ou objeto que lança, e mostra uma linha útil", async () => {
  const semPrototipo = Object.assign(Object.create(null), { codigo: 7 });
  const { linhas, erro } = await passaPeloReporter([
    semPrototipo,
    Symbol("so-um-simbolo"),
    { toString() { throw new Error("boom"); } },
    { get message() { throw new Error("boom"); } },
    new Error("primeira\nsegunda"),
    "texto solto",
    new Error("x".repeat(300)),
  ]);
  assert.equal(erro, undefined, `o reporter lançou: ${erro}`);
  assert.equal(linhas.length, 7, "uma linha por teste: os que vêm depois da causa estranha não somem");
  const msg = linhas.map((l) => l.message);
  assert.match(msg[0], /null prototype.*codigo: 7/);
  assert.match(msg[1], /Symbol\(so-um-simbolo\)/);
  assert.match(msg[2], /toString/);
  assert.equal(msg[3], "(mensagem ilegível)");
  assert.deepEqual(msg.slice(4, 6), ["primeira", "texto solto"]);
  assert.equal(msg[6].length, 200);
  assert.ok(linhas.every((l) => l.outcome === "other"));
});

test("red-on-base: causa cujo acesso lança conta como inconclusiva, nunca como vermelho", () => {
  const resultado = (erro) => {
    try { return failureOutcome(erro); } catch (e) { return `lançou: ${e.message}`; }
  };
  assert.equal(resultado({ cause: { get message() { throw new Error("boom"); } } }), "other");
  assert.equal(resultado({ get cause() { throw new Error("boom"); } }), "other");
});

/** Roda o reporter sobre eventos falsos e junta as linhas JSON que ele emite. */
async function runReporter(events) {
  const out = [];
  for await (const line of redOnBaseReporter((async function* () { yield* events; })())) out.push(JSON.parse(line));
  return out;
}

const failEvent = (error) => ({ type: "test:fail", data: { file: "tests/x.test.js", name: "t", details: { type: "test", error } } });

test("red-on-base: o reporter emite a primeira linha da mensagem, no máximo 200 caracteres", async () => {
  const [a, b] = await runReporter([
    failEvent({ cause: { code: "ERR_ASSERTION", message: "primeira\nsegunda" } }),
    failEvent({ cause: { code: "ERR_ASSERTION", message: "x".repeat(300) } }),
  ]);
  assert.deepEqual([a.outcome, a.message], ["assert", "primeira"]);
  assert.equal(b.message.length, 200);
});

test("red-on-base: valor lançado sem toString não derruba o reporter (a linha sai com texto fixo)", async () => {
  const semToString = Object.create(null);
  const semMensagem = { cause: { code: "ERR_ASSERTION", message: semToString } };
  const lancouObjeto = semToString;
  const toPrimitiveQueLanca = { [Symbol.toPrimitive]() { throw new Error("boom"); } };
  const events = [failEvent(semMensagem), failEvent(lancouObjeto), failEvent(toPrimitiveQueLanca)];
  await assert.doesNotReject(() => runReporter(events), "o reporter não pode lançar por causa de uma mensagem ilegível");
  const out = await runReporter(events);
  assert.deepEqual(out.map((l) => l.outcome), ["assert", "other", "other"]);
  assert.ok(out.every((l) => typeof l.message === "string" && l.message.length > 0), JSON.stringify(out));
  assert.match(out[1].message, /null prototype/, "o objeto sem protótipo mostra o que é, em vez do texto fixo");
  const [ilegivel] = await runReporter([failEvent({ cause: { get message() { throw new Error("boom"); } } })]);
  assert.equal(ilegivel.message, "(mensagem ilegível)", "a causa que nem o inspect lê vira o texto fixo");
});

test("red-on-base: unittest separa falha de erro", () => {
  assert.equal(pythonOutcome("f", "Ran 3 tests\nFAILED (failures=1, errors=2)").outcome, "assert");
  assert.equal(pythonOutcome("f", "Ran 1 test\nFAILED (errors=1)").outcome, "other");
  assert.equal(pythonOutcome("f", "Ran 2 tests\nOK").outcome, "pass");
  assert.equal(pythonOutcome("f", "ModuleNotFoundError").outcome, "other");
});

test("red-on-base: veredito exige vermelho por asserção só em fix", () => {
  const red = [{ outcome: "assert" }];
  const inconclusive = [{ outcome: "other" }, { outcome: "pass" }];
  assert.equal(verdict("fix", red, 1).ok, true);
  assert.equal(verdict("fix", inconclusive, 1).ok, false);
  assert.equal(verdict("fix", [], 0).ok, false);
  assert.equal(verdict("info", inconclusive, 1).ok, true);
  assert.equal(verdict("skip", [], 0).ok, true);
});

test("red-on-base: resumo escapa barra, contrabarra e quebra de linha da tabela", () => {
  const md = summaryMarkdown({ ok: false, headline: "h" }, [{ file: "tests/a.test.js", name: "n|m", outcome: "other", message: "a\\|b\nc" }]);
  assert.match(md, /FALHOU/);
  assert.ok(md.includes("| n\\|m |"), md);
  assert.ok(md.includes("| a\\\\\\|b c |"), md);
});

function sh(cwd, ...args) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
}

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

/** Repositório com `soma` errada na base; devolve o diretório e o SHA da base. */
function fixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "red-on-base-fixture-"));
  sh(dir, "init", "-q", "-b", "main");
  write(dir, "client/soma.js", "export const soma = (a, b) => a - b;\n");
  write(dir, "tests/vazio.test.js", 'import test from "node:test";\ntest("ok", () => {});\n');
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "base");
  return { dir, base: sh(dir, "rev-parse", "HEAD").trim() };
}

function runScript(dir, base, title) {
  const env = { ...process.env, BASE_REF: base, PR_TITLE: title, PR_LABELS: "", GITHUB_STEP_SUMMARY: "" };
  return spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8", env });
}

test("red-on-base: PR fix com teste que pega o defeito passa", () => {
  const { dir, base } = fixtureRepo();
  write(dir, "client/soma.js", "export const soma = (a, b) => a + b;\n");
  write(dir, "tests/soma.test.js", 'import test from "node:test";\nimport assert from "node:assert/strict";\n'
    + 'import { soma } from "../client/soma.js";\ntest("soma", () => assert.equal(soma(2, 2), 4));\n');
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "fix");
  const run = runScript(dir, base, "fix: soma");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /vermelho \(asserção\)/);
  assert.equal(sh(dir, "worktree", "list").trim().split("\n").length, 1, "worktree temporário removido");
  fs.rmSync(dir, { recursive: true, force: true });
});

const TESTE_ASSERT = (nome, a, esperado) => `test("${nome}", () => assert.equal(soma(${a}, ${a}), ${esperado}));\n`;
const CABECALHO = 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { soma } from "../client/soma.js";\n';

test("red-on-base: um teste que lança objeto sem protótipo não derruba a tabela dos que vêm depois", () => {
  const { dir, base } = fixtureRepo();
  write(dir, "client/soma.js", "export const soma = (a, b) => a + b;\n");
  write(dir, "tests/lancadores.test.js", CABECALHO + TESTE_ASSERT("antes", 2, 4)
    + 'test("lança sem protótipo", () => { throw Object.assign(Object.create(null), { codigo: 1 }); });\n'
    + TESTE_ASSERT("depois um", 1, 2) + TESTE_ASSERT("depois dois", 3, 6));
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "fix");
  const run = runScript(dir, base, "fix: soma");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  for (const nome of ["antes", "lança sem protótipo", "depois um", "depois dois"]) assert.ok(run.stdout.includes(`| ${nome} |`), `${nome} falta na tabela:\n${run.stdout}`);
  assert.match(run.stdout, /\| lança sem protótipo \| inconclusivo \| .*codigo: 1/);
  assert.match(run.stdout, /3 teste\(s\) falham por asserção/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("red-on-base: se o único vermelho é a causa sem protótipo, o gate continua caindo (red=0)", () => {
  const { dir, base } = fixtureRepo();
  write(dir, "client/soma.js", "export const soma = (a, b) => a + b;\n");
  write(dir, "tests/so-lanca.test.js", CABECALHO + 'test("só lança", () => { throw Object.create(null); });\n' + 'test("passa", () => assert.equal(soma(2, 0), 2));\n');
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "fix");
  const run = runScript(dir, base, "fix: soma");
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /FALHOU/);
  assert.ok(run.stdout.includes("| só lança |"), run.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("red-on-base: PR fix com teste que só chama função nova reprova", () => {
  const { dir, base } = fixtureRepo();
  write(dir, "client/soma.js", "export const soma = (a, b) => a + b;\nexport const dobro = (a) => soma(a, a);\n");
  write(dir, "tests/dobro.test.js", 'import test from "node:test";\nimport assert from "node:assert/strict";\n'
    + 'import { dobro } from "../client/soma.js";\ntest("dobro", () => assert.equal(dobro(2), 4));\n');
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "fix");
  const fix = runScript(dir, base, "fix: soma");
  assert.equal(fix.status, 1, fix.stdout + fix.stderr);
  assert.match(fix.stdout, /inconclusivo/);
  assert.equal(runScript(dir, base, "feat: dobro").status, 0, "em feat só informa");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("--fix força a regra de fix: na execução à mão, sem PR_TITLE (npm run pm111)", () => {
  assert.deepEqual(resolveRunOptions(["--fix"], {}), { baseRef: "origin/develop", kind: "fix" });
  assert.deepEqual(resolveRunOptions(["origin/main", "--fix"], {}), { baseRef: "origin/main", kind: "fix" });
  assert.equal(resolveRunOptions([], {}).kind, "info");
  assert.equal(resolveRunOptions([], { PR_TITLE: "fix: x" }).kind, "fix");
  assert.equal(resolveRunOptions([], { BASE_REF: "origin/x" }).baseRef, "origin/x");
});

test("npm run pm111 passa --fix para o red-on-base", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "package.json"), "utf8"));
  assert.match(pkg.scripts.pm111, /red-on-base\.mjs\b.*--fix/);
});
