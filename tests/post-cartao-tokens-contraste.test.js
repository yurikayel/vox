/**
 * @file Tokens do cartão de post nos dois temas (WCAG 1.4.3, 1.4.11 e 2.4.7): `--post-muted` e `--post-hover` passam de
 * 4,5:1 como texto e `--post-like` e o contorno de foco passam de 3:1, sobre o fundo do tema e sobre a pior mancha
 * colorida (matiz de 0 a 359 a 20% de opacidade; `multiply` no claro) sobre a tela de referência do desenho (branco no
 * claro e preto no escuro, a medição da seção 3.3). Sobre o `--bg` quente do claro (#f3f1ec) o cinza #595959 cai para
 * 4,42:1 no pior matiz: o PR dos posts coloridos varre os 360 matizes sobre o fundo real antes de ligar a cor. Os valores vêm da cascata real
 * (`helpers/css-cascata.js`) pelos caminhos `data-color-mode` e `prefers-color-scheme`. Também trava a regra do bloco
 * único: hover e foco menta, contorno só em `:focus-visible`, coração só no ícone e o fixado sem `!important`.
 */
import "./setup.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildChain, cascade, themeTokens } from "./helpers/css-cascata.js";
import { assertRatio, hexOf, readSheet } from "./helpers/css-tema.js";

const ENVS = [
  ["dark", "atributo", { mode: "dark" }],
  ["dark", "automático", { scheme: "dark" }],
  ["light", "atributo", { mode: "light" }],
  ["light", "automático", { scheme: "light" }],
];
const WASH_ALPHA = 0.2;
const BAR = "html > body > div.app-layout.agora-ui > article.post > div.post-toolbar > button.action-btn.btn-like.active";

/** Canais 0..255 de `#rrggbb`. */
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `#rrggbb` de canais 0..255. */
function toHex(c) {
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Canais 0..255 de `hsl(h 75% l%)`. */
function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
}

/** Pior pixel sobre `bg`: mancha de 20% nos tons 45% e 55% (os do protótipo) de cada matiz. */
function washes(bg, theme) {
  const base = rgb(bg);
  const out = [];
  for (let h = 0; h < 360; h += 1) {
    for (const l of [0.45, 0.55]) {
      const c = hsl(h, 0.75, l);
      const layer = theme === "light" ? base.map((b, i) => (b * c[i]) / 255) : c;
      out.push(toHex(base.map((b, i) => b * (1 - WASH_ALPHA) + layer[i] * WASH_ALPHA)));
    }
  }
  return out;
}

/** Fundos a conferir: o do tema e as manchas sobre a tela de referência do desenho (branco no claro, preto no escuro). */
function backgrounds(tokens, theme) {
  const bg = hexOf(tokens, "--bg");
  assert.ok(bg, `${theme}: --bg não resolveu`);
  return [bg, ...washes(theme === "light" ? "#ffffff" : "#000000", theme)];
}

/** Menor razão de `fg` contra todos os fundos, falhando se passar abaixo de `min`. */
function assertOnAll(label, fg, bgs, min) {
  assert.ok(fg, `${label}: cor não resolveu`);
  for (const bg of bgs) assertRatio(label, fg, bg, min);
}

describe("tokens do cartão de post: contraste nos dois temas", () => {
  for (const [theme, via, env] of ENVS) {
    it(`tema ${theme} (${via}): texto 4,5:1; ícone e foco 3:1`, () => {
      const tokens = themeTokens(env);
      const bgs = backgrounds(tokens, theme);
      for (const name of ["--post-muted", "--post-hover", "--text"]) {
        assertOnAll(`${theme}/${via} ${name}`, hexOf(tokens, name), bgs, 4.5);
      }
      assertOnAll(`${theme}/${via} --post-like (ícone)`, hexOf(tokens, "--post-like"), bgs, 3);
      assertOnAll(`${theme}/${via} contorno de foco`, hexOf(tokens, "--post-hover"), bgs, 3);
    });
  }

  it("os valores do claro são os escurecidos e os do escuro ficam como aprovados", () => {
    const light = themeTokens({ mode: "light" });
    const dark = themeTokens({ mode: "dark" });
    assert.deepEqual(["--post-muted", "--post-hover", "--post-like"].map((n) => hexOf(light, n)), ["#595959", "#00625d", "#d6243a"]);
    assert.deepEqual(["--post-muted", "--post-hover", "--post-like"].map((n) => hexOf(dark, n)), ["#a8a8a8", "#78d6cf", "#ff3040"]);
  });
});

describe("bloco CSS do cartão de post", () => {
  const value = (path, props, states = []) => cascade(buildChain(path, states), props)?.value;

  it("hover e foco usam o menta do tema", () => {
    for (const state of ["hover", "focus-visible"]) {
      assert.equal(value(BAR, ["color"], [state]), "var(--post-hover)", state);
    }
  });

  it("curtido: o número fica na cor do texto e só o ícone leva o vermelho", () => {
    assert.equal(value(BAR, ["color"]), "var(--text)");
    assert.equal(value(`${BAR} > svg.action-icon`, ["fill"]), "var(--post-like)");
    assert.equal(value(`${BAR} > svg.action-icon`, ["stroke"]), "var(--post-like)");
  });

  it("o contorno de foco existe só em :focus-visible, com 2 px e afastamento de 3 px", () => {
    assert.match(value(BAR, ["outline"], ["focus-visible"]), /^2px solid var\(--post-hover\)$/);
    assert.equal(value(BAR, ["outline-offset"], ["focus-visible"]), "3px");
    for (const state of ["hover", "focus"]) {
      assert.notEqual(value(BAR, ["outline"], [state]), "2px solid var(--post-hover)", `sem contorno em :${state}`);
    }
  });

  it("a barra do post com foto (post-ig-toolbar) segue as mesmas regras", () => {
    const photo = "html > body > div.app-layout.agora-ui > article.post.post-layout-photo > div.post-ig-toolbar > div.post-ig-toolbar-left > button.action-btn.btn-like.active";
    for (const state of ["hover", "focus-visible"]) assert.equal(value(photo, ["color"], [state]), "var(--post-hover)", state);
    assert.equal(value(photo, ["color"]), "var(--text)");
    assert.equal(value(`${photo} > svg.action-icon`, ["fill"]), "var(--post-like)");
    assert.equal(value(photo, ["outline-offset"], ["focus-visible"]), "3px");
    assert.notEqual(value(photo, ["outline"], ["focus"]), "2px solid var(--post-hover)");
  });

  it("o reino subVersus (sempre escuro) refaz os tokens escuros mesmo com a raiz no claro", () => {
    for (const mode of ["light", "dark"]) {
      const sala = buildChain(`html[data-color-mode="${mode}"] > div.dungeon-sanctum[data-realm="subversus"]`);
      const got = ["--post-hover", "--post-muted", "--post-like"].map((n) => cascade(sala, [n], undefined, { scheme: "light" })?.value);
      assert.deepEqual(got, ["#78d6cf", "#a8a8a8", "#ff3040"], mode);
    }
  });

  it("o cinza de apoio do tempo e do separador vem do token", () => {
    const meta = "html > body > div.app-layout.agora-ui > article.post > div > span.post-meta";
    assert.equal(value(meta, ["color"]), "var(--post-muted)");
  });

  it("o fixado não usa !important em agora.css nem em style.css", () => {
    for (const file of ["agora.css", "style.css"]) {
      const regras = readSheet(file).match(/[^{}]*post-pinned-highlight[^{}]*\{[^}]*\}/g) ?? [];
      for (const regra of regras) assert.doesNotMatch(regra, /!important/, `${file}: ${regra.trim()}`);
    }
  });

  it("movimento reduzido desliga a transição e a animação dos botões da barra", () => {
    const css = readSheet("agora.css");
    const m = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.agora-ui \.post :is\(\.post-toolbar, \.post-ig-toolbar\) \.action-btn,[^{]*\{([^}]*)\}/);
    assert.ok(m, "bloco de movimento reduzido da barra não encontrado");
    assert.match(m[1], /transition:\s*none/);
    assert.match(m[1], /animation:\s*none/);
  });
});
