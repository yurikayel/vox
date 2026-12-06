#!/usr/bin/env node
/**
 * @file Prepara o rollback da `main`: acha o último merge em primeira linha (ou o informado), cria a branch
 * `revert/<sha>` a partir de `origin/main` com `git revert -m 1` e imprime os comandos para empurrar e abrir o PR.
 * Por padrão só mostra o plano (dry-run); `--aplicar` cria a branch e o commit de revert localmente. Nunca empurra
 * nem mexe na `main`. Depois do merge do PR de revert o deploy roda sozinho e o smoke confirma.
 *
 * Uso: `node scripts/rollback-main.mjs [--merge <sha>] [--aplicar]`. Doc: docs/operations/rollback-e-smoke-pos-deploy.md.
 */

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Roda o git e devolve a saída sem a quebra final.
 * @param {string[]} args Argumentos do git.
 * @returns {string} Saída padrão.
 */
function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

/**
 * Devolve o prefixo `-c user.name/user.email` só para o que faltar na configuração do git, para o `git revert`
 * funcionar em runner sem identidade (CI). Quem já tem identidade configurada não é afetado.
 * @returns {string[]} Argumentos `-c` a antepor ao comando (vazio se a identidade existe).
 */
export function identityFallback() {
  const missing = (key) => {
    try { return git(["config", "--get", key]) === ""; } catch { return true; }
  };
  const hasEnv = (a, b) => Boolean(process.env[a] ?? process.env[b]);
  return [
    ...(missing("user.name") && !hasEnv("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME") ? ["-c", "user.name=rollback-main"] : []),
    ...(missing("user.email") && !hasEnv("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL") ? ["-c", "user.email=rollback-main@users.noreply.github.com"] : []),
  ];
}

/**
 * Escolhe o commit a reverter: o informado ou o último de `origin/main` em primeira linha.
 * @param {string|undefined} wanted Hash pedido, se houver.
 * @returns {string} Hash completo do commit de merge.
 */
export function pickMerge(wanted) {
  const sha = git(["rev-parse", wanted ?? git(["rev-list", "--first-parent", "-1", "origin/main"])]);
  const parents = git(["rev-list", "--parents", "-n", "1", sha]).split(" ").length - 1;
  if (parents !== 2) throw new Error(`${sha.slice(0, 8)} não é commit de merge (${parents} pai); informe o merge com --merge`);
  return sha;
}

/**
 * Monta o plano de comandos do rollback para um commit de merge.
 * @param {string} sha Hash completo do merge a reverter.
 * @returns {{branch: string, commands: string[]}} Branch de revert e a lista de comandos.
 */
export function plan(sha) {
  const branch = `revert/${sha.slice(0, 8)}`;
  return {
    branch,
    commands: [
      `git switch -c ${branch} origin/main`,
      `git revert -m 1 --no-edit ${sha}`,
      `git push -u origin ${branch}`,
      `gh pr create --base main --head ${branch} --title "revert: ${sha.slice(0, 8)}"`,
    ],
  };
}

/**
 * Ponto de entrada da CLI.
 * @param {string[]} argv Argumentos após o script.
 * @returns {number} Código de saída.
 */
function main(argv) {
  const i = argv.indexOf("--merge");
  const sha = pickMerge(i >= 0 ? argv[i + 1] : undefined);
  const { branch, commands } = plan(sha);
  console.log(`Merge a reverter: ${sha}\n  ${git(["log", "-1", "--format=%s", sha])}\n`);
  if (!argv.includes("--aplicar")) {
    console.log(`Plano (dry-run):\n${commands.map((c) => `  ${c}`).join("\n")}`);
    return 0;
  }
  git(["switch", "-c", branch, "origin/main"]);
  git([...identityFallback(), "revert", "-m", "1", "--no-edit", sha]);
  console.log(`Branch ${branch} criada com o revert. Falta empurrar e abrir o PR:\n${commands.slice(2).map((c) => `  ${c}`).join("\n")}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
