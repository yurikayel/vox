/**
 * @file PM-01: a publicação do compositor inline (`app/inline-composer-publish.js`, `shared/schedule-commit.js` e `topic-permaweb.js`)
 * sai do grafo estático de boot. `app/inline-composer.js` carrega a publicação sob demanda via `app/lazy-module.js`; os 3 módulos
 * seguem no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { attachInlineComposerHandlers, inlineComposerPublish } from "../client/js/app/inline-composer.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = [
  "js/app/inline-composer-publish.js",
  "js/shared/schedule-commit.js",
  "js/topic-permaweb.js",
];

const IDS = [
  "feed-inline-composer", "form-inline-topic", "inline-topic-body",
  "inline-topic-comm", "btn-inline-submit", "btn-inline-echo",
];

test("o grafo estático de app.js não inclui inline-composer-publish, schedule-commit nem topic-permaweb", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de publicação inline voltou ao boot estático",
  );
});

test("os 3 módulos de publicação inline seguem no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "módulo de publicação inline saiu do SHELL_ASSETS",
  );
});

test("inline-composer.js carrega inline-composer-publish.js sob demanda e não o importa estaticamente", () => {
  const src = fs.readFileSync(path.join(client, "js", "app", "inline-composer.js"), "utf8");
  assert.deepEqual(
    importSpecifiers(src, { dynamic: false }).filter((s) => s.includes("inline-composer-publish.js")),
    [],
    "inline-composer.js não deve importar inline-composer-publish.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(src, { static: false }).filter((s) => s.includes("inline-composer-publish.js")),
    ["./inline-composer-publish.js"],
    "inline-composer.js deve carregar inline-composer-publish.js por import()",
  );
});

test("envio inline mostra erro e libera botão se falhar a carga sob demanda, permitindo tentar de novo", async () => {
  const dom = installFakeDocument();
  const el = Object.fromEntries(IDS.map((id) => [id, new FakeEl(id)]));
  dom.add(...Object.values(el));
  el["feed-inline-composer"].isConnected = true;
  el["inline-topic-body"].value = "Texto de teste";
  const chamadas = [];
  let tentativas = 0;
  const restaura = inlineComposerPublish.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return { executeInlinePublish: async (_f, _cb, _s, echo) => chamadas.push(echo) };
  });
  const toasts = captureToasts(dom);
  try {
    attachInlineComposerHandlers();
    const ev = { preventDefault() {}, submitter: { id: "btn-inline-echo" } };
    await el["form-inline-topic"].fire("submit", ev);
    assert.equal(chamadas.length, 0);
    assert.equal(el["btn-inline-submit"].disabled, false);
    assert.equal(el["btn-inline-submit"].textContent, "Publicar");
    assert.ok(toasts.list().some((t) => /carregar a publicação/.test(t.text)));

    await el["form-inline-topic"].fire("submit", { preventDefault() {}, submitter: { id: "btn-inline-submit" } });
    assert.deepEqual(chamadas, [false]);
    assert.equal(tentativas, 2);
  } finally {
    toasts.stop();
    restaura();
    dom.restore();
  }
});
