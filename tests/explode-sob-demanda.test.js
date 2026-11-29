/**
 * @file PM-01, passo 2: a folha "Espalhe esta pauta" sai do boot. `app.js` não importa mais `explode-dispatch.js` de forma
 * estática; o primeiro clique num gatilho carrega os módulos, liga a fábrica do preso de foco e os ouvintes, e repete o
 * clique. Os módulos seguem no `SHELL_ASSETS` (a folha abre offline depois da instalação).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { measureStaticGraph } from "../scripts/shell-graph.mjs";
import { waitUntil, drainMicrotasks } from "./helpers/wait-until.js";
import { DEFAULT_BUDGETS } from "../scripts/shell-budget-check.mjs";

const CLIENT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const EXPLODE = ["explode-dispatch.js", "explode-events.js", "explode-ui.js", "explode-crosspost.js", "explode-intent.js"].map((f) => `js/${f}`);

const doc = installFakeDom();
// o DOM de mentira despacha objetos simples; o navegador cria um MouseEvent de verdade
globalThis.MouseEvent = class { constructor(type, init = {}) { Object.assign(this, { type }, init); } };
const lazy = await import("../client/js/app/lazy-module.js");
const ui = await import("../client/js/explode-ui.js");

const gatilho = () => mount(doc, '<button class="btn-explode-post" data-id="p1" data-title="Título" data-body="Corpo" data-author="vx_a" data-comm="geral">espalhar</button>');
const sheet = () => doc.getElementById(ui.EXPLODE_SHEET_ID);

test("o grafo estático de app.js não tem mais nenhum módulo da folha de disparo, e o teto de módulos desceu com ele", () => {
  const grafo = measureStaticGraph(CLIENT);
  for (const m of EXPLODE) assert.ok(!grafo.modules.includes(m), `${m} ainda está no boot`);
  assert.equal(DEFAULT_BUDGETS.maxGraphModules, grafo.moduleCount, "o teto de módulos é o medido");
});

test("os módulos da folha seguem no SHELL_ASSETS (abre offline) e o app.js não os importa estaticamente", () => {
  const sw = fs.readFileSync(path.join(CLIENT, "sw.js"), "utf8");
  for (const m of EXPLODE) assert.ok(sw.includes(`"./${m}"`), `${m} saiu do SHELL_ASSETS`);
  const app = fs.readFileSync(path.join(CLIENT, "js", "app.js"), "utf8");
  assert.doesNotMatch(app, /from\s+["']\.\/explode-/, "app.js importa módulo explode-* de forma estática");
  assert.match(app, /attachExplodeLazyTrigger\(/);
  for (const f of ["app/context.js", "app/compose-topic.js", "app/inline-composer-publish.js"]) {
    const src = fs.readFileSync(path.join(CLIENT, "js", f), "utf8");
    assert.doesNotMatch(src, /import\(["']\.\.\/explode-dispatch\.js["']\)/, `${f} importa a folha por fora do carregador (sem a fábrica do preso nem os ouvintes)`);
    assert.match(src, /explodeDispatch\.load\(\)/, `${f} abre a folha pelo carregador`);
  }
});

test("clique que falha ao carregar avisa e a tentativa seguinte carrega e abre a folha, uma vez só", async () => {
  const avisos = [];
  let tentativas = 0;
  const restaura = lazy.explodeDispatch.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("sem rede");
    return {};
  });
  try {
    lazy.attachExplodeLazyTrigger(doc, (t) => avisos.push(t));
    const botao = gatilho();
    botao.dispatchEvent({ type: "click", target: botao });
    await waitUntil(() => avisos.length === 1);
    assert.equal(avisos.length, 1, "o aviso de falha aparece");
    assert.match(avisos[0], /precisa de conexão/);
    botao.dispatchEvent({ type: "click", target: botao });
    await waitUntil(() => tentativas === 2);
    assert.equal(tentativas, 2, "a falha não ficou guardada: a 2ª tentativa importa de novo");
    botao.dispatchEvent({ type: "click", target: botao });
    await drainMicrotasks();
    assert.equal(tentativas, 2, "depois de carregado, o clique não passa mais pelo carregador");
  } finally {
    restaura();
  }
});

test("o primeiro clique carrega de verdade, abre a folha com o post certo, liga o preso e o Esc fecha", async () => {
  const d = installFakeDom(); // documento novo: o ouvinte do teste anterior já está "pronto"
  lazy.attachExplodeLazyTrigger(d);
  const botao = mount(d, '<button id="abre-folha" class="btn-explode-post" data-id="p1" data-title="Título" data-body="Corpo" data-author="vx_a" data-comm="geral">espalhar</button>');
  const sheetD = () => d.getElementById(ui.EXPLODE_SHEET_ID);
  assert.equal(sheetD(), null, "a folha não existe antes do primeiro clique");
  const antes = d.listeners.filter((l) => l.type === "click").length;
  botao.focus();
  botao.dispatchEvent({ type: "click", target: botao });
  await waitUntil(() => sheetD()?.classList.contains("is-open"));
  assert.ok(sheetD()?.classList.contains("is-open"), "a folha abriu depois do carregamento");
  assert.equal(ui.getActiveExplodePost().id, "p1");
  assert.ok(d.listeners.filter((l) => l.type === "click").length > antes, "os ouvintes da folha foram ligados");
  assert.ok(d.listeners.some((l) => l.type === "keydown" && l.capture), "o preso de foco está ativo (a fábrica foi ligada pelo carregador)");
  d.activeElement.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.ok(!sheetD().classList.contains("is-open"), "o Esc fecha a folha");
  assert.equal(d.activeElement?.id, botao.id, "o foco volta ao gatilho");
});
