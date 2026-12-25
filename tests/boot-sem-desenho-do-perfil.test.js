/**
 * @file PM-01: o desenho do Perfil, da carteira, das telas de compor (`render/profile*.js`) e da tela Rede (`render/network*.js`) sai do boot. O agregador
 * `render.js`, que está no boot, não o reexporta; cada tela sob demanda importa o seu. Continua no precache.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import * as render from "../client/js/render.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const DO_PERFIL = ["profile", "profile-header", "profile-tabs", "profile-wallet", "profile-settings", "profile-sovereignty", "profile-voxels", "profile-identity-meta"].map((n) => `js/render/${n}.js`);
const DE_COMPOR = ["profile-compose-topic", "profile-compose-wizards"].map((n) => `js/render/${n}.js`);
const DA_REDE = ["network", "network-form", "network-participation", "network-sections", "network-steward"].map((n) => `js/render/${n}.js`);
/** O comentário da Praça assina a resposta por `compose-shared.js`; a tela de responder não vem junto. */
const TELA_DE_RESPONDER = "js/app/compose-reply.js";

/** Todos os `.js` abaixo de `dir`. */
function arquivosJs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const alvo = path.join(dir, e.name);
    if (e.isDirectory()) return arquivosJs(alvo);
    return e.name.endsWith(".js") ? [alvo] : [];
  });
}

test("o boot não carrega o desenho do Perfil nem o das telas de compor; o balão de nota da Praça continua nele", () => {
  const boot = new Set(staticModules(client, ["js/app.js"]));
  assert.deepEqual([...DO_PERFIL, ...DE_COMPOR, ...DA_REDE, TELA_DE_RESPONDER].filter((m) => boot.has(m)), [], "desenho de tela sob demanda voltou ao boot");
  assert.ok(boot.has("js/render/profile-note-bubble.js"), "o balão de nota é da primeira tela");
});

test("cada tela traz o seu desenho por import estático: aberta, não espera mais nenhum arquivo", () => {
  const perfil = new Set(staticModules(client, ["js/app/screens-profile.js"]));
  const compor = new Set(staticModules(client, ["js/app/screens-compose.js"]));
  assert.deepEqual(DO_PERFIL.filter((m) => !perfil.has(m)), []);
  assert.deepEqual(DE_COMPOR.filter((m) => !compor.has(m)), []);
  const rede = new Set(staticModules(client, ["js/app/screens-network-view.js"]));
  assert.deepEqual(DA_REDE.filter((m) => !rede.has(m)), []);
  assert.deepEqual(DE_COMPOR.filter((m) => perfil.has(m)), [], "o Perfil não baixa as telas de compor");
  assert.deepEqual(DO_PERFIL.filter((m) => compor.has(m)), [], "compor não baixa o Perfil");
});

test("fora do boot, o desenho continua exigido no precache e presente nele (abre sem rede)", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  for (const mod of [...DO_PERFIL, ...DE_COMPOR, ...DA_REDE]) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("nenhum arquivo do app chama pelo agregador uma função que ele não exporta", () => {
  const faltando = [];
  for (const arquivo of arquivosJs(path.join(client, "js"))) {
    const fonte = fs.readFileSync(arquivo, "utf8");
    const nome = fonte.match(/import \* as (\w+) from "(?:\.\.?\/)+render\.js"/)?.[1];
    if (!nome) continue;
    for (const [, fn] of fonte.matchAll(new RegExp(`\\b${nome}\\.(\\w+)\\(`, "g"))) {
      if (typeof render[fn] !== "function") faltando.push(`${path.relative(client, arquivo)}: ${fn}`);
    }
  }
  assert.deepEqual(faltando, []);
});
