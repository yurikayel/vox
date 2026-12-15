/**
 * @file CSS do post memento: paleta por tema (a da spec), contraste do texto sobre o véu no pior pixel do retrato, menta
 * no hover e no foco, alvos de 44 px, citação que nunca leva reticências e `forced-colors`.
 *
 * Pior caso do retrato: os retratos do acervo (`client/images/autores/`) vão do preto puro (0) ao branco puro (255),
 * mesmo depois do desfoque, então o teste usa esses dois extremos. O filtro do retrato (`--sv-mt-filtro`) leva o tom de
 * cada tema; o véu fica nos 50% da spec. A composição é feita em sRGB, como o navegador faz com `filter` e com a
 * transparência do véu.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ler = (caminho) => fs.readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
const css = () => {
  const s = ler("client/css/sv-agora.css");
  const a = s.indexOf("/* Post memento");
  return s.slice(a, s.indexOf("/* Celular e toque", a));
};
const tokens = ler("client/css/sv-tokens.css");
const blocoRaiz = tokens.slice(tokens.indexOf(":root {"), tokens.indexOf("}", tokens.indexOf(":root {")));
const blocoClaro = tokens.slice(tokens.indexOf(':root[data-color-mode="light"] {'));
const token = (bloco, nome) => bloco.match(new RegExp(`--sv-mt-${nome}:\\s*([^;]+);`))[1].trim();

/** `#rrggbb` → canais sRGB de 0 a 1. */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** Luminância relativa (WCAG 2.x) de canais sRGB de 0 a 1. */
const lum = (c) => c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

/** Aplica `contrast()` e `brightness()` de um valor de `filter`, na ordem, a um canal sRGB. */
function aplicarFiltro(filtro, v) {
  let out = v;
  for (const [, fn, n] of filtro.matchAll(/(contrast|brightness)\(([\d.]+)\)/g)) {
    out = fn === "contrast" ? (out - 0.5) * Number(n) + 0.5 : out * Number(n);
    out = Math.min(1, Math.max(0, out));
  }
  return out;
}

/** Cor que fica atrás do texto: o pixel do retrato com o filtro do tema e o véu por cima. */
function fundoComposto(bloco, pixel) {
  const [, r, g, b, a] = token(bloco, "veu").match(/rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/).map(Number);
  const p = aplicarFiltro(token(bloco, "filtro"), pixel);
  return [r, g, b].map((c) => (a / 100) * (c / 255) + (1 - a / 100) * p);
}

test("a paleta é a da spec nos dois temas, com o véu de 50%", () => {
  const esperado = {
    escuro: { tx: "#f1efe8", ap: "#d3d1c7", br: "#e7c26b", menta: "#78d6cf", veu: "rgb(18 20 23 / 50%)" },
    claro: { tx: "#2c2c2a", ap: "#444441", br: "#854f0b", menta: "#006a65", veu: "rgb(250 247 240 / 50%)" },
  };
  for (const [tema, bloco] of [["escuro", blocoRaiz], ["claro", blocoClaro]]) {
    for (const [nome, valor] of Object.entries(esperado[tema])) assert.equal(token(bloco, nome), valor, `${tema}: --sv-mt-${nome}`);
  }
  const media = tokens.slice(tokens.indexOf("@media (prefers-color-scheme: light)"), tokens.indexOf(':root[data-color-mode="light"]'));
  for (const nome of ["tx", "ap", "br", "menta", "veu", "filtro", "base"]) assert.equal(token(media, nome), token(blocoClaro, nome), `preferência do sistema e escolha manual iguais: ${nome}`);
});

// No hover e no foco o nome (16 px), a fonte (13 px) e a citação (15 a 26 px) ficam menta: texto normal, então 4,5:1 também.
test("texto principal, de apoio e a menta do hover e do foco têm 4,5:1 sobre o véu no pior pixel do retrato", () => {
  for (const [tema, bloco] of [["escuro", blocoRaiz], ["claro", blocoClaro]]) {
    for (const pixel of [0, 1]) {
      const fundo = fundoComposto(bloco, pixel);
      for (const nome of ["tx", "ap", "menta"]) {
        const c = contraste(rgb(token(bloco, nome)), fundo);
        assert.ok(c >= 4.5, `${tema}, pixel ${pixel}: --sv-mt-${nome} ${c.toFixed(2)}:1`);
      }
    }
    const semFoto = token(bloco, "base");
    for (const nome of ["tx", "ap", "menta"]) assert.ok(contraste(rgb(token(bloco, nome)), rgb(semFoto)) >= 4.5, `${tema} sem foto: ${nome}`);
  }
});

test("o retrato é preto e branco com desfoque leve; o véu não passa de 50%", () => {
  const c = css();
  assert.match(c, /\.sv-memento-fundo \{[^}]*object-fit: cover;[^}]*filter: grayscale\(1\) blur\(2px\) var\(--sv-mt-filtro\);/);
  assert.match(c, /\.sv-memento \{[^}]*aspect-ratio: 1;[^}]*border: 0\.5px solid[^}]*border-radius: 12px;/);
});

test("sem o encaixe, o cartão cresce em vez de cortar: `overflow: clip`, nunca um contêiner de rolagem", () => {
  const c = css();
  const card = c.match(/\.sv-memento \{([^}]*)\}/)[1];
  assert.match(card, /overflow: clip;/, "clip arredonda o retrato sem tirar a altura mínima automática do aspect-ratio");
  assert.doesNotMatch(card, /overflow: (hidden|auto|scroll);/);
  assert.match(c, /\.sv-memento\[data-fit\] \.sv-memento-meio \{[^}]*overflow: hidden;/, "só o encaixe segura o cartão quadrado");
});

test("menta em hover e foco em todo texto e elemento, borda Pátina, sem !important", () => {
  const c = css();
  const regra = c.match(/\.sv-memento:hover,\s*\.sv-memento:has\(:focus-visible\) \{([^}]*)\}/)[1];
  for (const nome of ["tx", "ap", "br"]) assert.match(regra, new RegExp(`--sv-mt-${nome}: var\\(--sv-mt-menta\\);`));
  assert.match(regra, /border-color: var\(--sv-mt-patina\);/);
  assert.equal(token(blocoRaiz, "patina"), "#4baca5");
  assert.doesNotMatch(c, /!important/);
});

test("botões de 44 px com ícone de 16 px, sem borda, acima do link que cobre o cartão", () => {
  const c = css();
  const acao = c.match(/\.sv-memento-acao \{([^}]*)\}/)[1];
  for (const d of ["width: 44px;", "height: 44px;", "border: 0;", "z-index: 2;"]) assert.ok(acao.includes(d), d);
  assert.match(c, /\.sv-memento-link::after \{[^}]*content: "";[^}]*z-index: 1;/);
});

test("a citação nunca leva reticências; nome e fonte ficam numa linha", () => {
  const c = css();
  const texto = c.match(/\.sv-memento-texto \{([^}]*)\}/)[1];
  assert.match(texto, /text-wrap: pretty;/);
  assert.match(texto, /font: 1\.25rem\/1\.4 var\(--font-epigraphic\);/);
  for (const [, seletor, corpo] of c.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (corpo.includes("text-overflow")) assert.doesNotMatch(seletor, /sv-memento-texto/, seletor);
  }
  assert.match(c, /\.sv-memento-fonte,\s*\.sv-memento-nome \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/);
});

test("sem fonte nova nem movimento; forced-colors tira o retrato e o véu", () => {
  const c = css();
  assert.doesNotMatch(c, /@font-face|@import|url\(|\b(transition|animation)\b/);
  assert.match(c, /@media \(forced-colors: active\) \{[^]*\.sv-memento-fundo,\s*\.sv-memento-veu \{\s*display: none;/);
});
