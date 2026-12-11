#!/usr/bin/env node
/**
 * @file Régua de UI contra o cliente PWA local (sem deploy, sem Service Worker): para cada tela confere
 * (1) overflow horizontal a 320 e 375 px, (2) alvo de toque ≥44×44 px em emulação de toque, (3) axe-core (WCAG 2.x A/AA),
 * (4) controles com borda ou contorno em `forced-colors: active`, (5) erro de JS não tratado. Imprime PASS/FAIL por tela
 * com a lista de violações e sai com código 1 se algo reprovar. Uso, dentro de `design-system/`:
 * `npm run ui:check [-- --rotas "#/,#/dm"] [--capturas <pasta>] [--chrome <caminho>] [--galeria]`.
 * `--galeria` roda também `a11y-base.mjs` (stories) se existir e houver `storybook-static/` (`npm run build`).
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { iniciarServidor } from "./ui-servidor.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const AXE = path.join(AQUI, "..", "node_modules", "axe-core", "axe.min.js");
const CHROMES = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const ROTAS = ["#/", "#/voxpedia", "#/dm", "#/ajuda-urgente", "#/network/guia", "#/wallet", "#/ajuda/teste"];
const args = process.argv.slice(2);
const opcao = (nome) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined);
const rotas = opcao("--rotas")?.split(",").map((r) => r.trim()) ?? ROTAS;
const pastaCapturas = opcao("--capturas");
const executablePath = opcao("--chrome") ?? process.env.CHROME_PATH ?? CHROMES.find((c) => fs.existsSync(c));

/**
 * Lista elementos com largura maior que a janela (executa no navegador).
 * @returns {string[]} Descrição do overflow, vazia se não há.
 */
function medirOverflow() {
  const largura = document.documentElement.clientWidth;
  const alvo = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (alvo <= largura) return [];
  const culpados = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > largura + 1 && el.getClientRects().length).slice(0, 3);
  return [`conteúdo ${alvo}px numa janela de ${largura}px (${culpados.map((e) => `${e.tagName.toLowerCase()}${e.className ? "." + String(e.className).split(" ")[0] : ""}`).join(", ")})`];
}

/**
 * Lista controles visíveis menores que 44×44 px (executa no navegador; links dentro de texto corrido ficam de fora).
 * @returns {string[]} "nome LxA" por controle pequeno.
 */
function medirAlvos() {
  const seletor = "button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab], [role=link], a.btn, nav a, .nav a";
  return [...document.querySelectorAll(seletor)]
    .filter((el) => el.getClientRects().length > 0 && !el.closest("[hidden], .sr-only, .skip-link") && getComputedStyle(el).visibility !== "hidden")
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
    .map(({ el, r }) => `"${(el.textContent || el.getAttribute("aria-label") || el.id || el.tagName).trim().replace(/\s+/g, " ").slice(0, 28)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
}

/**
 * Controles sem borda nem contorno somem em alto contraste (executa no navegador).
 * @returns {string[]} Nomes dos controles sem nenhum dos dois.
 */
function semBordaEmAltoContraste() {
  const seletor = "button, summary, select, textarea, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), [role=button]";
  return [...document.querySelectorAll(seletor)]
    .filter((el) => el.getClientRects().length > 0 && !el.closest("[hidden], .sr-only"))
    .filter((el) => {
      const c = getComputedStyle(el);
      return parseFloat(c.borderTopWidth) + parseFloat(c.borderBottomWidth) + parseFloat(c.borderLeftWidth) + parseFloat(c.borderRightWidth) === 0 && parseFloat(c.outlineWidth) === 0;
    })
    .map((el) => `"${(el.textContent || el.getAttribute("aria-label") || el.id || el.tagName).trim().replace(/\s+/g, " ").slice(0, 28)}"`);
}

/**
 * Abre uma rota numa página nova e espera a tela assentar.
 * @param {import("playwright-core").BrowserContext} ctx Contexto (viewport e emulações).
 * @param {string} base Origem do servidor local.
 * @param {string} rota Hash da rota.
 * @param {string[]} erros Coletor de erros de JS não tratados.
 * @returns {Promise<import("playwright-core").Page>} Página pronta.
 */
async function abrir(ctx, base, rota, erros) {
  const pagina = await ctx.newPage();
  pagina.on("pageerror", (e) => erros.push(`erro de JS: ${e.message.slice(0, 120)}`));
  await pagina.goto(`${base}/${rota}`, { waitUntil: "load" });
  await pagina.waitForTimeout(900);
  return pagina;
}

/**
 * Roda a régua numa rota e devolve as violações.
 * @param {{ [k: string]: import("playwright-core").BrowserContext }} ctxs Contextos por finalidade.
 * @param {string} base Origem do servidor.
 * @param {string} rota Hash da rota.
 * @returns {Promise<string[]>} Violações; vazio = PASS.
 */
async function checarRota(ctxs, base, rota) {
  const v = [];
  const p320 = await abrir(ctxs.estreito, base, rota, v);
  for (const o of await p320.evaluate(medirOverflow)) v.push(`overflow 320: ${o}`);
  await p320.close();
  const p = await abrir(ctxs.toque, base, rota, v);
  for (const o of await p.evaluate(medirOverflow)) v.push(`overflow 375: ${o}`);
  for (const a of await p.evaluate(medirAlvos)) v.push(`alvo <44px: ${a}`);
  await p.addScriptTag({ url: `${base}/__axe.js` });
  const axe = await p.evaluate(() => axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } }));
  for (const x of axe.violations) v.push(`axe ${x.id} (${x.impact}, ${x.nodes.length}x): ${x.nodes[0].target.join(" ").slice(0, 70)}`);
  if (pastaCapturas) await p.screenshot({ path: path.join(pastaCapturas, `${rota.replace(/[^a-z0-9]+/gi, "_") || "inicio"}-375.png`), fullPage: true });
  await p.close();
  const c = await abrir(ctxs.contraste, base, rota, v);
  for (const nome of await c.evaluate(semBordaEmAltoContraste)) v.push(`forced-colors sem borda nem contorno: ${nome}`);
  await c.close();
  return [...new Set(v)];
}

/**
 * Roda a base de acessibilidade das stories quando pedida e disponível.
 * @returns {boolean} true se não reprovou (ou se não se aplica).
 */
function rodarGaleria() {
  const script = path.join(AQUI, "a11y-base.mjs");
  if (!fs.existsSync(script) || !fs.existsSync(path.join(AQUI, "..", "storybook-static", "index.json"))) {
    console.log("GALERIA NOT RUN: precisa de scripts/a11y-base.mjs e de `npm run build` (storybook-static/).");
    return true;
  }
  const r = spawnSync(process.execPath, [script, ...(executablePath ? [executablePath] : [])], { stdio: "inherit" });
  console.log(`GALERIA ${r.status === 0 ? "PASS" : "FAIL"}`);
  return r.status === 0;
}

if (!executablePath) {
  console.error("Chrome não encontrado: passe --chrome <caminho> ou CHROME_PATH.");
  process.exit(2);
}
if (!fs.existsSync(AXE)) {
  console.error("axe-core ausente: rode `npm ci` em design-system/.");
  process.exit(2);
}
if (pastaCapturas) fs.mkdirSync(pastaCapturas, { recursive: true });
const inicio = Date.now();
const servidor = await iniciarServidor();
const navegador = await chromium.launch({ executablePath, headless: true });
const base = { serviceWorkers: "block" };
const ctxs = {
  estreito: await navegador.newContext({ ...base, viewport: { width: 320, height: 640 } }),
  toque: await navegador.newContext({ ...base, viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }),
  contraste: await navegador.newContext({ ...base, viewport: { width: 375, height: 667 }, forcedColors: "active" }),
};
let reprovadas = 0;
const PARALELO = 3;
for (let i = 0; i < rotas.length; i += PARALELO) {
  const lote = rotas.slice(i, i + PARALELO);
  const resultados = await Promise.all(lote.map((rota) => checarRota(ctxs, servidor.url, rota)));
  lote.forEach((rota, k) => {
    const violacoes = resultados[k];
    if (violacoes.length) reprovadas += 1;
    console.log(`${violacoes.length ? "FAIL" : "PASS"} ${rota}${violacoes.length ? ` (${violacoes.length})` : ""}${violacoes.map((x) => `
  - ${x}`).join("")}`);
  });
}
await navegador.close();
await servidor.fechar();
const galeriaOk = args.includes("--galeria") ? rodarGaleria() : true;
const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
console.log(`\nui:check ${reprovadas || !galeriaOk ? "FAIL" : "PASS"}: ${rotas.length - reprovadas}/${rotas.length} telas sem violação em ${segundos}s`);
process.exit(reprovadas || !galeriaOk ? 1 : 0);
