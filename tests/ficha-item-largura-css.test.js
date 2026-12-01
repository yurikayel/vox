/**
 * @file Linha do novo item da mochila (Ficha, aba Itens): o texto de `client/css/sv-ficha.css` crava as regras que dão
 * largura ao campo do nome no computador. A medição no navegador está em `e2e/test_ficha_assistente_e2e.py` (só roda no
 * nightly); aqui a regra é conferida no `npm test`: a partir de 1024 px a linha quebra e o campo (ou o envoltório dele, se
 * houver) tem `flex: 1 1 14rem`, mirando o filho direto da linha; o envoltório e o campo dentro dele preenchem a largura.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../client/css/sv-ficha.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const FORM = '[data-dungeon="add-item-form"]';

/** Corpo do `@media (min-width: <px>px)` pedido, ou `null`. */
function mediaMinWidth(px) {
  const m = css.match(new RegExp(String.raw`@media \(min-width: ${px / 16}em\) \{\n([\s\S]*?)\n\}`));
  return m ? m[1] : null;
}

/** O CSS sem os blocos de `@media`, para conferir o que vale em qualquer largura. */
const foraDeMedia = css.replace(/@media [^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");

test("a partir de 1024 px a linha do novo item quebra (flex-wrap), só no formulário do item", () => {
  const bloco = mediaMinWidth(1024);
  assert.ok(bloco, "existe um @media (min-width: 1024px)");
  assert.ok(bloco.includes(`${FORM} .dungeon-input-row { flex-wrap: wrap; }`), "a linha do add-item-form quebra");
  assert.equal(/(^|\n)\s*\.dungeon-input-row\s*\{[^}]*flex-wrap/.test(css), false, "nenhuma outra linha de campos ganha flex-wrap");
  assert.equal(foraDeMedia.includes("flex-wrap: wrap"), false, "abaixo de 1024 px a linha segue em coluna, sem flex-wrap");
});

test("o filho direto da linha (o campo ou o envoltório do nome) parte de 14 rem e pode encolher a zero", () => {
  const bloco = mediaMinWidth(1024);
  assert.ok(bloco, "existe um @media (min-width: 1024px)");
  const regra = `${FORM} .dungeon-input-row > :is(#dungeon-item-label, .dungeon-item-name-field) { flex: 1 1 14rem; min-width: 0; }`;
  assert.ok(bloco.includes(regra), "a regra mira o filho direto da linha");
  assert.equal(css.split("flex: 1 1 14rem").length - 1, 1, "só uma regra com a largura de partida");
  assert.equal(foraDeMedia.includes("14rem"), false, "a largura de partida não vale abaixo de 1024 px");
  assert.equal(/#dungeon-item-label\s*\{/.test(css), false, "nada de flex direto no campo: dentro de uma coluna flex o flex-basis vira altura");
});

test("o envoltório do nome é uma coluna que o campo preenche, em qualquer largura", () => {
  assert.ok(
    foraDeMedia.includes(`${FORM} .dungeon-item-name-field { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; }`),
    "envoltório em coluna, sem largura mínima própria",
  );
  assert.ok(foraDeMedia.includes(`${FORM} .dungeon-item-name-field > .dungeon-input { width: 100%; }`), "o campo preenche o envoltório");
});

test("a regra do computador não invade 768 a 1023 px", () => {
  assert.equal(mediaMinWidth(768), null);
  assert.equal(mediaMinWidth(1023), null);
  assert.equal(css.includes("min-width: 64em"), true, "1024 px = 64em");
});

test("o envoltório do nome no markup não leva style inline: o CSS da folha é quem manda na largura", () => {
  const fonte = readFileSync(new URL("../client/js/dungeon/screen-sheet-inventory.js", import.meta.url), "utf8");
  const tag = fonte.match(/<div class="dungeon-item-name-field"[^>]*>/);
  assert.ok(tag, "o envoltório existe no markup");
  assert.equal(/\sstyle=/.test(tag[0]), false, "um style= inline venceria o CSS sem !important");
});

test("o seletor de armadura tem piso de 9 rem e não encolhe: a linha quebra antes de espremê-lo", () => {
  assert.ok(css.includes("> #dungeon-item-armor-kind { flex-shrink: 0; min-width: 9rem; }"), "piso do seletor de armadura na regra do computador");
});
