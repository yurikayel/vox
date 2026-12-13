/**
 * @file Contrato de CSS da base do celular: um único token para a altura da barra (`--nav-bottom-h`), a ordem de
 * empilhamento barra > faixa fixa, o toast de status que pousa acima das duas no celular (nunca sobre o cabeçalho nem a
 * navegação) e o contorno em `forced-colors`. Análise de texto, sem navegador.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readCss, ruleBody } from "./helpers/css-contrato.js";

const css = readCss("style.css");
const mesa = readCss("sv-mesa-visual.css");

test("a altura da barra é um token só e não há 58px repetido nas faixas", () => {
  assert.match(css, /--nav-bottom-h:\s*58px/);
  assert.equal((css.match(/--nav-bottom-h:\s*58px/g) || []).length, 1);
  assert.doesNotMatch(css, /calc\(58px \+ env/);
  assert.match(css, /--ui-bottom-nav:\s*calc\(var\(--nav-bottom-h\) \+ env\(safe-area-inset-bottom/);
});

test("barra acima da faixa, por token de z-index", () => {
  const z = (nome) => Number(css.match(new RegExp(String.raw`--z-${nome}:\s*(\d+)`))[1]);
  assert.ok(z("nav-bottom") > z("faixa"));
  assert.match(ruleBody(css, ".app-sidebar.tab-bar"), /z-index: var\(--z-nav-bottom/);
  assert.match(ruleBody(css, ".account-exit-banner"), /z-index: var\(--z-faixa/);
  assert.match(ruleBody(css, ".read-first-banner"), /z-index: var\(--z-faixa/);
  assert.match(ruleBody(css, ".vox-toast"), /z-index: var\(--z-toast/);
});

test("as faixas do celular sobem acima da barra pelo token", () => {
  assert.match(css, /\.account-exit-banner \{[^}]*bottom: var\(--ui-bottom-nav\)/);
  assert.match(css, /\.read-first-banner \{[^}]*bottom: var\(--ui-bottom-nav\)/);
});

test("no celular o toast pousa acima da barra e da faixa e o desktop não muda", () => {
  assert.match(css, /--toast-bottom:\s*calc\(var\(--nav-bottom\) \+ var\(--faixa-h\)/);
  assert.match(css, /--nav-bottom:\s*0px/);
  const mobile = css.match(/@media \(max-width: 47\.99em\)\s*\{\s*\.vox-toast \{([^}]*)\}/)?.[1] ?? "";
  assert.match(mobile, /top: auto/);
  assert.match(mobile, /bottom: var\(--toast-bottom\)/);
  assert.match(ruleBody(css, ".vox-toast"), /top: 4\.5rem/);
});

test("a mesa usa o mesmo token e não cobre a barra", () => {
  assert.match(mesa, /body:has\(\.dungeon-sanctum\) \.vox-toast \{[^}]*bottom: var\(--toast-bottom/);
});

test("em forced-colors toast, faixa e barra têm contorno", () => {
  const forcado = css.slice(css.indexOf(".vox-toast.error { border: 1px solid CanvasText; }") - 80);
  assert.match(forcado, /\.vox-toast,\s*\.vox-toast\.error \{ border: 1px solid CanvasText/);
  assert.match(forcado, /\.account-exit-banner \{ border-top: 1px solid CanvasText/);
  assert.match(forcado, /\.app-sidebar\.tab-bar \{ border-top: 1px solid CanvasText/);
});
