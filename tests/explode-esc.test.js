/**
 * @file Foco da folha "Espalhe esta pauta" (explode-ui.js): o Esc (tratado pelo ouvinte do documento de
 * `explode-events.js`) fecha a folha e o foco volta ao botão que a abriu, mesmo quando o mesmo clique abre a folha duas
 * vezes (os ouvintes de `explode-events` e de `context`). Sobre o DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const ui = await import("../client/js/explode-ui.js");
const events = await import("../client/js/explode-events.js");
events.attachExplodeHandlers();

const pressEscape = () => doc.activeElement.dispatchEvent({ type: "keydown", key: "Escape", target: doc.activeElement });
const post = { id: "e1", title: "Título", body: "Corpo", authorId: "vx_a", communityId: "geral" };
const sheet = () => doc.getElementById(ui.EXPLODE_SHEET_ID);
const gatilho = (id) => {
  const el = mount(doc, `<button id="${id}" type="button">espalhar</button>`);
  el.focus();
  return el;
};

test("Esc fecha a folha, solta o post e devolve o foco ao gatilho", () => {
  const trigger = gatilho("abre-explode");
  ui.openExplodeSheet(post);
  assert.ok(sheet().classList.contains("is-open"), "a folha abriu");
  assert.notEqual(doc.activeElement?.id, trigger.id, "o foco entrou na folha");
  pressEscape();
  assert.ok(!sheet().classList.contains("is-open"), "o Esc fecha a folha");
  assert.equal(sheet().hidden, true);
  assert.equal(ui.getActiveExplodePost(), null, "o post ativo é solto");
  assert.equal(doc.activeElement?.id, trigger.id, "o foco volta ao gatilho");
});

test("o mesmo clique abre a folha duas vezes: o foco ainda volta ao gatilho, não ao body", () => {
  const trigger = gatilho("abre-explode-2");
  ui.openExplodeSheet(post);
  // no navegador, reescrever o innerHTML tira o foco de quem estava dentro da folha; o DOM de mentira não faz isso
  const proto = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sheet()), "innerHTML") ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(sheet())), "innerHTML");
  Object.defineProperty(sheet(), "innerHTML", {
    configurable: true,
    get: () => proto.get.call(sheet()),
    set(v) {
      if (sheet().contains(doc.activeElement)) doc.activeElement = doc.body;
      proto.set.call(sheet(), v);
    },
  });
  ui.openExplodeSheet(post); // 2ª abertura: já aberta, o innerHTML reescrito tira o foco para o body
  pressEscape();
  assert.ok(!sheet().classList.contains("is-open"));
  assert.equal(doc.activeElement?.id, trigger.id, "o foco volta ao gatilho da 1ª abertura");
});

test("o gatilho de uma abertura não vaza para a seguinte (aberta sem foco em botão)", () => {
  const antigo = gatilho("abre-explode-3");
  ui.openExplodeSheet(post);
  ui.closeExplodeSheet();
  assert.equal(doc.activeElement?.id, antigo.id);
  doc.activeElement = doc.body; // aberta por um fluxo sem botão focado (publicar e ecoar)
  const outro = mount(doc, '<button id="outro-foco" type="button">outro</button>');
  ui.openExplodeSheet(post);
  outro.focus();
  ui.closeExplodeSheet();
  assert.equal(doc.activeElement?.id, outro.id, "sem gatilho guardado, o fechar não puxa o foco de volta ao antigo");
});

test("depois de fechada, o Esc não mexe no foco", () => {
  gatilho("abre-explode-4");
  ui.openExplodeSheet(post);
  ui.closeExplodeSheet();
  const outro = mount(doc, '<button id="outro-foco-2" type="button">outro</button>');
  outro.focus();
  pressEscape();
  assert.equal(doc.activeElement?.id, outro.id);
});

test("outra tecla não fecha a folha", () => {
  gatilho("abre-explode-5");
  ui.openExplodeSheet(post);
  doc.activeElement.dispatchEvent({ type: "keydown", key: "Enter" });
  assert.ok(sheet().classList.contains("is-open"));
  ui.closeExplodeSheet();
});
