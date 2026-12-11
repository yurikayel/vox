/**
 * @file SEG-03 — "Já guardei" só vale como saída da conta depois de conferir as palavras sorteadas.
 * Roda a tela `#/frase` de verdade (cripto e armazenamento reais, DOM falso) e olha o registro de saídas:
 * erro, palavra em branco, novo sorteio depois do erro, recarga no meio e abandono nunca marcam `frase`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { askedPositions, openPhraseWords as openWords, submitConfirm } from "./helpers/phrase-screen-dom.mjs";
import { renderPhraseWordsHtml } from "../client/js/render/recovery-phrase.js";

unrefLongTimers();
globalThis.fetch = async () => {
  throw new TypeError("sem rede no teste");
};

const identity = await import("../client/js/identity/index.js");
const { getAccountExits } = await import("../client/js/identity/account-exit.js");

async function freshAccount() {
  localStorage.clear();
  return identity.ensureLocalAccount();
}

const exits = (routeId) => getAccountExits(routeId);

/** Valor constante de `Math.random` cujo sorteio de `total` palavras não repete nenhuma das posições `taken`. */
function constantDisjointFrom(taken, total) {
  for (let c = 0; c < 1; c += 0.01) {
    if (identity.pickConfirmPositions(total, () => c).every((p) => !taken.includes(p))) return () => c;
  }
  throw new Error("nenhuma constante deu sorteio disjunto");
}

test("SEG-03: o botão da tela das palavras diz \"Já guardei\", com o mesmo id", () => {
  const html = renderPhraseWordsHtml({ words: Array.from({ length: 12 }, (_, i) => `p${i}`), kind: "semente" });
  assert.match(html, /id="btn-phrase-written">Já guardei</);
  assert.doesNotMatch(html, /Já anotei/);
});

test("SEG-03: palavra errada não marca a saída; a certa marca só 'frase'", async () => {
  const acc = await freshAccount();
  const ui = await openWords();
  const { words } = await identity.getAccountPhrase();
  await ui.ids["btn-phrase-written"].fire("click");
  await submitConfirm(ui, () => "errada");
  assert.match(ui.error.textContent, /não confere/);
  assert.deepEqual(exits(acc.routeId), {}, "erro não marca nada");
  await submitConfirm(ui, (p) => words[p]);
  assert.deepEqual(Object.keys(exits(acc.routeId)), ["frase"]);
});

test("SEG-03: palavra em branco ou só duas de três não marcam", async () => {
  const acc = await freshAccount();
  const ui = await openWords();
  const { words } = await identity.getAccountPhrase();
  await ui.ids["btn-phrase-written"].fire("click");
  const pos = askedPositions(ui.screen);
  await submitConfirm(ui, (p) => (p === pos[2] ? "   " : words[p]));
  assert.deepEqual(exits(acc.routeId), {}, "uma em branco");
  await submitConfirm(ui, (p) => (p === pos[0] ? "" : words[p]));
  assert.deepEqual(exits(acc.routeId), {}, "outra em branco");
});

test("SEG-03: novo sorteio depois do erro não marca nem aceita as respostas do sorteio anterior", async () => {
  const acc = await freshAccount();
  const ui = await openWords();
  const { words } = await identity.getAccountPhrase();
  const realRandom = Math.random;
  try {
    Math.random = () => 0.999; // sorteio fixo: posições 0, 1, 2
    await ui.ids["btn-phrase-written"].fire("click");
    const first = askedPositions(ui.screen);
    await submitConfirm(ui, () => "errada");
    assert.deepEqual(exits(acc.routeId), {});
    Math.random = constantDisjointFrom(first, words.length); // outro sorteio fixo, sem posição em comum
    await ui.ids["btn-phrase-back"].fire("click");
    await ui.ids["btn-phrase-written"].fire("click");
    const second = askedPositions(ui.screen);
    assert.equal(second.length, first.length);
    assert.ok(second.every((p) => !first.includes(p)), `sorteios disjuntos: ${first} × ${second}`);
    await submitConfirm(ui, () => "errada");
    assert.deepEqual(exits(acc.routeId), {}, "erro no novo sorteio");
    const stale = [...first];
    await submitConfirm(ui, () => words[stale.shift()]);
    assert.deepEqual(exits(acc.routeId), {}, "palavras do sorteio velho nas posições do novo");
    await submitConfirm(ui, (p) => words[p]);
    assert.ok(exits(acc.routeId).frase > 0, "o acerto do sorteio atual marca");
  } finally {
    Math.random = realRandom;
  }
});

test("SEG-03: recarga no meio da conferência volta ao começo e não marca", async () => {
  const acc = await freshAccount();
  const ui = await openWords();
  await ui.ids["btn-phrase-written"].fire("click");
  assert.ok(askedPositions(ui.screen).length >= 3);
  // recarregar = módulo novo, DOM novo, mesmo armazenamento do navegador
  const reloaded = await openWords({ freshModule: true });
  assert.deepEqual(exits(acc.routeId), {}, "recarga não marca");
  assert.equal(askedPositions(reloaded.screen).length, 0, "a conferência não sobrevive à recarga");
});

test("SEG-03: abandonar nas palavras, na conferência ou trocando de rota não marca", async () => {
  const acc = await freshAccount();
  const listeners = {};
  const hadAdd = Object.hasOwn(globalThis, "addEventListener");
  globalThis.addEventListener = (type, fn) => (listeners[type] ||= []).push(fn);
  try {
    const ui = await openWords();
    assert.deepEqual(exits(acc.routeId), {}, "só ver as palavras não marca");
    await ui.ids["btn-phrase-written"].fire("click");
    assert.deepEqual(exits(acc.routeId), {}, "clicar em \"Já guardei\" sozinho não marca");
    await ui.ids["btn-phrase-back"].fire("click");
    await ui.ids["btn-phrase-written"].fire("click");
    assert.equal(askedPositions(ui.screen).length, 3);
    await ui.ids["form-phrase-confirm"].fire("submit"); // enviar sem preencher nada
    assert.deepEqual(exits(acc.routeId), {}, "enviar vazio não marca");
    (listeners.hashchange || []).forEach((fn) => fn()); // a pessoa sai da rota sem conferir
    assert.deepEqual(exits(acc.routeId), {}, "sair da rota não marca");
  } finally {
    if (!hadAdd) delete globalThis.addEventListener;
  }
});
