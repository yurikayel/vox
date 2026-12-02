/**
 * @file Resolução dos testes de cada módulo Tier A para o mutador (PM-112): a união dos testes pelo nome com os que
 * importam o módulo, com teto, e a subida pelos importadores quando nenhum dos dois existe.
 */
import fs from "node:fs";
import path from "node:path";

/** Teto de testes por módulo quando há mais que isso: o gate roda a lista inteira a cada mutante (92 testes levavam 19 s por rodada). */
export const MAX_RESOLVED_TESTS = 12;

/** Testes do próprio mutador: rodam o `mutate-tier-a.mjs` por dentro, levam segundos e não exercitam o módulo mutado. */
const MUTATOR_SCRIPT = "mutate-tier-a.mjs";

/** `import` estático, dinâmico ou de efeito com caminho relativo (grupo 1). */
const RELATIVE_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;

const toPosix = (filePath) => filePath.replace(/\\/g, "/");

/**
 * Tira os comentários `/* *\/` e `//` do texto, para um `import` escrito dentro de um comentário não contar.
 * @param {string} body Texto do arquivo.
 * @returns {string}
 */
export function stripComments(body) {
  return body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/**
 * Caminhos (POSIX, relativos à raiz) que o arquivo importa por caminho relativo.
 * @param {string} fromRel Caminho relativo do arquivo que importa.
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]}
 */
function importedPaths(fromRel, root) {
  const body = stripComments(fs.readFileSync(path.join(root, fromRel), "utf8"));
  return [...body.matchAll(RELATIVE_IMPORT)].map((m) => toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), m[1]))));
}

/**
 * Módulos de `client/js/` que importam `relFile` diretamente (import estático ou dinâmico com caminho relativo).
 * @param {string} relFile Caminho relativo do módulo importado.
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]} Caminhos relativos (POSIX) dos importadores diretos.
 */
function directImporters(relFile, root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".js") && rel !== relFile && importedPaths(rel, root).includes(relFile)) found.push(rel);
    }
  };
  walk("client/js");
  return found;
}

/** Testes que citam o módulo pelo caminho (texto), em ordem alfabética: usado só na subida pelos importadores. */
function testsCiting(norm, root) {
  const testsDir = path.join(root, "tests");
  const suffix = `/${path.basename(norm)}`;
  return fs.readdirSync(testsDir).filter((f) => f.endsWith(".test.js")).sort().filter((f) => {
    const body = fs.readFileSync(path.join(testsDir, f), "utf8");
    return body.includes(norm) || body.includes(suffix);
  }).map((f) => `tests/${f}`);
}

/**
 * Limita os testes que importam o módulo ao teto: os do nome ficam sempre; dos demais entram os menores primeiro (os mais
 * focados e mais rápidos), até completar `MAX_RESOLVED_TESTS`.
 * @param {string[]} importers Testes que importam o módulo (`tests/x.test.js`).
 * @param {string[]} named Testes pelo nome, que não saem.
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]} Os importadores que entram.
 */
function capImporters(importers, named, root) {
  const room = Math.max(0, MAX_RESOLVED_TESTS - named.length);
  const extra = importers.filter((f) => !named.includes(f));
  if (extra.length <= room) return extra;
  return extra
    .map((f) => ({ f, size: fs.statSync(path.join(root, f)).size }))
    .sort((x, y) => x.size - y.size || x.f.localeCompare(y.f))
    .slice(0, room)
    .map((x) => x.f);
}

/** Testes de `tests/` cujo `import` resolve para `norm`; citar o caminho em texto ou comentário não conta, e os testes do próprio mutador ficam de fora. */
function testsImportingModule(norm, root) {
  const testsDir = path.join(root, "tests");
  return fs.readdirSync(testsDir).filter((f) => f.endsWith(".test.js")).sort().filter((f) => {
    if (fs.readFileSync(path.join(testsDir, f), "utf8").includes(MUTATOR_SCRIPT)) return false;
    return importedPaths(`tests/${f}`, root).includes(norm);
  }).map((f) => `tests/${f}`);
}

/**
 * Resolve arquivos de teste correspondentes a um módulo Tier A em `tests/`: a união dos testes pelo nome
 * (`<stem>.test.js`, `<stem>-*`) com os que importam o módulo diretamente (um teste de outro nome que o exercita também
 * mata mutantes; só o nome subestimava o escore). Se nenhum dos dois existe, sobe pelos importadores (do mais próximo ao
 * mais distante) até achar testes que o exercitam por dentro deles. Nunca remove testes que já eram resolvidos.
 * @param {string} relFile Caminho relativo do módulo (ex.: `client/js/sig-format.js`).
 * @param {string} root Diretório raiz do repositório.
 * @returns {string[]} Lista ordenada de caminhos relativos em `tests/*.test.js`.
 */
export function resolveTestsForFile(relFile, root) {
  const testsDir = path.join(root, "tests");
  if (!fs.existsSync(testsDir)) return [];
  const norm = toPosix(relFile);
  const stem = path.basename(norm, ".js");
  const named = fs.readdirSync(testsDir).filter((f) => f.endsWith(".test.js") && (f === `${stem}.test.js` || f.startsWith(`${stem}-`))).sort().map((f) => `tests/${f}`);
  const direct = [...new Set([...named, ...capImporters(testsImportingModule(norm, root), named, root)])].sort();
  if (direct.length > 0) return direct;
  const seen = new Set([norm]);
  let level = [norm];
  while (level.length > 0) {
    const tests = [...new Set(level.flatMap((m) => testsCiting(m, root)))].sort();
    if (tests.length > 0) return tests;
    level = [...new Set(level.flatMap((m) => directImporters(m, root)))].filter((m) => !seen.has(m));
    level.forEach((m) => seen.add(m));
  }
  return [];
}
