#!/usr/bin/env node
/**
 * @file Auditoria do gênero da marca nos textos que a pessoa lê.
 *
 * "Vox" é feminino ("a Vox", "da Vox", "na Vox", "à Vox", "pela Vox") e "subVersus" é masculino ("o subVersus").
 * Reprova "o/do/no/ao/pelo/num/dum Vox" (maiúsculo incluído) e "a/da/na/pela/à subVersus".
 *
 * Escopo: `client/**` (`.js` e `.html`) e `README.md`. Ficam de fora `LICENSE`, nomes de arquivo, URLs (removidas da
 * linha antes de olhar), identificadores (o padrão exige espaço entre artigo e marca) e as exceções documentadas em
 * `scripts/brand-gender.allow.json`.
 *
 * Nome composto com o próprio gênero não é a marca sozinha: "o Vox Relay", "o Vox PWA", "no Vox Populi" ficam
 * liberados quando "Vox" é seguido de palavra com inicial maiúscula (regra `composto`).
 *
 * A dívida antiga fica em `scripts/brand-gender-debt.json`, como catraca: por arquivo, só pode diminuir. Achado em
 * arquivo fora da dívida reprova; dívida paga que continua no arquivo também (rode `--prune`).
 *
 * Uso: `npm run audit:brand` · `npm run audit:brand -- --prune` (só remove dívida paga; nunca acrescenta).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEBT_FILE = path.join(ROOT, "scripts", "brand-gender-debt.json");
const ALLOW_FILE = path.join(ROOT, "scripts", "brand-gender.allow.json");
const SCAN_DIRS = ["client"];
const SCAN_FILES = ["README.md"];
const SCAN_EXT = new Set([".js", ".html"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "vendor"]);

const URL_RE = /(?:https?:\/\/|www\.)[^\s"'`<>)]+/g;
const VOX_MASC_RE = /(?<![\p{L}\p{N}_./-])(?:[Oo]|[Dd]o|[Nn]o|[Aa]o|[Pp]elo|[Nn]um|[Dd]um)\s+Vox(?![\p{L}\p{N}_/@\\-]|\.\p{L})/gu;
const SUBVERSUS_FEM_RE = /(?<![\p{L}\p{N}_./-])(?:[Aa]|[Dd]a|[Nn]a|[Pp]ela|[Àà])\s+subVersus(?![\p{L}\p{N}_/@\\-]|\.\p{L})/gu;
const COMPOSTO_RE = /^\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/;

/**
 * Lê as exceções documentadas (frases exatas que o auditor deve aceitar).
 * @returns {string[]} Frases aceitas, como aparecem no texto.
 */
export function loadAllowedPhrases() {
  if (!fs.existsSync(ALLOW_FILE)) return [];
  const data = JSON.parse(fs.readFileSync(ALLOW_FILE, "utf8"));
  return Array.isArray(data.frases) ? data.frases.map((f) => f.frase) : [];
}

/**
 * Procura gênero errado da marca em um trecho de texto.
 * @param {string} text Conteúdo do arquivo (qualquer número de linhas).
 * @param {string[]} [allowed] Frases exatas aceitas (exceções documentadas).
 * @returns {{line: number, match: string, rule: string}[]} Achados, em ordem de linha.
 */
export function findBrandGenderViolations(text, allowed = []) {
  const found = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(URL_RE, (u) => " ".repeat(u.length));
    for (const [re, rule] of [[VOX_MASC_RE, "vox-feminino"], [SUBVERSUS_FEM_RE, "subversus-masculino"]]) {
      for (const m of line.matchAll(re)) {
        const after = line.slice(m.index + m[0].length);
        if (rule === "vox-feminino" && COMPOSTO_RE.test(after)) continue;
        if (allowed.some((frase) => line.includes(frase) && frase.includes(m[0]))) continue;
        found.push({ line: i + 1, match: m[0], rule });
      }
    }
  });
  return found;
}

/**
 * Lista, em caminho relativo com `/`, os arquivos do escopo da auditoria.
 * @param {string} [root] Raiz do repositório.
 * @returns {string[]} Arquivos `.js`/`.html` de `client/` e o README.
 */
export function listScopeFiles(root = ROOT) {
  const out = SCAN_FILES.filter((f) => fs.existsSync(path.join(root, f)));
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(rel); } else if (SCAN_EXT.has(path.extname(e.name))) out.push(rel);
    }
  };
  SCAN_DIRS.filter((d) => fs.existsSync(path.join(root, d))).forEach(walk);
  return out;
}

/**
 * Varre o escopo e conta os achados por arquivo.
 * @param {string} [root] Raiz do repositório.
 * @returns {Record<string, {line: number, match: string, rule: string}[]>} Só os arquivos com achado.
 */
export function scanRepo(root = ROOT) {
  const allowed = loadAllowedPhrases();
  const result = {};
  for (const rel of listScopeFiles(root)) {
    const hits = findBrandGenderViolations(fs.readFileSync(path.join(root, rel), "utf8"), allowed);
    if (hits.length) result[rel] = hits;
  }
  return result;
}

/**
 * Compara os achados com a dívida (catraca por arquivo).
 * @param {Record<string, unknown[]>} scan Resultado de `scanRepo`.
 * @param {Record<string, number>} debt Dívida: arquivo → quantidade tolerada.
 * @returns {{novos: string[], pagos: string[]}} Mensagens de arquivos que pioraram e de dívida já paga.
 */
export function compareWithDebt(scan, debt) {
  const novos = [];
  for (const [file, hits] of Object.entries(scan)) {
    const limit = debt[file] ?? 0;
    if (hits.length > limit) novos.push(`${file}: ${hits.length} achado(s), dívida tolerada ${limit}`);
  }
  const pagos = Object.entries(debt).filter(([file, n]) => (scan[file]?.length ?? 0) < n).map(([file]) => file);
  return { novos, pagos };
}

/**
 * Lê a dívida do disco.
 * @returns {Record<string, number>} Arquivo → quantidade tolerada.
 */
function loadDebt() {
  return fs.existsSync(DEBT_FILE) ? JSON.parse(fs.readFileSync(DEBT_FILE, "utf8")).arquivos ?? {} : {};
}

/** Ponto de entrada da linha de comando. */
function main() {
  const scan = scanRepo();
  const debt = loadDebt();
  if (process.argv.includes("--prune")) {
    const next = Object.fromEntries(Object.entries(debt).filter(([f]) => scan[f]).map(([f, n]) => [f, Math.min(n, scan[f].length)]));
    const file = JSON.parse(fs.readFileSync(DEBT_FILE, "utf8"));
    fs.writeFileSync(DEBT_FILE, `${JSON.stringify({ ...file, arquivos: next }, null, 1)}\n`);
    console.log("brand-gender: dívida paga removida.");
    return;
  }
  const { novos, pagos } = compareWithDebt(scan, debt);
  for (const f of novos) for (const h of scan[f.split(":")[0]]) console.error(`${f.split(":")[0]}:${h.line}  "${h.match}" (${h.rule})`);
  novos.forEach((m) => console.error(`FAIL ${m}`));
  pagos.forEach((f) => console.error(`FAIL dívida paga ainda listada: ${f} (rode npm run audit:brand -- --prune)`));
  if (novos.length || pagos.length) {
    console.error("Gênero da marca: \"a Vox\", \"da Vox\", \"na Vox\"; \"o subVersus\". Norma e exceções: docs/process/genero-da-marca.md");
    process.exit(1);
  }
  console.log(`brand-gender: OK (${Object.keys(debt).length} arquivo(s) em dívida).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
