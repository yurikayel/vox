/**
 * @file Mesa offline: as raízes da mesa (`OFFLINE_MESA_ROOTS`), a varredura de folhas de estilo (`runtimeStyles`) e a regra de que todo
 * `import()` local da pasta da mesa está no precache ou numa lista explícita de "sob demanda de propósito".
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_MESA_ROOTS, readSwList, requiredAssets, runtimeStyles } from "../scripts/shell-closure-lib.mjs";
import { importSpecifiers, resolveSpecifier } from "../scripts/layers-lib.mjs";
import { exigirFechamento } from "./helpers/fechamento-offline.js";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const shell = new Set(readSwList(fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8"), "SHELL_ASSETS"));
/**
 * Sob demanda de propósito, fora do precache: rede (WebRTC, sinalização e "Jogadores em outros celulares", que liga a
 * mesa pela internet) e a dieta PM-01 (diorama 3D, assistente de ficha e `.voxchar`, cada um com teste próprio que os
 * proíbe no `SHELL_ASSETS`).
 */
const SO_COM_REDE = new Set(["./js/dungeon/vtt-rtc-transport.js", "./js/dungeon/vtt-signaling-client.js", "./js/dungeon/mesa-convite-rede.js"]);
const DIETA_PM01 = new Set([
  "./js/dungeon/sheet-wizard-actions.js",
  "./js/dungeon/voxchar.js",
  "./js/dungeon/voxchar-check.js",
  "./js/dungeon/voxchar-link.js",
  "./js/dungeon/voxchar-over.js",
  "./js/dungeon/diorama/diorama-view.js",
  "./js/dungeon/diorama/diorama-extras.js",
]);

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

test("todo import() da pasta da mesa está no precache, salvo o que só funciona com rede", (t) => {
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
  exigirFechamento(t, soltos, "import() da mesa fora do SHELL_ASSETS: ponha o módulo em OFFLINE_MESA_ROOTS (ou em SO_COM_REDE / DIETA_PM01 se fica sob demanda de propósito)");
  for (const f of [...SO_COM_REDE, ...DIETA_PM01]) assert.equal(shell.has(f), false, `${f} fica sob demanda, fora do precache`);
});

test("cada raiz da mesa existe em disco e está no precache", () => {
  for (const raiz of OFFLINE_MESA_ROOTS) {
    assert.equal(fs.existsSync(path.join(clientRoot, raiz)), true, `${raiz} existe`);
    assert.equal(shell.has(raiz), true, `${raiz} está no SHELL_ASSETS`);
  }
});
