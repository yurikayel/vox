/**
 * @file Modo do fechamento offline nos testes da mesa: erro no corte (`release/*`, `chore/release-*`), em PR para `main`
 * ou com `VOX_STRICT_OFFLINE_CLOSURE=1`; informativo (`t.diagnostic`) em PR para `develop`, onde `client/sw.js` fica congelado.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { isStrictClosure } from "../../scripts/shell-closure-lib.mjs";

/**
 * Branch do checkout, para o modo estrito local (em CI vêm `GITHUB_HEAD_REF` e afins).
 * @returns {string} Nome da branch ou vazio se o git não responder.
 */
export function currentBranch() {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

/**
 * Exige que `faltam` seja vazio só em modo estrito; fora dele informa o que falta.
 * @param {{ diagnostic: (msg: string) => void }} t Contexto do teste.
 * @param {string[]} faltam Itens fora do `SHELL_ASSETS`.
 * @param {string} mensagem Texto do erro no modo estrito.
 * @param {{ env?: Record<string, string|undefined>, branch?: string }} [ctx] Ambiente e branch (padrão: os reais).
 * @returns {void}
 */
export function exigirFechamento(t, faltam, mensagem, { env = process.env, branch = currentBranch() } = {}) {
  if (faltam.length) t.diagnostic(`${mensagem}: ${faltam.join(", ")}`);
  if (isStrictClosure({ env, branch })) assert.deepEqual(faltam, [], mensagem);
}
