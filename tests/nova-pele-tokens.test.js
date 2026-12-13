/**
 * @file Nova pele (tokens): gradiente, vidro e sombra existem como variáveis, o blur só aparece sob `@supports` e some com
 * `prefers-reduced-transparency`, o CTA passa de 4,5:1 nos dois temas e nenhum `!important` novo entra em `agora.css`. Os tokens e utilitários vivem em `sv-tokens.css` (folhas legadas têm teto de linhas).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AGORA = fs.readFileSync(path.join(ROOT, "client/css/agora.css"), "utf8");
const TOKENS_CSS = fs.readFileSync(path.join(ROOT, "client/css/sv-tokens.css"), "utf8");
const CSS = TOKENS_CSS;
const SEM_COMENTARIO = (AGORA + "\n" + TOKENS_CSS).replace(/\/\*[\s\S]*?\*\//g, "");
const AGORA_SEM_COMENTARIO = AGORA.replace(/\/\*[\s\S]*?\*\//g, "");
const MARCA = "/* ── Nova pele: tokens e utilitários";
const BLOCO = CSS.slice(CSS.indexOf(MARCA));
const LIMITE_IMPORTANT = 42;
const LIMITE_BLUR_LEGADO = 4; // declarações antigas fora de @supports (telas ainda não migradas); não pode subir

const TOKENS = [
  "--sv-gradient-cta", "--sv-gradient-ring", "--sv-gradient-scrim", "--sv-gradient-wash",
  "--sv-glass-bg", "--sv-glass-border", "--sv-glass-blur",
  "--sv-shadow-1", "--sv-shadow-2", "--sv-shadow-3", "--sv-focus-ring",
];

/**
 * Luminância relativa WCAG de uma cor `#rrggbb`.
 * @param {string} hex Cor.
 * @returns {number} Luminância de 0 a 1.
 */
function luminancia(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Razão de contraste WCAG entre duas cores.
 * @param {string} a Cor A.
 * @param {string} b Cor B.
 * @returns {number} Razão (1 a 21).
 */
function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Devolve o corpo de cada bloco `@supports` / `@media` que começa com o prefixo dado.
 * @param {string} css CSS sem comentários.
 * @param {string} prefixo Início do prelúdio (ex.: `@supports`).
 * @returns {string[]} Corpos encontrados.
 */
function blocosDe(css, prefixo) {
  const corpos = [];
  let i = css.indexOf(prefixo);
  while (i >= 0) {
    const abre = css.indexOf("{", i);
    let prof = 0;
    let j = abre;
    for (; j < css.length; j += 1) {
      if (css[j] === "{") prof += 1;
      else if (css[j] === "}" && --prof === 0) break;
    }
    corpos.push(css.slice(abre + 1, j));
    i = css.indexOf(prefixo, j);
  }
  return corpos;
}

describe("nova pele: tokens", () => {
  it("o bloco existe e declara todos os tokens de gradiente, vidro e sombra", () => {
    assert.ok(CSS.includes(MARCA), "bloco da nova pele ausente");
    for (const t of TOKENS) assert.match(BLOCO, new RegExp(`${t}\\s*:`), `token ${t} ausente`);
  });

  it("o tema claro redefine CTA, vidro e sombras", () => {
    const claro = blocosDe(BLOCO.replace(/\/\*[\s\S]*?\*\//g, ""), "@media (prefers-color-scheme: light)").join("\n");
    for (const t of ["--sv-gradient-cta", "--sv-glass-bg", "--sv-shadow-2"]) assert.match(claro, new RegExp(`${t}\\s*:`));
    assert.match(BLOCO, /:root\[data-color-mode="light"\]\s*\{[^}]*--sv-gradient-cta/);
  });
});

describe("nova pele: desempenho e acessibilidade", () => {
  it("backdrop-filter novo só aparece dentro de @supports (o legado fora dele não cresce)", () => {
    let resto = SEM_COMENTARIO.replace(/@supports[^{]*\{/g, "@supports{");
    for (const corpo of blocosDe(resto, "@supports")) resto = resto.replace(corpo, "");
    const soltos = [...resto.matchAll(/backdrop-filter\s*:\s*([^;]+);/g)].filter((m) => !/^\s*none\s*$/.test(m[1]));
    assert.ok(soltos.length <= LIMITE_BLUR_LEGADO, `${soltos.length} blur fora de @supports (limite ${LIMITE_BLUR_LEGADO})`);
    let novo = BLOCO.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@supports[^{]*\{/g, "@supports{");
    for (const corpo of blocosDe(novo, "@supports")) novo = novo.replace(corpo, "");
    assert.doesNotMatch(novo, /backdrop-filter\s*:(?!\s*none)/);
  });

  it("o topo tem fundo sólido de reserva e vidro sob @supports", () => {
    const topo = AGORA_SEM_COMENTARIO.match(/\.agora-topbar\s*\{[^}]*position:\s*sticky[^}]*\}/)?.[0] ?? "";
    assert.ok(topo, "regra base do topo não encontrada");
    assert.doesNotMatch(topo, /backdrop-filter|color-mix/);
    assert.ok(blocosDe(SEM_COMENTARIO, "@supports").some((b) => /\.agora-topbar[\s\S]*backdrop-filter/.test(b)));
  });

  it("prefers-reduced-transparency desliga vidro e gradiente", () => {
    const corpo = blocosDe(SEM_COMENTARIO, "@media (prefers-reduced-transparency: reduce)").join("\n");
    assert.match(corpo, /\.sa-glass/);
    assert.match(corpo, /backdrop-filter:\s*none/);
    assert.match(corpo, /\.sa-cta\s*\{\s*background:\s*var\(--sa-primary-container\)/);
  });

  it("CTA: texto sobre as duas pontas do gradiente passa de 4,5:1 em cada tema", () => {
    const escuro = ["#4baca5", "#39b081"].map((c) => contraste(c, "#00201e"));
    const claro = ["#006c4a", "#006a65"].map((c) => contraste(c, "#ffffff"));
    for (const r of [...escuro, ...claro]) assert.ok(r >= 4.5, `contraste ${r.toFixed(2)} < 4,5`);
    assert.match(BLOCO, /#4baca5 0%, #39b081 100%/);
    assert.match(BLOCO, /#006c4a 0%, #006a65 100%/);
  });

  it("não cresce o número de !important em agora.css e a nova pele não usa nenhum", () => {
    const n = (AGORA_SEM_COMENTARIO.match(/!important/g) ?? []).length;
    assert.ok(n <= LIMITE_IMPORTANT, `${n} !important (limite ${LIMITE_IMPORTANT})`);
    assert.doesNotMatch(BLOCO, /!important/);
  });
});
