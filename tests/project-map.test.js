/**
 * @file Mapa do projeto (`scripts/gen-project-map.mjs`): extração de imports/exports, rotas, flags e fronteiras
 * críticas, mais o orçamento de tamanho e de tempo do mapa gerado sobre a árvore real.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildProjectMap, scanModule, scanSymbolBoundary } from "../scripts/gen-project-map.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Cria uma árvore mínima `client/js` num diretório temporário.
 * @param {Object<string, string>} files caminho relativo a `client/js` → código.
 * @returns {string} raiz temporária.
 */
function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vox-map-"));
  for (const [rel, code] of Object.entries(files)) {
    const abs = path.join(root, "client", "js", rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, code);
  }
  return root;
}

test("scanModule lê imports estáticos, reexports, import() literal e nomes exportados", () => {
  const info = scanModule(
    "app/a.js",
    [
      '/** @file x */',
      'import { b } from "../b.js";',
      'export { c } from "./c.js";',
      'export * from "../d.js";',
      'import "pacote-externo";',
      "export const K = 1;",
      "export function f() {}",
      "export default class {}",
      'const lazy = () => import("./lazy.js");',
    ].join("\n"),
  );
  assert.deepEqual(info.imports, ["b.js", "app/c.js", "d.js", "app/lazy.js"]);
  assert.deepEqual(info.exports, ["c", "*", "K", "f", "default"]);
});

test("scanSymbolBoundary separa quem define de quem usa um símbolo", () => {
  const mods = new Map([
    ["x/def.js", { code: "export function alvo() {}" }],
    ["y/uso.js", { code: "import { alvo } from '../x/def.js'; alvo();" }],
    ["z/nada.js", { code: "const alvoX = 1;" }],
  ]);
  assert.deepEqual(scanSymbolBoundary(mods, "alvo"), { definedIn: ["x/def.js"], usedBy: ["y/uso.js"] });
});

test("buildProjectMap monta grafo, rotas, flags e fronteiras de uma árvore pequena", () => {
  const root = fixture({
    "app/route-parse.js": 'export const R = () => ({ name: "wallet" });\nconst a = "#/wallet";',
    "base.js": 'export const FLAG = "vox.lab.exemplo";\nexport function assertTableWrite() {}',
    "app/uso.js": 'import { FLAG } from "../base.js";\nconst db = indexedDB.open("vox-x-db", 1);',
  });
  try {
    const md = buildProjectMap({ root, sha: "abc1234" });
    assert.match(md, /abc1234/);
    assert.match(md, /### app\//);
    assert.match(md, /uso\.js/);
    assert.match(md, /`wallet`/);
    assert.match(md, /vox\.lab\.exemplo/);
    assert.match(md, /assertTableWrite/);
    assert.match(md, /vox-x-db/);
    assert.equal(md, buildProjectMap({ root, sha: "abc1234" }), "saída determinística");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("buildProjectMap respeita o orçamento de caracteres", () => {
  const files = {};
  for (let i = 0; i < 200; i++) files[`m/mod-${i}.js`] = `export const a${i} = 1;\nexport const b${i} = 2;\nexport const c${i} = 3;`;
  const root = fixture(files);
  try {
    const md = buildProjectMap({ root, sha: "x", budgetChars: 6000 });
    assert.ok(md.length <= 6000, `tamanho ${md.length}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("mapa da árvore real: seções, fronteiras e tamanho (~20–30K tokens)", () => {
  const out = path.join(os.tmpdir(), `vox-map-${process.pid}.md`);
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gen-project-map.mjs"), "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const md = fs.readFileSync(out, "utf8");
  fs.rmSync(out, { force: true });
  for (const s of ["## Grafo de módulos", "## Rotas", "## Flags de laboratório", "## Fronteiras críticas"]) assert.ok(md.includes(s), s);
  for (const k of ["assertTableWrite", "dispatchCampaignOp", "SHELL_ASSETS", "vox-keystore", "vox-vtt-v0", "app/route-parse.js"]) {
    assert.ok(md.includes(k), k);
  }
  assert.ok(md.length > 40000 && md.length <= 125000, `tamanho ${md.length}`);
});

test("mapa da árvore real: custo de CPU < 4 s (o relógio de parede mede a carga da máquina, não o gerador)", () => {
  // Isolado o mapa leva ~1 s; rodando junto de ~800 arquivos de teste o mesmo processo levou 8–24 s de parede sem gastar mais CPU.
  // Por isso o teto é de CPU (user+system deste processo), que não conta o tempo esperando vez no processador.
  const antes = process.cpuUsage();
  buildProjectMap({ sha: "x" });
  const gasto = process.cpuUsage(antes);
  const ms = (gasto.user + gasto.system) / 1000;
  assert.ok(ms < 4000, `CPU ${ms.toFixed(0)} ms para gerar o mapa (teto 4000 ms)`);
});

test("sem --out a saída vai para stdout", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "gen-project-map.mjs")], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^# Mapa do projeto/);
});
