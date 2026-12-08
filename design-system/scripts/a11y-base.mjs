#!/usr/bin/env node
/**
 * @file Base de acessibilidade da galeria como falha de build: (1) alvo de toque de 44×44 px em cada controle de cada
 * story, medido em emulação de tela de toque (`pointer: coarse`) a 375×667, nos dois temas; (2) o CSS do app traz o bloco
 * `@media (forced-colors: active)` com `Canvas`, `CanvasText` e `Highlight`, e nas stories em modo de alto contraste todo
 * controle visível tem borda ou contorno. Sai com código 1 se algo reprovar. Uso, dentro de `design-system/`:
 * `npm run build && node scripts/a11y-base.mjs [caminho-do-chrome]`.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { medirAlvos } from "../stories/_alvos.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ESTATICO = path.join(AQUI, "..", "storybook-static");
const CSS_DIR = path.join(AQUI, "..", "..", "client", "css");
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const TEMAS = ["claro", "escuro"];
const CHROMES = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const executablePath = process.argv[2] ?? CHROMES.find((c) => fs.existsSync(c));

/**
 * Sobe um servidor estático para a pasta do build.
 * @returns {Promise<http.Server>} Servidor ouvindo em porta livre.
 */
function servir() {
  const servidor = http.createServer((req, res) => {
    const arquivo = path.join(ESTATICO, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!arquivo.startsWith(ESTATICO) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" });
    fs.createReadStream(arquivo).pipe(res);
  });
  return new Promise((ok) => servidor.listen(0, "127.0.0.1", () => ok(servidor)));
}

/**
 * Confere que os CSS do app declaram o modo de alto contraste do sistema com as três cores do sistema.
 * @returns {string[]} Falhas encontradas (vazio se passou).
 */
function checarBlocoForcedColors() {
  const css = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith(".css")).map((f) => fs.readFileSync(path.join(CSS_DIR, f), "utf8")).join("\n");
  const ini = css.indexOf("@media (forced-colors: active)");
  if (ini < 0) return ["nenhum CSS do app tem @media (forced-colors: active)"];
  const bloco = css.slice(ini);
  return ["Canvas", "CanvasText", "Highlight"].filter((cor) => !new RegExp(`(?<![A-Za-z])${cor}(?![A-Za-z])`).test(bloco)).map((cor) => `o bloco forced-colors não usa ${cor}`);
}

/**
 * Em alto contraste, controle sem borda nem contorno some: lista os que ficaram sem nenhum dos dois.
 * @returns {string[]} Nomes dos controles sem borda (executa no navegador).
 */
function semBordaEmAltoContraste() {
  const seletor = "button, summary, select, textarea, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), [role=button]";
  return [...document.querySelectorAll(seletor)]
    .filter((el) => el.getClientRects().length > 0 && !el.closest("[hidden], .sr-only"))
    .filter((el) => {
      const c = getComputedStyle(el);
      return parseFloat(c.borderTopWidth) + parseFloat(c.borderBottomWidth) + parseFloat(c.borderLeftWidth) + parseFloat(c.borderRightWidth) === 0 && parseFloat(c.outlineWidth) === 0;
    })
    .map((el) => (el.textContent || el.getAttribute("aria-label") || el.id || el.tagName).trim().slice(0, 28));
}

const falhas = checarBlocoForcedColors().map((f) => `forced-colors: ${f}`);
const ids = Object.values(JSON.parse(fs.readFileSync(path.join(ESTATICO, "index.json"), "utf8")).entries)
  .filter((e) => e.type === "story" && !e.id.includes("claro-e-escuro"))
  .map((e) => e.id);
const servidor = await servir();
const base = `http://127.0.0.1:${servidor.address().port}`;
const navegador = await chromium.launch({ executablePath, headless: true });
const toque = await navegador.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
const contraste = await navegador.newContext({ viewport: { width: 375, height: 667 }, forcedColors: "active" });
let medidos = 0;
for (const tema of TEMAS) {
  for (const id of ids) {
    const url = `${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story&globals=tema:${tema}`;
    const t = await toque.newPage();
    await t.goto(url);
    await t.waitForTimeout(500);
    const linhas = await t.evaluate(`(${medirAlvos.toString()})(document.querySelector("#storybook-root"), 44)`);
    medidos += linhas.length;
    for (const l of linhas.filter((x) => !x.ok)) falhas.push(`alvo ${tema} ${id}: "${l.nome}" ${l.largura}×${l.altura} < 44×44`);
    await t.close();
    const c = await contraste.newPage();
    await c.goto(url);
    await c.waitForTimeout(500);
    for (const nome of await c.evaluate(`(${semBordaEmAltoContraste.toString()})()`)) falhas.push(`forced-colors ${tema} ${id}: "${nome}" sem borda nem contorno`);
    await c.close();
  }
}
await navegador.close();
servidor.close();
if (falhas.length) {
  console.error(`Base de acessibilidade: ${falhas.length} falha(s)\n${[...new Set(falhas)].join("\n")}`);
  process.exit(1);
}
console.log(`Base de acessibilidade: ${medidos} alvos de ${ids.length} stories ≥44×44 e alto contraste com borda (${TEMAS.join(", ")}).`);
