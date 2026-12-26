/**
 * @file "Publicar & Ecoar": a folha de ecoar (explode-dispatch-sheet, com o foco preso) abre por cima da tela em que a pessoa
 * está. Se a publicação demorou e ela saiu da tela do compositor (por exemplo, foi para `#/vote`), a folha não abre ali: o
 * post já saiu, o toast avisa e diz como ecoar depois (o botão Compartilhar do post), e o Desfazer continua no aviso da publicação. Com a
 * pessoa ainda na tela, a folha abre como sempre, MESMO que o `onPublished` redesenhe a própria tela e troque a raiz do
 * compositor (o `showHome` da Ágora faz isso): a vida da montagem é medida antes do callback.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { ligaAparelho } from "./helpers/aparelho-ligado.mjs";

ligaAparelho(); // com outro aparelho ligado, o aviso é o de publicado

const pub = await import("../client/js/app/inline-composer-publish.js");
const cacheNode = await import("../client/js/cache-node.js");

const IDS = ["inline-topic-body", "inline-topic-comm", "btn-inline-submit", "btn-inline-echo", "form-inline-topic", "feed-inline-composer"];
const AVISO_ECOAR_DEPOIS = "Publicado. Para ecoar depois, toque em Compartilhar no post.";

/** Documento da tela de agora (com o corpo que registra a folha aberta), os toasts e um `location` com o endereço. */
function tela() {
  const dom = installFakeDocument();
  const el = {};
  for (const id of IDS) dom.add((el[id] = new FakeEl(id)));
  el["feed-inline-composer"].stub(".inline-composer-collapsed", new FakeEl());
  dom.doc.body.classList = new FakeEl().classList;
  const toasts = captureToasts(dom);
  dom.doc.querySelector = () => null;
  FakeEl.prototype.appendChild ??= function appendChild(child) {
    (this.children ||= []).push(child);
    return child;
  };
  const locationAntes = globalThis.location;
  globalThis.location = { hash: "#/", reload() {} };
  el["inline-topic-body"].value = "ecoar isto";
  return { dom, el, toasts, restaura: () => { toasts.stop(); globalThis.location = locationAntes; dom.restore(); } };
}

const montagem = (viva) => ({ root: { isConnected: viva }, cleanupRecordingState() {} });
const folhaAberta = (t) => t.dom.doc.body.classList.contains("post-more-sheet-open");
const avisosComDesfazer = (t) => t.dom.doc.body.appended.filter((x) => String(x.className || "").startsWith("vox-toast") && x.children?.some((c) => c.className === "vox-toast-undo")).map((x) => x.textContent);

test("a) montagem que saiu da tela: a folha de ecoar não abre por cima da tela de agora; o toast diz como ecoar depois", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(false), true);
    assert.equal(folhaAberta(t), false, "nenhuma folha com foco preso na tela de agora");
    assert.equal(t.toasts.list().at(-1).text, AVISO_ECOAR_DEPOIS);
    assert.equal((await cacheNode.getLocalPosts()).length, 1, "o post saiu");
  } finally {
    t.restaura();
  }
});

test("b) pessoa na tela com o callback inerte: a folha de ecoar abre depois de publicar (controle)", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(true), true);
    assert.equal(folhaAberta(t), true, "a folha abre");
    assert.notEqual(t.toasts.list().at(-1).text, AVISO_ECOAR_DEPOIS, "e sem o aviso de ecoar depois");
  } finally {
    t.restaura();
  }
});

test("b2) o onPublished redesenha a própria tela e troca a raiz do compositor (o showHome da Ágora): a pessoa não saiu, e a folha abre", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const estado = montagem(true);
    const redesenhaAAgora = async () => {
      estado.root.isConnected = false; // a raiz antiga sai do documento...
      t.dom.add(new FakeEl("feed-inline-composer")); // ...e uma nova, viva, entra no lugar dela, no mesmo endereço
    };
    await pub.executeInlinePublish(new FakeEl("form"), redesenhaAAgora, estado, true);
    assert.equal(folhaAberta(t), true, "a folha abre: quem redesenhou a própria tela não saiu dela");
    assert.notEqual(t.toasts.list().at(-1)?.text, AVISO_ECOAR_DEPOIS, "e o aviso de quem saiu não aparece");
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

test("b3) o onPublished da criação de tópico é a própria navegação, atribuída de forma síncrona (location.hash = …): não é saída, e a folha abre", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const navega = () => { globalThis.location.hash = "#/c/comunidade-c"; };
    await pub.executeInlinePublish(new FakeEl("form"), navega, montagem(true), true);
    assert.equal(globalThis.location.hash, "#/c/comunidade-c", "o callback navegou");
    assert.equal(folhaAberta(t), true, "a navegação síncrona do próprio callback não conta como sair da tela");
    assert.notEqual(t.toasts.list().at(-1)?.text, AVISO_ECOAR_DEPOIS);
  } finally {
    t.restaura();
  }
});

test("d) a pessoa sai DURANTE a parte assíncrona do onPublished (o endereço muda depois): a folha não abre e o toast diz como ecoar depois", async () => {
  await cacheNode.clearLocalPosts();
  const t = tela();
  try {
    const saiDepois = async () => { await Promise.resolve(); globalThis.location.hash = "#/vote"; };
    await pub.executeInlinePublish(new FakeEl("form"), saiDepois, montagem(true), true);
    assert.equal(folhaAberta(t), false, "ela já está em outra tela: a folha não abre por cima dela");
    assert.equal(t.toasts.list().at(-1).text, AVISO_ECOAR_DEPOIS);
  } finally {
    t.restaura();
  }
});

test("e) o Desfazer fica no aviso da publicação, mesmo quando o de ecoar depois entra na pilha", async () => {
  await cacheNode.clearLocalPosts();
  for (const [viva, eco] of [[true, false], [false, true], [true, true]]) {
    const t = tela();
    try {
      await pub.executeInlinePublish(new FakeEl("form"), () => {}, montagem(viva), eco);
      const avisos = avisosComDesfazer(t);
      assert.equal(avisos.length, 1, `viva=${viva}, eco=${eco}: um Desfazer só`);
      assert.match(avisos[0], /^Post publicado/, `viva=${viva}, eco=${eco}`);
    } finally {
      t.restaura();
    }
  }
});
