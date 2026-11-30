/**
 * @file Reflow do Tópico a 320 px (F84): o texto de `client/css/sv-agora.css` crava que a barra de ações do post e do
 * tópico (`.post-toolbar`) quebra em duas linhas quando não cabe, com espaços em `rem` e sem nenhum `@media` novo em px
 * (a guarda de unidades em `em`). A medição no navegador está em `e2e/test_topico_reflow_e2e.py` (só roda no nightly).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../client/css/sv-agora.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Corpo da regra `.post-toolbar { … }` da folha. */
function regraDaBarra() {
  const m = semComentarios.match(/(?:^|\n)\.post-toolbar\s*\{([^}]*)\}/);
  assert.ok(m, "sv-agora.css tem a regra .post-toolbar");
  return m[1];
}

test("a barra de ações quebra de linha em vez de alargar a página", () => {
  assert.match(regraDaBarra(), /flex-wrap:\s*wrap/);
});

test("os espaços da barra estão em rem (nada de px novo) e as 6 ações não são escondidas", () => {
  const corpo = regraDaBarra();
  assert.match(corpo, /column-gap:\s*0\.25rem/, "o espaço entre o grupo e o ⋯ é de 0,25 rem, para a barra seguir em uma linha a 390 px");
  assert.match(corpo, /row-gap:\s*0\.25rem/);
  assert.doesNotMatch(corpo, /\d\s*px/, "sem px na regra");
  assert.doesNotMatch(corpo, /display:\s*none|visibility:\s*hidden|overflow/, "nada fica escondido nem cortado");
});

test("a regra vale em qualquer largura: não está dentro de nenhum @media (nada de px novo em @media)", () => {
  const foraDeMedia = semComentarios.replace(/@media [^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  assert.match(foraDeMedia, /(?:^|\n)\.post-toolbar\s*\{[^}]*flex-wrap:\s*wrap/, "a regra fica fora de qualquer @media");
});
