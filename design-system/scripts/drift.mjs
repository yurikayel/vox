#!/usr/bin/env node
/**
 * @file Teste de deriva: toda classe usada nas stories precisa existir nos CSS reais do app.
 * Reprova classe órfã (renomeada ou removida no app). Uso: `npm run drift` dentro de `design-system/`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const STORIES = path.join(AQUI, "..", "stories");
const CSS_DIR = path.join(AQUI, "..", "..", "client", "css");
/** Classes só de JS/estado no app (sem regra própria no CSS) e classes da própria galeria. */
const PERMITIDAS = new Set(["visible", "error", "info", "agora-ui", "dungeon-inline-status"]);

/**
 * Lista arquivos `.js` de uma pasta, recursivamente.
 * @param {string} dir Pasta.
 * @returns {string[]} Caminhos.
 */
function listar(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listar(p) : p.endsWith(".js") ? [p] : [];
  });
}

const css = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith(".css")).map((f) => fs.readFileSync(path.join(CSS_DIR, f), "utf8")).join("\n");
/** Classes que aparecem como seletor (`.nome`) em algum CSS do app. */
const CLASSES_NO_CSS = new Set([...css.matchAll(/\.(-?[a-zA-Z_][a-zA-Z0-9_-]*)/g)].map((m) => m[1]));
const orfas = [];
for (const arquivo of listar(STORIES)) {
  const texto = fs.readFileSync(arquivo, "utf8");
  for (const m of texto.matchAll(/class="([^"$]*)"/g)) {
    for (const cls of m[1].split(/\s+/).filter(Boolean)) {
      if (cls.startsWith("ds-") || PERMITIDAS.has(cls)) continue;
      if (!CLASSES_NO_CSS.has(cls)) orfas.push(`${path.relative(STORIES, arquivo)}: .${cls}`);
    }
  }
}
if (orfas.length) {
  console.error(`Classes das stories sem regra nos CSS do app (${orfas.length}):\n${[...new Set(orfas)].join("\n")}`);
  process.exit(1);
}
console.log("Deriva: nenhuma classe órfã nas stories.");
