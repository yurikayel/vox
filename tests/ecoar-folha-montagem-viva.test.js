/**
 * @file "Postar & Ecoar": a folha de ecoar (explode-dispatch-sheet, com o foco preso) abre por cima da tela em que a pessoa
 * está. Se a publicação demorou e ela saiu da tela do compositor (por exemplo, foi para `#/vote`), a folha não abre ali: o
 * post já saiu, o toast avisa e diz como ecoar depois. Com a montagem ainda viva, a folha abre como sempre.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";

const pub = await import("../client/js/app/inline-composer-publish.js");
const cacheNode = await import("../client/js/cache-node.js");

const IDS = ["inline-topic-body", "inline-topic-comm", "btn-inline-submit", "btn-inline-echo", "form-inline-topic", "feed-inline-composer"];

/** Documento da tela de agora (com o corpo que registra a folha aberta) e os toasts. */
function tela() {
  const dom = installFakeDocument();
  const el = {};
  for (const id of IDS) dom.add((el[id] = new FakeEl(id)));
  el["feed-inline-composer"].stub(".inline-composer-collapsed", new FakeEl());
  dom.doc.body.classList = new FakeEl().classList;
  const toasts = captureToasts(dom);
  el["inline-topic-body"].value = "ecoar isto";
  return { dom, el, toasts, restaura: () => { toasts.stop(); dom.restore(); } };
}

const montagem = (viva) => ({ root: { isConnected: viva }, cleanupRecordingState() {} });
const folhaAberta = (t) => t.dom.doc.body.classList.contains("post-more-sheet-open");

test("a) montagem que saiu da tela: a folha de ecoar não abre por cima da tela de agora; o toast diz como ecoar depois", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(false), true);
    assert.equal(folhaAberta(t), false, "nenhuma folha com foco preso na tela de agora");
    assert.equal(t.toasts.list().at(-1).text, "Publicado. Para ecoar depois, use o menu ⋯ do post.");
    assert.equal((await cacheNode.getLocalPosts()).length, 1, "o post saiu");
  } finally {
    t.restaura();
  }
});

test("b) montagem viva: a folha de ecoar abre depois de publicar (controle)", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(true), true);
    assert.equal(folhaAberta(t), true, "a folha abre");
    assert.notEqual(t.toasts.list().at(-1).text, "Publicado. Para ecoar depois, use o menu ⋯ do post.", "e sem o aviso de ecoar depois");
  } finally {
    t.restaura();
  }
});

test("c) sem pedir eco, a folha não abre em nenhum caso e o aviso de ecoar depois não aparece", async () => {
  await cacheNode.clearLocalPosts();
  for (const viva of [true, false]) {
    const t = tela();
    try {
      await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(viva), false);
      assert.equal(folhaAberta(t), false, `viva=${viva}`);
      assert.ok(!t.toasts.list().some((x) => /ecoar depois/.test(x.text)), `viva=${viva}: sem o aviso`);
    } finally {
      t.restaura();
    }
  }
});

test("d) a pessoa sai DURANTE o carregamento da folha: a guarda é conferida no momento de abrir, não antes", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const estado = montagem(true);
    const publicando = pub.executeInlinePublish(new FakeEl("form"), async () => { estado.root.isConnected = false; }, estado, true);
    await publicando;
    assert.equal(folhaAberta(t), false, "a montagem saiu enquanto o onPublished rodava: a folha não abre");
    assert.equal(t.toasts.list().at(-1).text, "Publicado. Para ecoar depois, use o menu ⋯ do post.");
  } finally {
    t.restaura();
  }
});
