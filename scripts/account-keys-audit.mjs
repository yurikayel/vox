#!/usr/bin/env node
/**
 * @file Catraca "não piora" das chaves de armazenamento sem escopo de conta (F108-0). Varre `client/js`, lista cada acesso a
 * `localStorage`/`sessionStorage`, `indexedDB.open` e caminho de relay por conta que não passa por `accountKey` e não é do
 * aparelho, e compara com `scripts/account-keys-debt.json`. Reprova acesso sem escopo NOVO (chave nova global: use `accountKey`);
 * o que sumiu do código passa e pode sair do baseline (`--update`). `--list` imprime o relatório completo, por classe.
 *
 * Uso: `node scripts/account-keys-audit.mjs [--list|--update]` (`npm run audit:account-keys`).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareToBaseline, scanSource, unscopedIds } from "./account-keys-lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const JS_ROOT = path.join(ROOT, "client", "js");
const DEBT_FILE = path.join(ROOT, "scripts", "account-keys-debt.json");

/**
 * Módulos `.js` de um diretório, recursivamente.
 * @param {string} dir diretório
 * @returns {string[]} caminhos
 */
function listModules(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return listModules(full);
    return e.name.endsWith(".js") ? [full] : [];
  });
}

/**
 * Todos os achados do cliente.
 * @returns {Array<object>} achados de `scanSource`
 */
function scanClient() {
  return listModules(JS_ROOT).flatMap((file) => {
    const rel = path.relative(JS_ROOT, file).split(path.sep).join("/");
    return scanSource(rel, fs.readFileSync(file, "utf8"));
  });
}

/**
 * Imprime o relatório: contagem por classe e a lista de achados sem escopo.
 * @param {Array<object>} findings achados
 */
function printReport(findings) {
  const byClass = { conta: 0, aparelho: 0, "sem-escopo": 0 };
  for (const f of findings) byClass[f.class] += 1;
  console.log(`Chaves com escopo de conta: ${byClass.conta} | do aparelho: ${byClass.aparelho} | sem escopo: ${byClass["sem-escopo"]}`);
  for (const id of unscopedIds(findings)) console.log(`  sem escopo: ${id}`);
}

/**
 * Lê o baseline versionado.
 * @returns {string[]} identificadores aceitos
 */
function readBaseline() {
  return JSON.parse(fs.readFileSync(DEBT_FILE, "utf8")).unscoped;
}

/**
 * Ponto de entrada: relatório, atualização do baseline ou checagem "não piora".
 * @param {string[]} argv argumentos
 * @returns {number} código de saída
 */
export function main(argv) {
  const findings = scanClient();
  const current = unscopedIds(findings);
  if (argv.includes("--list")) return printReport(findings), 0;
  if (argv.includes("--update")) {
    fs.writeFileSync(DEBT_FILE, `${JSON.stringify({ unscoped: current }, null, 1)}\n`);
    console.log(`Baseline atualizado: ${current.length} acesso(s) sem escopo de conta.`);
    return 0;
  }
  const { added, removed } = compareToBaseline(current, readBaseline());
  for (const id of added) console.error(`Acesso novo sem escopo de conta: ${id} (use accountKey, ou, se for do aparelho, ponha a chave em DEVICE_KEEP_KEYS)`);
  if (removed.length) console.log(`${removed.length} acesso(s) sem escopo saíram do código: rode --update para baixar o baseline.`);
  console.log(`Chaves sem escopo de conta: ${current.length} (baseline ${readBaseline().length}).`);
  return added.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
