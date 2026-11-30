#!/usr/bin/env node
/**
 * @file Gerador do `SHELL_ASSETS` do Service Worker (F95): fecha o precache sobre o que o boot offline exige (o que o
 * `index.html` pede, o fechamento estático de `app.js` e das telas essenciais, ver `scripts/shell-closure-lib.mjs`).
 * Só ACRESCENTA o que falta, no fim da lista e em ordem alfabética; não reordena nem remove nada (o que sobra no
 * precache sem estar no grafo é assunto do `tests/shell-reachability.test.js`). Rodado no PR de corte, que é o único
 * que pode alterar `client/sw.js` (`scripts/check-sw-release.mjs`); idempotente.
 *
 * Uso: `node scripts/sync-shell-assets.mjs --check` (sai com 1 se faltar algo) · `--write` (grava no `client/sw.js`).
 * @module scripts/sync-shell-assets
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSwList, requiredAssets } from "./shell-closure-lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT = path.join(ROOT, "client");
const SW = path.join(CLIENT, "sw.js");

/**
 * Acrescenta ao `SHELL_ASSETS` do texto do `sw.js` o que o fechamento exige e ainda não está lá.
 * @param {string} swSource Texto de `client/sw.js`.
 * @param {string[]} required Arquivos exigidos (`./…`).
 * @returns {{ source: string, added: string[] }} Novo texto e o que foi acrescentado (alfabético).
 */
export function addMissingAssets(swSource, required) {
  const present = new Set(readSwList(swSource, "SHELL_ASSETS"));
  const added = required.filter((asset) => !present.has(asset)).sort();
  if (added.length === 0) return { source: swSource, added };
  const eol = swSource.includes("\r\n") ? "\r\n" : "\n";
  const open = swSource.indexOf("const SHELL_ASSETS = [");
  const close = swSource.indexOf("];", open);
  const body = swSource.slice(open, close).replace(/\s+$/, "");
  const lines = added.map((asset) => `  "${asset}",`).join(eol);
  return { source: `${swSource.slice(0, open)}${body}${eol}${eol}${lines}${eol}${swSource.slice(close)}`, added };
}

/**
 * Ponto de entrada: confere ou grava o `SHELL_ASSETS`.
 * @param {string[]} argv Argumentos (`--check` ou `--write`).
 * @param {{ client?: string, sw?: string }} [paths] Pasta `client/` e `sw.js` (padrão: os do repositório; os testes passam os seus).
 * @returns {number} Código de saída.
 */
export function main(argv, { client = CLIENT, sw = SW } = {}) {
  const write = argv.includes("--write");
  if (!write && !argv.includes("--check")) {
    console.error("Uso: node scripts/sync-shell-assets.mjs --check | --write");
    return 2;
  }
  const source = fs.readFileSync(sw, "utf8");
  const { source: next, added } = addMissingAssets(source, requiredAssets(client).required);
  if (added.length === 0) {
    console.log("SHELL_ASSETS já fecha o boot offline: nada a acrescentar.");
    return 0;
  }
  if (write) {
    fs.writeFileSync(sw, next);
    console.log(`SHELL_ASSETS: ${added.length} arquivo(s) acrescentado(s) em client/sw.js.`);
    return 0;
  }
  console.error(`SHELL_ASSETS não fecha o boot offline: faltam ${added.length} arquivo(s):\n${added.map((a) => `  ${a}`).join("\n")}`);
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exit(main(process.argv.slice(2)));
