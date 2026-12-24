/**
 * @file PM-116: a catraca por símbolo acha a base (`origin/develop`) também em clone de um ramo só e em clone raso, como
 * o checkout do nightly, e sai com 2 (nunca com falso verde) quando a base não pode ser obtida. Cobre também o checkout de
 * PR cujo commit de merge já não está em nenhuma ref do servidor, o clone raso fundo, que a busca não pode encurtar, e o
 * histórico cortado em que o Git responde com uma base mais velha que a certa.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SCRIPT = path.resolve("scripts/symbol-ratchet.mjs");
const big = (name, n) => `function ${name}() {\n${"  work();\n".repeat(n)}}\n`;
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "ignore" });

/** Repositório de origem: `base` com 1 commit e `work` com 3 commits à frente (o último traz uma função grande demais). */
function origin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-origin-"));
  const put = (rel, text) => {
    fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(dir, "scripts", rel), text);
  };
  git(dir, "init", "-q", "-b", "base");
  put("a.mjs", "export const a = 1;\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "checkout", "-q", "-b", "work");
  const commits = [["b.mjs", "export const b = 1;\n"], ["c.mjs", "export const c = 1;\n"], ["grande.mjs", big("grande", 31)]];
  commits.forEach(([rel, text], i) => {
    put(rel, text);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", `work ${i}`);
  });
  return dir;
}

function clone(src, ...flags) {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-clone-"));
  git(dst, "clone", "-q", "--single-branch", "--branch", "work", ...flags, pathToFileURL(src).href, ".");
  return dst;
}

const run = (dir) => spawnSync(process.execPath, [SCRIPT, "--base", "origin/base"], { encoding: "utf8", env: { ...process.env, SYMBOL_RATCHET_ROOT: dir } });
const cleanup = (...dirs) => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));

test("a) clone de um ramo só: busca a base uma vez e mede de verdade (função grande reprova, sem falso verde)", () => {
  const src = origin();
  const dst = clone(src);
  try {
    const r = run(dst);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /grande: lloc 33 > 30/);
    assert.match(r.stdout, /3 arquivo\(s\) medido\(s\) contra origin\/base/);
  } finally {
    cleanup(src, dst);
  }
});

test("b) clone raso (depth 1) de um ramo só: completa o histórico, acha o ponto de partida e mede igual", () => {
  const src = origin();
  const dst = clone(src, "--depth=1");
  try {
    const r = run(dst);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /grande: lloc 33 > 30/);
    assert.match(r.stdout, /3 arquivo\(s\) medido\(s\) contra origin\/base/);
  } finally {
    cleanup(src, dst);
  }
});

test("c) sem rede (a origem some) e sem a base no clone: sai com 2 e diz que a base faltou, nunca 0", () => {
  const src = origin();
  const dst = clone(src, "--depth=1");
  try {
    git(dst, "remote", "set-url", "origin", pathToFileURL(path.join(src, "nao-existe")).href);
    const r = run(dst);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /a base origin\/base não está no clone e não foi possível buscá-la/);
    assert.match(r.stderr, /git fetch .*origin .*→ .*(nao-existe|does not appear to be a git repository|Could not read)/i, "o stderr do git entra na mensagem");
  } finally {
    cleanup(src, dst);
  }
});

/** Clone raso (depth 1) parado num commit pelo SHA, sem ramo, como o checkout de `refs/pull/N/merge` no CI. */
function checkoutBySha(src, sha) {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-sha-"));
  git(dst, "init", "-q");
  git(dst, "remote", "add", "origin", pathToFileURL(src).href);
  git(dst, "fetch", "-q", "--no-tags", "--depth=1", "origin", sha);
  git(dst, "checkout", "-q", "--detach", sha);
  return dst;
}

const read = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

test("d) o commit do checkout saiu das refs (a base andou e o merge do PR foi refeito): acha o ponto de partida e mede", () => {
  const src = origin();
  let dst = "";
  try {
    git(src, "config", "uploadpack.allowAnySHA1InWant", "true"); // como o GitHub: entrega o SHA pedido mesmo fora das refs
    git(src, "checkout", "-q", "--detach", "base");
    git(src, "commit", "-q", "--allow-empty", "-m", "base de quando o CI começou");
    const partida = read(src, "rev-parse", "HEAD");
    git(src, "branch", "-f", "base");
    git(src, "merge", "-q", "--no-ff", "-m", "merge antigo do PR", "work");
    const mergeAntigo = read(src, "rev-parse", "HEAD");
    git(src, "checkout", "-q", "base");
    git(src, "commit", "-q", "--allow-empty", "-m", "a base andou");
    assert.equal(read(src, "for-each-ref", "--contains", mergeAntigo), "", "o merge antigo está fora das refs");
    dst = checkoutBySha(src, mergeAntigo);
    const r = run(dst);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /grande: lloc 33 > 30/);
    assert.match(r.stdout, /3 arquivo\(s\) medido\(s\) contra origin\/base/);
    assert.equal(read(dst, "merge-base", "origin/base", "HEAD"), partida);
  } finally {
    cleanup(src, ...(dst ? [dst] : []));
  }
});

test("e) clone raso já fundo e base sem ancestral comum: sai com 2 e não encurta o histórico que havia", () => {
  const src = origin();
  const commit = (i) => `commit refs/heads/work\ncommitter t <t@t> ${1_700_000_000 + i} +0000\ndata 1\nx\n`;
  git(src, "checkout", "-q", "base");
  git(src, "branch", "-D", "work");
  execFileSync("git", ["fast-import", "--quiet"], { cwd: src, input: Array.from({ length: 1300 }, (_, i) => commit(i)).join("\n") });
  const dst = clone(src, "--depth=1200");
  try {
    const antes = Number(read(dst, "rev-list", "--count", "HEAD"));
    assert.equal(antes, 1200);
    const r = run(dst);
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stderr, /não está no clone e não foi possível buscá-la/);
    const depois = Number(read(dst, "rev-list", "--count", "HEAD"));
    assert.ok(depois >= antes, `o histórico encolheu de ${antes} para ${depois}`);
  } finally {
    cleanup(src, dst);
  }
});

/**
 * Origem em que o corte do histórico esconde a base certa: `f` nasce com 40 linhas, a base a reduz e o PR a devolve a 40.
 * Depois do merge do PR, a base anda 60 commits e recebe um ramo lateral saído do commit antigo.
 * @returns {{ src: string, certa: string, merge: string }} Repositório, ponto de partida certo e commit de merge do PR.
 */
function originComRamoLateral() {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-lateral-"));
  const commitF = (n, msg) => {
    fs.writeFileSync(path.join(src, "scripts", "f.mjs"), big("f", n));
    git(src, "add", "-A");
    git(src, "commit", "-q", "-m", msg);
  };
  fs.mkdirSync(path.join(src, "scripts"));
  git(src, "init", "-q", "-b", "base");
  git(src, "config", "uploadpack.allowAnySHA1InWant", "true");
  commitF(40, "f grande");
  git(src, "branch", "lateral");
  commitF(5, "a base reduz f");
  const certa = read(src, "rev-parse", "HEAD");
  git(src, "checkout", "-q", "-b", "pr");
  commitF(40, "o PR devolve f a 40");
  git(src, "checkout", "-q", "--detach", "base");
  git(src, "merge", "-q", "--no-ff", "-m", "merge do PR", "pr");
  const merge = read(src, "rev-parse", "HEAD");
  git(src, "checkout", "-q", "lateral");
  git(src, "commit", "-q", "--allow-empty", "-m", "ramo lateral");
  git(src, "checkout", "-q", "base");
  const vazio = (_, i) => `commit refs/heads/base\ncommitter t <t@t> ${1_700_000_000 + i} +0000\ndata 1\nx\n${i ? "" : "from refs/heads/base^0\n"}`;
  execFileSync("git", ["fast-import", "--quiet"], { cwd: src, input: Array.from({ length: 60 }, vazio).join("\n") });
  git(src, "merge", "-q", "--no-ff", "-m", "entra o ramo lateral", "lateral");
  return { src, certa, merge };
}

for (const [letra, caso, preparar] of [
  ["f", "sem a base no clone", () => {}],
  ["g", "com a base já no clone, cortada", (dst, merge) => git(dst, "fetch", "-q", "--depth=51", "origin", "+refs/heads/base:refs/remotes/origin/base", merge)],
]) {
  test(`${letra}) clone raso ${caso}, base longe e ramo lateral antigo: usa o ponto de partida certo e reprova a piora`, () => {
    const { src, certa, merge } = originComRamoLateral();
    const dst = checkoutBySha(src, merge);
    try {
      preparar(dst, merge);
      const r = run(dst);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /f: lloc 7 → 42/);
      assert.equal(read(dst, "merge-base", "origin/base", "HEAD"), certa);
    } finally {
      cleanup(src, dst);
    }
  });
}
