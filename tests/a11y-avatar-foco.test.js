/**
 * @file Foco do avatar no cartão de comunidade (F87, WCAG 2.4.7 e 1.4.11): o `agora.css` zera o contorno do avatar com
 * `outline: 0 !important` e aplica uma máscara, então o foco do link aparece como contorno do cartão, com ≥ 3:1 contra a
 * superfície nos dois temas. As funções de tokens vêm de `a11y-wcag-aa.test.js`, sem mudança (aquele arquivo está no limite
 * de linhas; extrair um helper compartilhado fica para depois).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

describe("WCAG 2.2 AA — Foco do avatar da comunidade (F87)", () => {
  it("o avatar do cartão de comunidade (outline: 0 !important e máscara no agora.css) mostra o foco como contorno do cartão, com contraste >= 3:1", () => {
    assert.match(AGORA_CSS, /\.community-vox-card-avatar-wrap[^{]*\{[^}]*outline:\s*0\s*!important/, "premissa: o agora.css zera o contorno do avatar");
    const regra = STYLE_CSS.match(/\.community-vox-card:has\(> \.community-vox-card-avatar-wrap:focus-visible\)\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.match(regra, /outline:\s*2px\s+solid\s+var\(--accent\)/, "o cartão ganha contorno quando o link do avatar recebe o foco");
    const t = buildThemeMaps();
    assertContrastPairs(t.agoraLight, [["--accent", "--surface"], ["--accent", "--bg"]], 3, "Agora claro (foco do avatar)");
    assertContrastPairs(t.agoraDark, [["--accent", "--surface"], ["--accent", "--bg"]], 3, "Agora escuro (foco do avatar)");
  });
});
