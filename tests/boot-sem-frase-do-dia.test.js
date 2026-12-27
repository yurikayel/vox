/**
 * @file PM-01: a Frase do dia da Praça sai do grafo estático de boot. `render/feed-chrome.js` deixa de importar
 * `render/frase-do-dia.js` estaticamente e passa a receber `opts.fraseHtml`, carregado sob demanda por `import()` em
 * `app/screens-home.js` (só na aba `for-you`). Os módulos seguem no `SHELL_ASSETS` para abrir offline.
 */
import "./setup.js";
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom } from "./helpers/cov-t1-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { renderFeed } from "../client/js/render/feed-chrome.js";
import * as home from "../client/js/app/screens-home.js";
import { __resetGatewayConfigForTests } from "../client/js/graphql-gateway.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const DA_FRASE = ["js/render/frase-do-dia.js", "js/data/frases-dominio-publico.js"];
const realFetch = globalThis.fetch;
const dom = installFakeDom();

beforeEach(() => {
  localStorage.setItem("vox-welcome-post-dismissed", "1");
  __resetGatewayConfigForTests();
});

afterEach(() => {
  localStorage.removeItem("vox-welcome-post-dismissed");
  __resetGatewayConfigForTests();
  globalThis.fetch = realFetch;
  dom.reset();
});

test("o grafo estático de app.js não inclui frase-do-dia.js nem frases-dominio-publico.js", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(DA_FRASE.filter((m) => boot.has(m)), [], "módulo da Frase do dia voltou ao boot");
});

test("os módulos da Frase do dia seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(DA_FRASE.filter((m) => !sw.has(`./${m}`)), [], "módulo saiu do SHELL_ASSETS");
});

test("feed-chrome.js não importa frase-do-dia.js e só desenha fraseHtml em for-you", () => {
  const src = fs.readFileSync(path.join(client, "js", "render", "feed-chrome.js"), "utf8");
  assert.doesNotMatch(src, /frase-do-dia/);
  const forYou = { innerHTML: "" };
  renderFeed(forYou, [], { activeFeed: "for-you", fraseHtml: '<aside class="sv-frase">ok</aside>' });
  assert.ok(forYou.innerHTML.includes('<aside class="sv-frase">ok</aside>'));
  const civic = { innerHTML: "" };
  renderFeed(civic, [], { activeFeed: "civic", fraseHtml: '<aside class="sv-frase">ok</aside>' });
  assert.ok(!civic.innerHTML.includes("sv-frase"));
  const empty = { innerHTML: "" };
  renderFeed(empty, [], { activeFeed: "for-you" });
  assert.ok(!empty.innerHTML.includes("sv-frase"));
});

test("showHome carrega e desenha a Frase do dia em for-you (mesmo em fallback offline) e não em civic", async () => {
  globalThis.fetch = async () => { throw new Error("rede indisponível"); };
  await home.showHome("for-you");
  assert.match(dom.main.innerHTML, /<aside class="sv-frase"/);
  dom.reset();
  await home.showHome("civic");
  assert.doesNotMatch(dom.main.innerHTML, /sv-frase/);
});
