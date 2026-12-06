/**
 * @file Rollback da main (`scripts/rollback-main.mjs`): o plano de comandos e a escolha do merge num repositório git
 * de mentira (commit sem 2 pais é recusado; o revert desfaz a mudança do merge).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { plan } from "../scripts/rollback-main.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "rollback-main.mjs");
const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();

test("rollback: o plano cria a branch de revert a partir de origin/main e abre PR para main", () => {
  const p = plan("abcdef1234567890");
  assert.equal(p.branch, "revert/abcdef12");
  assert.deepEqual(p.commands.map((c) => c.split(" ").slice(0, 3).join(" ")), ["git switch -c", "git revert -m", "git push -u", "gh pr create"]);
  assert.match(p.commands[1], /-m 1 --no-edit abcdef1234567890$/);
});

test("rollback: dry-run acha o último merge; --aplicar reverte; commit comum é recusado", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rb-"));
  g(dir, "init", "-q", "-b", "main");
  g(dir, "config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(dir, "a.txt"), "base\n");
  g(dir, "add", "."); g(dir, "commit", "-qm", "base");
  g(dir, "switch", "-qc", "feat");
  fs.writeFileSync(path.join(dir, "b.txt"), "novo\n");
  g(dir, "add", "."); g(dir, "commit", "-qm", "feat");
  g(dir, "switch", "-q", "main");
  g(dir, "merge", "--no-ff", "-qm", "Merge feat", "feat");
  g(dir, "update-ref", "refs/remotes/origin/main", "main");
  // Runner de CI não tem identidade git: o script roda sem user.name/user.email globais nem de ambiente.
  const semIdentidade = { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, "vazio.gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  fs.writeFileSync(semIdentidade.GIT_CONFIG_GLOBAL, "");
  for (const k of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "EMAIL"]) delete semIdentidade[k];
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: dir, encoding: "utf8", env: semIdentidade });
  const dry = run();
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /Merge feat/);
  assert.match(dry.stdout, /dry-run/);
  assert.equal(run("--merge", g(dir, "rev-parse", "feat")).status, 1);
  const real = run("--aplicar");
  assert.equal(real.status, 0, real.stderr);
  assert.equal(fs.existsSync(path.join(dir, "b.txt")), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
