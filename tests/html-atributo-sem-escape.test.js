/**
 * Guarda de classe (F135): em `client/js/app`, valor interpolado num atributo HTML (`attr="${expr}"`) tem de passar por
 * `escapeHtml`/`encodeURIComponent`/`CSS.escape`, ser constante em MAIÚSCULAS ou ternário de literais. O que já estava
 * sem escape quando a guarda nasceu fica em `tests/fixtures/html-atributo-sem-escape.baseline.json` (dívida): a lista só
 * pode encolher. Ocorrência nova falha; entrada da lista que sumiu também falha (apague-a do arquivo).
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const APP_DIR = path.join(import.meta.dirname, "..", "client", "js", "app");
const BASELINE = path.join(import.meta.dirname, "fixtures", "html-atributo-sem-escape.baseline.json");
const ATTR_INTERPOLATION = /=\s*["']\$\{((?:[^{}]|\{[^{}]*\})*)\}/g;
const SAFE_EXPR = [
  /^(?:render\.)?(?:escapeHtml|escapeAttr)\(/,
  /^(?:encodeURIComponent|CSS\.escape)\(/,
  /^[A-Z][A-Z0-9_]*(?:\.[A-Z][A-Z0-9_]*)*$/,
  /^[\w.]+\.[A-Z][A-Z0-9_]+$/,
  /^[\w.!=\s]+\?\s*"[^"$]*"\s*:\s*"[^"$]*"$/,
];

/**
 * Interpolações de atributo sem escape num texto de código.
 * @param {string} src Código-fonte.
 * @returns {string[]} Expressões sem escape, na ordem em que aparecem.
 */
export function unescapedAttributeExpressions(src) {
  const found = [];
  for (const m of src.matchAll(ATTR_INTERPOLATION)) {
    const expr = m[1].trim();
    if (!SAFE_EXPR.some((re) => re.test(expr))) found.push(expr);
  }
  return found;
}

/** Ocorrências do app como `arquivo :: expressão` (com repetição). */
function currentFindings() {
  const out = [];
  for (const file of fs.readdirSync(APP_DIR).filter((f) => f.endsWith(".js")).sort()) {
    const src = fs.readFileSync(path.join(APP_DIR, file), "utf8");
    for (const expr of unescapedAttributeExpressions(src)) out.push(`${file} :: ${expr}`);
  }
  return out;
}

const countBy = (list) => list.reduce((acc, x) => acc.set(x, (acc.get(x) || 0) + 1), new Map());

test("guarda — o detector pega atributo sem escape e deixa passar o escapado", () => {
  assert.deepEqual(unescapedAttributeExpressions('`<div data-x="${id}">`'), ["id"]);
  assert.deepEqual(unescapedAttributeExpressions("`<a href='${u.url}'>`"), ["u.url"]);
  assert.deepEqual(unescapedAttributeExpressions('`<a data-x="${escapeHtml(id)}" y="${encodeURIComponent(k)}" z="${CSS.escape(q)}">`'), []);
  assert.deepEqual(unescapedAttributeExpressions('`<i id="${BANNER_ID}" n="${cfg.MAX_LEN}" a="${on ? "true" : "false"}">`'), []);
  assert.deepEqual(unescapedAttributeExpressions('`<p>${texto}</p>`'), [], "texto fora de atributo não conta aqui");
});

test("guarda — nenhuma interpolação nova sem escape em atributo de client/js/app", () => {
  const baseline = countBy(JSON.parse(fs.readFileSync(BASELINE, "utf8")));
  const now = countBy(currentFindings());
  const novas = [...now].filter(([k, n]) => n > (baseline.get(k) || 0)).map(([k]) => k);
  assert.deepEqual(novas, [], "escape com escapeHtml(...) (ou encodeURIComponent/CSS.escape); não acrescente à dívida");
  const velhas = [...baseline].filter(([k, n]) => n > (now.get(k) || 0)).map(([k]) => k);
  assert.deepEqual(velhas, [], "corrigido: apague a entrada de tests/fixtures/html-atributo-sem-escape.baseline.json");
});
