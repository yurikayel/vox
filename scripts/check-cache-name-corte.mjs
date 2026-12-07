#!/usr/bin/env node
/**
 * @file Guarda do corte: em PR para a `main`, se a lista `SHELL_ASSETS` do `client/sw.js` difere da que está na base,
 * o `CACHE_NAME` também tem de diferir. Com a lista nova sob o nome antigo, o aparelho que já tem aquele cache não
 * refaz o precache e fica com o shell anterior.
 *
 * Uso: `node scripts/check-cache-name-corte.mjs [base]` (padrão `origin/main`). Variáveis: `BASE_REF`,
 * `GITHUB_STEP_SUMMARY`. Compara com a ponta da base, não com o ancestral comum: o que importa é o que está publicado.
 * Procedimento do corte: docs/operations/corte-de-release.md.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { swFingerprint } from "./smoke-pos-deploy.mjs";

const SW_FILE = "client/sw.js";

/**
 * Decide se o `sw.js` do PR pode ir para a base com o `CACHE_NAME` que tem.
 * @param {string|null} baseSw Texto do `sw.js` na base, ou null se a base não tem o arquivo.
 * @param {string} headSw Texto do `sw.js` do PR.
 * @returns {{ ok: boolean, headline: string }}
 */
export function verdict(baseSw, headSw) {
  const head = swFingerprint(headSw);
  if (!head.cacheName || !head.assetHash) return { ok: false, headline: `\`${SW_FILE}\` do PR não tem CACHE_NAME ou SHELL_ASSETS legível.` };
  if (baseSw === null) return { ok: true, headline: `A base não tem \`${SW_FILE}\`; nada a comparar.` };
  const base = swFingerprint(baseSw);
  if (base.assetHash === head.assetHash) return { ok: true, headline: `SHELL_ASSETS igual ao da base (${head.assetCount} arquivo(s)).` };
  if (base.cacheName !== head.cacheName) {
    return { ok: true, headline: `SHELL_ASSETS mudou (${base.assetCount ?? "?"} → ${head.assetCount}) e o CACHE_NAME também (\`${base.cacheName}\` → \`${head.cacheName}\`).` };
  }
  return {
    ok: false,
    headline: `SHELL_ASSETS mudou (${base.assetCount ?? "?"} → ${head.assetCount} arquivo(s)) e o CACHE_NAME continua \`${head.cacheName}\`. `
      + "Suba o CACHE_NAME no PR de corte (docs/operations/corte-de-release.md).",
  };
}

/**
 * Lê o `sw.js` de uma ref do git.
 * @param {string} ref Ref da base (ex.: `origin/main`).
 * @param {string} cwd Raiz do repositório.
 * @returns {string|null} Texto do arquivo, ou null se a ref não o tem.
 */
function swAt(ref, cwd) {
  execFileSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd, stdio: ["ignore", "pipe", "pipe"] });
  try {
    return execFileSync("git", ["show", `${ref}:${SW_FILE}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    return null;
  }
}

/**
 * Ponto de entrada: compara o `sw.js` da árvore de trabalho com o da base e aplica a regra.
 */
function main() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const baseRef = process.env.BASE_REF || process.argv[2] || "origin/main";
  const result = verdict(swAt(baseRef, root), fs.readFileSync(path.join(root, SW_FILE), "utf8"));
  const markdown = `## CACHE_NAME no corte (base \`${baseRef}\`): ${result.ok ? "OK" : "FALHOU"}\n\n${result.headline}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  if (!result.ok) {
    console.log(`::error::${result.headline}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
