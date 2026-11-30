/**
 * @file Alvos de toque de pelo menos 24 px (WCAG 2.5.8, F80): o texto de `client/css/sv-agora.css` crava o `min-height` e
 * o `min-width` dos botões de texto discretos (Editar e Apagar do post, "Algo errado aqui?" do rodapé e "Desfazer" do
 * toast). A medição no navegador está em `e2e/test_alvos_24px_e2e.py` (só roda no nightly).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as css from "./helpers/css-contrato.js";

const texto = readFileSync(new URL("../client/css/sv-agora.css", import.meta.url), "utf8");
const SELETORES = [".btn-text-quiet", ".app-footer-feedback", ".vox-toast-undo"];

/** Valor de uma propriedade da regra, em px (rem = 16 px), ou `null` se faltar. */
function emPx(seletor, propriedade) {
  const corpo = css.ruleBody(texto, seletor);
  const m = new RegExp(String.raw`(?:^|;)\s*${propriedade}:\s*([\d.]+)(rem|px)`).exec(corpo);
  return m ? Number(m[1]) * (m[2] === "rem" ? 16 : 1) : null;
}

for (const seletor of SELETORES) {
  test(`${seletor}: altura e largura mínimas de 24 px`, () => {
    assert.ok((emPx(seletor, "min-height") ?? 0) >= 24, `${seletor}: min-height de pelo menos 24 px`);
    assert.ok((emPx(seletor, "min-width") ?? 0) >= 24, `${seletor}: min-width de pelo menos 24 px`);
  });
}

test("os botões crescem a área clicável sem mudar o texto: centralizam e não mexem em cor nem em tamanho de letra", () => {
  const corpo = css.ruleBody(texto, ".btn-text-quiet");
  assert.match(corpo, /display:\s*inline-flex/);
  assert.match(corpo, /align-items:\s*center/);
  assert.match(corpo, /justify-content:\s*center/);
  assert.doesNotMatch(corpo, /(?:^|;)\s*(?:color|font-size|font-weight|background)\s*:/, "o visual do texto não muda");
});

test("a regra usa rem, sem !important e sem @media", () => {
  const corpo = css.ruleBody(texto, ".vox-toast-undo");
  assert.doesNotMatch(corpo, /!important/);
  assert.match(corpo, /min-height:\s*1\.5rem/);
  assert.match(corpo, /min-width:\s*1\.5rem/);
  css.assertNoImportant(texto, "sv-agora.css");
});
