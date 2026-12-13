/**
 * @file Base de UI no CSS real: (1) nenhuma regra `:focus` tira o contorno (ele vence o `:focus-visible` global) e o anel
 * passa de 3:1 nos dois temas; (2) o token `--touch-min` vira 44 px em tela de toque e cobre os controles que mediam de
 * 18 a 40 px; (3) o modo de alto contraste do sistema tem bloco global com `Canvas`, `CanvasText` e `Highlight` e dá
 * borda ao botão-chave cujo campo fica em `opacity: 0`. Os testes leem os arquivos de `client/css/` e reprovam por asserção.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const lerCss = (nome) => fs.readFileSync(new URL(`../client/css/${nome}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const AGORA = lerCss("agora.css");
const STYLE = lerCss("style.css");
const TOKENS = lerCss("sv-tokens.css");

/**
 * Devolve o corpo (entre chaves, aninhamento incluído) do primeiro bloco que começa com o prelúdio dado.
 * @param {string} css Folha sem comentários.
 * @param {string} preludio Texto antes da `{` (ex.: `@media (pointer: coarse)`).
 * @returns {string} Corpo do bloco, ou texto vazio se não existir.
 */
function blocoDe(css, preludio) {
  const ini = css.indexOf(preludio);
  if (ini < 0) return "";
  const abre = css.indexOf("{", ini);
  let fundo = 0;
  for (let i = abre; i < css.length; i += 1) {
    if (css[i] === "{") fundo += 1;
    if (css[i] === "}" && --fundo === 0) return css.slice(abre + 1, i);
  }
  return "";
}

/**
 * Lista as regras planas (sem aninhamento) de um texto CSS.
 * @param {string} css Texto com regras de um nível.
 * @returns {Array<{sel: string, corpo: string}>} Seletor e declarações de cada regra.
 */
const regras = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), corpo: m[2] }));

/**
 * Junta o corpo de todas as regras planas com exatamente este seletor (um arquivo pode ter vários `:root`).
 * @param {string} css Texto com regras de um nível.
 * @param {string} seletor Seletor exato.
 * @returns {string} Declarações concatenadas.
 */
const corposDe = (css, seletor) => regras(css).filter(({ sel }) => sel === seletor).map(({ corpo }) => corpo).join(" ");

const luz = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const razao = (a, b) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);
const token = (bloco, nome) => bloco.match(new RegExp(`${nome}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];

test("nenhuma regra :focus (sem -visible) tira o contorno em agora.css e style.css", () => {
  const ruins = [];
  for (const [arq, css] of [["agora.css", AGORA], ["style.css", STYLE]]) {
    for (const { sel, corpo } of regras(css)) {
      const soFocus = sel.split(",").some((s) => /:focus(?![-\w])/.test(s) && !/:focus-visible|:not\(:focus-visible\)/.test(s));
      if (soFocus && /\boutline\s*:\s*(none|0)\b/.test(corpo)) ruins.push(`${arq}: ${sel.replace(/\s+/g, " ")}`);
    }
  }
  assert.deepEqual(ruins, [], "outline:none em :focus vence o anel de :focus-visible; use :focus:not(:focus-visible)");
});

test("o anel de foco global usa o token e tem pelo menos 3:1 sobre as superfícies, nos dois temas", () => {
  assert.match(AGORA, /:focus-visible\s*\{\s*outline:\s*var\(--focus-ring-width[^;]*solid\s+var\(--focus-ring-color/);
  assert.match(TOKENS, /--focus-ring-color:\s*var\(--sa-primary\)/);
  const escuro = blocoDe(AGORA, ":root:not(#sa-brand)") + AGORA.slice(0, 4000);
  const claro = blocoDe(AGORA, ':root[data-color-mode="light"]');
  for (const [tema, bloco] of [["escuro", escuro], ["claro", claro]]) {
    const anel = token(bloco, "--sa-primary");
    assert.ok(anel, `${tema}: --sa-primary não achado`);
    for (const fundo of ["--sa-surface", "--sa-surface-container", "--sa-surface-high"]) {
      const cor = token(bloco, fundo);
      assert.ok(razao(anel, cor) >= 3, `${tema}: anel ${anel} sobre ${fundo} ${cor} = ${razao(anel, cor).toFixed(2)}:1`);
    }
  }
});

test("--touch-min vale 24 px por padrão e 44 px com pointer: coarse", () => {
  assert.match(corposDe(TOKENS, ":root"), /--touch-min:\s*24px/);
  const coarse = blocoDe(TOKENS, "@media (pointer: coarse)");
  assert.match(corposDe(coarse, ":root"), /--touch-min:\s*44px/);
});

test("os controles de 18 a 40 px usam --touch-min como menor lado em tela de toque", () => {
  const coarse = regras(blocoDe(TOKENS, "@media (pointer: coarse)"));
  const alvos = [".vox-toast .vox-toast-undo", ".post-lightbox-close", ".explode-close-btn", ".civic-poll-remove", ".btn-rec-cancel",
    ".btn-remove-bsky-sub", ".btn-dm-draft-close", ".link-menu summary", ".dungeon-exit-link"];
  const faltam = alvos.filter((a) => !coarse.some(({ sel, corpo }) => sel.split(",").map((s) => s.trim()).includes(a)
    && /min-width:\s*var\(--touch-min\)/.test(corpo) && /min-height:\s*var\(--touch-min\)/.test(corpo)));
  assert.deepEqual(faltam, []);
  assert.match(coarse.find(({ sel }) => sel === ".link-menu-pop button")?.corpo ?? "", /min-height:\s*var\(--touch-min\)/);
  const chave = coarse.find(({ sel }) => sel === ".link-switch");
  assert.match(chave?.corpo ?? "", /width:\s*var\(--touch-min\)[\s\S]*height:\s*var\(--touch-min\)/);
  const marcar = coarse.find(({ sel }) => sel === ".pact-age-check");
  assert.match(marcar?.corpo ?? "", /min-height:\s*var\(--touch-min\)/);
});

test("forced-colors: bloco global com Canvas, CanvasText e Highlight", () => {
  const bloco = blocoDe(TOKENS, "@media (forced-colors: active)");
  assert.ok(bloco.length > 0, "falta @media (forced-colors: active)");
  for (const cor of ["Canvas", "CanvasText", "Highlight", "HighlightText", "ButtonText"]) {
    assert.match(bloco, new RegExp(`(?<![A-Za-z])${cor}(?![A-Za-z])`), `o bloco não usa ${cor}`);
  }
  assert.match(bloco, /--focus-ring-color:\s*Highlight/);
});

test("forced-colors: o botão-chave com campo em opacity:0 ganha borda visível", () => {
  assert.match(AGORA, /\.link-switch input\s*\{[^}]*opacity:\s*0/);
  const regra = regras(blocoDe(TOKENS, "@media (forced-colors: active)")).find(({ sel }) => sel === ".link-switch span");
  assert.match(regra?.corpo ?? "", /border:\s*\d+px\s+solid\s+CanvasText/);
});
