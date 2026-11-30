/**
 * @file PM-01 passo 7 — carregamento sob demanda das telas de rede (`screens-network`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import * as facade from "../client/js/app/screens-network.js";
import * as view from "../client/js/app/screens-network-view.js";

unrefLongTimers();

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const STATIC_IMPORT_RE = /(?:import|export)\s[^'"`]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']/g;
const LAZY_ONLY_MODULES = [
  "./js/app/screens-network-view.js",
  "./js/app/network-screen-settings.js",
  "./js/app/network-screen-moderation.js",
  "./js/app/network-screen-steward.js",
  "./js/app/network-screen-linked.js",
  "./js/app/own-posts-ui.js",
  "./js/social-login.js",
  "./js/moderation-log.js",
  "./js/steward-wizard.js",
];

/**
 * Percorre o grafo de imports estáticos a partir de um arquivo de entrada.
 *
 * @param {string} entryAbs Caminho absoluto do arquivo inicial.
 * @returns {Set<string>} Caminhos relativos a `client/` no formato `./js/...`.
 */
function collectStaticGraph(entryAbs) {
  const seen = new Set();
  const stack = [entryAbs];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file) || !fs.existsSync(file)) continue;
    seen.add(file);
    for (const match of fs.readFileSync(file, "utf8").matchAll(STATIC_IMPORT_RE)) {
      const spec = match[1] || match[2];
      if (spec?.startsWith(".")) stack.push(path.resolve(path.dirname(file), spec));
    }
  }
  return new Set([...seen].map((abs) => "./" + path.relative(ROOT, abs).split(path.sep).join("/")));
}

test("PM-01 passo 7: fachada screens-network usa import() dinâmico sem imports estáticos da view", () => {
  const facadeSrc = fs.readFileSync(path.join(ROOT, "js/app/screens-network.js"), "utf8");
  assert.match(facadeSrc, /import\(\s*["']\.\/screens-network-view\.js["']\s*\)/);
  assert.doesNotMatch(facadeSrc, /from\s+["']\.\/screens-network-view\.js["']/);
  assert.doesNotMatch(facadeSrc, /from\s+["']\.\/network-screen-[a-z]+\.js["']/);
});

test("PM-01 passo 7: telas de rede e dependências exclusivas ficam fora do grafo estático de boot", () => {
  const bootStatic = collectStaticGraph(path.join(ROOT, "js/app.js"));
  assert.ok(bootStatic.has("./js/app/screens-network.js"), "fachada mínima segue no grafo de boot");
  for (const rel of LAZY_ONLY_MODULES) {
    assert.ok(!bootStatic.has(rel), `${rel} não entra no boot estático`);
  }
});

/** Loader que falha `failures` vezes e depois entrega `mod`; conta as chamadas. */
function flaky(mod, failures) {
  const loader = async () => {
    loader.calls += 1;
    if (loader.calls <= failures) throw new Error("Failed to fetch dynamically imported module");
    return mod;
  };
  loader.calls = 0;
  return loader;
}

/** Troca o `import()` da fachada (falha se a fachada não expõe o carregador) e devolve a função que restaura. */
function trocaCarregador(loader) {
  assert.ok(facade.networkView?.useLoaderForTests, "a fachada expõe `networkView` (lazyModule), como guardians e guided");
  return facade.networkView.useLoaderForTests(loader);
}

const TELAS = [
  ["showNetworkSettings", "rede"],
  ["showStewardWizard", "steward"],
  ["showLinkedAccounts", "contas"],
];

for (const [fn, nome] of TELAS) {
  test(`PM-01 passo 7: sem conexão, ${fn} não rejeita: mostra o aviso com 'Tentar de novo' e o botão abre a tela (${nome})`, async () => {
    const retry = makeEl({ tagName: "BUTTON" });
    const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
    installDom({ ids: { "app-main": main } });
    const calls = [];
    const restore = trocaCarregador(flaky({ [fn]: () => calls.push(nome) }, 1));
    try {
      await facade[fn]();
      assert.deepEqual(calls, [], "a tela não abre enquanto o módulo não carrega");
      assert.match(main.innerHTML, /precisa de conexão na primeira vez/);
      assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
      await retry.fire("click");
      await settle();
      assert.deepEqual(calls, [nome], "o botão importa de novo e abre a tela");
    } finally {
      restore();
    }
  });
}

test("PM-01 passo 7: a falha de carga não vira memória: com a rede de volta, a próxima visita abre a tela sem recarregar", async () => {
  installDom({ ids: { "app-main": makeEl({ tagName: "MAIN", id: "app-main" }) } });
  const calls = [];
  const loader = flaky({ showNetworkSettings: () => calls.push("rede") }, 1);
  const restore = trocaCarregador(loader);
  try {
    await facade.showNetworkSettings();
    await facade.showNetworkSettings();
    assert.deepEqual(calls, ["rede"]);
    assert.equal(loader.calls, 2, "uma falha e uma tentativa nova, em vez da rejeição guardada");
  } finally {
    restore();
  }
});

/** Lista `SHELL_ASSETS` do service worker (texto entre a declaração e `UNPLUGGED_MODULES`). */
function shellAssets() {
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const bloco = sw.slice(sw.indexOf("const SHELL_ASSETS"), sw.indexOf("const UNPLUGGED_MODULES"));
  return new Set([...bloco.matchAll(/"(\.\/[^"]+)"/g)].map((m) => m[1]));
}

test("PM-01 passo 7: a view e o backup HTML estão no precache (SHELL_ASSETS), para as telas de rede abrirem offline", () => {
  const shell = shellAssets();
  assert.ok(shell.has("./js/app/screens-network-view.js"), "a view que a fachada importa");
  assert.ok(shell.has("./js/export-html-backup.js"), "o módulo que só a view importa");
});

test("PM-01 passo 7: tudo que a view puxa por import estático e o boot não carrega está no precache", () => {
  const shell = shellAssets();
  const boot = collectStaticGraph(path.join(ROOT, "js/app.js"));
  const faltam = [...collectStaticGraph(path.join(ROOT, "js/app/screens-network-view.js"))].filter((m) => !boot.has(m) && !shell.has(m));
  assert.deepEqual(faltam, [], "módulo só alcançável pela tela sob demanda precisa estar no SHELL_ASSETS");
});

test("PM-01 passo 7: a fachada expõe as telas e syncIdentity; a view traz a implementação", () => {
  assert.equal(typeof facade.showNetworkSettings, "function");
  assert.equal(typeof facade.showStewardWizard, "function");
  assert.equal(typeof facade.showLinkedAccounts, "function");
  assert.equal(typeof facade.syncIdentity, "function");
  assert.equal(typeof view.showNetworkSettings, "function");
  assert.equal(typeof view.showStewardWizard, "function");
  assert.equal(typeof view.showLinkedAccounts, "function");
  assert.equal(typeof view.bindHtmlBackupButton, "function");
  assert.equal(typeof view.exportHtmlBackupNow, "function");
});
