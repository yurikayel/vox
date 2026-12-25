/**
 * @file O `onPublished` do compositor (na Ágora, `showHome`; na criação de tópico, uma navegação) só roda se a montagem que
 * publicou ainda está no documento. A publicação demora (assina, grava, sobe), e a pessoa pode sair da tela nesse intervalo:
 * antes, o callback de uma montagem antiga redesenhava a Ágora por cima de outra tela (com o hash já em `#/vote`), apagava o
 * texto do compositor da montagem nova ou navegava à força, e o foco ia para o gatilho da tela nova. Numa montagem que saiu o
 * post continua publicado e o toast avisa; a tela de agora fica como está.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { ligaAparelho } from "./helpers/aparelho-ligado.mjs";

ligaAparelho(); // com outro aparelho ligado, o aviso é o de publicado

const pub = await import("../client/js/app/inline-composer-publish.js");
const cacheNode = await import("../client/js/cache-node.js");

const IDS = ["inline-topic-body", "inline-topic-comm", "btn-inline-submit", "btn-inline-echo", "form-inline-topic"];

/**
 * Documento com o compositor da tela de AGORA (recolhido, com o gatilho visível) e um `location` que conta os recarregamentos.
 * @returns {{ el: Record<string, FakeEl>, raiz: FakeEl, gatilho: FakeEl, toasts: object, recargas: number[], restaura: () => void }} Cenário.
 */
function tela({ recolhida = true } = {}) {
  const dom = installFakeDocument();
  const el = {};
  for (const id of IDS) dom.add((el[id] = new FakeEl(id)));
  const raiz = new FakeEl("feed-inline-composer", { classes: recolhida ? ["is-collapsed"] : [] });
  const gatilho = new FakeEl("", { classes: ["inline-composer-collapsed"] });
  raiz.stub(".inline-composer-collapsed", gatilho);
  dom.add(raiz);
  const recargas = [];
  const locationAntes = globalThis.location;
  globalThis.location = { ...(locationAntes || {}), hash: "#/vote", reload: () => recargas.push(1) };
  const toasts = captureToasts(dom);
  el["inline-topic-body"].value = "texto publicado";
  return {
    el, raiz, gatilho, toasts, recargas,
    restaura: () => { toasts.stop(); globalThis.location = locationAntes; dom.restore(); },
  };
}

/** Estado da montagem que publica: `viva` diz se a raiz dela ainda está no documento. */
const montagem = (viva) => ({ root: { isConnected: viva }, cleanupRecordingState() {} });

test("a) montagem que saiu da tela: o post sai e o toast avisa, mas o onPublished não roda e a tela de agora não é tocada", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const chamadas = [];
    await pub.executeInlinePublish(new FakeEl("form"), (s) => chamadas.push(s), montagem(false));
    assert.equal(chamadas.length, 0, "o callback de uma montagem antiga não redesenha nem navega");
    assert.equal((await cacheNode.getLocalPosts()).length, 1, "o post saiu e está no aparelho");
    assert.equal(t.toasts.list().at(-1).text, "Post publicado na rede de seguidores!", "a pessoa é avisada de que publicou");
    assert.equal(t.gatilho.focusCalls, 0, "o foco da tela nova não é puxado para o gatilho");
    assert.equal(t.raiz.classList.contains("is-collapsed"), true, "a tela nova recolhida segue recolhida");
  } finally {
    t.restaura();
  }
});

test("a2) o compositor aberto da tela de agora não é recolhido pelo fim da publicação de uma montagem que saiu", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela({ recolhida: false });
  try {
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(false));
    assert.equal(t.raiz.classList.contains("is-collapsed"), false, "a tela nova, aberta, segue aberta");
    t.el["inline-topic-body"].value = "outro texto";
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(true));
    assert.equal(t.raiz.classList.contains("is-collapsed"), true, "controle: a montagem viva recolhe depois de publicar");
  } finally {
    t.restaura();
  }
});

test("b) montagem viva: o onPublished roda uma vez com o post assinado e o foco vai ao gatilho (controle)", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const chamadas = [];
    await pub.executeInlinePublish(new FakeEl("form"), (s) => chamadas.push(s), montagem(true));
    assert.equal(chamadas.length, 1, "o callback roda");
    assert.equal(chamadas[0].type, "topic");
    assert.ok(await cacheNode.getLocalPost(chamadas[0].id), "o post foi gravado");
    assert.equal(t.gatilho.focusCalls, 1, "o foco volta ao gatilho do compositor");
  } finally {
    t.restaura();
  }
});

test("c) sem callback, só a montagem viva recarrega a página; a que saiu não", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    await pub.executeInlinePublish(new FakeEl("form"), undefined, montagem(false));
    assert.deepEqual(t.recargas, [], "montagem que saiu: sem reload");
    t.el["inline-topic-body"].value = "outro texto";
    await pub.executeInlinePublish(new FakeEl("form"), undefined, montagem(true));
    assert.deepEqual(t.recargas, [1], "montagem viva: um reload (controle)");
  } finally {
    t.restaura();
  }
});

test("d) o rascunho da montagem que saiu é zerado e o formulário dela é limpo (controle: o resto da limpeza segue valendo)", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const antiga = { ...montagem(false), draft: { imageDataUrl: "", media: { type: "audio", dataUrl: "data:audio/x;base64,QQ==", byteLength: 1 }, aspectRatio: "original", photoTags: [] } };
    const form = new FakeEl("form");
    await pub.executeInlinePublish(form, () => {}, antiga);
    assert.equal(antiga.draft.media.type, "", "o rascunho da montagem antiga foi zerado");
    assert.equal(form.resetCalls, 1, "e o formulário dela foi limpo");
  } finally {
    t.restaura();
  }
});
