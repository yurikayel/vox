/**
 * @file Catraca por símbolo: os elementos literais (string, número, template sem expressão) de um array literal não
 * contam como linha de código; o array continua contando as linhas em que abre e fecha, e tudo que é código (instrução,
 * função, chamada, identificador, objeto, spread, regex) conta como sempre. Assim cada caminho novo no `SHELL_ASSETS` do
 * service worker não bate na catraca de módulo legado, e acrescentar código de verdade continua piorando a medição.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { compareSymbols, measureSource } from "../scripts/symbol-metrics-lib.mjs";

const lines = (...l) => l.join("\n");
const lloc = (source, key = "<módulo>") => measureSource(source, "prod").get(key).lloc;
const paths = (n) => Array.from({ length: n }, (_, i) => `  "./js/m${i}.js",`);
const arrayDe = (n) => lines("const SHELL_ASSETS = [", ...paths(n), "];");
/** Módulo legado: passa do máximo de 350 linhas só com declarações, e termina com `corpo`. */
const legado = (corpo) => lines(...Array.from({ length: 360 }, (_, i) => `const v${i} = ${i};`), corpo);
const piora = (antes, depois) => compareSymbols(measureSource(antes, "prod"), measureSource(depois, "prod"), "prod");

test("a) array de strings: 3 ou 300 caminhos medem igual (o array conta as linhas em que abre e fecha)", () => {
  assert.equal(lloc(arrayDe(3)), 2);
  assert.equal(lloc(arrayDe(300)), 2);
  assert.equal(lloc(arrayDe(0)), 2, "array vazio mede o mesmo");
});

test("b) números (com sinal) e template sem expressão também são dado; na mesma linha da abertura, a linha conta uma vez", () => {
  assert.equal(lloc(lines("const N = [", "  1,", "  -2,", "  +3.5,", "  `tpl`,", "];")), 2);
  assert.equal(lloc('const A = ["a", "b", 3];'), 1);
  assert.equal(lloc(lines('const A = ["a",', '  "b"', "];")), 2, "a abertura com elemento na linha conta; a linha do último elemento sem vírgula não");
  assert.equal(lloc(lines("const M = [", "  [", "    1,", "    2,", "  ],", "];")), 4, "array dentro de array: os elementos de dado do de dentro também não contam");
});

test("c) o que não é dado conta linha a linha: identificador, chamada, regex, booleano, null, template com expressão, objeto, spread, função", () => {
  const nao = ["x", "f()", "/re/", "true", "null", "`a${x}`", "{ a: 1 }", "...y", "() => 1"];
  for (const el of nao) assert.equal(lloc(lines("const A = [", `  ${el},`, "];")), 3, el);
  assert.equal(lloc(lines("const A = [", "  () => {", "    return 1;", "  },", "];")), 5, "função multilinha: cada linha dela conta");
});

test("d) linha mista (dado e código) conta; comentário no fim da linha de dado não muda nada", () => {
  assert.equal(lloc(lines("const A = [", '  "a", f(),', "];")), 3);
  assert.equal(lloc(lines("const A = [", '  "a", // caminho', '  "b", /* outro */', "];")), 2);
});

test("e) acrescentar uma instrução depois do array piora; acrescentar elementos de dado não", () => {
  assert.equal(lloc(lines(arrayDe(10), "doWork();")), lloc(arrayDe(10)) + 1);
  assert.equal(lloc(arrayDe(10)), lloc(arrayDe(50)));
});

test("f) dentro de uma função, o array de dados não gasta as 30 linhas; instruções reais continuam gastando", () => {
  const dentro = (n) => lines("function f() {", "  const L = [", ...paths(n), "  ];", "  return L;", "}");
  assert.equal(lloc(dentro(100), "f"), 5);
  assert.equal(lloc(dentro(3), "f"), 5);
  const comCodigo = lines("function g() {", ...Array.from({ length: 29 }, () => "  work();"), "}");
  assert.equal(lloc(comCodigo, "g"), 31, "instrução conta igual a antes");
});

test("g) emoji e acento nas strings não deslocam a medição de depois do array", () => {
  const corpo = (mark) => lines("const A = [", `  "${mark}",`, `  "${mark}${mark}",`, "];", "function f() {", "  return 1;", "}");
  assert.equal(lloc(corpo("🛡️🚧✅")), lloc(corpo("abc")));
  assert.equal(lloc(corpo("🛡️🚧✅"), "f"), 3);
  assert.equal(lloc(corpo("ção"), "f"), 3);
});

test("h) catraca: módulo legado acima do máximo aceita mais caminhos no array e reprova instrução ou função nova", () => {
  const base = legado(arrayDe(100));
  assert.deepEqual(piora(base, legado(arrayDe(110))), [], "10 caminhos a mais no precache não pioram");
  assert.deepEqual(piora(legado(arrayDe(100)), legado(arrayDe(90))), []);
  const comInstrucao = lines(base, "doWork();");
  assert.match(piora(base, comInstrucao).join(), /<módulo>: lloc \d+ → \d+ \(legado acima do máximo piorou\)/);
  const comFuncao = legado(lines("const SHELL_ASSETS = [", ...paths(100), "  () => {", "    return 1;", "  },", "];"));
  assert.match(piora(base, comFuncao).join(), /<módulo>: lloc \d+ → \d+ \(legado acima do máximo piorou\)/);
});

test("i) catraca: módulo novo de dados com milhares de caminhos não passa do máximo de 350 linhas", () => {
  assert.deepEqual(compareSymbols(new Map(), measureSource(arrayDe(2000), "prod"), "prod"), []);
});

/** Repositório temporário com `base` e `work`; falha com a causa se o git recusar. */
function repoSw(antes, depois) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-array-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
    if (r.error || r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.error?.message ?? r.stderr}`);
  };
  try {
    git("init", "-q", "-b", "base");
    fs.mkdirSync(path.join(dir, "client"), { recursive: true });
    fs.writeFileSync(path.join(dir, "client/sw.js"), antes);
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    git("checkout", "-q", "-b", "work");
    fs.writeFileSync(path.join(dir, "client/sw.js"), depois);
    git("add", "-A");
    git("commit", "-q", "-m", "work");
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return dir;
}

test("j) CLI em client/sw.js legado: mais caminhos no SHELL_ASSETS sai com 0; uma instrução nova sai com 1", () => {
  const base = legado(arrayDe(100));
  const roda = (dir) => spawnSync(process.execPath, [path.resolve("scripts/symbol-ratchet.mjs"), "--base", "base"], { encoding: "utf8", env: { ...process.env, SYMBOL_RATCHET_ROOT: dir } });
  const mais = repoSw(base, legado(arrayDe(105)));
  const pior = repoSw(base, lines(base, "doWork();"));
  try {
    const a = roda(mais);
    assert.equal(a.status, 0, a.stdout + a.stderr);
    assert.match(a.stdout, /1 arquivo\(s\) medido\(s\) contra base, 0 violação/);
    const b = roda(pior);
    assert.equal(b.status, 1, b.stdout + b.stderr);
    assert.match(b.stdout, /client\/sw\.js\n {2}linha 1 · <módulo>: lloc 362 → 363 \(legado acima do máximo piorou\)/);
  } finally {
    fs.rmSync(mais, { recursive: true, force: true });
    fs.rmSync(pior, { recursive: true, force: true });
  }
});
