/**
 * @file Mesa offline: tudo o que a mesa (`#/dungeon`) importa e linka tem de estar no `SHELL_ASSETS`, sempre (não só no
 * corte de release). Sem isso a mesa não reabre depois de recarregar sem rede: a rota carrega `screens-labs.js` por
 * `import()` e a mesa injeta folhas `sv-*.css` em tempo de execução, nada disso era pedido pelo `index.html`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_MESA_ROOTS, readSwList, requiredAssets, runtimeStyles } from "../scripts/shell-closure-lib.mjs";
import { importSpecifiers, resolveSpecifier } from "../scripts/layers-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const shell = new Set(readSwList(fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8"), "SHELL_ASSETS"));
/**
 * Sob demanda de propósito, fora do precache: rede (WebRTC e sinalização) e a dieta PM-01 (diorama 3D, assistente de
 * ficha e `.voxchar`, cada um com teste próprio que os proíbe no `SHELL_ASSETS`).
 */
const SO_COM_REDE = new Set(["./js/dungeon/vtt-rtc-transport.js", "./js/dungeon/vtt-signaling-client.js"]);
const DIETA_PM01 = new Set([
  "./js/dungeon/sheet-wizard-actions.js",
  "./js/dungeon/voxchar.js",
  "./js/dungeon/voxchar-check.js",
  "./js/dungeon/voxchar-link.js",
  "./js/dungeon/voxchar-over.js",
  "./js/dungeon/diorama/diorama-view.js",
  "./js/dungeon/diorama/diorama-extras.js",
]);

test("o precache traz todos os módulos do fechamento estático da mesa", () => {
  const mesa = [...staticModules(clientRoot, OFFLINE_MESA_ROOTS.map((r) => r.slice(2)))].map((rel) => `./${rel}`);
  assert.ok(mesa.filter((m) => m.startsWith("./js/dungeon/")).length > 100, "o fechamento alcança os módulos da mesa");
  const faltam = mesa.filter((m) => !shell.has(m));
  assert.deepEqual(faltam, [], "módulo da mesa fora do SHELL_ASSETS: rode node scripts/sync-shell-assets.mjs --write");
});

test("o precache traz o dungeon-layout.css e cada folha sv-*.css que a mesa injeta", () => {
  assert.ok(SV_SHEETS.length >= 8, "a lista real de folhas foi lida");
  const esperadas = ["./css/dungeon-layout.css", ...SV_SHEETS.map((s) => `./${s.href}`), "./css/sv-token-tray.css", "./css/sv-inventario-arrastar.css"];
  assert.deepEqual(esperadas.filter((c) => !shell.has(c)), [], "folha de estilo da mesa fora do SHELL_ASSETS");
});

test("a varredura de folhas acha o que o código injeta e ignora folha que não existe em disco", () => {
  const achadas = runtimeStyles(clientRoot, ["./js/dungeon/dungeon-layout-style.js"]);
  for (const s of SV_SHEETS) assert.ok(achadas.includes(`./${s.href}`), `${s.href} achada`);
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP || "."), "mesa-css-"));
  try {
    fs.mkdirSync(path.join(dir, "css"));
    fs.writeFileSync(path.join(dir, "m.js"), 'x("css/existe.css"); y("css/some.css"); z("outra/a.css");');
    fs.writeFileSync(path.join(dir, "css", "existe.css"), "");
    assert.deepEqual(runtimeStyles(dir, ["m.js"]), ["./css/existe.css"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("todo import() da pasta da mesa está no precache, salvo o que só funciona com rede", () => {
  const { modules } = requiredAssets(clientRoot);
  const dentro = modules.filter((m) => m.startsWith("./js/dungeon/"));
  const soltos = [];
  for (const mod of dentro) {
    const code = fs.readFileSync(path.join(clientRoot, mod), "utf8");
    for (const spec of importSpecifiers(code, { dynamic: true })) {
      const alvo = resolveSpecifier(mod.slice(2), spec);
      const rel = alvo && `./${alvo}`;
      if (rel?.startsWith("./js/dungeon/") && !shell.has(rel) && !SO_COM_REDE.has(rel) && !DIETA_PM01.has(rel)) soltos.push(`${mod} -> ${rel}`);
    }
  }
  assert.deepEqual(soltos, [], "import() da mesa fora do SHELL_ASSETS: ponha o módulo em OFFLINE_MESA_ROOTS (ou em SO_COM_REDE / DIETA_PM01 se fica sob demanda de propósito)");
  for (const f of [...SO_COM_REDE, ...DIETA_PM01]) assert.equal(shell.has(f), false, `${f} fica sob demanda, fora do precache`);
});

test("cada raiz da mesa existe em disco e está no precache", () => {
  for (const raiz of OFFLINE_MESA_ROOTS) {
    assert.equal(fs.existsSync(path.join(clientRoot, raiz)), true, `${raiz} existe`);
    assert.equal(shell.has(raiz), true, `${raiz} está no SHELL_ASSETS`);
  }
});
