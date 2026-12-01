/**
 * @file Preso de foco da folha "Espalhe esta pauta" (F71): com a fábrica injetada, Tab e Shift+Tab circulam dentro da
 * folha, o Esc segue com uma fonte só (o ouvinte do documento de `explode-events.js`) e o foco volta ao gatilho. Sobre o
 * DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const ui = await import("../client/js/explode-ui.js");
const events = await import("../client/js/explode-events.js");
const { createFocusTrap, focusableIn } = await import("../client/js/render/focus-trap.js");
events.attachExplodeHandlers();

const post = { id: "e1", title: "Título", body: "Corpo", authorId: "vx_a", communityId: "geral" };
const sheet = () => doc.getElementById(ui.EXPLODE_SHEET_ID);
// `?.`: na base (sem a fábrica) o teste reprova por assert, não por TypeError
ui.setExplodeSheetTrapFactory?.((root) => createFocusTrap(root, { doc }));
const key = (name, extra = {}) => doc.activeElement.dispatchEvent({ type: "keydown", key: name, ...extra });
const gatilho = (id) => {
  const el = mount(doc, `<button id="${id}" type="button">espalhar</button>`);
  el.focus();
  return el;
};

test("Tab no último foco da folha volta ao primeiro; Shift+Tab no primeiro vai ao último", () => {
  gatilho("abre-trap");
  ui.openExplodeSheet(post);
  const itens = focusableIn(sheet());
  assert.ok(itens.length >= 3, "a folha tem vários controles");
  assert.equal(itens.at(-1).tagName, "SUMMARY", "o último é o \"Mais redes e opções\" (details fechado), não um botão escondido");
  itens.at(-1).focus();
  key("Tab");
  assert.ok(doc.activeElement === itens[0], "Tab no último volta ao primeiro");
  key("Tab", { shiftKey: true });
  assert.ok(doc.activeElement === itens.at(-1), "Shift+Tab no primeiro vai ao último");
  ui.closeExplodeSheet();
});

test("Tab com o foco fora da folha entra nela", () => {
  const trigger = gatilho("abre-trap-2");
  ui.openExplodeSheet(post);
  trigger.focus();
  key("Tab");
  assert.ok(sheet().contains(doc.activeElement), "o foco entrou na folha");
  ui.closeExplodeSheet();
});

test("o preso sai ao fechar: o Tab deixa de circular e o foco volta ao gatilho", () => {
  const trigger = gatilho("abre-trap-3");
  const captura = () => doc.listeners.filter((l) => l.type === "keydown" && l.capture).length;
  const antes = captura();
  ui.openExplodeSheet(post);
  assert.equal(captura(), antes + 1, "aberta, há um ouvinte de captura do preso");
  key("Escape");
  assert.equal(captura(), antes, "fechada, o ouvinte do preso saiu");
  assert.ok(!sheet().classList.contains("is-open"), "o Esc (ouvinte do documento) fecha");
  assert.equal(doc.activeElement?.id, trigger.id, "o foco volta ao gatilho");
  const outro = mount(doc, '<button id="outro-trap" type="button">outro</button>');
  outro.focus();
  const ev = doc.activeElement.dispatchEvent({ type: "keydown", key: "Tab" });
  assert.equal(ev.defaultPrevented, false, "fechada, o Tab não é capturado");
  assert.equal(doc.activeElement?.id, outro.id);
});

test("aberta duas vezes pelo mesmo clique, ainda há um preso só e o foco volta ao 1º gatilho", () => {
  const trigger = gatilho("abre-trap-4");
  const captura = () => doc.listeners.filter((l) => l.type === "keydown" && l.capture).length;
  const antes = captura();
  ui.openExplodeSheet(post);
  ui.openExplodeSheet(post);
  assert.equal(captura(), antes + 1, "um ouvinte de captura só, mesmo aberta duas vezes");
  const itens = focusableIn(sheet());
  itens.at(-1).focus();
  key("Tab");
  assert.ok(doc.activeElement === itens[0]);
  key("Escape");
  assert.equal(doc.activeElement?.id, trigger.id);
});

test("o carregador sob demanda liga o preso à folha (a fábrica é injetada porque a camada base não importa a de renderização)", async () => {
  const { readFileSync } = await import("node:fs");
  const carregador = readFileSync(new URL("../client/js/app/lazy-module.js", import.meta.url), "utf8");
  assert.match(carregador, /import \{ createFocusTrap \} from "\.\.\/render\/focus-trap\.js";/);
  assert.match(carregador, /setExplodeSheetTrapFactory\(\(root\) => createFocusTrap\(root, \{ doc: document \}\)\);/);
});
