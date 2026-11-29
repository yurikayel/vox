/**
 * @file Esc na folha "Espalhe esta pauta" (explode-ui.js): a tecla fecha a folha, solta o post ativo e devolve o foco
 * ao botão que a abriu; depois de fechada, o Esc não mexe mais no foco. Sobre o DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const ui = await import("../client/js/explode-ui.js");

const pressEscape = (alvo = doc.activeElement) => alvo.dispatchEvent({ type: "keydown", key: "Escape", target: alvo });
const post = { id: "e1", title: "Título", body: "Corpo", authorId: "vx_a", communityId: "geral" };

test("Esc fecha a folha, solta o post e devolve o foco ao gatilho", () => {
  const trigger = mount(doc, '<button id="abre-explode" type="button">espalhar</button>');
  trigger.focus();
  ui.openExplodeSheet(post);
  const sheet = doc.getElementById(ui.EXPLODE_SHEET_ID);
  assert.ok(sheet.classList.contains("is-open"), "a folha abriu");
  assert.notEqual(doc.activeElement?.id, trigger.id, "o foco entrou na folha");
  pressEscape();
  assert.ok(!sheet.classList.contains("is-open"), "o Esc fecha a folha");
  assert.equal(sheet.hidden, true);
  assert.equal(ui.getActiveExplodePost(), null, "o post ativo é solto");
  assert.equal(doc.activeElement?.id, trigger.id, "o foco volta ao gatilho");
});

test("depois de fechada, o Esc dentro da folha não mexe no foco", () => {
  const trigger = mount(doc, '<button id="abre-explode-2" type="button">espalhar</button>');
  trigger.focus();
  ui.openExplodeSheet(post);
  ui.closeExplodeSheet();
  const outro = mount(doc, '<button id="outro-foco" type="button">outro</button>');
  outro.focus();
  pressEscape();
  assert.equal(doc.activeElement?.id, outro.id);
});

test("outra tecla não fecha a folha", () => {
  ui.openExplodeSheet(post);
  doc.activeElement.dispatchEvent({ type: "keydown", key: "Enter" });
  assert.ok(doc.getElementById(ui.EXPLODE_SHEET_ID).classList.contains("is-open"));
  ui.closeExplodeSheet();
});
