/**
 * @file F98: `#/status`, `#/voxpedia` e `#/ajuda/teste` carregam pelo `lazyModule` (como guardiões e assistentes): sem
 * rede na 1ª vez a tela mostra o aviso com "Tentar de novo" (nunca a página vazia), a falha não fica guardada e o
 * botão abre a tela. Antes, `??= import()` guardava a rejeição e a rota não tinha aviso nenhum.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();

// Import dinâmico: na base (sem `statusView`) um `import { statusView }` estático quebraria o link do ESM e o arquivo
// inteiro ficaria inconclusivo; assim os testes falham por asserção.
const { statusView, showStatus } = await import("../client/js/app/screens-status.js");

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js", "app");
const lerApp = (nome) => fs.readFileSync(path.join(appDir, nome), "utf8");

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

/** DOM falso com o miolo da tela e o botão "Tentar de novo" registrado para o `querySelector` do aviso. */
function domWithRetryButton() {
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  return { main, retry };
}

test("status: sem rede na 1ª vez mostra o aviso com 'Tentar de novo'; o botão abre a tela", async () => {
  assert.ok(statusView, "screens-status.js exporta statusView (lazyModule)");
  const { main, retry } = domWithRetryButton();
  const calls = [];
  const restore = statusView.useLoaderForTests(flaky({ showStatus: () => calls.push("status") }, 1));
  try {
    await showStatus();
    assert.deepEqual(calls, [], "a tela não abre sem o módulo");
    assert.match(main.innerHTML, /precisa de conexão na primeira vez/);
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    await retry.fire("click");
    await settle();
    assert.deepEqual(calls, ["status"]);
  } finally {
    restore();
  }
});

test("status: a falha não fica guardada, a próxima visita abre; o que a tela devolve chega a quem chamou", async () => {
  assert.ok(statusView, "screens-status.js exporta statusView (lazyModule)");
  domWithRetryButton();
  const loader = flaky({ showStatus: () => "painel" }, 1);
  const restore = statusView.useLoaderForTests(loader);
  try {
    assert.equal(await showStatus(), undefined, "na falha não há tela para devolver");
    assert.equal(await showStatus(), "painel");
    assert.equal(loader.calls, 2, "uma falha e uma tentativa nova");
  } finally {
    restore();
  }
});

test("route.js: Voxpédia e ajuda/teste abrem por lazyModule (lazyRoute), sem import() solto nem promessa guardada", () => {
  const route = lerApp("route.js");
  assert.match(route, /export const voxpediaView = lazyModule\(\(\) => import\("\.\/screens-voxpedia\.js"\)\)/);
  assert.match(route, /export const ajudaTesteView = lazyModule\(\(\) => import\("\.\/screens-ajuda-teste\.js"\)\)/);
  assert.match(route, /voxpedia: lazyRoute\(voxpediaView, \(view\) => view\.showVoxpedia\(\)\)/);
  assert.match(route, /"ajuda-teste": lazyRoute\(ajudaTesteView, \(view\) => view\.showAjudaTeste\(\)\)/);
  assert.doesNotMatch(route, /\?\?=\s*import\(\s*"\.\/screens-(?:voxpedia|ajuda-teste)\.js"/);
  assert.equal((route.match(/import\(\s*"\.\/screens-(?:voxpedia|ajuda-teste)\.js"/g) || []).length, 2, "um import() por tela, dentro do lazyModule");
});

test("screens-status.js: a tela abre por lazyModule.open, sem promessa guardada", () => {
  const fonte = lerApp("screens-status.js");
  assert.match(fonte, /export const statusView = lazyModule\(\(\) => import\("\.\/screens-status-view\.js"\)\)/);
  assert.match(fonte, /statusView\.open\(\(view\) => view\.showStatus\(\)\)/);
  assert.doesNotMatch(fonte, /\?\?=\s*import\(/);
});
