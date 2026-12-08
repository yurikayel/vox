/**
 * @file Contrato de CSS da faixa "ler antes de entrar" no celular: ela sobe acima da barra de navegação inferior
 * (antes ficava em `bottom: 0` e cobria Vote, Comunidades, Mensagens e Perfil), o botão tem alvo de 44px, o conteúdo
 * reserva o espaço da faixa e há borda visível em `forced-colors`. Análise de texto, sem navegador.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readCss, ruleBody } from "./helpers/css-contrato.js";

const css = readCss("style.css");
const bloco = css.slice(css.indexOf(".read-first-banner {"), css.indexOf("Sistema de UI compartilhado"));

test("no celular a faixa sobe acima da barra de navegação de 58px", () => {
  assert.match(bloco, /@media \(max-width: 47\.99em\)\s*\{\s*\.read-first-banner \{[^}]*bottom: calc\(58px \+ env\(safe-area-inset-bottom/);
});

test("o botão de entrar tem alvo de 44px e o conteúdo reserva o espaço da faixa", () => {
  assert.match(ruleBody(css, ".read-first-banner .btn"), /min-height: 44px/);
  assert.match(ruleBody(css, "body:has(.read-first-banner)"), /padding-bottom: 4\.5rem/);
});

test("em forced-colors a borda da faixa não depende dos tokens", () => {
  assert.match(bloco, /@media \(forced-colors: active\)\s*\{\s*\.read-first-banner \{[^}]*CanvasText/);
});

test("a faixa usa os tokens --ui-* nas medidas do celular", () => {
  assert.match(ruleBody(css, ".read-first-banner"), /var\(--ui-space-/);
});
