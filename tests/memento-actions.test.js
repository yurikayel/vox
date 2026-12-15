/**
 * @file Ações do post memento: compartilhar leva o link do perfil memento com a citação marcada e o texto com o autor;
 * guardar alterna o id `memento:<id>` na lista de guardados e o `aria-pressed` no próprio boot, sem rede; nenhum dos dois
 * navega.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES } from "../client/js/data/frases-dominio-publico.js";
import * as social from "../client/js/social.js";
import { handleMementoClick, mementoSaveId, __setShareForTests } from "../client/js/app/memento-actions.js";

const frase = FRASES.find((f) => f.autor === "Mary Wollstonecraft");

/** Botão falso dentro de um cartão falso. */
function botao(attr) {
  const attrs = { [attr]: "" };
  const icone = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const card = { dataset: { mementoId: frase.id } };
  const btn = {
    attrs,
    hasAttribute: (k) => k in attrs,
    getAttribute: (k) => attrs[k] ?? null,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    closest: (sel) => (sel === ".sv-memento" ? card : sel.includes(attr) ? btn : null),
    querySelector: () => icone,
  };
  return { btn, icone };
}

/** Clique falso que registra o `preventDefault`. */
const clique = (target) => ({ target, prevented: false, preventDefault() { this.prevented = true; } });

test("mementoSaveId usa o prefixo memento:", () => {
  assert.equal(mementoSaveId("abc"), "memento:abc");
});

test("compartilhar manda o link absoluto do perfil com a citação e o texto seguido do autor", async () => {
  const chamadas = [];
  const restaurar = __setShareForTests({ shareOrCopy: async (o) => chamadas.push(o), formatShareBaseUrl: () => "https://exemplo.test/app/" });
  const hashAntes = globalThis.location?.hash;
  try {
    const ev = clique(botao("data-memento-share").btn);
    assert.equal(handleMementoClick(ev), true);
    assert.ok(ev.prevented);
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].url, `https://exemplo.test/app/#/memento/mary-wollstonecraft?c=${frase.id}`);
    assert.equal(chamadas[0].text, `${frase.texto} — Mary Wollstonecraft`);
    assert.equal(globalThis.location?.hash, hashAntes, "não navega");
  } finally {
    restaurar();
  }
});

test("guardar funciona sem rede: o delegador do boot alterna o id memento: e o aria-pressed na hora, sem import()", async () => {
  const { dispatchMementoClick } = await import("../client/js/app/init-social-actions.js");
  const id = mementoSaveId(frase.id);
  if (social.isSaved(id)) social.toggleSave(id);
  const { btn, icone } = botao("data-memento-save");
  const ev = clique(btn);
  assert.equal(dispatchMementoClick(ev), true);
  assert.ok(ev.prevented, "não navega");
  assert.equal(social.isSaved(id), true, "guardado no mesmo clique, sem esperar módulo");
  assert.equal(btn.attrs["aria-pressed"], "true");
  assert.equal(icone.attrs.fill, "currentColor");
  dispatchMementoClick(clique(btn));
  assert.equal(social.isSaved(id), false);
  assert.equal(btn.attrs["aria-pressed"], "false");
  assert.equal(icone.attrs.fill, "none");
});

test("clique fora dos botões do memento, ou num cartão desconhecido, não é tratado", () => {
  assert.equal(handleMementoClick(clique({ closest: () => null })), false);
  const { btn } = botao("data-memento-share");
  btn.closest = (sel) => (sel === ".sv-memento" ? { dataset: { mementoId: "nao-existe" } } : btn);
  const ev = clique(btn);
  assert.equal(handleMementoClick(ev), false);
  assert.equal(ev.prevented, false);
});

test("o delegador de cliques trata os botões do memento antes do resto e deixa os outros cliques passarem", async () => {
  const { dispatchMementoClick } = await import("../client/js/app/init-social-actions.js");
  const fora = clique({ closest: () => null });
  assert.equal(dispatchMementoClick(fora), false);
  assert.equal(fora.prevented, false);
  const dentro = clique(botao("data-memento-share").btn);
  assert.equal(dispatchMementoClick(dentro), true);
  assert.ok(dentro.prevented, "o clique no botão não segue para o link do cartão");
});

test("compartilhar sem rede: se o módulo não carrega, copia o link do perfil com a citação e avisa", async () => {
  const { dispatchMementoClick } = await import("../client/js/app/init-social-actions.js");
  const { btn } = botao("data-memento-share");
  const card = btn.closest(".sv-memento");
  card.querySelector = (sel) => (sel === ".sv-memento-link" ? { getAttribute: () => "#/memento/mary-wollstonecraft" } : null);
  const copiados = [];
  const avisos = [];
  const original = Object.getOwnPropertyDescriptor(globalThis.navigator, "clipboard");
  Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { copiados.push(t); } } });
  try {
    const ev = clique(btn);
    const carregar = () => Promise.reject(new Error("sem rede"));
    assert.equal(dispatchMementoClick(ev, { carregar, avisar: (...a) => avisos.push(a) }), true);
    const { waitUntil } = await import("./helpers/wait-until.js");
    await waitUntil(() => avisos.length === 1);
    const { formatShareBaseUrl } = await import("../client/js/share.js");
    assert.deepEqual(copiados, [`${formatShareBaseUrl()}#/memento/mary-wollstonecraft?c=${frase.id}`]);
    assert.deepEqual(avisos, [["Link copiado."]]);
  } finally {
    if (original) Object.defineProperty(globalThis.navigator, "clipboard", original);
    else delete globalThis.navigator.clipboard;
  }
});
