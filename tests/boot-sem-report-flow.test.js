/**
 * @file PM-01: o fluxo de denúncia (`app/report-flow.js`, `app/report-dm.js` e `app/report-review-flow.js`) sai do grafo estático de boot.
 * `app.js` liga `attachReportLazyTrigger` via `app/lazy-module.js`; os 3 módulos seguem no `SHELL_ASSETS` (precache offline).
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
  "js/app/report-flow.js",
  "js/app/report-dm.js",
  "js/app/report-review-flow.js",
];

const doc = installFakeDom();
globalThis.MouseEvent = class { constructor(type, init = {}) { Object.assign(this, { type }, init); } };
const lazy = await import("../client/js/app/lazy-module.js");

test("o grafo estático de app.js não inclui report-flow, report-dm nem report-review-flow", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de denúncia/revisão voltou ao boot estático",
  );
});

test("os 3 módulos de denúncia/revisão seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de denúncia/revisão saiu do SHELL_ASSETS",
  );
});

test("app.js não importa report-flow estaticamente e liga attachReportLazyTrigger", () => {
  const appSrc = fs.readFileSync(path.join(client, "js", "app.js"), "utf8");
  assert.doesNotMatch(appSrc, /from\s+["']\.\/app\/report-flow/);
  assert.match(appSrc, /attachReportLazyTrigger\(/);
});

test("attachReportLazyTrigger carrega sob demanda em clique de denúncia e revisão, avisa em falha e não entra em loop", async () => {
  const avisos = [];
  let tentativas = 0;
  const restaura = lazy.reportFlow.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return {};
  });
  try {
    lazy.attachReportLazyTrigger(doc, (t) => avisos.push(t));
    const btnReport = mount(doc, '<button class="btn-report-post" data-id="p1">Denunciar</button>');
    btnReport.dispatchEvent({ type: "click", target: btnReport });
    await waitUntil(() => avisos.length === 1);
    assert.match(avisos[0], /precisa de conexão/);
    const btnReview = mount(doc, '<button class="btn-review-restore" data-id="p1" data-comm="c1">Voltar</button>');
    btnReview.dispatchEvent({ type: "click", target: btnReview });
    await waitUntil(() => tentativas === 2);
    assert.equal(tentativas, 2);
    btnReport.dispatchEvent({ type: "click", target: btnReport });
    await drainMicrotasks();
    assert.equal(tentativas, 2);
  } finally {
    restaura();
  }
});
