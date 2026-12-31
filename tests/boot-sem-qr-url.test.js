/**
 * @file PM-01: a folha de QR (`qr-url.js` e os 3 módulos de codificação) sai do grafo estático de boot.
 * `app.js` liga `attachQrUrlLazyTrigger` e `app/post-more-menu.js` carrega `qrUrlSheet` sob demanda via `import()`.
 * Os 4 módulos seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { waitUntil, drainMicrotasks } from "./helpers/wait-until.js";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = [
  "js/qr-url.js",
  "js/qr-url-codec.js",
  "js/qr-url-gf.js",
  "js/qr-url-layout.js",
];

const doc = installFakeDom();
globalThis.MouseEvent = class { constructor(type, init = {}) { Object.assign(this, { type }, init); } };
const lazy = await import("../client/js/app/lazy-module.js");

test("o grafo estático de app.js não inclui nenhum módulo de qr-url*", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de QR voltou ao boot estático",
  );
});

test("os 4 módulos de qr-url* seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de QR saiu do SHELL_ASSETS",
  );
});

test("app.js e post-more-menu.js não importam qr-url* estaticamente", () => {
  const appSrc = fs.readFileSync(path.join(client, "js", "app.js"), "utf8");
  const menuSrc = fs.readFileSync(path.join(client, "js", "app", "post-more-menu.js"), "utf8");
  assert.doesNotMatch(appSrc, /from\s+["']\.\/qr-url/);
  assert.doesNotMatch(menuSrc, /from\s+["']\.\.\/qr-url/);
  assert.match(appSrc, /attachQrUrlLazyTrigger\(/);
  assert.match(menuSrc, /qrUrlSheet\.load\(\)/);
});

test("attachQrUrlLazyTrigger carrega sob demanda, avisa em falha e não entra em loop ao repetir clique", async () => {
  const avisos = [];
  let tentativas = 0;
  const restaura = lazy.qrUrlSheet.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return {};
  });
  try {
    lazy.attachQrUrlLazyTrigger(doc, (t) => avisos.push(t));
    const btn = mount(doc, '<button data-qr-share="connect" data-qr-id="vx_a">QR</button>');
    btn.dispatchEvent({ type: "click", target: btn });
    await waitUntil(() => avisos.length === 1);
    assert.match(avisos[0], /precisa de conexão/);
    btn.dispatchEvent({ type: "click", target: btn });
    await waitUntil(() => tentativas === 2);
    assert.equal(tentativas, 2);
    btn.dispatchEvent({ type: "click", target: btn });
    await drainMicrotasks();
    assert.equal(tentativas, 2);
  } finally {
    restaura();
  }
});
