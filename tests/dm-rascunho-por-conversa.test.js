/**
 * @file O rascunho da DM (resposta citada, cartão de contexto e foto) é por conversa. A mensagem enviada em B nunca leva o
 * anexo de A, nem com o envio de A pendente nem com a foto de A anexada e não enviada; cada tela mostra só o rascunho da
 * sua conversa; o fim do envio de A não apaga o rascunho de B e só tira do de A o que foi enviado; a mensagem de A leva o
 * rascunho que A tinha ao começar; e cancelar a resposta ou o cartão limpa o rascunho, e a mensagem seguinte sai sem eles.
 * A trava de envio por conversa tem o arquivo próprio `dm-trava-por-conversa.test.js`. Sem rede: relay em memória com a
 * entrega para A segura até `soltar()`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { settle } from "./helpers/cov-t1-dm-env.mjs";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import { showDmThread } from "../client/js/app/screens-dm.js";
import { bindDmThreadDraftAndCardActions } from "../client/js/app/screens-dm-draft.js";
import {
  ate, campo, digitaEEnvia, dom, duasConversas, enviaAEsperaPendente, getDraft, installPaineis, mensagensDe, oQueSaiu,
  registraAmbienteDm, seguraEntregaPara, setDraft, vazio,
} from "./helpers/dm-conversas-env.mjs";

registraAmbienteDm();

const anexosDeA = () => ({ replyTo: { id: "ma", author: "a", snippet: "pergunta de A" }, contextCard: { title: "Cartão de A" }, mediaDataUrl: "data:image/png;base64,QUE=" });

const semAnexo = (m, quem) => {
  assert.ok(!m.replyTo, `${quem}: sem resposta citada`);
  assert.ok(!m.contextCard, `${quem}: sem cartão de contexto`);
  assert.ok(!m.mediaDataUrl, `${quem}: sem foto`);
};

test("d) o rascunho de B (texto, resposta, cartão e foto) sobrevive ao fim do envio de A", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  campo().value = "rascunho de B";
  const resposta = { id: "m1", author: "b", snippet: "oi" };
  const cartao = { title: "Cartão de B" };
  setDraft(b, { replyTo: resposta, contextCard: cartao, mediaDataUrl: "data:image/png;base64,QkI=" });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(campo().value, "rascunho de B", "o texto de B fica");
  assert.equal(getDraft(b).replyTo, resposta, "a resposta de B fica");
  assert.equal(getDraft(b).contextCard, cartao, "o cartão de B fica");
  assert.equal(getDraft(b).mediaDataUrl, "data:image/png;base64,QkI=", "a foto de B fica");
});

test("e) a mensagem de A leva o rascunho que A tinha ao começar, não o que a pessoa montou em B depois", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const ctl = seguraEntregaPara(a);
  const respostaA = { id: "ma", author: "a", snippet: "pergunta de A" };
  setDraft(a, { replyTo: respostaA });
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  const respostaB = { id: "mb", author: "b", snippet: "pergunta de B" };
  setDraft(b, { replyTo: respostaB });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  const salva = (await cacheNode.getDmMessages(a)).at(-1);
  assert.deepEqual(salva.replyTo, respostaA, "a resposta gravada em A é a de A");
  await ate(() => relay.pushed.some((p) => p.to === a));
  const noFio = dmMsg.parseDmPayload(await cryptoDm.open(relay.pushed.find((p) => p.to === a).env));
  assert.deepEqual(noFio.replyTo, respostaA, "a resposta que vai cifrada para A também é a de A");
  assert.equal(getDraft(b).replyTo, respostaB, "e a de B não foi apagada");
});

test("f) o rascunho de A sai quando o envio de A termina com A ainda na tela", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  setDraft(a, { replyTo: { id: "ma", author: "a", snippet: "x" }, contextCard: { title: "Cartão de A" }, mediaDataUrl: "data:image/png;base64,QUE=" });
  await enviaAEsperaPendente(a, ctl);
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await ate(() => vazio(getDraft(a)));
  assert.equal(getDraft(a).replyTo, null, "a resposta enviada sai do rascunho");
  assert.equal(getDraft(a).contextCard, null, "o cartão enviado sai do rascunho");
  assert.equal(getDraft(a).mediaDataUrl, "", "a foto enviada sai do rascunho");
});

test("k) com A pendente e com rascunho de A, abrir B e enviar: a mensagem de B não leva a resposta, o cartão nem a foto de A", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const ctl = seguraEntregaPara(a);
  setDraft(a, anexosDeA());
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  assert.equal(noFio.text, "para B");
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  assert.ok(vazio(getDraft(b)), "B nunca teve rascunho");
});

test("l) foto, resposta e cartão anexados em A sem enviar: enviar em B não leva nada, e o rascunho de A continua lá", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const anexos = anexosDeA();
  setDraft(a, anexos);
  await showDmThread(b);
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
  assert.equal(getDraft(a).mediaDataUrl, anexos.mediaDataUrl, "a foto de A segue no rascunho de A");
  assert.equal(getDraft(a).replyTo, anexos.replyTo);
  assert.equal(getDraft(a).contextCard, anexos.contextCard);
});

test("m) cada tela mostra só o rascunho da sua conversa: B sem barras nem cartão; A, ao voltar, com a resposta, a foto e o cartão", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  setDraft(a, anexosDeA());
  await showDmThread(b);
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, true, "B: sem barra de resposta");
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, true, "B: sem barra de foto");
  assert.doesNotMatch(dom.main.innerHTML, /dm-context-draft-bar/, "B: sem cartão de A");
  await showDmThread(a);
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, false, "A: a barra de resposta volta");
  assert.match(dom.byId.get("dm-reply-draft-text").textContent, /pergunta de A/);
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "A: a barra de foto volta");
  assert.match(dom.main.innerHTML, /dm-context-draft-bar/, "A: o cartão de A aparece");
});

test("n) o que a pessoa montou em A depois de começar o envio fica; só o que foi enviado sai do rascunho de A", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  const anexos = anexosDeA();
  setDraft(a, anexos);
  await enviaAEsperaPendente(a, ctl);
  const nova = { id: "mn", author: "a", snippet: "outra pergunta" };
  const novoCartao = { title: "Outro cartão de A" };
  setDraft(a, { replyTo: nova, contextCard: novoCartao, mediaDataUrl: "data:image/png;base64,Tk9WQQ==" });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(getDraft(a).replyTo, nova, "a resposta nova não é apagada pelo fim do envio");
  assert.equal(getDraft(a).contextCard, novoCartao, "o cartão novo não é apagado");
  assert.equal(getDraft(a).mediaDataUrl, "data:image/png;base64,Tk9WQQ==", "a foto nova não é apagada");
  assert.notEqual(anexos.replyTo, nova);
});

test("o) o cartão que chega pelo endereço (#/dm/A?ctxTitle=…) é do rascunho de A: B não o mostra nem o envia", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  globalThis.location = { hash: `#/dm/${a}?ctxTitle=Anuncio%20da%20loja`, origin: "https://vox.test", pathname: "/app/", search: "" };
  await showDmThread(a);
  assert.equal(getDraft(a).contextCard?.title, "Anuncio da loja", "o cartão ficou no rascunho de A");
  assert.match(dom.main.innerHTML, /dm-context-draft-bar/);
  globalThis.location = { hash: `#/dm/${b}`, origin: "https://vox.test", pathname: "/app/", search: "" };
  await showDmThread(b);
  assert.doesNotMatch(dom.main.innerHTML, /dm-context-draft-bar/, "B não mostra o cartão de A");
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
});

test("p) cancelar a foto de A com B na tela não mexe na barra nem no rascunho de B; mudar uma parte do rascunho não apaga as outras", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  setDraft(a, { replyTo: { id: "ma", author: "a", snippet: "x" } });
  setDraft(a, { mediaDataUrl: "data:image/png;base64,QUE=" });
  assert.equal(getDraft(a).replyTo?.id, "ma", "pôr a foto não apagou a resposta citada");
  await showDmThread(a);
  const cancelarFotoDeA = dom.byId.get("btn-cancel-dm-media");
  setDraft(b, { mediaDataUrl: "data:image/png;base64,QkI=" });
  await showDmThread(b);
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "B mostra a foto dela");
  cancelarFotoDeA.fire("click");
  assert.equal(getDraft(a).mediaDataUrl, "", "a foto de A saiu");
  assert.equal(getDraft(a).replyTo?.id, "ma", "cancelar a foto não apagou a resposta de A");
  assert.equal(getDraft(b).mediaDataUrl, "data:image/png;base64,QkI=", "a foto de B ficou");
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "a barra de B ficou");
});

test("q) cancelar a resposta limpa o rascunho e esconde a barra; a mensagem seguinte sai sem resposta, e o cartão e a foto seguem", async () => {
  installPaineis();
  const { a, relay } = duasConversas();
  const anexos = anexosDeA();
  setDraft(a, { replyTo: anexos.replyTo });
  await showDmThread(a);
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, false, "com resposta citada a barra aparece");
  dom.byId.get("btn-cancel-dm-reply").fire("click");
  assert.equal(getDraft(a).replyTo, null, "cancelar tira a resposta do rascunho");
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, true, "e esconde a barra");
  digitaEEnvia("sem resposta");
  const { noFio, salva } = await oQueSaiu(relay, a);
  assert.equal(noFio.text, "sem resposta");
  assert.ok(!noFio.replyTo, "no fio: a resposta cancelada não vai");
  assert.ok(!salva.replyTo, "gravada: a resposta cancelada não vai");
});

test("r) tirar o cartão anexado (×) limpa o rascunho de A e a mensagem seguinte sai sem cartão", async () => {
  installPaineis();
  const { a, relay } = duasConversas();
  setDraft(a, { contextCard: anexosDeA().contextCard });
  await showDmThread(a);
  dom.byId.get("btn-clear-dm-context").fire("click");
  assert.equal(getDraft(a).contextCard, null, "tirar o cartão o tira do rascunho");
  digitaEEnvia("sem cartão");
  const { noFio, salva } = await oQueSaiu(relay, a);
  assert.equal(noFio.text, "sem cartão");
  assert.ok(!noFio.contextCard, "no fio: o cartão tirado não vai");
  assert.ok(!salva.contextCard, "gravada: o cartão tirado não vai");
});

test("s) responder a uma mensagem de A guarda a resposta no rascunho de A e mostra a barra dela", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  await showDmThread(a);
  const botaoResponder = { dataset: { msgId: "m9", msgAuthor: "a", msgSnippet: "oi" }, handler: null, addEventListener(_t, fn) { this.handler = fn; } };
  bindDmThreadDraftAndCardActions({ querySelectorAll: (sel) => (sel === ".btn-dm-reply-msg" ? [botaoResponder] : []) }, a);
  botaoResponder.handler();
  assert.equal(getDraft(a).replyTo?.id, "m9", "a resposta ficou no rascunho de A");
  assert.ok(vazio(getDraft(b)), "e B continua sem rascunho");
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, false, "a barra de A mostra a resposta");
  assert.match(dom.byId.get("dm-reply-draft-text").textContent, /oi/);
});

test("t) a foto de A que termina de comprimir com B na tela vai ao rascunho de A e não acende a barra de B", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  await showDmThread(a);
  const entrada = { files: [{ type: "image/png" }], handlers: [], addEventListener(_t, fn) { this.handlers.push(fn); } };
  dom.byId.set("dm-media-input", entrada);
  bindDmThreadDraftAndCardActions({ querySelectorAll: () => [] }, a);
  await showDmThread(b);
  const antes = { FileReader: globalThis.FileReader, Image: globalThis.Image, criar: dom.document.createElement };
  globalThis.FileReader = class { readAsDataURL() { this.result = "data:image/png;base64,QQ=="; queueMicrotask(() => this.onload()); } };
  globalThis.Image = class { set src(_v) { this.width = 10; this.height = 10; queueMicrotask(() => this.onload()); } };
  dom.document.createElement = (tag) => (tag === "canvas" ? { getContext: () => ({ drawImage() {} }), toDataURL: () => "data:image/jpeg;base64,/9j/QQ==" } : antes.criar.call(dom.document, tag));
  try {
    await entrada.handlers[0]();
  } finally {
    Object.assign(globalThis, { FileReader: antes.FileReader, Image: antes.Image });
    dom.document.createElement = antes.criar;
  }
  assert.equal(getDraft(a).mediaDataUrl, "data:image/jpeg;base64,/9j/QQ==", "a foto ficou no rascunho de A");
  assert.ok(vazio(getDraft(b)), "B continua sem rascunho");
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, true, "a barra de B não acendeu");
});
