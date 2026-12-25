/**
 * @file O anexo do compositor inline (foto, marcações de pessoas, áudio, vídeo, proporção) é do compositor MONTADO, não do
 * módulo. A Ágora, a criação de tópico e o perfil desenham o compositor de novo a cada montagem de tela e o DOM novo nasce sem
 * prévia nem chips; antes, o estado sobrevivia à troca e a foto e a marcação anexadas numa tela saíam, invisíveis, no post
 * publicado em outra (e o botão Publicar habilitava com o texto vazio). Aqui: anexar, sair, voltar e publicar não leva a foto
 * nem a marcação; uma publicação que termina numa tela já trocada não lê, não limpa nem recolhe a tela nova; e a trava de
 * "publicando" é de cada montagem. Os leitores de estado são `rascunho()` e `poeMidia()`, que valem no código novo e no antigo
 * (variáveis de módulo), para o vermelho na base ser por asserção e não por import.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { installFakeFileReader, installFakeImage, makeFakeCanvas } from "./helpers/cov-t4-media-env.mjs";

const st = await import("../client/js/app/inline-composer-state.js");
const pub = await import("../client/js/app/inline-composer-publish.js");
const composer = await import("../client/js/app/inline-composer.js");
const cacheNode = await import("../client/js/cache-node.js");

/** Rascunho do compositor que está no documento (o ligado à raiz; no código antigo, as variáveis de módulo). */
const rascunho = () => (typeof st.currentDraft === "function"
  ? st.currentDraft()
  : { media: st.inlineComposerMedia, imageDataUrl: st.inlineComposerImageDataUrl, aspectRatio: st.inlineComposerAspectRatio, photoTags: st.inlineComposerPhotoTags });
/** Põe uma mídia no rascunho do compositor que está no documento. */
const poeMidia = (m) => (typeof st.currentDraft === "function" ? (st.currentDraft().media = m) : st.setComposerMedia(m));

const IDS = ["feed-inline-composer", "form-inline-topic", "btn-inline-remove-img", "inline-topic-body", "inline-topic-comm",
  "inline-topic-file", "inline-topic-audio", "inline-topic-video", "inline-topic-preview-wrap", "inline-topic-preview",
  "inline-topic-preview-audio", "inline-topic-preview-audio-wrap", "inline-topic-preview-video", "inline-topic-preview-video-wrap",
  "inline-topic-attach-meta", "lofi-filter-bar", "composer-aspect-bar", "composer-tag-bar", "inline-composer-tags-chips",
  "lofi-weight-badge", "btn-inline-submit", "btn-inline-echo", "btn-inline-tag-people", "inline-char", "inline-topic-char"];

const restores = [];
/**
 * Monta um compositor novo (documento novo, elementos novos, sem prévia nem chips) e liga os tratadores, como a montagem de
 * uma tela. O documento falso é trocado; o anterior só some (a montagem anterior já saiu do DOM).
 * @param {(signed: object) => Promise<void>|void} [onPublished] Callback pós publicação.
 * @returns {{ el: Record<string, FakeEl>, dom: object }} Cenário.
 */
function montar(onPublished) {
  const dom = installFakeDocument();
  dom.doc.createElement = () => makeFakeCanvas();
  const el = {};
  for (const id of IDS) dom.add((el[id] = new FakeEl(id)));
  el["feed-inline-composer"].isConnected = true;
  el["feed-inline-composer"].stub(".inline-composer-collapsed", new FakeEl()).stub("#inline-topic-preview-wrap", el["inline-topic-preview-wrap"]).stub(".composer-edit-btn[data-edit-panel]", []);
  restores.push(dom.restore, installFakeImage(), installFakeFileReader());
  composer.attachInlineComposerHandlers(onPublished);
  return { el, dom };
}

/** A tela é trocada: a raiz do compositor sai do documento. */
const sair = (m) => { m.el["feed-inline-composer"].isConnected = false; };

/** O texto em escrita fica guardado no aparelho (post-rascunho-guardado.test.js): cada teste daqui começa sem nenhum. */
const esqueceTextos = () => Object.keys(Object.fromEntries(localStorage.store)).filter((k) => k.startsWith("vox-post-drafts-v1")).forEach((k) => localStorage.removeItem(k));
test.beforeEach(esqueceTextos);
test.afterEach(() => { while (restores.length) restores.pop()(); });

test("a) áudio anexado numa montagem, tela trocada e compositor novo: o post de texto não leva o áudio e o botão não habilita sem texto", async () => {
  const m1 = montar();
  m1.el["inline-topic-audio"].files = [{ name: "voz.mp3", type: "audio/mp3", size: 3072, __dataUrl: "data:audio/mp3;base64,AA" }];
  await m1.el["inline-topic-audio"].fire("change");
  assert.equal(rascunho().media.type, "audio", "a montagem 1 tem o áudio");
  sair(m1);
  const m2 = montar();
  st.expandInlineComposer();
  assert.equal(m2.el["btn-inline-submit"].disabled, true, "o áudio de outra tela não habilita o Publicar com texto vazio");
  assert.equal(m2.el["btn-inline-echo"].disabled, true);
  const payload = pub.buildInlineTopicPayload({ title: "T", body: "Só texto", commSlug: "comunidade-b" });
  assert.equal(payload.communityId, "comunidade-b");
  assert.equal(payload.audio, undefined, "o post da montagem 2 não leva o áudio da 1");
});

test("b) foto e marcação de pessoa anexadas numa montagem, tela trocada: o post publicado na outra comunidade não leva a foto nem a marcação", async () => {
  const m1 = montar();
  m1.el["inline-topic-file"].files = [{ name: "praca.png", type: "image/png", size: 2048, slice() {}, __dataUrl: "data:image/png;base64,QUJD" }];
  await m1.el["inline-topic-file"].fire("change");
  rascunho().photoTags.push({ x: 50, y: 50, targetId: "vx_pessoa_marcada", label: "Pessoa Marcada" });
  const antes = pub.buildInlineTopicPayload({ title: "T", body: "B", commSlug: "comunidade-a" });
  assert.ok(antes.image, "a montagem 1 publicaria a foto (controle)");
  assert.equal(antes.photoTags?.length, 1, "e a marcação (controle)");
  sair(m1);
  montar();
  st.expandInlineComposer();
  const payload = pub.buildInlineTopicPayload({ title: "T", body: "Só texto, sem foto", commSlug: "comunidade-b" });
  assert.equal(payload.image, undefined, "sem foto: ela era da outra tela");
  assert.equal(payload.photoTags, undefined, "sem marcação de pessoa: era da outra tela");
  assert.equal(rascunho().photoTags.length, 0, "o rascunho novo nasce sem marcações");
  assert.equal(rascunho().media.type, "", "e sem mídia");
});

test("c) o rascunho é vazio na montagem nova mesmo que o texto fique: só o anexo some, e sem foto o botão exige texto", async () => {
  const m1 = montar();
  m1.el["inline-topic-file"].files = [{ name: "praca.png", type: "image/png", size: 2048, slice() {}, __dataUrl: "data:image/png;base64,QUJD" }];
  await m1.el["inline-topic-file"].fire("change");
  sair(m1);
  const m2 = montar();
  st.expandInlineComposer();
  assert.equal(m2.el["btn-inline-submit"].disabled, true, "sem texto e sem foto na tela: não publica");
  m2.el["inline-topic-body"].value = "oi";
  st.syncInlineComposerUi();
  assert.equal(m2.el["btn-inline-submit"].disabled, false, "com texto, publica");
});

test("d) a publicação que termina numa tela já trocada publica o rascunho da montagem dela, zera só ele e não recolhe nem limpa a tela nova", async () => {
  await cacheNode.clearLocalPosts();
  const m1 = montar();
  const m2 = montar();
  m2.el["inline-topic-body"].value = "texto na tela";
  const antiga = { draft: st.createComposerDraft?.(), root: { isConnected: false }, cleanupRecordingState() {} };
  if (antiga.draft) antiga.draft.media = { type: "audio", dataUrl: "data:audio/webm;base64,QUJD", byteLength: 3 };
  poeMidia({ type: "video", dataUrl: "data:video/x;base64,VVY=", byteLength: 2 });
  const toasts = captureToasts(m2.dom);
  const out = [];
  try {
    await pub.executeInlinePublish(new FakeEl("form"), (s) => out.push(s), antiga);
  } finally {
    toasts.stop();
  }
  assert.equal(out.length, 0, "a montagem que saiu não chama o onPublished (ver compositor-onpublished-montagem-viva.test.js)");
  const [salvo] = await cacheNode.getLocalPosts();
  assert.equal(salvo.audio, "data:audio/webm;base64,QUJD", "o post leva o anexo da montagem que publicou");
  assert.equal(salvo.video, undefined, "e não o da tela nova");
  assert.equal(rascunho().media.type, "video", "o anexo da tela nova continua no rascunho dela");
  assert.equal(m2.el["feed-inline-composer"].classList.contains("is-collapsed"), false, "a tela nova não foi recolhida");
  assert.equal(antiga.draft?.media.type ?? "sem rascunho", "", "o rascunho da montagem antiga foi zerado");
  void m1;
});

test("e) a trava de publicando é de cada montagem: uma publicação que não terminou na tela antiga não impede a da tela nova", async () => {
  await cacheNode.clearLocalPosts();
  const m = montar();
  const toasts = captureToasts(m.dom);
  try {
    const formAntiga = new FakeEl("form-antiga");
    const formNova = new FakeEl("form-nova");
    let solta;
    const porta = new Promise((resolve) => { solta = resolve; });
    const publicadasNova = [];
    pub.bindFormSubmit(formAntiga, async () => { await porta; }, { cleanupRecordingState() {} });
    pub.bindFormSubmit(formNova, (s) => publicadasNova.push(s), { cleanupRecordingState() {} });
    m.el["inline-topic-body"].value = "texto";
    const primeiro = formAntiga.fire("submit", { preventDefault() {} });
    await new Promise((resolve) => setImmediate(resolve));
    await formNova.fire("submit", { preventDefault() {} });
    assert.equal(publicadasNova.length, 1, "a montagem nova publicou enquanto a antiga ainda estava publicando");
    solta();
    await primeiro;
  } finally {
    toasts.stop();
  }
});

test("f) o Esc e o remover limpam o rascunho da montagem ativa (foto, marcação e proporção) e o botão volta a exigir texto", async () => {
  const m = montar();
  m.el["inline-topic-file"].files = [{ name: "praca.png", type: "image/png", size: 2048, slice() {}, __dataUrl: "data:image/png;base64,QUJD" }];
  await m.el["inline-topic-file"].fire("change");
  rascunho().photoTags.push({ x: 50, y: 50, targetId: "vx_a", label: "A" });
  await m.el["btn-inline-remove-img"].fire("click", { preventDefault() {} });
  assert.equal(rascunho().media.type, "", "o remover limpou a mídia");
  assert.equal(rascunho().photoTags.length, 0, "e as marcações");
  assert.equal(rascunho().imageDataUrl, "");
  assert.equal(m.el["btn-inline-submit"].disabled, true, "sem texto, sem anexo: não publica");
});

test("g) o áudio que termina de ser lido depois da troca de tela vai só para o rascunho da tela antiga e não mexe na tela nova", async () => {
  const m1 = montar();
  m1.el["inline-topic-audio"].files = [{ name: "voz.mp3", type: "audio/mp3", size: 3072, __dataUrl: "data:audio/mp3;base64,AA" }];
  const lendo = m1.el["inline-topic-audio"].fire("change");
  sair(m1);
  const m2 = montar();
  await lendo;
  assert.equal(rascunho().media.type, "", "o rascunho da tela nova ficou vazio");
  assert.equal(m2.el["inline-topic-attach-meta"].textContent, "", "a linha de anexo da tela nova não foi escrita");
  assert.equal(m2.el["inline-topic-preview-audio"].src, undefined, "nem o player de áudio dela");
});

test("g2) a foto que termina de ser processada depois da troca de tela não escreve a prévia na tela nova", async () => {
  const m1 = montar();
  m1.el["inline-topic-file"].files = [{ name: "praca.png", type: "image/png", size: 2048, slice() {}, __dataUrl: "data:image/png;base64,QUJD" }];
  const processando = m1.el["inline-topic-file"].fire("change");
  sair(m1);
  const m2 = montar();
  await processando;
  assert.equal(m2.el["inline-topic-preview"].src, undefined, "a miniatura da tela nova não recebeu a foto da antiga");
  assert.equal(m2.el["lofi-weight-badge"].textContent, "", "nem o rótulo de peso");
});

test("h) remover uma marcação pelo chip tira do rascunho da montagem ativa e redesenha os chips", async () => {
  const m = montar();
  rascunho().photoTags.push({ x: 50, y: 50, targetId: "vx_a", label: "A" }, { x: 50, y: 50, targetId: "vx_b", label: "B" });
  const botao = new FakeEl("", { dataset: { idx: "0" } });
  await m.el["inline-composer-tags-chips"].fire("click", { target: new FakeEl().stubClosest(".btn-remove-tag", botao), preventDefault() {} });
  assert.deepEqual(rascunho().photoTags.map((t) => t.targetId), ["vx_b"], "saiu a marcação A, ficou a B");
  assert.match(m.el["inline-composer-tags-chips"].innerHTML, /B/);
  assert.doesNotMatch(m.el["inline-composer-tags-chips"].innerHTML, />A</);
});
