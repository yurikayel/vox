/**
 * @file Contraste e foco calculados no CSS (F82 e F83, WCAG 1.4.3, 1.4.11 e 2.4.7): o texto terciário passa de 4,5:1 nos
 * dois temas mesmo quando o tema não define o token; foco só com sombra precisa de sombra a ≥ 3:1; a dica de alterações
 * locais mostra o foco com contorno; texto sobre o fundo `--accent` (botão ativo, selo, pílula) passa de 4,5:1 nos
 * dois temas, medido na cascata real (`helpers/css-cascata.js`). As funções de tokens vêm de `a11y-wcag-aa.test.js`, sem mudança (aquele arquivo está no
 * limite de linhas; extrair um helper compartilhado fica para depois).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildChain, cascade, themeTokens } from "./helpers/css-cascata.js";
import { contrast, hexOf } from "./helpers/css-tema.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STYLE_CSS = fs.readFileSync(path.join(ROOT, "client/css/style.css"), "utf8");
const AGORA_CSS = fs.readFileSync(path.join(ROOT, "client/css/agora.css"), "utf8");

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function findMatchingBrace(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") depth -= 1;
    if (depth === 0) return i;
  }
  return -1;
}

function parseDeclarations(body, target = new Map()) {
  for (const decl of body.split(";")) {
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim();
    const val = decl.slice(colon + 1).trim();
    if (prop.startsWith("--") && val) target.set(prop, val);
  }
  return target;
}

function collectRuleBlocks(css) {
  const clean = stripCssComments(css);
  const blocks = [];
  let cursor = 0;
  while (cursor < clean.length) {
    const open = clean.indexOf("{", cursor);
    if (open < 0) break;
    const selector = clean.slice(cursor, open).trim();
    const close = findMatchingBrace(clean, open);
    if (close < 0) break;
    const body = clean.slice(open + 1, close);
    blocks.push({ selector, body });
    cursor = close + 1;
  }
  return blocks;
}

function extractRuleVars(css, selectorPred, mediaNeedle = null) {
  const vars = new Map();
  const blocks = collectRuleBlocks(css);
  for (const blk of blocks) {
    if (mediaNeedle && blk.selector.startsWith("@media") && blk.selector.includes(mediaNeedle)) {
      for (const inner of collectRuleBlocks(blk.body)) {
        if (selectorPred(inner.selector)) parseDeclarations(inner.body, vars);
      }
      continue;
    }
    if (!mediaNeedle && !blk.selector.startsWith("@") && selectorPred(blk.selector)) {
      parseDeclarations(blk.body, vars);
    }
  }
  return vars;
}

function mergeMaps(...maps) {
  const out = new Map();
  for (const m of maps) {
    for (const [k, v] of m) out.set(k, v);
  }
  return out;
}

function buildThemeMaps() {
  const isRoot = (s) => s === ":root";
  const isDarkAttr = (s) => s.includes('[data-color-mode="dark"]');
  const isLightAttr = (s) => s.includes('[data-color-mode="light"]');
  const isNotLight = (s) => s.includes(':root:not([data-color-mode="light"])');
  const isNotDark = (s) => s.includes(':root:not([data-color-mode="dark"])');
  const isBrand = (s) => s === ":root:not(#sa-brand)";

  const styleBase = extractRuleVars(STYLE_CSS, isRoot);
  const styleDark = mergeMaps(styleBase, extractRuleVars(STYLE_CSS, isNotLight, "prefers-color-scheme: dark"));
  const agoraBase = extractRuleVars(AGORA_CSS, isRoot);
  const agoraBrand = extractRuleVars(AGORA_CSS, isBrand);
  const agoraDark = mergeMaps(
    styleBase,
    agoraBase,
    extractRuleVars(AGORA_CSS, isNotLight, "prefers-color-scheme: dark"),
    extractRuleVars(AGORA_CSS, isDarkAttr),
    agoraBrand
  );
  const agoraLight = mergeMaps(
    styleBase,
    agoraBase,
    extractRuleVars(AGORA_CSS, isNotDark, "prefers-color-scheme: light"),
    extractRuleVars(AGORA_CSS, isLightAttr),
    agoraBrand
  );
  return { agoraDark, agoraLight, legacyLight: styleBase, legacyDark: styleDark };
}

function resolveColor(tokens, key, depth = 0) {
  if (depth > 10) return null;
  const raw = key.startsWith("#") ? key : tokens.get(key);
  if (!raw) return null;
  const hexMatch = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase() : `#${h.toLowerCase()}`;
  }
  const varMatch = raw.match(/^var\(\s*(--[a-z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/i);
  if (!varMatch) return null;
  return resolveColor(tokens, varMatch[1], depth + 1) ?? (varMatch[2] ? resolveColor(tokens, varMatch[2].trim(), depth + 1) : null);
}

function relativeLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function assertContrastPairs(tokens, pairs, minRatio, themeName) {
  for (const [fgKey, bgKey] of pairs) {
    const fg = resolveColor(tokens, fgKey);
    const bg = resolveColor(tokens, bgKey);
    assert.ok(fg, `${themeName}: token ${fgKey} não resolveu para hex`);
    assert.ok(bg, `${themeName}: token ${bgKey} não resolveu para hex`);
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= minRatio, `${themeName}: ${fgKey} (${fg}) sobre ${bgKey} (${bg}) = ${ratio.toFixed(2)}:1 (< ${minRatio}:1)`);
  }
}

function findRuleBody(css, selectorExact) {
  const matches = collectRuleBlocks(css).filter((b) => b.selector === selectorExact);
  return matches.map((m) => m.body).join(";");
}

/**
 * Regras `:focus-visible` que tiram o contorno e deixam só uma sombra cuja cor (token ou hexadecimal) tem menos de 3:1
 * contra a superfície, em algum tema: o foco existe no CSS mas a pessoa não o vê (SC 1.4.11).
 * @param {string} css Folha de estilo.
 * @param {Record<string, Map<string, string>>} temas Mapas de tokens por tema.
 * @returns {string[]} Seletores reprovados, com o tema e a razão.
 */
function findWeakFocusShadows(css, temas) {
  const bySelector = new Map();
  for (const blk of collectRuleBlocks(css)) {
    if (blk.selector.includes(":focus-visible")) bySelector.set(blk.selector, `${bySelector.get(blk.selector) || ""};${blk.body}`);
  }
  const bad = [];
  for (const [sel, body] of bySelector) {
    const shadow = body.match(/\bbox-shadow\s*:\s*([^;]+)/i)?.[1];
    const semContorno = /\boutline\s*:\s*(?:none|0)\b/i.test(body) && !/\boutline\s*:\s*(?!none\b|0\b)[^;]+/i.test(body.replace(/\boutline\s*:\s*(?:none|0)\b[^;]*/gi, ""));
    if (!shadow || !semContorno) continue;
    const cores = [...shadow.matchAll(/var\(\s*(--[a-z0-9-]+)[^)]*\)|#[0-9a-f]{3,6}\b/gi)].map((m) => m[1] || m[0]);
    if (cores.length === 0) continue;
    for (const [tema, tokens] of Object.entries(temas)) {
      const fundo = resolveColor(tokens, "--surface");
      const razoes = cores.map((c) => resolveColor(tokens, c)).filter(Boolean).map((hex) => contrastRatio(hex, fundo));
      if (razoes.length > 0 && Math.max(...razoes) < 3) bad.push(`${sel} (${tema}: ${Math.max(...razoes).toFixed(2)}:1 < 3:1)`);
    }
  }
  return bad;
}

describe("WCAG 2.2 AA — Contraste e foco calculados (F82, F83)", () => {
  it("foco só com sombra (sem contorno) tem a sombra com contraste >= 3:1 contra a superfície, nos dois temas", () => {
    const t = buildThemeMaps();
    const temas = { "agora claro": t.agoraLight, "agora escuro": t.agoraDark };
    assert.deepEqual(findWeakFocusShadows(STYLE_CSS, temas), []);
    assert.deepEqual(findWeakFocusShadows(AGORA_CSS, temas), []);
  });

  it("a dica 'Alterações valem já' mostra o foco com contorno, não só com a sombra de 1 px", () => {
    assert.match(STYLE_CSS, /\.post-local-sync-hint:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--accent\)/);
    const comum = STYLE_CSS.match(/\.post-local-sync-hint:hover,\s*\.post-local-sync-hint:focus-visible\s*\{[^}]*\}/)?.[0] ?? "";
    assert.ok(comum.length > 0, "a regra de hover e foco da dica existe");
    assert.doesNotMatch(comum, /outline\s*:\s*none/);
  });

  it("texto terciário (var(--text-tertiary, reserva)) passa de 4,5:1 nos dois temas, contando a reserva quando o tema não define o token", () => {
    const themes = buildThemeMaps();
    const usos = [...(STYLE_CSS + AGORA_CSS).matchAll(/color\s*:\s*var\(\s*--text-tertiary\s*,\s*((?:[^()]|\([^()]*\))+)\)/g)].map((m) => m[1].trim());
    assert.ok(usos.length > 0, "há texto terciário com cor de reserva");
    for (const [tema, tokens] of [["Agora claro", themes.agoraLight], ["Agora escuro", themes.agoraDark]]) {
      for (const reserva of usos) {
        const efetiva = resolveColor(tokens, "--text-tertiary") ?? resolveColor(new Map([...tokens, ["--reserva", reserva]]), "--reserva");
        assert.ok(efetiva, `${tema}: a reserva ${reserva} não resolveu para hex`);
        for (const fundo of ["--surface", "--bg", "--surface-soft"]) {
          const ratio = contrastRatio(efetiva, resolveColor(tokens, fundo));
          assert.ok(ratio >= 4.5, `${tema}: texto terciário (${efetiva}, reserva ${reserva}) sobre ${fundo} = ${ratio.toFixed(2)}:1 (< 4.5:1)`);
        }
      }
    }
  });
});

/** Elementos com fundo `--accent` como o app os monta (composer, quadro, perfil). */
const SOBRE_DESTAQUE = [
  "button.btn-frame-action.active",
  "button.composer-aspect-btn.active",
  "button.lofi-filter-btn.active",
  "span.pill-frame",
  "button.profile-grid-btn-primary",
  "span.profile-grid-verified",
];
const AMBIENTES = [
  [{ scheme: "dark" }, "escuro (sistema)"],
  [{ scheme: "light", mode: "dark" }, "escuro (escolhido)"],
  [{ scheme: "light" }, "claro (sistema)"],
  [{ scheme: "dark", mode: "light" }, "claro (escolhido)"],
];

/**
 * Razão de contraste entre o texto e o fundo que vencem na cascata para o elemento, no ambiente.
 * @param {string} el Elemento (tag, classes) dentro do app.
 * @param {{scheme?: string, mode?: string}} env Tema do sistema e atributo da raiz.
 * @returns {{ratio: number, texto: string, fundo: string}} Razão e as cores resolvidas.
 */
function razaoNaCascata(el, env) {
  const chain = buildChain(`html > body > div.app-layout.agora-ui > ${el}`);
  const tokens = new Map(themeTokens(env));
  const cor = (props) => {
    tokens.set("--medida", cascade(chain, props, undefined, env)?.value ?? "");
    return hexOf(tokens, "--medida");
  };
  const texto = cor(["color"]);
  const fundo = cor(["background", "background-color"]);
  assert.ok(texto && fundo, `${el}: texto ou fundo não resolveu (${texto} / ${fundo})`);
  return { ratio: contrast(texto, fundo), texto, fundo };
}

describe("WCAG 2.2 AA — Texto sobre o destaque (--accent), na cascata real", () => {
  for (const [env, nome] of AMBIENTES) {
    it(`botões ativos, selos e pílulas com fundo --accent passam de 4,5:1 (${nome})`, () => {
      const ruins = SOBRE_DESTAQUE.map((el) => [el, razaoNaCascata(el, env)])
        .filter(([, r]) => r.ratio < 4.5)
        .map(([el, r]) => `${el}: ${r.texto} sobre ${r.fundo} = ${r.ratio.toFixed(2)}:1`);
      assert.deepEqual(ruins, []);
    });
  }
});

const POST_FOTO = "html > body > div.app-layout.agora-ui > main#app-main > div.feed-container > article.post.insta-post.post-layout-photo.post-photo-bleed";
const TEXTO_CABECALHO = `${POST_FOTO} > div.post-media-header.post-ig-header > div.post-media-header-left > div.post-media-header-text`;
/** Textos do cabeçalho do post com foto, como `renderPostMediaHeader` os monta. */
const NO_CABECALHO_FOTO = [
  "div.post-media-header-name-row > a.post-media-header-username",
  "div.post-media-header-name-row > span.post-ig-header-uf",
  "div.post-media-header-handle-row > span.post-ig-header-handle",
  "div.post-media-header-handle-row > span.post-media-header-time",
];

/**
 * Cor do texto que vence na cascata, com a transparência de `rgba()` composta sobre o fundo.
 * @param {string} el Caminho do elemento.
 * @param {{scheme?: string, mode?: string}} env Ambiente.
 * @param {string} fundo `#rrggbb` atrás do texto.
 * @returns {string|null} `#rrggbb`.
 */
function corDoTexto(el, env, fundo) {
  const valor = cascade(buildChain(el), ["color"], undefined, env)?.value ?? "";
  const rgba = valor.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)/);
  if (!rgba) return hexOf(new Map([...themeTokens(env), ["--medida", valor]]), "--medida");
  const a = Number(rgba[4] ?? 1);
  const f = parseInt(fundo.slice(1), 16);
  return `#${[1, 2, 3].map((i) => Math.round(a * Number(rgba[i]) + (1 - a) * ((f >> (24 - 8 * i)) & 255)).toString(16).padStart(2, "0")).join("")}`;
}

describe("WCAG 2.2 AA — Cabeçalho do post com foto (layout foto: o texto fica sobre a página, não sobre a imagem)", () => {
  for (const [env, nome] of AMBIENTES) {
    it(`nome, UF, @usuário e hora passam de 4,5:1 sobre o fundo do post (${nome})`, () => {
      const tokens = new Map(themeTokens(env));
      tokens.set("--medida", cascade(buildChain(POST_FOTO), ["background", "background-color"], undefined, env)?.value ?? "");
      // O post do feed é transparente (`.feed-container .post`): atrás do cabeçalho fica o fundo da página.
      const fundo = hexOf(tokens, "--medida") ?? hexOf(tokens, "--bg");
      assert.ok(fundo, "o fundo atrás do cabeçalho resolve para uma cor");
      const ruins = NO_CABECALHO_FOTO.map((el) => [el, corDoTexto(`${TEXTO_CABECALHO} > ${el}`, env, fundo)])
        .filter(([, cor]) => !cor || contrast(cor, fundo) < 4.5)
        .map(([el, cor]) => `${el.split(" > ").pop()}: ${cor} sobre ${fundo} = ${cor ? contrast(cor, fundo).toFixed(2) : "?"}:1`);
      assert.deepEqual(ruins, []);
    });
  }
});
