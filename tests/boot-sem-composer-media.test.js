/**
 * @file PM-01: o compositor inline do feed (`render/feed-composer.js`) deixa de importar
 * `composerPreviewImageAltAttr` de `composer-media.js` (que só devolvia `alt=""`), tirando
 * `js/composer-media.js` e `js/media-lofi.js` (antes uma das pontas de profundidade 6) do grafo
 * estático de boot. Os 2 módulos seguem exigidos no fechamento offline F95 e no `SHELL_ASSETS`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { renderInlineComposer } from "../client/js/render/feed-composer.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/composer-media.js",
  "js/media-lofi.js",
];

test("o grafo estático de app.js não inclui composer-media.js nem media-lofi.js", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de mídia do compositor voltou ao boot estático",
  );
  assert.ok(boot.has("js/render/feed-composer.js"), "render/feed-composer.js continua no boot");
});

test("composer-media.js e media-lofi.js seguem exigidos no fechamento offline e no SHELL_ASSETS", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: doCompor } = requiredAssets(client, { lazyRoots: ["./js/app/screens-compose.js"] });
  for (const mod of FORA_DO_BOOT) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(doCompor.includes(`./${mod}`), `${mod}: vem junto com screens-compose.js`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("render/feed-composer.js não importa composer-media.js (AST) e mantém alt decorativo na prévia", () => {
  const imports = importSpecifiers(ler("js/render/feed-composer.js"), { dynamic: false });
  assert.deepEqual(
    imports.filter((s) => s.includes("composer-media")),
    [],
    "feed-composer.js não deve importar composer-media.js",
  );
  const html = renderInlineComposer();
  assert.match(html, /id="inline-topic-preview"[^>]*alt=""/);
});
