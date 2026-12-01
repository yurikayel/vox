/**
 * @file Layout da Mesa: fronteira desktop em 1024px, alvos de toque de 44px e redução de movimento.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const layout = readFileSync(new URL("../client/css/dungeon-layout.css", import.meta.url), "utf8");
const agora = readFileSync(new URL("../client/css/agora.css", import.meta.url), "utf8");
const svFicha = readFileSync(new URL("../client/css/sv-ficha.css", import.meta.url), "utf8");

function block(css, header) {
  const start = css.indexOf(header);
  assert.ok(start >= 0, `bloco ausente: ${header}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
    if (depth === 0) return css.slice(open + 1, i);
  }
  return "";
}

test("breakpoint: desktop a partir de 1024px e mobile abaixo, sem restos de 820/960 na Mesa", () => {
  assert.match(block(layout, "@media (min-width: 64em)"), /dungeon-z3-drawer/);
  assert.match(block(layout, "@media (max-width: 63.99em)"), /dungeon-tactics-tools/);
  assert.doesNotMatch(layout, /min-width: 960px|max-width: 820px/);
  assert.match(block(agora, "@media (max-width: 63.99em) {\n  .dungeon-hero-camp"), /dungeon-mobile-dock \{ display: flex/);
});

test("toque: 44x44 em pointer coarse e em telas estreitas para todos os controles da Mesa", () => {
  const touch = block(layout, "@media (pointer: coarse), (max-width: 63.99em)");
  for (const cls of [".dungeon-chip-btn", ".dungeon-grid-cell", ".dungeon-action-remove", ".dungeon-file-trigger"]) {
    assert.ok(touch.includes(cls), `${cls} sem alvo de toque`);
  }
  assert.match(touch, /min-height: 44px/);
  assert.match(touch, /min-width: 44px/);
  assert.match(touch, /dungeon-field-mini \.dungeon-input \{\s*min-height: 44px/);
});

test("HUD no celular: o personagem e o grupo somem e a linha móvel aparece só abaixo de 64em (L5)", () => {
  const celular = block(agora, "@media (max-width: 63.99em) {\n  .dungeon-hud-own");
  assert.match(celular, /\.dungeon-hud-own, \.dungeon-hud-party \{ display: none; \}/);
  assert.match(celular, /\.dungeon-hud-mobile-line \{ display: block; \}/);
});

test("HUD no celular: a fila do HUD rola na horizontal só abaixo de 64em, no desktop quebra linha (L7)", () => {
  const celular = block(agora, "@media (max-width: 63.99em) {\n  .dungeon-hud.dungeon-chips-row");
  assert.match(celular, /flex-wrap: nowrap; overflow-x: auto/);
});

test("ficha estreita: as margens menores valem até 22.5em (360 px com a fonte padrão), nem mais nem menos (G7)", () => {
  const estreita = block(svFicha, "@media (max-width: 22.5em)");
  assert.match(estreita, /\.dungeon-sanctum \.dungeon-main \{\s*padding-inline: var\(--space-sm\)/);
  assert.match(estreita, /\.dungeon-sheet-main \.dungeon-panel \{\s*padding-inline: var\(--space-md\)/);
  assert.equal(svFicha.match(/@media \(max-width:/g).length, 2, "a ficha tem duas queries de largura: as margens estreitas e o aviso flutuante");
});

test("movimento: prefers-reduced-motion zera animação e transição na Mesa", () => {
  const reduced = block(layout, "@media (prefers-reduced-motion: reduce)");
  assert.match(reduced, /animation-duration: 0\.01ms !important/);
  assert.match(reduced, /transition-duration: 0\.01ms !important/);
  assert.match(reduced, /\.dungeon-sanctum/);
});
