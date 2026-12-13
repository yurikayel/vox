/**
 * @file Primeira vez, passo final: depois de conferir a frase, a tela "Pronto" diz o que fazer em seguida (chamar alguém
 * do círculo, ver comunidades) em vez de só devolver a pessoa ao feed. O botão de convite usa o convite que já existe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPhraseDoneHtml } from "../client/js/render/recovery-phrase.js";
import { INVITE_BUTTON_ID, bindPhraseNextStep } from "../client/js/app/phrase-next-step.js";

/** Documento mínimo: devolve o botão pedido e guarda o ouvinte de clique. */
function fakeDoc() {
  const button = { id: INVITE_BUTTON_ID, disabled: false, handlers: [], addEventListener(type, fn) { this.handlers.push([type, fn]); } };
  return { button, getElementById: (id) => (id === INVITE_BUTTON_ID ? button : null) };
}

const click = (button) => Promise.all(button.handlers.filter(([t]) => t === "click").map(([, fn]) => fn()));

test("tela Pronto: mostra o próximo passo, o convite e o caminho das comunidades", () => {
  const html = renderPhraseDoneHtml();
  assert.match(html, /Pronto: esta conta tem saída/);
  assert.match(html, /Próximo passo/);
  assert.match(html, new RegExp(`id="${INVITE_BUTTON_ID}"`));
  assert.match(html, /Copiar link de convite/);
  assert.match(html, /href="#\/communities"/);
});

test("tela Pronto: continua com a saída 'Já tenho conta' e o retorno à Ágora", () => {
  const html = renderPhraseDoneHtml();
  assert.match(html, /Já tenho conta/);
  assert.match(html, /href="#\/"[^>]*>Voltar para a Ágora</);
});

test("botão de convite: compartilha o convite da conta ativa, com o nome", async () => {
  const doc = fakeDoc();
  const calls = [];
  const bound = bindPhraseNextStep({
    doc,
    getUser: async () => "vx_abc",
    getName: () => "Ana",
    shareConnect: async (opts) => (calls.push(opts), true),
    notify: () => assert.fail("não devia avisar erro"),
  });
  assert.equal(bound, true);
  await click(doc.button);
  assert.deepEqual(calls, [{ routeId: "vx_abc", displayName: "Ana", invite: true }]);
  assert.equal(doc.button.disabled, false, "o botão volta a ficar ativo");
});

test("botão de convite: sem conta ativa não compartilha e avisa com texto simples", async () => {
  const doc = fakeDoc();
  const notes = [];
  bindPhraseNextStep({
    doc,
    getUser: async () => "",
    getName: () => "",
    shareConnect: async () => assert.fail("não devia compartilhar sem conta"),
    notify: (msg, kind) => notes.push([msg, kind]),
  });
  await click(doc.button);
  assert.equal(notes.length, 1);
  assert.equal(notes[0][1], "error");
  assert.match(notes[0][0], /Perfil/);
});

test("botão de convite: falha ao montar o convite não quebra a tela", async () => {
  const doc = fakeDoc();
  const notes = [];
  bindPhraseNextStep({
    doc,
    getUser: async () => "vx_abc",
    getName: () => "",
    shareConnect: async () => { throw new Error("sem rede"); },
    notify: (msg, kind) => notes.push([msg, kind]),
  });
  await click(doc.button);
  assert.equal(notes.length, 1);
  assert.equal(doc.button.disabled, false);
});

test("sem o botão na tela, não liga nada", () => {
  const bound = bindPhraseNextStep({ doc: { getElementById: () => null }, getUser: async () => "x", getName: () => "", shareConnect: async () => true, notify: () => {} });
  assert.equal(bound, false);
});
