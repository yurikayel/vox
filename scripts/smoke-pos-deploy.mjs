#!/usr/bin/env node
/**
 * @file Fumaça depois do deploy da `main`: confere que o PWA no GitHub Pages responde e serve o Service Worker com o
 * `CACHE_NAME` do commit implantado, e que o relay responde `/health` com `status: ok`. Falha com saída 1 (o workflow
 * `smoke-pos-deploy.yml` abre uma issue). Tenta de novo por alguns minutos porque o Pages demora a propagar.
 *
 * Uso: `node scripts/smoke-pos-deploy.mjs --pages <url> [--relay <url>] [--sw client/sw.js] [--tentativas 12] [--pausa 15]`.
 * Sem `--relay` o relay é pulado com aviso. Rollback: docs/operations/rollback-e-smoke-pos-deploy.md.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";

const CACHE_RE = /const\s+CACHE_NAME\s*=\s*["']([^"']+)["']/;

/**
 * Extrai o `CACHE_NAME` do texto de um `sw.js`.
 * @param {string} swText Conteúdo do Service Worker.
 * @returns {string|null} O nome do cache ou null se não houver.
 */
export function cacheNameOf(swText) {
  const m = CACHE_RE.exec(String(swText || ""));
  return m ? m[1] : null;
}

/**
 * Junta a base e um caminho sem duplicar barras.
 * @param {string} base URL base (com ou sem barra final).
 * @param {string} rel Caminho relativo.
 * @returns {string} URL completa.
 */
export function joinUrl(base, rel) {
  return `${String(base).replace(/\/+$/, "")}/${String(rel).replace(/^\/+/, "")}`;
}

/**
 * Confere o PWA publicado: `index.html` responde 200 com HTML e o `sw.js` tem o `CACHE_NAME` esperado.
 * @param {string} base URL do PWA.
 * @param {string} expected `CACHE_NAME` do commit implantado.
 * @param {typeof fetch} fetchFn Implementação de fetch (injetada nos testes).
 * @returns {Promise<string[]>} Problemas encontrados; vazio quando está tudo certo.
 */
export async function checkPages(base, expected, fetchFn = fetch) {
  const problems = [];
  const index = await fetchFn(joinUrl(base, "index.html"), { cache: "no-store" });
  const html = index.ok ? await index.text() : "";
  if (!index.ok) problems.push(`index.html respondeu ${index.status}`);
  else if (!/<html/i.test(html)) problems.push("index.html não parece HTML");
  const sw = await fetchFn(joinUrl(base, "sw.js"), { cache: "no-store" });
  if (!sw.ok) return [...problems, `sw.js respondeu ${sw.status}`];
  const live = cacheNameOf(await sw.text());
  if (live !== expected) problems.push(`sw.js publicado tem CACHE_NAME ${live ?? "(ausente)"}, esperado ${expected}`);
  return problems;
}

/**
 * Confere o relay: `/health` responde 200 com JSON `{status: "ok", app: "vox-relay"}`.
 * @param {string} base URL do relay.
 * @param {typeof fetch} fetchFn Implementação de fetch (injetada nos testes).
 * @returns {Promise<string[]>} Problemas encontrados; vazio quando está tudo certo.
 */
export async function checkRelay(base, fetchFn = fetch) {
  const res = await fetchFn(joinUrl(base, "health"), { cache: "no-store" });
  if (!res.ok) return [`/health respondeu ${res.status}`];
  let body;
  try {
    body = await res.json();
  } catch {
    return ["/health não devolveu JSON"];
  }
  const problems = [];
  if (body?.status !== "ok") problems.push(`/health status=${String(body?.status)}`);
  if (body?.app !== "vox-relay") problems.push(`/health app=${String(body?.app)}`);
  return problems;
}

/**
 * Repete uma checagem até passar ou esgotar as tentativas (o Pages leva um tempo para propagar).
 * @param {() => Promise<string[]>} check Checagem que devolve problemas.
 * @param {number} attempts Tentativas.
 * @param {number} pauseMs Pausa entre tentativas.
 * @returns {Promise<string[]>} Problemas da última tentativa.
 */
export async function retry(check, attempts, pauseMs) {
  let problems = [];
  for (let i = 0; i < attempts; i += 1) {
    try {
      problems = await check();
    } catch (err) {
      problems = [`falha de rede: ${err.message}`];
    }
    if (problems.length === 0) return [];
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, pauseMs));
  }
  return problems;
}

/**
 * Lê `--chave valor` dos argumentos.
 * @param {string[]} argv Argumentos após o script.
 * @returns {Record<string, string>} Mapa de opções.
 */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[String(argv[i]).replace(/^--/, "")] = argv[i + 1];
  return out;
}

/**
 * Ponto de entrada da CLI.
 * @param {string[]} argv Argumentos após o script.
 * @returns {Promise<number>} Código de saída.
 */
async function main(argv) {
  const opt = parseArgs(argv);
  if (!opt.pages) {
    console.error("Uso: --pages <url> [--relay <url>] [--sw client/sw.js] [--tentativas 12] [--pausa 15]");
    return 2;
  }
  const expected = cacheNameOf(fs.readFileSync(opt.sw ?? "client/sw.js", "utf8"));
  if (!expected) {
    console.error("CACHE_NAME não encontrado no sw.js local.");
    return 2;
  }
  const attempts = Number(opt.tentativas ?? 12);
  const pauseMs = Number(opt.pausa ?? 15) * 1000;
  const failures = [];
  const pages = await retry(() => checkPages(opt.pages, expected), attempts, pauseMs);
  console.log(pages.length ? `PWA: FALHOU — ${pages.join("; ")}` : `PWA: ok (${expected})`);
  failures.push(...pages);
  if (opt.relay) {
    const relay = await retry(() => checkRelay(opt.relay), attempts, pauseMs);
    console.log(relay.length ? `Relay: FALHOU — ${relay.join("; ")}` : "Relay: ok");
    failures.push(...relay);
  } else {
    console.log("Relay: pulado (sem --relay).");
  }
  return failures.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
