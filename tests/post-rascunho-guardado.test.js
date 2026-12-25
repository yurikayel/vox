/**
 * @file O texto do post em escrita fica guardado no aparelho, por conta e por lugar: volta depois de fechar a aba, some ao publicar
 * ou descartar, volta ao desfazer, e nunca passa de uma conta a outra. Armazenamento cheio não trava a escrita nem promete que guardou.
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const winEvents = new EventTarget();
globalThis.addEventListener = winEvents.addEventListener.bind(winEvents);
globalThis.removeEventListener = winEvents.removeEventListener.bind(winEvents);

const st = await import("../client/js/app/inline-composer-state.js");
const composer = await import("../client/js/app/inline-composer.js");
const cacheNode = await import("../client/js/cache-node.js");
const account = await import("../client/js/identity/index.js");
const { onboarding, removeByProfile } = await import("./helpers/contas-no-aparelho.mjs");

const IDS = ["feed-inline-composer", "form-inline-topic", "inline-topic-body", "inline-topic-comm", "inline-topic-char",
  "btn-inline-submit", "btn-inline-echo", "inline-draft-status", "btn-inline-draft-discard"];
const KEY = "vox-post-drafts-v1";
const emit = (type) => winEvents.dispatchEvent(new Event(type));
const tick = () => new Promise((r) => setImmediate(r));
let last = null;

/** Monta a tela com um compositor novo; `comm` é a comunidade que a tela já preencheu. */
function mount(comm = "", onPublished = () => {}) {
  if (last) last.el["feed-inline-composer"].isConnected = false;
  last?.dom.restore();
  const dom = installFakeDocument();
  const el = Object.fromEntries(IDS.map((id) => [id, new FakeEl(id)]));
  dom.add(...Object.values(el));
  const strip = new FakeEl();
  const label = new FakeEl();
  label.textContent = "O que está acontecendo na sua rede?";
  el.strip = strip.stub(".inline-composer-placeholder", label);
  el.label = label;
  el["feed-inline-composer"].isConnected = true;
  el["feed-inline-composer"].stub(".inline-composer-collapsed", strip);
  el["inline-topic-comm"].value = comm;
  const form = el["form-inline-topic"];
  form.reset = () => { form.fire("reset"); el["inline-topic-body"].value = ""; el["inline-topic-comm"].value = ""; };
  composer.attachInlineComposerHandlers(onPublished);
  last = { el, dom, body: el["inline-topic-body"], comm: el["inline-topic-comm"] };
  return last;
}
const write = async (m, text) => { m.body.value = text; await m.body.fire("input"); };
/** Fecha a aba: o navegador avisa e a página some sem mais nada. */
const closeTab = () => emit("pagehide");
/** Como no navegador: o envio passa pela raiz (captura) e depois pelo formulário. */
async function submit(m) {
  const ev = { preventDefault() {} };
  await m.el["feed-inline-composer"].fire("submit", ev);
  await m.el["form-inline-topic"].fire("submit", ev);
}
const newAccount = async (displayName) => (await account.createAdditionalAccount({ displayName })).routeId;
async function device() {
  last?.dom.restore();
  last = null;
  await account.wipeLocalAccount();
  localStorage.clear();
  await cacheNode.clearLocalPosts();
  return (await account.ensureLocalAccount()).routeId;
}
const stored = () => Object.keys(localStorage).concat(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)))
  .filter((k) => k.startsWith(KEY)).map((k) => localStorage.getItem(k)).join("");

test.beforeEach(device);
test.after(() => last?.dom.restore());

test("fechar a aba no meio da escrita: o texto volta como texto, com o compositor recolhido e o sinal de rascunho", async () => {
  await write(mount(), "Mutirão <b>sábado</b>");
  closeTab();
  const m = mount();
  assert.equal(m.body.value, "Mutirão <b>sábado</b>");
  assert.match(m.el.label.textContent, /^Rascunho: Mutirão/);
  assert.equal(m.el.label.innerHTML, "", "nunca como HTML");
  assert.equal(m.el["btn-inline-submit"].disabled, false);
  assert.match(m.el["inline-draft-status"].textContent, /guardado neste aparelho/);
});

test("a aba some sem aviso nenhum: o que foi escrito há mais de meio segundo já estava guardado", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await write(mount(), "sem aviso");
    mock.timers.tick(500);
    assert.match(stored(), /sem aviso/);
  } finally {
    mock.timers.reset();
  }
});

test("texto guardado maior que o limite volta com 2000 caracteres", async () => {
  await write(mount(), "a".repeat(2500));
  closeTab();
  assert.equal(mount().body.value.length, 2000);
});

test("cada lugar guarda o seu: o texto de uma comunidade não aparece na Ágora nem em outra", async () => {
  await write(mount("teatro"), "só do teatro");
  closeTab();
  assert.equal(mount().body.value, "");
  assert.equal(mount("horta").body.value, "");
  const m = mount("teatro");
  assert.equal(m.body.value, "só do teatro");
  assert.equal(m.comm.value, "teatro");
});

test("na Ágora, a comunidade que a pessoa escolheu volta junto com o texto", async () => {
  const m = mount();
  m.comm.value = "horta";
  await write(m, "mudas de couve");
  closeTab();
  assert.equal(mount().comm.value, "horta");
});

test("trocar de conta com o texto na tela: a outra pessoa não vê nada, e a dona reencontra o seu", async () => {
  const ana = await account.getRouteId();
  const m = mount();
  await write(m, "segredo da Ana");
  await newAccount("Bia");
  assert.equal(m.body.value, "", "some da tela já aberta");
  assert.doesNotMatch(m.el.label.textContent, /segredo/);
  closeTab();
  const deBia = mount();
  assert.equal(deBia.body.value, "");
  await write(deBia, "texto da Bia");
  closeTab();
  await account.switchActiveAccount(ana);
  assert.equal(mount().body.value, "segredo da Ana");
});

test("remover a conta pelo Perfil apaga o rascunho dela", async () => {
  const ana = await account.getRouteId();
  await write(mount(), "segredo da Ana");
  closeTab();
  const bia = await newAccount("Bia");
  assert.match(stored(), /segredo da Ana/);
  const question = await removeByProfile(bia, ana);
  assert.match(question, /rascunho/);
  assert.doesNotMatch(stored(), /segredo da Ana/);
});

test("publicar apaga o rascunho", async () => {
  const m = mount();
  await write(m, "já foi");
  await submit(m);
  closeTab();
  assert.equal(mount().body.value, "");
  assert.equal(stored(), "");
  st.expandInlineComposer();
  assert.equal(mount().body.value, "", "abrir o compositor não traz de volta o que foi publicado");
});

test("publicação que falha mantém o rascunho", async () => {
  const m = mount();
  await write(m, "não perca");
  const original = localStorage.getItem("vox-local-account-v1");
  const { sign } = globalThis.crypto.subtle;
  globalThis.crypto.subtle.sign = () => Promise.reject(new Error("falhou"));
  try {
    await submit(m);
  } finally {
    globalThis.crypto.subtle.sign = sign;
  }
  assert.equal(localStorage.getItem("vox-local-account-v1"), original);
  assert.equal(m.body.value, "não perca");
  closeTab();
  assert.equal(mount().body.value, "não perca");
});

test("sair e voltar no meio da publicação não mostra o texto de novo; o que se escreve na volta não se perde", async () => {
  const m = mount();
  await write(m, "publicando");
  const sending = submit(m);
  while (m.el["btn-inline-submit"].textContent !== "Publicando…") await Promise.resolve();
  const back = mount();
  assert.equal(back.body.value, "");
  await write(back, "outro post");
  closeTab();
  await sending;
  assert.equal(mount().body.value, "outro post");
});

test("Descartar apaga o texto e o rascunho, e o foco fica no campo", async () => {
  const m = mount();
  await write(m, "deixa pra lá");
  await m.el["btn-inline-draft-discard"].fire("click");
  assert.equal(m.body.value, "");
  assert.equal(FakeEl.focused, m.body);
  assert.equal(m.el["btn-inline-submit"].disabled, true);
  assert.equal(stored(), "");
  closeTab();
  assert.equal(mount().body.value, "");
});

test("apagar o texto à mão apaga o rascunho", async () => {
  const m = mount();
  await write(m, "x");
  closeTab();
  await write(m, "");
  closeTab();
  assert.equal(stored(), "");
});

test("Esc com texto guarda, recolhe, avisa e leva o foco à faixa; com o campo vazio só recolhe", async () => {
  const m = mount();
  const toasts = captureToasts(m.dom);
  try {
    st.expandInlineComposer();
    const esc = { key: "Escape", preventDefault() {} };
    await m.el["form-inline-topic"].fire("keydown", esc);
    await tick();
    assert.equal(toasts.list().length, 0);
    await write(m, "volto já");
    await m.el["form-inline-topic"].fire("keydown", esc);
    assert.equal(m.body.value, "volto já");
    assert.equal(FakeEl.focused, m.el.strip);
    assert.match(stored(), /volto já/);
    assert.match(toasts.list().at(-1).text, /Rascunho guardado.*Foto, voz e vídeo não/);
  } finally {
    toasts.stop();
  }
});

test("armazenamento cheio: escreve, publica e nunca diz que guardou", async () => {
  const m = mount();
  const original = localStorage.setItem;
  localStorage.setItem = () => { throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" }); };
  try {
    await write(m, "sem espaço");
    closeTab();
    assert.equal(m.body.value, "sem espaço");
    assert.match(m.el["inline-draft-status"].textContent, /Não deu para guardar/);
    assert.equal(mount().body.value, "sem espaço", "nesta aba ainda volta");
    assert.match(last.el["inline-draft-status"].textContent, /Não deu para guardar/);
  } finally {
    localStorage.setItem = original;
  }
});

/** Publica com o aviso capturado e devolve o botão Desfazer. */
async function publishWithUndo(m) {
  const { createElement } = m.dom.doc;
  const made = [];
  m.dom.doc.createElement = (tag) => { const e = createElement(tag); e.appendChild = () => {}; made.push(e); return e; };
  const toasts = captureToasts(m.dom);
  try {
    await submit(m);
  } finally {
    toasts.stop();
  }
  return made.find((e) => e.className === "vox-toast-undo");
}

test("Desfazer tira o post e devolve o texto, com a comunidade, uma vez só", async () => {
  const m = mount();
  m.comm.value = "horta";
  await write(m, "saiu sem querer");
  const undo = await publishWithUndo(m);
  assert.equal((await cacheNode.getLocalPosts()).length, 1);
  undo.click();
  await waitUntil(() => stored().includes("saiu sem querer"));
  assert.equal((await cacheNode.getLocalPosts()).length, 0);
  const back = mount();
  assert.equal(back.body.value, "saiu sem querer");
  assert.equal(back.comm.value, "horta");
});

test("Desfazer um post de comunidade já na Ágora devolve o texto à comunidade, não à Ágora", async () => {
  const m = mount("teatro");
  await write(m, "só do teatro");
  const undo = await publishWithUndo(m);
  mount();
  undo.click();
  await waitUntil(() => stored().includes("só do teatro"));
  assert.equal(mount().body.value, "");
  assert.equal(mount("teatro").body.value, "só do teatro");
});

test("Desfazer depois de trocar de conta não entrega o texto à outra pessoa", async () => {
  const ana = await account.getRouteId();
  const m = mount();
  await write(m, "da Ana");
  const undo = await publishWithUndo(m);
  await newAccount("Bia");
  mount();
  undo.click();
  await waitUntil(() => stored().includes("da Ana"));
  assert.equal(mount().body.value, "");
  await account.switchActiveAccount(ana);
  assert.equal(mount().body.value, "da Ana");
});

test("sair da tela com texto novo avisa que ficou guardado, uma vez", async () => {
  const m = mount();
  const toasts = captureToasts(m.dom);
  try {
    await write(m, "volto depois");
    emit("hashchange");
    emit("hashchange");
    assert.equal(toasts.list().filter((t) => /Rascunho guardado/.test(t.text)).length, 1);
  } finally {
    toasts.stop();
  }
});

test("a conta nasce com o texto na tela: ele fica com ela, e publicar em seguida apaga o rascunho", async () => {
  await account.wipeLocalAccount();
  localStorage.clear();
  const m = mount();
  await write(m, "primeiro post");
  closeTab();
  assert.match(m.el["inline-draft-status"].textContent, /Não deu para guardar/, "sem conta não há de quem guardar");
  await account.ensureLocalAccount();
  assert.equal(m.body.value, "primeiro post");
  assert.match(stored(), /primeiro post/);
  await submit(m);
  assert.equal(stored(), "");
});

test("apagar conta local: o texto que não coube no armazenamento não é gravado depois, ao sair da página", async () => {
  const m = mount();
  const original = localStorage.setItem;
  localStorage.setItem = () => { throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" }); };
  await write(m, "segredo sem espaço");
  closeTab();
  localStorage.setItem = original;
  await account.wipeLocalAccount();
  account.dropAllPersonalStorage();
  closeTab();
  assert.equal(stored(), "");
});

test("apagar conta local: o que se acabou de digitar é esquecido no começo e não volta para a conta nova", async () => {
  const m = mount();
  await write(m, "segredo recente");
  const wiping = onboarding.wipeLocalDevice();
  assert.equal(m.body.value, "");
  closeTab();
  await wiping;
  closeTab();
  assert.equal(stored(), "");
  await account.ensureLocalAccount();
  assert.equal(mount().body.value, "");
  assert.equal(stored(), "");
});

test("outra aba avisa que vai apagar o aparelho: o texto pendente é esquecido antes mesmo de a conta sumir", async () => {
  const other = new BroadcastChannel(account.TAB_SYNC_CHANNEL);
  const control = new BroadcastChannel(account.TAB_SYNC_CHANNEL);
  const m = mount();
  await write(m, "segredo na outra aba");
  const heard = new Promise((resolve) => { control.onmessage = resolve; });
  other.postMessage({ v: 1, kind: "wipe", tabId: "outra" });
  await heard;
  await tick();
  closeTab();
  other.close();
  control.close();
  assert.equal(stored(), "");
  assert.equal(m.body.value, "");
});

test("sem canal entre abas, a conta que some do armazenamento faz o mesmo aviso", async () => {
  const m = mount();
  await write(m, "segredo sem canal");
  localStorage.clear();
  emit("storage");
  assert.equal(m.body.value, "");
  closeTab();
  assert.equal(stored(), "");
});
