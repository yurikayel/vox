/**
 * @file PM-01: o fio de conversa de DM (`app/screens-dm-thread.js`, `app/screens-dm-draft.js` e `app/dm-thread-view.js`)
 * sai do grafo estático de boot. `app/screens-dm.js` carrega a conversa sob demanda via `app/lazy-module.js`; os 3 módulos
 * seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installDom, makeEl, settle } from "./helpers/cov-t5-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { dmThreadView, showDmThread } from "../client/js/app/screens-dm.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = [
  "js/app/screens-dm-thread.js",
  "js/app/screens-dm-draft.js",
  "js/app/dm-thread-view.js",
];

test("o grafo estático de app.js não inclui screens-dm-thread, screens-dm-draft nem dm-thread-view", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo do fio de conversa de DM voltou ao boot estático",
  );
});

test("os 3 módulos do fio de conversa de DM seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo do fio de conversa de DM saiu do SHELL_ASSETS",
  );
});

test("screens-dm.js carrega screens-dm-thread.js sob demanda e não o importa estaticamente", () => {
  const src = fs.readFileSync(path.join(client, "js", "app", "screens-dm.js"), "utf8");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter((s) => s.includes("screens-dm-thread.js")),
    [],
    "screens-dm.js não deve importar screens-dm-thread.js estaticamente",
  );
  assert.match(src, /import\(\s*["']\.\/screens-dm-thread\.js["']\s*\)/);
});

test("showDmThread mostra aviso em falha na carga sob demanda e permite tentar de novo", async () => {
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  const abertas = [];
  let tentativas = 0;
  const restaura = dmThreadView.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return { showDmThread: (par) => abertas.push(par) };
  });
  try {
    await showDmThread("vx_par_teste");
    assert.deepEqual(abertas, []);
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    await retry.fire("click");
    await settle();
    assert.deepEqual(abertas, ["vx_par_teste"]);
    assert.equal(tentativas, 2);
  } finally {
    restaura();
  }
});
