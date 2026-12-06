#!/usr/bin/env node
/**
 * @file Guarda dos fragmentos de changelog: cada PR com mudança visível cria `changelog.d/<slug>.md` em vez de editar o
 * `CHANGELOG.md` (que dava conflito em toda a fila). O corte (`scripts/release_line.py --changelog`) junta os
 * fragmentos numa entrada datada e os apaga; só o corte pode apagar ou renomear fragmento.
 *
 * Regras: R1 edição direta do `CHANGELOG.md` (aviso, ou erro com `BLOCK_CHANGELOG_EDIT`); R2 formato do fragmento;
 * R3 apagar ou renomear fragmento fora do corte; R4 aviso quando `client/` ou `relay/` mudam sem fragmento.
 *
 * Uso: `node scripts/check-changelog.mjs [base]` (padrão `origin/develop`). Variáveis: `BASE_REF`, `HEAD_REF` (nome da
 * branch do PR), `GITHUB_STEP_SUMMARY`. O que o CI bloqueia está em docs/HARDENING.md.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isReleaseBranch } from "./check-sw-release.mjs";

/** @typedef {{ status: "A"|"M"|"D"|"R", path: string, oldPath?: string }} Change */

export const FRAGMENT_DIR = "changelog.d/";
export const CHANGELOG_FILE = "CHANGELOG.md";
export const ENTRY_RE = /^- ([^:\n]{2,80}): (\S.{0,1599})$/;
/** Troca para `true` no PR S1-c: depois disso, editar o `CHANGELOG.md` reprova. */
export const BLOCK_CHANGELOG_EDIT = false;

const METADATA_FILE = "docs/release-metadata.json";
const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,79}$/;
const VISIBLE_DIRS = ["client/", "relay/"];

/**
 * Diz se o PR é um corte de release: branch de corte ou `docs/release-metadata.json` no mesmo diff.
 * @param {Change[]} changes Mudanças do PR.
 * @param {string} headRef Nome da branch do PR.
 * @returns {boolean}
 */
export function isReleaseCut(changes, headRef) {
  return isReleaseBranch(headRef) || changes.some((c) => c.path === METADATA_FILE);
}

/**
 * Diz se o caminho é um fragmento (`changelog.d/*.md`, menos o `README.md` da pasta).
 * @param {string} p Caminho relativo à raiz, com `/`.
 * @returns {boolean}
 */
export function isFragmentPath(p) {
  if (!p.startsWith(FRAGMENT_DIR) || !p.endsWith(".md")) return false;
  const rest = p.slice(FRAGMENT_DIR.length);
  return !rest.includes("/") && rest !== "README.md";
}

/**
 * Confere o formato de um fragmento: uma ou mais entradas `- área: texto`, linhas vazias permitidas.
 * @param {string} text Conteúdo do arquivo (CRLF é aceito).
 * @returns {{ ok: boolean, entries: string[], errors: Array<{ line: number, message: string }> }}
 */
export function lintFragment(text) {
  const entries = [];
  const errors = [];
  if (text.charCodeAt(0) === 0xfeff) errors.push({ line: 1, message: "o arquivo começa com BOM; salve em UTF-8 sem BOM" });
  text.replace(/^﻿/, "").split(/\r?\n/).forEach((line, i) => {
    if (line === "") return;
    if (ENTRY_RE.test(line)) entries.push(line);
    else errors.push({ line: i + 1, message: line.startsWith("#") ? "cabeçalho não é permitido; só entradas `- área: texto`" : "linha fora do formato `- área: texto` (área de 2 a 80 caracteres sem `:`, texto até 1.600)" });
  });
  if (!entries.length && !errors.length) errors.push({ line: 1, message: "o fragmento não tem nenhuma entrada `- área: texto`" });
  return { ok: !errors.length, entries, errors };
}

/**
 * Erros de um fragmento novo ou alterado: o slug do nome e o formato do conteúdo.
 * @param {string} file Caminho do fragmento.
 * @param {(p: string) => string|null} readFile Leitor do conteúdo no HEAD.
 * @returns {string[]}
 */
function fragmentErrors(file, readFile) {
  const out = [];
  const slug = file.slice(FRAGMENT_DIR.length, -".md".length);
  if (!SLUG_RE.test(slug)) out.push(`${file}: o nome do fragmento deve casar ${SLUG_RE} (use o nome da branch com / trocado por -)`);
  const text = readFile(file);
  if (text === null || text === undefined) return [...out, `${file}: não foi possível ler o fragmento`];
  for (const e of lintFragment(text).errors) out.push(`${file}:${e.line}: ${e.message}`);
  return out;
}

/**
 * Caminhos de fragmento que o PR cria ou altera (o caminho novo, no caso de renomeação).
 * @param {Change[]} changes Mudanças do PR.
 * @returns {string[]}
 */
function writtenFragments(changes) {
  return changes.filter((c) => c.status !== "D" && isFragmentPath(c.path)).map((c) => c.path);
}

/**
 * Caminhos de fragmento que o PR some do lugar (apagados ou o caminho antigo de uma renomeação).
 * @param {Change[]} changes Mudanças do PR.
 * @returns {string[]}
 */
function removedFragments(changes) {
  return changes.flatMap((c) => {
    if (c.status === "D" && isFragmentPath(c.path)) return [c.path];
    return c.status === "R" && c.oldPath && isFragmentPath(c.oldPath) ? [c.oldPath] : [];
  });
}

/**
 * Decide se o PR cumpre as regras de fragmentos de changelog.
 * @param {Change[]} changes Mudanças do PR contra a base.
 * @param {string} headRef Nome da branch do PR.
 * @param {(p: string) => string|null} readFile Leitor do conteúdo de um caminho no HEAD.
 * @param {{ blockChangelogEdit?: boolean }} [options] `blockChangelogEdit` troca o aviso da R1 por erro.
 * @returns {{ ok: boolean, headline: string, errors: string[], notes: string[] }}
 */
export function verdict(changes, headRef, readFile, { blockChangelogEdit = BLOCK_CHANGELOG_EDIT } = {}) {
  const cut = isReleaseCut(changes, headRef);
  const errors = [];
  const notes = [];
  const written = writtenFragments(changes);
  if (!cut && changes.some((c) => c.path === CHANGELOG_FILE)) {
    const msg = `\`${CHANGELOG_FILE}\` não se edita à mão: escreva a linha em \`${FRAGMENT_DIR}<slug>.md\` (ver \`${FRAGMENT_DIR}README.md\`).`;
    (blockChangelogEdit ? errors : notes).push(msg);
  }
  for (const file of written) errors.push(...fragmentErrors(file, readFile));
  if (!cut) for (const file of removedFragments(changes)) errors.push(`${file}: só o corte apaga ou renomeia fragmento (o corte consome os fragmentos)`);
  if (!cut && !written.length && changes.some((c) => VISIBLE_DIRS.some((d) => c.path.startsWith(d)))) {
    notes.push(`O PR toca \`client/\` ou \`relay/\` sem fragmento: se a mudança é visível, crie \`${FRAGMENT_DIR}<slug>.md\`.`);
  }
  const headline = errors.length ? errors[0] : (notes[0] || "Fragmentos de changelog em ordem.");
  return { ok: !errors.length, headline, errors, notes };
}

/**
 * Roda o git com os argumentos dados e devolve a saída padrão.
 * @param {string[]} args Argumentos do git.
 * @param {string} cwd Diretório de trabalho.
 * @returns {string}
 */
function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/**
 * Converte a saída de `git diff --name-status -M` em mudanças tipadas.
 * @param {string} out Saída do git.
 * @returns {Change[]}
 */
export function parseNameStatus(out) {
  return out.split("\n").filter(Boolean).map((line) => {
    const [code, a, b] = line.split("\t");
    const status = code[0] === "C" ? "A" : code[0];
    return status === "R" ? { status, path: b, oldPath: a } : { status, path: a };
  });
}

/**
 * Ponto de entrada: lista o que o PR alterou desde a base e aplica as regras.
 */
function main() {
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  const base = git(["merge-base", process.env.BASE_REF || process.argv[2] || "origin/develop", "HEAD"], root).trim();
  const changes = parseNameStatus(git(["diff", "--name-status", "-M", base, "HEAD"], root));
  const readFile = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : null);
  const result = verdict(changes, process.env.HEAD_REF || "", readFile);
  const lines = [...result.errors.map((e) => `- erro: ${e}`), ...result.notes.map((n) => `- aviso: ${n}`)];
  const markdown = `## Notas de lançamento: ${result.ok ? "OK" : "FALHOU"}\n\n${result.headline}\n\n${lines.join("\n")}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  for (const n of result.notes) console.log(`::warning::${n}`);
  for (const e of result.errors) console.log(`::error::${e}`);
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
