/**
 * @file PM-01: `render/diff-html.js` deixa de importar `parseUnifiedDiff` de `governance.js`
 * (classifica cada linha localmente com o mesmo contrato), tirando a última ponta de
 * profundidade 6 (`js/governance.js`) do grafo estático de boot e reduzindo `maxDepth` de 6 para 5.
 * `js/governance.js` segue exigido no fechamento offline F95 e no `SHELL_ASSETS`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { measureStaticGraph, staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { renderUnifiedDiffHtml } from "../client/js/render/diff-html.js";
import { escapeHtml } from "../client/js/render/util.js";
import { parseUnifiedDiff } from "../client/js/governance.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");

test("o grafo estático de app.js não inclui governance.js e fica em profundidade máxima 5", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.ok(!boot.has("js/governance.js"), "governance.js voltou ao boot estático");
  assert.ok(boot.has("js/render/diff-html.js"), "render/diff-html.js continua no boot");
  const grafo = measureStaticGraph(client);
  assert.ok(grafo.maxDepth <= 5, `profundidade esperada <= 5, medida ${grafo.maxDepth} (${grafo.deepest.join(", ")})`);
});

test("governance.js segue exigido no fechamento offline e no SHELL_ASSETS", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: doVoto } = requiredAssets(client, { lazyRoots: ["./js/app/screens-vote.js"] });
  assert.ok(required.includes("./js/governance.js"), "o fechamento offline precisa exigir governance.js");
  assert.ok(doVoto.includes("./js/governance.js"), "governance.js vem junto com screens-vote.js");
  assert.ok(sw.has("./js/governance.js"), "governance.js está no SHELL_ASSETS");
});

test("render/diff-html.js não importa governance.js (AST) e preserva a saída de parseUnifiedDiff", () => {
  const imports = importSpecifiers(ler("js/render/diff-html.js"), { dynamic: false });
  assert.deepEqual(
    imports.filter((s) => s.includes("governance")),
    [],
    "diff-html.js não deve importar governance.js",
  );
  const amostras = [
    "",
    "@@ -1,3 +1,3 @@\n-velho\n+novo\n contexto\n  duplo\nsem-prefixo",
    "+<img src=x onerror=alert(1)>\n- linha\n+ linha",
  ];
  for (const diff of amostras) {
    const linhas = parseUnifiedDiff(diff);
    const esperado = linhas.length
      ? `<div class="diff-viewer post-md-diff">${linhas.map((l) => {
        const [cls, prefix] = l.type === "add" ? ["diff-line-add", "+"] : l.type === "del" ? ["diff-line-del", "-"] : l.type === "hunk" ? ["diff-line-hunk", ""] : ["diff-line-ctx", " "];
        const cleanText = l.text.startsWith(" ") ? l.text.slice(1) : l.text;
        return `<div class="diff-line ${cls}">${escapeHtml(prefix ? `${prefix} ${cleanText}` : cleanText)}</div>`;
      }).join("")}</div>`
      : "";
    assert.equal(renderUnifiedDiffHtml(diff), esperado);
  }
});
