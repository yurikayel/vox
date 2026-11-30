/**
 * @file Preso de foco com `<details>` (F75): o `<summary>` é o alvo do Tab, e o conteúdo de um `details` fechado fica de
 * fora da conta. Sem isso, num diálogo que acaba num `details` fechado o último "focável" é um botão escondido e o Tab
 * no `summary` sai do diálogo. Sobre o DOM de mentira, que entende `summary`, `details` e `:not([open])`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const { createFocusTrap, focusableIn } = await import("../client/js/render/focus-trap.js");

const ids = (root) => focusableIn(root).map((el) => el.id);
const folha = (html) => mount(doc, `<div id="folha-${++seq}">${html}</div>`);
let seq = 0;
const COM_DETAILS = `<button id="a" type="button">A</button>
  <details id="det"><summary id="s">Mais redes e opções</summary><button id="d1" type="button">x</button><a id="d2" href="#">y</a></details>`;

test("details fechado: só o summary entra na conta; o conteúdo escondido fica de fora", () => {
  assert.deepEqual(ids(folha(COM_DETAILS)), ["a", "s"]);
});

test("details aberto: o summary e o conteúdo entram, na ordem", () => {
  const root = folha(COM_DETAILS);
  root.querySelector("details").setAttribute("open", "");
  assert.deepEqual(ids(root), ["a", "s", "d1", "d2"]);
});

test("details aninhado: um aberto dentro de um fechado continua de fora", () => {
  const root = folha(`<details><summary id="fora">Fora</summary><details open><summary id="dentro">Dentro</summary><button id="b" type="button">b</button></details></details>`);
  assert.deepEqual(ids(root), ["fora"]);
});

test("summary solto, fora de um details, não é controle", () => {
  assert.deepEqual(ids(folha('<button id="a" type="button">A</button><summary id="solto">x</summary>')), ["a"]);
});

test("o Tab no summary do details fechado, no fim do diálogo, volta ao primeiro controle em vez de sair", () => {
  const root = folha(COM_DETAILS);
  const trap = createFocusTrap(root, { doc });
  trap.activate();
  doc.getElementById("s").focus();
  const ev = doc.getElementById("s").dispatchEvent({ type: "keydown", key: "Tab" });
  assert.equal(ev.defaultPrevented, true, "o Tab é capturado no último controle");
  assert.equal(doc.activeElement?.id, "a");
  const ev2 = doc.getElementById("a").dispatchEvent({ type: "keydown", key: "Tab", shiftKey: true });
  assert.equal(ev2.defaultPrevented, true, "Shift+Tab no primeiro vai ao último");
  assert.equal(doc.activeElement?.id, "s", "o último é o summary, não um botão escondido");
  trap.deactivate();
});
