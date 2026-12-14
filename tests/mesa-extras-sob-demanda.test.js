/**
 * @file Mesa (`#/dungeon`) com os extras sob demanda: abrir a rota não carrega a ponte de Markdown/Canvas (`obsidian-bridge.js`),
 * o pacote portátil `.voxrpg` (`vtt-portable.js`) nem o diorama 3D; eles só chegam por `import()` quando a pessoa exporta,
 * importa ou liga a lente. Prova em duas camadas: o grafo estático da rota (o que o navegador baixa ao abrir) e o carregamento
 * real no Node, com um gancho que anota cada módulo resolvido antes e depois de usar o extra.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import module from "node:module";
import { fileURLToPath } from "node:url";
import { staticModules } from "../scripts/shell-graph.mjs";

const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ROUTE = "js/app/screens-labs.js";
const EXTRAS = ["js/dungeon/obsidian-bridge.js", "js/dungeon/vtt-portable.js"];

/** Módulos resolvidos no processo desde o registro do gancho (URL `file:`). */
const loaded = new Set();
if (typeof module.registerHooks === "function") {
  module.registerHooks({ resolve: (spec, ctx, next) => { const r = next(spec, ctx); loaded.add(r.url); return r; } });
}
const wasLoaded = (rel) => [...loaded].some((url) => url.endsWith(`/client/${rel}`));

test("o grafo estático de #/dungeon não leva a ponte Markdown/Canvas, o pacote .voxrpg nem o diorama 3D", () => {
  const route = staticModules(clientDir, [ROUTE]);
  for (const extra of EXTRAS) assert.equal(route.has(extra), false, `${extra} entra só por import() no uso`);
  assert.deepEqual([...route].filter((m) => m.startsWith("js/dungeon/diorama/") || m.includes("webxdc")), [], "diorama 3D e WebXDC ficam fora da rota");
});

test("sem exportar nem importar, a ponte e o pacote não carregam; ao exportar a crônica, carregam", { skip: typeof module.registerHooks !== "function" && "Node sem module.registerHooks" }, async () => {
  const persistence = await import("../client/js/dungeon/dungeon-persistence.js");
  const notes = await import("../client/js/dungeon/screen-notes.js");
  notes.renderHandoutViewer({ notes: [{ id: "n1", title: "Pista", visibility: "shared", canvasJson: { nodes: [{ id: "a", type: "text", text: "Porta" }] } }] });
  for (const extra of EXTRAS) assert.equal(wasLoaded(extra), false, `${extra} não carrega só por abrir a mesa`);
  const store = { loadCampaign: async () => null };
  const out = await persistence.exportCampaignBackup({ campaignId: "", tableName: "Mesa" }, { format: "md", store });
  assert.match(new TextDecoder().decode(out.bytes), /tipo: sessao/);
  assert.equal(wasLoaded("js/dungeon/obsidian-bridge.js"), true, "exportar a crônica carrega a ponte sob demanda");
});
