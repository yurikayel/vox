/**
 * @file Mesa offline: tudo o que a mesa (`#/dungeon`) importa e linka tem de estar no `SHELL_ASSETS` no corte de release, em
 * PR para `main` ou com `VOX_STRICT_OFFLINE_CLOSURE=1`; em PR para `develop` (`client/sw.js` congelado) o teste só informa o que falta.
 * Sem isso a mesa não reabre depois de recarregar sem rede: a rota carrega `screens-labs.js` por
 * `import()` e a mesa injeta folhas `sv-*.css` em tempo de execução, nada disso era pedido pelo `index.html`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { exigirFechamento } from "./helpers/fechamento-offline.js";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const shell = new Set(readSwList(fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8"), "SHELL_ASSETS"));
/** Raiz da rota da mesa: `route.js` a carrega por `import()` e dela sai todo o fechamento estático da mesa. */
const RAIZ_DA_MESA = "js/app/screens-labs.js";

test("o precache traz todos os módulos do fechamento estático da mesa", (t) => {
  const mesa = [...staticModules(clientRoot, [RAIZ_DA_MESA])].map((rel) => `./${rel}`);
  assert.ok(mesa.filter((m) => m.startsWith("./js/dungeon/")).length > 100, "o fechamento alcança os módulos da mesa");
  const faltam = mesa.filter((m) => !shell.has(m));
  exigirFechamento(t, faltam, "módulo da mesa fora do SHELL_ASSETS: rode node scripts/sync-shell-assets.mjs --write");
});

test("o precache traz o dungeon-layout.css e cada folha sv-*.css que a mesa injeta", (t) => {
  assert.ok(SV_SHEETS.length >= 8, "a lista real de folhas foi lida");
  const esperadas = ["./css/dungeon-layout.css", ...SV_SHEETS.map((s) => `./${s.href}`), "./css/sv-token-tray.css", "./css/sv-inventario-arrastar.css"];
  exigirFechamento(t, esperadas.filter((c) => !shell.has(c)), "folha de estilo da mesa fora do SHELL_ASSETS");
});

