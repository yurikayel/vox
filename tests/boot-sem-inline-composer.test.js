/**
 * @file PM-01: o compositor inline da Praça (`app/inline-composer.js`, `inline-composer-media.js`,
 * `inline-composer-tags.js` e `inline-composer-voice.js`) sai do grafo estático de boot e carrega
 * sob demanda via `lazyModule` em `screens-home.js`. Os 4 módulos seguem exigidos no precache offline
 * pelo fechamento de `screens-compose.js` e presentes no `SHELL_ASSETS`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FakeEl, installFakeDocument } from "./helpers/cov-t4-dom.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { bindInlineComposerLazy, inlineComposer } from "../client/js/app/lazy-module.js";
import { expandInlineComposer } from "../client/js/app/inline-composer-state.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const SO_DO_COMPOSITOR_INLINE = [
  "js/app/inline-composer.js",
  "js/app/inline-composer-media.js",
  "js/app/inline-composer-tags.js",
  "js/app/inline-composer-voice.js",
];

function montarCompositor(loader) {
  const dom = installFakeDocument();
  const root = new FakeEl("feed-inline-composer");
  root.isConnected = true;
  const collapsed = new FakeEl("collapsed");
  collapsed.classList.add("inline-composer-collapsed");
  root.stub(".inline-composer-collapsed", collapsed);
  const form = new FakeEl("form-inline-topic");
  form.classList.add("hidden");
  const textarea = new FakeEl("inline-topic-body");
  textarea.value = "";
  textarea.dispatchEvent = (ev) => { textarea.lastEvent = ev?.type || ""; };
  const submitBtn = new FakeEl("btn-inline-submit");
  dom.add(root, form, textarea, submitBtn);
  const restore = inlineComposer.useLoaderForTests(loader);
  return { dom, root, collapsed, form, textarea, submitBtn, stop: () => { restore(); dom.restore(); } };
}

test("o grafo estático de app.js não inclui inline-composer nem seus 3 módulos auxiliares", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    SO_DO_COMPOSITOR_INLINE.filter((m) => boot.has(m)),
    [],
    "módulo do compositor inline voltou ao boot estático",
  );
  assert.ok(boot.has("js/app/inline-composer-state.js"), "estado do compositor segue no boot para rascunhos e expansão imediata");
});

test("fora do boot, os 4 módulos do compositor inline seguem exigidos no precache e presentes no SHELL_ASSETS", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: viaCompose } = requiredAssets(client, { lazyRoots: ["./js/app/screens-compose.js"] });
  for (const mod of SO_DO_COMPOSITOR_INLINE) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(viaCompose.includes(`./${mod}`), `${mod}: vem no fechamento de screens-compose.js`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("screens-home.js e lazy-module.js não importam inline-composer.js estaticamente", () => {
  const homeSrc = ler("js/app/screens-home.js");
  const lazySrc = ler("js/app/lazy-module.js");
  assert.deepEqual(
    importSpecifiers(homeSrc, { dynamic: false }).filter((s) => s.includes("inline-composer.js")),
    [],
    "screens-home.js não deve importar inline-composer.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(lazySrc, { dynamic: false }).filter((s) => s.includes("inline-composer.js")),
    [],
    "lazy-module.js não deve importar inline-composer.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(lazySrc, { static: false }).filter((s) => s.includes("inline-composer.js")),
    ["./inline-composer.js"],
    "lazy-module.js deve carregar inline-composer.js por import()",
  );
});

test("clique antes da carga expande na hora, avisa em falha de rede e permite tentar de novo", async () => {
  let tentativas = 0;
  let anexou = 0;
  let avisos = 0;
  const ctx = montarCompositor(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return { attachInlineComposerHandlers: () => { anexou += 1; } };
  });
  try {
    bindInlineComposerLazy({ onPublished: () => {}, expand: expandInlineComposer, notifyError: () => { avisos += 1; } });
    await ctx.collapsed.fire("click");
    await new Promise((r) => setImmediate(r));
    assert.equal(ctx.form.classList.contains("hidden"), false, "expande imediatamente sem esperar o módulo");
    assert.equal(anexou, 0);
    assert.equal(avisos, 1);

    await ctx.collapsed.fire("click");
    await new Promise((r) => setImmediate(r));
    assert.equal(anexou, 1);
    assert.equal(tentativas, 2);
  } finally {
    ctx.stop();
  }
});

test("texto digitado antes da carga não é sobrescrito pelo rascunho restaurado", async () => {
  const carga = Promise.withResolvers();
  const ctx = montarCompositor(() => carga.promise);
  try {
    bindInlineComposerLazy({ onPublished: () => {}, expand: expandInlineComposer });
    ctx.textarea.value = "citação digitada antes";
    carga.resolve({
      attachInlineComposerHandlers: () => {
        ctx.textarea.value = "rascunho antigo";
      },
    });
    await new Promise((r) => setImmediate(r));
    assert.equal(ctx.textarea.value, "citação digitada antes");
    assert.equal(ctx.textarea.lastEvent, "input");
  } finally {
    ctx.stop();
  }
});

test("raiz desconectada antes da carga não liga o compositor antigo", async () => {
  const carga = Promise.withResolvers();
  let anexou = 0;
  const ctx = montarCompositor(() => carga.promise);
  try {
    bindInlineComposerLazy({ onPublished: () => {}, expand: expandInlineComposer });
    ctx.root.isConnected = false;
    carga.resolve({ attachInlineComposerHandlers: () => { anexou += 1; } });
    await new Promise((r) => setImmediate(r));
    assert.equal(anexou, 0);
  } finally {
    ctx.stop();
  }
});

test("ao montar o compositor online, aquece inlineComposerPublish para publicar depois sem rede", async () => {
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let preloads = 0;
  const ctx = montarCompositor(async () => ({
    attachInlineComposerHandlers: () => {},
    inlineComposerPublish: { load: async () => { preloads += 1; } },
  }));
  try {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    bindInlineComposerLazy({ onPublished: () => {}, expand: expandInlineComposer });
    await new Promise((r) => setImmediate(r));
    assert.equal(preloads, 1);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
    bindInlineComposerLazy({ onPublished: () => {}, expand: expandInlineComposer });
    await new Promise((r) => setImmediate(r));
    assert.equal(preloads, 1);
  } finally {
    if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
    else delete globalThis.navigator;
    ctx.stop();
  }
});
