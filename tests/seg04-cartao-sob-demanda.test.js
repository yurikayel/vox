/**
 * @file SEG-04 — as palavras da frase de recuperação só existem uma vez no DOM (a lista visível). O cartão de
 * impressão com as palavras repetidas nasce no clique em "Imprimir cartão" e some no `afterprint`, ou, se o
 * navegador não disparar o evento, no temporizador de reserva.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { openPhraseWords } from "./helpers/phrase-screen-dom.mjs";
import { renderPhraseWordsHtml } from "../client/js/render/recovery-phrase.js";
import { PRINT_ROOT_ID } from "../client/js/app/phrase-print.js";

unrefLongTimers();
globalThis.fetch = async () => {
  throw new TypeError("sem rede no teste");
};
const identity = await import("../client/js/identity/index.js");

/** Texto de um elemento falso e de toda a sua descendência. */
function treeText(el) {
  return [el.textContent || "", ...(el.children || []).map(treeText)].join(" ");
}

/** Faz o `body` falso lembrar de quem é filho e deixa `remove()` tirar o filho de verdade. */
function realisticBody(doc) {
  const body = doc.body;
  body.children = [];
  body.appendChild = (child) => {
    child.parentNode = body;
    body.children.push(child);
    return child;
  };
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const el = create(tag);
    const remove = el.remove;
    el.remove = function realRemove() {
      remove.call(this);
      this.parentNode?.children?.splice(this.parentNode.children.indexOf(this), 1);
    };
    return el;
  };
  doc.getElementById = ((orig) => (id) => body.children.find((c) => c.id === id) || orig(id))(doc.getElementById);
  return body;
}

/** Janela de impressão falsa: `print()` conta, e os eventos de limpeza ficam à mão do teste. */
function installPrintEnv() {
  const saved = { print: globalThis.print, add: globalThis.addEventListener, set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const env = { printed: 0, listeners: {}, timers: [] };
  globalThis.print = () => { env.printed += 1; };
  globalThis.addEventListener = (type, fn) => (env.listeners[type] ||= []).push(fn);
  globalThis.setTimeout = (fn, ms) => env.timers.push({ fn, ms, live: true });
  globalThis.clearTimeout = (id) => { if (env.timers[id - 1]) env.timers[id - 1].live = false; };
  env.fire = (type) => (env.listeners[type] || []).forEach((fn) => fn());
  env.restore = () => {
    globalThis.print = saved.print;
    globalThis.setTimeout = saved.set;
    globalThis.clearTimeout = saved.clear;
    if (saved.add) globalThis.addEventListener = saved.add;
    else delete globalThis.addEventListener;
  };
  return env;
}

const wordItems = (html) => [...html.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);

test("SEG-04: o HTML da tela das palavras traz a lista uma vez só, sem cartão escondido", () => {
  const words = Array.from({ length: 12 }, (_, i) => `palavra${i}`);
  const html = renderPhraseWordsHtml({ words, kind: "semente" });
  assert.deepEqual(wordItems(html), words, "cada palavra aparece uma vez");
  assert.equal((html.match(/class="phrase-words"/g) || []).length, 1);
  assert.doesNotMatch(html, /phrase-print-card/);
  assert.doesNotMatch(html, /aria-hidden/);
});

test("SEG-04: antes do clique só a lista visível tem as palavras; depois do afterprint o cartão some", async () => {
  localStorage.clear();
  await identity.ensureLocalAccount();
  const ui = await openPhraseWords();
  const body = realisticBody(ui.doc);
  const { words } = await identity.getAccountPhrase();
  const env = installPrintEnv();
  try {
    assert.deepEqual(wordItems(ui.screen.innerHTML), words, "a lista visível tem as palavras");
    assert.equal(body.children.length, 0, "nada no body além da tela");
    assert.equal(ui.doc.getElementById("phrase-print-card"), null);
    assert.equal(ui.doc.getElementById(PRINT_ROOT_ID), null);
    assert.equal(env.printed, 0);

    await ui.ids["btn-phrase-print"].fire("click");
    assert.equal(env.printed, 1, "window.print() no clique");
    const card = ui.doc.getElementById(PRINT_ROOT_ID);
    assert.ok(card, "o cartão nasce no clique");
    for (const w of words) assert.ok(treeText(card).includes(w), `cartão tem ${w}`);

    env.fire("afterprint");
    assert.equal(ui.doc.getElementById(PRINT_ROOT_ID), null, "o cartão some no afterprint");
    assert.equal(body.children.length, 0);
    assert.deepEqual(wordItems(ui.screen.innerHTML), words, "a lista visível continua");
  } finally {
    env.restore();
  }
});

test("SEG-04: sem afterprint, o temporizador de reserva tira o cartão", async () => {
  localStorage.clear();
  await identity.ensureLocalAccount();
  const ui = await openPhraseWords();
  realisticBody(ui.doc);
  const env = installPrintEnv();
  try {
    await ui.ids["btn-phrase-print"].fire("click");
    assert.ok(ui.doc.getElementById(PRINT_ROOT_ID), "cartão no ar");
    const reserve = env.timers.find((t) => t.live);
    assert.ok(reserve, "há um temporizador de reserva");
    assert.ok(reserve.ms >= 30_000 && reserve.ms <= 600_000, `tempo razoável (${reserve.ms} ms)`);
    reserve.fn();
    assert.equal(ui.doc.getElementById(PRINT_ROOT_ID), null, "o cartão some pelo temporizador");
  } finally {
    env.restore();
  }
});

test("SEG-04: imprimir de novo não empilha cartões; seguir para a conferência tira o cartão", async () => {
  localStorage.clear();
  await identity.ensureLocalAccount();
  const ui = await openPhraseWords();
  const body = realisticBody(ui.doc);
  const env = installPrintEnv();
  try {
    await ui.ids["btn-phrase-print"].fire("click");
    await ui.ids["btn-phrase-print"].fire("click");
    assert.equal(body.children.filter((c) => c.id === PRINT_ROOT_ID).length, 1);
    await ui.ids["btn-phrase-written"].fire("click");
    assert.equal(body.children.length, 0, "a conferência não deixa cartão no body");
  } finally {
    env.restore();
  }
});
