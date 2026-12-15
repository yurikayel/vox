/**
 * @file Os textos do post memento não citam nome de produto: a medição no navegador é descrita como "no navegador".
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ARQUIVOS = ["docs/legal/acervo-memento.md", "tests/memento-fit.test.js", "e2e/test_memento_e2e.py", "client/js/render/memento-fit.js"];
const PRODUTOS = /(?<![-\w])(chromium|chrome|firefox|safari|webkit)\b/i; // "feed-chrome.js" é nome de módulo, não produto

test("os textos do memento descrevem a medição como no navegador, sem nome de produto", () => {
  const achados = ARQUIVOS.filter((a) => PRODUTOS.test(fs.readFileSync(new URL(`../${a}`, import.meta.url), "utf8")));
  assert.deepEqual(achados, []);
});
