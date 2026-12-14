/**
 * @file Contraste do botão "Nome e foto da Meta" (`.oauth-btn--meta`): o texto é branco e o fundo era `#1877f2`, que dá
 * 4,23:1 nos dois temas (mínimo 4,5:1 para texto, WCAG 1.4.3). Só o fundo muda (o texto fica branco). Mede a cascata
 * de verdade (`helpers/css-cascata.js`: especificidade, ordem das folhas do `index.html`, `@media`), nos dois temas
 * (pelo sistema e pelo atributo `data-color-mode`) e nos estados base, `:hover` e `:active`. A falha é por `assert`.
 */
import "./setup.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildChain, cascade } from "./helpers/css-cascata.js";
import { contrast, hexOf, resolveTheme } from "./helpers/css-tema.js";

const BUTTON = "div#modal-container > div.genesis-overlay > div.oauth-enrich-actions > button#btn-oauth-meta.oauth-btn.oauth-btn--meta";
const AMBIENTES = [
  ["claro pelo sistema", "html", { scheme: "light" }],
  ["escuro pelo sistema", "html", { scheme: "dark" }],
  ["claro pelo atributo", "html[data-color-mode=light]", { scheme: "dark" }],
  ["escuro pelo atributo", "html[data-color-mode=dark]", { scheme: "light" }],
];
const ESTADOS = [
  ["base", []],
  [":hover", ["hover"]],
  [":active", ["active"]],
  [":hover e :active", ["hover", "active"]],
];

/** Cor `#rrggbb` que a cascata dá a `prop` no botão Meta (segue `var(--x)` pelos tokens do tema), ou `null`. */
function cor(prop, root, states, env) {
  const chain = buildChain(`${root} > body > ${BUTTON}`, states);
  const raw = cascade(chain, [prop, prop === "background" ? "background-color" : prop], undefined, env)?.value ?? "";
  return hexOf(resolveTheme(env.scheme, "both"), raw.match(/var\([^)]*\)|#[0-9a-f]{3,6}\b/i)?.[0] ?? "");
}

describe("botão de entrar com Meta (.oauth-btn--meta)", () => {
  for (const [ambiente, root, env] of AMBIENTES) {
    for (const [estado, states] of ESTADOS) {
      it(`${ambiente}, ${estado}: texto branco com pelo menos 4,5:1 sobre o fundo`, () => {
        const fg = cor("color", root, states, env);
        const bg = cor("background", root, states, env);
        assert.equal(fg, "#ffffff", `${ambiente}/${estado}: o texto do botão segue branco (veio ${fg})`);
        assert.ok(bg, `${ambiente}/${estado}: fundo não resolveu`);
        const ratio = contrast(fg, bg);
        assert.ok(ratio >= 4.5, `${ambiente}/${estado}: ${fg} sobre ${bg} = ${ratio.toFixed(2)}:1 (< 4.5:1)`);
      });
    }
  }
});
